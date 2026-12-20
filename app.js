/* Ear of Poseidon — Live Deep-Ocean Whale Observatory Integrator
 * Powered by PhaseHunter-Coda v3 · Zero build step, zero external CDNs.
 * Connects:
 *   - Modal Live GET /detect, GET /feed & POST /detect_upload APIs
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
  var FEED_API = "https://crimeacs--phasehunter-coda-live-livedetector-detect.us-east.modal.run/feed";
  var DEFAULT_PRESET = "s09_norway_3d";
  var WINDOW_STEP_S = 6;
  var MAX_ARCHIVE_OFFSET_S = 594;
  var LIVE_FEED_POLL_MS = 20000;

  var LIVE_PRESETS = {
    orcasound_lab_live: true,
    orcasound_bush_point_live: true,
    orcasound_port_townsend_live: true,
    ooi_axial_live: true,
    ooi_slope_live: true
  };

  var LIVE_FALLBACK_ORDER = [
    "orcasound_lab_live",
    "orcasound_bush_point_live",
    "orcasound_port_townsend_live",
    "ooi_axial_live"
  ];

  var CATEGORY_META = {
    foraging_sweep: { label: "FORAGING SWEEP", cls: "is-foraging" },
    social_coda: { label: "SOCIAL CODA", cls: "is-coda" },
    multi_whale_dialogue: { label: "MULTI-WHALE DIALOGUE", cls: "is-dialogue" },
    coastal_live: { label: "LIVE COASTAL", cls: "is-coastal" },
    echolocation_clicks: { label: "ECHOLOCATION", cls: "is-foraging" },
    ambient_quiet: { label: "QUIET ABYSS", cls: "is-quiet" }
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

  function formatRelativeTime(isoStr) {
    if (!isoStr) return "just now";
    var ts = Date.parse(isoStr);
    if (!isFinite(ts)) return "recent";
    var diffS = Math.floor((Date.now() - ts) / 1000);
    if (diffS < 15) return "just now";
    if (diffS < 60) return diffS + "s ago";
    var diffM = Math.floor(diffS / 60);
    if (diffM < 60) return diffM + "m ago";
    var diffH = Math.floor(diffM / 60);
    if (diffH < 24) return diffH + "h ago";
    var diffD = Math.floor(diffH / 24);
    return diffD + "d ago";
  }

  function formatUtcShort(isoStr) {
    if (!isoStr) return "--:-- UTC";
    var d = new Date(isoStr);
    if (isNaN(d.getTime())) return String(isoStr).slice(11, 19) + " UTC";
    var hh = String(d.getUTCHours()).padStart(2, "0");
    var mm = String(d.getUTCMinutes()).padStart(2, "0");
    var ss = String(d.getUTCSeconds()).padStart(2, "0");
    return hh + ":" + mm + ":" + ss + " UTC";
  }

  function compute3DBearingSummary(data) {
    var clicks = Array.isArray(data && data.clicks) ? data.clicks : [];
    var loc = (data && data.array_geometry) || {};
    var azList = [];
    var elList = [];
    for (var i = 0; i < clicks.length; i++) {
      var c = clicks[i];
      if (c && typeof c.azimuth_deg === "number" && isFinite(c.azimuth_deg)) {
        azList.push(c.azimuth_deg);
      }
      if (c && typeof c.elevation_deg === "number" && isFinite(c.elevation_deg)) {
        elList.push(c.elevation_deg);
      }
    }
    var nCl = typeof loc.n_clusters === "number" && loc.n_clusters > 0 ? loc.n_clusters : null;
    if (azList.length >= 2) {
      var az0 = Math.round(azList[0]);
      var az1 = Math.round(azList[azList.length - 1]);
      var elSorted = elList.slice().sort(function (a, b) { return a - b; });
      var medEl = elSorted.length ? Math.round(elSorted[Math.floor(elSorted.length / 2)]) : 0;
      var elStr = (medEl >= 0 ? "+" : "") + medEl + "°";
      return "Az " + az0 + "°→" + az1 + "° · El " + elStr + (nCl ? (" · " + nCl + " cl.") : "");
    }
    if (nCl) {
      return "3D Array · " + nCl + " clusters";
    }
    return "3D Tetrahedral Array";
  }

  function buildFallbackInterpretation(data, codas, station) {
    var caveat = "Acoustic pattern match from cetacean bioacoustics literature — not a literal translation.";
    var clicks = Array.isArray(data && data.clicks) ? data.clicks : [];
    var nClicks = clicks.length;
    var nCodas = Array.isArray(codas) ? codas.length : 0;
    var maxP = typeof data.max_p_coda_present === "number" ? data.max_p_coda_present : 0;
    var preset = data.preset || "";
    var is3D = Boolean(data.is_3d || (data.array_geometry && data.array_geometry.is_3d));
    var durS = typeof data.duration_s === "number" && isFinite(data.duration_s) ? data.duration_s : 6.0;

    if (is3D && nClicks >= 5) {
      return {
        headline: "Deep Foraging Sweep — 3D Localized Click Choir",
        category: "foraging_sweep",
        confidence_label: nClicks >= 12 ? "High" : "Moderate",
        summary: "4-channel tetrahedral TDOA localized " + nClicks + " coherent sperm whale clicks across this " + durS.toFixed(1) + " s window, consistent with coordinated deep-water foraging echolocation.",
        evidence_bullets: [
          nClicks + " broadband clicks localized in 3D azimuth & elevation",
          compute3DBearingSummary(data),
          "Max coda presence probability p=" + maxP.toFixed(3)
        ],
        caveat: caveat
      };
    }

    if (nCodas > 0 && maxP >= 0.45) {
      var multi = Boolean(data.multi_whale_hint || codas.some(function (c) { return c && c.multi_whale_overlap; }));
      var codes = codas.slice(0, 3).map(function (c) { return c.rhythm_code || c.rhythm || "coda"; }).join(", ");
      return {
        headline: multi ? ("Multi-Whale Coda Dialogue (" + codes + ")") : ("Sperm Whale Social Coda (" + codes + ")"),
        category: multi ? "multi_whale_dialogue" : "social_coda",
        confidence_label: maxP >= 0.75 ? "High" : "Moderate",
        summary: "Structured sperm whale coda rhythm detected (max p=" + maxP.toFixed(2) + "). Distinct inter-click interval patterns act as culturally learned vocal clan identity badges during social exchanges.",
        evidence_bullets: [
          nClicks + " clicks grouped into " + nCodas + " decoded coda(s) (max p=" + maxP.toFixed(2) + ")",
          "Decoded rhythm pattern(s): " + codes,
          multi ? "Overlapping click bursts indicate multiple vocalizing whales" : "Single-whale structured coda timing"
        ],
        caveat: caveat
      };
    }

    if (preset.indexOf("orcasound_") === 0) {
      return {
        headline: nClicks >= 3 ? ("Salish Sea Live — " + nClicks + " Broadband Clicks") : "Salish Sea Live — Coastal Ambient Soundscape",
        category: "coastal_live",
        confidence_label: nClicks >= 3 ? "Moderate" : "High",
        summary: "Live Salish Sea coastal hydrophone streaming 48 kHz audio (" + nClicks + " click candidate(s), max coda p=" + maxP.toFixed(2) + ").",
        evidence_bullets: [
          "Live 48 kHz HLS segment from " + ((station && station.region) || "Salish Sea, WA"),
          nClicks + " impulsive transient(s) detected above click threshold",
          "No sperm whale social coda structure active in this slice"
        ],
        caveat: caveat
      };
    }

    if (nClicks >= 3) {
      return {
        headline: "Echolocation Click Train — " + nClicks + " Clicks",
        category: "echolocation_clicks",
        confidence_label: maxP >= 0.30 ? "High" : "Moderate",
        summary: "Detected " + nClicks + " broadband impulsive clicks without a confirmed social coda start (max p=" + maxP.toFixed(2) + "), consistent with foraging echolocation or distant whales.",
        evidence_bullets: [
          nClicks + " clicks detected over " + durS.toFixed(1) + " s",
          "Max coda presence probability p=" + maxP.toFixed(3),
          "No social coda start exceeded confirmation threshold"
        ],
        caveat: caveat
      };
    }

    return {
      headline: "Quiet Ocean Window — No Whale Codas",
      category: "ambient_quiet",
      confidence_label: "High",
      summary: "No sperm whale codas active in this " + durS.toFixed(1) + " s window (" + nClicks + " click candidate(s), max p=" + maxP.toFixed(3) + ").",
      evidence_bullets: [
        nClicks + " click(s) above threshold; max coda presence p=" + maxP.toFixed(3),
        "Background spectrum consistent with ambient seafloor acoustics",
        "PhaseHunter-Coda v3 suppresses periodic seafloor instrument pings"
      ],
      caveat: caveat
    };
  }

  function buildLocalFeedItem(data, codas, station) {
    var preset = data.is_upload ? "upload" : (data.preset || DEFAULT_PRESET);
    var clicks = Array.isArray(data.clicks) ? data.clicks : [];
    var nClicks = clicks.length;
    var nCodas = Array.isArray(codas) ? codas.length : 0;
    var is3D = Boolean(data.is_3d || (data.array_geometry && data.array_geometry.is_3d));
    var isLive = Boolean(data.mode === "LIVE" || LIVE_PRESETS[preset]);
    var interp = data.interpretation || buildFallbackInterpretation(data, codas, station);
    var depthM = typeof data.depth_m === "number" ? data.depth_m : (station && typeof station.depthM === "number" ? station.depthM : null);
    var offS = typeof data.offset_s === "number" && isFinite(data.offset_s) ? Math.round(data.offset_s * 10) / 10 : 0;

    var rhythmLabel;
    if (nCodas > 0) {
      var codes = codas.slice(0, 2).map(function (c) { return c.rhythm_code || c.rhythm || "coda"; }).join(", ");
      rhythmLabel = codes + " (" + nClicks + " clicks)";
    } else if (nClicks > 0) {
      rhythmLabel = "Click Train (" + nClicks + " clicks)";
    } else if (preset.indexOf("orcasound_") === 0) {
      rhythmLabel = "Coastal Ambient (0 clicks)";
    } else {
      rhythmLabel = "Quiet Seafloor (0 clicks)";
    }

    var bearingSummary;
    if (is3D) {
      bearingSummary = compute3DBearingSummary(data);
    } else if (isLive) {
      bearingSummary = "Omnidirectional Live" + (depthM ? (" · " + Math.round(depthM).toLocaleString() + " m") : "");
    } else {
      bearingSummary = "Omnidirectional" + (depthM ? (" · " + Math.round(depthM).toLocaleString() + " m") : "");
    }

    var tsUtc = data.utc_timestamp || new Date().toISOString();
    return {
      id: "local_" + preset + "_" + offS + "_" + Date.now(),
      timestamp_utc: tsUtc,
      preset: preset,
      offset_s: offS,
      station_name: data.station_name || (station && station.shortTitle) || data.title || preset,
      region: data.region || (station && station.region) || "",
      depth_m: depthM,
      is_3d: is3D,
      is_live: isLive,
      is_upload: Boolean(data.is_upload),
      n_clicks: nClicks,
      n_codas: nCodas,
      max_p_coda: typeof data.max_p_coda_present === "number" ? data.max_p_coda_present : 0,
      rhythm_label: rhythmLabel,
      bearing_summary: bearingSummary,
      headline: interp.headline || data.title || preset,
      category: interp.category || "ambient_quiet",
      confidence_label: interp.confidence_label || "Moderate"
    };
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
      listenLatestBtn: $("listenLatestBtn"),
      goLiveBtn: $("goLiveBtn"),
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
      spherePanel: $("spherePanel"),
      sphereModeBadge: $("sphereModeBadge"),
      sphereAutoSpin: $("sphereAutoSpin"),
      sphereTrailsBtn: $("sphereTrailsBtn"),
      sphereResetBtn: $("sphereResetBtn"),
      switch3DBtn: $("switch3DBtn"),
      sphereCanvas: $("sphereCanvas"),
      decoderPanel: $("decoderPanel"),
      decoderHelpTip: $("decoderHelpTip"),
      decoderCategoryBadge: $("decoderCategoryBadge"),
      decoderConfidencePill: $("decoderConfidencePill"),
      decoderHeadline: $("decoderHeadline"),
      decoderSummary: $("decoderSummary"),
      decStatClicks: $("decStatClicks"),
      decStatRhythm: $("decStatRhythm"),
      decStatBearing: $("decStatBearing"),
      decStatDepthConf: $("decStatDepthConf"),
      decoderBullets: $("decoderBullets"),
      decoderCaveat: $("decoderCaveat"),
      feedPanel: $("feedPanel"),
      feedCountBadge: $("feedCountBadge"),
      feedSyncStatus: $("feedSyncStatus"),
      feedRefreshBtn: $("feedRefreshBtn"),
      feedFilters: $("feedFilters"),
      feedList: $("feedList"),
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
      toastTimer: null,
      liveMode: false,
      feedPollTimer: null,
      feedFilter: "all",
      feedItems: [],
      localFeedItems: []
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

      if (els.listenLatestBtn) {
        els.listenLatestBtn.innerHTML = st.playing
          ? '<span aria-hidden="true">&#10074;&#10074;</span> Listening Live'
          : '<span aria-hidden="true">&#9654;</span> Listen to Latest';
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

    // ---- "What It Might Mean (?)" Decoder Renderer ----
    function renderDecoder(data, codas, station, loc) {
      var interp = (data && data.interpretation && typeof data.interpretation === "object")
        ? data.interpretation
        : buildFallbackInterpretation(data || {}, codas || [], station);

      var catKey = interp.category || "ambient_quiet";
      var catMeta = CATEGORY_META[catKey] || { label: String(catKey).replace(/_/g, " ").toUpperCase(), cls: "is-quiet" };

      if (els.decoderCategoryBadge) {
        els.decoderCategoryBadge.textContent = catMeta.label;
        els.decoderCategoryBadge.className = "eop-cat-badge " + catMeta.cls;
      }

      var confLabel = interp.confidence_label || "Moderate";
      if (els.decoderConfidencePill) {
        var confLow = String(confLabel).toLowerCase();
        var confCls = confLow.indexOf("high") >= 0 ? "is-high" : (confLow.indexOf("explor") >= 0 ? "is-exploratory" : "is-moderate");
        els.decoderConfidencePill.textContent = confLabel;
        els.decoderConfidencePill.className = "eop-conf-pill " + confCls;
      }

      if (els.decoderHeadline) {
        els.decoderHeadline.textContent = interp.headline || "Ocean acoustic slice analyzed";
      }
      if (els.decoderSummary) {
        els.decoderSummary.textContent = interp.summary || "";
      }

      // 4 Stat Tiles
      var clicks = Array.isArray(data && data.clicks) ? data.clicks : [];
      var nClicks = clicks.length;
      var nCodas = Array.isArray(codas) ? codas.length : 0;
      var maxP = typeof data.max_p_coda_present === "number" ? data.max_p_coda_present : 0;
      var depthM = typeof data.depth_m === "number" ? data.depth_m : (station && typeof station.depthM === "number" ? station.depthM : null);
      var is3D = Boolean((loc && loc.is3D) || data.is_3d || (data.array_geometry && data.array_geometry.is_3d));
      var isLive = Boolean(data.mode === "LIVE" || LIVE_PRESETS[data.preset || state.preset]);

      if (els.decStatClicks) {
        els.decStatClicks.textContent = nClicks + (nClicks === 1 ? " click" : " clicks") + (nCodas > 0 ? (" · " + nCodas + " coda" + (nCodas === 1 ? "" : "s")) : "");
      }

      if (els.decStatRhythm) {
        if (nCodas > 0) {
          var rCodes = codas.slice(0, 2).map(function (c) { return c.rhythm_code || c.rhythm || "Coda"; }).join(", ");
          els.decStatRhythm.textContent = rCodes;
        } else if (nClicks >= 3) {
          var medIci = data.ici_summary && typeof data.ici_summary.median_ms === "number" ? Math.round(data.ici_summary.median_ms) + " ms ICI" : "Click Train";
          els.decStatRhythm.textContent = medIci;
        } else {
          els.decStatRhythm.textContent = (data.preset || "").indexOf("orcasound_") === 0 ? "Coastal Ambient" : "Ambient Quiet";
        }
      }

      if (els.decStatBearing) {
        els.decStatBearing.textContent = is3D
          ? compute3DBearingSummary(data)
          : (isLive ? "Omnidirectional Live" : "Omnidirectional Proxy");
      }

      if (els.decStatDepthConf) {
        var depthTxt = depthM ? (Math.round(depthM).toLocaleString() + " m") : (is3D ? "~10 m array" : "Seafloor");
        els.decStatDepthConf.textContent = depthTxt + " · p=" + (maxP * 100).toFixed(0) + "%";
      }

      // Evidence Bullets
      if (els.decoderBullets) {
        while (els.decoderBullets.firstChild) {
          els.decoderBullets.removeChild(els.decoderBullets.firstChild);
        }
        var bullets = Array.isArray(interp.evidence_bullets) && interp.evidence_bullets.length
          ? interp.evidence_bullets.slice(0, 4)
          : ["Signal analyzed by PhaseHunter-Coda v3."];
        for (var i = 0; i < bullets.length; i++) {
          var li = document.createElement("li");
          li.textContent = String(bullets[i]);
          els.decoderBullets.appendChild(li);
        }
      }

      // Caveat
      if (els.decoderCaveat) {
        var cavText = interp.caveat || "Acoustic pattern match from cetacean bioacoustics literature — not a literal translation.";
        while (els.decoderCaveat.firstChild) {
          els.decoderCaveat.removeChild(els.decoderCaveat.firstChild);
        }
        var ico = document.createElement("span");
        ico.className = "eop-caveat-icon";
        ico.setAttribute("aria-hidden", "true");
        ico.textContent = "?";
        var txt = document.createElement("span");
        txt.textContent = cavText;
        els.decoderCaveat.appendChild(ico);
        els.decoderCaveat.appendChild(txt);
      }
    }

    // ---- Real-Time "All Previous Detections" Live Feed ----
    function mergeFeedItems(serverItems, localItems) {
      var seen = {};
      var combined = [];
      var all = (localItems || []).concat(serverItems || []);
      for (var i = 0; i < all.length; i++) {
        var it = all[i];
        if (!it) continue;
        var key = (it.preset || "") + "::" + String(it.offset_s || 0) + "::" + String(it.headline || "");
        if (it.id && seen["id:" + it.id]) continue;
        if (seen[key]) continue;
        if (it.id) seen["id:" + it.id] = true;
        seen[key] = true;
        combined.push(it);
      }
      combined.sort(function (a, b) {
        var ta = Date.parse(a.timestamp_utc || "") || 0;
        var tb = Date.parse(b.timestamp_utc || "") || 0;
        return tb - ta;
      });
      return combined.slice(0, 60);
    }

    function filterFeedItems(items, filterKey) {
      if (!filterKey || filterKey === "all") return items;
      return items.filter(function (it) {
        if (filterKey === "3d") return Boolean(it.is_3d || it.preset === "s09_norway_3d");
        if (filterKey === "codas") return Boolean((it.n_codas && it.n_codas > 0) || it.category === "social_coda" || it.category === "multi_whale_dialogue");
        if (filterKey === "live") return Boolean(it.is_live || LIVE_PRESETS[it.preset]);
        return true;
      });
    }

    function renderFeed() {
      if (!els.feedList) return;
      var filtered = filterFeedItems(state.feedItems, state.feedFilter);
      if (els.feedCountBadge) {
        els.feedCountBadge.textContent = filtered.length + (filtered.length === 1 ? " event" : " events");
      }

      while (els.feedList.firstChild) {
        els.feedList.removeChild(els.feedList.firstChild);
      }

      if (!filtered.length) {
        var empty = document.createElement("div");
        empty.className = "eop-feed-empty";
        empty.textContent = "No detections match this filter yet. Switch stations or click Stream & Detect to log new ocean events.";
        els.feedList.appendChild(empty);
        return;
      }

      for (var i = 0; i < filtered.length; i++) {
        (function (item) {
          var row = document.createElement("div");
          row.className = "eop-feed-row";
          row.setAttribute("role", "listitem");
          var isCur = item.preset === state.preset && Math.abs((Number(item.offset_s) || 0) - (Number(state.offsetS) || 0)) < 0.25;
          if (isCur) row.classList.add("is-current");

          // 1. Time column
          var timeCol = document.createElement("div");
          timeCol.className = "eop-feed-time";
          timeCol.title = item.timestamp_utc || "";
          var rel = document.createElement("span");
          rel.className = "eop-feed-rel";
          rel.textContent = formatRelativeTime(item.timestamp_utc);
          var utc = document.createElement("span");
          utc.className = "eop-feed-utc";
          utc.textContent = formatUtcShort(item.timestamp_utc);
          timeCol.appendChild(rel);
          timeCol.appendChild(utc);

          // 2. Station badge + name
          var stCol = document.createElement("div");
          stCol.className = "eop-feed-station";
          var tag = document.createElement("span");
          if (item.is_3d) {
            tag.className = "eop-station-tag is-3d";
            tag.textContent = "3D ARRAY";
          } else if (item.is_live || LIVE_PRESETS[item.preset]) {
            tag.className = "eop-station-tag is-live";
            tag.textContent = "LIVE";
          } else {
            tag.className = "eop-station-tag is-archive";
            tag.textContent = "ARCHIVE";
          }
          var stName = document.createElement("span");
          stName.className = "eop-station-name";
          stName.textContent = item.station_name || item.preset || "Hydrophone";
          stName.title = stName.textContent;
          stCol.appendChild(tag);
          stCol.appendChild(stName);

          // 3. Meaning headline + click/coda rhythm stats
          var meanCol = document.createElement("div");
          meanCol.className = "eop-feed-meaning";
          var head = document.createElement("span");
          head.className = "eop-feed-headline";
          head.textContent = item.headline || "Ocean acoustic event";
          head.title = head.textContent;
          var rhy = document.createElement("span");
          rhy.className = "eop-feed-rhythm";
          var statParts = [];
          if (item.rhythm_label) {
            statParts.push(item.rhythm_label);
          } else {
            statParts.push((item.n_clicks || 0) + " clicks · " + (item.n_codas || 0) + " codas");
          }
          if (typeof item.max_p_coda === "number") {
            statParts.push("p=" + (item.max_p_coda * 100).toFixed(0) + "%");
          }
          rhy.textContent = statParts.join(" · ");
          meanCol.appendChild(head);
          meanCol.appendChild(rhy);

          // 4. Bearing / Range summary
          var bearCol = document.createElement("div");
          bearCol.className = "eop-feed-bearing";
          bearCol.textContent = item.bearing_summary || (item.is_3d ? "3D Localized" : "Omnidirectional");
          bearCol.title = bearCol.textContent;

          // 5. Replay action
          var replayBtn = document.createElement("button");
          replayBtn.type = "button";
          replayBtn.className = "ph-btn ph-btn-sec eop-replay-btn";
          replayBtn.textContent = "▶ Replay";
          if (item.is_upload) {
            replayBtn.disabled = true;
            replayBtn.title = "Custom uploads are local to this session";
          } else {
            replayBtn.title = "Replay " + item.preset + " @ +" + (item.offset_s || 0) + "s";
            replayBtn.addEventListener("click", function () {
              replayFeedItem(item);
            });
          }

          row.appendChild(timeCol);
          row.appendChild(stCol);
          row.appendChild(meanCol);
          row.appendChild(bearCol);
          row.appendChild(replayBtn);
          els.feedList.appendChild(row);
        })(filtered[i]);
      }
    }

    async function fetchFeed(opts) {
      opts = opts || {};
      if (els.feedSyncStatus && !opts.silent) {
        els.feedSyncStatus.textContent = "Syncing feed…";
      }
      try {
        var res = await fetch(FEED_API);
        if (!res.ok) throw new Error("HTTP " + res.status);
        var json = await res.json();
        var items = Array.isArray(json && json.items) ? json.items : (Array.isArray(json) ? json : []);
        state.feedItems = mergeFeedItems(items, state.localFeedItems);
        renderFeed();
        if (els.feedSyncStatus) {
          var now = new Date();
          els.feedSyncStatus.textContent = "Synced " + String(now.getUTCHours()).padStart(2, "0") + ":" + String(now.getUTCMinutes()).padStart(2, "0") + ":" + String(now.getUTCSeconds()).padStart(2, "0") + " UTC" + (state.liveMode ? " · Auto 20s" : "");
        }
      } catch (err) {
        if (els.feedSyncStatus) {
          els.feedSyncStatus.textContent = state.feedItems.length ? "Local feed active" : "Feed offline (local log active)";
        }
        renderFeed();
      }
    }

    function prependLocalDetection(data, codas, station) {
      if (!data) return;
      var item = buildLocalFeedItem(data, codas, station);
      state.localFeedItems.unshift(item);
      if (state.localFeedItems.length > 30) {
        state.localFeedItems = state.localFeedItems.slice(0, 30);
      }
      state.feedItems = mergeFeedItems(state.feedItems, state.localFeedItems);
      renderFeed();
    }

    function replayFeedItem(item) {
      if (!item || !item.preset || item.is_upload) return;
      if (radio.isActive()) {
        radio.stop({ pauseAudio: false });
      }
      setLiveModeState(false);
      state.activeMomentKey = null;
      var off = LIVE_PRESETS[item.preset] ? 0 : (Number(item.offset_s) || 0);
      if (els.spherePanel && typeof els.spherePanel.scrollIntoView === "function") {
        els.spherePanel.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      showToast("Replaying " + (item.station_name || item.preset) + (LIVE_PRESETS[item.preset] ? " (LIVE)" : (" @ +" + off + "s")), "ok");
      loadStream(item.preset, off, { autoplay: true });
    }

    function startFeedPolling() {
      stopFeedPolling();
      state.feedPollTimer = setInterval(function () {
        fetchFeed({ silent: true });
      }, LIVE_FEED_POLL_MS);
    }

    function stopFeedPolling() {
      if (state.feedPollTimer) {
        clearInterval(state.feedPollTimer);
        state.feedPollTimer = null;
      }
    }

    function setLiveModeState(active) {
      state.liveMode = Boolean(active);
      if (els.goLiveBtn) {
        els.goLiveBtn.classList.toggle("is-active", state.liveMode);
        els.goLiveBtn.setAttribute("aria-pressed", state.liveMode ? "true" : "false");
        els.goLiveBtn.innerHTML = state.liveMode
          ? '<span class="eop-live-dot" aria-hidden="true"></span> LIVE ON'
          : '<span class="eop-live-dot" aria-hidden="true"></span> GO LIVE';
      }
      if (state.liveMode) {
        startFeedPolling();
      } else {
        stopFeedPolling();
      }
    }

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
        els.offset.title = isLive ? "Live hydrophone stream always pulls the newest window" : "Offset into public archive recording (seconds)";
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
        setLivePill("LIVE OCEAN NETWORK", "is-live");
      } else if (loc.is3D) {
        setLivePill("LIVE 3D ARRAY · NORWAY", "is-live");
      } else {
        setLivePill("ARCHIVE · PUBLIC WAV", "is-archive");
      }

      // Normalize codas via CodaDNA
      var codas = CodaDNA ? CodaDNA.normalizeCodas(data) : [];
      state.codas = codas;

      // Update "What It Might Mean (?)" Decoder & Live Stats Card
      renderDecoder(data, codas, station, loc);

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

      // Prepend newly scanned detection to live feed immediately & refresh server feed
      prependLocalDetection(data, codas, station);
      if (!opts.skipFeedRefresh) {
        fetchFeed({ silent: true });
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
        var err = new Error((data && data.error) || ("Modal API HTTP " + res.status));
        if (data && data.offline) err.offline = true;
        throw err;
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
      setStatus("Streaming " + preset + (LIVE_PRESETS[preset] ? " (live hydrophone)" : (" @ +" + off + "s")) + " from Modal GPU…", "");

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
        if (reqId !== state.requestSeq) return false;
        await applyPayload(data, { autoplay: Boolean(opts.autoplay) });
        if (radio.isActive()) {
          radio.setOffset(off);
        }
        return true;
      } catch (err) {
        if (err && err.name === "AbortError") return false;
        if (reqId !== state.requestSeq) return false;
        setLivePill("ERROR", "is-error");
        var msg = err && err.message ? err.message : String(err);
        setStatus("Stream error: " + msg, "error");
        showToast("Stream error: " + msg, "error");
        return false;
      } finally {
        if (reqId === state.requestSeq) {
          state.loading = false;
          if (els.runBtn) els.runBtn.disabled = false;
        }
      }
    }

    function selectPreset(preset, offsetOverride, opts) {
      opts = opts || {};
      if (radio.isActive() && !opts.keepRadio) {
        radio.stop({ pauseAudio: false });
      }
      if (!LIVE_PRESETS[preset] && !opts.keepLiveMode) {
        setLiveModeState(false);
      }
      state.activeMomentKey = null;
      var defaultOff = 0;
      if (typeof offsetOverride === "number" && isFinite(offsetOverride)) {
        defaultOff = offsetOverride;
      } else if (HUD && HUD.STATIONS && HUD.STATIONS[preset] && typeof HUD.STATIONS[preset].defaultOffsetS === "number") {
        defaultOff = HUD.STATIONS[preset].defaultOffsetS;
      }
      return loadStream(preset, defaultOff, { autoplay: Boolean(opts.autoplay) });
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
          setStatus("Ocean Radio: prefetching next +6s window" + (LIVE_PRESETS[state.preset] ? " (LIVE)…" : (" (+" + info.offsetS + "s)…")), "");
        } else if (status === "ready") {
          setStatus("Ocean Radio: next window ready — zero-gap swap armed", "ok");
        }
      },
      onStateChange: function (active) {
        if (els.radioBtn) {
          els.radioBtn.classList.toggle("is-active", active);
          els.radioBtn.setAttribute("aria-pressed", active ? "true" : "false");
          els.radioBtn.textContent = active ? "Ocean Radio: ON" : "Ocean Radio";
        }
        if (!active && state.liveMode) {
          setLiveModeState(false);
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

    // ---- Hero CTAs: "▶ Listen to Latest" & "● GO LIVE" ----
    if (els.listenLatestBtn) {
      els.listenLatestBtn.addEventListener("click", function () {
        if (engine.getState().hasAudio) {
          if (engine.isPlaying()) {
            engine.pause();
          } else {
            engine.play(0).catch(function (err) {
              showToast("Audio error: " + (err && err.message ? err.message : String(err)), "error");
            });
          }
        } else {
          loadStream(state.preset, state.offsetS, { autoplay: true });
        }
      });
    }

    if (els.goLiveBtn) {
      els.goLiveBtn.addEventListener("click", async function () {
        if (state.liveMode || radio.isActive()) {
          radio.stop({ pauseAudio: false });
          setLiveModeState(false);
          showToast("Live Ocean Radio paused", "ok");
          return;
        }

        setLiveModeState(true);
        var targetPresets = LIVE_PRESETS[state.preset]
          ? [state.preset].concat(LIVE_FALLBACK_ORDER.filter(function (p) { return p !== state.preset; }))
          : LIVE_FALLBACK_ORDER.slice();

        showToast("Connecting to Live Ocean Hydrophone Network…", "ok");
        var connected = false;
        for (var i = 0; i < targetPresets.length; i++) {
          var p = targetPresets[i];
          var ok = await loadStream(p, 0, { autoplay: true });
          if (ok) {
            connected = true;
            break;
          }
        }

        if (!connected) {
          setLiveModeState(false);
          showToast("Live stations temporarily unavailable — try Norway 3D Array or MBARI", "error");
          return;
        }

        radio.start(0, { useLoaded: true }).catch(function (err) {
          showToast("Live Radio: " + (err && err.message ? err.message : String(err)), "error");
        });
      });
    }

    // ---- Wire Live Feed Controls ----
    if (els.feedFilters) {
      els.feedFilters.addEventListener("click", function (ev) {
        var chip = ev.target && ev.target.closest(".eop-filter-chip");
        if (!chip) return;
        var f = chip.getAttribute("data-filter") || "all";
        state.feedFilter = f;
        var chips = els.feedFilters.querySelectorAll(".eop-filter-chip");
        for (var i = 0; i < chips.length; i++) {
          var isAct = chips[i].getAttribute("data-filter") === f;
          chips[i].classList.toggle("is-active", isAct);
          chips[i].setAttribute("aria-pressed", isAct ? "true" : "false");
        }
        renderFeed();
      });
    }

    if (els.feedRefreshBtn) {
      els.feedRefreshBtn.addEventListener("click", function () {
        fetchFeed({ silent: false });
      });
    }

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
            setLiveModeState(false);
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
            await applyPayload(data, { autoplay: false, skipFeedRefresh: true });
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

    // ---- Boot from URL Params or Default Preset + Fetch Live Feed ----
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
    fetchFeed({ silent: false });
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
