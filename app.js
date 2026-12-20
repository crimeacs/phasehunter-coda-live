/* PhaseHunter-Coda Live — Full-Stack Magic Demo Integrator
 * Zero build step, zero external CDNs. Connects:
 *   - Modal Live GET /detect & POST /detect_upload APIs
 *   - window.WhaleUI.HUD (hud.js)
 *   - window.WhaleUI.Sphere3D (sphere3d.js)
 *   - window.WhaleUI.Spectrogram (spectrogram.js)
 *   - window.WhaleUI.CodaDNA (coda_dna.js)
 *   - window.WhaleAudioEngine & window.OceanRadioController (whale_audio.js)
 */
(function (root) {
  "use strict";

  var DETECT_API = "https://crimeacs--phasehunter-coda-live-livedetector-detect.us-east.modal.run";
  var UPLOAD_API = "https://crimeacs--phasehunter-coda-live-livedetector-detect.us-east.modal.run/detect_upload";
  var DEFAULT_PRESET = "mbari_2022_whales";
  var WINDOW_STEP_S = 6;
  var MAX_ARCHIVE_OFFSET_S = 594;

  var LIVE_PRESETS = {
    ooi_axial_live: true,
    ooi_slope_live: true
  };

  function $(id) {
    return document.getElementById(id);
  }

  function formatTimecode(curS, durS) {
    var c = typeof curS === "number" && isFinite(curS) ? Math.max(0, curS) : 0;
    var d = typeof durS === "number" && isFinite(durS) && durS > 0 ? durS : 6;
    var cStr = (c < 10 ? "0" : "") + c.toFixed(2);
    var dStr = (d < 10 ? "0" : "") + d.toFixed(2);
    return cStr + " / " + dStr + " s";
  }

  function summarizeJsonForDrawer(data) {
    if (!data || typeof data !== "object") return "{}";
    var clone = {};
    var keys = Object.keys(data);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var v = data[k];
      if (k === "audio_wav_b64" && typeof v === "string") {
        clone[k] = "<base64 WAV: " + v.length + " chars>";
      } else if ((k === "spectrogram_b64" || k === "spec_u8_b64" || k === "spectrogram_u8") && typeof v === "string") {
        clone[k] = "<base64 spectrogram: " + v.length + " chars>";
      } else if (k === "spectrogram" && Array.isArray(v)) {
        var cols = Array.isArray(v[0]) ? v[0].length : 0;
        clone[k] = "<matrix " + v.length + "x" + cols + ">";
      } else {
        clone[k] = v;
      }
    }
    try {
      return JSON.stringify(clone, null, 2);
    } catch (_) {
      return "{}";
    }
  }

  function init() {
    var HUD = root.WhaleUI && root.WhaleUI.HUD;
    var Sphere3D = root.WhaleUI && root.WhaleUI.Sphere3D;
    var Spectrogram = root.WhaleUI && root.WhaleUI.Spectrogram;
    var CodaDNA = root.WhaleUI && root.WhaleUI.CodaDNA;

    var els = {
      modelBadge: $("modelBadge"),
      livePill: $("livePill"),
      presetPills: $("presetPills"),
      preset: $("preset"),
      offset: $("offset"),
      runBtn: $("runBtn"),
      stepBtn: $("stepBtn"),
      momentsBar: $("momentsBar"),
      dropzone: $("dropzone"),
      dropzoneLabel: $("dropzoneLabel"),
      fileInput: $("fileInput"),
      hudLocBadge: $("hudLocBadge"),
      utcClock: $("utcClock"),
      bathymetry: $("bathymetry"),
      stCodas: $("stCodas"),
      stCodasSub: $("stCodasSub"),
      stClicks: $("stClicks"),
      stProb: $("stProb"),
      probGauge: $("probGauge"),
      stSr: $("stSr"),
      stNyquist: $("stNyquist"),
      stMs: $("stMs"),
      stModel: $("stModel"),
      sphereModeBadge: $("sphereModeBadge"),
      sphereAutoSpin: $("sphereAutoSpin"),
      sphereTrailsBtn: $("sphereTrailsBtn"),
      sphereResetBtn: $("sphereResetBtn"),
      switch3DBtn: $("switch3DBtn"),
      sphereCanvas: $("sphereCanvas"),
      toggleSpectrogram: $("toggleSpectrogram"),
      toggleEnv: $("toggleEnv"),
      toggleClicks: $("toggleClicks"),
      toggleCodas: $("toggleCodas"),
      sourceModeBadge: $("sourceModeBadge"),
      plot: $("plot"),
      plotTooltip: $("plotTooltip"),
      status: $("status"),
      playBtn: $("playBtn"),
      loopBtn: $("loopBtn"),
      timecode: $("timecode"),
      speed05Btn: $("speed05Btn"),
      speed1Btn: $("speed1Btn"),
      bandpassBtn: $("bandpassBtn"),
      radioBtn: $("radioBtn"),
      volumeSlider: $("volumeSlider"),
      player: $("player"),
      dnaSummary: $("dnaSummary"),
      dnaTimeline: $("dnaTimeline"),
      dnaGrid: $("dnaGrid"),
      jsonOut: $("jsonOut"),
      toast: $("toast")
    };

    var state = {
      preset: DEFAULT_PRESET,
      offsetS: 0,
      activeMomentKey: null,
      data: null,
      codas: [],
      durationS: 6.0,
      loading: false,
      abortCtrl: null,
      requestSeq: 0,
      autoSpin: true,
      showTrails: true,
      loopingCodaIdx: -1,
      toastTimer: null
    };

    // ---- Toast & Status Helpers ----
    function showToast(msg, kind) {
      if (!els.toast) return;
      els.toast.textContent = String(msg || "");
      els.toast.className = "ph-toast" + (kind === "error" ? " is-error" : (kind === "ok" ? " is-ok" : ""));
      els.toast.hidden = false;
      if (state.toastTimer) clearTimeout(state.toastTimer);
      state.toastTimer = setTimeout(function () {
        els.toast.hidden = true;
      }, 3400);
    }

    function setStatus(msg, kind) {
      if (!els.status) return;
      els.status.textContent = String(msg || "");
      els.status.className = "ph-status-bar" + (kind ? " is-" + kind : "");
    }

    function setLivePill(text, cls) {
      if (!els.livePill) return;
      els.livePill.textContent = text;
      els.livePill.className = "ph-live-pill " + (cls || "is-idle");
    }

    // ---- Start UTC Clock ----
    if (HUD && els.utcClock) {
      HUD.startUtcClock(els.utcClock);
    }

    // ---- Initialize WebAudio Engine ----
    var engine = new root.WhaleAudioEngine({
      playbackRate: 1.0,
      filterMode: "raw",
      sonarPing: true,
      volume: els.volumeSlider ? Number(els.volumeSlider.value) || 0.85 : 0.85
    });

    // ---- Initialize 3D Ocean Sphere ----
    var sphere = null;
    if (Sphere3D && els.sphereCanvas) {
      sphere = Sphere3D.createSphere3D(els.sphereCanvas, {
        autoSpin: state.autoSpin,
        showTrails: state.showTrails,
        showLabels: true,
        showGrid: true,
        showTooltip: true,
        showSwitchButton: true,
        switchButtonLabel: "Switch to Norway 3D Array (s09_norway_3d)",
        onSwitchTo3D: function (targetPreset) {
          selectPreset(targetPreset || "s09_norway_3d", 0);
        },
        onSelectClick: function (clickRaw) {
          if (clickRaw && typeof clickRaw.t === "number" && isFinite(clickRaw.t)) {
            engine.seek(clickRaw.t);
            syncPlayhead(clickRaw.t);
            showToast("Seeked to click at +" + clickRaw.t.toFixed(2) + "s", "ok");
          }
        }
      });
      sphere.setPlayheadGetter(function () {
        return engine.getCurrentTime();
      });
    }

    // ---- Initialize 60fps Bioluminescent Spectrogram ----
    var spectrogram = null;
    if (Spectrogram && els.plot) {
      spectrogram = Spectrogram.createSpectrogram(els.plot, {
        showSpectrogram: true,
        showEnvelopes: null,
        showClicks: true,
        showCodas: true,
        tooltipEl: els.plotTooltip,
        onSeek: function (tS) {
          engine.seek(tS);
          syncPlayhead(tS);
        },
        onSelectCoda: function (coda, idx) {
          handleLoopCodaByIndex(idx, coda);
        },
        onSelectRange: function (startS, endS) {
          handleLoopRange(startS, endS, -1);
        }
      });
      spectrogram.setPlayheadGetter(function () {
        return engine.getCurrentTime();
      });
    }

    // ---- Playhead Sync (60fps across Sphere3D, Spectrogram, CodaDNA, Timecode) ----
    function syncPlayhead(tS, durS) {
      var dur = typeof durS === "number" && isFinite(durS) && durS > 0 ? durS : state.durationS;
      if (els.timecode) {
        els.timecode.textContent = formatTimecode(tS, dur);
      }
      if (sphere) {
        sphere.setPlayhead(tS);
      }
      if (spectrogram) {
        spectrogram.setPlayhead(tS);
      }
      if (CodaDNA) {
        CodaDNA.updatePlayhead(tS);
      }
    }

    engine.onTimeUpdate(function (tS, durS) {
      syncPlayhead(tS, durS);
    });

    engine.onCodaCross(function (marker) {
      if (!state.codas.length || !marker) return;
      for (var i = 0; i < state.codas.length; i++) {
        if (Math.abs(state.codas[i].t_start - marker.t) < 0.08) {
          if (CodaDNA) CodaDNA.setActiveCoda(i);
          if (spectrogram) spectrogram.highlightCoda(i);
          break;
        }
      }
    });

    // ---- Sync Audio Deck UI ----
    function syncAudioDeckUI(audioState) {
      var st = audioState || engine.getState();

      if (els.playBtn) {
        els.playBtn.textContent = st.playing ? "Pause" : "Play";
        els.playBtn.classList.toggle("is-playing", Boolean(st.playing));
        els.playBtn.setAttribute("aria-pressed", st.playing ? "true" : "false");
      }

      if (els.loopBtn) {
        var loopActive = Boolean(st.loop && st.loop.active);
        els.loopBtn.classList.toggle("is-active", loopActive);
        els.loopBtn.setAttribute("aria-pressed", loopActive ? "true" : "false");
        els.loopBtn.textContent = loopActive ? "Loop: ON" : "Loop";
      }

      var isSlow = st.playbackRate < 0.75;
      if (els.speed05Btn) {
        els.speed05Btn.classList.toggle("is-active", isSlow);
        els.speed05Btn.setAttribute("aria-pressed", isSlow ? "true" : "false");
        els.speed05Btn.textContent = Math.abs(st.playbackRate - 0.25) < 0.05 ? "0.25x Deep" : "0.5x Slow-Mo";
      }
      if (els.speed1Btn) {
        els.speed1Btn.classList.toggle("is-active", !isSlow);
        els.speed1Btn.setAttribute("aria-pressed", !isSlow ? "true" : "false");
      }

      if (els.bandpassBtn) {
        var isWhale = st.filterMode === "whale";
        els.bandpassBtn.classList.toggle("is-active", isWhale);
        els.bandpassBtn.setAttribute("aria-pressed", isWhale ? "true" : "false");
      }

      if (spectrogram) {
        spectrogram.setOptions({ playbackRate: st.playbackRate });
        if (!st.loop || !st.loop.active) {
          spectrogram.setLoopRange(null);
          if (state.loopingCodaIdx !== -1) {
            state.loopingCodaIdx = -1;
            if (CodaDNA) CodaDNA.setLoopingCoda(-1);
          }
        }
      }
    }

    engine.onStateChange(syncAudioDeckUI);

    // ---- Coda Selection & Looping Helpers ----
    function handleLoopRange(startS, endS, codaIdx) {
      if (!engine.getState().hasAudio) {
        showToast("No audio loaded to loop yet.", "error");
        return;
      }
      var s = Math.max(0, Number(startS) || 0);
      var e = Math.min(state.durationS, Number(endS) || state.durationS);
      if (e - s < 0.05) e = Math.min(state.durationS, s + 0.5);

      state.loopingCodaIdx = typeof codaIdx === "number" ? codaIdx : -1;
      if (CodaDNA) {
        if (state.loopingCodaIdx >= 0) CodaDNA.setActiveCoda(state.loopingCodaIdx);
        CodaDNA.setLoopingCoda(state.loopingCodaIdx);
      }
      if (spectrogram) {
        spectrogram.setLoopRange({ start_s: s, end_s: e });
        if (state.loopingCodaIdx >= 0) spectrogram.highlightCoda(state.loopingCodaIdx);
      }
      engine.loopSegment(s, e).catch(function (err) {
        showToast("Playback blocked: " + (err && err.message ? err.message : "click Play"), "error");
      });
    }

    function handleStopLoop() {
      state.loopingCodaIdx = -1;
      engine.clearLoop();
      if (spectrogram) spectrogram.setLoopRange(null);
      if (CodaDNA) CodaDNA.setLoopingCoda(-1);
    }

    function handleLoopCodaByIndex(idx, codaOverride) {
      var coda = codaOverride || (idx >= 0 && idx < state.codas.length ? state.codas[idx] : null);
      if (!coda) return;
      if (state.loopingCodaIdx === idx && engine.getLoopState().active) {
        handleStopLoop();
        return;
      }
      var range = CodaDNA && typeof CodaDNA.getLoopRange === "function"
        ? CodaDNA.getLoopRange(coda, state.durationS)
        : {
            start_s: Math.max(0, (coda.t_start || coda.tStart || 0) - 0.12),
            end_s: Math.min(state.durationS, (coda.t_end || coda.tEnd || (coda.t_start || 0) + 0.6) + 0.18)
          };
      if (range) {
        handleLoopRange(range.start_s, range.end_s, idx);
        showToast("Looping Coda #" + (idx + 1) + " (" + range.start_s.toFixed(2) + "s–" + range.end_s.toFixed(2) + "s)", "ok");
      }
    }

    var dnaCallbacks = {
      onSelectCoda: function (coda, idx) {
        if (!coda) return;
        if (spectrogram) spectrogram.highlightCoda(idx);
        engine.seek(coda.t_start);
        engine.play(coda.t_start).catch(function () {});
      },
      onLoopCoda: function (info) {
        if (!info) {
          handleStopLoop();
          return;
        }
        handleLoopRange(info.start_s, info.end_s, info.index);
      },
      onStopLoop: function () {
        handleStopLoop();
      },
      onHoverCoda: function (coda, idx) {
        if (spectrogram) {
          spectrogram.highlightCoda(coda ? idx : (state.loopingCodaIdx >= 0 ? state.loopingCodaIdx : -1));
        }
      },
      onSeek: function (tS) {
        engine.seek(tS);
        syncPlayhead(tS);
      }
    };

    // Clicking anywhere on a Coda DNA card (outside buttons/details) loops that exact coda!
    if (els.dnaGrid) {
      els.dnaGrid.addEventListener("click", function (ev) {
        if (ev.target && ev.target.closest("button, a, summary, details, .ph-coda-details")) {
          return;
        }
        var card = ev.target && ev.target.closest(".ph-coda-card");
        if (!card) return;
        var idxAttr = card.getAttribute("data-coda-idx");
        var idx = idxAttr !== null ? parseInt(idxAttr, 10) : -1;
        if (isFinite(idx) && idx >= 0 && idx < state.codas.length) {
          handleLoopCodaByIndex(idx, state.codas[idx]);
        }
      });
    }

    // ---- Preset UI Sync ----
    function syncPresetUI(preset, offsetS) {
      if (els.preset && preset && els.preset.value !== preset) {
        els.preset.value = preset;
      }
      if (els.offset && typeof offsetS === "number" && isFinite(offsetS)) {
        els.offset.value = String(offsetS);
      }
      if (els.offset) {
        var isLive = Boolean(LIVE_PRESETS[preset]);
        els.offset.disabled = isLive;
        els.offset.title = isLive ? "Live OOI stream always pulls the newest seafloor window" : "Offset into public archive recording (seconds)";
      }
      if (els.presetPills) {
        var pills = els.presetPills.querySelectorAll(".ph-preset-pill");
        for (var i = 0; i < pills.length; i++) {
          var p = pills[i].getAttribute("data-preset");
          var active = p === preset;
          pills[i].classList.toggle("is-active", active);
          pills[i].setAttribute("aria-pressed", active ? "true" : "false");
        }
      }
    }

    // ---- Apply API Payload to All Modules ----
    async function applyPayload(data, opts) {
      opts = opts || {};
      state.data = data;
      state.durationS = (typeof data.duration_s === "number" && isFinite(data.duration_s) && data.duration_s > 0)
        ? data.duration_s
        : 6.0;
      state.loopingCodaIdx = -1;

      var presetId = data.is_upload ? "upload" : (data.preset || state.preset);
      var station = HUD ? HUD.getStation(data) : null;
      var loc = HUD ? HUD.getLocalizationInfo(data, station) : { is3D: false, label: "Omnidirectional Range Proxy" };

      // Live / Archive / Upload pill
      if (data.is_upload || (station && station.mode === "UPLOAD")) {
        setLivePill("UPLOAD · CUSTOM", "is-upload");
      } else if ((station && station.mode === "LIVE") || LIVE_PRESETS[presetId]) {
        setLivePill("LIVE · OOI SEAFLOOR", "is-live");
      } else {
        setLivePill("ARCHIVE · PUBLIC WAV", "is-archive");
      }

      // Normalize codas via CodaDNA
      var codas = CodaDNA ? CodaDNA.normalizeCodas(data) : [];
      state.codas = codas;

      // Update Bathymetry & KPIs
      if (HUD) {
        HUD.renderBathymetry(els.bathymetry, data);
        HUD.updateKPIs({
          codas: els.stCodas,
          clicks: els.stClicks,
          prob: els.stProb,
          gauge: els.probGauge,
          sr: els.stSr,
          nyquist: els.stNyquist,
          latency: els.stMs,
          model: els.stModel,
          modelBadge: els.modelBadge,
          locMode: els.hudLocBadge,
          sourceMode: els.sourceModeBadge
        }, data, codas);

        if (els.stCodasSub) {
          els.stCodasSub.textContent = codas.length > 0
            ? (codas.length + (codas.length === 1 ? " coda decoded" : " codas decoded"))
            : "Thresholded onset picks";
        }

        var moments = HUD.getDefaultMoments(presetId, data);
        HUD.renderMoments(els.momentsBar, moments, state.activeMomentKey !== null ? state.activeMomentKey : state.offsetS, function (moment, key) {
          state.activeMomentKey = key;
          if (radio.isActive()) radio.stop({ pauseAudio: false });
          loadStream(state.preset, moment.offset_s, { autoplay: true });
        });
      }

      // Update 3D Ocean Sphere & Honest Mode Badge
      if (els.sphereModeBadge) {
        els.sphereModeBadge.textContent = loc.label;
        els.sphereModeBadge.className = loc.is3D ? "ph-sphere-mode-badge is-3d" : "ph-sphere-mode-badge is-omni";
      }
      if (els.switch3DBtn) {
        els.switch3DBtn.hidden = Boolean(loc.is3D);
      }
      if (sphere) {
        sphere.setData(data);
      }

      // Update Spectrogram
      if (spectrogram) {
        var isLive = Boolean((station && station.mode === "LIVE") || LIVE_PRESETS[presetId]);
        spectrogram.setLoopRange(null);
        spectrogram.setOptions({ liveMode: isLive });
        spectrogram.setData(data);
      }

      // Update Coda DNA Timeline & Barcode Cards
      if (els.dnaSummary) {
        els.dnaSummary.textContent = codas.length + (codas.length === 1 ? " coda candidate" : " coda candidates");
      }
      if (CodaDNA) {
        CodaDNA.setLoopingCoda(-1);
        CodaDNA.setActiveCoda(-1);
        CodaDNA.renderTimeline(els.dnaTimeline, codas, data, dnaCallbacks);
        CodaDNA.renderCards(els.dnaGrid, codas, data, dnaCallbacks);
      }

      // Update Raw JSON Drawer
      if (els.jsonOut) {
        els.jsonOut.textContent = summarizeJsonForDrawer(data);
      }

      // Load Audio into WebAudio Engine & Fallback <audio>
      if (data.audio_wav_b64) {
        if (els.player) {
          els.player.src = "data:audio/wav;base64," + data.audio_wav_b64;
        }
        if (!opts.skipEngineLoad) {
          try {
            await engine.loadBase64Wav(data.audio_wav_b64, data);
            if (opts.autoplay) {
              await engine.play(0);
            }
          } catch (audioErr) {
            showToast("Audio decode note: " + (audioErr && audioErr.message ? audioErr.message : "click Play"), "error");
          }
        }
      }

      syncPlayhead(engine.getCurrentTime(), state.durationS);
      syncAudioDeckUI(engine.getState());

      var nClicks = Array.isArray(data.clicks) ? data.clicks.length : 0;
      var maxPct = typeof data.max_p_coda_present === "number" ? (data.max_p_coda_present * 100).toFixed(1) + "%" : "—";
      var srcLabel = data.source_label || data.title || presetId;
      setStatus(
        srcLabel + " · " + codas.length + " codas · " + nClicks + " clicks · max P(coda) " + maxPct +
          (typeof data.inference_ms === "number" ? (" · " + Math.round(data.inference_ms) + " ms") : ""),
        codas.length > 0 ? "ok" : ""
      );
    }

    // ---- Fetch from Modal Live GET API ----
    async function fetchWindow(preset, offsetS, signal) {
      var url = DETECT_API + "?preset=" + encodeURIComponent(preset) + "&offset_s=" + encodeURIComponent(offsetS);
      var res = await fetch(url, { signal: signal });
      var data = null;
      try {
        data = await res.json();
      } catch (_) {
        throw new Error("Invalid JSON from Modal API (HTTP " + res.status + ")");
      }
      if (!res.ok || !data || data.ok === false) {
        throw new Error((data && data.error) || ("Modal API HTTP " + res.status));
      }
      return data;
    }

    async function loadStream(preset, offsetS, opts) {
      opts = opts || {};
      var reqId = ++state.requestSeq;
      if (state.abortCtrl) {
        try { state.abortCtrl.abort(); } catch (_) {}
      }
      var ctrl = typeof AbortController === "function" ? new AbortController() : null;
      state.abortCtrl = ctrl;
      state.loading = true;

      var off = LIVE_PRESETS[preset] ? 0 : Math.max(0, Number(offsetS) || 0);
      state.preset = preset;
      state.offsetS = off;
      syncPresetUI(preset, off);

      if (els.runBtn) els.runBtn.disabled = true;
      setLivePill("STREAMING…", "is-idle");
      setStatus("Streaming " + preset + (LIVE_PRESETS[preset] ? " (live seafloor)" : (" @ +" + off + "s")) + " from Modal GPU…", "");

      if (HUD && !state.data) {
        HUD.renderBathymetry(els.bathymetry, preset);
      }

      if (typeof root.writeUrlParams === "function") {
        root.writeUrlParams({
          preset: preset,
          offset: LIVE_PRESETS[preset] ? null : off
        });
      }

      try {
        var data = await fetchWindow(preset, off, ctrl ? ctrl.signal : undefined);
        if (reqId !== state.requestSeq) return;
        await applyPayload(data, { autoplay: Boolean(opts.autoplay) });
        if (radio.isActive()) {
          radio.setOffset(off);
        }
      } catch (err) {
        if (err && err.name === "AbortError") return;
        if (reqId !== state.requestSeq) return;
        setLivePill("ERROR", "is-error");
        var msg = err && err.message ? err.message : String(err);
        setStatus("Stream error: " + msg, "error");
        showToast("Stream error: " + msg, "error");
      } finally {
        if (reqId === state.requestSeq) {
          state.loading = false;
          if (els.runBtn) els.runBtn.disabled = false;
        }
      }
    }

    function selectPreset(preset, offsetOverride) {
      if (radio.isActive()) {
        radio.stop({ pauseAudio: false });
      }
      state.activeMomentKey = null;
      var defaultOff = 0;
      if (typeof offsetOverride === "number" && isFinite(offsetOverride)) {
        defaultOff = offsetOverride;
      } else if (HUD && HUD.STATIONS && HUD.STATIONS[preset] && typeof HUD.STATIONS[preset].defaultOffsetS === "number") {
        defaultOff = HUD.STATIONS[preset].defaultOffsetS;
      }
      loadStream(preset, defaultOff, { autoplay: false });
    }

    function stepWindow(deltaS) {
      if (radio.isActive() && deltaS > 0) {
        radio.next();
        return;
      }
      state.activeMomentKey = null;
      if (LIVE_PRESETS[state.preset]) {
        loadStream(state.preset, 0, { autoplay: engine.isPlaying() });
        return;
      }
      var nextOff = state.offsetS + deltaS;
      if (nextOff < 0) nextOff = 0;
      if (nextOff > MAX_ARCHIVE_OFFSET_S) nextOff = 0;
      loadStream(state.preset, nextOff, { autoplay: engine.isPlaying() });
    }

    // ---- Initialize Ocean Radio Controller ----
    var radio = new root.OceanRadioController(engine, {
      windowSec: WINDOW_STEP_S,
      maxOffsetS: 580,
      prefetchAtProgress: 0.35,
      fetchFn: function (offsetS, signal) {
        var reqOff = LIVE_PRESETS[state.preset] ? 0 : offsetS;
        return fetchWindow(state.preset, reqOff, signal);
      },
      onWindowChange: function (payload, info) {
        state.offsetS = LIVE_PRESETS[state.preset] ? 0 : info.offsetS;
        syncPresetUI(state.preset, state.offsetS);
        if (typeof root.writeUrlParams === "function") {
          root.writeUrlParams({
            preset: state.preset,
            offset: LIVE_PRESETS[state.preset] ? null : state.offsetS,
            radio: true
          });
        }
        applyPayload(payload, { skipEngineLoad: true });
      },
      onPrefetchState: function (status, info) {
        if (status === "fetching") {
          setStatus("Ocean Radio: prefetching next +6s window (+" + info.offsetS + "s)…", "");
        } else if (status === "ready") {
          setStatus("Ocean Radio: next window ready (+" + info.offsetS + "s) — zero-gap swap armed", "ok");
        }
      },
      onStateChange: function (active) {
        if (els.radioBtn) {
          els.radioBtn.classList.toggle("is-active", active);
          els.radioBtn.setAttribute("aria-pressed", active ? "true" : "false");
          els.radioBtn.textContent = active ? "Ocean Radio: ON" : "Ocean Radio";
        }
        if (typeof root.writeUrlParams === "function") {
          root.writeUrlParams({ radio: active });
        }
      },
      onError: function (err) {
        var msg = err && err.message ? err.message : String(err);
        showToast("Ocean Radio: " + msg, "error");
        setStatus("Ocean Radio error: " + msg, "error");
      }
    });

    // ---- Wire Controls ----
    if (els.presetPills) {
      els.presetPills.addEventListener("click", function (ev) {
        var btn = ev.target && ev.target.closest(".ph-preset-pill");
        if (!btn) return;
        var p = btn.getAttribute("data-preset");
        if (p) selectPreset(p);
      });
    }

    if (els.preset) {
      els.preset.addEventListener("change", function () {
        selectPreset(els.preset.value);
      });
    }

    if (els.runBtn) {
      els.runBtn.addEventListener("click", function () {
        if (radio.isActive()) radio.stop({ pauseAudio: false });
        state.activeMomentKey = null;
        var off = els.offset ? Number(els.offset.value) || 0 : 0;
        loadStream(els.preset ? els.preset.value : state.preset, off, { autoplay: false });
      });
    }

    if (els.stepBtn) {
      els.stepBtn.addEventListener("click", function () {
        stepWindow(WINDOW_STEP_S);
      });
    }

    if (els.offset) {
      els.offset.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") {
          ev.preventDefault();
          if (els.runBtn) els.runBtn.click();
        }
      });
    }

    // ---- Wire 3D Sphere Controls ----
    if (els.sphereAutoSpin) {
      els.sphereAutoSpin.addEventListener("click", function () {
        state.autoSpin = !state.autoSpin;
        if (sphere) sphere.setAutoSpin(state.autoSpin);
        els.sphereAutoSpin.classList.toggle("is-active", state.autoSpin);
        els.sphereAutoSpin.setAttribute("aria-pressed", state.autoSpin ? "true" : "false");
      });
    }

    if (els.sphereTrailsBtn) {
      els.sphereTrailsBtn.addEventListener("click", function () {
        state.showTrails = !state.showTrails;
        if (sphere) sphere.setOptions({ showTrails: state.showTrails });
        els.sphereTrailsBtn.classList.toggle("is-active", state.showTrails);
        els.sphereTrailsBtn.setAttribute("aria-pressed", state.showTrails ? "true" : "false");
      });
    }

    if (els.sphereResetBtn) {
      els.sphereResetBtn.addEventListener("click", function () {
        if (sphere) sphere.resetView();
      });
    }

    if (els.switch3DBtn) {
      els.switch3DBtn.addEventListener("click", function () {
        selectPreset("s09_norway_3d", 0);
      });
    }

    // ---- Wire Spectrogram Layer Toggles ----
    function syncLayerToggles() {
      if (!spectrogram) return;
      spectrogram.setOptions({
        showSpectrogram: els.toggleSpectrogram ? Boolean(els.toggleSpectrogram.checked) : true,
        showEnvelopes: els.toggleEnv ? Boolean(els.toggleEnv.checked) : true,
        showClicks: els.toggleClicks ? Boolean(els.toggleClicks.checked) : true,
        showCodas: els.toggleCodas ? Boolean(els.toggleCodas.checked) : true
      });
    }

    [els.toggleSpectrogram, els.toggleEnv, els.toggleClicks, els.toggleCodas].forEach(function (cb) {
      if (cb) cb.addEventListener("change", syncLayerToggles);
    });

    // ---- Wire Audio "Whale Ear" Deck ----
    if (els.playBtn) {
      els.playBtn.addEventListener("click", function () {
        engine.toggle().catch(function (err) {
          showToast("Audio error: " + (err && err.message ? err.message : String(err)), "error");
        });
      });
    }

    if (els.loopBtn) {
      els.loopBtn.addEventListener("click", function () {
        if (engine.getLoopState().active) {
          handleStopLoop();
        } else if (state.codas.length > 0) {
          handleLoopCodaByIndex(0, state.codas[0]);
        } else {
          handleLoopRange(0, state.durationS, -1);
        }
      });
    }

    if (els.speed05Btn) {
      els.speed05Btn.addEventListener("click", function () {
        var cur = engine.getPlaybackRate();
        var next = Math.abs(cur - 0.5) < 0.05 ? 0.25 : 0.5;
        engine.setPlaybackRate(next);
        showToast("Playback speed: " + next + "x Slow-Mo", "ok");
      });
    }

    if (els.speed1Btn) {
      els.speed1Btn.addEventListener("click", function () {
        engine.setPlaybackRate(1.0);
        showToast("Playback speed: 1.0x Realtime", "ok");
      });
    }

    if (els.bandpassBtn) {
      els.bandpassBtn.addEventListener("click", function () {
        var mode = engine.toggleFilterMode();
        showToast(mode === "whale" ? "Whale Band (2–11 kHz) filter active" : "Raw full-spectrum hydrophone audio", "ok");
      });
    }

    if (els.radioBtn) {
      els.radioBtn.addEventListener("click", function () {
        radio.toggle(state.offsetS, { useLoaded: engine.getState().hasAudio }).catch(function (err) {
          showToast("Ocean Radio: " + (err && err.message ? err.message : String(err)), "error");
        });
      });
    }

    if (els.volumeSlider) {
      els.volumeSlider.addEventListener("input", function () {
        engine.setVolume(Number(els.volumeSlider.value));
      });
    }

    // ---- Wire Drag-and-Drop WAV/FLAC Upload ----
    if (els.dropzone && els.fileInput) {
      els.dropzone.addEventListener("click", function (ev) {
        if (ev.target !== els.fileInput) {
          els.fileInput.click();
        }
      });
      els.dropzone.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          els.fileInput.click();
        }
      });

      if (typeof root.bindDropZone === "function") {
        root.bindDropZone(els.dropzone, UPLOAD_API, {
          fileInput: els.fileInput,
          dragClass: "is-dragover",
          onStart: function (file) {
            if (radio.isActive()) radio.stop({ pauseAudio: false });
            setLivePill("UPLOADING…", "is-upload");
            setStatus("Uploading " + file.name + " to PhaseHunter-Coda GPU…", "");
            if (els.dropzoneLabel) {
              els.dropzoneLabel.textContent = "Uploading " + file.name + "…";
            }
          },
          onProgress: function (pct) {
            setStatus("Uploading audio: " + pct + "%…", "");
            if (els.dropzoneLabel) {
              els.dropzoneLabel.textContent = "Uploading… " + pct + "%";
            }
          },
          onSuccess: async function (data, file) {
            if (els.dropzoneLabel) {
              els.dropzoneLabel.textContent = "Drop hydrophone audio here or click to browse (WAV / FLAC / OGG)";
            }
            data.is_upload = true;
            data.mode = "UPLOAD";
            data.filename = data.filename || file.name;
            data.source_label = data.source_label || file.name;
            state.activeMomentKey = null;
            await applyPayload(data, { autoplay: false });
            showToast("Analyzed " + file.name + " (" + state.codas.length + " codas)", "ok");
          },
          onError: function (err) {
            if (els.dropzoneLabel) {
              els.dropzoneLabel.textContent = "Drop hydrophone audio here or click to browse (WAV / FLAC / OGG)";
            }
            setLivePill("UPLOAD ERROR", "is-error");
            var msg = err && err.message ? err.message : String(err);
            setStatus("Upload error: " + msg, "error");
            showToast("Upload failed: " + msg, "error");
          }
        });
      }
    }

    // ---- Wire Keyboard Shortcuts (Space, →, ←, S, F, R, P) ----
    if (typeof root.bindKeyboardShortcuts === "function") {
      root.bindKeyboardShortcuts({
        onTogglePlay: function () {
          engine.toggle().catch(function () {});
        },
        onNextWindow: function () {
          stepWindow(WINDOW_STEP_S);
        },
        onPrevWindow: function () {
          stepWindow(-WINDOW_STEP_S);
        },
        onCycleSlowMo: function () {
          var next = engine.cyclePlaybackRate();
          showToast("Playback speed: " + next + "x", "ok");
        },
        onToggleFilter: function () {
          var mode = engine.toggleFilterMode();
          showToast(mode === "whale" ? "Whale Band (2–11 kHz) filter active" : "Raw hydrophone audio", "ok");
        },
        onToggleRadio: function () {
          radio.toggle(state.offsetS, { useLoaded: engine.getState().hasAudio }).catch(function () {});
        },
        onToggleSonarPing: function () {
          var next = engine.setSonarPing(!engine.getSonarPing());
          showToast("Coda sonar chime: " + (next ? "ON" : "OFF"), "ok");
        }
      });
    }

    // ---- Boot from URL Params or Default Preset ----
    var params = typeof root.readUrlParams === "function" ? root.readUrlParams() : {};
    var bootPreset = params.preset && els.preset && els.preset.querySelector('option[value="' + params.preset + '"]')
      ? params.preset
      : DEFAULT_PRESET;
    var bootOffset = typeof params.offset === "number" && isFinite(params.offset) ? params.offset : 0;

    if (typeof params.rate === "number" && isFinite(params.rate)) {
      engine.setPlaybackRate(params.rate);
    }
    if (params.filter === "whale" || params.filter === "raw") {
      engine.setFilterMode(params.filter);
    }

    syncAudioDeckUI(engine.getState());
    loadStream(bootPreset, bootOffset, { autoplay: false }).then(function () {
      if (params.radio === true) {
        radio.start(state.offsetS, { useLoaded: true }).catch(function () {});
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window);
