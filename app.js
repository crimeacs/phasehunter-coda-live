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
  var LABEL_API = "https://crimeacs--phasehunter-coda-live-livedetector-detect.us-east.modal.run/label";
  var DATASET_API = DETECT_API + "/dataset";
  var LATEST_WHALE_API = DETECT_API + "/latest_whale";
  var DATASET_REPLAY_API = DETECT_API + "/dataset/replay/";
  var CORROBORATE_API = DETECT_API + "/corroborate";
  var CORROBORATE_CACHE_MS = 15000;
  var FALLBACK_PR_CURVE = [
    { threshold: 0.05, precision: 0.42, recall: 0.97, f1: 0.586 },
    { threshold: 0.15, precision: 0.56, recall: 0.94, f1: 0.702 },
    { threshold: 0.25, precision: 0.66, recall: 0.91, f1: 0.765 },
    { threshold: 0.35, precision: 0.72, recall: 0.86, f1: 0.784 },
    { threshold: 0.45, precision: 0.76, recall: 0.80, f1: 0.779 },
    { threshold: 0.55, precision: 0.82, recall: 0.73, f1: 0.772 },
    { threshold: 0.65, precision: 0.88, recall: 0.64, f1: 0.741 },
    { threshold: 0.75, precision: 0.93, recall: 0.53, f1: 0.675 },
    { threshold: 0.85, precision: 0.97, recall: 0.39, f1: 0.556 },
    { threshold: 0.92, precision: 0.99, recall: 0.24, f1: 0.386 }
  ];
  var DEFAULT_PRESET = "s09_norway_3d";
  var BOOT_SNAPSHOT_URL = "boot_s09.json";
  var WINDOW_STEP_S = 6;
  var MAX_ARCHIVE_OFFSET_S = 594;
  var LIVE_FEED_POLL_MS = 20000;
  var LIVE_CACHE_FRESH_MS = 30000;
  var LIVE_CACHE_STALE_MS = 90000;
  var MAX_CACHE_ENTRIES = 24;
  var PREFETCH_PRESETS = [
    "ooi_axial_obs_live",
    "orcasound_lab_live",
    "mbari_2022_whales"
  ];

  var LIVE_PRESETS = {
    orcasound_lab_live: true,
    orcasound_bush_point_live: true,
    orcasound_port_townsend_live: true,
    ooi_axial_live: true,
    ooi_axial_obs_live: true,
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
    sofar_infrasound: { label: "SOFAR INFRASOUND · 2,000 KM", cls: "is-sofar" },
    whale_song: { label: "WHALE SONG · 120–1,500 HZ", cls: "is-song" },
    vessel_noise: { label: "VESSEL NOISE", cls: "is-vessel" },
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

    var infra = data && data.infrasound && typeof data.infrasound === "object" ? data.infrasound : null;
    var infraPulses = infra && Array.isArray(infra.pulse_times_s) ? infra.pulse_times_s.length : 0;
    var infraSnr = infra && typeof infra.snr_db === "number" && isFinite(infra.snr_db) ? infra.snr_db : 0;
    if (infra && (infraPulses > 0 && infraSnr >= 6.0)) {
      var pkHz = typeof infra.peak_freq_hz === "number" && isFinite(infra.peak_freq_hz) ? infra.peak_freq_hz.toFixed(1) + " Hz" : "10–120 Hz";
      return {
        headline: "SOFAR Infrasound Waveguide Call (" + pkHz + ")",
        category: "sofar_infrasound",
        confidence_label: infraSnr >= 9.0 ? "High" : "Moderate",
        summary: "Strong low-frequency energy detected in the 10–120 Hz SOFAR waveguide (" + infraPulses + " pulse(s), SNR +" + infraSnr.toFixed(1) + " dB), consistent with long-range blue or fin whale calls propagating up to 2,000 km.",
        evidence_bullets: [
          "Peak infrasound frequency: " + pkHz + " (SOFAR SNR +" + infraSnr.toFixed(1) + " dB)",
          infraPulses + " low-frequency pulse(s) detected in the 14–32 Hz baleen band",
          "Use 'Hear 10× Infrasound' below the spectrogram to listen shifted into human hearing"
        ],
        caveat: caveat
      };
    }

    var song = data && data.song_band && typeof data.song_band === "object" ? data.song_band : null;
    var songTon = song && typeof song.peak_tonality_db === "number" && isFinite(song.peak_tonality_db) ? song.peak_tonality_db : 0;
    var songUnits = song && Array.isArray(song.units) ? song.units.length : 0;
    if (song && (song.song_status === "active_song" || (songUnits > 0 && songTon >= 18.0))) {
      var domContour = (typeof song.dominant_contour === "string" && song.dominant_contour.trim()) ? song.dominant_contour.trim() : "Harmonic moan";
      var songPkHz = typeof song.peak_hz === "number" && isFinite(song.peak_hz) ? song.peak_hz.toFixed(1) + " Hz" : "120–1,500 Hz";
      return {
        headline: "Harmonic Whale Song (" + domContour + ")",
        category: "whale_song",
        confidence_label: songTon >= 24.0 ? "High" : "Moderate",
        summary: "Clear 120–1,500 Hz tonal contour detected (" + domContour + ", peak " + songPkHz + ", +" + songTon.toFixed(1) + " dB tonality), consistent with humpback or orca vocalizations propagating 20–150 km.",
        evidence_bullets: [
          "Dominant contour: " + domContour + " (peak " + songPkHz + ")",
          "Peak tonality: +" + songTon.toFixed(1) + " dB across " + songUnits + " tonal unit(s)",
          "Use 'Isolate 120–1,500 Hz Song' below the spectrogram to hear the isolated moan"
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

    var maxPCoda = typeof data.max_p_coda_present === "number" && isFinite(data.max_p_coda_present) ? data.max_p_coda_present : 0;
    var maxPClick = 0;
    for (var ci = 0; ci < clicks.length; ci++) {
      var cp = clicks[ci] && typeof clicks[ci].p === "number" && isFinite(clicks[ci].p) ? clicks[ci].p : 0;
      if (cp > maxPClick) maxPClick = cp;
    }
    var sofarActive = Boolean(data.infrasound && data.infrasound.sofar_status === "active_call");
    var songActive = Boolean(data.song_band && data.song_band.song_status === "active_song");
    var confScore = Math.max(maxPCoda, maxPClick, sofarActive ? 0.85 : 0, songActive ? 0.80 : 0);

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
      max_p_coda: maxPCoda,
      max_p_click: maxPClick,
      confidence_score: Math.round(confScore * 10000) / 10000,
      vessel_status: (data.vessel_check && data.vessel_check.status) ? String(data.vessel_check.status) : "clear",
      acoustic_vessel_prob: (data.vessel_check && typeof data.vessel_check.acoustic_vessel_prob === "number") ? data.vessel_check.acoustic_vessel_prob : 0,
      human_label: null,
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
      } else if (k === "infrasound" && v && typeof v === "object") {
        var infraClone = {};
        var iKeys = Object.keys(v);
        for (var j = 0; j < iKeys.length; j++) {
          var ik = iKeys[j];
          if (ik === "audio_10x_wav_b64" && typeof v[ik] === "string") {
            infraClone[ik] = "<base64 10x WAV: " + v[ik].length + " chars>";
          } else {
            infraClone[ik] = v[ik];
          }
        }
        clone[k] = infraClone;
      } else if (k === "song_band" && v && typeof v === "object") {
        var songClone = {};
        var sKeys = Object.keys(v);
        for (var sj = 0; sj < sKeys.length; sj++) {
          var sk = sKeys[sj];
          if (sk === "audio_song_wav_b64" && typeof v[sk] === "string") {
            songClone[sk] = "<base64 song WAV: " + v[sk].length + " chars>";
          } else {
            songClone[sk] = v[sk];
          }
        }
        clone[k] = songClone;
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
      onnxBadge: $("onnxBadge"),
      listenLatestBtn: $("listenLatestBtn"),
      goLiveBtn: $("goLiveBtn"),
      onnxToggleBtn: $("onnxToggleBtn"),
      presetPills: $("presetPills"),
      preset: $("preset"),
      offset: $("offset"),
      runBtn: $("runBtn"),
      stepBtn: $("stepBtn"),
      momentsBar: $("momentsBar"),
      dropzone: $("dropzone"),
      dropzoneLabel: $("dropzoneLabel"),
      dropzonePill: $("dropzonePill"),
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
      columnScopeBadge: $("columnScopeBadge"),
      sphereAutoSpin: $("sphereAutoSpin"),
      sphereTrailsBtn: $("sphereTrailsBtn"),
      sphereResetBtn: $("sphereResetBtn"),
      switch3DBtn: $("switch3DBtn"),
      sphereCanvas: $("sphereCanvas"),
      whaleRosterCount: $("whaleRosterCount"),
      whaleRosterClear: $("whaleRosterClear"),
      whaleRosterList: $("whaleRosterList"),
      turnLanesWrap: $("turnLanesWrap"),
      turnLanes: $("turnLanes"),
      turnFollowUp: $("turnFollowUp"),
      turnLanesNote: $("turnLanesNote"),
      rhythmMatchWrap: $("rhythmMatchWrap"),
      rhythmMatchList: $("rhythmMatchList"),
      rhythmMatchNote: $("rhythmMatchNote"),
      rhythmSearchBtn: $("rhythmSearchBtn"),
      whaleRosterNote: $("whaleRosterNote"),
      decoderPanel: $("decoderPanel"),
      decoderHelpTip: $("decoderHelpTip"),
      decoderCategoryBadge: $("decoderCategoryBadge"),
      decoderConfidencePill: $("decoderConfidencePill"),
      vesselGuardBar: $("vesselGuardBar"),
      vesselStatusPill: $("vesselStatusPill"),
      aisMapLink: $("aisMapLink"),
      shipArrivalPanel: $("shipArrivalPanel"),
      shipArrivalSummary: $("shipArrivalSummary"),
      shipArrivalList: $("shipArrivalList"),
      corroborateCard: $("corroborateCard"),
      corroborateBadge: $("corroborateBadge"),
      corroborateSummary: $("corroborateSummary"),
      corroborateMeta: $("corroborateMeta"),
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
      feedPrBar: $("feedPrBar"),
      feedConfSlider: $("feedConfSlider"),
      feedConfVal: $("feedConfVal"),
      feedConfPresets: $("feedConfPresets"),
      prCurveCanvas: $("prCurveCanvas"),
      prPrec: $("prPrec"),
      prRec: $("prRec"),
      prF1: $("prF1"),
      prLivePrec: $("prLivePrec"),
      feedList: $("feedList"),
      datasetPanel: $("datasetPanel"),
      dsSamples: $("dsSamples"),
      dsDuration: $("dsDuration"),
      dsClicks: $("dsClicks"),
      dsSofar: $("dsSofar"),
      dsCodeBlock: $("dsCodeBlock"),
      dsCopyBtn: $("dsCopyBtn"),
      toggleSpectrogram: $("toggleSpectrogram"),
      toggleEnv: $("toggleEnv"),
      toggleClicks: $("toggleClicks"),
      toggleCodas: $("toggleCodas"),
      sourceModeBadge: $("sourceModeBadge"),
      plot: $("plot"),
      plotTooltip: $("plotTooltip"),
      songStrip: $("songStrip"),
      songStatusBadge: $("songStatusBadge"),
      songCanvas: $("songCanvas"),
      songPeakHz: $("songPeakHz"),
      songTonalityDb: $("songTonalityDb"),
      songContour: $("songContour"),
      songPlayBtn: $("songPlayBtn"),
      songNote: $("songNote"),
      sofarStrip: $("sofarStrip"),
      sofarStatusBadge: $("sofarStatusBadge"),
      sofarCanvas: $("sofarCanvas"),
      sofarPeakHz: $("sofarPeakHz"),
      sofarSnrDb: $("sofarSnrDb"),
      sofarPulses: $("sofarPulses"),
      sofarPlayBtn: $("sofarPlayBtn"),
      sofarNote: $("sofarNote"),
      status: $("status"),
      playBtn: $("playBtn"),
      loopBtn: $("loopBtn"),
      timecode: $("timecode"),
      speed05Btn: $("speed05Btn"),
      speed1Btn: $("speed1Btn"),
      bandpassBtn: $("bandpassBtn"),
      radioBtn: $("radioBtn"),
      volumeSlider: $("volumeSlider"),
      vuMeter: $("vuMeter"),
      player: $("player"),
      dnaSummary: $("dnaSummary"),
      dnaTimeline: $("dnaTimeline"),
      dnaGrid: $("dnaGrid"),
      jsonOut: $("jsonOut"),
      toast: $("toast"),
      // Palantir 100vh Cockpit & Dark Bathymetric Map controls
      theaterTabs: $("theaterTabs"),
      drawerToggleBtn: $("drawerToggleBtn"),
      drawerCountBadge: $("drawerCountBadge"),
      viewSwitch: $("viewSwitch"),
      mainStage: $("mainStage"),
      oceanMap: $("oceanMap"),
      mapRoster: $("mapRoster"),
      mapRosterToggle: $("mapRosterToggle"),
      mapRosterList: $("mapRosterList"),
      mapEntityCount: $("mapEntityCount"),
      mapCursorReadout: $("mapCursorReadout"),
      latestWhaleBanner: $("latestWhaleBanner"),
      latestBannerClose: $("latestBannerClose"),
      latestWhaleEyebrowText: $("latestWhaleEyebrowText"),
      latestWhaleAge: $("latestWhaleAge"),
      latestWhaleHeadline: $("latestWhaleHeadline"),
      latestWhaleSub: $("latestWhaleSub"),
      latestBannerPlayBtn: $("latestBannerPlayBtn"),
      latestBannerArchiveBtn: $("latestBannerArchiveBtn"),
      columnStationTitle: $("columnStationTitle"),
      columnTelemetry: $("columnTelemetry"),
      colChipDepth: $("colChipDepth"),
      colChipSignal: $("colChipSignal"),
      colChipMeaning: $("colChipMeaning"),
      colChipSofar: $("colChipSofar"),
      colChipSong: $("colChipSong"),
      inspectorDrawer: $("inspectorDrawer"),
      inspectorTabs: $("inspectorTabs"),
      tabDecoder: $("tabDecoder"),
      tabDetections: $("tabDetections"),
      tabWhales: $("tabWhales"),
      tabDataset: $("tabDataset"),
      drawerCloseBtn: $("drawerCloseBtn"),
      timeDisplay: $("timeDisplay")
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
      onnxMode: false,
      onnxBusy: false,
      viewMode: "split",
      drawerOpen: false,
      drawerTab: "decoder",
      feedPollTimer: null,
      feedFilter: "all",
      feedMinConf: 50,
      feedMetrics: null,
      localLabels: {},
      feedItems: [],
      localFeedItems: [],
      sofar: null,
      sofarPlayheadS: 0,
      sofarPlaying: false,
      sofarAudioEl: null,
      sofarLoopCount: 0,
      sofarMaxLoops: 3,
      sofarAudioB64: null,
      songBand: null,
      songPlayheadS: 0,
      songPlaying: false,
      songAudioEl: null,
      songAudioB64: null,
      latestWhale: null,
      latestWhaleSampleId: null,
      latestWhaleBusy: false,
      latestBannerDismissed: false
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
      els.status.className = "spec-hud-left ph-status-bar" + (kind ? " is-" + kind : "");
    }

    function setLivePill(text, cls) {
      if (!els.livePill) return;
      els.livePill.innerHTML = '<span class="dot-live" aria-hidden="true"></span>' + String(text || "");
      els.livePill.className = "live-pill ph-live-pill " + (cls || "is-idle");
    }

    function syncOnnxUI(opts) {
      opts = opts || {};
      var active = Boolean(state.onnxMode);
      var busy = Boolean(state.onnxBusy);
      if (els.onnxToggleBtn) {
        els.onnxToggleBtn.classList.toggle("is-active", active && !busy);
        els.onnxToggleBtn.classList.toggle("is-loading", busy);
        els.onnxToggleBtn.setAttribute("aria-pressed", active ? "true" : "false");
        els.onnxToggleBtn.disabled = busy;
        if (opts.btnText) {
          els.onnxToggleBtn.textContent = opts.btnText;
        } else if (busy) {
          els.onnxToggleBtn.textContent = "⚡ ONNX…";
        } else if (active) {
          els.onnxToggleBtn.textContent = "⚡ ONNX ON";
        } else {
          els.onnxToggleBtn.textContent = "⚡ ONNX";
        }
      }
      if (els.onnxBadge) {
        if (opts.badgeText) {
          els.onnxBadge.textContent = opts.badgeText;
          els.onnxBadge.hidden = false;
        } else if (active && state.data && state.data.inference_engine === "onnx_browser") {
          var ms = typeof state.data.inference_ms === "number" ? Math.round(state.data.inference_ms) : 0;
          els.onnxBadge.textContent = "⚡ On-Device ONNX · " + ms + " ms · 0 ms server";
          els.onnxBadge.hidden = false;
        } else if (active) {
          els.onnxBadge.textContent = "⚡ On-Device ONNX · Active";
          els.onnxBadge.hidden = false;
        } else {
          els.onnxBadge.hidden = true;
        }
      }
      if (els.dropzonePill) {
        els.dropzonePill.textContent = active ? "⚡ Zero-Server ONNX (Local)" : "POST /detect_upload";
      }
    }

    // ---- Start UTC Clock ----
    if (HUD && els.utcClock) {
      HUD.startUtcClock(els.utcClock);
    }

    // ---- Initialize Dark Bathymetric Ocean Map (EarOceanMap) ----
    var oceanMap = null;
    if (root.EarOceanMap && typeof root.EarOceanMap.createMap === "function" && els.oceanMap) {
      oceanMap = root.EarOceanMap.createMap(els.oceanMap, {
        onSelectPreset: function (p) {
          selectPreset(p, 0);
        },
        cursorEl: els.mapCursorReadout,
        rosterEl: els.mapRosterList,
        countEl: els.mapEntityCount
      });
    }

    var THEATER_DEFAULT_PRESET = {
      norway: "s09_norway_3d",
      pacific: "ooi_axial_obs_live",
      salish: "orcasound_lab_live",
      monterey: "mbari_2022_whales"
    };

    var STATION_HUMAN_META = {
      s09_norway_3d: { title: "Andenes Canyon, Norway · 4-Ch 3D Array", depth: "1,200 m canyon" },
      ooi_axial_obs_live: { title: "Axial Seamount · 200 Hz 3C OBS Live", depth: "2,608 m seamount" },
      ooi_axial_live: { title: "Axial Seamount · 64 kHz Live", depth: "2,608 m caldera" },
      ooi_slope_live: { title: "Oregon Slope Base · 64 kHz Live", depth: "2,908 m abyssal" },
      orcasound_lab_live: { title: "Orcasound Lab · Haro Strait Live", depth: "12 m coastal" },
      orcasound_bush_point_live: { title: "Bush Point · Puget Sound Live", depth: "15 m coastal" },
      orcasound_port_townsend_live: { title: "Port Townsend · Salish Sea Live", depth: "10 m coastal" },
      mbari_2022_whales: { title: "Monterey Canyon · MBARI 3-Whale Coda", depth: "891 m canyon" },
      mbari_2025_discovery: { title: "Monterey Canyon · MBARI 2025 Discovery", depth: "891 m canyon" },
      mbari_2022_quiet: { title: "Monterey Canyon · MBARI Quiet Control", depth: "891 m canyon" }
    };

    function getTheaterForPreset(preset) {
      if (root.EarOceanMap && root.EarOceanMap.STATIONS && root.EarOceanMap.STATIONS[preset]) {
        return root.EarOceanMap.STATIONS[preset].theater || "norway";
      }
      if (!preset) return "norway";
      if (preset.indexOf("ooi_") === 0) return "pacific";
      if (preset.indexOf("orcasound_") === 0) return "salish";
      if (preset.indexOf("mbari_") === 0) return "monterey";
      return "norway";
    }

    function syncTheaterTabs(preset) {
      if (!els.theaterTabs) return;
      var activeTheater = getTheaterForPreset(preset);
      var tabs = els.theaterTabs.querySelectorAll(".ttab[data-theater]");
      for (var i = 0; i < tabs.length; i++) {
        var isAct = tabs[i].getAttribute("data-theater") === activeTheater;
        tabs[i].classList.toggle("is-active", isAct);
        tabs[i].setAttribute("aria-selected", isAct ? "true" : "false");
      }
    }

    function setViewMode(view) {
      var next = (view === "map" || view === "column" || view === "split") ? view : "split";
      state.viewMode = next;
      if (els.mainStage) {
        els.mainStage.classList.remove("stage--map", "stage--split", "stage--column");
        els.mainStage.classList.add("stage--" + next);
      }
      if (els.viewSwitch) {
        var btns = els.viewSwitch.querySelectorAll(".vbtn[data-view]");
        for (var i = 0; i < btns.length; i++) {
          var isAct = btns[i].getAttribute("data-view") === next;
          btns[i].classList.toggle("is-active", isAct);
          btns[i].setAttribute("aria-pressed", isAct ? "true" : "false");
        }
      }
      setTimeout(function () {
        if (oceanMap && typeof oceanMap.invalidateSize === "function") oceanMap.invalidateSize();
        if (sphere && typeof sphere.resize === "function") sphere.resize();
        if (spectrogram && typeof spectrogram.resize === "function") spectrogram.resize();
      }, 60);
    }

    function setDrawerTab(tabName) {
      var valid = (tabName === "decoder" || tabName === "detections" || tabName === "whales" || tabName === "dataset")
        ? tabName
        : "decoder";
      state.drawerTab = valid;
      if (els.inspectorTabs) {
        var tabs = els.inspectorTabs.querySelectorAll(".dtab[data-tab]");
        for (var i = 0; i < tabs.length; i++) {
          var isAct = tabs[i].getAttribute("data-tab") === valid;
          tabs[i].classList.toggle("is-active", isAct);
          tabs[i].setAttribute("aria-selected", isAct ? "true" : "false");
        }
      }
      var panelMap = {
        decoder: els.tabDecoder,
        detections: els.tabDetections,
        whales: els.tabWhales,
        dataset: els.tabDataset
      };
      var keys = Object.keys(panelMap);
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        var panel = panelMap[key];
        if (!panel) continue;
        var active = key === valid;
        panel.classList.toggle("is-active", active);
        panel.hidden = !active;
      }
      setTimeout(function () {
        if (valid === "decoder") {
          renderSongCanvas(state.songPlayheadS);
          renderSofarCanvas(state.sofarPlayheadS);
        } else if (valid === "detections") {
          updatePrPanel();
        }
      }, 40);
    }

    function setDrawerOpen(open, tabName) {
      state.drawerOpen = Boolean(open);
      if (els.inspectorDrawer) {
        els.inspectorDrawer.classList.toggle("is-open", state.drawerOpen);
        els.inspectorDrawer.setAttribute("aria-hidden", state.drawerOpen ? "false" : "true");
      }
      if (els.drawerToggleBtn) {
        els.drawerToggleBtn.classList.toggle("is-active", state.drawerOpen);
        els.drawerToggleBtn.setAttribute("aria-expanded", state.drawerOpen ? "true" : "false");
      }
      if (tabName) {
        setDrawerTab(tabName);
      } else if (state.drawerOpen) {
        setDrawerTab(state.drawerTab);
      }
    }

    function updateDrawerCountBadge() {
      if (!els.drawerCountBadge) return;
      var feedCount = Array.isArray(state.feedItems) ? state.feedItems.length : 0;
      var whaleCount = (Sphere3D && state.data) ? Sphere3D.summarizeWhales(state.data).length : 0;
      els.drawerCountBadge.textContent = String(feedCount > 0 ? feedCount : whaleCount);
    }

    function setChipValue(chipEl, text) {
      if (!chipEl) return;
      var strong = chipEl.querySelector("strong");
      if (strong) {
        strong.textContent = String(text || "—");
      } else {
        chipEl.textContent = String(text || "—");
      }
    }

    function updateColumnTelemetry(data, codas, station, loc) {
      var presetId = data && data.is_upload ? "upload" : ((data && data.preset) || state.preset);
      var meta = STATION_HUMAN_META[presetId] || null;
      var interp = (data && data.interpretation && typeof data.interpretation === "object")
        ? data.interpretation
        : buildFallbackInterpretation(data || {}, codas || [], station);

      // Station human title
      if (els.columnStationTitle) {
        var titleTxt = data && data.is_upload
          ? ("Uploaded Audio · " + (data.filename || data.source_label || "Custom WAV"))
          : ((meta && meta.title) || (data && data.station_name) || (station && station.shortTitle) || presetId);
        els.columnStationTitle.textContent = titleTxt;
        els.columnStationTitle.title = titleTxt + " — Double-click or press C to copy shareable permalink";
      }

      // Depth chip
      var depthM = data && typeof data.depth_m === "number" ? data.depth_m : (station && typeof station.depthM === "number" ? station.depthM : null);
      var depthLabel = (meta && meta.depth)
        ? meta.depth
        : (depthM !== null ? (Math.round(depthM).toLocaleString() + " m depth") : "Deep ocean");
      setChipValue(els.colChipDepth, depthLabel);

      // Signal chip
      var clicks = Array.isArray(data && data.clicks) ? data.clicks : [];
      var nClicks = clicks.length;
      var nCodas = Array.isArray(codas) ? codas.length : 0;
      var whales = (Sphere3D && data) ? Sphere3D.summarizeWhales(data) : [];
      var isObs3C = Boolean(data && (data.localization_mode === "obs_3c_polarization" || (loc && loc.mode === "obs_3c_polarization")));
      var signalTxt = "Quiet";
      if (isObs3C && nClicks > 0) {
        var obsPeak = data.infrasound && typeof data.infrasound.peak_freq_hz === "number" && isFinite(data.infrasound.peak_freq_hz)
          ? Math.round(data.infrasound.peak_freq_hz) + " Hz"
          : "3C";
        signalTxt = nClicks + " polarized " + obsPeak;
      } else if (whales.length > 0 && nClicks > 0) {
        signalTxt = whales.length + (whales.length === 1 ? " whale" : " whales") + " · " + nClicks + (nClicks === 1 ? " click" : " clicks");
      } else if (nClicks > 0) {
        signalTxt = nClicks + (nClicks === 1 ? " click" : " clicks") + (nCodas > 0 ? (" · " + nCodas + " coda" + (nCodas === 1 ? "" : "s")) : "");
      } else if (data && data.infrasound && data.infrasound.sofar_status === "active_call") {
        signalTxt = "SOFAR call active";
      } else if (data && data.song_band && data.song_band.song_status === "active_song") {
        signalTxt = "Tonal song active";
      }
      setChipValue(els.colChipSignal, signalTxt);

      // Meaning chip
      var headline = (interp && interp.headline) ? String(interp.headline) : "Listening to deep ocean…";
      setChipValue(els.colChipMeaning, headline);

      // SOFAR chip
      var infra = data && data.infrasound && typeof data.infrasound === "object" ? data.infrasound : null;
      var infraPulses = infra && Array.isArray(infra.pulse_times_s) ? infra.pulse_times_s.length : (infra && typeof infra.n_pulses === "number" ? infra.n_pulses : 0);
      var infraSnr = infra && typeof infra.snr_db === "number" && isFinite(infra.snr_db) ? infra.snr_db : null;
      var infraPeak = infra && typeof infra.peak_freq_hz === "number" && isFinite(infra.peak_freq_hz)
        ? infra.peak_freq_hz
        : (infra && typeof infra.peak_hz === "number" && isFinite(infra.peak_hz) ? infra.peak_hz : null);
      var sofarTxt = "Quiet";
      if (infra && (infra.sofar_status === "active_call" || infra.has_call || (infraPulses > 0 && infraSnr !== null && infraSnr >= 4.0) || (infraSnr !== null && infraSnr >= 6.0))) {
        var hzPart = infraPeak !== null ? (infraPeak.toFixed(1) + " Hz") : "10–120 Hz";
        var snrPart = infraSnr !== null ? (" · " + (infraSnr > 0 ? "+" : "") + infraSnr.toFixed(1) + " dB") : "";
        sofarTxt = hzPart + snrPart;
      }
      setChipValue(els.colChipSofar, sofarTxt);

      // Song chip
      var song = data && data.song_band && typeof data.song_band === "object" ? data.song_band : null;
      var songUnits = song && Array.isArray(song.units) ? song.units : [];
      var songTon = song && typeof song.peak_tonality_db === "number" && isFinite(song.peak_tonality_db) ? song.peak_tonality_db : null;
      var songPeak = song && typeof song.peak_hz === "number" && isFinite(song.peak_hz) && song.peak_hz > 0 ? song.peak_hz : null;
      var songTxt = "Quiet";
      if (song && (song.song_status === "active_song" || song.song_status === "faint_moan" || songUnits.length > 0 || (songTon !== null && songTon >= 16.0))) {
        var firstU = songUnits.length ? songUnits[0] : null;
        if (firstU && isFinite(Number(firstU.f_start_hz)) && isFinite(Number(firstU.f_end_hz)) && Number(firstU.f_start_hz) > 0 && Number(firstU.f_end_hz) > 0) {
          songTxt = Math.round(Number(firstU.f_start_hz)) + "→" + Math.round(Number(firstU.f_end_hz)) + " Hz moan";
        } else if (song.dominant_contour && String(song.dominant_contour).trim()) {
          songTxt = String(song.dominant_contour).trim();
        } else if (songPeak !== null) {
          songTxt = Math.round(songPeak) + " Hz tonal";
        } else {
          songTxt = "Active song";
        }
      }
      setChipValue(els.colChipSong, songTxt);
    }

    function copySharePermalink() {
      var url = root.location.origin + root.location.pathname + "?preset=" + encodeURIComponent(state.preset) + "&offset=" + encodeURIComponent(state.offsetS);
      var onCopied = function () {
        showToast("Copied permalink: ?preset=" + state.preset + "&offset=" + state.offsetS, "ok");
      };
      var fallbackCopy = function () {
        try {
          var ta = document.createElement("textarea");
          ta.value = url;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          document.body.removeChild(ta);
          onCopied();
        } catch (_) {
          showToast("Share URL: " + url, "ok");
        }
      };
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(url).then(onCopied).catch(fallbackCopy);
      } else {
        fallbackCopy();
      }
    }

    // ---- Initialize WebAudio Engine ----
    var engine = new root.WhaleAudioEngine({
      playbackRate: 1.0,
      filterMode: "raw",
      sonarPing: true,
      volume: els.volumeSlider ? Number(els.volumeSlider.value) || 0.85 : 0.85
    });

    // ---- Initialize 3D Underwater Column ----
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
        onSelectWhale: syncWhaleRoster,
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

    // ---- Per-Whale Turn-Taking Lanes ----
    // Follow-up rule from Coda Atlas: look for a different whale within 2 s, and keep "nobody called" apart from
    // "the recording stopped too early to know". Timing alone never establishes a reply.
    var FOLLOW_UP_S = 2;
    var turn = { clicks: [], lanes: [], needle: null, band: null, durationS: 6, selected: null, refIdx: null, t: 0 };

    function followUp(clicks, ref, durationS, canSeparate) {
      if (!canSeparate) return { kind: "unknown", text: "callers not separable" };
      for (var i = 0; i < clicks.length; i++) {
        var gap = clicks[i].t - ref.t;
        if (gap > FOLLOW_UP_S) break;
        if (gap > 0 && clicks[i].key !== ref.key) {
          return { kind: "follow", next: clicks[i], gap: gap, text: clicks[i].label + " +" + (gap < 0.01 ? gap.toFixed(3) : gap.toFixed(2)) + " s" };
        }
      }
      return ref.t + FOLLOW_UP_S > durationS
        ? { kind: "cut", text: "Window ends before 2 s" }
        : { kind: "none", text: "No other whale within 2 s" };
    }

    function renderTurnLanes(data, is3D) {
      if (!els.turnLanes || !els.turnLanesWrap || !Sphere3D) return;
      var whales = Sphere3D.summarizeWhales(data);
      var byKey = {};
      els.turnLanes.textContent = "";
      turn.durationS = state.durationS;
      turn.canSeparate = is3D;
      turn.refIdx = null;
      turn.t = 0;
      turn.lanes = whales.map(function (w) {
        var row = document.createElement("div");
        row.className = "eop-lane";
        row.style.setProperty("--whale", Sphere3D.CLUSTER_PALETTE[w.colorIdx].hex);
        var name = document.createElement("button");
        name.type = "button";
        name.className = "eop-lane-name";
        name.textContent = w.label;
        name.setAttribute("aria-pressed", "false");
        name.setAttribute("aria-label", "Isolate " + w.label);
        name.addEventListener("click", function () {
          if (sphere) sphere.setSelectedWhale(name.getAttribute("aria-pressed") === "true" ? null : w.clusterId);
        });
        var track = document.createElement("div");
        track.className = "eop-lane-track";
        track.addEventListener("click", function (ev) {
          var box = track.getBoundingClientRect();
          seekTurn(lane, (ev.clientX - box.left) / box.width * turn.durationS);
        });
        var out = document.createElement("span");
        out.className = "eop-lane-out";
        [name, track, out].forEach(function (n) { row.appendChild(n); });
        els.turnLanes.appendChild(row);
        var lane = { key: String(w.clusterId), label: w.label, row: row, name: name, track: track, out: out, clicks: [] };
        byKey[lane.key] = lane;
        return lane;
      });
      turn.clicks = (Array.isArray(data.clicks) ? data.clicks : []).map(function (c) {
        var id = c.cluster_id !== undefined && c.cluster_id !== null && c.cluster_id !== "" ? c.cluster_id : c.whale_id;
        return { t: Number(c.t), lane: byKey[String(id === undefined || id === null || id === "" ? 0 : id)] };
      }).filter(function (c) { return c.lane && isFinite(c.t); }).sort(function (a, b) { return a.t - b.t; });
      turn.clicks.forEach(function (c) {
        c.key = c.lane.key;
        c.label = c.lane.label;
        c.el = document.createElement("i");
        c.el.style.left = (c.t / turn.durationS * 100) + "%";
        c.lane.track.appendChild(c.el);
        c.lane.clicks.push(c);
      });
      turn.lanes.forEach(function (lane) {
        lane.track.title = lane.label + ": " + lane.clicks.map(function (c) { return c.t.toFixed(2); }).join(", ") + " s";
      });

      var axis = document.createElement("div");
      axis.className = "eop-lanes-axis";
      axis.setAttribute("aria-hidden", "true");
      for (var k = 0; k <= 6; k++) {
        var tick = document.createElement("span");
        tick.style.left = (k / 6 * 100) + "%";
        tick.textContent = String(Math.round(turn.durationS * k / 6 * 10) / 10) + (k === 6 ? " s" : "");
        axis.appendChild(tick);
      }
      els.turnLanes.appendChild(axis);
      var plot = document.createElement("div");
      plot.className = "eop-lanes-plot";
      plot.setAttribute("aria-hidden", "true");
      turn.band = document.createElement("div");
      turn.band.className = "eop-lanes-window";
      turn.needle = document.createElement("div");
      turn.needle.className = "eop-lanes-needle";
      plot.appendChild(turn.band);
      plot.appendChild(turn.needle);
      els.turnLanes.appendChild(plot);

      els.turnLanesWrap.hidden = !turn.clicks.length;
      if (els.turnLanesNote) {
        els.turnLanesNote.textContent = is3D
          ? "Each delay runs from a whale's latest click to the next click by a different cluster. These click trains overlap, so short delays are expected by chance: timing alone does not establish intent or a reply."
          : "One hydrophone cannot tell callers apart, so all clicks share one lane and a follow-up by another whale cannot be tested here.";
      }
      updateTurnLanes(0);
    }

    // Jump to the lane's click nearest the pointer.
    function seekTurn(lane, tS) {
      var best = null;
      lane.clicks.forEach(function (c) { if (!best || Math.abs(c.t - tS) < Math.abs(best.t - tS)) best = c; });
      if (!best) return;
      engine.seek(best.t);
      syncPlayhead(best.t);
    }

    // Runs every playback frame: move the needle, and touch the rest only when the reference click changes.
    function updateTurnLanes(tS) {
      if (!turn.needle || !turn.clicks.length) return;
      turn.t = typeof tS === "number" && isFinite(tS) ? tS : 0;
      turn.needle.style.transform = "translateX(" + Math.max(0, Math.min(1, turn.t / turn.durationS)) * 100 + "%)";

      // Reference click: the latest one heard (by the isolated whale, if any); before that, its first click.
      var refIdx = -1;
      for (var i = 0; i < turn.clicks.length; i++) {
        var c = turn.clicks[i];
        if (turn.selected !== null && c.key !== turn.selected) continue;
        if (refIdx < 0 || c.t <= turn.t + 0.005) refIdx = i;
      }
      if (refIdx < 0 || refIdx === turn.refIdx) return;
      turn.refIdx = refIdx;
      var ref = turn.clicks[refIdx];
      var res = followUp(turn.clicks, ref, turn.durationS, turn.canSeparate);
      turn.clicks.forEach(function (ck) {
        ck.el.className = ck === ref ? "is-ref" : (ck === res.next ? "is-next" : "");
      });
      turn.lanes.forEach(function (lane) {
        var own = lane.clicks[0];
        lane.clicks.forEach(function (ck) { if (ck.t <= Math.max(turn.t, ref.t) + 0.005) own = ck; });
        lane.row.classList.toggle("is-current", lane.key === ref.key);
        lane.out.textContent = own ? "@" + own.t.toFixed(2) + " s → " + followUp(turn.clicks, own, turn.durationS, turn.canSeparate).text : "";
      });
      var end = Math.min(turn.durationS, ref.t + FOLLOW_UP_S);
      turn.band.hidden = res.kind === "unknown";
      turn.band.classList.toggle("is-cut", ref.t + FOLLOW_UP_S > turn.durationS);
      turn.band.style.left = (ref.t / turn.durationS * 100) + "%";
      turn.band.style.width = ((end - ref.t) / turn.durationS * 100) + "%";
      if (els.turnFollowUp) {
        var at = ref.label + " (click at " + ref.t.toFixed(2) + " s)";
        els.turnFollowUp.textContent = res.kind === "follow"
          ? "Other whale vocalizes +" + (res.gap < 0.01 ? res.gap.toFixed(3) : res.gap.toFixed(2)) + " s after " + at + ": " + res.next.label
          : (res.kind === "unknown" ? "One hydrophone: a second caller cannot be identified" : res.text + " after " + at);
        if (res.kind === "cut") els.turnFollowUp.textContent = "Window ends before 2 s after " + at + "; follow-up unknown";
        els.turnFollowUp.className = "eop-lanes-callout is-" + res.kind;
      }
    }

    // ---- Cross-Site Rhythm Matcher ----
    // Compares isolated codas from windows this page has actually analysed. Distance is Coda Atlas's: RMS difference
    // of inter-click gaps after dividing by coda duration, only between codas with the same number of clicks.
    var RHYTHM_WINDOWS = [
      { preset: "mbari_2022_whales", offset: 304.5 },
      { preset: "mbari_2022_whales", offset: 364.5 },
      { preset: "mbari_2025_discovery", offset: 169.5 },
      { preset: "s09_norway_3d", offset: 0 },
      { preset: "s09_norway_3d", offset: 12 }
    ];
    var rhythm = { windows: {}, current: null, busy: false, failed: 0 };

    function rhythmKey(preset, offset) { return preset + "@" + (Number(offset) || 0); }

    function extractRhythms(data) {
      return (Array.isArray(data.codas) ? data.codas : []).map(function (cd) {
        // rhythm_icis_ms has echo doublets removed by the backend; multi-whale merges are not one animal's rhythm.
        var gaps = Array.isArray(cd.rhythm_icis_ms) && cd.rhythm_icis_ms.length ? cd.rhythm_icis_ms : cd.icis_ms;
        if (cd.multi_whale_overlap || !Array.isArray(gaps) || gaps.length < 2 || gaps.length > 11) return null;
        var total = gaps.reduce(function (a, b) { return a + b; }, 0);
        if (!(total > 0)) return null;
        return {
          startS: Number(cd.start_s !== undefined ? cd.start_s : cd.t_start) || 0,
          durS: total / 1000,
          code: String(cd.rhythm_code || ""),
          n: gaps.length + 1,
          whaleId: cd.whale_id ? String(cd.whale_id) : (cd.cluster_id !== undefined && cd.cluster_id !== null && cd.cluster_id !== "" ? String(cd.cluster_id) : ""),
          gaps: gaps.map(function (g) { return g / total; })
        };
      }).filter(Boolean);
    }

    function rememberRhythms(data) {
      var preset = data.is_upload ? "upload" : (data.preset || state.preset);
      var offset = Number(data.offset_s) || 0;
      var st = HUD ? HUD.getStation(data) : null;
      var entry = {
        key: rhythmKey(preset, offset), preset: preset, offset: offset, isLive: Boolean(LIVE_PRESETS[preset]),
        site: data.is_upload ? "Uploaded audio" : (data.station_name || (st && st.shortTitle) || preset),
        siteId: ((data.bathymetry_profile || {}).site) || preset, codas: extractRhythms(data)
      };
      rhythm.windows[entry.key] = entry;
      return entry;
    }

    function rhythmDistance(a, b) {
      return Math.sqrt(a.gaps.reduce(function (sum, g, i) { return sum + Math.pow(g - b.gaps[i], 2); }, 0) / a.gaps.length);
    }

    function renderRhythmMatcher() {
      if (!els.rhythmMatchWrap || !els.rhythmMatchList || !rhythm.current) return;
      var cur = rhythm.current;
      var source = cur.codas[0] || null;
      var others = Object.keys(rhythm.windows).map(function (k) { return rhythm.windows[k]; })
        .filter(function (w) { return w.key !== cur.key; });
      var pending = RHYTHM_WINDOWS.filter(function (w) { return !rhythm.windows[rhythmKey(w.preset, w.offset)]; });

      function row(win, coda, distance, tag) {
        var r = document.createElement(win === cur ? "div" : "button");
        r.className = "eop-rhythm-row" + (win === cur ? " is-source" : "");
        function cell(cls, text) {
          var n = document.createElement("span");
          if (cls) n.className = cls;
          if (text) n.textContent = text;
          r.appendChild(n);
          return n;
        }
        var place = cell("");
        place.appendChild(document.createElement("b")).textContent = win.site;
        if (coda.whaleId) {
          var wb = document.createElement("span");
          wb.className = "eop-rhythm-whale";
          wb.textContent = coda.whaleId;
          place.appendChild(document.createTextNode(" "));
          place.appendChild(wb);
        }
        place.appendChild(document.createTextNode(" +" + (Math.round((win.offset + coda.startS) * 10) / 10) + " s"));
        var ticks = cell("eop-rhythm-ticks");
        var at = 0;
        [0].concat(coda.gaps).forEach(function (g) {
          at += g;
          ticks.appendChild(document.createElement("i")).style.left = (at * 100) + "%";
        });
        cell("eop-rhythm-num", coda.n + " clicks · " + coda.durS.toFixed(2) + " s");
        cell("eop-rhythm-num", tag + (distance === null ? "" : " · RMS " + distance.toFixed(3)));
        if (win !== cur) {
          r.type = "button";
          r.title = "Open this window";
          r.addEventListener("click", function () {
            if (radio.isActive()) radio.stop({ pauseAudio: false });
            loadStream(win.preset, win.offset);
          });
        }
        els.rhythmMatchList.appendChild(r);
      }

      els.rhythmMatchList.textContent = "";
      var matches = [];
      if (source) {
        row(cur, source, null, "This window");
        others.forEach(function (w) {
          if (w.preset === "upload" || w.isLive) return; // cannot be reopened at the same moment
          var same = w.codas.filter(function (c) { return c.n === source.n; })
            .map(function (c) { return { win: w, coda: c, d: rhythmDistance(source, c) }; })
            .sort(function (a, b) { return a.d - b.d; });
          if (same.length) matches.push(same[0]);
        });
        matches.sort(function (a, b) { return a.d - b.d; });
        matches.slice(0, 5).forEach(function (m) {
          row(m.win, m.coda, m.d, m.win.siteId === cur.siteId ? "Same site" : "Other site");
        });
      } else {
        // Nothing to compare here: offer the analysed windows that do hold a coda.
        others.filter(function (w) { return w.codas.length && w.preset !== "upload" && !w.isLive; }).slice(0, 5)
          .forEach(function (w) { row(w, w.codas[0], null, "Open to compare"); });
      }

      var searched = others.length + (others.length === 1 ? " other window" : " other windows") + " analysed";
      var crossSite = matches.some(function (m) { return m.win.siteId !== cur.siteId; });
      var note = !source
        ? "No isolated 3–12 click coda in this window: " + (state.codas.length ? "its clicks come from overlapping trains, which is not one whale's rhythm." : "nothing to compare.")
        : (!matches.length
          ? "No " + source.n + "-click coda to compare yet (" + searched + ")."
          : "Lower RMS is closer; 0 is identical timing (" + searched + "). " + (crossSite ? "" : "No match from another site. ") +
            "The closest rhythm can still be a poor match, and a match does not mean the same whale or meaning.");
      if (rhythm.failed) note += " " + rhythm.failed + (rhythm.failed === 1 ? " window" : " windows") + " could not be loaded.";
      els.rhythmMatchNote.textContent = note;
      els.rhythmSearchBtn.hidden = !pending.length && !rhythm.busy;
      els.rhythmSearchBtn.disabled = rhythm.busy;
      els.rhythmSearchBtn.textContent = rhythm.busy ? "Searching… " + pending.length + " left"
        : "Search " + pending.length + (pending.length === 1 ? " archive window" : " archive windows");
      els.rhythmMatchWrap.hidden = false;
    }

    if (els.rhythmSearchBtn) {
      // One request at a time: each window is a GPU inference shared with everyone using the page.
      els.rhythmSearchBtn.addEventListener("click", async function () {
        if (rhythm.busy) return;
        rhythm.busy = true;
        rhythm.failed = 0;
        renderRhythmMatcher();
        for (var i = 0; i < RHYTHM_WINDOWS.length; i++) {
          var w = RHYTHM_WINDOWS[i];
          if (rhythm.windows[rhythmKey(w.preset, w.offset)]) continue;
          try {
            var entry = rememberRhythms(await fetchWindow(w.preset, w.offset));
            rhythm.windows[rhythmKey(w.preset, w.offset)] = entry;
          } catch (err) {
            rhythm.failed++;
          }
          renderRhythmMatcher();
        }
        rhythm.busy = false;
        renderRhythmMatcher();
      });
    }

    // ---- Whale Diarization & 3D Trajectory Roster ----
    // The 3D column owns the selection; cards, lanes and the 3D legend both go through setSelectedWhale().
    function syncWhaleRoster(clusterId) {
      var selected = clusterId === null || clusterId === undefined ? null : String(clusterId);
      if (els.whaleRosterClear) els.whaleRosterClear.hidden = selected === null;
      if (!els.whaleRosterList) return;
      els.whaleRosterList.classList.toggle("has-selection", selected !== null);
      els.whaleRosterList.querySelectorAll(".eop-whale-card").forEach(function (card) {
        card.setAttribute("aria-pressed", card.dataset.cluster === selected ? "true" : "false");
      });
      if (els.turnLanes) {
        els.turnLanes.classList.toggle("has-selection", selected !== null);
        turn.lanes.forEach(function (lane) {
          lane.row.classList.toggle("is-selected", lane.key === selected);
          lane.name.setAttribute("aria-pressed", lane.key === selected ? "true" : "false");
        });
        turn.selected = selected;
        turn.refIdx = null;
        updateTurnLanes(turn.t);
      }
    }

    function makeWhaleCard(whale, is3D) {
      function make(tag, cls, text) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined) n.textContent = text;
        return n;
      }
      function deg(v) { return (Math.round(v) % 360) + "°"; }
      function row(label, value, sub, warn) {
        var r = make("span", "eop-whale-row");
        r.appendChild(make("span", "eop-whale-k", label));
        r.appendChild(make("span", "eop-whale-v", value));
        r.appendChild(make("span", "eop-whale-sub" + (warn ? " is-warn" : ""), sub || ""));
        return r;
      }

      var card = make("button", "eop-whale-card");
      card.type = "button";
      card.dataset.cluster = String(whale.clusterId);
      card.setAttribute("aria-pressed", "false");
      card.style.setProperty("--whale", Sphere3D.CLUSTER_PALETTE[whale.colorIdx].hex);
      card.title = whale.label + " is acoustic cluster " + whale.clusterId + " (grouped by sound, not a confirmed individual)";

      var head = make("span", "eop-whale-head");
      head.appendChild(make("span", "eop-whale-badge", whale.label));
      head.appendChild(make("span", "eop-whale-clicks", whale.nClicks + (whale.nClicks === 1 ? " click" : " clicks")));
      card.appendChild(head);

      if (is3D && whale.azStart !== null) {
        var moved = whale.nClicks > 1 && whale.azEnd !== null;
        card.appendChild(row("Azimuth",
          deg(whale.azStart) + (moved ? " → " + deg(whale.azEnd) : ""),
          !moved ? "single click" : (whale.angSpeed !== null ? whale.angSpeed.toFixed(1) + "°/s" : "")));
        var el = whale.elMedian;
        // The backend caps its received-level range proxy at 2,500 m, so a median there is a floor.
        var dist = whale.distMedian;
        card.appendChild(row("Elevation",
          el === null ? "—" : (el < 0 ? "−" : "+") + Math.abs(el).toFixed(1) + "°",
          dist === null ? "no range" : (dist >= 2500 ? "≥2.5 km" : "~" + (dist / 1000).toFixed(1) + " km") + " proxy"));
      } else {
        card.appendChild(row("Bearing", "Unavailable", "one hydrophone"));
      }

      if (whale.lengthM !== null && whale.ipiMs !== null) {
        var hasSpread = whale.ipiLo !== null && whale.ipiHi !== null;
        var scattered = whale.ipiQuality
          ? whale.ipiQuality === "scattered"
          : (hasSpread && (whale.ipiHi - whale.ipiLo) / whale.ipiMs > 0.25);
        var qualTag = whale.ipiQuality === "locked" ? " · locked" : (scattered ? " · scattered" : "");
        card.appendChild(row("Body length", "~" + whale.lengthM.toFixed(1) + " m",
          "IPI " + whale.ipiMs.toFixed(1) + " ms" + qualTag, scattered));
        if (whale.ipiIqrMs !== null && whale.ipiIqrMs !== undefined) {
          card.title += ". Growcott ensemble IPI IQR " + whale.ipiIqrMs.toFixed(2) + " ms over " + whale.ipiN + " clicks";
        } else if (hasSpread) {
          card.title += ". IPI middle half " + whale.ipiLo.toFixed(1) + "–" + whale.ipiHi.toFixed(1) + " ms over " + whale.ipiN + " clicks";
        }
      } else {
        card.appendChild(row("Body length", "—", "too few clear IPIs"));
      }

      card.addEventListener("click", function () {
        if (!sphere) return;
        var isSolo = card.getAttribute("aria-pressed") === "true";
        sphere.setSelectedWhale(isSolo ? null : whale.clusterId);
      });
      return card;
    }

    function renderWhaleRoster(data, is3D) {
      if (!els.whaleRosterList || !Sphere3D) return;
      var whales = Sphere3D.summarizeWhales(data);
      els.whaleRosterList.textContent = "";
      whales.forEach(function (w) { els.whaleRosterList.appendChild(makeWhaleCard(w, is3D)); });
      if (els.whaleRosterCount) {
        els.whaleRosterCount.textContent = whales.length + (whales.length === 1 ? " cluster" : " clusters");
      }
      if (els.whaleRosterNote) {
        els.whaleRosterNote.textContent = !whales.length
          ? "No whale clicks in this window."
          : (is3D
            ? "Select a whale to isolate it in 3D. Drawn whales are enlarged and head the way their bearing sweeps. Clusters group clicks by bearing and are not confirmed individuals. "
            : "This station has one hydrophone, so whales cannot be separated or placed by bearing. ") +
            "Body length is an acoustic proxy from the inter-pulse interval (IPI), not a visual ID" +
            (els.whaleRosterList.querySelector(".is-warn")
              ? "; “scattered” means the clicks disagree too much for a dependable length."
              : ".");
      }
      syncWhaleRoster(sphere ? sphere.getSelectedWhale() : null);
    }

    if (els.whaleRosterClear) {
      els.whaleRosterClear.addEventListener("click", function () {
        if (sphere) sphere.setSelectedWhale(null);
        var first = els.whaleRosterList && els.whaleRosterList.querySelector(".eop-whale-card");
        if (first) first.focus({ preventScroll: true }); // the button just hid itself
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
      var formatted = formatTimecode(tS, dur);
      if (els.timecode) {
        els.timecode.textContent = formatted;
      } else if (els.timeDisplay) {
        els.timeDisplay.textContent = formatted;
      }
      if (sphere) {
        sphere.setPlayhead(tS);
      }
      updateTurnLanes(tS);
      if (spectrogram) {
        spectrogram.setPlayhead(tS);
      }
      if (CodaDNA) {
        CodaDNA.updatePlayhead(tS);
      }
      state.sofarPlayheadS = typeof tS === "number" && isFinite(tS) ? tS : 0;
      state.songPlayheadS = state.sofarPlayheadS;
      renderSongCanvas(state.songPlayheadS);
      renderSofarCanvas(state.sofarPlayheadS);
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
        els.playBtn.textContent = st.playing ? "❚❚" : "▶";
        els.playBtn.classList.toggle("is-playing", Boolean(st.playing));
        els.playBtn.setAttribute("aria-pressed", st.playing ? "true" : "false");
      }

      if (els.listenLatestBtn) {
        els.listenLatestBtn.innerHTML = st.playing
          ? '<span class="listen-glyph" aria-hidden="true">&#10074;&#10074;</span> LISTENING'
          : '<span class="listen-glyph" aria-hidden="true">((&bull;))</span> LISTEN: LATEST';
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
        els.speed05Btn.textContent = Math.abs(st.playbackRate - 0.25) < 0.05 ? "0.25×" : "0.5×";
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

    // ---- Live Segmented VU Audio Meter (#vuMeter) ----
    var vuState = {
      rafId: null,
      level: 0,
      peak: 0,
      peakHoldFrames: 0,
      buf: null
    };

    function drawVuMeterFrame(level, peak) {
      var canvas = els.vuMeter;
      if (!canvas) return;
      var ctx = canvas.getContext("2d");
      if (!ctx) return;

      var w = canvas.width || 76;
      var h = canvas.height || 10;
      ctx.fillStyle = "#03070c";
      ctx.fillRect(0, 0, w, h);

      var bars = 16;
      var padX = 2;
      var padY = 1;
      var gap = 1;
      var innerW = w - padX * 2;
      var innerH = h - padY * 2;
      var bw = Math.max(2, Math.floor((innerW - gap * (bars - 1)) / bars));
      var totalW = bars * bw + (bars - 1) * gap;
      var startX = Math.floor((w - totalW) * 0.5);

      var lit = Math.round(Math.max(0, Math.min(1, level)) * bars);
      var peakIdx = peak > 0.04 ? Math.min(bars - 1, Math.floor(Math.max(0, Math.min(1, peak)) * bars)) : -1;

      for (var i = 0; i < bars; i++) {
        var isLit = i < lit;
        var isPeak = !isLit && i === peakIdx;
        if (isLit || isPeak) {
          if (i >= 13) {
            ctx.fillStyle = "#ff4d6a";
          } else if (i >= 10) {
            ctx.fillStyle = "#fbbf24";
          } else if (i >= 5) {
            ctx.fillStyle = "#12e88a";
          } else {
            ctx.fillStyle = "#22d3ee";
          }
          ctx.globalAlpha = isPeak ? 0.72 : 1.0;
        } else {
          ctx.fillStyle = "#0e1b2a";
          ctx.globalAlpha = 1.0;
        }
        ctx.fillRect(startX + i * (bw + gap), padY, bw, innerH);
      }
      ctx.globalAlpha = 1.0;
    }

    function readEngineVuTarget() {
      if (!engine || !engine.isPlaying()) return 0;
      var analyser = typeof engine.getAnalyserNode === "function" ? engine.getAnalyserNode() : null;
      if (!analyser) return 0;
      var n = analyser.fftSize || 1024;
      if (!vuState.buf || vuState.buf.length !== n) {
        vuState.buf = new Uint8Array(n);
      }
      analyser.getByteTimeDomainData(vuState.buf);
      var sumSq = 0;
      for (var i = 0; i < n; i++) {
        var v = (vuState.buf[i] - 128) / 128;
        sumSq += v * v;
      }
      var rms = Math.sqrt(sumSq / n);
      // Compress/boost underwater hydrophone RMS into a responsive 0..1 visual meter range
      var scaled = Math.min(1, Math.pow(rms * 3.4, 0.72));
      return isFinite(scaled) ? scaled : 0;
    }

    function tickVuMeter() {
      vuState.rafId = null;
      var playing = Boolean(engine && engine.isPlaying());
      var target = playing ? readEngineVuTarget() : 0;

      if (target > vuState.level) {
        vuState.level += (target - vuState.level) * 0.45;
      } else {
        vuState.level *= playing ? 0.88 : 0.82;
      }
      if (vuState.level < 0.004) vuState.level = 0;

      if (vuState.level >= vuState.peak) {
        vuState.peak = vuState.level;
        vuState.peakHoldFrames = 18;
      } else if (vuState.peakHoldFrames > 0) {
        vuState.peakHoldFrames -= 1;
      } else {
        vuState.peak *= 0.9;
        if (vuState.peak < 0.004) vuState.peak = 0;
      }

      drawVuMeterFrame(vuState.level, vuState.peak);

      if (playing || vuState.level > 0 || vuState.peak > 0) {
        vuState.rafId = root.requestAnimationFrame(tickVuMeter);
      }
    }

    function kickVuMeter() {
      if (!els.vuMeter) return;
      if (!vuState.rafId) {
        vuState.rafId = root.requestAnimationFrame(tickVuMeter);
      }
    }

    engine.onStateChange(function () {
      kickVuMeter();
    });
    drawVuMeterFrame(0, 0);

    // ---- Humpback & Orca Song Band (120–1,500 Hz · 20–150 km) ----
    var DEFAULT_SONG_NOTE = "Mid-frequency tonal whale song (120–1,500 Hz) travels ~20–150 km; peak humpback/orca band.";

    function updateSongPlayBtn() {
      if (!els.songPlayBtn) return;
      var hasAudio = Boolean(state.songAudioB64 && state.songAudioB64.length > 0);
      els.songPlayBtn.disabled = !hasAudio;
      els.songPlayBtn.classList.toggle("is-playing", Boolean(state.songPlaying));
      els.songPlayBtn.setAttribute("aria-pressed", state.songPlaying ? "true" : "false");
      if (state.songPlaying) {
        els.songPlayBtn.textContent = "⏹ Playing Isolated Song";
      } else {
        els.songPlayBtn.textContent = "🎵 Isolate 120–1,500 Hz Song";
      }
    }

    function stopSongAudio() {
      if (state.songAudioEl) {
        try {
          state.songAudioEl.onended = null;
          state.songAudioEl.onerror = null;
          state.songAudioEl.pause();
          state.songAudioEl.currentTime = 0;
        } catch (_) {}
        state.songAudioEl = null;
      }
      state.songPlaying = false;
      updateSongPlayBtn();
    }

    function toggleSongAudio() {
      if (state.songPlaying) {
        stopSongAudio();
        return;
      }
      if (!state.songAudioB64) {
        showToast("No isolated 120–1,500 Hz song audio available for this slice.", "error");
        return;
      }
      stopSongAudio();
      stopSofarAudio();
      try {
        var audio = new Audio("data:audio/wav;base64," + state.songAudioB64);
        audio.volume = els.volumeSlider ? Math.max(0, Math.min(1, Number(els.volumeSlider.value) || 0.85)) : 0.85;
        state.songAudioEl = audio;
        state.songPlaying = true;
        updateSongPlayBtn();

        audio.onended = function () {
          if (state.songAudioEl === audio) {
            stopSongAudio();
          }
        };

        audio.onerror = function () {
          stopSongAudio();
          showToast("Could not decode isolated 120–1,500 Hz song WAV.", "error");
        };

        var p = audio.play();
        if (p && typeof p.catch === "function") {
          p.catch(function (err) {
            stopSongAudio();
            showToast("Isolated song playback blocked: " + (err && err.message ? err.message : "click again"), "error");
          });
        }
      } catch (err) {
        stopSongAudio();
        showToast("Isolated song audio error: " + (err && err.message ? err.message : String(err)), "error");
      }
    }

    function renderSongCanvas(playheadS) {
      var canvas = els.songCanvas;
      if (!canvas) return;
      var ctx = canvas.getContext("2d");
      if (!ctx) return;

      var dpr = Math.max(1, Math.min(2, root.devicePixelRatio || 1));
      var cssW = canvas.clientWidth || 900;
      var cssH = canvas.clientHeight || 64;
      var targetW = Math.round(cssW * dpr);
      var targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Deep obsidian-violet backdrop
      var bg = ctx.createLinearGradient(0, 0, 0, cssH);
      bg.addColorStop(0, "#0a0618");
      bg.addColorStop(1, "#04030c");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, cssW, cssH);

      // Subtle horizontal violet gridlines
      ctx.strokeStyle = "rgba(192, 132, 252, 0.09)";
      ctx.lineWidth = 1;
      for (var g = 1; g <= 2; g++) {
        var gy = Math.round((cssH * g) / 3) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(cssW, gy);
        ctx.stroke();
      }

      var song = state.songBand;
      var env = song && Array.isArray(song.envelope) ? song.envelope : [];
      var freqTrack = song && Array.isArray(song.freq_track_hz) ? song.freq_track_hz : [];
      var units = song && Array.isArray(song.units) ? song.units : [];
      var dur = state.durationS > 0 ? state.durationS : 6.0;
      var padTop = 10;
      var padBot = 6;
      var plotH = Math.max(8, cssH - padTop - padBot);

      // Shaded brackets for each detected tonal song unit
      for (var u = 0; u < units.length; u++) {
        var unit = units[u];
        if (!unit) continue;
        var us = Number(unit.start_s);
        var ue = Number(unit.end_s);
        if (!isFinite(us) || !isFinite(ue) || ue <= us) continue;
        var x0 = Math.max(0, Math.min(cssW, (us / dur) * cssW));
        var x1 = Math.max(0, Math.min(cssW, (ue / dur) * cssW));
        var bw = Math.max(2, x1 - x0);

        ctx.save();
        ctx.fillStyle = "rgba(217, 70, 239, 0.16)";
        ctx.fillRect(x0, 2, bw, cssH - 4);

        // Top & side bracket edges
        ctx.strokeStyle = "rgba(232, 121, 249, 0.78)";
        ctx.lineWidth = 1.25;
        ctx.shadowColor = "rgba(217, 70, 239, 0.75)";
        ctx.shadowBlur = 5;
        ctx.beginPath();
        ctx.moveTo(x0, 9);
        ctx.lineTo(x0, 2.5);
        ctx.lineTo(x0 + bw, 2.5);
        ctx.lineTo(x0 + bw, 9);
        ctx.stroke();
        ctx.restore();

        // Unit sweep label (e.g., "398→152 Hz")
        var fStart = Number(unit.f_start_hz);
        var fEnd = Number(unit.f_end_hz);
        var fPeak = Number(unit.f_peak_hz);
        var uLabel = "";
        if (isFinite(fStart) && isFinite(fEnd) && fStart > 0 && fEnd > 0) {
          uLabel = Math.abs(fEnd - fStart) >= 15
            ? (Math.round(fStart) + "→" + Math.round(fEnd) + " Hz")
            : ("~" + Math.round(isFinite(fPeak) && fPeak > 0 ? fPeak : fStart) + " Hz");
        } else if (isFinite(fPeak) && fPeak > 0) {
          uLabel = Math.round(fPeak) + " Hz";
        }
        if (uLabel) {
          ctx.save();
          ctx.font = '600 9.5px ui-monospace, "SF Mono", Menlo, monospace';
          var tw = ctx.measureText(uLabel).width;
          var lx = x0 + (bw - tw) / 2;
          lx = Math.max(118, Math.min(cssW - tw - 6, lx));
          ctx.fillStyle = "rgba(250, 232, 255, 0.92)";
          ctx.shadowColor = "rgba(192, 38, 211, 0.9)";
          ctx.shadowBlur = 4;
          ctx.fillText(uLabel, lx, 13.5);
          ctx.restore();
        }
      }

      // 120-point glowing violet/magenta envelope waveform
      if (env.length >= 2) {
        var maxVal = 0;
        for (var i = 0; i < env.length; i++) {
          var v = Number(env[i]) || 0;
          if (v > maxVal) maxVal = v;
        }
        var scale = maxVal > 1.05 ? maxVal : 1.0;

        ctx.beginPath();
        ctx.moveTo(0, cssH - padBot);
        for (var j = 0; j < env.length; j++) {
          var x = (j / (env.length - 1)) * cssW;
          var norm = Math.max(0, Math.min(1, (Number(env[j]) || 0) / (scale || 1)));
          var y = cssH - padBot - norm * plotH;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(cssW, cssH - padBot);
        ctx.closePath();

        var fillGrad = ctx.createLinearGradient(0, padTop, 0, cssH - padBot);
        fillGrad.addColorStop(0, "rgba(217, 70, 239, 0.42)");
        fillGrad.addColorStop(0.65, "rgba(168, 85, 247, 0.17)");
        fillGrad.addColorStop(1, "rgba(168, 85, 247, 0.02)");
        ctx.fillStyle = fillGrad;
        ctx.fill();

        ctx.save();
        ctx.beginPath();
        for (var k = 0; k < env.length; k++) {
          var sx = (k / (env.length - 1)) * cssW;
          var snorm = Math.max(0, Math.min(1, (Number(env[k]) || 0) / (scale || 1)));
          var sy = cssH - padBot - snorm * plotH;
          if (k === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.strokeStyle = "#e879f9";
        ctx.lineWidth = 1.8;
        ctx.shadowColor = "rgba(217, 70, 239, 0.85)";
        ctx.shadowBlur = 8;
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.strokeStyle = "rgba(192, 132, 252, 0.25)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, cssH - padBot - 2);
        ctx.lineTo(cssW, cssH - padBot - 2);
        ctx.stroke();
      }

      // Subtle glowing pitch contour line (freq_track_hz mapped log-scale 120..1500 Hz)
      if (freqTrack.length >= 2) {
        var logMin = Math.log(120.0);
        var logSpan = Math.log(1500.0) - logMin;
        ctx.save();
        ctx.strokeStyle = "rgba(244, 114, 182, 0.62)";
        ctx.lineWidth = 1.25;
        ctx.setLineDash([3, 2]);
        ctx.shadowColor = "rgba(244, 114, 182, 0.72)";
        ctx.shadowBlur = 5;
        ctx.beginPath();
        var penDown = false;
        for (var fi = 0; fi < freqTrack.length; fi++) {
          var fHz = Number(freqTrack[fi]);
          if (!isFinite(fHz) || fHz < 110) {
            penDown = false;
            continue;
          }
          var clampedF = Math.max(120, Math.min(1500, fHz));
          var fNorm = (Math.log(clampedF) - logMin) / logSpan;
          var fx = (fi / (freqTrack.length - 1)) * cssW;
          var fy = cssH - padBot - fNorm * plotH;
          if (!penDown) {
            ctx.moveTo(fx, fy);
            penDown = true;
          } else {
            ctx.lineTo(fx, fy);
          }
        }
        ctx.stroke();
        ctx.restore();
      }

      // Synced 60fps Playhead Cursor
      var curT = typeof playheadS === "number" && isFinite(playheadS) ? playheadS : state.songPlayheadS;
      if (curT > 0 && curT <= dur) {
        var hx = (curT / dur) * cssW;
        ctx.save();
        ctx.strokeStyle = "rgba(253, 244, 255, 0.92)";
        ctx.lineWidth = 1.5;
        ctx.shadowColor = "rgba(232, 121, 249, 0.88)";
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.moveTo(hx, 0);
        ctx.lineTo(hx, cssH);
        ctx.stroke();
        ctx.restore();
      }

      // Subtle band watermark
      ctx.fillStyle = "rgba(245, 208, 254, 0.44)";
      ctx.font = '600 10px ui-monospace, "SF Mono", Menlo, monospace';
      ctx.fillText("120–1,500 Hz SONG", 8, 14);

      ctx.restore();
    }

    function renderSongBand(data) {
      stopSongAudio();
      var song = data && data.song_band && typeof data.song_band === "object" ? data.song_band : null;
      state.songBand = song;
      state.songAudioB64 = song && typeof song.audio_song_wav_b64 === "string" && song.audio_song_wav_b64.length > 0
        ? song.audio_song_wav_b64
        : null;

      var units = song && Array.isArray(song.units) ? song.units : [];
      var nUnits = units.length || (song && typeof song.n_units === "number" ? song.n_units : 0);
      var peakHz = song && typeof song.peak_hz === "number" && isFinite(song.peak_hz) && song.peak_hz > 0 ? song.peak_hz : null;
      var tonalityDb = song && typeof song.peak_tonality_db === "number" && isFinite(song.peak_tonality_db) ? song.peak_tonality_db : null;
      var contour = song && typeof song.dominant_contour === "string" && song.dominant_contour.trim()
        ? song.dominant_contour.trim()
        : null;

      // Status badge: ACTIVE SONG / FAINT MOAN / QUIET BAND
      if (els.songStatusBadge) {
        var rawStatus = song && typeof song.song_status === "string" ? song.song_status.toLowerCase() : "";
        var badgeLabel = "QUIET BAND";
        var badgeCls = "is-quiet";
        if (
          rawStatus === "active_song" ||
          rawStatus.indexOf("active") >= 0 ||
          (nUnits >= 1 && tonalityDb !== null && tonalityDb >= 18.0)
        ) {
          badgeLabel = "ACTIVE SONG";
          badgeCls = "is-active";
        } else if (
          rawStatus === "faint_moan" ||
          rawStatus.indexOf("faint") >= 0 ||
          (tonalityDb !== null && tonalityDb >= 14.0) ||
          nUnits >= 1
        ) {
          badgeLabel = "FAINT MOAN";
          badgeCls = "is-faint";
        }
        els.songStatusBadge.textContent = badgeLabel;
        els.songStatusBadge.className = "eop-song-status " + badgeCls;
      }

      if (els.songPeakHz) {
        els.songPeakHz.textContent = peakHz !== null ? (peakHz.toFixed(1) + " Hz") : "—";
      }

      if (els.songTonalityDb) {
        if (tonalityDb !== null) {
          els.songTonalityDb.textContent = (tonalityDb > 0 ? "+" : "") + tonalityDb.toFixed(1) + " dB";
        } else {
          els.songTonalityDb.textContent = "—";
        }
      }

      if (els.songContour) {
        els.songContour.textContent = contour || "—";
      }

      if (els.songNote) {
        els.songNote.textContent = (song && typeof song.range_note === "string" && song.range_note.trim())
          ? song.range_note.trim()
          : DEFAULT_SONG_NOTE;
      }

      updateSongPlayBtn();
      renderSongCanvas(state.songPlayheadS);
    }

    // ---- SOFAR Infrasound Waveguide (10–120 Hz · up to 2,000 km) ----
    var DEFAULT_SOFAR_NOTE = "Sperm whale clicks (2–24 kHz) travel ~5–20 km, whereas 10–120 Hz infrasound traps in the SOFAR ocean thermal/pressure waveguide and propagates 1,000–2,000+ km.";

    function updateSofarPlayBtn() {
      if (!els.sofarPlayBtn) return;
      var hasAudio = Boolean(state.sofarAudioB64 && state.sofarAudioB64.length > 0);
      els.sofarPlayBtn.disabled = !hasAudio;
      els.sofarPlayBtn.classList.toggle("is-playing", Boolean(state.sofarPlaying));
      els.sofarPlayBtn.setAttribute("aria-pressed", state.sofarPlaying ? "true" : "false");
      if (state.sofarPlaying) {
        els.sofarPlayBtn.textContent = "⏹ Playing 10× SOFAR (" + state.sofarLoopCount + "/" + state.sofarMaxLoops + ")";
      } else {
        els.sofarPlayBtn.textContent = "🔊 Hear 10× Infrasound (100–1,200 Hz)";
      }
    }

    function stopSofarAudio() {
      if (state.sofarAudioEl) {
        try {
          state.sofarAudioEl.onended = null;
          state.sofarAudioEl.onerror = null;
          state.sofarAudioEl.pause();
          state.sofarAudioEl.currentTime = 0;
        } catch (_) {}
        state.sofarAudioEl = null;
      }
      state.sofarPlaying = false;
      state.sofarLoopCount = 0;
      updateSofarPlayBtn();
    }

    function toggleSofarAudio() {
      if (state.sofarPlaying) {
        stopSofarAudio();
        return;
      }
      if (!state.sofarAudioB64) {
        showToast("No 10× SOFAR infrasound audio available for this slice.", "error");
        return;
      }
      stopSofarAudio();
      stopSongAudio();
      try {
        var audio = new Audio("data:audio/wav;base64," + state.sofarAudioB64);
        audio.volume = els.volumeSlider ? Math.max(0, Math.min(1, Number(els.volumeSlider.value) || 0.85)) : 0.85;
        state.sofarAudioEl = audio;
        state.sofarPlaying = true;
        state.sofarLoopCount = 1;
        updateSofarPlayBtn();

        audio.onended = function () {
          if (!state.sofarPlaying || state.sofarAudioEl !== audio) return;
          if (state.sofarLoopCount < state.sofarMaxLoops) {
            state.sofarLoopCount += 1;
            updateSofarPlayBtn();
            audio.currentTime = 0;
            audio.play().catch(function () {
              stopSofarAudio();
            });
          } else {
            stopSofarAudio();
          }
        };

        audio.onerror = function () {
          stopSofarAudio();
          showToast("Could not decode 10× SOFAR infrasound WAV.", "error");
        };

        var p = audio.play();
        if (p && typeof p.catch === "function") {
          p.catch(function (err) {
            stopSofarAudio();
            showToast("10× SOFAR playback blocked: " + (err && err.message ? err.message : "click again"), "error");
          });
        }
      } catch (err) {
        stopSofarAudio();
        showToast("10× SOFAR audio error: " + (err && err.message ? err.message : String(err)), "error");
      }
    }

    function renderSofarCanvas(playheadS) {
      var canvas = els.sofarCanvas;
      if (!canvas) return;
      var ctx = canvas.getContext("2d");
      if (!ctx) return;

      var dpr = Math.max(1, Math.min(2, root.devicePixelRatio || 1));
      var cssW = canvas.clientWidth || 900;
      var cssH = canvas.clientHeight || 64;
      var targetW = Math.round(cssW * dpr);
      var targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Deep obsidian-amber backdrop
      var bg = ctx.createLinearGradient(0, 0, 0, cssH);
      bg.addColorStop(0, "#070b14");
      bg.addColorStop(1, "#03060d");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, cssW, cssH);

      // Subtle horizontal waveguide gridlines
      ctx.strokeStyle = "rgba(251, 191, 36, 0.08)";
      ctx.lineWidth = 1;
      for (var g = 1; g <= 2; g++) {
        var gy = Math.round((cssH * g) / 3) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(cssW, gy);
        ctx.stroke();
      }

      var infra = state.sofar;
      var env = infra && Array.isArray(infra.envelope) ? infra.envelope : [];
      var dur = state.durationS > 0 ? state.durationS : 6.0;
      var padTop = 8;
      var padBot = 6;
      var plotH = Math.max(8, cssH - padTop - padBot);

      if (env.length >= 2) {
        var maxVal = 0;
        for (var i = 0; i < env.length; i++) {
          var v = Number(env[i]) || 0;
          if (v > maxVal) maxVal = v;
        }
        var scale = maxVal > 1.05 ? maxVal : 1.0;

        // Area fill under amber/gold waveguide curve
        ctx.beginPath();
        ctx.moveTo(0, cssH - padBot);
        for (var j = 0; j < env.length; j++) {
          var x = (j / (env.length - 1)) * cssW;
          var norm = Math.max(0, Math.min(1, (Number(env[j]) || 0) / (scale || 1)));
          var y = cssH - padBot - norm * plotH;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(cssW, cssH - padBot);
        ctx.closePath();

        var fillGrad = ctx.createLinearGradient(0, padTop, 0, cssH - padBot);
        fillGrad.addColorStop(0, "rgba(251, 191, 36, 0.42)");
        fillGrad.addColorStop(0.65, "rgba(245, 158, 11, 0.16)");
        fillGrad.addColorStop(1, "rgba(245, 158, 11, 0.02)");
        ctx.fillStyle = fillGrad;
        ctx.fill();

        // Bioluminescent amber/gold wave stroke
        ctx.save();
        ctx.beginPath();
        for (var k = 0; k < env.length; k++) {
          var sx = (k / (env.length - 1)) * cssW;
          var snorm = Math.max(0, Math.min(1, (Number(env[k]) || 0) / (scale || 1)));
          var sy = cssH - padBot - snorm * plotH;
          if (k === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.strokeStyle = "#fbbf24";
        ctx.lineWidth = 1.8;
        ctx.shadowColor = "rgba(251, 191, 36, 0.80)";
        ctx.shadowBlur = 8;
        ctx.stroke();
        ctx.restore();
      } else {
        // Calm idle waveguide line
        ctx.strokeStyle = "rgba(251, 191, 36, 0.25)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, cssH - padBot - 2);
        ctx.lineTo(cssW, cssH - padBot - 2);
        ctx.stroke();
      }

      // Vertical gold markers at pulse_times_s
      var pulses = infra && Array.isArray(infra.pulse_times_s) ? infra.pulse_times_s : [];
      for (var p = 0; p < pulses.length; p++) {
        var pt = Number(pulses[p]);
        if (!isFinite(pt) || pt < 0 || pt > dur) continue;
        var px = (pt / dur) * cssW;

        ctx.save();
        ctx.strokeStyle = "rgba(253, 224, 71, 0.85)";
        ctx.lineWidth = 1.4;
        ctx.shadowColor = "rgba(251, 191, 36, 0.9)";
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.moveTo(px, 3);
        ctx.lineTo(px, cssH - 2);
        ctx.stroke();

        // Gold diamond cap
        ctx.fillStyle = "#fef08a";
        ctx.beginPath();
        ctx.moveTo(px, 2);
        ctx.lineTo(px + 3.5, 6);
        ctx.lineTo(px, 10);
        ctx.lineTo(px - 3.5, 6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Synced Playhead Cursor
      var curT = typeof playheadS === "number" && isFinite(playheadS) ? playheadS : state.sofarPlayheadS;
      if (curT > 0 && curT <= dur) {
        var hx = (curT / dur) * cssW;
        ctx.save();
        ctx.strokeStyle = "rgba(255, 251, 235, 0.92)";
        ctx.lineWidth = 1.5;
        ctx.shadowColor = "rgba(251, 191, 36, 0.85)";
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.moveTo(hx, 0);
        ctx.lineTo(hx, cssH);
        ctx.stroke();
        ctx.restore();
      }

      // Subtle band watermark
      ctx.fillStyle = "rgba(253, 230, 138, 0.42)";
      ctx.font = '600 10px ui-monospace, "SF Mono", Menlo, monospace';
      ctx.fillText("10–120 Hz SOFAR", 8, 14);

      ctx.restore();
    }

    function renderSofar(data) {
      stopSofarAudio();
      var infra = data && data.infrasound && typeof data.infrasound === "object" ? data.infrasound : null;
      state.sofar = infra;
      state.sofarAudioB64 = infra && typeof infra.audio_10x_wav_b64 === "string" && infra.audio_10x_wav_b64.length > 0
        ? infra.audio_10x_wav_b64
        : null;

      var pulses = infra && Array.isArray(infra.pulse_times_s) ? infra.pulse_times_s : [];
      var nPulses = pulses.length || (infra && typeof infra.n_pulses === "number" ? infra.n_pulses : 0);
      var snrDb = infra && typeof infra.snr_db === "number" && isFinite(infra.snr_db) ? infra.snr_db : null;
      var peakHz = infra && typeof infra.peak_freq_hz === "number" && isFinite(infra.peak_freq_hz)
        ? infra.peak_freq_hz
        : (infra && typeof infra.peak_hz === "number" && isFinite(infra.peak_hz) ? infra.peak_hz : null);

      // Status badge: ACTIVE CALL / ELEVATED HUM / QUIET CHANNEL
      if (els.sofarStatusBadge) {
        var rawStatus = infra && typeof infra.status === "string" ? infra.status.toLowerCase() : "";
        var badgeLabel = "QUIET CHANNEL";
        var badgeCls = "is-quiet";
        if (
          rawStatus.indexOf("active") >= 0 ||
          rawStatus.indexOf("call") >= 0 ||
          (infra && infra.has_call) ||
          (nPulses >= 1 && snrDb !== null && snrDb >= 6.0)
        ) {
          badgeLabel = "ACTIVE CALL";
          badgeCls = "is-active";
        } else if (
          rawStatus.indexOf("elev") >= 0 ||
          rawStatus.indexOf("hum") >= 0 ||
          (snrDb !== null && snrDb >= 3.0) ||
          nPulses >= 1
        ) {
          badgeLabel = "ELEVATED HUM";
          badgeCls = "is-elevated";
        }
        els.sofarStatusBadge.textContent = badgeLabel;
        els.sofarStatusBadge.className = "eop-sofar-status " + badgeCls;
      }

      if (els.sofarPeakHz) {
        els.sofarPeakHz.textContent = peakHz !== null ? (peakHz.toFixed(1) + " Hz") : "—";
      }

      if (els.sofarSnrDb) {
        if (snrDb !== null) {
          els.sofarSnrDb.textContent = (snrDb > 0 ? "+" : "") + snrDb.toFixed(1) + " dB";
        } else {
          els.sofarSnrDb.textContent = "—";
        }
      }

      if (els.sofarPulses) {
        els.sofarPulses.textContent = infra ? (nPulses + (nPulses === 1 ? " pulse" : " pulses")) : "—";
      }

      if (els.sofarNote) {
        els.sofarNote.textContent = (infra && typeof infra.range_note === "string" && infra.range_note.trim())
          ? infra.range_note.trim()
          : DEFAULT_SOFAR_NOTE;
      }

      updateSofarPlayBtn();
      renderSofarCanvas(state.sofarPlayheadS);
    }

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

      // Two-Layer Vessel Guard status chip + Live AIS Map pill
      var vCheck = (data && data.vessel_check && typeof data.vessel_check === "object") ? data.vessel_check : null;
      if (els.vesselStatusPill) {
        var vStatus = vCheck && vCheck.status ? String(vCheck.status) : "clear";
        var vProbPct = vCheck && typeof vCheck.acoustic_vessel_prob === "number" ? Math.round(vCheck.acoustic_vessel_prob * 100) : 0;
        var vCls = vStatus === "vessel_likely" ? "is-likely" : (vStatus === "vessel_possible" ? "is-possible" : "is-clear");
        var vTxt = vStatus === "vessel_likely"
          ? ("🚢 Vessel Likely · " + vProbPct + "%")
          : (vStatus === "vessel_possible" ? ("Vessel Possible · " + vProbPct + "%") : "Vessel Guard: Clear");
        els.vesselStatusPill.textContent = vTxt;
        els.vesselStatusPill.className = "eop-vessel-chip " + vCls;
        if (vCheck) {
          els.vesselStatusPill.title = "DEMON peak " + (vCheck.demon_peak_hz || 0) + " Hz (+" + (vCheck.demon_snr_db || 0) +
            " dB) · 40–400 Hz steadiness " + Math.round((vCheck.steadiness_frac || 0) * 100) +
            "% · Tilt " + (vCheck.tilt_40_400_vs_1_2k_db || 0) + " dB";
        }
      }
      if (els.aisMapLink) {
        var aisUrl = vCheck && typeof vCheck.ais_map_url === "string" && vCheck.ais_map_url ? vCheck.ais_map_url : null;
        if (aisUrl) {
          els.aisMapLink.href = aisUrl;
          els.aisMapLink.hidden = false;
        } else {
          els.aisMapLink.hidden = true;
        }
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

    function formatShipEta(sec) {
      var s = Number(sec);
      if (!isFinite(s)) return null;
      if (s <= 0) return "Now";
      var total = Math.round(s);
      var h = Math.floor(total / 3600);
      var m = Math.floor((total % 3600) / 60);
      var rem = total % 60;
      if (h > 0) return h + "h " + (m < 10 ? "0" : "") + m + "m";
      if (m > 0) return m + "m " + (rem < 10 ? "0" : "") + rem + "s";
      return rem + "s";
    }

    function renderShipArrivals(data, station) {
      var vCheck = (data && data.vessel_check && typeof data.vessel_check === "object") ? data.vessel_check : null;
      var vessels = (vCheck && Array.isArray(vCheck.nearby_vessels)) ? vCheck.nearby_vessels : [];
      var presetId = data && data.is_upload ? "upload" : ((data && data.preset) || state.preset);
      var mapStation = (root.EarOceanMap && root.EarOceanMap.STATIONS && root.EarOceanMap.STATIONS[presetId])
        ? root.EarOceanMap.STATIONS[presetId]
        : (station || null);

      // Update live ship traffic & CPA vectors on the bathymetric map
      if (oceanMap && typeof oceanMap.setShips === "function") {
        oceanMap.setShips(vessels, mapStation);
      }

      var audibleVessels = [];
      var approachingCount = 0;
      for (var i = 0; i < vessels.length; i++) {
        var rv = vessels[i];
        if (!rv || typeof rv !== "object") continue;
        var stTag = rv.status_tag ? String(rv.status_tag).toLowerCase() : "";
        if (rv.audible_now || stTag === "audible_now" || stTag === "audible") {
          audibleVessels.push(rv);
        } else if (stTag === "approaching") {
          approachingCount += 1;
        }
      }

      var audibleCount = (vCheck && typeof vCheck.audible_vessel_count === "number" && isFinite(vCheck.audible_vessel_count))
        ? vCheck.audible_vessel_count
        : audibleVessels.length;

      // Update top Vessel Guard pill when an AIS vessel is audible right now
      if (els.vesselStatusPill && audibleCount > 0) {
        var primaryShip = audibleVessels[0] || vessels[0] || {};
        var shipName = String(primaryShip.name || primaryShip.ship_name || primaryShip.vessel_name || "AIS VESSEL").trim();
        var shortName = shipName.length > 18 ? (shipName.slice(0, 17) + "…") : shipName;
        els.vesselStatusPill.textContent = "🚢 SHIP AUDIBLE (" + shortName + ")";
        els.vesselStatusPill.className = "eop-vessel-chip is-alert";
      }

      if (!els.shipArrivalSummary || !els.shipArrivalList) return;

      var radiusKm = (vCheck && typeof vCheck.radius_km === "number" && isFinite(vCheck.radius_km) && vCheck.radius_km > 0)
        ? Math.round(vCheck.radius_km)
        : 40;
      var aisStatus = vCheck && vCheck.ais_status ? String(vCheck.ais_status) : "";
      var hasLiveAis = aisStatus.indexOf("live") >= 0 || aisStatus.indexOf("kystverket") >= 0 || aisStatus.indexOf("wsdot") >= 0;

      if (vessels.length > 0) {
        var sumText = vessels.length + (vessels.length === 1 ? " ship" : " ships") + " within " + radiusKm + " km";
        if (audibleCount > 0) {
          sumText += " · " + audibleCount + " AUDIBLE NOW";
          els.shipArrivalSummary.className = "eop-ship-summary is-audible";
        } else if (approachingCount > 0) {
          sumText += " · " + approachingCount + " APPROACHING";
          els.shipArrivalSummary.className = "eop-ship-summary is-tracking";
        } else {
          sumText += " · Monitoring CPA";
          els.shipArrivalSummary.className = "eop-ship-summary is-clear";
        }
        els.shipArrivalSummary.textContent = sumText;
      } else if (hasLiveAis) {
        els.shipArrivalSummary.textContent = "0 ships within " + radiusKm + " km · Clear shipping lane";
        els.shipArrivalSummary.className = "eop-ship-summary is-clear";
      } else {
        els.shipArrivalSummary.textContent = "Acoustic DEMON Active · Add free WSDOT/OpenWaters AIS key for live US ship tracks";
        els.shipArrivalSummary.className = "eop-ship-summary is-clear";
      }

      while (els.shipArrivalList.firstChild) {
        els.shipArrivalList.removeChild(els.shipArrivalList.firstChild);
      }

      if (!vessels.length) {
        var emptyDiv = document.createElement("div");
        emptyDiv.className = "eop-ship-empty";
        emptyDiv.textContent = hasLiveAis
          ? "No AIS vessels currently within acoustic detection range of this hydrophone."
          : "DEMON 2–25 Hz cavitation guard active — live AIS tracks appear automatically when feed is connected.";
        els.shipArrivalList.appendChild(emptyDiv);
        return;
      }

      var maxRows = Math.min(vessels.length, 6);
      for (var j = 0; j < maxRows; j++) {
        var v = vessels[j];
        if (!v || typeof v !== "object") continue;

        var vTag = v.status_tag ? String(v.status_tag).toLowerCase() : "";
        var isAudible = Boolean(v.audible_now || vTag === "audible_now" || vTag === "audible");
        var isApproaching = !isAudible && vTag === "approaching";
        var rowCls = "eop-ship-row " + (isAudible ? "is-audible" : (isApproaching ? "is-approaching" : "is-distant"));

        var row = document.createElement("div");
        row.className = rowCls;
        row.setAttribute("role", "listitem");

        var topRow = document.createElement("div");
        topRow.className = "eop-ship-row-top";

        var ident = document.createElement("div");
        ident.className = "eop-ship-ident";

        var nameEl = document.createElement("span");
        nameEl.className = "eop-ship-name";
        nameEl.textContent = String(v.name || v.ship_name || v.vessel_name || (v.mmsi ? ("MMSI " + v.mmsi) : "Unknown Vessel"));
        ident.appendChild(nameEl);

        var shipType = v.ship_type || v.vessel_type || v.type_name || v.type || "";
        if (shipType) {
          var typeEl = document.createElement("span");
          typeEl.className = "eop-ship-type";
          typeEl.textContent = String(shipType);
          ident.appendChild(typeEl);
        }

        topRow.appendChild(ident);

        if (isAudible) {
          var autoPill = document.createElement("span");
          autoPill.className = "eop-ship-auto-pill";
          autoPill.textContent = "AUTO-LABELED VESSEL";
          topRow.appendChild(autoPill);
        }

        var metaRow = document.createElement("div");
        metaRow.className = "eop-ship-row-meta";

        var sogRaw = v.sog_kt != null ? v.sog_kt : (v.sog != null ? v.sog : (v.speed_kt != null ? v.speed_kt : v.speed));
        var distRaw = v.dist_km != null ? v.dist_km : (v.distance_km != null ? v.distance_km : v.range_km);
        var kinParts = [];
        if (sogRaw != null && isFinite(Number(sogRaw))) kinParts.push(Number(sogRaw).toFixed(1) + " kt");
        if (distRaw != null && isFinite(Number(distRaw))) kinParts.push(Number(distRaw).toFixed(1) + " km");

        var kinEl = document.createElement("span");
        kinEl.textContent = kinParts.length ? kinParts.join(" · ") : "AIS Track";
        metaRow.appendChild(kinEl);

        var cpaSecRaw = v.cpa_eta_s != null ? v.cpa_eta_s
          : (v.eta_cpa_s != null ? v.eta_cpa_s
            : (v.cpa_time_s != null ? v.cpa_time_s
              : (v.cpa_s != null ? v.cpa_s
                : (v.cpa_min != null ? Number(v.cpa_min) * 60 : null))));
        var hearSecRaw = v.eta_to_hear_s != null ? v.eta_to_hear_s
          : (v.hear_eta_s != null ? v.hear_eta_s
            : (v.audible_eta_s != null ? v.audible_eta_s : v.eta_s));

        var cpaFmt = cpaSecRaw != null ? formatShipEta(cpaSecRaw) : null;
        var hearFmt = hearSecRaw != null ? formatShipEta(hearSecRaw) : null;

        var etaText;
        if (isAudible) {
          etaText = (cpaFmt && cpaFmt !== "Now") ? ("AUDIBLE NOW · Peak in " + cpaFmt) : "AUDIBLE NOW · At CPA";
        } else if (hearFmt && hearFmt !== "Now") {
          etaText = "Expected in " + hearFmt;
        } else if (cpaFmt && cpaFmt !== "Now") {
          etaText = "CPA in " + cpaFmt;
        } else if (isApproaching) {
          etaText = "Approaching";
        } else {
          etaText = "Passing / Distant";
        }

        var etaEl = document.createElement("span");
        etaEl.className = "eop-ship-eta";
        etaEl.textContent = etaText;
        metaRow.appendChild(etaEl);

        var dbRaw = v.est_rl_db != null ? v.est_rl_db : (v.received_level_db != null ? v.received_level_db : (v.rl_db != null ? v.rl_db : v.est_db));
        if (dbRaw != null && isFinite(Number(dbRaw))) {
          var dbEl = document.createElement("span");
          dbEl.className = "eop-ship-db";
          dbEl.textContent = Math.round(Number(dbRaw)) + " dB";
          metaRow.appendChild(dbEl);
        }

        row.appendChild(topRow);
        row.appendChild(metaRow);
        els.shipArrivalList.appendChild(row);
      }
    }

    // ---- Salish Sea Multi-Node Corroborator (GET /corroborate, 15s cache) ----
    var corroborateCache = {
      data: null,
      ts: 0,
      promise: null
    };

    function isSalishPreset(presetId) {
      return typeof presetId === "string" && presetId.indexOf("orcasound_") === 0;
    }

    function formatSalishNodeName(val) {
      if (!val) return "";
      var raw = typeof val === "object" ? (val.label || val.name || val.preset || val.station || val.id || "") : String(val);
      var low = String(raw).toLowerCase();
      if (low.indexOf("bush") >= 0) return "Bush Point";
      if (low.indexOf("townsend") >= 0 || low === "pt") return "Port Townsend";
      if (low.indexOf("lab") >= 0 || low.indexOf("haro") >= 0) return "Orcasound Lab";
      return String(raw).trim();
    }

    function renderCorroborateCard(corrData, opts) {
      opts = opts || {};
      if (!els.corroborateCard || !els.corroborateBadge || !els.corroborateSummary || !els.corroborateMeta) return;

      while (els.corroborateMeta.firstChild) {
        els.corroborateMeta.removeChild(els.corroborateMeta.firstChild);
      }

      if (opts.loading) {
        els.corroborateCard.className = "eop-corroborate-card";
        els.corroborateBadge.className = "eop-corr-badge is-idle";
        els.corroborateBadge.textContent = "SCANNING";
        els.corroborateSummary.textContent = "Checking Bush Point ↔ Port Townsend ↔ Orcasound Lab acoustic corridor…";
        return;
      }

      if (!corrData || typeof corrData !== "object" || corrData.ok === false) {
        els.corroborateCard.className = "eop-corroborate-card";
        els.corroborateBadge.className = "eop-corr-badge is-idle";
        els.corroborateBadge.textContent = "STANDBY";
        els.corroborateSummary.textContent = "Monitoring Salish Sea multi-node corridor (Bush Point ↔ Port Townsend ↔ Orcasound Lab).";
        return;
      }

      var src = corrData;
      if (Array.isArray(corrData.pairs) && corrData.pairs.length > 0 && !corrData.node_a && !corrData.station_a) {
        if (corrData.pairs[0] && typeof corrData.pairs[0] === "object") {
          src = Object.assign({}, corrData, corrData.pairs[0]);
        }
      } else if (corrData.best_pair && typeof corrData.best_pair === "object") {
        src = Object.assign({}, corrData, corrData.best_pair);
      } else if (corrData.corridor && typeof corrData.corridor === "object") {
        src = Object.assign({}, corrData, corrData.corridor);
      }

      var attr = String(src.attribution || corrData.attribution || "").toLowerCase().trim();
      var isShip = attr === "ais_ship_confirmed";
      var isBio = attr === "corroborated_biological_candidate";
      var isCorroborated = Boolean(src.corroborated || corrData.corroborated || src.is_corroborated || isShip || isBio);

      var nodeA = formatSalishNodeName(src.node_a || src.station_a || (Array.isArray(src.pair) ? src.pair[0] : (Array.isArray(src.stations) ? src.stations[0] : "")));
      var nodeB = formatSalishNodeName(src.node_b || src.station_b || (Array.isArray(src.pair) ? src.pair[1] : (Array.isArray(src.stations) ? src.stations[1] : "")));
      var pairLabel = (nodeA && nodeB) ? (nodeA + " ↔ " + nodeB) : "Bush Point ↔ Port Townsend";

      var freqRaw = src.freq_hz != null ? src.freq_hz
        : (src.peak_freq_hz != null ? src.peak_freq_hz
          : (src.matched_freq_hz != null ? src.matched_freq_hz
            : (src.shared_freq_hz != null ? src.shared_freq_hz : src.tonal_hz)));
      var freqHz = (freqRaw != null && isFinite(Number(freqRaw))) ? Number(freqRaw) : null;

      var snrRaw = src.delta_snr_db != null ? src.delta_snr_db
        : (src.snr_diff_db != null ? src.snr_diff_db
          : (src.corroboration_snr_db != null ? src.corroboration_snr_db : src.snr_db));
      var deltaSnrDb = (snrRaw != null && isFinite(Number(snrRaw))) ? Number(snrRaw) : null;

      var vesselObj = src.matched_vessel || src.ais_vessel || src.vessel || null;
      var vesselName = String(
        src.vessel_name ||
        src.ship_name ||
        (vesselObj && typeof vesselObj === "object" ? (vesselObj.name || vesselObj.ship_name || vesselObj.vessel_name || "") : (vesselObj || "")) ||
        ""
      ).trim();

      if (isShip) {
        els.corroborateCard.className = "eop-corroborate-card is-ship";
        els.corroborateBadge.className = "eop-corr-badge is-ship";
        els.corroborateBadge.textContent = "AIS SHIP CONFIRMED";
        els.corroborateSummary.textContent = src.summary || corrData.summary ||
          (pairLabel + " corroborated narrowband transit" + (vesselName ? (" — matched to " + vesselName.toUpperCase()) : " matched to AIS vessel") + ".");
      } else if (isBio) {
        els.corroborateCard.className = "eop-corroborate-card is-bio";
        els.corroborateBadge.className = "eop-corr-badge is-bio";
        els.corroborateBadge.textContent = "WHALE CORRIDOR CANDIDATE";
        els.corroborateSummary.textContent = src.summary || corrData.summary ||
          (pairLabel + " corroborated tonal signal with no matching AIS vessel in corridor — biological candidate.");
      } else if (isCorroborated) {
        els.corroborateCard.className = "eop-corroborate-card";
        els.corroborateBadge.className = "eop-corr-badge";
        els.corroborateBadge.textContent = "CORROBORATED";
        els.corroborateSummary.textContent = src.summary || corrData.summary || (pairLabel + " multi-node acoustic match detected.");
      } else {
        els.corroborateCard.className = "eop-corroborate-card is-clear";
        els.corroborateBadge.className = "eop-corr-badge is-clear";
        els.corroborateBadge.textContent = "CLEAR CORRIDOR";
        els.corroborateSummary.textContent = src.summary || corrData.summary ||
          "No cross-hydrophone tonal match currently active across Bush Point, Port Townsend & Orcasound Lab.";
      }

      var chips = [];
      if (isCorroborated) {
        chips.push({ text: pairLabel, hi: false });
      }
      if (freqHz != null) {
        chips.push({ text: freqHz.toFixed(1) + " Hz", hi: true });
      }
      if (deltaSnrDb != null) {
        chips.push({ text: "ΔSNR " + (deltaSnrDb >= 0 ? "+" : "") + deltaSnrDb.toFixed(1) + " dB", hi: true });
      }
      if (vesselName) {
        chips.push({ text: vesselName.toUpperCase(), hi: true });
      }
      var lagRaw = src.time_lag_s != null ? src.time_lag_s : (src.dt_s != null ? src.dt_s : src.lag_s);
      if (lagRaw != null && isFinite(Number(lagRaw))) {
        chips.push({ text: "Δt " + Number(lagRaw).toFixed(1) + " s", hi: false });
      }

      for (var ci = 0; ci < chips.length; ci++) {
        var chipEl = document.createElement("span");
        chipEl.className = "eop-corr-chip" + (chips[ci].hi ? " is-highlight" : "");
        chipEl.textContent = chips[ci].text;
        els.corroborateMeta.appendChild(chipEl);
      }
    }

    function refreshSalishCorroboration(presetId) {
      if (!isSalishPreset(presetId)) {
        if (els.corroborateCard) els.corroborateCard.hidden = true;
        if (oceanMap && typeof oceanMap.setCorridor === "function") {
          oceanMap.setCorridor(null);
        }
        return;
      }

      if (els.corroborateCard) els.corroborateCard.hidden = false;

      var now = Date.now();
      if (corroborateCache.data && (now - corroborateCache.ts) < CORROBORATE_CACHE_MS) {
        renderCorroborateCard(corroborateCache.data);
        if (oceanMap && typeof oceanMap.setCorridor === "function") {
          oceanMap.setCorridor(corroborateCache.data);
        }
        return;
      }

      if (!corroborateCache.data) {
        renderCorroborateCard(null, { loading: true });
      }

      if (!corroborateCache.promise) {
        corroborateCache.promise = fetch(CORROBORATE_API)
          .then(function (res) {
            if (!res.ok) return null;
            return res.json();
          })
          .then(function (corrData) {
            corroborateCache.promise = null;
            if (corrData && typeof corrData === "object") {
              corroborateCache.data = corrData;
              corroborateCache.ts = Date.now();
            }
            return corrData;
          })
          .catch(function () {
            corroborateCache.promise = null;
            return null;
          });
      }

      corroborateCache.promise.then(function (corrData) {
        if (!isSalishPreset(state.preset)) {
          if (oceanMap && typeof oceanMap.setCorridor === "function") {
            oceanMap.setCorridor(null);
          }
          return;
        }
        renderCorroborateCard(corrData);
        if (oceanMap && typeof oceanMap.setCorridor === "function") {
          oceanMap.setCorridor(corrData);
        }
      });
    }

    // ---- Real-Time "All Previous Detections" Live Feed ----
    function getItemConfidence(item) {
      if (!item) return 0;
      if (typeof item.confidence_score === "number" && isFinite(item.confidence_score)) {
        return Math.max(0, Math.min(1, item.confidence_score));
      }
      var pCoda = typeof item.max_p_coda === "number" && isFinite(item.max_p_coda) ? item.max_p_coda : 0;
      var pClick = typeof item.max_p_click === "number" && isFinite(item.max_p_click) ? item.max_p_click : 0;
      return Math.max(0, Math.min(1, Math.max(pCoda, pClick)));
    }

    function getActivePrCurve() {
      var curve = state.feedMetrics && Array.isArray(state.feedMetrics.pr_curve) && state.feedMetrics.pr_curve.length
        ? state.feedMetrics.pr_curve
        : FALLBACK_PR_CURVE;
      return curve.slice().sort(function (a, b) {
        return (Number(a.threshold) || 0) - (Number(b.threshold) || 0);
      });
    }

    function interpolatePrPoint(curve, tau) {
      if (!curve || !curve.length) {
        return { threshold: tau, precision: 0.72, recall: 0.86, f1: 0.784 };
      }
      var t = Math.max(0, Math.min(1, Number(tau) || 0));
      if (t <= curve[0].threshold) {
        return {
          threshold: t,
          precision: Number(curve[0].precision) || 0,
          recall: Number(curve[0].recall) || 0,
          f1: Number(curve[0].f1) || 0
        };
      }
      var last = curve[curve.length - 1];
      if (t >= last.threshold) {
        return {
          threshold: t,
          precision: Number(last.precision) || 0,
          recall: Number(last.recall) || 0,
          f1: Number(last.f1) || 0
        };
      }
      for (var i = 0; i < curve.length - 1; i++) {
        var p0 = curve[i];
        var p1 = curve[i + 1];
        if (t >= p0.threshold && t <= p1.threshold) {
          var span = Math.max(1e-6, p1.threshold - p0.threshold);
          var alpha = (t - p0.threshold) / span;
          var prec = p0.precision + (p1.precision - p0.precision) * alpha;
          var rec = p0.recall + (p1.recall - p0.recall) * alpha;
          var f1 = (prec + rec) > 1e-6 ? (2 * prec * rec) / (prec + rec) : 0;
          return { threshold: t, precision: prec, recall: rec, f1: f1 };
        }
      }
      return {
        threshold: t,
        precision: Number(last.precision) || 0,
        recall: Number(last.recall) || 0,
        f1: Number(last.f1) || 0
      };
    }

    function drawPrCurve(curve, opPt) {
      var canvas = els.prCurveCanvas;
      if (!canvas || !canvas.getContext) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var w = 150;
      var h = 48;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      var ctx = canvas.getContext("2d");
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      var padL = 10;
      var padR = 8;
      var padT = 6;
      var padB = 8;
      var pw = w - padL - padR;
      var ph = h - padT - padB;

      function xOf(rec) {
        return padL + Math.max(0, Math.min(1, rec)) * pw;
      }
      function yOf(prec) {
        return padT + (1 - Math.max(0, Math.min(1, prec))) * ph;
      }

      // Subtle guide lines & axes
      ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, padT);
      ctx.lineTo(padL, padT + ph);
      ctx.lineTo(padL + pw, padT + ph);
      ctx.moveTo(padL, yOf(0.5));
      ctx.lineTo(padL + pw, yOf(0.5));
      ctx.moveTo(xOf(0.5), padT);
      ctx.lineTo(xOf(0.5), padT + ph);
      ctx.stroke();

      // Sort curve by ascending recall for smooth left-to-right PR plot
      var pts = (curve || []).slice().sort(function (a, b) {
        return (Number(a.recall) || 0) - (Number(b.recall) || 0);
      });

      if (pts.length >= 2) {
        // Shaded area under PR curve
        var areaGrad = ctx.createLinearGradient(0, padT, 0, padT + ph);
        areaGrad.addColorStop(0, "rgba(34, 211, 238, 0.34)");
        areaGrad.addColorStop(1, "rgba(34, 211, 238, 0.02)");
        ctx.beginPath();
        ctx.moveTo(xOf(pts[0].recall), padT + ph);
        for (var i = 0; i < pts.length; i++) {
          ctx.lineTo(xOf(pts[i].recall), yOf(pts[i].precision));
        }
        ctx.lineTo(xOf(pts[pts.length - 1].recall), padT + ph);
        ctx.closePath();
        ctx.fillStyle = areaGrad;
        ctx.fill();

        // Glowing cyan curve
        ctx.save();
        ctx.beginPath();
        for (var j = 0; j < pts.length; j++) {
          var px = xOf(pts[j].recall);
          var py = yOf(pts[j].precision);
          if (j === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = "#22d3ee";
        ctx.lineWidth = 2;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.shadowColor = "rgba(34, 211, 238, 0.78)";
        ctx.shadowBlur = 6;
        ctx.stroke();
        ctx.restore();
      }

      // Operating-point crosshair + glowing dot
      if (opPt) {
        var ox = xOf(opPt.recall);
        var oy = yOf(opPt.precision);
        var isEmerald = opPt.precision >= 0.80;
        var dotColor = isEmerald ? "#34d399" : "#fbbf24";
        var haloColor = isEmerald ? "rgba(52, 211, 153, 0.32)" : "rgba(251, 191, 36, 0.34)";

        ctx.save();
        ctx.setLineDash([2, 2]);
        ctx.strokeStyle = isEmerald ? "rgba(52, 211, 153, 0.5)" : "rgba(251, 191, 36, 0.5)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ox, padT + ph);
        ctx.moveTo(ox, oy);
        ctx.lineTo(padL, oy);
        ctx.stroke();
        ctx.restore();

        // Outer halo
        ctx.beginPath();
        ctx.arc(ox, oy, 6, 0, Math.PI * 2);
        ctx.fillStyle = haloColor;
        ctx.fill();

        // Glowing core dot
        ctx.save();
        ctx.beginPath();
        ctx.arc(ox, oy, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = dotColor;
        ctx.shadowColor = dotColor;
        ctx.shadowBlur = 8;
        ctx.fill();
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = "#04101f";
        ctx.stroke();
        ctx.restore();
      }

      // Tiny axis markers P / R
      ctx.fillStyle = "rgba(148, 163, 184, 0.65)";
      ctx.font = "600 7px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText("P", 2, 10);
      ctx.fillText("R", w - 9, h - 1);
      ctx.restore();
    }

    function updatePrPanel() {
      var minConfPct = Math.max(0, Math.min(95, Math.round(Number(state.feedMinConf) || 0)));
      var tau = minConfPct / 100;

      if (els.feedConfVal) {
        els.feedConfVal.textContent = "Min Conf: " + minConfPct + "%";
      }
      if (els.feedConfSlider && Number(els.feedConfSlider.value) !== minConfPct) {
        els.feedConfSlider.value = String(minConfPct);
      }
      if (els.feedConfPresets) {
        var btns = els.feedConfPresets.querySelectorAll(".eop-conf-preset");
        for (var b = 0; b < btns.length; b++) {
          var v = Number(btns[b].getAttribute("data-conf"));
          var act = v === minConfPct;
          btns[b].classList.toggle("is-active", act);
          btns[b].setAttribute("aria-pressed", act ? "true" : "false");
        }
      }

      var curve = getActivePrCurve();
      var opPt = interpolatePrPoint(curve, tau);
      drawPrCurve(curve, opPt);

      if (els.prPrec) {
        els.prPrec.textContent = Math.round(opPt.precision * 100) + "%";
      }
      if (els.prRec) {
        els.prRec.textContent = Math.round(opPt.recall * 100) + "%";
      }
      if (els.prF1) {
        els.prF1.textContent = opPt.f1.toFixed(2);
      }

      // Dynamic Live Verified Precision at current threshold tau
      if (els.prLivePrec) {
        var tp = 0;
        var fp = 0;
        for (var i = 0; i < state.feedItems.length; i++) {
          var it = state.feedItems[i];
          if (!it) continue;
          if (getItemConfidence(it) + 1e-6 < tau) continue;
          if (it.human_label === "confirmed") tp++;
          else if (it.human_label === "false_positive") fp++;
        }
        var tot = tp + fp;
        els.prLivePrec.classList.remove("is-good", "is-mid", "is-bad", "is-muted");
        if (tot > 0) {
          var liveP = tp / tot;
          els.prLivePrec.textContent = Math.round(liveP * 100) + "% (" + tp + "/" + tot + ")";
          els.prLivePrec.classList.add(liveP >= 0.75 ? "is-good" : (liveP >= 0.45 ? "is-mid" : "is-bad"));
        } else {
          els.prLivePrec.textContent = "Click ✓/✕ on rows";
          els.prLivePrec.classList.add("is-muted");
        }
      }
    }

    async function submitFeedLabel(item, targetLabel) {
      if (!item || !item.id) return;
      var nextLabel = item.human_label === targetLabel ? "clear" : targetLabel;
      var effective = nextLabel === "clear" ? null : nextLabel;

      // Optimistic local update
      state.localLabels[item.id] = effective;
      for (var i = 0; i < state.feedItems.length; i++) {
        if (state.feedItems[i] && state.feedItems[i].id === item.id) {
          state.feedItems[i].human_label = effective;
        }
      }
      for (var j = 0; j < state.localFeedItems.length; j++) {
        if (state.localFeedItems[j] && state.localFeedItems[j].id === item.id) {
          state.localFeedItems[j].human_label = effective;
        }
      }
      renderFeed();

      var toastMsg = effective === "confirmed"
        ? "Confirmed real whale detection ✓"
        : (effective === "false_positive"
          ? "Marked as false positive ✕"
          : (effective === "vessel" ? "Marked as vessel noise 🚢" : "Verification label cleared"));

      try {
        var res = await fetch(LABEL_API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: item.id, label: nextLabel })
        });
        if (!res.ok) throw new Error("HTTP " + res.status);
        var json = await res.json();
        if (json && json.metrics && typeof json.metrics === "object") {
          state.feedMetrics = json.metrics;
        }
        updatePrPanel();
        showToast(toastMsg, "ok");
      } catch (err) {
        showToast(toastMsg + " (local)", "ok");
      }
    }

    function mergeFeedItems(serverItems, localItems) {
      var seen = {};
      var combined = [];
      var all = (serverItems || []).concat(localItems || []);
      for (var i = 0; i < all.length; i++) {
        var it = all[i];
        if (!it) continue;
        var key = (it.preset || "") + "::" + String(it.offset_s || 0) + "::" + String(it.headline || "");
        if (it.id && seen["id:" + it.id]) continue;
        if (seen[key]) continue;
        if (it.id) seen["id:" + it.id] = true;
        seen[key] = true;
        var copy = Object.assign({}, it);
        if (copy.id && Object.prototype.hasOwnProperty.call(state.localLabels, copy.id)) {
          copy.human_label = state.localLabels[copy.id];
        }
        combined.push(copy);
      }
      combined.sort(function (a, b) {
        var ta = Date.parse(a.timestamp_utc || "") || 0;
        var tb = Date.parse(b.timestamp_utc || "") || 0;
        return tb - ta;
      });
      return combined.slice(0, 60);
    }

    function filterFeedItems(items, filterKey, minConfPct) {
      var tau = Math.max(0, Math.min(1, (Number(minConfPct) || 0) / 100));
      return (items || []).filter(function (it) {
        if (!it) return false;
        if (tau > 0 && getItemConfidence(it) + 1e-6 < tau) return false;
        if (!filterKey || filterKey === "all") return true;
        if (filterKey === "3d") return Boolean(it.is_3d || it.preset === "s09_norway_3d");
        if (filterKey === "codas") return Boolean((it.n_codas && it.n_codas > 0) || it.category === "social_coda" || it.category === "multi_whale_dialogue");
        if (filterKey === "live") return Boolean(it.is_live || LIVE_PRESETS[it.preset]);
        if (filterKey === "verified") return it.human_label === "confirmed" || it.human_label === "false_positive" || it.human_label === "vessel";
        if (filterKey === "vessels") return Boolean(it.human_label === "vessel" || it.vessel_status === "vessel_likely" || it.vessel_status === "vessel_possible" || it.category === "vessel_noise");
        return true;
      });
    }

    function renderFeed() {
      updatePrPanel();
      if (!els.feedList) return;
      var filtered = filterFeedItems(state.feedItems, state.feedFilter, state.feedMinConf);
      var totalCount = state.feedItems.length;
      if (els.feedCountBadge) {
        if (filtered.length !== totalCount && totalCount > 0) {
          els.feedCountBadge.textContent = filtered.length + " / " + totalCount + " events";
        } else {
          els.feedCountBadge.textContent = filtered.length + (filtered.length === 1 ? " event" : " events");
        }
      }
      updateDrawerCountBadge();

      while (els.feedList.firstChild) {
        els.feedList.removeChild(els.feedList.firstChild);
      }

      if (!filtered.length) {
        var empty = document.createElement("div");
        empty.className = "eop-feed-empty";
        empty.textContent = state.feedMinConf > 0
          ? ("No detections meet Min Conf ≥ " + state.feedMinConf + "% for this filter. Lower the confidence slider or switch tabs.")
          : (state.feedFilter === "verified"
            ? "No human-verified detections yet. Click ✓, ✕, or 🚢 on any detection row to build live precision metrics."
            : (state.feedFilter === "vessels"
              ? "No vessel-flagged detections yet. Acoustic Vessel Guard flags shipping noise automatically, or click 🚢 on any row."
              : "No detections match this filter yet. Switch stations or click Stream & Detect to log new ocean events."));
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
          if (item.human_label === "confirmed") row.classList.add("is-confirmed");
          else if (item.human_label === "false_positive") row.classList.add("is-fp");
          else if (item.human_label === "vessel" || item.vessel_status === "vessel_likely") row.classList.add("is-vessel");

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

          // 3. Meaning headline + verification badge + rhythm stats
          var meanCol = document.createElement("div");
          meanCol.className = "eop-feed-meaning";
          var headRow = document.createElement("div");
          headRow.className = "eop-feed-headline-row";
          var head = document.createElement("span");
          head.className = "eop-feed-headline";
          head.textContent = item.headline || "Ocean acoustic event";
          head.title = head.textContent;
          headRow.appendChild(head);
          if (item.human_label === "confirmed" || item.human_label === "false_positive") {
            var vBadge = document.createElement("span");
            vBadge.className = "eop-verify-badge " + (item.human_label === "confirmed" ? "is-confirmed" : "is-fp");
            vBadge.textContent = item.human_label === "confirmed" ? "CONFIRMED" : "FALSE POS";
            headRow.appendChild(vBadge);
          }
          if (item.vessel_status === "vessel_likely" || item.human_label === "vessel") {
            var shipBadge = document.createElement("span");
            shipBadge.className = "eop-verify-badge is-vessel";
            shipBadge.textContent = "🚢 VESSEL";
            headRow.appendChild(shipBadge);
          }
          var rhy = document.createElement("span");
          rhy.className = "eop-feed-rhythm";
          rhy.textContent = item.rhythm_label || ((item.n_clicks || 0) + " clicks · " + (item.n_codas || 0) + " codas");
          meanCol.appendChild(headRow);
          meanCol.appendChild(rhy);

          // 4. Visual Confidence Meter
          var conf = getItemConfidence(item);
          var confPct = Math.round(conf * 100);
          var pCodaPct = Math.round((typeof item.max_p_coda === "number" && isFinite(item.max_p_coda) ? item.max_p_coda : 0) * 100);
          var pClickPct = Math.round((typeof item.max_p_click === "number" && isFinite(item.max_p_click) ? item.max_p_click : 0) * 100);
          var confCls = confPct >= 75 ? "is-high" : (confPct >= 45 ? "is-med" : (confPct >= 15 ? "is-low" : "is-minimal"));

          var confCol = document.createElement("div");
          confCol.className = "eop-conf-meter " + confCls;
          confCol.title = "Confidence " + confPct + "% · Coda p=" + pCodaPct + "% · Click p=" + pClickPct + "%";
          var confTrack = document.createElement("div");
          confTrack.className = "eop-conf-track";
          var confFill = document.createElement("div");
          confFill.className = "eop-conf-fill";
          confFill.style.width = Math.max(confPct > 0 ? 4 : 0, confPct) + "%";
          confTrack.appendChild(confFill);
          var confVal = document.createElement("span");
          confVal.className = "eop-conf-pct";
          confVal.textContent = confPct + "%";
          confCol.appendChild(confTrack);
          confCol.appendChild(confVal);

          // 5. Bearing / Range summary
          var bearCol = document.createElement("div");
          bearCol.className = "eop-feed-bearing";
          bearCol.textContent = item.bearing_summary || (item.is_3d ? "3D Localized" : "Omnidirectional");
          bearCol.title = bearCol.textContent;

          // 6. Actions: ✓ Confirm, ✕ False Positive, ▶ Replay
          var actCol = document.createElement("div");
          actCol.className = "eop-feed-actions";

          var confirmBtn = document.createElement("button");
          confirmBtn.type = "button";
          confirmBtn.className = "eop-verify-btn is-confirm" + (item.human_label === "confirmed" ? " is-active" : "");
          confirmBtn.textContent = "✓";
          confirmBtn.title = item.human_label === "confirmed" ? "Clear Confirmed label" : "Confirm Real Whale";
          confirmBtn.setAttribute("aria-label", "Confirm real whale");
          confirmBtn.setAttribute("aria-pressed", item.human_label === "confirmed" ? "true" : "false");
          confirmBtn.addEventListener("click", function () {
            submitFeedLabel(item, "confirmed");
          });

          var fpBtn = document.createElement("button");
          fpBtn.type = "button";
          fpBtn.className = "eop-verify-btn is-fp" + (item.human_label === "false_positive" ? " is-active" : "");
          fpBtn.textContent = "✕";
          fpBtn.title = item.human_label === "false_positive" ? "Clear False Positive label" : "Mark False Positive";
          fpBtn.setAttribute("aria-label", "Mark false positive");
          fpBtn.setAttribute("aria-pressed", item.human_label === "false_positive" ? "true" : "false");
          fpBtn.addEventListener("click", function () {
            submitFeedLabel(item, "false_positive");
          });

          var vesselBtn = document.createElement("button");
          vesselBtn.type = "button";
          vesselBtn.className = "eop-verify-btn is-vessel" + (item.human_label === "vessel" ? " is-active" : "");
          vesselBtn.textContent = "🚢";
          vesselBtn.title = item.human_label === "vessel" ? "Clear Vessel label" : "Mark as Vessel";
          vesselBtn.setAttribute("aria-label", "Mark as vessel");
          vesselBtn.setAttribute("aria-pressed", item.human_label === "vessel" ? "true" : "false");
          vesselBtn.addEventListener("click", function () {
            submitFeedLabel(item, "vessel");
          });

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

          actCol.appendChild(confirmBtn);
          actCol.appendChild(fpBtn);
          actCol.appendChild(vesselBtn);
          actCol.appendChild(replayBtn);

          row.appendChild(timeCol);
          row.appendChild(stCol);
          row.appendChild(meanCol);
          row.appendChild(confCol);
          row.appendChild(bearCol);
          row.appendChild(actCol);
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
        if (json && json.metrics && typeof json.metrics === "object") {
          state.feedMetrics = json.metrics;
        }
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
      syncTheaterTabs(preset);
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
        setLivePill(radio.isActive() ? "LIVE CONTINUOUS · advancing +6s" : "LIVE OCEAN NETWORK", "is-live");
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

      // Update 3D Underwater Column & Honest Mode Badge
      var isObs3C = data.localization_mode === "obs_3c_polarization" || (loc && loc.mode === "obs_3c_polarization");
      if (els.sphereModeBadge) {
        els.sphereModeBadge.textContent = isObs3C ? "3C OBS POLARIZATION · 200 HZ" : loc.label;
        els.sphereModeBadge.className = "col-badge ph-sphere-mode-badge " + ((loc.is3D || isObs3C) ? "is-3d" : "is-omni");
      }
      if (els.columnScopeBadge) {
        var isLiveRec = Boolean(LIVE_PRESETS[presetId] && !(data && data.is_upload));
        var recText = "ARCHIVE";
        var recCls = "col-scope is-archive-rec";
        var rawUtc = (data && (data.utc_timestamp || data.timestamp_utc)) ? String(data.utc_timestamp || data.timestamp_utc) : "";
        var parsedDate = rawUtc ? new Date(rawUtc) : null;
        var hasValidDate = parsedDate && !isNaN(parsedDate.getTime());
        var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        if (data && data.is_upload) {
          recText = "UPLOAD · LOCAL AUDIO";
        } else if (isLiveRec) {
          recCls = "col-scope is-live-rec";
          if (hasValidDate) {
            var ageSec = Math.max(0, Math.round((Date.now() - parsedDate.getTime()) / 1000));
            var ageStr = ageSec < 90 ? (ageSec + "s ago") : (Math.round(ageSec / 60) + "m ago");
            var hh = String(parsedDate.getUTCHours()).padStart(2, "0");
            var mm = String(parsedDate.getUTCMinutes()).padStart(2, "0");
            recText = "● LIVE · " + ageStr + " (" + hh + ":" + mm + " UTC)";
          } else {
            recText = "● LIVE STREAM";
          }
        } else {
          var fallbackDates = {
            s09_norway_3d: "Dec 29, 2023 · 17:12 UTC",
            mbari_2022_whales: "Nov 30, 2022 · 21:14 UTC",
            mbari_2025_discovery: "Dec 1, 2025 · 12:30 UTC",
            mbari_2022_quiet: "May 24, 2022 · Quiet Control"
          };
          if (hasValidDate && parsedDate.getUTCFullYear() < 2026) {
            var mStr = months[parsedDate.getUTCMonth()];
            var dNum = parsedDate.getUTCDate();
            var yNum = parsedDate.getUTCFullYear();
            var hStr = String(parsedDate.getUTCHours()).padStart(2, "0");
            var minStr = String(parsedDate.getUTCMinutes()).padStart(2, "0");
            recText = "ARCHIVE · " + mStr + " " + dNum + ", " + yNum + " " + hStr + ":" + minStr + " UTC";
          } else if (fallbackDates[presetId]) {
            recText = "ARCHIVE · " + fallbackDates[presetId];
          } else if (hasValidDate) {
            recText = "ARCHIVE · " + months[parsedDate.getUTCMonth()] + " " + parsedDate.getUTCDate() + ", " + parsedDate.getUTCFullYear();
          }
        }
        els.columnScopeBadge.textContent = recText;
        els.columnScopeBadge.className = recCls;
        els.columnScopeBadge.title = isLiveRec
          ? "Real-time public ocean stream (" + (rawUtc || "live") + ")"
          : "Recorded historical encounter (" + recText + ") — click PACIFIC & OBS or SALISH SEA for live streams";
      }
      if (els.switch3DBtn) {
        els.switch3DBtn.hidden = Boolean(loc.is3D || isObs3C);
      }
      if (sphere) {
        sphere.setData(data);
      }
      renderTurnLanes(data, loc.is3D);
      renderWhaleRoster(data, loc.is3D);
      rhythm.current = rememberRhythms(data);
      renderRhythmMatcher();

      // Update Dark Bathymetric Ocean Map + Live Ship Arrivals + Salish Sea Corroborator + Bottom Telemetry Chips + Drawer Badge
      if (oceanMap && typeof oceanMap.setActivePreset === "function") {
        oceanMap.setActivePreset(state.preset, data);
      }
      renderShipArrivals(data, station);
      refreshSalishCorroboration(presetId);
      updateColumnTelemetry(data, codas, station, loc);
      updateDrawerCountBadge();

      // Update Spectrogram
      if (spectrogram) {
        var isLive = Boolean((station && station.mode === "LIVE") || LIVE_PRESETS[presetId]);
        spectrogram.setLoopRange(null);
        spectrogram.setOptions({ liveMode: isLive });
        spectrogram.setData(data);
      }

      // Update Humpback & Orca Song Band Monitor (120–1,500 Hz)
      renderSongBand(data);

      // Update SOFAR Infrasound Waveguide Monitor (10–120 Hz)
      renderSofar(data);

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
      refreshDatasetStats();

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
      var isOnnx = data.inference_engine === "onnx_browser";
      syncOnnxUI();
      setStatus(
        (isOnnx ? "⚡ On-Device ONNX · " : "") +
          srcLabel + " · " + codas.length + " codas · " + nClicks + " clicks · max P(coda) " + maxPct +
          (typeof data.inference_ms === "number"
            ? (" · " + Math.round(data.inference_ms) + " ms" + (isOnnx ? " · 0 ms server" : ""))
            : ""),
        codas.length > 0 ? "ok" : ""
      );
    }

    // ---- Client-Side LRU Cache, AbortController & Idle Background Prefetcher ----
    var responseCache = new Map();
    var activeFetchController = null;
    var bgRevalidateController = null;
    var prefetchScheduled = false;

    function getCacheKey(preset, offsetS) {
      var off = LIVE_PRESETS[preset] ? 0 : Math.max(0, Number(offsetS) || 0);
      return String(preset || DEFAULT_PRESET) + "@" + off.toFixed(1);
    }

    function cacheGet(key) {
      if (!responseCache.has(key)) return null;
      var entry = responseCache.get(key);
      // Refresh LRU recency
      responseCache.delete(key);
      responseCache.set(key, entry);
      return entry;
    }

    function cacheSet(key, data, isLive) {
      if (!data || typeof data !== "object") return;
      if (responseCache.has(key)) {
        responseCache.delete(key);
      }
      responseCache.set(key, {
        data: data,
        ts: Date.now(),
        isLive: Boolean(isLive)
      });
      while (responseCache.size > MAX_CACHE_ENTRIES) {
        var oldestKey = responseCache.keys().next().value;
        if (oldestKey === undefined) break;
        responseCache.delete(oldestKey);
      }
    }

    function getCacheFreshness(entry) {
      if (!entry) return "miss";
      if (!entry.isLive) return "fresh"; // Archive presets: Infinity TTL for full session
      var age = Date.now() - entry.ts;
      if (age <= LIVE_CACHE_FRESH_MS) return "fresh";
      if (age <= LIVE_CACHE_STALE_MS) return "stale";
      return "expired";
    }

    function waitIdle(ms) {
      return new Promise(function (resolve) {
        setTimeout(function () {
          if (typeof root.requestIdleCallback === "function") {
            root.requestIdleCallback(function () { resolve(); }, { timeout: 1200 });
          } else {
            resolve();
          }
        }, ms);
      });
    }

    function scheduleBackgroundPrefetch() {
      if (prefetchScheduled) return;
      prefetchScheduled = true;
      setTimeout(function () {
        var runPrefetch = async function () {
          for (var i = 0; i < PREFETCH_PRESETS.length; i++) {
            var p = PREFETCH_PRESETS[i];
            var key = getCacheKey(p, 0);
            if (getCacheFreshness(cacheGet(key)) === "fresh") continue;

            // Pause while user is actively loading a stream
            var waits = 0;
            while (state.loading && waits < 30) {
              await new Promise(function (r) { setTimeout(r, 400); });
              waits++;
            }
            if (state.loading) continue;

            try {
              var payload = await fetchWindow(p, 0, undefined);
              if (payload && payload.ok !== false) {
                cacheSet(key, payload, Boolean(LIVE_PRESETS[p]));
              }
            } catch (_) {
              // Silent background prefetch failure — never toast or log error
            }
            await waitIdle(350);
          }
        };
        if (typeof root.requestIdleCallback === "function") {
          root.requestIdleCallback(function () { runPrefetch(); }, { timeout: 2500 });
        } else {
          runPrefetch();
        }
      }, 1500);
    }

    // ---- Fetch from Modal Live GET API (or Pre-Baked Cold-Boot Snapshot) ----
    async function fetchBootSnapshot(signal) {
      var res = await fetch(BOOT_SNAPSHOT_URL, { signal: signal });
      if (!res.ok) {
        throw new Error("Boot snapshot HTTP " + res.status);
      }
      var data = await res.json();
      if (!data || typeof data !== "object" || data.ok === false) {
        throw new Error("Invalid boot snapshot JSON");
      }
      return data;
    }

    async function fetchWindow(preset, offsetS, signal, fetchOpts) {
      var url = DETECT_API + "?preset=" + encodeURIComponent(preset) + "&offset_s=" + encodeURIComponent(offsetS);
      if (fetchOpts && fetchOpts.fresh) {
        url += "&fresh=1";
      }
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

    async function maybeRescoreOnnx(data, preset, reqId) {
      if (state.onnxMode && root.EarOnnxEngine && data && data.audio_wav_b64) {
        setStatus("⚡ Scoring " + preset + " locally on-device with PhaseHunter-Coda v3 ONNX…", "");
        try {
          data = await root.EarOnnxEngine.rescoreLoadedAudio(data.audio_wav_b64, data);
        } catch (onnxErr) {
          showToast("On-device ONNX rescore skipped: " + (onnxErr && onnxErr.message ? onnxErr.message : String(onnxErr)), "error");
        }
        if (reqId !== state.requestSeq) return null;
      }
      return data;
    }

    async function loadStream(preset, offsetS, opts) {
      opts = opts || {};
      var reqId = ++state.requestSeq;
      if (activeFetchController) {
        try { activeFetchController.abort(); } catch (_) {}
        activeFetchController = null;
      }
      if (bgRevalidateController) {
        try { bgRevalidateController.abort(); } catch (_) {}
        bgRevalidateController = null;
      }
      var ctrl = typeof AbortController === "function" ? new AbortController() : null;
      activeFetchController = ctrl;
      state.abortCtrl = ctrl;

      var isLive = Boolean(LIVE_PRESETS[preset]);
      var off = isLive ? 0 : Math.max(0, Number(offsetS) || 0);
      var key = getCacheKey(preset, off);
      state.preset = preset;
      state.offsetS = off;
      state.latestWhaleSampleId = null;
      syncPresetUI(preset, off);

      if (HUD && !state.data) {
        HUD.renderBathymetry(els.bathymetry, preset);
      }

      if (typeof root.writeUrlParams === "function") {
        root.writeUrlParams({
          preset: preset,
          offset: isLive ? null : off
        });
      }

      // 1. Instant LRU Cache Hit (Archive = Infinity TTL; Live = 30s fresh, 90s stale-while-revalidate)
      // Bypass cache when forceNetwork, fresh, or live continuous OceanRadio is active
      var wantFresh = Boolean(opts.fresh || (isLive && (opts.forceNetwork || radio.isActive())));
      if (!opts.forceNetwork && !wantFresh) {
        var cached = cacheGet(key);
        var freshness = getCacheFreshness(cached);
        if (freshness === "fresh" || freshness === "stale") {
          try {
            var cachedData = await maybeRescoreOnnx(cached.data, preset, reqId);
            if (!cachedData || reqId !== state.requestSeq) return false;
            await applyPayload(cachedData, { autoplay: Boolean(opts.autoplay), skipFeedRefresh: true });
            if (radio.isActive()) {
              radio.setOffset(off);
            }
            scheduleBackgroundPrefetch();

            // Stale-while-revalidate for live presets (30s–90s old): quietly refresh in background
            if (freshness === "stale" && isLive) {
              var bgCtrl = typeof AbortController === "function" ? new AbortController() : null;
              bgRevalidateController = bgCtrl;
              fetchWindow(preset, off, bgCtrl ? bgCtrl.signal : undefined)
                .then(async function (freshData) {
                  cacheSet(key, freshData, true);
                  if (reqId !== state.requestSeq || state.preset !== preset) return;
                  var finalFresh = await maybeRescoreOnnx(freshData, preset, reqId);
                  if (!finalFresh || reqId !== state.requestSeq || state.preset !== preset) return;
                  await applyPayload(finalFresh, {
                    autoplay: false,
                    skipEngineLoad: engine.isPlaying(),
                    skipFeedRefresh: true
                  });
                })
                .catch(function () {
                  // Ignore AbortError or transient background refresh errors silently
                });
            }
            return true;
          } catch (cacheErr) {
            if (cacheErr && cacheErr.name === "AbortError") return false;
            // Fall through to network fetch if cached render failed
          }
        }
      }

      state.loading = true;
      if (els.runBtn) els.runBtn.disabled = true;
      setLivePill("STREAMING…", "is-idle");
      setStatus("Streaming " + preset + (isLive ? " (live hydrophone)" : (" @ +" + off + "s")) + " from Modal GPU…", "");

      try {
        var data = null;

        // 2. Pre-Baked Static Cold-Boot Snapshot (boot_s09.json) for instant <150ms first paint
        if (!opts.forceNetwork && preset === "s09_norway_3d" && off === 0) {
          try {
            data = await fetchBootSnapshot(ctrl ? ctrl.signal : undefined);
          } catch (bootErr) {
            if (bootErr && bootErr.name === "AbortError") return false;
            data = null; // Fallback cleanly to Modal API
          }
        }

        if (!data) {
          data = await fetchWindow(preset, off, ctrl ? ctrl.signal : undefined, wantFresh ? { fresh: true } : undefined);
        }
        if (reqId !== state.requestSeq) return false;

        if (!wantFresh) {
          cacheSet(key, data, isLive);
        }

        data = await maybeRescoreOnnx(data, preset, reqId);
        if (!data || reqId !== state.requestSeq) return false;

        if (isLive && typeof data.next_offset_s === "number" && isFinite(data.next_offset_s)) {
          state.offsetS = data.next_offset_s;
        }

        await applyPayload(data, { autoplay: Boolean(opts.autoplay) });
        if (radio.isActive()) {
          radio.setOffset(isLive && typeof data.next_offset_s === "number" && isFinite(data.next_offset_s) ? data.next_offset_s : off);
        }
        scheduleBackgroundPrefetch();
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
          if (activeFetchController === ctrl) {
            activeFetchController = null;
            state.abortCtrl = null;
          }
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
        loadStream(state.preset, 0, { autoplay: engine.isPlaying(), forceNetwork: true, fresh: true });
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
        var isLive = Boolean(LIVE_PRESETS[state.preset]);
        var reqOff = isLive ? 0 : offsetS;
        return fetchWindow(state.preset, reqOff, signal, isLive ? { fresh: true } : undefined);
      },
      onWindowChange: async function (payload, info) {
        var isLive = Boolean(LIVE_PRESETS[state.preset]);
        if (isLive) {
          if (payload && typeof payload.next_offset_s === "number" && isFinite(payload.next_offset_s)) {
            state.offsetS = payload.next_offset_s;
          } else {
            state.offsetS = (Number(state.offsetS) || 0) + WINDOW_STEP_S;
          }
        } else {
          state.offsetS = (info && typeof info.offsetS === "number" && isFinite(info.offsetS))
            ? info.offsetS
            : ((payload && typeof payload.next_offset_s === "number" && isFinite(payload.next_offset_s)) ? payload.next_offset_s : state.offsetS);
        }
        syncPresetUI(state.preset, state.offsetS);
        if (typeof root.writeUrlParams === "function") {
          root.writeUrlParams({
            preset: state.preset,
            offset: isLive ? null : state.offsetS,
            radio: true
          });
        }
        var finalPayload = payload;
        if (state.onnxMode && root.EarOnnxEngine && payload && payload.audio_wav_b64) {
          try {
            finalPayload = await root.EarOnnxEngine.rescoreLoadedAudio(payload.audio_wav_b64, payload);
          } catch (_) {}
        }
        await applyPayload(finalPayload, { skipEngineLoad: true });
        if (LIVE_PRESETS[state.preset] && radio.isActive()) {
          setLivePill("LIVE CONTINUOUS · advancing +6s", "is-live");
        }
      },
      onPrefetchState: function (status, info) {
        var nextOff = (info && info.nextOffsetS != null) ? info.nextOffsetS : (info && info.offsetS != null ? info.offsetS : 0);
        if (status === "fetching") {
          setStatus("Ocean Radio: prefetching next +6s window" + (LIVE_PRESETS[state.preset] ? " (LIVE · fresh)…" : (" (+" + nextOff + "s)…")), "");
        } else if (status === "ready") {
          setStatus("Ocean Radio: next window ready — zero-gap swap armed", "ok");
        }
      },
      onStateChange: function (active) {
        if (active) {
          if (typeof engine.setLoop === "function") {
            engine.setLoop(false);
          }
          handleStopLoop();
          if (LIVE_PRESETS[state.preset]) {
            setLivePill("LIVE CONTINUOUS · advancing +6s", "is-live");
          }
        } else if (LIVE_PRESETS[state.preset]) {
          setLivePill("LIVE OCEAN NETWORK", "is-live");
        }
        if (els.radioBtn) {
          els.radioBtn.classList.toggle("is-active", active);
          els.radioBtn.setAttribute("aria-pressed", active ? "true" : "false");
          els.radioBtn.textContent = active ? "Radio: ON" : "Radio";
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

    // ---- Map Roster Collapsible Pill (collapsed by default on boot) ----
    if (els.mapRoster && els.mapRosterToggle) {
      var syncMapRosterToggle = function (collapsed) {
        els.mapRoster.classList.toggle("is-collapsed", collapsed);
        els.mapRosterToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
        var caret = els.mapRosterToggle.querySelector(".roster-caret");
        if (caret) {
          caret.textContent = collapsed ? "▾" : "▴";
        }
      };
      syncMapRosterToggle(els.mapRoster.classList.contains("is-collapsed"));
      els.mapRosterToggle.addEventListener("click", function () {
        syncMapRosterToggle(!els.mapRoster.classList.contains("is-collapsed"));
      });
    }

    // ---- Calm "Latest Clean Live Whale" Hero Banner & Topbar LISTEN: LATEST ----
    function formatLatestAge(ageS, utcTimestamp) {
      var sec = typeof ageS === "number" && isFinite(ageS) ? Math.max(0, Math.round(ageS)) : null;
      if (sec === null && utcTimestamp) {
        var dt = new Date(utcTimestamp);
        if (!isNaN(dt.getTime())) {
          sec = Math.max(0, Math.round((Date.now() - dt.getTime()) / 1000));
        }
      }
      if (sec === null) return "Live";
      if (sec < 20) return "just now";
      if (sec < 90) return sec + " s ago";
      if (sec < 3600) return Math.round(sec / 60) + " min ago";
      if (sec < 86400) {
        var hrs = (sec / 3600).toFixed(1).replace(/\.0$/, "");
        return hrs + " hr ago";
      }
      return Math.round(sec / 86400) + " d ago";
    }

    function buildLatestHeadline(sample) {
      if (!sample || typeof sample !== "object") {
        return "Live deep-ocean whale call detected";
      }
      if (typeof sample.plain_summary === "string" && sample.plain_summary.trim()) {
        var firstSeg = sample.plain_summary.split(" · ")[0].trim();
        if (firstSeg) return firstSeg;
      }
      var nCodas = Number(sample.n_codas) || 0;
      var nClicks = Number(sample.n_clicks) || 0;
      var sofarHz = typeof sample.sofar_peak_hz === "number" && isFinite(sample.sofar_peak_hz) ? sample.sofar_peak_hz : null;
      if (nCodas > 0) {
        return nCodas + (nCodas === 1 ? " sperm whale coda" : " sperm whale codas") + (nClicks > 0 ? (" (" + nClicks + " clicks)") : "");
      }
      if (nClicks > 0) {
        return nClicks + (nClicks === 1 ? " whale echolocation click" : " whale echolocation clicks");
      }
      if (sofarHz !== null) {
        return sofarHz.toFixed(1) + " Hz blue/fin whale call";
      }
      return sample.headline || "Live deep-ocean whale call detected";
    }

    function buildLatestSubline(sample, counts) {
      var parts = [];
      if (sample && sample.station_name) {
        var depthNum = Number(sample.depth_m);
        if (isFinite(depthNum) && depthNum > 0) {
          var depthTag = depthNum >= 400
            ? (Math.round(depthNum).toLocaleString() + " m seafloor")
            : (Math.round(depthNum).toLocaleString() + " m");
          parts.push(sample.station_name + " (" + depthTag + ")");
        } else {
          parts.push(sample.station_name);
        }
      }
      if (sample && Array.isArray(sample.quality_reasons) && sample.quality_reasons.length > 0) {
        parts.push(sample.quality_reasons[0]);
      }
      if (sample) {
        parts.push(sample.is_vessel ? "Vessel nearby" : "Vessel-free");
      }
      var totalMonitored = counts && typeof counts.total_harvested === "number" && isFinite(counts.total_harvested)
        ? counts.total_harvested
        : null;
      if (totalMonitored !== null && totalMonitored > 0) {
        parts.push(totalMonitored.toLocaleString() + " windows monitored");
      }
      return parts.join(" · ");
    }

    function renderLatestWhaleBanner(payload) {
      if (!payload || typeof payload !== "object") return;
      var isQuiet = payload.live_ocean_quiet === true || !payload.latest_clean_live;
      var counts = payload.counts || {};
      var totalMonitored = typeof counts.total_harvested === "number" && isFinite(counts.total_harvested)
        ? counts.total_harvested
        : null;

      if (isQuiet) {
        if (els.latestWhaleEyebrowText) {
          els.latestWhaleEyebrowText.textContent = "LIVE OCEAN QUIET ·";
        }
        if (els.latestWhaleAge) {
          els.latestWhaleAge.textContent = "Verified 3D Archive Highlight";
        }
        if (els.latestWhaleHeadline) {
          els.latestWhaleHeadline.textContent = "Live ocean is quiet (no high-confidence whale in last 24h)";
        }
        if (els.latestWhaleSub) {
          var quietParts = ["Highlight: Verified 3D Norway Sperm Whale Choir (6 whales · 4-ch array)"];
          if (totalMonitored !== null && totalMonitored > 0) {
            quietParts.push(totalMonitored.toLocaleString() + " windows monitored");
          }
          els.latestWhaleSub.textContent = quietParts.join(" · ");
        }
        if (els.latestBannerArchiveBtn) {
          els.latestBannerArchiveBtn.className = "latest-btn-primary";
          els.latestBannerArchiveBtn.textContent = "▶ Hear 3D Norway Sperm Whale Choir (Verified)";
        }
        if (els.latestBannerPlayBtn) {
          els.latestBannerPlayBtn.className = "latest-btn-secondary";
          els.latestBannerPlayBtn.textContent = "▶ Listen to Live Hydrophone";
        }
        return;
      }

      var sample = payload.latest_clean_live;
      var confPct = typeof sample.whale_quality_pct === "number" && isFinite(sample.whale_quality_pct)
        ? Math.round(sample.whale_quality_pct)
        : (typeof sample.whale_quality_score === "number" && isFinite(sample.whale_quality_score)
            ? Math.round(sample.whale_quality_score * 100)
            : null);
      if (els.latestWhaleEyebrowText) {
        els.latestWhaleEyebrowText.textContent = "HIGH-CONFIDENCE LIVE WHALE ·";
      }
      if (els.latestWhaleAge) {
        var ageStr = formatLatestAge(sample.age_s, sample.utc_timestamp);
        els.latestWhaleAge.textContent = confPct !== null
          ? (confPct + "% conf · " + ageStr)
          : ageStr;
      }
      if (els.latestWhaleHeadline) {
        els.latestWhaleHeadline.textContent = buildLatestHeadline(sample);
      }
      if (els.latestWhaleSub) {
        var sub = buildLatestSubline(sample, payload.counts);
        if (sub) els.latestWhaleSub.textContent = sub;
      }
      if (els.latestBannerPlayBtn) {
        els.latestBannerPlayBtn.className = "latest-btn-primary";
        els.latestBannerPlayBtn.textContent = "▶ Hear Latest Live Whale";
      }
      if (els.latestBannerArchiveBtn) {
        els.latestBannerArchiveBtn.className = "latest-btn-secondary";
        els.latestBannerArchiveBtn.textContent = "▶ Hear 6 Sperm Whales in 3D (Archive)";
      }
    }

    function dismissLatestBanner() {
      state.latestBannerDismissed = true;
      if (els.latestWhaleBanner) {
        els.latestWhaleBanner.hidden = true;
      }
    }

    async function fetchLatestWhale() {
      try {
        var res = await fetch(LATEST_WHALE_API);
        if (!res.ok) return null;
        var data = await res.json();
        if (!data || data.ok === false) return null;
        state.latestWhale = data;
        renderLatestWhaleBanner(data);
        return data;
      } catch (_) {
        return null;
      }
    }

    async function playLatestLiveWhale() {
      if (state.latestWhaleBusy) return;
      state.latestWhaleBusy = true;
      dismissLatestBanner();
      if (els.latestBannerPlayBtn) {
        els.latestBannerPlayBtn.disabled = true;
      }
      try {
        if (radio.isActive()) {
          radio.stop({ pauseAudio: false });
        }
        setLiveModeState(false);
        state.activeMomentKey = null;

        var info = state.latestWhale || (await fetchLatestWhale());
        var sample = info && (info.latest_clean_live || info.latest_live_clicks);

        if (sample && (sample.replay_api_url || sample.sample_id)) {
          var replayUrl = sample.replay_api_url
            ? (sample.replay_api_url.indexOf("http") === 0 ? sample.replay_api_url : (DETECT_API + sample.replay_api_url))
            : (DATASET_REPLAY_API + encodeURIComponent(sample.sample_id));

          setLivePill("LOADING LATEST WHALE…", "is-loading");
          setStatus("Loading latest clean live whale (" + (sample.station_name || sample.preset || "live") + ")…", "");

          var res = await fetch(replayUrl);
          if (res.ok) {
            var payload = await res.json();
            if (payload && payload.ok !== false) {
              var targetPreset = payload.preset || sample.preset || state.preset;
              state.preset = targetPreset;
              state.offsetS = 0;
              state.latestWhaleSampleId = sample.sample_id || payload.sample_id || null;
              syncPresetUI(targetPreset, 0);
              syncTheaterTabs(targetPreset);
              await applyPayload(payload, { autoplay: true, skipFeedRefresh: true });
              showToast("Playing latest live whale: " + (sample.station_name || targetPreset), "ok");
              return;
            }
          }
        }

        // Graceful fallback to live stream if /dataset/replay is unavailable
        var fallbackPreset = (sample && sample.preset && LIVE_PRESETS[sample.preset])
          ? sample.preset
          : LIVE_FALLBACK_ORDER[0];
        state.latestWhaleSampleId = null;
        showToast("Tuning into live hydrophone stream…", "ok");
        await loadStream(fallbackPreset, 0, { autoplay: true, forceNetwork: true, fresh: true });
      } catch (err) {
        var msg = err && err.message ? err.message : String(err);
        showToast("Latest live whale fallback: " + msg, "error");
        await loadStream(LIVE_FALLBACK_ORDER[0], 0, { autoplay: true, forceNetwork: true, fresh: true });
      } finally {
        state.latestWhaleBusy = false;
        if (els.latestBannerPlayBtn) {
          els.latestBannerPlayBtn.disabled = false;
        }
      }
    }

    if (els.latestBannerClose) {
      els.latestBannerClose.addEventListener("click", function () {
        dismissLatestBanner();
      });
    }

    if (els.latestBannerPlayBtn) {
      els.latestBannerPlayBtn.addEventListener("click", function () {
        playLatestLiveWhale();
      });
    }

    if (els.latestBannerArchiveBtn) {
      els.latestBannerArchiveBtn.addEventListener("click", function () {
        dismissLatestBanner();
        if (state.preset !== DEFAULT_PRESET) {
          selectPreset(DEFAULT_PRESET, 0, { autoplay: true });
        } else {
          engine.play().catch(function () {});
        }
      });
    }

    // ---- Hero CTAs: "((•)) LISTEN: LATEST" & "● GO LIVE" ----
    if (els.listenLatestBtn) {
      els.listenLatestBtn.addEventListener("click", function () {
        if (engine.isPlaying() && state.latestWhaleSampleId) {
          engine.pause();
          return;
        }
        playLatestLiveWhale();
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
          var ok = await loadStream(p, 0, { autoplay: true, forceNetwork: true, fresh: true });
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

    // ---- Hero CTA: "⚡ On-Device ONNX" Zero-Server Inference Toggle ----
    if (els.onnxToggleBtn) {
      els.onnxToggleBtn.addEventListener("click", async function () {
        if (state.onnxBusy) return;
        if (!root.EarOnnxEngine) {
          showToast("On-device ONNX engine failed to load.", "error");
          return;
        }
        if (state.onnxMode) {
          state.onnxMode = false;
          syncOnnxUI();
          showToast("On-Device ONNX disabled — switched back to Modal GPU", "ok");
          return;
        }

        state.onnxBusy = true;
        syncOnnxUI({ btnText: "Loading 10.4 MB ONNX…" });
        showToast("Loading PhaseHunter-Coda v3 (10.4 MB) into browser WASM…", "ok");
        setStatus("Downloading PhaseHunter-Coda v3 ONNX (10.4 MB) for zero-server inference…", "");

        try {
          await root.EarOnnxEngine.ensureLoaded(function (prog) {
            if (!prog) return;
            if (prog.phase === "download" && typeof prog.pct === "number") {
              syncOnnxUI({ btnText: "Loading ONNX… " + prog.pct + "%" });
            } else if (prog.phase === "compile") {
              syncOnnxUI({ btnText: "Compiling WASM…" });
            }
          });

          state.onnxMode = true;
          state.onnxBusy = false;
          syncOnnxUI();

          if (state.data && state.data.audio_wav_b64) {
            setStatus("⚡ Running PhaseHunter-Coda v3 ONNX locally on current clip…", "");
            var rescored = await root.EarOnnxEngine.rescoreLoadedAudio(state.data.audio_wav_b64, state.data);
            await applyPayload(rescored, { skipEngineLoad: true, skipFeedRefresh: true });
            showToast("⚡ On-Device ONNX active · " + Math.round(rescored.inference_ms) + " ms · 0 ms server", "ok");
          } else {
            showToast("⚡ On-Device ONNX ready — 0 ms server inference active", "ok");
          }
        } catch (err) {
          state.onnxMode = false;
          state.onnxBusy = false;
          syncOnnxUI();
          var msg = err && err.message ? err.message : String(err);
          setStatus("On-Device ONNX error: " + msg, "error");
          showToast("On-Device ONNX failed: " + msg, "error");
        }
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

    if (els.feedConfSlider) {
      els.feedConfSlider.addEventListener("input", function () {
        state.feedMinConf = Math.max(0, Math.min(95, Number(els.feedConfSlider.value) || 0));
        renderFeed();
      });
    }

    if (els.feedConfPresets) {
      els.feedConfPresets.addEventListener("click", function (ev) {
        var btn = ev.target && ev.target.closest(".eop-conf-preset");
        if (!btn) return;
        var val = Math.max(0, Math.min(95, Number(btn.getAttribute("data-conf")) || 0));
        state.feedMinConf = val;
        if (els.feedConfSlider) els.feedConfSlider.value = String(val);
        renderFeed();
      });
    }

    if (els.prCurveCanvas) {
      els.prCurveCanvas.addEventListener("click", function (ev) {
        var rect = els.prCurveCanvas.getBoundingClientRect();
        if (!rect.width) return;
        var padL = 10;
        var padR = 8;
        var relX = ((ev.clientX - rect.left) - padL) / Math.max(1, rect.width - padL - padR);
        var targetRec = Math.max(0, Math.min(1, relX));
        var curve = getActivePrCurve();
        var best = curve[0];
        var bestDist = Infinity;
        for (var i = 0; i < curve.length; i++) {
          var d = Math.abs((Number(curve[i].recall) || 0) - targetRec);
          if (d < bestDist) {
            bestDist = d;
            best = curve[i];
          }
        }
        if (best) {
          var pct = Math.max(0, Math.min(95, Math.round((Number(best.threshold) * 100) / 5) * 5));
          state.feedMinConf = pct;
          if (els.feedConfSlider) els.feedConfSlider.value = String(pct);
          renderFeed();
        }
      });
    }

    // Draw initial PR curve & metrics before /feed resolves
    updatePrPanel();

    // ---- Open ML Dataset — Ever-Growing Live Stats & Copy Snippet ----
    async function refreshDatasetStats() {
      try {
        var res = await fetch(DATASET_API);
        if (!res.ok) return;
        var d = await res.json();
        if (!d || typeof d !== "object") return;

        var nSamples = typeof d.n_samples === "number" && isFinite(d.n_samples) ? d.n_samples : null;
        var totalDur = typeof d.total_duration_s === "number" && isFinite(d.total_duration_s) ? d.total_duration_s : null;
        var totalClicks = typeof d.total_clicks === "number" && isFinite(d.total_clicks) ? d.total_clicks : null;
        var total3d = typeof d.total_3d_clicks === "number" && isFinite(d.total_3d_clicks) ? d.total_3d_clicks : null;
        var totalSofar = typeof d.total_sofar_calls === "number" && isFinite(d.total_sofar_calls) ? d.total_sofar_calls : null;

        if (els.dsSamples && nSamples !== null) {
          els.dsSamples.textContent = nSamples.toLocaleString() + (nSamples === 1 ? " clip" : " clips");
        }
        if (els.dsDuration && totalDur !== null) {
          els.dsDuration.textContent = totalDur.toFixed(1) + " s";
        }
        if (els.dsClicks && totalClicks !== null) {
          els.dsClicks.textContent = totalClicks.toLocaleString() + (total3d !== null ? (" · " + total3d.toLocaleString() + " 3D") : "");
        }
        if (els.dsSofar && totalSofar !== null) {
          els.dsSofar.textContent = totalSofar.toLocaleString() + (totalSofar === 1 ? " call" : " calls");
        }
      } catch (_) {
        // Graceful silent fallback if offline
      }
    }

    if (els.dsCopyBtn) {
      els.dsCopyBtn.addEventListener("click", function () {
        var snippet = els.dsCodeBlock
          ? (els.dsCodeBlock.textContent || "").trim()
          : 'from datasets import load_dataset\nds = load_dataset("crimeacs/ear-of-poseidon", split="train")\n# Streams 48 kHz audio + 3D azimuth/elevation + 10-120 Hz SOFAR + click/coda labels';
        var onCopied = function () {
          showToast("Copied Python load_dataset() snippet!", "ok");
        };
        var fallbackCopy = function () {
          try {
            var ta = document.createElement("textarea");
            ta.value = snippet;
            ta.setAttribute("readonly", "");
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            document.body.removeChild(ta);
            onCopied();
          } catch (_) {
            showToast("Copy failed — select code block manually", "error");
          }
        };
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          navigator.clipboard.writeText(snippet).then(onCopied).catch(fallbackCopy);
        } else {
          fallbackCopy();
        }
      });
    }

    // ---- Wire Cockpit View Switcher, Theater Tabs, Inspector Drawer, Telemetry Chips & Share Permalink ----
    if (els.viewSwitch) {
      els.viewSwitch.addEventListener("click", function (ev) {
        var btn = ev.target && ev.target.closest(".vbtn[data-view]");
        if (!btn) return;
        setViewMode(btn.getAttribute("data-view"));
      });
    }

    if (els.theaterTabs) {
      els.theaterTabs.addEventListener("click", function (ev) {
        var tab = ev.target && ev.target.closest(".ttab[data-theater]");
        if (!tab) return;
        var theater = tab.getAttribute("data-theater");
        var targetPreset = THEATER_DEFAULT_PRESET[theater];
        if (targetPreset) {
          selectPreset(targetPreset, 0);
        }
        if (oceanMap && typeof oceanMap.flyToTheater === "function" && theater) {
          oceanMap.flyToTheater(theater);
        }
      });
    }

    if (els.drawerToggleBtn) {
      els.drawerToggleBtn.addEventListener("click", function () {
        setDrawerOpen(!state.drawerOpen);
      });
    }

    if (els.drawerCloseBtn) {
      els.drawerCloseBtn.addEventListener("click", function () {
        setDrawerOpen(false);
      });
    }

    if (els.inspectorTabs) {
      els.inspectorTabs.addEventListener("click", function (ev) {
        var btn = ev.target && ev.target.closest(".dtab[data-tab]");
        if (!btn) return;
        setDrawerTab(btn.getAttribute("data-tab"));
      });
    }

    if (els.colChipDepth) {
      els.colChipDepth.addEventListener("click", function () {
        setDrawerOpen(true, "dataset");
      });
    }
    if (els.colChipSignal) {
      els.colChipSignal.addEventListener("click", function () {
        setDrawerOpen(true, "whales");
      });
    }
    if (els.colChipMeaning) {
      els.colChipMeaning.addEventListener("click", function () {
        setDrawerOpen(true, "decoder");
      });
    }
    if (els.colChipSofar) {
      els.colChipSofar.addEventListener("click", function () {
        setDrawerOpen(true, "decoder");
      });
    }
    if (els.colChipSong) {
      els.colChipSong.addEventListener("click", function () {
        setDrawerOpen(true, "decoder");
      });
    }

    if (els.columnStationTitle) {
      els.columnStationTitle.style.cursor = "pointer";
      els.columnStationTitle.title = "Double-click or press C to copy shareable permalink";
      els.columnStationTitle.addEventListener("dblclick", function () {
        copySharePermalink();
      });
    }

    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && state.drawerOpen) {
        setDrawerOpen(false);
        return;
      }
      if ((ev.key === "c" || ev.key === "C") && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        var tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : "";
        if (tag === "input" || tag === "textarea" || tag === "select" || (ev.target && ev.target.isContentEditable)) {
          return;
        }
        copySharePermalink();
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
        var targetPreset = els.preset ? els.preset.value : state.preset;
        var off = els.offset ? Number(els.offset.value) || 0 : 0;
        loadStream(targetPreset, off, { autoplay: false, forceNetwork: Boolean(LIVE_PRESETS[targetPreset]) });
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
      if (cb) {
        cb.addEventListener("change", function () {
          if (cb.parentElement && cb.parentElement.classList) {
            cb.parentElement.classList.toggle("is-active", Boolean(cb.checked));
          }
          syncLayerToggles();
        });
      }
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
        var vol = Number(els.volumeSlider.value);
        engine.setVolume(vol);
        if (state.sofarAudioEl) {
          state.sofarAudioEl.volume = Math.max(0, Math.min(1, isFinite(vol) ? vol : 0.85));
        }
        if (state.songAudioEl) {
          state.songAudioEl.volume = Math.max(0, Math.min(1, isFinite(vol) ? vol : 0.85));
        }
      });
    }

    // ---- Wire Humpback & Orca Song Band Isolate Ear & Canvas Seek ----
    if (els.songPlayBtn) {
      els.songPlayBtn.addEventListener("click", function () {
        toggleSongAudio();
      });
    }

    if (els.songCanvas) {
      els.songCanvas.addEventListener("click", function (ev) {
        var rect = els.songCanvas.getBoundingClientRect();
        if (!rect.width) return;
        var frac = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
        var tS = frac * (state.durationS > 0 ? state.durationS : 6.0);
        engine.seek(tS);
        syncPlayhead(tS);
      });
    }

    // ---- Wire SOFAR Infrasound 10× Ear & Canvas Seek ----
    if (els.sofarPlayBtn) {
      els.sofarPlayBtn.addEventListener("click", function () {
        toggleSofarAudio();
      });
    }

    if (els.sofarCanvas) {
      els.sofarCanvas.addEventListener("click", function (ev) {
        var rect = els.sofarCanvas.getBoundingClientRect();
        if (!rect.width) return;
        var frac = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
        var tS = frac * (state.durationS > 0 ? state.durationS : 6.0);
        engine.seek(tS);
        syncPlayhead(tS);
      });
    }

    root.addEventListener("resize", function () {
      renderSongCanvas(state.songPlayheadS);
      renderSofarCanvas(state.sofarPlayheadS);
    });

    // ---- Wire Drag-and-Drop WAV/FLAC Upload (Zero-Server ONNX when active, else Modal POST /detect_upload) ----
    if (els.dropzone && els.fileInput) {
      var defaultDropHtml = "<strong>Drop hydrophone audio here</strong> or click to browse (WAV / FLAC / OGG)";
      var dragDepth = 0;

      async function handleLocalAudioFile(file) {
        if (!file) return;
        if (radio.isActive()) radio.stop({ pauseAudio: false });
        setLiveModeState(false);

        if (state.onnxMode && root.EarOnnxEngine) {
          setLivePill("⚡ ON-DEVICE ONNX", "is-upload");
          setStatus("⚡ Analyzing " + file.name + " 100% locally in browser (zero upload)…", "");
          if (els.dropzoneLabel) {
            els.dropzoneLabel.textContent = "⚡ Running On-Device ONNX on " + file.name + "…";
          }
          try {
            var localData = await root.EarOnnxEngine.analyzeAudioFile(file, function (prog) {
              if (prog && prog.message && els.dropzoneLabel) {
                els.dropzoneLabel.textContent = "⚡ " + prog.message;
              }
            });
            if (els.dropzoneLabel) els.dropzoneLabel.innerHTML = defaultDropHtml;
            state.activeMomentKey = null;
            await applyPayload(localData, { autoplay: false, skipFeedRefresh: true });
            showToast(
              "⚡ On-Device ONNX: " + file.name + " (" + state.codas.length + " codas · " + Math.round(localData.inference_ms) + " ms · 0 ms server)",
              "ok"
            );
          } catch (err) {
            if (els.dropzoneLabel) els.dropzoneLabel.innerHTML = defaultDropHtml;
            setLivePill("ONNX ERROR", "is-error");
            var errMsg = err && err.message ? err.message : String(err);
            setStatus("On-Device ONNX error: " + errMsg, "error");
            showToast("Local ONNX decode/inference failed: " + errMsg, "error");
          }
          return;
        }

        setLivePill("UPLOADING…", "is-upload");
        setStatus("Uploading " + file.name + " to PhaseHunter-Coda GPU…", "");
        if (els.dropzoneLabel) {
          els.dropzoneLabel.textContent = "Uploading " + file.name + "…";
        }
        try {
          var data = await root.uploadAudioFile(file, UPLOAD_API, {
            onProgress: function (pct) {
              setStatus("Uploading audio: " + pct + "%…", "");
              if (els.dropzoneLabel) {
                els.dropzoneLabel.textContent = "Uploading… " + pct + "%";
              }
            }
          });
          if (els.dropzoneLabel) els.dropzoneLabel.innerHTML = defaultDropHtml;
          data.is_upload = true;
          data.mode = "UPLOAD";
          data.filename = data.filename || file.name;
          data.source_label = data.source_label || file.name;
          state.activeMomentKey = null;
          await applyPayload(data, { autoplay: false, skipFeedRefresh: true });
          showToast("Analyzed " + file.name + " (" + state.codas.length + " codas)", "ok");
        } catch (err2) {
          if (els.dropzoneLabel) els.dropzoneLabel.innerHTML = defaultDropHtml;
          setLivePill("UPLOAD ERROR", "is-error");
          var msg2 = err2 && err2.message ? err2.message : String(err2);
          setStatus("Upload error: " + msg2, "error");
          showToast("Upload failed: " + msg2, "error");
        }
      }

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
      els.dropzone.addEventListener("dragenter", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        dragDepth++;
        els.dropzone.classList.add("is-dragover");
      });
      els.dropzone.addEventListener("dragover", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.dataTransfer) ev.dataTransfer.dropEffect = "copy";
      });
      els.dropzone.addEventListener("dragleave", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) els.dropzone.classList.remove("is-dragover");
      });
      els.dropzone.addEventListener("drop", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        dragDepth = 0;
        els.dropzone.classList.remove("is-dragover");
        var file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
        if (file) handleLocalAudioFile(file);
      });
      els.fileInput.addEventListener("change", function (ev) {
        var file = ev.target && ev.target.files && ev.target.files[0];
        if (file) handleLocalAudioFile(file);
        ev.target.value = "";
      });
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
    setDrawerTab("detections");
    fetchFeed({ silent: false });
    refreshDatasetStats();

    var hasExplicitPreset = Boolean(params.preset && els.preset && els.preset.querySelector('option[value="' + params.preset + '"]'));
    if (hasExplicitPreset) {
      syncTheaterTabs(bootPreset);
      if (oceanMap && typeof oceanMap.setActivePreset === "function") {
        oceanMap.setActivePreset(bootPreset, null);
      }
      fetchLatestWhale();
      loadStream(bootPreset, bootOffset, { autoplay: false }).then(function () {
        if (params.radio === true) {
          radio.start(state.offsetS, { useLoaded: true }).catch(function () {});
        }
      });
    } else {
      // Default visitor journey: open directly on the last caught high-confidence live whale!
      setLivePill("MONITORING LIVE · 9", "is-live");
      setStatus("Loading latest high-confidence whale detection…", "");
      fetchLatestWhale().then(async function (info) {
        var sample = info && info.latest_clean_live;
        if (sample && !info.live_ocean_quiet && (sample.replay_api_url || sample.sample_id)) {
          try {
            var replayUrl = sample.replay_api_url
              ? (sample.replay_api_url.indexOf("http") === 0 ? sample.replay_api_url : (DETECT_API + sample.replay_api_url))
              : (DATASET_REPLAY_API + encodeURIComponent(sample.sample_id));
            var res = await fetch(replayUrl);
            if (res.ok) {
              var payload = await res.json();
              if (payload && payload.ok !== false) {
                var targetPreset = payload.preset || sample.preset || DEFAULT_PRESET;
                state.preset = targetPreset;
                state.offsetS = 0;
                state.latestWhaleSampleId = sample.sample_id || payload.sample_id || null;
                syncPresetUI(targetPreset, 0);
                syncTheaterTabs(targetPreset);
                if (oceanMap && typeof oceanMap.setActivePreset === "function") {
                  oceanMap.setActivePreset(targetPreset, payload);
                }
                await applyPayload(payload, { autoplay: false, skipFeedRefresh: true });
                var pctTxt = typeof sample.whale_quality_pct === "number" ? (sample.whale_quality_pct + "% conf") : "high conf";
                var ageTxt = formatAgeLabel(sample.age_s, sample.utc_timestamp);
                setLivePill("MONITORING LIVE · 9", "is-live");
                setStatus("Latest caught whale (" + pctTxt + " · " + ageTxt + ") — press ▶ LISTEN or open WHALE LIBRARY", "ok");
                scheduleBackgroundPrefetch();
                return;
              }
            }
          } catch (_) {
            // Fall through cleanly to instant CDN boot_s09.json
          }
        }
        syncTheaterTabs(bootPreset);
        if (oceanMap && typeof oceanMap.setActivePreset === "function") {
          oceanMap.setActivePreset(bootPreset, null);
        }
        await loadStream(bootPreset, bootOffset, { autoplay: false });
        setLivePill("MONITORING LIVE · 9", "is-live");
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window);
