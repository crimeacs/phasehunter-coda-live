/* Ear of Poseidon — Zero-Server On-Device ONNX Inference Engine
 * Runs PhaseHunter-Coda v3 (2.67M params, opset 17, 10.36 MB) 100% locally in the browser
 * via onnxruntime-web WASM (single-threaded, zero COOP/COEP headers required).
 *
 * Implements the exact 8-step ThreeBandEnvelopeFrontend DSP pipeline from
 * onnx_export_spec.json (Radix-2 FFT Hilbert analytic envelopes, raised-cosine
 * zero-phase bandpasses, edge suppression, scale-invariant log-floor subtraction),
 * batched 3.0 s / 1.5 s hop windowing, peak picking, 64x300 log-spectrogram,
 * playable WAV encoder, and lightweight 120-1,500 Hz song & 10-120 Hz SOFAR summaries.
 *
 * Exposes: window.EarOnnxEngine
 */
(function (root) {
  "use strict";

  var ONNX_URL = "https://huggingface.co/crimeacs/PhaseHunter-Coda/resolve/main/phasehunter_coda_v4.onnx";
  var WASM_PATHS = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.19.2/dist/";
  var MODEL_SIZE_BYTES = 10862056;
  var MODEL_VERSION = "PhaseHunter-Coda v3 (ONNX in-browser)";

  // Exact ThreeBandEnvelopeFrontend parameters from onnx_export_spec.json
  var ENV_RATE_HZ = 1000.0;
  var PLOT_HZ = 200;
  var WINDOW_S = 3.0;
  var HOP_S = 1.5;
  var WINDOW_FRAMES = 3000;
  var BANDS_KHZ = [
    [2.0, 5.0],
    [5.0, 12.0],
    [12.0, 24.0]
  ];
  var NYQUIST_GUARD = 0.95;
  var FLOOR_QUANTILE = 0.25;
  var LOG_EPS = 0.0001;
  var EPS_FLAT = 1e-20;
  var EDGE_FRAMES_MS = 2.0;

  // Exact detection thresholds from onnx_export_spec.json
  var CLICK_THR = 0.45;
  var CODA_THR = 0.50;
  var CLICK_MIN_SEP_MS = 12;
  var CODA_MIN_SEP_MS = 120;
  var CLICK_MAX_PEAKS = 128;
  var CODA_MAX_PEAKS = 32;

  var sessionCache = null;
  var sessionLoadPromise = null;

  // ---- Radix-2 FFT with Cached Bit-Reversal & Twiddle Tables ----
  var fftTableCache = Object.create(null);

  function nextPow2(n) {
    var p = 1;
    while (p < n) p <<= 1;
    return p;
  }

  function getFftTables(n) {
    var cached = fftTableCache[n];
    if (cached) return cached;
    var bits = 0;
    for (var tmp = n; tmp > 1; tmp >>= 1) bits++;
    var rev = new Uint32Array(n);
    for (var i = 0; i < n; i++) {
      var x = i;
      var y = 0;
      for (var b = 0; b < bits; b++) {
        y = (y << 1) | (x & 1);
        x >>= 1;
      }
      rev[i] = y;
    }
    var half = n >>> 1;
    var cos = new Float64Array(half);
    var sin = new Float64Array(half);
    var twoPiOverN = (2 * Math.PI) / n;
    for (var k = 0; k < half; k++) {
      var ang = twoPiOverN * k;
      cos[k] = Math.cos(ang);
      sin[k] = Math.sin(ang);
    }
    var tables = { n: n, rev: rev, cos: cos, sin: sin };
    // Keep cache bounded
    var keys = Object.keys(fftTableCache);
    if (keys.length > 8) {
      delete fftTableCache[keys[0]];
    }
    fftTableCache[n] = tables;
    return tables;
  }

  // In-place iterative Cooley-Tukey Radix-2 FFT on Float64Array (re, im)
  function fftRadix2(re, im, inverse) {
    var n = re.length;
    var tables = getFftTables(n);
    var rev = tables.rev;
    var cos = tables.cos;
    var sin = tables.sin;

    for (var i = 0; i < n; i++) {
      var j = rev[i];
      if (j > i) {
        var tr = re[i]; re[i] = re[j]; re[j] = tr;
        var ti = im[i]; im[i] = im[j]; im[j] = ti;
      }
    }

    var sinSign = inverse ? 1 : -1;
    for (var size = 2; size <= n; size <<= 1) {
      var half = size >>> 1;
      var step = n / size;
      for (var start = 0; start < n; start += size) {
        var idx = 0;
        for (var k = 0; k < half; k++) {
          var wr = cos[idx];
          var wi = sinSign * sin[idx];
          idx += step;

          var a = start + k;
          var b = a + half;
          var br = re[b];
          var bi = im[b];
          var tRe = wr * br - wi * bi;
          var tIm = wr * bi + wi * br;

          re[b] = re[a] - tRe;
          im[b] = im[a] - tIm;
          re[a] += tRe;
          im[a] += tIm;
        }
      }
    }

    if (inverse) {
      var invN = 1.0 / n;
      for (var m = 0; m < n; m++) {
        re[m] *= invN;
        im[m] *= invN;
      }
    }
  }

  // ---- Exact 8-Step ThreeBandEnvelopeFrontend ----
  function computeThreeBandEnvelope(windowPcm, sr) {
    var nSamples = windowPcm.length;
    var targetLen = Math.max(1, Math.round((nSamples * ENV_RATE_HZ) / sr));
    var out = new Float32Array(3 * targetLen);

    if (nSamples === 0 || !(sr > 0)) return out;

    // Step 1: Demean mono float32 window & normalize by population std
    var sum = 0.0;
    for (var i = 0; i < nSamples; i++) {
      sum += windowPcm[i];
    }
    var mean = sum / nSamples;
    var sig = new Float64Array(nSamples);
    var sqSum = 0.0;
    for (var i2 = 0; i2 < nSamples; i2++) {
      var d = windowPcm[i2] - mean;
      sig[i2] = d;
      sqSum += d * d;
    }
    var std = Math.sqrt(sqSum / nSamples);
    if (!(std > EPS_FLAT) || !isFinite(std)) {
      return out; // All zeros
    }
    var invStd = 1.0 / std;
    for (var i3 = 0; i3 < nSamples; i3++) {
      sig[i3] *= invStd;
    }

    // Step 2: target_len & max_usable
    var maxUsable = NYQUIST_GUARD * 0.5 * sr;

    // Step 3: Replicate-pad sig_norm on both sides & compute rfft
    var pad = Math.min(Math.max(nSamples, 16), Math.max(64, Math.round(0.004 * sr)));
    var paddedLen = nSamples + 2 * pad;
    var nFft = nextPow2(paddedLen);
    var halfFft = nFft >>> 1;

    var specRe = new Float64Array(nFft);
    var specIm = new Float64Array(nFft);
    var leftVal = sig[0];
    var rightVal = sig[nSamples - 1];
    for (var p = 0; p < pad; p++) {
      specRe[p] = leftVal;
    }
    specRe.set(sig, pad);
    for (var p2 = 0; p2 < pad; p2++) {
      specRe[pad + nSamples + p2] = rightVal;
    }

    fftRadix2(specRe, specIm, false);

    // Reusable buffers across the 3 bands
    var bandRe = new Float64Array(nFft);
    var bandIm = new Float64Array(nFft);
    var instPower = new Float64Array(nSamples);
    var envBand = new Float64Array(targetLen);
    var logEnv = new Float64Array(targetLen);
    var sortBuf = new Float64Array(targetLen);

    var srOverEnv = sr / ENV_RATE_HZ;
    var isIntegerHop = Math.abs(srOverEnv - Math.round(srOverEnv)) < 1e-6;
    var hop = Math.round(srOverEnv);
    var edgeFrames = Math.max(1, Math.round((EDGE_FRAMES_MS / 1000.0) * ENV_RATE_HZ));
    var freqStep = sr / nFft;
    var floorIdx = Math.max(0, Math.min(targetLen - 1, Math.round(FLOOR_QUANTILE * (targetLen - 1))));

    for (var b = 0; b < 3; b++) {
      var fLo = BANDS_KHZ[b][0] * 1000.0;
      var fHi = Math.min(BANDS_KHZ[b][1] * 1000.0, maxUsable);
      if (fHi <= fLo) {
        continue; // Invalid band -> stays zeros
      }

      // Step 4 & 5: Raised-cosine zero-phase mask + Hilbert analytic doubling
      var bw = Math.max(fHi - fLo, 50.0);
      var taper = Math.max(0.15 * bw, 100.0);
      var loOut = Math.max(0.0, fLo - taper);
      var hiOut = fHi + taper;

      bandRe.fill(0);
      bandIm.fill(0);

      var kStart = Math.max(0, Math.floor(loOut / freqStep));
      var kEnd = Math.min(halfFft, Math.ceil(hiOut / freqStep));
      for (var k = kStart; k <= kEnd; k++) {
        var f = k * freqStep;
        var mask = 0.0;
        if (f >= fLo && f <= fHi) {
          mask = 1.0;
        } else if (f > loOut && f < fLo && fLo > loOut) {
          mask = 0.5 * (1.0 - Math.cos((Math.PI * (f - loOut)) / (fLo - loOut)));
        } else if (f > fHi && f < hiOut && hiOut > fHi) {
          mask = 0.5 * (1.0 + Math.cos((Math.PI * (f - fHi)) / (hiOut - fHi)));
        }
        if (mask > 0.0) {
          // Positive freqs 1..(n_fft/2 - 1) multiplied by 2.0; DC & Nyquist unchanged
          var gain = (k > 0 && k < halfFft) ? (2.0 * mask) : mask;
          bandRe[k] = specRe[k] * gain;
          bandIm[k] = specIm[k] * gain;
        }
      }

      fftRadix2(bandRe, bandIm, true);

      // Slice [pad : pad + n_samples] and compute inst_power = re^2 + im^2
      for (var s = 0; s < nSamples; s++) {
        var r = bandRe[pad + s];
        var im = bandIm[pad + s];
        instPower[s] = r * r + im * im;
      }

      // Step 6: Pool inst_power to env_rate (1000 Hz) & sqrt
      if (isIntegerHop && hop > 0) {
        var invHop = 1.0 / hop;
        for (var t = 0; t < targetLen; t++) {
          var base = t * hop;
          var acc = 0.0;
          for (var h = 0; h < hop; h++) {
            var idx = base + h;
            acc += instPower[idx < nSamples ? idx : (nSamples - 1)];
          }
          var meanP = acc * invHop;
          envBand[t] = meanP > 0 ? Math.sqrt(meanP) : 0.0;
        }
      } else {
        for (var t2 = 0; t2 < targetLen; t2++) {
          var i0 = Math.floor((t2 * nSamples) / targetLen);
          var i1 = Math.ceil(((t2 + 1) * nSamples) / targetLen);
          if (i1 <= i0) i1 = i0 + 1;
          if (i1 > nSamples) i1 = nSamples;
          var acc2 = 0.0;
          for (var j = i0; j < i1; j++) {
            acc2 += instPower[j];
          }
          var meanP2 = acc2 / (i1 - i0);
          envBand[t2] = meanP2 > 0 ? Math.sqrt(meanP2) : 0.0;
        }
      }

      // Step 7: Edge suppression (edge_frames = 2)
      if (targetLen > 2 * edgeFrames) {
        var leftEdge = envBand[edgeFrames];
        var rightEdge = envBand[targetLen - edgeFrames - 1];
        for (var e = 0; e < edgeFrames; e++) {
          envBand[e] = leftEdge;
          envBand[targetLen - 1 - e] = rightEdge;
        }
      }

      // Step 8: Scale-invariant per-band log floor subtraction (_log_floor_rel)
      var bandScale = 0.0;
      for (var t3 = 0; t3 < targetLen; t3++) {
        if (envBand[t3] > bandScale) bandScale = envBand[t3];
      }
      if (!(bandScale > 1e-12)) {
        continue; // Band dead -> zeros
      }
      var invBandScale = 1.0 / bandScale;
      for (var t4 = 0; t4 < targetLen; t4++) {
        var normEnv = envBand[t4] * invBandScale;
        var lv = Math.log((normEnv > 0 ? normEnv : 0) + LOG_EPS);
        logEnv[t4] = lv;
        sortBuf[t4] = lv;
      }
      sortBuf.sort();
      var floorVal = sortBuf[floorIdx];
      var bandOffset = b * targetLen;
      for (var t5 = 0; t5 < targetLen; t5++) {
        out[bandOffset + t5] = logEnv[t5] - floorVal;
      }
    }

    return out;
  }

  // ---- Peak Picking with Parabolic Sub-ms Interpolation & Greedy NMS ----
  function pickPeaks(prob, thr, minSepFrames, maxPeaks, rateHz) {
    var n = prob.length;
    if (n === 0) return [];
    var candidates = [];
    for (var i = 0; i < n; i++) {
      var v = prob[i];
      if (v < thr) continue;
      var left = i > 0 ? prob[i - 1] : -1;
      var right = i + 1 < n ? prob[i + 1] : -1;
      if (v >= left && v >= right) {
        var delta = 0;
        if (i > 0 && i + 1 < n) {
          var denom = left - 2 * v + right;
          if (Math.abs(denom) > 1e-12) {
            delta = 0.5 * (left - right) / denom;
            if (delta < -0.5) delta = -0.5;
            if (delta > 0.5) delta = 0.5;
          }
        }
        candidates.push({
          idx: i,
          t: Math.max(0, (i + delta) / rateHz),
          p: v
        });
      }
    }

    // Sort descending by probability for greedy NMS
    candidates.sort(function (a, b) {
      return b.p - a.p;
    });

    var kept = [];
    for (var c = 0; c < candidates.length && kept.length < maxPeaks; c++) {
      var cand = candidates[c];
      var tooClose = false;
      for (var k = 0; k < kept.length; k++) {
        if (Math.abs(cand.idx - kept[k].idx) < minSepFrames) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) kept.push(cand);
    }

    kept.sort(function (a, b) {
      return a.t - b.t;
    });

    return kept.map(function (pk) {
      return {
        t: Math.round(pk.t * 10000) / 10000,
        p: Math.round(pk.p * 10000) / 10000
      };
    });
  }

  // ---- Downsample 1000 Hz Curves to 200 Hz (max-pool for probs, mean for env) ----
  function downsampleMax(arr, targetLen) {
    var n = arr.length;
    if (n === 0 || targetLen <= 0) return [];
    var out = new Array(targetLen);
    var ratio = n / targetLen;
    for (var i = 0; i < targetLen; i++) {
      var i0 = Math.floor(i * ratio);
      var i1 = Math.max(i0 + 1, Math.min(n, Math.floor((i + 1) * ratio)));
      var mx = arr[i0];
      for (var j = i0 + 1; j < i1; j++) {
        if (arr[j] > mx) mx = arr[j];
      }
      out[i] = Math.round(mx * 10000) / 10000;
    }
    return out;
  }

  function downsampleMean(arr, targetLen) {
    var n = arr.length;
    if (n === 0 || targetLen <= 0) return [];
    var out = new Array(targetLen);
    var ratio = n / targetLen;
    for (var i = 0; i < targetLen; i++) {
      var i0 = Math.floor(i * ratio);
      var i1 = Math.max(i0 + 1, Math.min(n, Math.floor((i + 1) * ratio)));
      var acc = 0;
      for (var j = i0; j < i1; j++) acc += arr[j];
      out[i] = Math.round((acc / (i1 - i0)) * 10000) / 10000;
    }
    return out;
  }

  // ---- Base64 Helpers ----
  function bytesToBase64(bytes) {
    var chunkSize = 0x8000;
    var parts = [];
    for (var i = 0; i < bytes.length; i += chunkSize) {
      var sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
      parts.push(String.fromCharCode.apply(null, sub));
    }
    return btoa(parts.join(""));
  }

  function base64ToBytes(b64) {
    var cleaned = String(b64 || "").trim();
    var comma = cleaned.indexOf(",");
    if (comma !== -1 && cleaned.slice(0, comma).indexOf("base64") !== -1) {
      cleaned = cleaned.slice(comma + 1);
    }
    var bin = atob(cleaned.replace(/\s+/g, ""));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i) & 255;
    }
    return out;
  }

  // ---- Fast Pure-JS WAV Decoder (16/24/32-bit PCM & 32-bit float) ----
  function decodeWavBytes(bytes) {
    if (!bytes || bytes.length < 44) return null;
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Check "RIFF" and "WAVE"
    if (dv.getUint32(0, false) !== 0x52494646 || dv.getUint32(8, false) !== 0x57415645) {
      return null;
    }
    var audioFormat = 1;
    var numChannels = 1;
    var sampleRate = 48000;
    var bitsPerSample = 16;
    var dataOffset = -1;
    var dataSize = 0;

    var pos = 12;
    while (pos + 8 <= bytes.length) {
      var chunkId = dv.getUint32(pos, false);
      var chunkSize = dv.getUint32(pos + 4, true);
      if (chunkId === 0x666d7420) { // "fmt "
        audioFormat = dv.getUint16(pos + 8, true);
        numChannels = dv.getUint16(pos + 10, true);
        sampleRate = dv.getUint32(pos + 12, true);
        bitsPerSample = dv.getUint16(pos + 22, true);
      } else if (chunkId === 0x64617461) { // "data"
        dataOffset = pos + 8;
        dataSize = Math.min(chunkSize, bytes.length - dataOffset);
        break;
      }
      pos += 8 + chunkSize + (chunkSize & 1);
    }

    if (dataOffset < 0 || dataSize <= 0 || numChannels < 1) return null;
    var bytesPerSample = bitsPerSample >> 3;
    var frameBytes = bytesPerSample * numChannels;
    if (frameBytes <= 0) return null;
    var nFrames = Math.floor(dataSize / frameBytes);
    var mono = new Float32Array(nFrames);
    var invCh = 1.0 / numChannels;

    if (audioFormat === 1 && bitsPerSample === 16) {
      for (var i = 0; i < nFrames; i++) {
        var acc = 0;
        var base = dataOffset + i * frameBytes;
        for (var ch = 0; ch < numChannels; ch++) {
          acc += dv.getInt16(base + ch * 2, true) / 32768.0;
        }
        mono[i] = acc * invCh;
      }
    } else if (audioFormat === 3 && bitsPerSample === 32) {
      for (var i2 = 0; i2 < nFrames; i2++) {
        var acc2 = 0;
        var base2 = dataOffset + i2 * frameBytes;
        for (var ch2 = 0; ch2 < numChannels; ch2++) {
          acc2 += dv.getFloat32(base2 + ch2 * 4, true);
        }
        mono[i2] = acc2 * invCh;
      }
    } else if (audioFormat === 1 && bitsPerSample === 32) {
      for (var i3 = 0; i3 < nFrames; i3++) {
        var acc3 = 0;
        var base3 = dataOffset + i3 * frameBytes;
        for (var ch3 = 0; ch3 < numChannels; ch3++) {
          acc3 += dv.getInt32(base3 + ch3 * 4, true) / 2147483648.0;
        }
        mono[i3] = acc3 * invCh;
      }
    } else {
      return null;
    }

    return { samples: mono, sampleRate: sampleRate };
  }

  // ---- Encode Mono Float32 PCM to 16-bit WAV Base64 ----
  function encodeWavBase64(samples, sampleRate) {
    var n = samples.length;
    var peak = 0;
    for (var i = 0; i < n; i++) {
      var a = Math.abs(samples[i]);
      if (a > peak) peak = a;
    }
    var gain = peak > 1e-6 ? (0.92 / peak) : 1.0;

    var buf = new ArrayBuffer(44 + n * 2);
    var dv = new DataView(buf);
    function writeStr(off, s) {
      for (var k = 0; k < s.length; k++) dv.setUint8(off + k, s.charCodeAt(k));
    }
    writeStr(0, "RIFF");
    dv.setUint32(4, 36 + n * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true); // PCM
    dv.setUint16(22, 1, true); // Mono
    dv.setUint32(24, Math.round(sampleRate), true);
    dv.setUint32(28, Math.round(sampleRate) * 2, true);
    dv.setUint16(32, 2, true);
    dv.setUint16(34, 16, true);
    writeStr(36, "data");
    dv.setUint32(40, n * 2, true);

    var off = 44;
    for (var j = 0; j < n; j++) {
      var v = samples[j] * gain;
      if (v > 1) v = 1;
      if (v < -1) v = -1;
      dv.setInt16(off, v < 0 ? Math.round(v * 32768) : Math.round(v * 32767), true);
      off += 2;
    }
    return bytesToBase64(new Uint8Array(buf));
  }

  // ---- Compute 64x300 uint8 Log-Spectrogram (2-24 kHz) ----
  function computeSpectrogram64x300(samples, sr) {
    var nFreq = 64;
    var nTime = 300;
    var nFft = 512;
    var half = nFft >>> 1;
    var nSamples = samples.length;
    var fMin = 2000.0;
    var fMax = Math.min(24000.0, sr * 0.5);

    var hann = new Float64Array(nFft);
    for (var w = 0; w < nFft; w++) {
      hann[w] = 0.5 * (1.0 - Math.cos((2 * Math.PI * w) / (nFft - 1)));
    }

    var re = new Float64Array(nFft);
    var im = new Float64Array(nFft);
    var dbGrid = new Float32Array(nFreq * nTime);
    var binFreq = sr / nFft;

    // Precompute bin ranges for each of the 64 rows (ascending 2-24 kHz)
    var rowBinLo = new Int32Array(nFreq);
    var rowBinHi = new Int32Array(nFreq);
    for (var r = 0; r < nFreq; r++) {
      var f0 = fMin + ((fMax - fMin) * r) / nFreq;
      var f1 = fMin + ((fMax - fMin) * (r + 1)) / nFreq;
      var b0 = Math.max(1, Math.min(half, Math.floor(f0 / binFreq)));
      var b1 = Math.max(b0 + 1, Math.min(half + 1, Math.ceil(f1 / binFreq)));
      rowBinLo[r] = b0;
      rowBinHi[r] = b1;
    }

    var step = Math.max(1, (nSamples - nFft) / Math.max(1, nTime - 1));
    for (var col = 0; col < nTime; col++) {
      var start = Math.max(0, Math.min(nSamples - nFft, Math.floor(col * step)));
      for (var i = 0; i < nFft; i++) {
        re[i] = (start + i < nSamples ? samples[start + i] : 0) * hann[i];
        im[i] = 0;
      }
      fftRadix2(re, im, false);
      for (var row = 0; row < nFreq; row++) {
        var bLo = rowBinLo[row];
        var bHi = rowBinHi[row];
        var pSum = 0;
        for (var b = bLo; b < bHi; b++) {
          pSum += re[b] * re[b] + im[b] * im[b];
        }
        var pMean = pSum / Math.max(1, bHi - bLo);
        dbGrid[row * nTime + col] = 10.0 * Math.log10(pMean + 1e-12);
      }
    }

    // Robust percentile scaling (12th to 99.5th)
    var sampleVals = new Float32Array(Math.floor(dbGrid.length / 4));
    for (var s = 0; s < sampleVals.length; s++) {
      sampleVals[s] = dbGrid[s * 4];
    }
    sampleVals.sort();
    var pLo = sampleVals[Math.floor(sampleVals.length * 0.12)] || -80;
    var pHi = sampleVals[Math.floor(sampleVals.length * 0.995)] || -10;
    var span = Math.max(6.0, pHi - pLo);

    var u8 = new Uint8Array(nFreq * nTime);
    for (var k = 0; k < dbGrid.length; k++) {
      var norm = (dbGrid[k] - pLo) / span;
      if (norm < 0) norm = 0;
      if (norm > 1) norm = 1;
      u8[k] = Math.round(norm * 255);
    }

    return {
      b64: bytesToBase64(u8),
      shape: [nFreq, nTime],
      minHz: fMin,
      maxHz: fMax
    };
  }

  // ---- Lightweight Song Band (120-1,500 Hz) & SOFAR Infrasound (10-120 Hz) ----
  function decimateMean(samples, factor) {
    var f = Math.max(1, Math.floor(factor));
    var outLen = Math.floor(samples.length / f);
    var out = new Float32Array(outLen);
    var invF = 1.0 / f;
    for (var i = 0; i < outLen; i++) {
      var acc = 0;
      var base = i * f;
      for (var k = 0; k < f; k++) acc += samples[base + k];
      out[i] = acc * invF;
    }
    return out;
  }

  function computeSongBandSummary(samples, sr, durationS) {
    var factor = Math.max(1, Math.floor(sr / 6000));
    var dec = decimateMean(samples, factor);
    var decSr = sr / factor;
    var nFft = 512;
    var nFrames = 120;
    var binHz = decSr / nFft;
    var bLo = Math.max(1, Math.floor(120.0 / binHz));
    var bHi = Math.min((nFft >>> 1) - 1, Math.ceil(1500.0 / binHz));

    var hann = new Float64Array(nFft);
    for (var w = 0; w < nFft; w++) {
      hann[w] = 0.5 * (1.0 - Math.cos((2 * Math.PI * w) / (nFft - 1)));
    }
    var re = new Float64Array(nFft);
    var im = new Float64Array(nFft);
    var rawEnv = new Float32Array(nFrames);
    var freqTrack = new Array(nFrames);
    var tonalityArr = new Float32Array(nFrames);
    var binCount = Math.max(1, bHi - bLo + 1);
    var magBuf = new Float64Array(binCount);

    var bestTonality = 0;
    var bestPeakHz = 0;
    var step = Math.max(1, (dec.length - nFft) / Math.max(1, nFrames - 1));

    for (var f = 0; f < nFrames; f++) {
      var start = Math.max(0, Math.min(dec.length - nFft, Math.floor(f * step)));
      for (var i = 0; i < nFft; i++) {
        re[i] = (start + i < dec.length ? dec[start + i] : 0) * hann[i];
        im[i] = 0;
      }
      fftRadix2(re, im, false);
      var maxP = 0;
      var maxBin = bLo;
      var sumP = 0;
      for (var b = bLo; b <= bHi; b++) {
        var p = re[b] * re[b] + im[b] * im[b];
        magBuf[b - bLo] = p;
        sumP += p;
        if (p > maxP) {
          maxP = p;
          maxBin = b;
        }
      }
      rawEnv[f] = Math.sqrt(sumP / binCount);
      magBuf.sort();
      var medP = magBuf[Math.floor(binCount * 0.5)] + 1e-12;
      var tonDb = 10.0 * Math.log10((maxP + 1e-12) / medP);
      tonalityArr[f] = tonDb;
      var fHz = maxBin * binHz;
      freqTrack[f] = tonDb >= 10.0 ? Math.round(fHz * 10) / 10 : 0;
      if (tonDb > bestTonality) {
        bestTonality = tonDb;
        bestPeakHz = fHz;
      }
    }

    var envMax = 0;
    for (var e = 0; e < nFrames; e++) {
      if (rawEnv[e] > envMax) envMax = rawEnv[e];
    }
    var envelope = new Array(nFrames);
    for (var e2 = 0; e2 < nFrames; e2++) {
      envelope[e2] = envMax > 1e-12 ? Math.round((rawEnv[e2] / envMax) * 1000) / 1000 : 0;
    }

    // Group contiguous tonal units (>= 15 dB for >= 0.20 s)
    var units = [];
    var uStart = -1;
    for (var u = 0; u <= nFrames; u++) {
      var active = u < nFrames && tonalityArr[u] >= 15.0 && freqTrack[u] >= 120;
      if (active && uStart < 0) {
        uStart = u;
      } else if (!active && uStart >= 0) {
        var sS = (uStart / nFrames) * durationS;
        var eS = (u / nFrames) * durationS;
        if (eS - sS >= 0.20) {
          var f0 = freqTrack[uStart];
          var f1 = freqTrack[u - 1];
          var fPk = f0;
          var tPk = 0;
          for (var j = uStart; j < u; j++) {
            if (tonalityArr[j] > tPk) {
              tPk = tonalityArr[j];
              fPk = freqTrack[j];
            }
          }
          units.push({
            start_s: Math.round(sS * 100) / 100,
            end_s: Math.round(eS * 100) / 100,
            f_start_hz: Math.round(f0),
            f_end_hz: Math.round(f1),
            f_peak_hz: Math.round(fPk),
            tonality_db: Math.round(tPk * 10) / 10
          });
        }
        uStart = -1;
      }
    }

    var songStatus = "quiet";
    if (units.length >= 1 && bestTonality >= 18.0) songStatus = "active_song";
    else if (bestTonality >= 14.0 || units.length >= 1) songStatus = "faint_moan";

    var contour = "Quiet band";
    if (units.length > 0) {
      var df = units[0].f_end_hz - units[0].f_start_hz;
      contour = df > 35 ? "Upsweep" : (df < -35 ? "Downsweep" : "Tonal moan");
    } else if (songStatus === "faint_moan") {
      contour = "Faint tonal";
    }

    return {
      envelope: envelope,
      freq_track_hz: freqTrack,
      units: units,
      n_units: units.length,
      peak_hz: bestPeakHz > 0 ? Math.round(bestPeakHz * 10) / 10 : null,
      peak_tonality_db: Math.round(bestTonality * 10) / 10,
      dominant_contour: contour,
      song_status: songStatus,
      range_note: "On-device browser 120–1,500 Hz harmonic song scan (zero server upload)."
    };
  }

  function computeInfrasoundSummary(samples, sr, durationS) {
    var factor = Math.max(1, Math.floor(sr / 600));
    var dec = decimateMean(samples, factor);
    var decSr = sr / factor;
    var nFft = 512;
    var nFrames = 120;
    var binHz = decSr / nFft;
    var bLo = Math.max(1, Math.floor(10.0 / binHz));
    var bHi = Math.min((nFft >>> 1) - 1, Math.ceil(120.0 / binHz));
    var bPulseLo = Math.max(1, Math.floor(14.0 / binHz));
    var bPulseHi = Math.min((nFft >>> 1) - 1, Math.ceil(32.0 / binHz));

    var hann = new Float64Array(nFft);
    for (var w = 0; w < nFft; w++) {
      hann[w] = 0.5 * (1.0 - Math.cos((2 * Math.PI * w) / (nFft - 1)));
    }
    var re = new Float64Array(nFft);
    var im = new Float64Array(nFft);
    var rawEnv = new Float32Array(nFrames);
    var pulseEnv = new Float32Array(nFrames);
    var step = Math.max(1, (dec.length - nFft) / Math.max(1, nFrames - 1));

    var globalMaxP = 0;
    var globalPeakHz = 20.0;

    for (var f = 0; f < nFrames; f++) {
      var start = Math.max(0, Math.min(dec.length - nFft, Math.floor(f * step)));
      for (var i = 0; i < nFft; i++) {
        re[i] = (start + i < dec.length ? dec[start + i] : 0) * hann[i];
        im[i] = 0;
      }
      fftRadix2(re, im, false);
      var sumP = 0;
      var sumPulse = 0;
      for (var b = bLo; b <= bHi; b++) {
        var p = re[b] * re[b] + im[b] * im[b];
        sumP += p;
        if (b >= bPulseLo && b <= bPulseHi) sumPulse += p;
        if (p > globalMaxP) {
          globalMaxP = p;
          globalPeakHz = b * binHz;
        }
      }
      rawEnv[f] = Math.sqrt(sumP / Math.max(1, bHi - bLo + 1));
      pulseEnv[f] = Math.sqrt(sumPulse / Math.max(1, bPulseHi - bPulseLo + 1));
    }

    var sorted = new Float32Array(rawEnv);
    sorted.sort();
    var med = sorted[Math.floor(nFrames * 0.5)] + 1e-12;
    var maxE = sorted[nFrames - 1] + 1e-12;
    var snrDb = 20.0 * Math.log10(maxE / med);

    var envelope = new Array(nFrames);
    for (var e = 0; e < nFrames; e++) {
      envelope[e] = maxE > 1e-12 ? Math.round((rawEnv[e] / maxE) * 1000) / 1000 : 0;
    }

    // Detect 14-32 Hz baleen pulses above 2.5x median
    var pSorted = new Float32Array(pulseEnv);
    pSorted.sort();
    var pMed = pSorted[Math.floor(nFrames * 0.5)] + 1e-12;
    var pulseTimes = [];
    var minGapFrames = Math.max(4, Math.round((0.4 / durationS) * nFrames));
    var lastPulse = -minGapFrames;
    for (var k = 1; k < nFrames - 1; k++) {
      if (
        pulseEnv[k] > pMed * 2.5 &&
        pulseEnv[k] >= pulseEnv[k - 1] &&
        pulseEnv[k] >= pulseEnv[k + 1] &&
        k - lastPulse >= minGapFrames
      ) {
        pulseTimes.push(Math.round(((k / nFrames) * durationS) * 100) / 100);
        lastPulse = k;
      }
    }

    var status = (pulseTimes.length >= 1 && snrDb >= 6.0)
      ? "active_call"
      : (snrDb >= 3.0 ? "elevated_hum" : "quiet");

    return {
      envelope: envelope,
      peak_freq_hz: Math.round(globalPeakHz * 10) / 10,
      snr_db: Math.round(snrDb * 10) / 10,
      pulse_times_s: pulseTimes,
      n_pulses: pulseTimes.length,
      sofar_status: status,
      status: status,
      has_call: status === "active_call",
      range_note: "On-device browser 10–120 Hz SOFAR waveguide scan (zero server upload)."
    };
  }

  // ---- Simple Resampler (Linear) if Sample Rate < 32 kHz ----
  function resampleLinear(samples, srcSr, dstSr) {
    if (Math.abs(srcSr - dstSr) < 1) return samples;
    var outLen = Math.max(1, Math.round((samples.length * dstSr) / srcSr));
    var out = new Float32Array(outLen);
    var ratio = srcSr / dstSr;
    var lastIdx = samples.length - 1;
    for (var i = 0; i < outLen; i++) {
      var pos = i * ratio;
      var i0 = Math.floor(pos);
      var i1 = i0 < lastIdx ? i0 + 1 : lastIdx;
      var frac = pos - i0;
      out[i] = samples[i0] * (1 - frac) + samples[i1] * frac;
    }
    return out;
  }

  // ---- Session Loader ----
  function configureOrtEnv() {
    if (typeof root.ort === "undefined" || !root.ort || !root.ort.env) {
      throw new Error("onnxruntime-web (ort) is not loaded.");
    }
    root.ort.env.wasm.wasmPaths = WASM_PATHS;
    root.ort.env.wasm.numThreads = 1;
    root.ort.env.wasm.proxy = false;
  }

  async function ensureLoaded(onProgress) {
    if (sessionCache) {
      if (typeof onProgress === "function") {
        onProgress({ phase: "ready", pct: 100, message: "ONNX ready" });
      }
      return sessionCache;
    }
    if (sessionLoadPromise) {
      return sessionLoadPromise;
    }

    sessionLoadPromise = (async function () {
      configureOrtEnv();
      if (typeof onProgress === "function") {
        onProgress({ phase: "download", pct: 2, loadedBytes: 0, totalBytes: MODEL_SIZE_BYTES, message: "Downloading 10.4 MB ONNX model…" });
      }

      var res = await fetch(ONNX_URL, { mode: "cors" });
      if (!res.ok) {
        throw new Error("Failed to download ONNX model (HTTP " + res.status + ")");
      }

      var totalBytes = Number(res.headers.get("content-length")) || MODEL_SIZE_BYTES;
      var modelBytes;

      if (res.body && typeof res.body.getReader === "function") {
        var reader = res.body.getReader();
        var chunks = [];
        var loaded = 0;
        while (true) {
          var step = await reader.read();
          if (step.done) break;
          if (step.value) {
            chunks.push(step.value);
            loaded += step.value.byteLength;
            if (typeof onProgress === "function") {
              var pct = Math.min(92, Math.max(2, Math.round((loaded / totalBytes) * 90)));
              onProgress({
                phase: "download",
                pct: pct,
                loadedBytes: loaded,
                totalBytes: totalBytes,
                message: "Loading ONNX (" + (loaded / 1048576).toFixed(1) + " / " + (totalBytes / 1048576).toFixed(1) + " MB)…"
              });
            }
          }
        }
        modelBytes = new Uint8Array(loaded);
        var off = 0;
        for (var i = 0; i < chunks.length; i++) {
          modelBytes.set(chunks[i], off);
          off += chunks[i].byteLength;
        }
      } else {
        var ab = await res.arrayBuffer();
        modelBytes = new Uint8Array(ab);
      }

      if (typeof onProgress === "function") {
        onProgress({ phase: "compile", pct: 95, message: "Initializing WASM runtime…" });
      }

      var session = await root.ort.InferenceSession.create(modelBytes, {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all"
      });
      sessionCache = session;

      if (typeof onProgress === "function") {
        onProgress({ phase: "ready", pct: 100, message: "PhaseHunter-Coda v3 ONNX ready" });
      }
      return session;
    })();

    try {
      return await sessionLoadPromise;
    } catch (err) {
      sessionLoadPromise = null;
      throw err;
    }
  }

  // ---- Core On-Device Inference on Mono PCM ----
  async function analyzePcm(rawSamples, rawSr, opts, onProgress) {
    opts = opts || {};
    var session = await ensureLoaded(onProgress);
    var t0 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();

    var sr = rawSr > 0 ? rawSr : 48000;
    var samples = rawSamples instanceof Float32Array ? rawSamples : new Float32Array(rawSamples);

    // Ensure sample rate is >= 32 kHz (resample to 48 kHz if lower, or cap duration at 18 s)
    if (sr < 32000) {
      samples = resampleLinear(samples, sr, 48000);
      sr = 48000;
    }
    var maxSamples = Math.round(18.0 * sr);
    if (samples.length > maxSamples) {
      samples = samples.subarray(0, maxSamples);
    }

    var nSamples = samples.length;
    var durationS = nSamples / sr;
    var winN = Math.round(WINDOW_S * sr);
    var hopN = Math.round(HOP_S * sr);

    // Build overlapping 3.0 s window starts (hop 1.5 s, trailing window [N-winN:N])
    var starts = [];
    if (nSamples <= winN) {
      starts.push(0);
    } else {
      for (var st = 0; st + winN <= nSamples; st += hopN) {
        starts.push(st);
      }
      var lastStart = nSamples - winN;
      if (starts[starts.length - 1] !== lastStart) {
        starts.push(lastStart);
      }
    }

    var nWin = starts.length;
    var batchEnv = new Float32Array(nWin * 3 * WINDOW_FRAMES);
    var winBuf = new Float32Array(winN);

    for (var w = 0; w < nWin; w++) {
      var s0 = starts[w];
      winBuf.fill(0);
      var copyLen = Math.min(winN, nSamples - s0);
      if (copyLen > 0) {
        winBuf.set(samples.subarray(s0, s0 + copyLen), 0);
      }
      var envW = computeThreeBandEnvelope(winBuf, sr);
      batchEnv.set(envW, w * 3 * WINDOW_FRAMES);
    }

    // Single batched WASM ONNX call: env [W, 3, 3000] -> frame_probs [W, 3, 3000], window_presence [W, 3]
    var inputTensor = new root.ort.Tensor("float32", batchEnv, [nWin, 3, WINDOW_FRAMES]);
    var outputs = await session.run({ env: inputTensor });
    var frameProbsData = outputs.frame_probs.data;
    var winPresData = outputs.window_presence.data;

    // Merge frame_probs by elementwise max across windows
    var totalFrames = Math.max(WINDOW_FRAMES, Math.round(durationS * ENV_RATE_HZ));
    var mergedClick = new Float32Array(totalFrames);
    var mergedCodaStart = new Float32Array(totalFrames);
    var mergedCodaEnd = new Float32Array(totalFrames);

    // Also stitch 3-band envelopes for UI plotting
    var mergedEnv = [
      new Float32Array(totalFrames),
      new Float32Array(totalFrames),
      new Float32Array(totalFrames)
    ];
    var envCounts = new Float32Array(totalFrames);

    var maxPClickPresent = 0;
    var maxPCodaStartPresent = 0;
    var maxPCodaEndPresent = 0;

    for (var w2 = 0; w2 < nWin; w2++) {
      var pClickW = winPresData[w2 * 3 + 0];
      var pCodaW = winPresData[w2 * 3 + 1];
      var pEndW = winPresData[w2 * 3 + 2];
      if (pClickW > maxPClickPresent) maxPClickPresent = pClickW;
      if (pCodaW > maxPCodaStartPresent) maxPCodaStartPresent = pCodaW;
      if (pEndW > maxPCodaEndPresent) maxPCodaEndPresent = pEndW;

      var f0 = Math.round((starts[w2] * ENV_RATE_HZ) / sr);
      var fpBase = w2 * 3 * WINDOW_FRAMES;
      var envBase = w2 * 3 * WINDOW_FRAMES;

      for (var t = 0; t < WINDOW_FRAMES; t++) {
        var gf = f0 + t;
        if (gf >= totalFrames) break;
        var pc = frameProbsData[fpBase + t];
        var ps = frameProbsData[fpBase + WINDOW_FRAMES + t];
        var pe = frameProbsData[fpBase + 2 * WINDOW_FRAMES + t];
        if (pc > mergedClick[gf]) mergedClick[gf] = pc;
        if (ps > mergedCodaStart[gf]) mergedCodaStart[gf] = ps;
        if (pe > mergedCodaEnd[gf]) mergedCodaEnd[gf] = pe;

        mergedEnv[0][gf] += batchEnv[envBase + t];
        mergedEnv[1][gf] += batchEnv[envBase + WINDOW_FRAMES + t];
        mergedEnv[2][gf] += batchEnv[envBase + 2 * WINDOW_FRAMES + t];
        envCounts[gf] += 1;
      }
    }

    for (var gf2 = 0; gf2 < totalFrames; gf2++) {
      var cnt = envCounts[gf2];
      if (cnt > 1) {
        mergedEnv[0][gf2] /= cnt;
        mergedEnv[1][gf2] /= cnt;
        mergedEnv[2][gf2] /= cnt;
      }
    }

    // Trim to actual clip duration frames
    var actualFrames = Math.max(1, Math.min(totalFrames, Math.round(durationS * ENV_RATE_HZ)));
    var click1k = mergedClick.subarray(0, actualFrames);
    var coda1k = mergedCodaStart.subarray(0, actualFrames);

    // Peak picking (exact spec thresholds & presence gate)
    var clicks = pickPeaks(click1k, CLICK_THR, CLICK_MIN_SEP_MS, CLICK_MAX_PEAKS, ENV_RATE_HZ);
    var codaStarts = maxPCodaStartPresent >= CODA_THR
      ? pickPeaks(coda1k, CODA_THR, CODA_MIN_SEP_MS, CODA_MAX_PEAKS, ENV_RATE_HZ)
      : [];

    // Downsample to plot_hz = 200 for UI curves
    var plotLen = Math.max(1, Math.round(durationS * PLOT_HZ));
    var clickProbPlot = downsampleMax(click1k, plotLen);
    var codaProbPlot = downsampleMax(coda1k, plotLen);
    var envBandsPlot = [
      downsampleMean(mergedEnv[0].subarray(0, actualFrames), plotLen),
      downsampleMean(mergedEnv[1].subarray(0, actualFrames), plotLen),
      downsampleMean(mergedEnv[2].subarray(0, actualFrames), plotLen)
    ];

    var t1 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    var inferenceMs = Math.round((t1 - t0) * 10) / 10;

    if (opts.skipSpectrogramAndWav) {
      return {
        duration_s: Math.round(durationS * 1000) / 1000,
        sample_rate_hz: Math.round(sr),
        plot_hz: PLOT_HZ,
        click_prob: clickProbPlot,
        coda_prob: codaProbPlot,
        env_bands: envBandsPlot,
        clicks: clicks,
        coda_starts: codaStarts,
        max_p_coda_present: Math.round(maxPCodaStartPresent * 10000) / 10000,
        max_p_click_present: Math.round(maxPClickPresent * 10000) / 10000,
        window_presence: [
          Math.round(maxPClickPresent * 10000) / 10000,
          Math.round(maxPCodaStartPresent * 10000) / 10000,
          Math.round(maxPCodaEndPresent * 10000) / 10000
        ],
        click_threshold: CLICK_THR,
        coda_threshold: CODA_THR,
        inference_engine: "onnx_browser",
        server_ms: 0,
        inference_ms: inferenceMs,
        model_version: MODEL_VERSION
      };
    }

    // Full standalone payload for zero-server local file analysis
    var spec = computeSpectrogram64x300(samples, sr);
    var wavB64 = encodeWavBase64(samples, sr);
    var songBand = computeSongBandSummary(samples, sr, durationS);
    var infrasound = computeInfrasoundSummary(samples, sr, durationS);

    var nClicks = clicks.length;
    var nCodas = codaStarts.length;
    var caveat = "Acoustic pattern match from cetacean bioacoustics literature — not a literal translation.";
    var interpretation;
    if (nCodas > 0 && maxPCodaStartPresent >= CODA_THR) {
      interpretation = {
        headline: "On-Device ONNX: Sperm Whale Coda (" + nCodas + " start" + (nCodas === 1 ? "" : "s") + ")",
        category: "social_coda",
        confidence_label: maxPCodaStartPresent >= 0.75 ? "High" : "Moderate",
        summary: "PhaseHunter-Coda v3 running locally in your browser detected " + nClicks + " clicks and " + nCodas + " coda start(s) (max P(coda)=" + (maxPCodaStartPresent * 100).toFixed(1) + "%) in " + Math.round(inferenceMs) + " ms with 0 ms server time.",
        evidence_bullets: [
          nClicks + " broadband clicks & " + nCodas + " coda start(s) detected on-device",
          "Max coda presence probability p=" + maxPCodaStartPresent.toFixed(3),
          "Zero-server WASM inference (" + Math.round(inferenceMs) + " ms local, 0 ms server)"
        ],
        caveat: caveat
      };
    } else if (nClicks >= 3) {
      interpretation = {
        headline: "On-Device ONNX: Echolocation Click Train (" + nClicks + " clicks)",
        category: "echolocation_clicks",
        confidence_label: maxPClickPresent >= 0.75 ? "High" : "Moderate",
        summary: "PhaseHunter-Coda v3 running locally in your browser detected " + nClicks + " impulsive clicks without a confirmed social coda start (max P(coda)=" + (maxPCodaStartPresent * 100).toFixed(1) + "%).",
        evidence_bullets: [
          nClicks + " clicks detected over " + durationS.toFixed(1) + " s on-device",
          "Max coda presence probability p=" + maxPCodaStartPresent.toFixed(3),
          "Zero-server WASM inference (" + Math.round(inferenceMs) + " ms local, 0 ms server)"
        ],
        caveat: caveat
      };
    } else {
      interpretation = {
        headline: "On-Device ONNX: Quiet Ocean Window",
        category: "ambient_quiet",
        confidence_label: "High",
        summary: "No sperm whale codas detected locally in this " + durationS.toFixed(1) + " s clip (" + nClicks + " click candidate(s), max P(coda)=" + (maxPCodaStartPresent * 100).toFixed(1) + "%).",
        evidence_bullets: [
          nClicks + " click(s) above threshold; max P(coda)=" + maxPCodaStartPresent.toFixed(3),
          "Analyzed 100% locally in browser WASM (zero audio uploaded)",
          "Inference time: " + Math.round(inferenceMs) + " ms local · 0 ms server"
        ],
        caveat: caveat
      };
    }

    return {
      ok: true,
      is_upload: Boolean(opts.is_upload !== undefined ? opts.is_upload : true),
      mode: opts.mode || "UPLOAD",
      preset: opts.preset || "upload",
      offset_s: typeof opts.offset_s === "number" ? opts.offset_s : 0,
      filename: opts.filename || "local_audio.wav",
      source_label: opts.source_label || (opts.filename ? (opts.filename + " (On-Device ONNX)") : "Local Audio (On-Device ONNX)"),
      title: opts.filename || "On-Device ONNX Audio",
      duration_s: Math.round(durationS * 1000) / 1000,
      sample_rate_hz: Math.round(sr),
      plot_hz: PLOT_HZ,
      spectrogram_b64: spec.b64,
      spec_u8_b64: spec.b64,
      spectrogram_shape: spec.shape,
      spec_min_hz: spec.minHz,
      spec_max_hz: spec.maxHz,
      spec_freq_order: "asc",
      audio_wav_b64: wavB64,
      click_prob: clickProbPlot,
      coda_prob: codaProbPlot,
      env_bands: envBandsPlot,
      clicks: clicks,
      coda_starts: codaStarts,
      codas: [],
      max_p_coda_present: Math.round(maxPCodaStartPresent * 10000) / 10000,
      max_p_click_present: Math.round(maxPClickPresent * 10000) / 10000,
      window_presence: [
        Math.round(maxPClickPresent * 10000) / 10000,
        Math.round(maxPCodaStartPresent * 10000) / 10000,
        Math.round(maxPCodaEndPresent * 10000) / 10000
      ],
      click_threshold: CLICK_THR,
      coda_threshold: CODA_THR,
      song_band: songBand,
      infrasound: infrasound,
      inference_engine: "onnx_browser",
      server_ms: 0,
      inference_ms: inferenceMs,
      model_version: MODEL_VERSION,
      interpretation: interpretation,
      utc_timestamp: new Date().toISOString()
    };
  }

  // ---- Helper: Decode AudioBuffer via WebAudio ----
  async function decodeAudioArrayBuffer(arrayBuffer) {
    var AudioCtx = root.AudioContext || root.webkitAudioContext;
    if (!AudioCtx) {
      throw new Error("WebAudio AudioContext not available in this browser.");
    }
    var ctx = new AudioCtx();
    try {
      var audioBuf = await ctx.decodeAudioData(arrayBuffer.slice(0));
      var nCh = audioBuf.numberOfChannels;
      var len = audioBuf.length;
      var mono = new Float32Array(len);
      if (nCh === 1) {
        mono.set(audioBuf.getChannelData(0));
      } else {
        var inv = 1.0 / nCh;
        for (var ch = 0; ch < nCh; ch++) {
          var chData = audioBuf.getChannelData(ch);
          for (var i = 0; i < len; i++) {
            mono[i] += chData[i] * inv;
          }
        }
      }
      return { samples: mono, sampleRate: audioBuf.sampleRate };
    } finally {
      try {
        if (typeof ctx.close === "function") await ctx.close();
      } catch (_) {}
    }
  }

  // ---- Public: Analyze Any Local Audio File 100% in Browser (Zero Upload) ----
  async function analyzeAudioFile(file, onProgress) {
    if (!file) throw new Error("No audio file provided.");
    if (typeof onProgress === "function") {
      onProgress({ phase: "decode", pct: 5, message: "Decoding " + file.name + " locally…" });
    }
    var ab = await file.arrayBuffer();
    var decoded = null;
    // Try instant pure-JS WAV decoder first (preserves original sample rate without browser resampling!)
    var bytes = new Uint8Array(ab);
    decoded = decodeWavBytes(bytes);
    if (!decoded) {
      decoded = await decodeAudioArrayBuffer(ab);
    }
    return analyzePcm(
      decoded.samples,
      decoded.sampleRate,
      {
        filename: file.name,
        source_label: file.name + " (On-Device ONNX)",
        is_upload: true,
        mode: "UPLOAD",
        preset: "upload"
      },
      onProgress
    );
  }

  // ---- Public: Re-score Currently Loaded Ocean Clip Locally in Browser ----
  async function rescoreLoadedAudio(audioWavB64, currentPayload, onProgress) {
    if (!audioWavB64 || typeof audioWavB64 !== "string") {
      throw new Error("No loaded audio WAV available to re-score.");
    }
    var bytes = base64ToBytes(audioWavB64);
    var decoded = decodeWavBytes(bytes);
    if (!decoded) {
      decoded = await decodeAudioArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    }

    var res = await analyzePcm(decoded.samples, decoded.sampleRate, { skipSpectrogramAndWav: true }, onProgress);

    var base = currentPayload && typeof currentPayload === "object" ? Object.assign({}, currentPayload) : {};

    // Preserve 3D bearing / cluster metadata on matched clicks if present
    var prevClicks = Array.isArray(base.clicks) ? base.clicks : [];
    var has3DClicks = Boolean(base.is_3d || (base.array_geometry && base.array_geometry.is_3d)) && prevClicks.length > 0;
    var finalClicks = res.clicks;
    if (has3DClicks) {
      var used = new Uint8Array(prevClicks.length);
      finalClicks = res.clicks.map(function (ck) {
        var bestIdx = -1;
        var bestDt = 0.030; // +/- 30 ms match window
        for (var i = 0; i < prevClicks.length; i++) {
          if (used[i]) continue;
          var pt = prevClicks[i] && typeof prevClicks[i].t === "number" ? prevClicks[i].t : NaN;
          var dt = Math.abs(pt - ck.t);
          if (dt < bestDt) {
            bestDt = dt;
            bestIdx = i;
          }
        }
        if (bestIdx >= 0) {
          used[bestIdx] = 1;
          return Object.assign({}, prevClicks[bestIdx], { t: ck.t, p: ck.p });
        }
        return ck;
      });
    }

    base.click_prob = res.click_prob;
    base.coda_prob = res.coda_prob;
    if (res.env_bands && res.env_bands.length === 3) {
      base.env_bands = res.env_bands;
    }
    base.clicks = finalClicks;
    base.coda_starts = res.coda_starts;
    // Clear server-precomputed codas only if not 3D-annotated, or let CodaDNA re-group from fresh coda_starts
    base.codas = [];
    base.max_p_coda_present = res.max_p_coda_present;
    base.max_p_click_present = res.max_p_click_present;
    base.window_presence = res.window_presence;
    base.click_threshold = res.click_threshold;
    base.coda_threshold = res.coda_threshold;
    base.inference_engine = "onnx_browser";
    base.server_ms = 0;
    base.inference_ms = res.inference_ms;
    base.model_version = MODEL_VERSION;
    // Allow app.js renderDecoder to recompute fresh interpretation from ONNX outputs
    base.interpretation = null;

    return base;
  }

  root.EarOnnxEngine = {
    ONNX_URL: ONNX_URL,
    MODEL_VERSION: MODEL_VERSION,
    THRESHOLDS: {
      click_thr: CLICK_THR,
      coda_thr: CODA_THR,
      click_min_sep_ms: CLICK_MIN_SEP_MS,
      coda_min_sep_ms: CODA_MIN_SEP_MS
    },
    isLoaded: function () {
      return Boolean(sessionCache);
    },
    ensureLoaded: ensureLoaded,
    computeThreeBandEnvelope: computeThreeBandEnvelope,
    analyzePcm: analyzePcm,
    analyzeAudioFile: analyzeAudioFile,
    rescoreLoadedAudio: rescoreLoadedAudio
  };
})(window);
