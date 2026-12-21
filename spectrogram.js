/* PhaseHunter-Coda Live — 60 fps Bioluminescent Canvas Spectrogram Engine
 * Vanilla ES2019, zero dependencies, zero build step.
 * Works via <script src="spectrogram.js"> or inlined inside index.html.
 * Exposes: window.WhaleUI.Spectrogram = { createSpectrogram, decodeSpectrogram, ... }
 */
(function (global) {
  'use strict';

  var WHALE_COLORS = [
    '#34d399', // 0: emerald (primary coda)
    '#22d3ee', // 1: electric cyan
    '#fbbf24', // 2: luminous amber
    '#a78bfa', // 3: deep-sea violet
    '#fb7185', // 4: coral rose
    '#38bdf8', // 5: abyss sky
    '#a3e635', // 6: bioluminescent lime
    '#e879f9'  // 7: orchid
  ];

  var ENV_BAND_SPECS = [
    { minHz: 2000, maxHz: 5000, color: '#06b6d4', ridge: '#22d3ee', rgb: [6, 182, 212], label: '2–5 kHz' },
    { minHz: 5000, maxHz: 12000, color: '#7c6cf0', ridge: '#a78bfa', rgb: [110, 148, 240], label: '5–12 kHz' },
    { minHz: 12000, maxHz: 24000, color: '#ec4899', ridge: '#f472b6', rgb: [244, 114, 182], label: '12–24 kHz' }
  ];

  var COLOR_MAP_STOPS = {
    bioluminescent: [
      [0.00, 2, 6, 15],     // #02060f deep abyss
      [0.20, 10, 29, 78],   // #0a1d4e midnight indigo
      [0.42, 12, 74, 138],  // #0c4a8a sapphire
      [0.64, 6, 182, 212],  // #06b6d4 electric cyan
      [0.84, 94, 234, 212], // #5eead4 luminous aqua
      [1.00, 255, 247, 214] // #fff7d6 warm incandescent gold-white
    ],
    aurora: [
      [0.00, 2, 6, 15],
      [0.22, 18, 20, 68],
      [0.45, 49, 46, 129],
      [0.66, 16, 185, 129],
      [0.85, 110, 231, 183],
      [1.00, 254, 249, 195]
    ],
    abyssal: [
      [0.00, 1, 4, 10],
      [0.24, 6, 26, 56],
      [0.48, 14, 116, 144],
      [0.70, 34, 211, 238],
      [0.88, 165, 243, 252],
      [1.00, 255, 255, 255]
    ],
    inferno: [
      [0.00, 3, 5, 14],
      [0.22, 42, 15, 76],
      [0.45, 136, 28, 92],
      [0.68, 225, 86, 52],
      [0.86, 251, 191, 36],
      [1.00, 255, 251, 224]
    ]
  };

  var LUT_CACHE = Object.create(null);
  var RGB_CACHE = Object.create(null);

  function buildLUT(name) {
    var key = COLOR_MAP_STOPS[name] ? name : 'bioluminescent';
    if (LUT_CACHE[key]) return LUT_CACHE[key];
    var stops = COLOR_MAP_STOPS[key];
    var lut = new Uint8ClampedArray(256 * 4);
    var sIdx = 0;
    for (var i = 0; i < 256; i++) {
      var t = i / 255;
      while (sIdx < stops.length - 2 && t > stops[sIdx + 1][0]) {
        sIdx++;
      }
      var a = stops[sIdx];
      var b = stops[sIdx + 1];
      var span = b[0] - a[0];
      var u = span > 0 ? (t - a[0]) / span : 0;
      if (u < 0) u = 0;
      if (u > 1) u = 1;
      var o = i * 4;
      lut[o] = Math.round(a[1] + (b[1] - a[1]) * u);
      lut[o + 1] = Math.round(a[2] + (b[2] - a[2]) * u);
      lut[o + 2] = Math.round(a[3] + (b[3] - a[3]) * u);
      lut[o + 3] = 255;
    }
    LUT_CACHE[key] = lut;
    return lut;
  }

  function hexToRgb(hex) {
    if (RGB_CACHE[hex]) return RGB_CACHE[hex];
    var clean = String(hex || '#34d399').replace('#', '');
    if (clean.length === 3) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    var n = parseInt(clean, 16);
    var rgb = isFinite(n)
      ? [(n >> 16) & 255, (n >> 8) & 255, n & 255]
      : [52, 211, 153];
    RGB_CACHE[hex] = rgb;
    return rgb;
  }

  function rgbaStr(rgb, a) {
    return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + a + ')';
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function isFiniteNum(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function firstFinite() {
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (typeof v === 'number' && isFinite(v)) return v;
      if (typeof v === 'string' && v.trim() !== '') {
        var p = Number(v);
        if (isFinite(p)) return p;
      }
    }
    return null;
  }

  function getWhaleColorHex(whaleId, palette) {
    var colors = (Array.isArray(palette) && palette.length > 0) ? palette : WHALE_COLORS;
    if (whaleId === null || whaleId === undefined || whaleId === '') {
      return colors[0];
    }
    if (typeof whaleId === 'number' && isFinite(whaleId)) {
      return colors[Math.abs(Math.floor(whaleId)) % colors.length];
    }
    var str = String(whaleId);
    var numMatch = /^[^\d-]*(-?\d+)$/.exec(str);
    if (numMatch) {
      var idx = Math.abs(parseInt(numMatch[1], 10));
      if (isFinite(idx)) return colors[idx % colors.length];
    }
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul ? Math.imul(h, 16777619) : (h * 16777619) | 0;
    }
    return colors[Math.abs(h) % colors.length];
  }

  function decodeBase64ToBytes(b64) {
    if (typeof b64 !== 'string') return null;
    var cleaned = b64.trim();
    var commaIdx = cleaned.indexOf(',');
    if (commaIdx !== -1 && cleaned.slice(0, commaIdx).indexOf('base64') !== -1) {
      cleaned = cleaned.slice(commaIdx + 1);
    }
    cleaned = cleaned.replace(/\s+/g, '');
    if (!cleaned) return null;
    try {
      if (typeof atob === 'function') {
        var bin = atob(cleaned);
        var len = bin.length;
        var out = new Uint8Array(len);
        for (var i = 0; i < len; i++) {
          out[i] = bin.charCodeAt(i) & 255;
        }
        return out;
      }
      if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
        var buf = Buffer.from(cleaned, 'base64');
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength).slice();
      }
    } catch (e) {
      return null;
    }
    return null;
  }

  function parseShape(shape) {
    if (!Array.isArray(shape) || shape.length < 2) return null;
    var nFreq = Math.floor(Number(shape[0]));
    var nTime = Math.floor(Number(shape[1]));
    if (!isFinite(nFreq) || !isFinite(nTime) || nFreq <= 0 || nTime <= 0) return null;
    if (nFreq > 4096 || nTime > 16384) return null;
    return [nFreq, nTime];
  }

  function decodeSpectrogram(input) {
    if (!input || typeof input !== 'object') return null;

    var minHz = firstFinite(input.spec_min_hz, input.min_hz);
    var maxHz = firstFinite(input.spec_max_hz, input.max_hz);
    var freqOrder = input.spec_freq_order === 'desc' || input.freq_order === 'desc' ? 'desc' : 'asc';
    var shape = parseShape(input.spectrogram_shape || input.spec_shape || input.shape);
    var raw = null;

    if (input.spectrogram_u8 !== undefined && input.spectrogram_u8 !== null) {
      raw = input.spectrogram_u8;
    } else if (input.spec_u8_b64 !== undefined && input.spec_u8_b64 !== null) {
      raw = input.spec_u8_b64;
    } else if (input.spectrogram !== undefined && input.spectrogram !== null) {
      raw = input.spectrogram;
    } else if (input.spec_u8 !== undefined && input.spec_u8 !== null) {
      raw = input.spec_u8;
    } else if (input.spec_tile !== undefined && input.spec_tile !== null) {
      raw = input.spec_tile;
    } else if (input.data !== undefined && input.data !== null) {
      raw = input.data;
    }

    if (raw && typeof raw === 'object' && !Array.isArray(raw) && !ArrayBuffer.isView(raw) && !(raw instanceof ArrayBuffer)) {
      if (raw.min_hz !== undefined) minHz = firstFinite(raw.min_hz, minHz);
      if (raw.max_hz !== undefined) maxHz = firstFinite(raw.max_hz, maxHz);
      if (raw.spec_min_hz !== undefined) minHz = firstFinite(raw.spec_min_hz, minHz);
      if (raw.spec_max_hz !== undefined) maxHz = firstFinite(raw.spec_max_hz, maxHz);
      if (raw.freq_order === 'desc' || raw.spec_freq_order === 'desc') freqOrder = 'desc';
      if (raw.freq_order === 'asc' || raw.spec_freq_order === 'asc') freqOrder = 'asc';
      shape = parseShape(raw.shape || raw.spectrogram_shape || raw.spec_shape) || shape;
      raw = raw.data !== undefined ? raw.data : (raw.u8 !== undefined ? raw.u8 : raw.values);
    }

    if (raw === null || raw === undefined) return null;

    var pixels = null;
    var nFreq = 0;
    var nTime = 0;

    if (typeof raw === 'string') {
      var bytes = decodeBase64ToBytes(raw);
      if (!bytes || bytes.length === 0) return null;
      if (shape && shape[0] * shape[1] === bytes.length) {
        nFreq = shape[0];
        nTime = shape[1];
      } else if (bytes.length === 19200) {
        nFreq = 64;
        nTime = 300;
      } else {
        return null;
      }
      pixels = bytes;
    } else if (Array.isArray(raw) && raw.length > 0 && Array.isArray(raw[0])) {
      nFreq = raw.length;
      nTime = raw[0].length;
      if (nFreq <= 0 || nTime <= 0 || nFreq > 4096 || nTime > 16384) return null;
      pixels = new Uint8Array(nFreq * nTime);
      for (var r = 0; r < nFreq; r++) {
        var row = raw[r];
        if (!Array.isArray(row)) continue;
        var rowOff = r * nTime;
        var cols = Math.min(nTime, row.length);
        for (var c = 0; c < cols; c++) {
          var v = Number(row[c]);
          if (!isFinite(v)) v = 0;
          pixels[rowOff + c] = v <= 0 ? 0 : (v >= 255 ? 255 : Math.round(v));
        }
      }
    } else if (raw instanceof Uint8Array || raw instanceof Uint8ClampedArray) {
      if (shape && shape[0] * shape[1] === raw.length) {
        nFreq = shape[0];
        nTime = shape[1];
      } else if (raw.length === 19200) {
        nFreq = 64;
        nTime = 300;
      } else {
        return null;
      }
      pixels = raw instanceof Uint8Array ? raw : new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    } else if (raw instanceof ArrayBuffer) {
      var abBytes = new Uint8Array(raw);
      if (shape && shape[0] * shape[1] === abBytes.length) {
        nFreq = shape[0];
        nTime = shape[1];
      } else if (abBytes.length === 19200) {
        nFreq = 64;
        nTime = 300;
      } else {
        return null;
      }
      pixels = abBytes;
    } else if (ArrayBuffer.isView(raw)) {
      var viewLen = raw.length || 0;
      if (shape && shape[0] * shape[1] === viewLen) {
        nFreq = shape[0];
        nTime = shape[1];
      } else if (viewLen === 19200) {
        nFreq = 64;
        nTime = 300;
      } else {
        return null;
      }
      pixels = new Uint8Array(nFreq * nTime);
      for (var k = 0; k < viewLen; k++) {
        var tv = Number(raw[k]);
        if (!isFinite(tv)) tv = 0;
        pixels[k] = tv <= 0 ? 0 : (tv >= 255 ? 255 : Math.round(tv));
      }
    } else if (Array.isArray(raw) && raw.length > 0) {
      if (shape && shape[0] * shape[1] === raw.length) {
        nFreq = shape[0];
        nTime = shape[1];
      } else if (raw.length === 19200) {
        nFreq = 64;
        nTime = 300;
      } else {
        return null;
      }
      pixels = new Uint8Array(nFreq * nTime);
      for (var j = 0; j < raw.length; j++) {
        var av = Number(raw[j]);
        if (!isFinite(av)) av = 0;
        pixels[j] = av <= 0 ? 0 : (av >= 255 ? 255 : Math.round(av));
      }
    } else {
      return null;
    }

    if (!isFiniteNum(minHz)) minHz = 2000;
    if (!isFiniteNum(maxHz) || maxHz <= minHz) {
      minHz = 2000;
      maxHz = 24000;
    }

    return {
      pixels: pixels,
      nFreq: nFreq,
      nTime: nTime,
      minHz: minHz,
      maxHz: maxHz,
      freqOrder: freqOrder
    };
  }

  function sanitizeProbArray(arr) {
    if (!Array.isArray(arr) && !ArrayBuffer.isView(arr)) return [];
    var n = arr.length || 0;
    if (n === 0) return [];
    var out = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var v = Number(arr[i]);
      if (!isFinite(v)) v = 0;
      out[i] = v < 0 ? 0 : (v > 1 ? 1 : v);
    }
    return out;
  }

  function normalizeEnvBands(envBands) {
    var result = [];
    if (!Array.isArray(envBands)) return result;

    var maxBands = Math.min(3, envBands.length);
    for (var b = 0; b < maxBands; b++) {
      var src = envBands[b];
      if ((!Array.isArray(src) && !ArrayBuffer.isView(src)) || !src.length) {
        result.push(new Float32Array(0));
        continue;
      }
      var n = src.length;
      var raw = new Float32Array(n);
      var sorted = [];
      var minVal = Infinity;
      var maxVal = -Infinity;
      for (var i = 0; i < n; i++) {
        var v = Number(src[i]);
        if (!isFinite(v)) v = 0;
        raw[i] = v;
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
        if (n <= 600 || (i % Math.ceil(n / 400) === 0)) {
          sorted.push(v);
        }
      }
      var norm = new Float32Array(n);
      if (minVal >= -0.02 && maxVal <= 1.05) {
        // Already normalized [0..1]-style envelope; keep quiet windows genuinely calm.
        for (var j = 0; j < n; j++) {
          norm[j] = clamp(raw[j], 0, 1);
        }
      } else {
        sorted.sort(function (a, b2) { return a - b2; });
        var pLo = sorted[Math.floor(sorted.length * 0.08)] || minVal;
        var pHi = sorted[Math.floor(sorted.length * 0.985)] || maxVal;
        var span = pHi - pLo;
        var minSpan = (minVal < -10 || span > 4) ? 6.0 : 0.45;
        if (span < minSpan) pHi = pLo + minSpan;
        var denom = pHi - pLo;
        for (var k = 0; k < n; k++) {
          norm[k] = clamp((raw[k] - pLo) / denom, 0, 1);
        }
      }
      result.push(norm);
    }
    return result;
  }

  function normalizeClickTimes(list, tStart, dur) {
    if (!Array.isArray(list) || list.length === 0) return [];
    var vals = [];
    for (var i = 0; i < list.length; i++) {
      var v = firstFinite(list[i]);
      if (v !== null) vals.push(v);
    }
    if (vals.length === 0) return [];
    var isRelative = (tStart > 0.2 && vals[0] >= -0.01 && vals[0] < tStart - 0.12);
    var out = [];
    for (var j = 0; j < vals.length; j++) {
      var tAbs = isRelative ? (tStart + vals[j]) : vals[j];
      if (tAbs >= -0.05 && tAbs <= dur + 0.5) {
        out.push(clamp(tAbs, 0, dur));
      }
    }
    return out;
  }

  function normalizeData(raw) {
    if (!raw || typeof raw !== 'object') return null;

    var dur = firstFinite(raw.duration_s);
    if (dur === null || dur <= 0) dur = 6.0;

    var sr = firstFinite(raw.sample_rate_hz);
    var sourceLabel = typeof raw.source_label === 'string' && raw.source_label.trim()
      ? raw.source_label.trim()
      : 'Hydrophone Stream';

    var spec = decodeSpectrogram(raw);
    var mode = spec ? 'tile' : 'env_fallback';

    try {
      raw.spectrogramMode = mode;
    } catch (e) {
      // Ignore frozen input objects cleanly.
    }

    var envBands = normalizeEnvBands(raw.env_bands);
    var reconstructed = raw.replayed_sample && raw.inference_engine !== 'onnx_browser';
    var clickProb = reconstructed ? [] : sanitizeProbArray(raw.click_prob);
    var codaProb = reconstructed ? [] : sanitizeProbArray(raw.coda_prob);

    var locMode = typeof raw.localization_mode === 'string' && raw.localization_mode.trim()
      ? raw.localization_mode.trim()
      : null;

    var clicks = [];
    if (Array.isArray(raw.clicks)) {
      for (var i = 0; i < raw.clicks.length; i++) {
        var ck = raw.clicks[i];
        if (!ck || typeof ck !== 'object') continue;
        var ct = firstFinite(ck.t, ck.time_s, ck.t_s);
        if (ct === null || ct < 0 || ct > dur + 0.05) continue;
        var cp = firstFinite(ck.p, ck.prob, ck.score, ck.amp);
        if (cp === null) cp = 0.7;
        var cWhale = ck.whale_id !== undefined ? ck.whale_id
          : (ck.cluster_id !== undefined ? ck.cluster_id
            : (ck.cluster !== undefined ? ck.cluster : null));
        clicks.push({
          t: clamp(ct, 0, dur),
          p: clamp(cp, 0, 1),
          whaleId: cWhale,
          clusterId: ck.cluster_id !== undefined ? ck.cluster_id : cWhale,
          amp: firstFinite(ck.amp),
          azDeg: firstFinite(ck.az_deg),
          elDeg: firstFinite(ck.el_deg),
          distM: firstFinite(ck.dist_m),
          magDb: firstFinite(ck.mag_db),
          ux: firstFinite(ck.ux),
          uy: firstFinite(ck.uy),
          uz: firstFinite(ck.uz),
          iciMs: null,
          raw: ck
        });
      }
      clicks.sort(function (a, b) { return a.t - b.t; });
      // Compute ICI (ms) relative to previous click in same cluster when assigned, else previous click
      var lastByCluster = Object.create(null);
      for (var ci = 0; ci < clicks.length; ci++) {
        var curClick = clicks[ci];
        var key = (curClick.clusterId !== null && curClick.clusterId !== undefined)
          ? ('c:' + String(curClick.clusterId))
          : '__all__';
        if (lastByCluster[key] !== undefined) {
          var dtMs = (curClick.t - lastByCluster[key]) * 1000;
          if (dtMs > 0.5 && dtMs < 5000) curClick.iciMs = dtMs;
        } else if (ci > 0 && key === '__all__') {
          var dtAll = (curClick.t - clicks[ci - 1].t) * 1000;
          if (dtAll > 0.5 && dtAll < 5000) curClick.iciMs = dtAll;
        }
        lastByCluster[key] = curClick.t;
      }
    }

    var codaStarts = [];
    if (Array.isArray(raw.coda_starts)) {
      for (var s = 0; s < raw.coda_starts.length; s++) {
        var cs = raw.coda_starts[s];
        if (!cs || typeof cs !== 'object') continue;
        var st = firstFinite(cs.t, cs.t_start, cs.start_s, cs.time_s);
        if (st === null || st < 0 || st > dur + 0.05) continue;
        var sp = firstFinite(cs.p, cs.p_coda, cs.max_p, cs.prob, cs.score);
        if (sp === null) sp = 0.8;
        var csWhale = cs.whale_id !== undefined ? cs.whale_id
          : (cs.cluster_id !== undefined ? cs.cluster_id
            : (cs.cluster !== undefined ? cs.cluster : null));
        codaStarts.push({
          t: clamp(st, 0, dur),
          tEnd: firstFinite(cs.t_end, cs.end_s),
          p: clamp(sp, 0, 1),
          whaleId: csWhale,
          raw: cs
        });
      }
      codaStarts.sort(function (a, b) { return a.t - b.t; });
    }

    var codas = [];
    var rawCodas = Array.isArray(raw.codas) && raw.codas.length > 0 ? raw.codas : null;
    if (rawCodas) {
      for (var c = 0; c < rawCodas.length; c++) {
        var cd = rawCodas[c];
        if (!cd || typeof cd !== 'object') continue;
        var tStart = firstFinite(cd.t_start, cd.start_s, cd.t, cd.time_s);
        if (tStart === null || tStart < 0 || tStart > dur + 0.05) continue;
        tStart = clamp(tStart, 0, dur);
        var clickTimes = normalizeClickTimes(cd.click_times_s, tStart, dur);
        var tEndRaw = firstFinite(cd.t_end, cd.end_s);
        var hasExactEnd = false;
        var tEnd = null;
        if (tEndRaw !== null && tEndRaw > tStart) {
          tEnd = clamp(tEndRaw, tStart + 0.04, dur);
          hasExactEnd = true;
        } else if (clickTimes.length >= 2) {
          tEnd = clamp(clickTimes[clickTimes.length - 1] + 0.06, tStart + 0.08, dur);
          hasExactEnd = true;
        }
        var pCoda = firstFinite(cd.p_coda_start, cd.p, cd.p_coda, cd.max_p, cd.prob, cd.score);
        if (pCoda === null) pCoda = 0;
        var nClicks = firstFinite(cd.n_clicks);
        if (nClicks === null && clickTimes.length > 0) nClicks = clickTimes.length;
        var label = cd.rhythm_code || cd.label || (nClicks ? (Math.round(nClicks) + '-click') : (cd.id !== undefined ? String(cd.id) : 'Coda'));
        var cdWhale = cd.whale_id !== undefined ? cd.whale_id
          : (cd.cluster_id !== undefined ? cd.cluster_id
            : (cd.cluster !== undefined ? cd.cluster : null));
        codas.push({
          index: codas.length,
          id: cd.id !== undefined ? cd.id : c,
          tStart: tStart,
          tEnd: tEnd,
          hasExactEnd: hasExactEnd,
          p: clamp(pCoda, 0, 1),
          whaleId: cdWhale,
          nClicks: nClicks !== null ? Math.round(nClicks) : null,
          clickTimes: clickTimes,
          label: String(label),
          raw: cd
        });
      }
    }

    codas.sort(function (a, b) { return a.tStart - b.tStart; });
    for (var idx = 0; idx < codas.length; idx++) {
      codas[idx].index = idx;
    }

    return {
      raw: raw,
      durationS: dur,
      sampleRateHz: sr,
      sourceLabel: sourceLabel,
      mode: mode,
      spec: spec,
      envBands: envBands,
      clickProb: clickProb,
      codaProb: codaProb,
      clicks: clicks,
      codaStarts: codaStarts,
      codas: codas,
      dataClickThr: firstFinite(raw.click_threshold, raw.click_thr),
      dataCodaThr: firstFinite(raw.coda_threshold, raw.coda_thr),
      localizationMode: locMode,
      minHz: spec ? spec.minHz : 2000,
      maxHz: spec ? spec.maxHz : 24000
    };
  }

  function computeFreqTicks(minHz, maxHz) {
    if (minHz <= 2050 && maxHz >= 23950 && maxHz <= 26000) {
      return [2000, 5000, 10000, 15000, 20000, 24000];
    }
    var minK = minHz / 1000;
    var maxK = maxHz / 1000;
    var span = maxK - minK;
    var steps = [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50];
    var step = 5;
    for (var i = 0; i < steps.length; i++) {
      if (span / steps[i] <= 6.5) {
        step = steps[i];
        break;
      }
    }
    var ticks = [minHz];
    var first = Math.ceil(minK / step) * step;
    for (var k = first; k < maxK - step * 0.25; k += step) {
      if (k > minK + step * 0.25) ticks.push(Math.round(k * 1000));
    }
    ticks.push(maxHz);
    return ticks;
  }

  function formatKHz(hz) {
    var k = hz / 1000;
    return (Math.abs(k - Math.round(k)) < 0.05) ? (Math.round(k) + 'k') : (k.toFixed(1) + 'k');
  }

  function formatKHzLong(hz) {
    var k = hz / 1000;
    return (Math.abs(k - Math.round(k)) < 0.05) ? (Math.round(k) + ' kHz') : (k.toFixed(1) + ' kHz');
  }

  function sampleSeries(arr, t, dur) {
    if (!arr || arr.length === 0 || dur <= 0) return 0;
    if (arr.length === 1) return arr[0];
    var pos = clamp(t / dur, 0, 1) * (arr.length - 1);
    var i0 = Math.floor(pos);
    var i1 = Math.min(arr.length - 1, i0 + 1);
    var f = pos - i0;
    return arr[i0] + (arr[i1] - arr[i0]) * f;
  }

  function makeOffscreenCanvas(w, h) {
    if (typeof document === 'undefined' || !document.createElement) return null;
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.floor(w));
    c.height = Math.max(1, Math.floor(h));
    return c;
  }

  function drawRoundRect(ctx, x, y, w, h, r) {
    var rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function createNoopApi() {
    return {
      setData: function () {},
      setPlayheadGetter: function () {},
      setPlayhead: function () {},
      setLoopRange: function () {},
      setOptions: function () {},
      highlightCoda: function () {},
      setHoverTime: function () {},
      getMode: function () { return 'idle'; },
      resize: function () {},
      renderNow: function () {},
      destroy: function () {}
    };
  }

  function createSpectrogram(canvas, initialOpts) {
    if (!canvas || typeof canvas.getContext !== 'function') {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[WhaleUI.Spectrogram] Invalid canvas element passed to createSpectrogram.');
      }
      return createNoopApi();
    }

    var ctx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d');
    if (!ctx) return createNoopApi();

    var opts = Object.assign({
      showEnvelopes: null, // null = auto (true on env_fallback, false on tile)
      showClicks: true,
      showCodas: true,
      showSpectrogram: true,
      clickThr: null,
      codaThr: null,
      liveMode: false,
      colorMap: 'bioluminescent',
      playbackRate: 1.0,
      whaleColors: WHALE_COLORS,
      tooltipEl: null,
      onHover: null,
      onSeek: null,
      onSelectCoda: null,
      onSelectRange: null
    }, initialOpts || {});

    var data = null;
    var playheadGetter = null;
    var manualPlayhead = null;
    var lastPlayheadS = null;
    var loopRange = null;
    var highlightedCodaIdx = -1;
    var externalHoverTime = null;

    var cssW = 0;
    var cssH = 0;
    var dpr = 1;
    var layout = null;

    var staticCanvas = makeOffscreenCanvas(1, 1);
    var staticCtx = staticCanvas ? staticCanvas.getContext('2d') : null;
    var tileCanvas = null;
    var envTileCanvas = null;
    var staticDirty = true;
    var tileDirty = true;

    var rafId = 0;
    var destroyed = false;
    var lastFrameTs = 0;
    var animTime = 0;
    var pageHidden = (typeof document !== 'undefined' && document.hidden === true);

    // Reduced motion watcher
    var reducedMotion = false;
    var motionMql = null;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      try {
        motionMql = window.matchMedia('(prefers-reduced-motion: reduce)');
        reducedMotion = !!motionMql.matches;
      } catch (e) {
        motionMql = null;
      }
    }

    // Pre-allocated ripple pool (zero per-frame allocations)
    var MAX_RIPPLES = 32;
    var ripples = new Array(MAX_RIPPLES);
    for (var rp = 0; rp < MAX_RIPPLES; rp++) {
      ripples[rp] = {
        active: false,
        x: 0,
        y: 0,
        age: 0,
        life: 0.9,
        maxR: 28,
        r: 34,
        g: 211,
        b: 238,
        alpha: 0.7,
        lineW: 1.5,
        doubleRing: false
      };
    }
    var rippleCursor = 0;
    var activeRippleCount = 0;

    // Pre-allocated ambient plankton motes for idle ocean sonar
    var MOTE_COUNT = 26;
    var motes = new Array(MOTE_COUNT);
    for (var mi = 0; mi < MOTE_COUNT; mi++) {
      var seed = (mi * 9301 + 49297) % 233280;
      var u1 = seed / 233280;
      seed = (seed * 9301 + 49297) % 233280;
      var u2 = seed / 233280;
      seed = (seed * 9301 + 49297) % 233280;
      var u3 = seed / 233280;
      motes[mi] = {
        x: u1,
        y: u2,
        speed: 0.008 + u3 * 0.022,
        size: 0.9 + u3 * 1.8,
        phase: u1 * Math.PI * 2,
        aqua: (mi % 3 === 0)
      };
    }

    // Interaction state
    var hoverState = null; // { x, y, t, f, pClick, pCoda, coda, codaIndex, inPanel }
    var dragState = {
      active: false,
      dragging: false,
      pointerId: null,
      shiftKey: false,
      downX: 0,
      downY: 0,
      curX: 0,
      curY: 0
    };

    function effectiveClickThr() {
      if (isFiniteNum(opts.clickThr)) return clamp(opts.clickThr, 0, 1);
      if (data && isFiniteNum(data.dataClickThr)) return clamp(data.dataClickThr, 0, 1);
      return 0.45;
    }

    function effectiveCodaThr() {
      if (isFiniteNum(opts.codaThr)) return clamp(opts.codaThr, 0, 1);
      if (data && isFiniteNum(data.dataCodaThr)) return clamp(data.dataCodaThr, 0, 1);
      return 0.50;
    }

    function shouldShowEnvelopes() {
      if (typeof opts.showEnvelopes === 'boolean') return opts.showEnvelopes;
      return !!(data && data.mode === 'env_fallback');
    }

    function computeLayout(w, h) {
      var narrow = w < 520;
      var padL = narrow ? 40 : 52;
      var padR = narrow ? 12 : 18;
      var focused = data && data.focus;
      var padT = focused ? (narrow ? 50 : 36) : 28;
      var padB = focused ? 20 : 26;
      var gap = focused ? 0 : 25;
      var usableH = Math.max(100, h - padT - padB - gap);
      var specH = focused ? h - padT - padB : Math.round(usableH * 0.625);
      var probH = focused ? 0 : Math.max(40, usableH - specH);
      var plotW = Math.max(40, w - padL - padR);
      return {
        w: w,
        h: h,
        padL: padL,
        padR: padR,
        padT: padT,
        padB: padB,
        gap: gap,
        plotW: plotW,
        plotX0: padL,
        plotX1: padL + plotW,
        specTop: padT,
        specH: specH,
        specBot: padT + specH,
        probTop: padT + specH + gap,
        probH: probH,
        probBot: padT + specH + gap + probH,
        narrow: narrow
      };
    }

    function xOfTime(t) {
      var dur = data ? data.durationS : 6.0;
      return layout.plotX0 + clamp(t / dur, 0, 1) * layout.plotW;
    }

    function timeOfX(x) {
      var dur = data ? data.durationS : 6.0;
      return clamp((x - layout.plotX0) / layout.plotW, 0, 1) * dur;
    }

    function yOfFreq(hz) {
      var minHz = data ? data.minHz : 2000;
      var maxHz = data ? data.maxHz : 24000;
      var span = Math.max(1, maxHz - minHz);
      return layout.specBot - clamp((hz - minHz) / span, 0, 1) * layout.specH;
    }

    function freqOfY(y) {
      var minHz = data ? data.minHz : 2000;
      var maxHz = data ? data.maxHz : 24000;
      var frac = clamp((layout.specBot - y) / layout.specH, 0, 1);
      return minHz + frac * (maxHz - minHz);
    }

    function yOfProb(p) {
      return layout.probBot - clamp(p, 0, 1) * layout.probH;
    }

    function spawnRipple(x, y, rgb, maxR, life, alpha, lineW, doubleRing) {
      if (reducedMotion) return;
      var r = ripples[rippleCursor];
      rippleCursor = (rippleCursor + 1) % MAX_RIPPLES;
      if (!r.active) activeRippleCount++;
      r.active = true;
      r.x = x;
      r.y = y;
      r.age = 0;
      r.life = life;
      r.maxR = maxR;
      r.r = rgb[0];
      r.g = rgb[1];
      r.b = rgb[2];
      r.alpha = alpha;
      r.lineW = lineW;
      r.doubleRing = !!doubleRing;
    }

    function clearRipples() {
      for (var i = 0; i < MAX_RIPPLES; i++) {
        ripples[i].active = false;
      }
      activeRippleCount = 0;
    }

    function buildSpectrogramTile() {
      tileDirty = false;
      if (!data) {
        tileCanvas = null;
        envTileCanvas = null;
        return;
      }

      if (data.mode === 'tile' && data.spec) {
        var spec = data.spec;
        var lut = buildLUT(opts.colorMap);
        var tc = makeOffscreenCanvas(spec.nTime, spec.nFreq);
        if (tc) {
          var tctx = tc.getContext('2d');
          var img = tctx.createImageData(spec.nTime, spec.nFreq);
          var dst = img.data;
          var src = spec.pixels;
          var nF = spec.nFreq;
          var nT = spec.nTime;
          var asc = (spec.freqOrder !== 'desc');
          for (var y = 0; y < nF; y++) {
            var srcRow = asc ? (nF - 1 - y) : y;
            var srcOff = srcRow * nT;
            var dstOff = y * nT * 4;
            for (var x = 0; x < nT; x++) {
              var v = src[srcOff + x] * 4;
              var o = dstOff + x * 4;
              dst[o] = lut[v];
              dst[o + 1] = lut[v + 1];
              dst[o + 2] = lut[v + 2];
              dst[o + 3] = 255;
            }
          }
          tctx.putImageData(img, 0, 0);
        }
        tileCanvas = tc;
        envTileCanvas = null;
      } else {
        tileCanvas = null;
        envTileCanvas = buildEnvFallbackTile(data);
      }
    }

    function buildEnvFallbackTile(d) {
      if (!d.envBands || d.envBands.length === 0) return null;
      var maxLen = 0;
      for (var i = 0; i < d.envBands.length; i++) {
        if (d.envBands[i].length > maxLen) maxLen = d.envBands[i].length;
      }
      if (maxLen === 0) return null;

      var W = clamp(maxLen, 120, 420);
      var H = 96;
      var c = makeOffscreenCanvas(W, H);
      if (!c) return null;
      var ectx = c.getContext('2d');
      var img = ectx.createImageData(W, H);
      var px = img.data;
      var minHz = d.minHz;
      var maxHz = d.maxHz;
      var spanHz = Math.max(1, maxHz - minHz);

      // Base abyss fill
      for (var p = 0; p < px.length; p += 4) {
        px[p] = 2;
        px[p + 1] = 6;
        px[p + 2] = 15;
        px[p + 3] = 255;
      }

      // Vertical multi-band bioluminescent density shimmer field
      for (var y = 0; y < H; y++) {
        var rowFrac = 1 - (y + 0.5) / H;
        var hz = minHz + rowFrac * spanHz;
        for (var b = 0; b < Math.min(3, d.envBands.length); b++) {
          var band = d.envBands[b];
          if (!band || band.length === 0) continue;
          var spec = ENV_BAND_SPECS[b];
          var bandSpan = spec.maxHz - spec.minHz;
          var center = (spec.minHz + spec.maxHz) * 0.5;
          var half = bandSpan * 0.5;
          var dist = Math.abs(hz - center) / half;
          if (dist > 1.38) continue;
          // Smooth bell + soft edge bleed for organic density look
          var vWeight = dist <= 0.72
            ? 0.78 + 0.22 * Math.cos((dist / 0.72) * Math.PI * 0.5)
            : Math.max(0, 0.78 * Math.cos(((dist - 0.72) / 0.66) * Math.PI * 0.5));
          vWeight = vWeight * vWeight * 0.92;
          // Subtle horizontal harmonic shimmer striations so the bands read as spectral density
          var stria = 0.88 + 0.12 * Math.sin(hz * 0.0065 + b * 2.1);
          var wGain = vWeight * stria;

          var br = spec.rgb[0];
          var bg = spec.rgb[1];
          var bb = spec.rgb[2];
          var rowOff = y * W * 4;
          for (var x = 0; x < W; x++) {
            var pos = (x / Math.max(1, W - 1)) * (band.length - 1);
            var i0 = Math.floor(pos);
            var i1 = Math.min(band.length - 1, i0 + 1);
            var frac = pos - i0;
            var eVal = band[i0] + (band[i1] - band[i0]) * frac;
            var glow = Math.pow(clamp(eVal, 0, 1), 1.28) * wGain;
            if (glow < 0.008) continue;
            var idx = rowOff + x * 4;
            var hot = glow > 0.72 ? (glow - 0.72) * 1.45 : 0;
            px[idx] = Math.min(255, Math.round(px[idx] + br * glow * 0.95 + 175 * hot));
            px[idx + 1] = Math.min(255, Math.round(px[idx + 1] + bg * glow * 0.95 + 210 * hot));
            px[idx + 2] = Math.min(255, Math.round(px[idx + 2] + bb * glow * 0.95 + 195 * hot));
          }
        }
      }

      ectx.putImageData(img, 0, 0);
      return c;
    }

    function drawBackgroundFrame(g, L) {
      var bgGrad = g.createLinearGradient(0, 0, 0, L.h);
      bgGrad.addColorStop(0, '#020712');
      bgGrad.addColorStop(0.5, '#030b1a');
      bgGrad.addColorStop(1, '#02050d');
      g.fillStyle = bgGrad;
      g.fillRect(0, 0, L.w, L.h);

      // Panel recessed beds
      g.fillStyle = '#02060f';
      g.fillRect(L.plotX0, L.specTop, L.plotW, L.specH);
      g.fillRect(L.plotX0, L.probTop, L.plotW, L.probH);
    }

    function drawAxesAndGrid(g, L, d) {
      var dur = d ? d.durationS : 6.0;
      var minHz = d ? d.minHz : 2000;
      var maxHz = d ? d.maxHz : 24000;
      var ticks = computeFreqTicks(minHz, maxHz);

      g.save();
      g.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

      // Time ticks (major 1s or adaptive, minor 0.25s)
      var majorStep = dur <= 10 ? 1 : (dur <= 24 ? 2 : 5);
      var minorStep = dur <= 8 ? 0.25 : (dur <= 16 ? 0.5 : 1);

      // Minor bottom ticks
      g.strokeStyle = 'rgba(148, 163, 184, 0.20)';
      g.lineWidth = 1;
      g.beginPath();
      for (var mt = 0; mt <= dur + 0.0001; mt += minorStep) {
        var mx = Math.round(xOfTime(mt)) + 0.5;
        g.moveTo(mx, L.probBot);
        g.lineTo(mx, L.probBot + 4);
      }
      g.stroke();

      // Major vertical grid lines across both panels
      g.strokeStyle = 'rgba(148, 163, 184, 0.11)';
      g.fillStyle = 'rgba(148, 163, 184, 0.85)';
      g.textAlign = 'center';
      g.textBaseline = 'top';
      for (var s = 0; s <= dur + 0.0001; s += majorStep) {
        var sx = Math.round(xOfTime(s)) + 0.5;
        g.beginPath();
        g.moveTo(sx, L.specTop);
        g.lineTo(sx, L.specBot);
        g.moveTo(sx, L.probTop);
        g.lineTo(sx, L.probBot);
        g.stroke();
        g.fillText((Math.abs(s - Math.round(s)) < 0.01 ? Math.round(s) : s.toFixed(1)) + 's', sx, L.probBot + 7);
      }
      // Ensure final duration tick label is visible when non-integer
      if (Math.abs(dur - Math.floor(dur / majorStep) * majorStep) > 0.25) {
        var ex = Math.round(L.plotX1) + 0.5;
        g.textAlign = 'right';
        g.fillText(dur.toFixed(1) + 's', ex, L.probBot + 7);
      }

      // Frequency horizontal grid & Y-axis labels
      g.textAlign = 'right';
      g.textBaseline = 'middle';
      for (var f = 0; f < ticks.length; f++) {
        var hz = ticks[f];
        var fy = Math.round(yOfFreq(hz)) + 0.5;
        g.strokeStyle = (f === 0 || f === ticks.length - 1)
          ? 'rgba(56, 189, 248, 0.16)'
          : 'rgba(148, 163, 184, 0.11)';
        g.beginPath();
        g.moveTo(L.plotX0, fy);
        g.lineTo(L.plotX1, fy);
        g.stroke();

        g.fillStyle = 'rgba(148, 163, 184, 0.85)';
        var labelY = clamp(fy, L.specTop + 6, L.specBot - 6);
        g.fillText(L.narrow ? formatKHz(hz) : formatKHzLong(hz).replace(' kHz', 'k'), L.plotX0 - 7, labelY);
      }

      // Band separator lines for envelope fallback mode
      if (d && d.mode === 'env_fallback' && opts.showSpectrogram !== false) {
        g.save();
        g.setLineDash([4, 5]);
        g.strokeStyle = 'rgba(167, 139, 250, 0.20)';
        var sepFreqs = [5000, 12000];
        for (var sf = 0; sf < sepFreqs.length; sf++) {
          if (sepFreqs[sf] > minHz && sepFreqs[sf] < maxHz) {
            var sy = Math.round(yOfFreq(sepFreqs[sf])) + 0.5;
            g.beginPath();
            g.moveTo(L.plotX0, sy);
            g.lineTo(L.plotX1, sy);
            g.stroke();
          }
        }
        g.restore();
      }

      // Probability horizontal grid (0, 0.5, 1.0)
      var pTicks = [0, 0.5, 1.0];
      g.textAlign = 'right';
      g.textBaseline = 'middle';
      for (var pt = 0; pt < pTicks.length; pt++) {
        var pv = pTicks[pt];
        var py = Math.round(yOfProb(pv)) + 0.5;
        g.strokeStyle = pt === 1 ? 'rgba(148, 163, 184, 0.14)' : 'rgba(56, 189, 248, 0.14)';
        g.beginPath();
        g.moveTo(L.plotX0, py);
        g.lineTo(L.plotX1, py);
        g.stroke();
        g.fillStyle = 'rgba(148, 163, 184, 0.85)';
        g.fillText(pv === 0.5 ? '0.5' : (pv === 1 ? '1.0' : '0'), L.plotX0 - 7, clamp(py, L.probTop + 6, L.probBot - 6));
      }

      // Crisp panel outer frames
      g.strokeStyle = 'rgba(56, 189, 248, 0.22)';
      g.lineWidth = 1;
      g.strokeRect(L.plotX0 + 0.5, L.specTop + 0.5, L.plotW - 1, L.specH - 1);
      g.strokeRect(L.plotX0 + 0.5, L.probTop + 0.5, L.plotW - 1, L.probH - 1);

      // Subtle divider hairline between panels
      var divY = Math.round(L.specBot + 1) + 0.5;
      g.strokeStyle = 'rgba(94, 234, 212, 0.10)';
      g.beginPath();
      g.moveTo(L.plotX0, divY);
      g.lineTo(L.plotX1, divY);
      g.stroke();

      g.restore();
    }

    function drawPanelHeaders(g, L, d) {
      g.save();
      g.textBaseline = 'middle';

      // Top spectrogram header
      var topY = 14;
      g.font = '600 11px Inter, system-ui, -apple-system, sans-serif';
      g.textAlign = 'left';
      g.fillStyle = '#e2e8f0';

      var srStr = '';
      if (d && isFiniteNum(d.sampleRateHz)) {
        srStr = ' · ' + Math.round(d.sampleRateHz / 1000) + ' kHz';
      }
      var locTag = '';
      if (d && d.localizationMode === '3d_tetrahedral_array' && !L.narrow) {
        locTag = ' · 3D Array';
      }
      var titleText = d
        ? (d.sourceLabel + srStr + locTag)
        : 'BIOLUMINESCENT HYDROPHONE WATERFALL';
      // Truncate title if it would collide with right badge
      var maxTitleW = Math.max(80, L.plotW - (L.narrow ? 110 : 185));
      var renderedTitle = titleText;
      if (g.measureText(renderedTitle).width > maxTitleW) {
        while (renderedTitle.length > 8 && g.measureText(renderedTitle + '…').width > maxTitleW) {
          renderedTitle = renderedTitle.slice(0, -1);
        }
        renderedTitle += '…';
      }
      g.fillText(renderedTitle, L.plotX0 + 2, topY);

      // Mode badge pill on top right (skip live dot here since animated in dynamic pass)
      var badgeText = 'IDLE SONAR';
      var badgeColor = '#64748b';
      var badgeBg = 'rgba(15, 23, 42, 0.72)';
      if (d) {
        if (d.mode === 'tile') {
          badgeText = formatKHz(d.minHz) + '–' + formatKHzLong(d.maxHz) + ' TILE';
          badgeColor = '#5eead4';
          badgeBg = 'rgba(6, 182, 212, 0.14)';
        } else {
          badgeText = L.narrow ? '3-BAND ENV' : '3-BAND ENVELOPE';
          badgeColor = '#c4b5fd';
          badgeBg = 'rgba(139, 92, 246, 0.16)';
        }
      }
      g.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      var bw = g.measureText(badgeText).width + 14;
      var bh = 16;
      var bx = L.plotX1 - bw;
      var by = topY - bh / 2;
      g.fillStyle = badgeBg;
      drawRoundRect(g, bx, by, bw, bh, 8);
      g.fill();
      g.strokeStyle = rgbaStr(hexToRgb(badgeColor), 0.38);
      g.lineWidth = 1;
      g.stroke();
      g.fillStyle = badgeColor;
      g.textAlign = 'center';
      g.fillText(badgeText, bx + bw / 2, topY + 0.5);

      // Bottom probability ribbon header
      var probHeaderY = L.specBot + L.gap * 0.53;
      g.font = '600 10.5px Inter, system-ui, -apple-system, sans-serif';
      g.textAlign = 'left';
      g.fillStyle = 'rgba(203, 213, 225, 0.90)';
      g.fillText(
        d && d.raw.replayed_sample && d.raw.inference_engine !== 'onnx_browser' ? 'Replayed picks · original score trace unavailable' : (L.narrow ? 'Onset scores' : 'Onset scores · amber marks proposed starts'),
        L.plotX0 + 2,
        probHeaderY
      );

      // Mini legend dots on right of ribbon header
      if (!L.narrow) {
        g.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        g.textAlign = 'right';
        g.fillStyle = '#34d399';
        g.fillText('● Start', L.plotX1, probHeaderY);
        g.fillStyle = '#22d3ee';
        g.fillText('● Click', L.plotX1 - 74, probHeaderY);
      }

      g.restore();
    }

    function drawSpectrogramEnvelopes(g, L, d) {
      if (!d.envBands || d.envBands.length === 0) return;
      g.save();
      g.beginPath();
      g.rect(L.plotX0 + 1, L.specTop + 1, L.plotW - 2, L.specH - 2);
      g.clip();

      for (var b = 0; b < Math.min(3, d.envBands.length); b++) {
        var band = d.envBands[b];
        if (!band || band.length < 2) continue;
        var spec = ENV_BAND_SPECS[b];
        var yBot = yOfFreq(spec.minHz);
        var yTop = yOfFreq(spec.maxHz);
        var bandH = Math.max(8, yBot - yTop);
        var stepX = L.plotW / (band.length - 1);

        // Translucent ridge fill
        g.beginPath();
        g.moveTo(L.plotX0, yBot);
        for (var i = 0; i < band.length; i++) {
          var rx = L.plotX0 + i * stepX;
          var ry = yBot - clamp(band[i], 0, 1) * bandH * 0.88;
          g.lineTo(rx, ry);
        }
        g.lineTo(L.plotX1, yBot);
        g.closePath();
        var grad = g.createLinearGradient(0, yTop, 0, yBot);
        grad.addColorStop(0, rgbaStr(spec.rgb, 0.24));
        grad.addColorStop(1, rgbaStr(spec.rgb, 0.02));
        g.fillStyle = grad;
        g.fill();

        // Crisp glowing ridge curve
        g.beginPath();
        for (var j = 0; j < band.length; j++) {
          var cx = L.plotX0 + j * stepX;
          var cy = yBot - clamp(band[j], 0, 1) * bandH * 0.88;
          if (j === 0) g.moveTo(cx, cy);
          else g.lineTo(cx, cy);
        }
        g.strokeStyle = spec.ridge;
        g.globalAlpha = d.mode === 'tile' ? 0.65 : 0.90;
        g.lineWidth = d.mode === 'tile' ? 1.1 : 1.35;
        g.stroke();
        g.globalAlpha = 1;

        // Subtle band label on left in envelope fallback mode
        if (d.mode === 'env_fallback' && !L.narrow) {
          g.font = '9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
          g.fillStyle = rgbaStr(spec.rgb, 0.72);
          g.textAlign = 'left';
          g.textBaseline = 'top';
          g.fillText(spec.label, L.plotX0 + 6, yTop + 4);
        }
      }
      g.restore();
    }

    function drawStaticCodas(g, L, d) {
      if (!opts.showCodas || d.codas.length === 0) return;
      g.save();
      g.beginPath();
      g.rect(L.plotX0 + 1, L.specTop + 1, L.plotW - 2, L.specH - 2);
      g.clip();

      for (var i = 0; i < d.codas.length; i++) {
        var cd = d.codas[i];
        var hex = getWhaleColorHex(cd.whaleId, opts.whaleColors);
        var rgb = hexToRgb(hex);
        var x0 = xOfTime(cd.tStart);
        var endT = cd.hasExactEnd ? cd.tEnd : Math.min(d.durationS, cd.tStart + 0.6);
        var x1 = Math.max(x0 + 6, xOfTime(endT));
        var w = x1 - x0;

        // Translucent vertical glowing curtain
        if (cd.hasExactEnd) {
          var cg = g.createLinearGradient(0, L.specTop, 0, L.specBot);
          cg.addColorStop(0, rgbaStr(rgb, 0.22));
          cg.addColorStop(0.25, rgbaStr(rgb, 0.08));
          cg.addColorStop(0.75, rgbaStr(rgb, 0.07));
          cg.addColorStop(1, rgbaStr(rgb, 0.16));
          g.fillStyle = cg;
          g.fillRect(x0, L.specTop, w, L.specH);
        } else {
          // Honest fading rightward veil when t_end is unknown
          var fg = g.createLinearGradient(x0, 0, x1, 0);
          fg.addColorStop(0, rgbaStr(rgb, 0.20));
          fg.addColorStop(1, rgbaStr(rgb, 0.0));
          g.fillStyle = fg;
          g.fillRect(x0, L.specTop, w, L.specH);
        }

        // Start onset beam
        g.strokeStyle = rgbaStr(rgb, 0.85);
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(x0, L.specTop);
        g.lineTo(x0, L.specBot);
        g.stroke();

        // End edge line
        g.save();
        if (!cd.hasExactEnd) g.setLineDash([3, 4]);
        g.strokeStyle = rgbaStr(rgb, cd.hasExactEnd ? 0.50 : 0.34);
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(x1, L.specTop);
        g.lineTo(x1, L.specBot);
        g.stroke();
        g.restore();

        // Top luminous bracket bar
        g.strokeStyle = hex;
        g.lineWidth = 2.5;
        g.beginPath();
        g.moveTo(x0, L.specTop + 2);
        g.lineTo(x1, L.specTop + 2);
        g.stroke();

        // Optional individual coda click ticks inside bracket
        if (cd.clickTimes && cd.clickTimes.length > 0) {
          g.strokeStyle = rgbaStr(rgb, 0.92);
          g.lineWidth = 1.5;
          for (var ct = 0; ct < cd.clickTimes.length; ct++) {
            var tx = xOfTime(cd.clickTimes[ct]);
            g.beginPath();
            g.moveTo(tx, L.specTop + 2);
            g.lineTo(tx, L.specTop + 12);
            g.stroke();
          }
        }

        // Tiny pill tag when wide enough or non-overlapping
        if (cd.label && w >= 24) {
          g.font = '600 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
          var tw = g.measureText(cd.label).width + 8;
          var px = clamp(x0 + 3, L.plotX0 + 2, L.plotX1 - tw - 2);
          var py = L.specTop + (cd.clickTimes.length > 0 ? 15 : 7);
          g.fillStyle = 'rgba(2, 6, 15, 0.72)';
          drawRoundRect(g, px, py, tw, 13, 3);
          g.fill();
          g.strokeStyle = rgbaStr(rgb, 0.5);
          g.lineWidth = 0.8;
          g.stroke();
          g.fillStyle = hex;
          g.textAlign = 'left';
          g.textBaseline = 'middle';
          g.fillText(cd.label, px + 4, py + 6.8);
        }
      }

      g.restore();
    }

    function drawStaticClicks(g, L, d) {
      if (!opts.showClicks || d.clicks.length === 0) return;
      g.save();
      g.beginPath();
      g.rect(L.plotX0, L.specTop, L.plotW, L.specH);
      g.clip();

      for (var i = 0; i < d.clicks.length; i++) {
        var ck = d.clicks[i];
        var x = xOfTime(ck.t);
        var hasWhale = ck.whaleId !== null && ck.whaleId !== undefined;
        var hex = hasWhale ? getWhaleColorHex(ck.whaleId, opts.whaleColors) : '#22d3ee';
        var rgb = hexToRgb(hex);
        var alpha = 0.35 + clamp(ck.p, 0, 1) * 0.65;
        var r = 2.6 + clamp(ck.p, 0, 1) * 1.4;
        var cy = L.specTop + 7;

        // Subtle onset drop-tick
        g.strokeStyle = rgbaStr(rgb, alpha * 0.38);
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(x, L.specTop);
        g.lineTo(x, L.specTop + 18);
        g.stroke();

        // Bioluminescent diamond marker
        g.fillStyle = rgbaStr(rgb, alpha);
        g.beginPath();
        g.moveTo(x, cy - r);
        g.lineTo(x + r * 0.82, cy);
        g.lineTo(x, cy + r);
        g.lineTo(x - r * 0.82, cy);
        g.closePath();
        g.fill();
      }
      g.restore();
    }

    function drawProbCurve(g, L, arr, dur, colorHex, rgb, fillTopAlpha) {
      if (!arr || arr.length === 0) return;
      g.save();
      g.beginPath();
      g.rect(L.plotX0 + 1, L.probTop + 1, L.plotW - 2, L.probH - 2);
      g.clip();

      if (arr.length === 1) {
        var py1 = yOfProb(arr[0]);
        g.strokeStyle = colorHex;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(L.plotX0, py1);
        g.lineTo(L.plotX1, py1);
        g.stroke();
        g.restore();
        return;
      }

      var stepX = L.plotW / (arr.length - 1);

      // Filled translucent area
      g.beginPath();
      g.moveTo(L.plotX0, L.probBot);
      for (var i = 0; i < arr.length; i++) {
        g.lineTo(L.plotX0 + i * stepX, yOfProb(arr[i]));
      }
      g.lineTo(L.plotX1, L.probBot);
      g.closePath();
      var grad = g.createLinearGradient(0, L.probTop, 0, L.probBot);
      grad.addColorStop(0, rgbaStr(rgb, fillTopAlpha));
      grad.addColorStop(0.75, rgbaStr(rgb, fillTopAlpha * 0.25));
      grad.addColorStop(1, rgbaStr(rgb, 0.01));
      g.fillStyle = grad;
      g.fill();

      // Soft outer halo stroke (cheaper & crisper than big shadowBlur on long curves)
      g.beginPath();
      for (var h = 0; h < arr.length; h++) {
        var hx = L.plotX0 + h * stepX;
        var hy = yOfProb(arr[h]);
        if (h === 0) g.moveTo(hx, hy);
        else g.lineTo(hx, hy);
      }
      g.strokeStyle = rgbaStr(rgb, 0.26);
      g.lineWidth = 4.2;
      g.lineJoin = 'round';
      g.stroke();

      // Crisp core glowing stroke
      g.strokeStyle = colorHex;
      g.lineWidth = 1.75;
      g.stroke();
      g.restore();
    }

    function drawStaticProbPanel(g, L, d) {
      var cThr = effectiveClickThr();
      var cdThr = effectiveCodaThr();

      // Dashed threshold lines
      g.save();
      g.setLineDash([4, 4]);
      g.lineWidth = 1;
      g.font = '9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

      var yClickThr = Math.round(yOfProb(cThr)) + 0.5;
      g.strokeStyle = 'rgba(34, 211, 238, 0.42)';
      g.beginPath();
      g.moveTo(L.plotX0, yClickThr);
      g.lineTo(L.plotX1, yClickThr);
      g.stroke();

      var yCodaThr = Math.round(yOfProb(cdThr)) + 0.5;
      g.strokeStyle = 'rgba(52, 211, 153, 0.46)';
      g.beginPath();
      g.moveTo(L.plotX0, yCodaThr);
      g.lineTo(L.plotX1, yCodaThr);
      g.stroke();
      g.restore();

      // Curves
      drawProbCurve(g, L, d.clickProb, d.durationS, '#22d3ee', [34, 211, 238], 0.22);
      drawProbCurve(g, L, d.codaProb, d.durationS, '#34d399', [52, 211, 153], 0.28);

      // Threshold labels (avoid overlapping when click_thr and coda_thr are close)
      g.save();
      g.font = '9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      g.textAlign = 'right';
      g.textBaseline = 'bottom';
      var close = Math.abs(yClickThr - yCodaThr) < 12;
      g.fillStyle = 'rgba(34, 211, 238, 0.78)';
      g.fillText('clk ' + cThr.toFixed(2), L.plotX1 - 4, close ? yClickThr - 1 : yClickThr - 2);
      g.textBaseline = close ? 'top' : 'bottom';
      g.fillStyle = 'rgba(52, 211, 153, 0.85)';
      g.fillText('start ' + cdThr.toFixed(2), L.plotX1 - 4, close ? yCodaThr + 2 : yCodaThr - 2);
      g.restore();

      // Peak markers for clicks
      if (opts.showClicks && d.clicks.length > 0) {
        g.save();
        for (var i = 0; i < d.clicks.length; i++) {
          var ck = d.clicks[i];
          var cx = xOfTime(ck.t);
          var cy = yOfProb(d.raw.replayed_sample && d.raw.inference_engine !== 'onnx_browser' ? 0.12 : ck.p);
          var cHex = (ck.whaleId !== null && ck.whaleId !== undefined)
            ? getWhaleColorHex(ck.whaleId, opts.whaleColors)
            : '#22d3ee';
          g.fillStyle = 'rgba(2, 6, 15, 0.85)';
          g.beginPath();
          g.arc(cx, cy, 4.1, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = cHex;
          g.beginPath();
          g.arc(cx, cy, 2.7, 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
      }

      // Peak markers & stems for coda starts
      if (opts.showCodas && d.codaStarts.length > 0) {
        g.save();
        for (var j = 0; j < d.codaStarts.length; j++) {
          var cs = d.codaStarts[j];
          var sx = xOfTime(cs.t);
          var sy = yOfProb(d.raw.replayed_sample && d.raw.inference_engine !== 'onnx_browser' ? 0.12 : cs.p);
          var sHex = '#fbbf24';
          var sRgb = hexToRgb(sHex);

          g.strokeStyle = rgbaStr(sRgb, 0.45);
          g.lineWidth = 1.25;
          g.beginPath();
          g.moveTo(sx, sy);
          g.lineTo(sx, L.probBot);
          g.stroke();

          g.fillStyle = rgbaStr(sRgb, 0.28);
          g.beginPath();
          g.arc(sx, sy, 7.2, 0, Math.PI * 2);
          g.fill();

          g.fillStyle = sHex;
          g.beginPath();
          g.arc(sx, sy, 3.8, 0, Math.PI * 2);
          g.fill();

          g.fillStyle = '#fff7d6';
          g.beginPath();
          g.arc(sx, sy, 1.4, 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
      }
    }

    // The card and the deck share one raster, one physical clock and one peak.
    // A click-probability ribbon has no meaning on this low-frequency view.
    function drawCallBand(g, L, d) {
      var view = d.focus;
      g.save();
      g.fillStyle = '#03070c';
      g.fillRect(0, 0, L.w, L.h);
      g.drawImage(view.tile, L.plotX0, L.specTop, L.plotW, L.specH);
      g.font = '10px ui-monospace, monospace';
      g.fillStyle = '#bcd1df';
      g.textAlign = 'right';
      g.fillText(view.high + ' Hz', L.plotX0 - 5, L.specTop + 10);
      g.fillText(view.low + ' Hz', L.plotX0 - 5, L.specBot - 2);
      g.fillText(Math.round((view.high + view.low) / 2), L.plotX0 - 5, L.specTop + L.specH / 2 + 3);
      g.textAlign = 'center';
      var ticks = L.narrow ? 3 : 6;
      for (var i = 0; i <= ticks; i++) {
        var t = i * d.durationS / ticks, x = xOfTime(t);
        g.fillStyle = 'rgba(178,226,249,.16)';
        g.fillRect(x, L.specTop, 1, L.specH);
        g.fillStyle = '#bcd1df';
        g.fillText(Number(t.toFixed(2)) + ' s', x, L.specBot + 14);
      }
      g.fillStyle = 'rgba(111,255,209,.8)';
      g.fillRect(xOfTime(view.time), L.specTop, 1, L.specH);
      global.ReplayFocus.mark(g, view, d.durationS, L.plotX0, L.specTop, L.plotW, L.specH);
      g.restore();
    }

    function rebuildStaticLayer() {
      staticDirty = false;
      if (!staticCtx || !layout || cssW <= 0 || cssH <= 0) return;
      if (tileDirty && !(data && data.focus)) buildSpectrogramTile();

      staticCanvas.width = canvas.width;
      staticCanvas.height = canvas.height;
      staticCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (data && data.focus) return drawCallBand(staticCtx, layout, data);
      drawBackgroundFrame(staticCtx, layout);

      if (data && opts.showSpectrogram !== false) {
        staticCtx.save();
        staticCtx.beginPath();
        staticCtx.rect(layout.plotX0, layout.specTop, layout.plotW, layout.specH);
        staticCtx.clip();

        var srcTile = data.mode === 'tile' ? tileCanvas : envTileCanvas;
        if (srcTile) {
          staticCtx.imageSmoothingEnabled = true;
          try {
            staticCtx.imageSmoothingQuality = 'high';
          } catch (e) {
            // Older browsers ignore imageSmoothingQuality.
          }
          staticCtx.drawImage(srcTile, layout.plotX0, layout.specTop, layout.plotW, layout.specH);
        }
        staticCtx.restore();
      }

      if (data && shouldShowEnvelopes()) {
        drawSpectrogramEnvelopes(staticCtx, layout, data);
      }

      drawAxesAndGrid(staticCtx, layout, data);
      drawPanelHeaders(staticCtx, layout, data);

      if (data) {
        drawStaticCodas(staticCtx, layout, data);
        drawStaticClicks(staticCtx, layout, data);
        drawStaticProbPanel(staticCtx, layout, data);
      }
    }

    function drawIdleSonar(g, L, tNow) {
      g.save();
      g.beginPath();
      g.rect(L.plotX0 + 1, L.specTop + 1, L.plotW - 2, L.specH - 2);
      g.clip();

      // Subtle concentric deep-ocean bathymetric sonar rings
      var cx = L.plotX0 + L.plotW * 0.5;
      var cy = L.specTop + L.specH * 0.52;
      var maxR = Math.max(L.plotW, L.specH) * 0.56;
      for (var r = 0; r < 4; r++) {
        var frac = reducedMotion ? (r + 1) * 0.24 : ((tNow * 0.14 + r * 0.25) % 1);
        var rad = 18 + frac * maxR;
        var alpha = (1 - frac) * 0.22;
        g.strokeStyle = 'rgba(34, 211, 238, ' + alpha.toFixed(3) + ')';
        g.lineWidth = 1.2;
        g.beginPath();
        g.arc(cx, cy, rad, 0, Math.PI * 2);
        g.stroke();
      }

      // Drifting bioluminescent marine snow / plankton motes
      for (var i = 0; i < MOTE_COUNT; i++) {
        var m = motes[i];
        var mxFrac = reducedMotion ? m.x : ((m.x + tNow * m.speed) % 1);
        var mx = L.plotX0 + mxFrac * L.plotW;
        var my = L.specTop + (m.y + (reducedMotion ? 0 : Math.sin(tNow * 0.7 + m.phase) * 0.035)) * L.specH;
        var tw = reducedMotion ? 0.45 : (0.25 + 0.45 * (0.5 + 0.5 * Math.sin(tNow * 1.4 + m.phase)));
        g.fillStyle = m.aqua
          ? 'rgba(94, 234, 212, ' + (tw * 0.75).toFixed(3) + ')'
          : 'rgba(56, 189, 248, ' + (tw * 0.65).toFixed(3) + ')';
        g.beginPath();
        g.arc(mx, my, m.size, 0, Math.PI * 2);
        g.fill();
      }

      // Ambient sonar sweep beam
      if (!reducedMotion) {
        var sweepFrac = (tNow * 0.16) % 1;
        var sx = L.plotX0 + sweepFrac * L.plotW;
        var sg = g.createLinearGradient(sx - 90, 0, sx + 2, 0);
        sg.addColorStop(0, 'rgba(6, 182, 212, 0)');
        sg.addColorStop(0.86, 'rgba(6, 182, 212, 0.12)');
        sg.addColorStop(1, 'rgba(94, 234, 212, 0.42)');
        g.fillStyle = sg;
        g.fillRect(sx - 90, L.specTop, 92, L.specH);
      }

      // Clean centered status readout
      g.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = 'rgba(94, 234, 212, 0.75)';
      g.fillText('AWAITING HYDROPHONE STREAM', cx, cy - 4);
      g.font = '10px Inter, system-ui, -apple-system, sans-serif';
      g.fillStyle = 'rgba(148, 163, 184, 0.62)';
      g.fillText('Select an observatory stream or drop audio to visualize', cx, cy + 14);
      g.restore();

      // Gentle ambient baseline wave inside probability ribbon
      g.save();
      g.beginPath();
      g.rect(L.plotX0 + 1, L.probTop + 1, L.plotW - 2, L.probH - 2);
      g.clip();
      g.strokeStyle = 'rgba(34, 211, 238, 0.25)';
      g.lineWidth = 1.25;
      g.beginPath();
      var baseY = L.probBot - L.probH * 0.18;
      var phase = reducedMotion ? 0 : tNow * 1.1;
      for (var x = 0; x <= L.plotW; x += 6) {
        var wave = Math.sin(x * 0.024 + phase) * 3.5 + Math.cos(x * 0.055 - phase * 0.6) * 1.8;
        if (x === 0) g.moveTo(L.plotX0 + x, baseY + wave);
        else g.lineTo(L.plotX0 + x, baseY + wave);
      }
      g.stroke();
      g.restore();
    }

    function drawLoopOverlay(g, L, d) {
      if (!loopRange || !d) return;
      var s = clamp(Math.min(loopRange.start_s, loopRange.end_s), 0, d.durationS);
      var e = clamp(Math.max(loopRange.start_s, loopRange.end_s), 0, d.durationS);
      if (e - s < 0.01) return;

      var x0 = xOfTime(s);
      var x1 = xOfTime(e);

      g.save();
      // Dim outside regions subtly across both panels
      g.fillStyle = 'rgba(2, 6, 15, 0.56)';
      if (x0 > L.plotX0) {
        g.fillRect(L.plotX0, L.specTop, x0 - L.plotX0, L.specH);
        g.fillRect(L.plotX0, L.probTop, x0 - L.plotX0, L.probH);
      }
      if (x1 < L.plotX1) {
        g.fillRect(x1, L.specTop, L.plotX1 - x1, L.specH);
        g.fillRect(x1, L.probTop, L.plotX1 - x1, L.probH);
      }

      // Luminous loop bracket edges
      g.strokeStyle = '#5eead4';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(x0, L.specTop);
      g.lineTo(x0, L.specBot);
      g.moveTo(x1, L.specTop);
      g.lineTo(x1, L.specBot);
      g.moveTo(x0, L.probTop);
      g.lineTo(x0, L.probBot);
      g.moveTo(x1, L.probTop);
      g.lineTo(x1, L.probBot);
      g.stroke();

      // Top/bottom bracket caps
      g.lineWidth = 2.6;
      g.strokeStyle = '#fff7d6';
      g.beginPath();
      g.moveTo(x0, L.specTop + 1);
      g.lineTo(x1, L.specTop + 1);
      g.moveTo(x0, L.probBot - 1);
      g.lineTo(x1, L.probBot - 1);
      g.stroke();

      // Compact loop badge
      var txt = 'LOOP ' + s.toFixed(2) + '–' + e.toFixed(2) + 's';
      g.font = '600 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      var tw = g.measureText(txt).width + 10;
      var bx = clamp((x0 + x1 - tw) * 0.5, L.plotX0 + 2, L.plotX1 - tw - 2);
      g.fillStyle = 'rgba(2, 6, 15, 0.85)';
      drawRoundRect(g, bx, L.probTop + 4, tw, 14, 4);
      g.fill();
      g.strokeStyle = 'rgba(94, 234, 212, 0.7)';
      g.lineWidth = 1;
      g.stroke();
      g.fillStyle = '#5eead4';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(txt, bx + tw / 2, L.probTop + 11.5);
      g.restore();
    }

    function drawHighlightedCoda(g, L, d, idx) {
      if (!d || idx < 0 || idx >= d.codas.length) return;
      var cd = d.codas[idx];
      var hex = getWhaleColorHex(cd.whaleId, opts.whaleColors);
      var rgb = hexToRgb(hex);
      var x0 = xOfTime(cd.tStart);
      var endT = cd.hasExactEnd ? cd.tEnd : Math.min(d.durationS, cd.tStart + 0.6);
      var x1 = Math.max(x0 + 8, xOfTime(endT));
      var w = x1 - x0;

      g.save();
      var pulse = reducedMotion ? 1 : (0.78 + 0.22 * Math.sin(animTime * 4.2));
      g.fillStyle = rgbaStr(rgb, 0.14 * pulse);
      g.fillRect(x0, L.specTop, w, L.specH);
      g.fillRect(x0, L.probTop, w, L.probH);

      g.strokeStyle = hex;
      g.lineWidth = 2;
      g.strokeRect(x0 + 0.5, L.specTop + 0.5, w - 1, L.specH - 1);
      g.strokeStyle = rgbaStr(rgb, 0.75);
      g.lineWidth = 1.5;
      g.strokeRect(x0 + 0.5, L.probTop + 0.5, w - 1, L.probH - 1);
      g.restore();
    }

    function findCodaAtTime(t, tolS) {
      if (!data || data.codas.length === 0) return null;
      var best = null;
      var bestScore = Infinity;
      for (var i = 0; i < data.codas.length; i++) {
        var cd = data.codas[i];
        var endT = cd.hasExactEnd ? cd.tEnd : Math.min(data.durationS, cd.tStart + 0.6);
        if (t >= cd.tStart - tolS && t <= endT + tolS) {
          var dist = Math.abs(t - cd.tStart);
          var span = Math.max(0.05, endT - cd.tStart);
          var score = (t >= cd.tStart && t <= endT) ? span * 0.25 + dist * 0.5 : span + dist * 2;
          if (score < bestScore) {
            bestScore = score;
            best = cd;
          }
        }
      }
      return best;
    }

    function drawRipples(g, L, dt) {
      if (activeRippleCount === 0) return;
      g.save();
      for (var i = 0; i < MAX_RIPPLES; i++) {
        var rp = ripples[i];
        if (!rp.active) continue;
        rp.age += dt;
        if (rp.age >= rp.life) {
          rp.active = false;
          activeRippleCount--;
          continue;
        }
        var p = rp.age / rp.life;
        var eased = 1 - Math.pow(1 - p, 2.4);
        var rad = 3 + eased * rp.maxR;
        var alpha = (1 - p) * (1 - p) * rp.alpha;
        g.strokeStyle = 'rgba(' + rp.r + ',' + rp.g + ',' + rp.b + ',' + alpha.toFixed(3) + ')';
        g.lineWidth = rp.lineW * (1 - p * 0.55);
        g.beginPath();
        g.arc(rp.x, rp.y, rad, 0, Math.PI * 2);
        g.stroke();

        if (rp.doubleRing && p > 0.14) {
          var p2 = (p - 0.14) / 0.86;
          var e2 = 1 - Math.pow(1 - p2, 2.2);
          var r2 = 2 + e2 * rp.maxR * 0.72;
          var a2 = (1 - p2) * rp.alpha * 0.75;
          g.strokeStyle = 'rgba(255, 247, 214, ' + a2.toFixed(3) + ')';
          g.lineWidth = 1.1;
          g.beginPath();
          g.arc(rp.x, rp.y, r2, 0, Math.PI * 2);
          g.stroke();
        }
      }
      g.restore();
    }

    function findNearestClick(t, tolS) {
      if (!data || data.clicks.length === 0) return null;
      var best = null;
      var bestDt = tolS;
      for (var i = 0; i < data.clicks.length; i++) {
        var ck = data.clicks[i];
        var dt = Math.abs(ck.t - t);
        if (dt <= bestDt) {
          bestDt = dt;
          best = ck;
        }
        if (ck.t > t + tolS) break;
      }
      return best;
    }

    function drawPlayhead(g, L, tS) {
      if (!data || !isFiniteNum(tS)) return;
      var clampedT = clamp(tS, 0, data.durationS);
      var px = xOfTime(clampedT);
      var rate = isFiniteNum(opts.playbackRate) ? clamp(opts.playbackRate, 0.2, 4) : 1;

      g.save();
      // Bioluminescent cyan/emerald phosphor fade trail behind warm amber playhead
      if (!reducedMotion) {
        var tailW = clamp(46 / Math.sqrt(rate), 24, 72);
        var xStart = Math.max(L.plotX0, px - tailW);
        var grad = g.createLinearGradient(xStart, 0, px, 0);
        grad.addColorStop(0, 'rgba(34, 211, 238, 0)');
        grad.addColorStop(0.55, 'rgba(34, 211, 238, 0.11)');
        grad.addColorStop(0.84, 'rgba(52, 211, 153, 0.18)');
        grad.addColorStop(1, 'rgba(250, 204, 21, 0.24)');
        g.fillStyle = grad;
        g.fillRect(xStart, L.specTop, px - xStart, L.specH);
        g.fillRect(xStart, L.probTop, px - xStart, L.probH);
      }

      // Soft outer amber/cyan glow beam
      g.strokeStyle = 'rgba(250, 204, 21, 0.32)';
      g.lineWidth = 4.6;
      g.beginPath();
      g.moveTo(px, L.specTop);
      g.lineTo(px, L.specBot);
      g.moveTo(px, L.probTop);
      g.lineTo(px, L.probBot);
      g.stroke();

      // Crisp warm amber/yellow playhead core line (#facc15)
      g.strokeStyle = '#facc15';
      g.lineWidth = 1.75;
      g.beginPath();
      g.moveTo(px, L.specTop);
      g.lineTo(px, L.specBot);
      g.moveTo(px, L.probTop);
      g.lineTo(px, L.probBot);
      g.stroke();

      // Luminous amber beacon cap triangle at top of spectrogram
      g.fillStyle = '#facc15';
      g.beginPath();
      g.moveTo(px - 4.5, L.specTop - 5);
      g.lineTo(px + 4.5, L.specTop - 5);
      g.lineTo(px, L.specTop + 2);
      g.closePath();
      g.fill();

      // Glowing dot tracking live coda_prob and click_prob
      if (data.clickProb.length > 0) {
        var cp = sampleSeries(data.clickProb, clampedT, data.durationS);
        var cy = yOfProb(cp);
        g.fillStyle = '#22d3ee';
        g.beginPath();
        g.arc(px, cy, 3.2, 0, Math.PI * 2);
        g.fill();
      }
      if (data.codaProb.length > 0) {
        var cdp = sampleSeries(data.codaProb, clampedT, data.durationS);
        var cdy = yOfProb(cdp);
        g.fillStyle = '#34d399';
        g.beginPath();
        g.arc(px, cdy, 3.5, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }

    function drawLiveBadgeDot(g, L) {
      if (!opts.liveMode || !data) return;
      g.save();
      var badgeText = data.mode === 'tile'
        ? formatKHz(data.minHz) + '–' + formatKHzLong(data.maxHz) + ' TILE'
        : (L.narrow ? '3-BAND ENV' : '3-BAND ENVELOPE');
      g.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      var bw = g.measureText(badgeText).width + 14;
      var dotX = L.plotX1 - bw - 14;
      var dotY = 14;
      var pulse = reducedMotion ? 1 : (0.55 + 0.45 * Math.sin(animTime * 5.0));

      g.fillStyle = 'rgba(244, 63, 94, ' + (0.28 * pulse).toFixed(3) + ')';
      g.beginPath();
      g.arc(dotX, dotY, 6.5, 0, Math.PI * 2);
      g.fill();

      g.fillStyle = '#fb7185';
      g.beginPath();
      g.arc(dotX, dotY, 3.1, 0, Math.PI * 2);
      g.fill();

      if (!L.narrow) {
        g.textAlign = 'right';
        g.textBaseline = 'middle';
        g.fillStyle = 'rgba(251, 113, 133, 0.92)';
        g.fillText('LIVE', dotX - 8, dotY + 0.5);
      }
      g.restore();
    }

    function drawHoverCrosshair(g, L) {
      var targetT = null;
      var targetY = null;
      var inSpec = false;

      if (hoverState && hoverState.inPanel) {
        targetT = hoverState.t;
        targetY = hoverState.y;
        inSpec = (hoverState.inPanel === 'spec');
      } else if (externalHoverTime !== null && data) {
        targetT = clamp(externalHoverTime, 0, data.durationS);
      }

      if (targetT === null || !data) return;

      var x = xOfTime(targetT);
      g.save();
      g.setLineDash([3, 3]);
      g.strokeStyle = hoverState ? 'rgba(226, 232, 240, 0.45)' : 'rgba(94, 234, 212, 0.55)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, L.specTop);
      g.lineTo(x, L.specBot);
      g.moveTo(x, L.probTop);
      g.lineTo(x, L.probBot);
      g.stroke();

      if (inSpec && targetY !== null) {
        g.strokeStyle = 'rgba(226, 232, 240, 0.28)';
        g.beginPath();
        g.moveTo(L.plotX0, targetY);
        g.lineTo(L.plotX1, targetY);
        g.stroke();
      }
      g.restore();

      // Tiny time readout chip along divider axis
      var tLabel = targetT.toFixed(2) + 's';
      g.save();
      g.font = '600 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      var tw = g.measureText(tLabel).width + 8;
      var bx = clamp(x - tw / 2, L.plotX0, L.plotX1 - tw);
      var by = L.probBot + 4;
      g.fillStyle = '#0f172a';
      drawRoundRect(g, bx, by, tw, 15, 3);
      g.fill();
      g.strokeStyle = 'rgba(94, 234, 212, 0.55)';
      g.lineWidth = 1;
      g.stroke();
      g.fillStyle = '#e2e8f0';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(tLabel, bx + tw / 2, by + 8);
      g.restore();
    }

    function drawDragSelection(g, L) {
      if (!dragState.dragging || !data) return;
      var x0 = clamp(Math.min(dragState.downX, dragState.curX), L.plotX0, L.plotX1);
      var x1 = clamp(Math.max(dragState.downX, dragState.curX), L.plotX0, L.plotX1);
      var w = x1 - x0;
      if (w < 2) return;
      var t0 = timeOfX(x0);
      var t1 = timeOfX(x1);

      g.save();
      g.fillStyle = 'rgba(34, 211, 238, 0.16)';
      g.fillRect(x0, L.specTop, w, L.specH);
      g.fillRect(x0, L.probTop, w, L.probH);
      g.strokeStyle = '#22d3ee';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(x0, L.specTop);
      g.lineTo(x0, L.specBot);
      g.moveTo(x1, L.specTop);
      g.lineTo(x1, L.specBot);
      g.moveTo(x0, L.probTop);
      g.lineTo(x0, L.probBot);
      g.moveTo(x1, L.probTop);
      g.lineTo(x1, L.probBot);
      g.stroke();

      var label = (t1 - t0).toFixed(2) + 's loop';
      g.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      var tw = g.measureText(label).width + 10;
      var lx = clamp((x0 + x1 - tw) / 2, L.plotX0 + 2, L.plotX1 - tw - 2);
      g.fillStyle = 'rgba(2, 6, 15, 0.88)';
      drawRoundRect(g, lx, L.specTop + 8, tw, 16, 4);
      g.fill();
      g.strokeStyle = '#22d3ee';
      g.lineWidth = 1;
      g.stroke();
      g.fillStyle = '#e0f2fe';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(label, lx + tw / 2, L.specTop + 16.5);
      g.restore();
    }

    function checkPlayheadCrossings(curT) {
      if (!data || !isFiniteNum(curT)) {
        lastPlayheadS = null;
        return;
      }
      if (lastPlayheadS === null) {
        lastPlayheadS = curT;
        return;
      }
      var dtPlay = curT - lastPlayheadS;
      if (dtPlay <= 0 || dtPlay > 0.35) {
        lastPlayheadS = curT;
        return;
      }

      if (!reducedMotion) {
        if (opts.showClicks) {
          for (var i = 0; i < data.clicks.length; i++) {
            var ck = data.clicks[i];
            if (ck.t > lastPlayheadS && ck.t <= curT) {
              var hex = (ck.whaleId !== null && ck.whaleId !== undefined)
                ? getWhaleColorHex(ck.whaleId, opts.whaleColors)
                : '#22d3ee';
              var rgb = hexToRgb(hex);
              spawnRipple(xOfTime(ck.t), yOfProb(data.raw.replayed_sample && data.raw.inference_engine !== 'onnx_browser' ? 0.12 : ck.p), rgb, 22, 0.65, 0.62, 1.3, false);
              spawnRipple(xOfTime(ck.t), layout.specTop + 7, rgb, 16, 0.55, 0.52, 1.1, false);
            }
            if (ck.t > curT) break;
          }
        }
        if (opts.showCodas) {
          for (var j = 0; j < data.codas.length; j++) {
            var cd = data.codas[j];
            if (cd.tStart > lastPlayheadS && cd.tStart <= curT) {
              var cHex = getWhaleColorHex(cd.whaleId, opts.whaleColors);
              var cRgb = hexToRgb(cHex);
              spawnRipple(xOfTime(cd.tStart), layout.specTop + layout.specH * 0.5, cRgb, 48, 1.05, 0.78, 2.0, true);
              spawnRipple(xOfTime(cd.tStart), yOfProb(cd.p), cRgb, 30, 0.85, 0.72, 1.8, false);
            }
            if (cd.tStart > curT) break;
          }
        }
      }

      lastPlayheadS = curT;
    }

    function getCurrentPlayhead() {
      if (typeof playheadGetter === 'function') {
        try {
          var v = playheadGetter();
          return isFiniteNum(v) ? v : null;
        } catch (e) {
          return null;
        }
      }
      return isFiniteNum(manualPlayhead) ? manualPlayhead : null;
    }

    function renderFrame(ts) {
      if (destroyed || !layout || cssW <= 0 || cssH <= 0) return;

      var now = isFiniteNum(ts) ? ts : (typeof performance !== 'undefined' ? performance.now() : Date.now());
      var dt = lastFrameTs > 0 ? clamp((now - lastFrameTs) / 1000, 0.001, 0.05) : 0.016;
      lastFrameTs = now;
      animTime += dt;

      if (staticDirty) rebuildStaticLayer();

      // Single fast HiDPI blit of pre-rendered static layer
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (staticCanvas) {
        ctx.drawImage(staticCanvas, 0, 0);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (!data) {
        drawIdleSonar(ctx, layout, animTime);
      } else {
        drawLoopOverlay(ctx, layout, data);

        // Highlight explicitly selected coda OR coda matching external hover sync
        var hiIdx = highlightedCodaIdx;
        if (hiIdx < 0 && externalHoverTime !== null) {
          var extCoda = findCodaAtTime(externalHoverTime, 0.05);
          if (extCoda) hiIdx = extCoda.index;
        }
        if (hiIdx >= 0) {
          drawHighlightedCoda(ctx, layout, data, hiIdx);
        }

        var playheadS = getCurrentPlayhead();
        checkPlayheadCrossings(playheadS);
        drawRipples(ctx, layout, dt);
        drawPlayhead(ctx, layout, playheadS);
        drawLiveBadgeDot(ctx, layout);
        drawHoverCrosshair(ctx, layout);
        drawDragSelection(ctx, layout);
      }
    }

    function needsContinuousLoop() {
      if (destroyed || pageHidden) return false;
      if (typeof playheadGetter === 'function') return true;
      if (activeRippleCount > 0) return true;
      if (dragState.dragging) return true;
      if (!reducedMotion && !data) return true;
      if (!reducedMotion && opts.liveMode && data) return true;
      if (!reducedMotion && highlightedCodaIdx >= 0 && data) return true;
      return false;
    }

    function stopLoop() {
      if (rafId) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function tick(ts) {
      rafId = 0;
      if (destroyed || pageHidden) return;
      renderFrame(ts);
      if (needsContinuousLoop() && typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(tick);
      }
    }

    function scheduleRender() {
      if (destroyed) return;
      if (!rafId && !pageHidden && typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(tick);
      } else if (pageHidden) {
        // Keep static flag clean; will paint on visibility resume.
      }
    }

    function updateTooltip(info, clientX, clientY) {
      var el = opts.tooltipEl;
      if (!el || typeof document === 'undefined') return;
      if (!info) {
        el.style.opacity = '0';
        el.style.visibility = 'hidden';
        return;
      }
      el.style.pointerEvents = 'none';
      el.style.visibility = 'visible';
      el.style.opacity = '1';

      // Build safe text DOM without innerHTML injection risk
      while (el.firstChild) el.removeChild(el.firstChild);

      var rows = [
        ['t', info.t.toFixed(3) + ' s', '#e2e8f0']
      ];
      if (info.f !== null) {
        rows.push(['f', data.focus ? info.f.toFixed(1) + ' Hz' : (info.f / 1000).toFixed(2) + ' kHz', '#5eead4']);
      }
      if (data.clickProb.length) rows.push(['Click', info.pClick.toFixed(3), '#22d3ee']);
      if (data.codaProb.length) rows.push(['Start', info.pCoda.toFixed(3), '#34d399']);
      if (info.nearestClick) {
        var nck = info.nearestClick;
        var nckT = firstFinite(nck.t, nck.time_s, nck.t_s);
        if (nckT !== null) {
          rows.push(['click t', nckT.toFixed(4) + 's (±0.48 ms)', '#facc15']);
        }
        if (isFiniteNum(info.clickIciMs)) {
          rows.push(['ICI', info.clickIciMs.toFixed(1) + ' ms', '#e2e8f0']);
        }
        var cid = nck.cluster_id !== undefined ? nck.cluster_id : (nck.whale_id !== undefined ? nck.whale_id : nck.cluster);
        if (cid !== undefined && cid !== null && cid !== '') {
          rows.push(['cluster', String(cid), getWhaleColorHex(cid, opts.whaleColors)]);
        }
        if (isFiniteNum(nck.az_deg) || isFiniteNum(nck.el_deg)) {
          var azStr = isFiniteNum(nck.az_deg) ? (nck.az_deg.toFixed(1) + '°') : '—';
          var elStr = isFiniteNum(nck.el_deg) ? (nck.el_deg.toFixed(1) + '°') : '—';
          rows.push(['az / el', azStr + ' / ' + elStr, '#38bdf8']);
        }
        if (isFiniteNum(nck.tdoa_resid_ms)) {
          rows.push(['TDOA resid', nck.tdoa_resid_ms.toFixed(3) + ' ms', '#a78bfa']);
        }
        if (isFiniteNum(nck.mag_db)) {
          rows.push(['level', nck.mag_db.toFixed(1) + ' dB', '#fb7185']);
        }
      }
      if (info.coda) {
        var cdId = info.coda.whale_id !== undefined ? info.coda.whale_id
          : (info.coda.cluster_id !== undefined ? info.coda.cluster_id : info.coda.cluster);
        rows.push(['coda', info.coda.rhythm_code || info.coda.label || 'Coda', getWhaleColorHex(cdId, opts.whaleColors)]);
      }
      for (var i = 0; i < rows.length; i++) {
        var line = document.createElement('div');
        line.style.display = 'flex';
        line.style.justifyContent = 'space-between';
        line.style.gap = '12px';
        line.style.lineHeight = '1.45';
        var kSpan = document.createElement('span');
        kSpan.textContent = rows[i][0];
        kSpan.style.opacity = '0.72';
        var vSpan = document.createElement('span');
        vSpan.textContent = rows[i][1];
        vSpan.style.color = rows[i][2];
        vSpan.style.fontWeight = '600';
        line.appendChild(kSpan);
        line.appendChild(vSpan);
        el.appendChild(line);
      }

      if (isFiniteNum(clientX) && isFiniteNum(clientY)) {
        var vw = typeof window !== 'undefined' ? (window.innerWidth || 1200) : 1200;
        var vh = typeof window !== 'undefined' ? (window.innerHeight || 800) : 800;
        var tw = el.offsetWidth || 156;
        var th = el.offsetHeight || 88;
        var left = clientX + 14;
        var top = clientY + 14;
        if (left + tw > vw - 10) left = clientX - tw - 14;
        if (top + th > vh - 10) top = clientY - th - 14;
        el.style.position = 'fixed';
        el.style.left = Math.max(8, left) + 'px';
        el.style.top = Math.max(8, top) + 'px';
      }
    }

    function getCanvasPoint(ev) {
      var rect = canvas.getBoundingClientRect();
      return {
        x: ev.clientX - rect.left,
        y: ev.clientY - rect.top
      };
    }

    function buildHoverInfo(x, y, clientX, clientY) {
      if (!data || !layout) return null;
      if (x < layout.plotX0 || x > layout.plotX1) return null;
      var inPanel = null;
      if (y >= layout.specTop && y <= layout.specBot) inPanel = 'spec';
      else if (y >= layout.probTop && y <= layout.probBot) inPanel = 'prob';
      if (!inPanel) return null;

      var t = timeOfX(x);
      var f = inPanel === 'spec' ? freqOfY(y) : null;
      var pClick = sampleSeries(data.clickProb, t, data.durationS);
      var pCoda = sampleSeries(data.codaProb, t, data.durationS);
      var tolS = (8 / Math.max(1, layout.plotW)) * data.durationS;
      var hit = findCodaAtTime(t, tolS);
      var clickTolS = Math.min(0.065, (12 / Math.max(1, layout.plotW)) * data.durationS);
      var nearClick = findNearestClick(t, clickTolS);

      return {
        x: x,
        y: y,
        clientX: clientX,
        clientY: clientY,
        t: t,
        f: f,
        pClick: pClick,
        pCoda: pCoda,
        coda: hit ? hit.raw : null,
        codaIndex: hit ? hit.index : -1,
        nearestClick: nearClick ? nearClick.raw : null,
        clickIciMs: nearClick ? nearClick.iciMs : null,
        localizationMode: data.localizationMode,
        inPanel: inPanel
      };
    }

    function clearHover() {
      if (hoverState !== null) {
        hoverState = null;
        updateTooltip(null);
        if (typeof opts.onHover === 'function') opts.onHover(null);
        scheduleRender();
      }
    }

    function onPointerDown(ev) {
      if (ev.button !== undefined && ev.button !== 0 && ev.pointerType === 'mouse') return;
      if (!data || !layout) return;
      var pt = getCanvasPoint(ev);
      if (pt.x < layout.plotX0 || pt.x > layout.plotX1 || pt.y < layout.specTop || pt.y > layout.probBot) {
        return;
      }
      dragState.active = true;
      dragState.dragging = false;
      dragState.pointerId = ev.pointerId;
      dragState.shiftKey = !!ev.shiftKey;
      dragState.downX = pt.x;
      dragState.downY = pt.y;
      dragState.curX = pt.x;
      dragState.curY = pt.y;
      try {
        if (typeof canvas.setPointerCapture === 'function' && ev.pointerId !== undefined) {
          canvas.setPointerCapture(ev.pointerId);
        }
      } catch (e) {
        // Ignore pointer capture failures cleanly.
      }
    }

    function onPointerMove(ev) {
      if (!layout) return;
      var pt = getCanvasPoint(ev);

      if (dragState.active && (dragState.pointerId === ev.pointerId || ev.pointerId === undefined)) {
        dragState.curX = pt.x;
        dragState.curY = pt.y;
        var dx = Math.abs(dragState.curX - dragState.downX);
        var threshold = dragState.shiftKey ? 6 : 12;
        if (dx > threshold) {
          dragState.dragging = true;
          updateTooltip(null);
          scheduleRender();
          return;
        }
      }

      var info = buildHoverInfo(pt.x, pt.y, ev.clientX, ev.clientY);
      if (info) {
        hoverState = info;
        updateTooltip(info, ev.clientX, ev.clientY);
        if (typeof opts.onHover === 'function') opts.onHover(info);
        scheduleRender();
      } else {
        clearHover();
      }
    }

    function onPointerUp(ev) {
      if (!dragState.active) return;
      if (dragState.pointerId !== ev.pointerId && ev.pointerId !== undefined) return;
      var pt = getCanvasPoint(ev);
      var wasDragging = dragState.dragging;
      var downX = dragState.downX;
      var pid = dragState.pointerId;
      dragState.active = false;
      dragState.dragging = false;
      dragState.pointerId = null;

      try {
        if (typeof canvas.releasePointerCapture === 'function' && pid !== undefined) {
          canvas.releasePointerCapture(pid);
        }
      } catch (e) {
        // Ignore release errors cleanly.
      }

      if (!data || !layout) return;

      if (wasDragging) {
        var t0 = timeOfX(Math.min(downX, pt.x));
        var t1 = timeOfX(Math.max(downX, pt.x));
        if (t1 - t0 >= 0.05 && typeof opts.onSelectRange === 'function') {
          opts.onSelectRange({ start_s: Number(t0.toFixed(4)), end_s: Number(t1.toFixed(4)) });
        }
        scheduleRender();
        return;
      }

      var seekT = timeOfX(pt.x);
      var tolS = (10 / Math.max(1, layout.plotW)) * data.durationS;
      var hit = findCodaAtTime(seekT, tolS);
      if (typeof opts.onSeek === 'function') {
        opts.onSeek(seekT);
      }
      if (hit && typeof opts.onSelectCoda === 'function') {
        opts.onSelectCoda(hit.raw, hit.index);
      }
      scheduleRender();
    }

    function onPointerCancel() {
      dragState.active = false;
      dragState.dragging = false;
      dragState.pointerId = null;
      scheduleRender();
    }

    function onPointerLeave() {
      if (!dragState.dragging) clearHover();
    }

    function onVisibilityChange() {
      pageHidden = (typeof document !== 'undefined' && document.hidden === true);
      if (pageHidden) {
        stopLoop();
      } else {
        lastFrameTs = 0;
        scheduleRender();
      }
    }

    function onMotionChange(ev) {
      reducedMotion = !!(ev && ev.matches);
      if (reducedMotion) clearRipples();
      scheduleRender();
    }

    function resize() {
      if (destroyed) return;
      var rect = typeof canvas.getBoundingClientRect === 'function'
        ? canvas.getBoundingClientRect()
        : { width: 0, height: 0 };
      var w = rect.width || canvas.clientWidth || canvas.width || 960;
      var h = rect.height || canvas.clientHeight || canvas.height || 410;
      if (w <= 0 || h <= 0) return;

      var nextDpr = clamp(
        (typeof window !== 'undefined' && isFiniteNum(window.devicePixelRatio)) ? window.devicePixelRatio : 1,
        1,
        2
      );
      var nextW = Math.round(w);
      var nextH = Math.round(h);
      var targetBackW = Math.round(nextW * nextDpr);
      var targetBackH = Math.round(nextH * nextDpr);

      if (nextW === cssW && nextH === cssH && nextDpr === dpr &&
          canvas.width === targetBackW && canvas.height === targetBackH) {
        return;
      }

      cssW = nextW;
      cssH = nextH;
      dpr = nextDpr;
      canvas.width = targetBackW;
      canvas.height = targetBackH;
      layout = computeLayout(cssW, cssH);
      staticDirty = true;
      renderFrame();
      if (needsContinuousLoop()) scheduleRender();
    }

    // Bind events
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('pointerleave', onPointerLeave);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    if (motionMql) {
      if (typeof motionMql.addEventListener === 'function') {
        motionMql.addEventListener('change', onMotionChange);
      } else if (typeof motionMql.addListener === 'function') {
        motionMql.addListener(onMotionChange);
      }
    }

    var ro = null;
    var winResizeBound = false;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(function () { resize(); });
      ro.observe(canvas);
    } else if (typeof window !== 'undefined') {
      window.addEventListener('resize', resize);
      winResizeBound = true;
    }

    // Initial synchronous size & frame
    resize();
    scheduleRender();

    return {
      setData: function (nextData, focus) {
        if (destroyed) return;
        data = normalizeData(nextData);
        if (data && focus && focus.tile) {
          data.focus = focus;
          data.minHz = focus.low;
          data.maxHz = focus.high;
          data.clicks = data.codas = data.codaStarts = data.clickProb = data.codaProb = [];
        }
        layout = computeLayout(cssW, cssH);
        lastPlayheadS = null;
        clearRipples();
        highlightedCodaIdx = -1;
        tileDirty = true;
        staticDirty = true;
        if (hoverState && data) {
          hoverState = buildHoverInfo(hoverState.x, hoverState.y, hoverState.clientX, hoverState.clientY);
          updateTooltip(hoverState, hoverState ? hoverState.clientX : null, hoverState ? hoverState.clientY : null);
        } else if (!data) {
          clearHover();
        }
        renderFrame();
        scheduleRender();
      },

      setPlayheadGetter: function (fn) {
        playheadGetter = (typeof fn === 'function') ? fn : null;
        lastPlayheadS = null;
        scheduleRender();
      },

      setPlayhead: function (tS) {
        manualPlayhead = isFiniteNum(tS) ? tS : null;
        if (manualPlayhead === null) lastPlayheadS = null;
        renderFrame();
        if (activeRippleCount > 0 || needsContinuousLoop()) scheduleRender();
      },

      setLoopRange: function (range) {
        if (range && isFiniteNum(range.start_s) && isFiniteNum(range.end_s) && range.end_s > range.start_s) {
          loopRange = { start_s: range.start_s, end_s: range.end_s };
        } else {
          loopRange = null;
        }
        renderFrame();
        scheduleRender();
      },

      setOptions: function (nextOpts) {
        if (!nextOpts || typeof nextOpts !== 'object') return;
        var prevColorMap = opts.colorMap;
        var keys = [
          'showEnvelopes', 'showClicks', 'showCodas', 'showSpectrogram',
          'clickThr', 'codaThr', 'liveMode', 'colorMap', 'playbackRate',
          'whaleColors', 'tooltipEl', 'onHover', 'onSeek', 'onSelectCoda', 'onSelectRange'
        ];
        for (var i = 0; i < keys.length; i++) {
          var k = keys[i];
          if (Object.prototype.hasOwnProperty.call(nextOpts, k)) {
            opts[k] = nextOpts[k];
          }
        }
        if (opts.colorMap !== prevColorMap) {
          tileDirty = true;
        }
        staticDirty = true;
        renderFrame();
        scheduleRender();
      },

      highlightCoda: function (idx) {
        var nextIdx = isFiniteNum(idx) ? Math.floor(idx) : -1;
        if (nextIdx < 0) nextIdx = -1;
        if (nextIdx !== highlightedCodaIdx) {
          highlightedCodaIdx = nextIdx;
          renderFrame();
          scheduleRender();
        }
      },

      setHoverTime: function (tS) {
        var next = isFiniteNum(tS) ? tS : null;
        if (next !== externalHoverTime) {
          externalHoverTime = next;
          renderFrame();
        }
      },

      getMode: function () {
        return data ? data.mode : 'idle';
      },

      resize: resize,

      renderNow: function () {
        if (destroyed) return;
        if (!layout) resize();
        else renderFrame();
      },

      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        stopLoop();
        updateTooltip(null);

        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointercancel', onPointerCancel);
        canvas.removeEventListener('pointerleave', onPointerLeave);

        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', onVisibilityChange);
        }
        if (motionMql) {
          if (typeof motionMql.removeEventListener === 'function') {
            motionMql.removeEventListener('change', onMotionChange);
          } else if (typeof motionMql.removeListener === 'function') {
            motionMql.removeListener(onMotionChange);
          }
        }
        if (ro) {
          ro.disconnect();
          ro = null;
        }
        if (winResizeBound && typeof window !== 'undefined') {
          window.removeEventListener('resize', resize);
        }

        staticCanvas = null;
        staticCtx = null;
        tileCanvas = null;
        envTileCanvas = null;
        data = null;
      }
    };
  }

  function getColorMapNames() {
    return Object.keys(COLOR_MAP_STOPS);
  }

  global.WhaleUI = global.WhaleUI || {};
  global.WhaleUI.Spectrogram = {
    createSpectrogram: createSpectrogram,
    decodeSpectrogram: decodeSpectrogram,
    normalizeData: normalizeData,
    getColorMapNames: getColorMapNames,
    WHALE_COLORS: WHALE_COLORS.slice()
  };
  global.WhaleUI.Waterfall = global.WhaleUI.Spectrogram;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
