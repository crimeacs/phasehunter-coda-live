/* One set of physical-time coordinates for a saved detection and both plots. */
(function (root) {
  "use strict";

  // The auxiliary track is 400 Hz mono PCM stamped at 4 kHz for 10× listening.
  // A mismatched or truncated preview must never set the time of the main track.
  function lowSamples(base64, duration) {
    if (!base64) return null;
    var raw;
    try { raw = atob(base64); } catch (_) { return null; }
    if (raw.length < 44 || raw.slice(0,4) !== "RIFF" || raw.slice(8,12) !== "WAVE") return null;
    var bytes = Uint8Array.from(raw, function (c) { return c.charCodeAt(0); });
    var data = new DataView(bytes.buffer);
    if (data.getUint16(20,true) !== 1 || data.getUint16(22,true) !== 1 ||
        data.getUint32(24,true) !== 4000 || data.getUint16(34,true) !== 16) return null;
    var at = 12;
    while (at + 8 <= raw.length && raw.slice(at,at+4) !== "data") {
      var size = data.getUint32(at+4,true);
      at += 8 + size + (size % 2);
    }
    if (at + 8 > raw.length) return null;
    var count = data.getUint32(at+4,true)/2;
    if (!Number.isInteger(count) || count < 160 || count > 24000 ||
        at+8+count*2 > raw.length || Math.abs(count-400*duration) > 1) return null;
    var pcm = new Float32Array(count);
    for (var i = 0; i < count; i++) pcm[i] = data.getInt16(at+8+2*i,true)/32768;
    return pcm;
  }

  // Use the selected species' six-second window. An offset in the archive or
  // the server's save time has no role in this clip-relative calculation.
  function windowStart(data, hit) {
    var calls = data.whale_calls;
    if (hit.version === "blue-shape-1") return 0; // the saved clip begins inside the call
    var check = hit.version === "humpback-1" ? calls.humpback_extension :
      calls.verification && calls.verification[hit.species];
    var t = check && check.offset_s;
    if (t == null && data.duration_s <= 6.001) return 0;
    return Number.isFinite(t) && t >= 0 && t <= Math.max(0, data.duration_s - 6) + .001 ? t : null;
  }

  function spectrum(pcm, rate, low, high, start, duration, pulses) {
    var cols = 288, rows = 64, n = Math.round(rate * (low === 10 ? .4 : .096) / 2) * 2;
    var count = pcm.length, peak = 0, time = 0, freq = 0;
    var power = new Float32Array(cols*rows);
    var real = new Float32Array(n), imag = new Float32Array(n);
    for (var r = 0; r < rows; r++) {
      var hz = high - (high-low)*r/(rows-1);
      for (var j = 0; j < n; j++) {
        var w = .5 - .5*Math.cos(2*Math.PI*j/(n-1));
        real[j] = w*Math.cos(2*Math.PI*hz*j/rate);
        imag[j] = w*Math.sin(2*Math.PI*hz*j/rate);
      }
      for (var col = 0; col < cols; col++) {
        var center = Math.round(col*(count-1)/(cols-1)), left = center - n/2;
        var a=0, b=0;
        for (var k=Math.max(0,-left); k<Math.min(n,count-left); k++) {
          a += pcm[left+k]*real[k];
          b += pcm[left+k]*imag[k];
        }
        var energy = a*a+b*b;
        power[r*cols+col] = energy;
        if (energy > peak && center/rate >= start && center/rate < start+6) {
          peak = energy;
          time = center/rate;
          freq = hz;
        }
      }
    }
    if (!peak) return null;
    // A saved low-band pulse near the brightest cell is a better time anchor
    // than the image grid. Never claim the model localized a call onset.
    var pulse = null;
    if (Array.isArray(pulses) && freq >= 14 && freq <= 35) {
      pulses.forEach(function (t) {
        if (Number.isFinite(t) && t >= start && t < Math.min(duration,start+6) &&
            Math.abs(t-time) <= .2 && (pulse === null || Math.abs(t-time) < Math.abs(pulse-time))) pulse = t;
      });
    }
    var tile = document.createElement("canvas");
    tile.width = cols;
    tile.height = rows;
    var ctx = tile.getContext("2d");
    if (!ctx) return null;
    var pixels = ctx.createImageData(cols,rows);
    for (var h=0; h<power.length; h++) {
      var v = Math.min(1, Math.max(0,1+Math.log10(Math.max(1e-9,power[h]/peak))/3.4));
      pixels.data[4*h]   = 4 + 250*Math.pow(v,4);
      pixels.data[4*h+1] = 14 + 242*Math.pow(v,1.65);
      pixels.data[4*h+2] = 35 + 196*v;
      pixels.data[4*h+3] = 255;
    }
    ctx.putImageData(pixels,0,0);
    return {tile:tile, low:low, high:high, frequency:freq, time:pulse === null ? time : pulse,
      label:pulse === null ? "Band peak" : "Pulse peak"};
  }

  async function build(data, hit, buffer) {
    if (!hit || !data.replayed_sample || !(data.duration_s > 0)) return null;
    var duration = data.duration_s;
    if (hit.kind === "coda") {
      var start = root.WhaleReview.firstCodaStart(data);
      return start === null ? null : {time:start, label:"Coda start"};
    }
    var offset = windowStart(data, hit);
    if (offset === null) return null;
    var low = hit.species === "blue" || hit.species === "fin";
    var infra = data.infrasound || {};
    var pcm = low && lowSamples(infra.audio_10x_wav_b64, duration);
    var rate = 400;
    if (!pcm && buffer && root.OfflineAudioContext && duration <= 60) {
      // Song recordings and clips lacking a saved SOFAR channel use their
      // own decoded waveform. Resampling here does not change playback.
      var speed = data.audio_time_compression_x === 10 ? 10 : 1;
      var offline = new root.OfflineAudioContext(1, buffer.duration * 8000, 8000);
      var source = offline.createBufferSource();
      source.buffer = buffer;
      source.connect(offline.destination);
      source.start();
      pcm = (await offline.startRendering()).getChannelData(0);
      rate = 8000 / speed;
    }
    var high = low ? (hit.species === "fin" ? 40 : 90) : 850;
    if (pcm && rate > 2*high) {
      var view = spectrum(pcm, rate, low ? 10 : 30, high, offset, duration, low && infra.pulse_times_s);
      if (view) return view;
    }
    return {label:"Window start", time:offset};
  }

  function mark(ctx, view, duration, x, y, width, height) {
    var cx = x + width * view.time / duration;
    var cy = y + height * (view.high-view.frequency) / (view.high-view.low);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(12, height*.12), 0, 2*Math.PI);
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#021523";
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#6fffd1";
    ctx.stroke();
    ctx.restore();
  }

  root.ReplayFocus = {build:build, mark:mark, lowSamples:lowSamples, windowStart:windowStart};
})(typeof window === "undefined" ? globalThis : window);
