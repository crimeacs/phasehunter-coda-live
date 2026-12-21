/* PhaseHunter-Coda Live — Bathymetric Station HUD Module
 * Vanilla ES2019, zero build step, zero external CDNs, safe DOM/SVG construction.
 * Exposes window.WhaleUI.HUD
 */
(function (root) {
  "use strict";

  var SVG_NS = "http://www.w3.org/2000/svg";
  var CLOCK_TIMERS = typeof WeakMap === "function" ? new WeakMap() : null;

  var COLORS = {
    cyan: "#22d3ee",
    aqua: "#5eead4",
    emerald: "#34d399",
    violet: "#a78bfa",
    amber: "#fbbf24",
    rose: "#fb7185",
    slate: "#7c93ad",
    textPrimary: "#ecf5ff",
    textSecondary: "#b6cee4",
    textMuted: "#84a2be",
    grid: "rgba(56, 189, 248, 0.16)",
    track: "rgba(148, 163, 184, 0.2)"
  };

  /* Verified station catalog — zero fabricated coordinates or depths.
   * Sources:
   *  - /tmp/phasehunter-coda/live_demo/modal_live_api.py
   *  - /tmp/phasehunter-coda/data_scout/archive_report.md
   *  - /tmp/phasehunter-coda/hunt/coda_candidates.json
   */
  var STATIONS = {
    mbari_2022_whales: {
      id: "mbari_2022_whales",
      mode: "ARCHIVE",
      modeClass: "is-archive",
      title: "MBARI MARS 256 kHz",
      shortTitle: "MBARI MARS · 2022-11-30 21:14Z",
      subtitle: "Confirmed 3-whale encounter (2022-11-30 21:14Z)",
      region: "Monterey Canyon (MBARI MARS)",
      depthM: null,
      depthLabel: "Monterey Canyon seafloor (MBARI MARS)",
      contour: "canyon",
      sampleRateHz: 256000,
      defaultOffsetS: 0,
      filename: "MARS_20221130_211455.wav",
      candidateId: "MARS_CAND_01",
      dataOffsetBytes: 344,
      localizationMode: "proxy",
      localizationLabel: "Omnidirectional Range Proxy",
      license: "CC-BY-4.0",
      sourceNote: "Oestreich et al. (2024) confirmed 3-whale day · 21:20Z peak bin",
      defaultMoments: [
        {
          key: "mars_cand_01_0",
          label: "0.0s",
          offset_s: 0.0,
          coda_start_s: 1.023,
          coda_end_s: 1.461,
          n_clicks: 25,
          p_coda_start: 1.0,
          multi_whale_hint: true,
          filename: "MARS_20221130_211455.wav",
          candidate_id: "MARS_CAND_01"
        },
        {
          key: "mars_cand_01_4_5",
          label: "4.5s",
          offset_s: 4.5,
          coda_start_s: 5.633,
          coda_end_s: 6.133,
          n_clicks: 36,
          p_coda_start: 1.0,
          multi_whale_hint: true,
          filename: "MARS_20221130_211455.wav",
          candidate_id: "MARS_CAND_01"
        },
        {
          key: "mars_cand_01_7_5",
          label: "7.5s",
          offset_s: 7.5,
          coda_start_s: 7.676,
          coda_end_s: 10.013,
          n_clicks: 58,
          p_coda_start: 0.9997,
          multi_whale_hint: true,
          filename: "MARS_20221130_211455.wav",
          candidate_id: "MARS_CAND_01"
        },
        {
          key: "mars_cand_01_10_5",
          label: "10.5s",
          offset_s: 10.5,
          coda_start_s: 10.707,
          coda_end_s: 13.355,
          n_clicks: 56,
          p_coda_start: 0.9998,
          multi_whale_hint: true,
          filename: "MARS_20221130_211455.wav",
          candidate_id: "MARS_CAND_01"
        },
        {
          key: "mars_cand_01_15",
          label: "15.0s",
          offset_s: 15.0,
          coda_start_s: 15.034,
          coda_end_s: 17.23,
          n_clicks: 30,
          p_coda_start: 0.9999,
          multi_whale_hint: true,
          filename: "MARS_20221130_211455.wav",
          candidate_id: "MARS_CAND_01"
        }
      ]
    },
    mbari_2025_discovery: {
      id: "mbari_2025_discovery",
      mode: "ARCHIVE",
      modeClass: "is-archive",
      title: "MBARI MARS 256 kHz",
      shortTitle: "MBARI MARS · 2025-12-01",
      subtitle: "Unseen 2025 discovery candidate (2025-12-01)",
      region: "Monterey Canyon (MBARI MARS)",
      depthM: null,
      depthLabel: "Monterey Canyon seafloor (MBARI MARS)",
      contour: "canyon",
      sampleRateHz: 256000,
      defaultOffsetS: 120,
      filename: "MARS_20251201_000501.wav",
      candidateId: null,
      dataOffsetBytes: 314,
      localizationMode: "proxy",
      localizationLabel: "Omnidirectional Range Proxy",
      license: "CC-BY-4.0",
      sourceNote: "Post-2022 unseen slice; note MARS_CAND_09 (147s) is a different file (MARS_20251201_123000.wav)",
      defaultMoments: []
    },
    mbari_2022_quiet: {
      id: "mbari_2022_quiet",
      mode: "ARCHIVE",
      modeClass: "is-archive",
      title: "MBARI MARS 256 kHz",
      shortTitle: "MBARI MARS · Quiet Control",
      subtitle: "Quiet ocean negative control (2022-05-24)",
      region: "Monterey Canyon (MBARI MARS)",
      depthM: null,
      depthLabel: "Monterey Canyon seafloor (MBARI MARS)",
      contour: "canyon",
      sampleRateHz: 256000,
      defaultOffsetS: 60,
      filename: "MARS_20220524_120507.wav",
      candidateId: null,
      dataOffsetBytes: 344,
      localizationMode: "proxy",
      localizationLabel: "Omnidirectional Range Proxy",
      license: "CC-BY-4.0",
      sourceNote: "Manually audited absent date (yn_audit=0); ocean noise control",
      defaultMoments: []
    },
    ooi_axial_obs_live: {
      id: "ooi_axial_obs_live",
      mode: "LIVE",
      modeClass: "is-live",
      title: "OO.AXBA1 Axial Base 3C OBS · 200 Hz",
      shortTitle: "OO.AXBA1 · 3C OBS 200 Hz",
      subtitle: "OO.AXBA1 Axial Base 3C OBS · 2,608 m · EarthScope Live · 200 Hz · Jurkevics 3C Polarization",
      region: "Axial Seamount Base (OO.AXBA1 · EarthScope Live)",
      refDes: "OO.AXBA1..HHZ/HH1/HH2",
      depthM: 2608,
      depthLabel: "2,608 m seafloor",
      contour: "seamount",
      sampleRateHz: 200,
      defaultOffsetS: null,
      filename: "OO.AXBA1 · 200 Hz 3C OBS",
      candidateId: null,
      dataOffsetBytes: null,
      localizationMode: "obs_3c_polarization",
      localizationLabel: "3C OBS POLARIZATION · 200 HZ",
      license: "NSF/OOI · EarthScope open",
      sourceNote: "OO.AXBA1 Axial Base 3C OBS · 2,608 m · EarthScope Live · 200 Hz · Jurkevics 3C Polarization",
      defaultMoments: []
    },
    ooi_axial_live: {
      id: "ooi_axial_live",
      mode: "LIVE",
      modeClass: "is-live",
      title: "LIVE OOI Axial Seamount 64 kHz",
      shortTitle: "OOI Axial · HYDBBA302",
      subtitle: "Seafloor cabled hydrophone (RS03AXBS/LJ03A/HYDBBA302)",
      region: "Axial Seamount (NSF/OOI RCA)",
      refDes: "RS03AXBS/LJ03A/HYDBBA302",
      depthM: 2608,
      depthLabel: "2,608 m seafloor",
      contour: "seamount",
      sampleRateHz: 64000,
      defaultOffsetS: null,
      filename: "RS03AXBS/LJ03A/HYDBBA302",
      candidateId: null,
      dataOffsetBytes: null,
      localizationMode: "proxy",
      localizationLabel: "Omnidirectional Range Proxy",
      license: "NSF/OOI open (cite ref des)",
      sourceNote: "64 kHz STEIM2 MiniSEED live stream · paired OBS OO.AXBA1 at 1,415.5 m",
      defaultMoments: []
    },
    ooi_slope_live: {
      id: "ooi_slope_live",
      mode: "LIVE",
      modeClass: "is-live",
      title: "LIVE OOI Oregon Slope Base 64 kHz",
      shortTitle: "OOI Slope Base · HYDBBA102",
      subtitle: "Seafloor cabled hydrophone (RS01SLBS/LJ01A/HYDBBA102)",
      region: "Oregon Slope Base (NSF/OOI RCA)",
      refDes: "RS01SLBS/LJ01A/HYDBBA102",
      depthM: 2908,
      depthLabel: "2,908 m seafloor",
      contour: "slope",
      sampleRateHz: 64000,
      defaultOffsetS: null,
      filename: "RS01SLBS/LJ01A/HYDBBA102",
      candidateId: null,
      dataOffsetBytes: null,
      localizationMode: "proxy",
      localizationLabel: "Omnidirectional Range Proxy",
      license: "NSF/OOI open (cite ref des)",
      sourceNote: "64 kHz STEIM2 MiniSEED live stream · paired OBS OO.HYSB1 at 1,342.3 m",
      defaultMoments: []
    },
    orcasound_lab_live: {
      id: "orcasound_lab_live",
      mode: "LIVE",
      modeClass: "is-live",
      title: "LIVE Orcasound Lab — Salish Sea",
      shortTitle: "Orcasound Lab · Haro Strait",
      subtitle: "Live coastal hydrophone (San Juan Island, WA · ~12 m)",
      region: "Salish Sea, WA (Orcasound Live)",
      depthM: 12,
      depthLabel: "~12 m coastal (Haro Strait)",
      contour: "slope",
      sampleRateHz: 48000,
      defaultOffsetS: null,
      filename: "rpi_orcasound_lab",
      candidateId: null,
      dataOffsetBytes: null,
      localizationMode: "proxy",
      localizationLabel: "Omnidirectional Live",
      license: "CC BY-NC-SA 4.0 / Orcasound",
      sourceNote: "Live 48 kHz HLS hydrophone stream from Haro Strait, San Juan Island, WA",
      defaultMoments: []
    },
    orcasound_bush_point_live: {
      id: "orcasound_bush_point_live",
      mode: "LIVE",
      modeClass: "is-live",
      title: "LIVE Bush Point — Puget Sound",
      shortTitle: "Orcasound · Bush Point",
      subtitle: "Live coastal hydrophone (Admiralty Inlet, WA · ~15 m)",
      region: "Salish Sea, WA (Orcasound Live)",
      depthM: 15,
      depthLabel: "~15 m coastal (Admiralty Inlet)",
      contour: "slope",
      sampleRateHz: 48000,
      defaultOffsetS: null,
      filename: "rpi_bush_point",
      candidateId: null,
      dataOffsetBytes: null,
      localizationMode: "proxy",
      localizationLabel: "Omnidirectional Live",
      license: "CC BY-NC-SA 4.0 / Orcasound",
      sourceNote: "Live 48 kHz HLS hydrophone stream from Admiralty Inlet, Puget Sound, WA",
      defaultMoments: []
    },
    orcasound_port_townsend_live: {
      id: "orcasound_port_townsend_live",
      mode: "LIVE",
      modeClass: "is-live",
      title: "LIVE Port Townsend — WA",
      shortTitle: "Orcasound · Port Townsend",
      subtitle: "Live coastal hydrophone (Marine Science Center, WA · ~10 m)",
      region: "Salish Sea, WA (Orcasound Live)",
      depthM: 10,
      depthLabel: "~10 m coastal (Port Townsend)",
      contour: "slope",
      sampleRateHz: 48000,
      defaultOffsetS: null,
      filename: "rpi_port_townsend",
      candidateId: null,
      dataOffsetBytes: null,
      localizationMode: "proxy",
      localizationLabel: "Omnidirectional Live",
      license: "CC BY-NC-SA 4.0 / Orcasound",
      sourceNote: "Live 48 kHz HLS hydrophone stream from Port Townsend Marine Science Center, WA",
      defaultMoments: []
    },
    s09_norway_3d: {
      id: "s09_norway_3d",
      mode: "ARCHIVE",
      modeClass: "is-archive",
      title: "S09 WhaleSonic 100 kHz",
      shortTitle: "Norway 3D Array · Rec-A",
      subtitle: "4-ch tetrahedral 3D array (2023-12-29)",
      region: "Norway (S09 WhaleSonic Rec-A, 0.50 m tetrahedral array)",
      depthM: null,
      depthLabel: "Norway (S09 WhaleSonic Rec-A, 0.50 m tetra)",
      contour: "array",
      sampleRateHz: 100000,
      defaultOffsetS: null,
      filename: "2023-12-29--17-12-53--01-55-12.hdf5",
      candidateId: null,
      dataOffsetBytes: null,
      localizationMode: "3d_array",
      localizationLabel: "3D Tetrahedral Array",
      license: "CC-BY-4.0",
      sourceNote: "ETH WhaleSonic 4-ch tetrahedral buoy array (Tetra-A, B, C, Top)",
      defaultMoments: []
    },
    upload: {
      id: "upload",
      mode: "UPLOAD",
      modeClass: "is-upload",
      title: "Custom Audio Upload",
      shortTitle: "Upload · POST /detect_upload",
      subtitle: "User-supplied hydrophone audio file",
      region: "User-supplied audio (POST /detect_upload)",
      depthM: null,
      depthLabel: "Depth / site unspecified",
      contour: "generic",
      sampleRateHz: null,
      defaultOffsetS: null,
      filename: "POST /detect_upload",
      candidateId: null,
      dataOffsetBytes: null,
      localizationMode: "proxy",
      localizationLabel: "Omnidirectional Range Proxy",
      license: "User-supplied",
      sourceNote: "Accepts WAV/FLAC/OGG audio analyzed via POST /detect_upload",
      defaultMoments: []
    }
  };

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var v = attrs[k];
        if (v !== null && v !== undefined) {
          node.setAttribute(k, String(v));
        }
      }
    }
    if (text !== null && text !== undefined) {
      node.textContent = String(text);
    }
    return node;
  }

  function svgEl(tag, attrs, text) {
    var node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var v = attrs[k];
        if (v !== null && v !== undefined) {
          node.setAttribute(k, String(v));
        }
      }
    }
    if (text !== null && text !== undefined) {
      node.textContent = String(text);
    }
    return node;
  }

  function clearNode(node) {
    if (!node) return;
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function clamp(num, lo, hi) {
    if (num < lo) return lo;
    if (num > hi) return hi;
    return num;
  }

  function isFiniteNum(v) {
    return typeof v === "number" && isFinite(v);
  }

  function toFiniteNum(v) {
    if (typeof v === "number" && isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "") {
      var n = Number(v);
      if (isFinite(n)) return n;
    }
    return null;
  }

  function truncate(str, maxLen) {
    var s = str === null || str === undefined ? "" : String(str);
    if (s.length <= maxLen) return s;
    return s.slice(0, Math.max(0, maxLen - 1)) + "\u2026";
  }

  function formatHz(sr) {
    if (!isFiniteNum(sr) || sr <= 0) return "\u2014";
    if (sr >= 1000) {
      var khz = sr / 1000;
      return (khz % 1 === 0 ? khz.toFixed(0) : khz.toFixed(1)) + " kHz";
    }
    return Math.round(sr) + " Hz";
  }

  function formatNyquist(sr) {
    if (!isFiniteNum(sr) || sr <= 0) return "\u2014";
    return formatHz(sr / 2);
  }

  function formatDepth(depthM) {
    if (!isFiniteNum(depthM) || depthM < 0) return null;
    return Math.round(depthM).toLocaleString("en-US") + " m";
  }

  function extractFilename(info) {
    if (!info) return null;
    if (info.filename) return String(info.filename);
    if (info.source_filename) return String(info.source_filename);
    if (info.source_label) return String(info.source_label);
    if (info.source) return String(info.source);
    return null;
  }

  function getStation(presetOrInfo) {
    if (typeof presetOrInfo === "string") {
      if (Object.prototype.hasOwnProperty.call(STATIONS, presetOrInfo)) {
        return STATIONS[presetOrInfo];
      }
      var low = presetOrInfo.toLowerCase();
      if (low.indexOf("axba1") !== -1 || low.indexOf("axial_obs") !== -1 || low.indexOf("3c_obs") !== -1 || low.indexOf("obs_3c") !== -1) {
        return STATIONS.ooi_axial_obs_live;
      }
      if (low.indexOf("hydbba302") !== -1 || low.indexOf("axial") !== -1) return STATIONS.ooi_axial_live;
      if (low.indexOf("hydbba102") !== -1 || low.indexOf("slope") !== -1) return STATIONS.ooi_slope_live;
      if (low.indexOf("whalesonic") !== -1 || low.indexOf("s09") !== -1 || low.indexOf("norway") !== -1) {
        return STATIONS.s09_norway_3d;
      }
      if (low.indexOf("20221130_211455") !== -1) return STATIONS.mbari_2022_whales;
      if (low.indexOf("20251201_000501") !== -1) return STATIONS.mbari_2025_discovery;
      if (low.indexOf("20220524") !== -1) return STATIONS.mbari_2022_quiet;
      if (low.indexOf("upload") !== -1) return STATIONS.upload;
      return {
        id: presetOrInfo,
        mode: "ARCHIVE",
        modeClass: "is-archive",
        title: presetOrInfo,
        shortTitle: truncate(presetOrInfo, 32),
        subtitle: "Custom acoustic source",
        region: "Unspecified observatory",
        depthM: null,
        depthLabel: "Depth / site unspecified",
        contour: "generic",
        sampleRateHz: null,
        defaultOffsetS: null,
        filename: presetOrInfo,
        candidateId: null,
        dataOffsetBytes: null,
        localizationMode: "proxy",
        localizationLabel: "Omnidirectional Range Proxy",
        license: "Unspecified",
        sourceNote: "",
        defaultMoments: []
      };
    }

    var obj = presetOrInfo && typeof presetOrInfo === "object" ? presetOrInfo : {};
    var key = obj.preset || obj.id || "";
    var base = null;
    if (key && Object.prototype.hasOwnProperty.call(STATIONS, key)) {
      base = STATIONS[key];
    } else if (obj.source_label || obj.title || obj.filename) {
      var probe = String(obj.source_label || obj.filename || obj.title);
      if (obj.is_upload || obj.upload || String(obj.mode || "").toUpperCase() === "UPLOAD") {
        base = STATIONS.upload;
      } else {
        var matched = getStation(probe);
        if (Object.prototype.hasOwnProperty.call(STATIONS, matched.id)) {
          base = matched;
        }
      }
    }

    if (!base) {
      base = obj.is_upload ? STATIONS.upload : {
        id: key || "custom",
        mode: "ARCHIVE",
        modeClass: "is-archive",
        title: obj.title || obj.source_label || "Hydrophone Stream",
        shortTitle: truncate(obj.title || obj.source_label || "Hydrophone Stream", 32),
        subtitle: "",
        region: obj.region || "Unspecified site",
        depthM: null,
        depthLabel: "Depth / site unspecified",
        contour: "generic",
        sampleRateHz: null,
        defaultOffsetS: null,
        filename: extractFilename(obj) || "Custom stream",
        candidateId: null,
        dataOffsetBytes: null,
        localizationMode: "proxy",
        localizationLabel: "Omnidirectional Range Proxy",
        license: obj.license || "Unspecified",
        sourceNote: "",
        defaultMoments: []
      };
    }

    var sr = toFiniteNum(obj.sample_rate_hz);
    if (sr === null) sr = toFiniteNum(obj.sampleRateHz);
    if (sr === null) sr = base.sampleRateHz;

    var depthM = toFiniteNum(obj.depth_m);
    if (depthM === null) depthM = toFiniteNum(obj.depthM);
    if (depthM === null) depthM = base.depthM;

    var modeRaw = obj.mode || obj.stream_mode || (obj.is_live ? "LIVE" : null) || base.mode;
    var modeUpper = String(modeRaw).toUpperCase();
    if (modeUpper !== "LIVE" && modeUpper !== "UPLOAD") modeUpper = "ARCHIVE";

    var loc = getLocalizationInfo(obj, base);
    var srcLabel = obj.source_label || obj.filename || base.filename;
    var title = obj.station_title || base.title;
    if (base.id === "upload" && obj.filename) {
      title = "Upload · " + truncate(obj.filename, 28);
    }

    return {
      id: obj.preset || base.id,
      mode: modeUpper,
      modeClass: modeUpper === "LIVE" ? "is-live" : (modeUpper === "UPLOAD" ? "is-upload" : "is-archive"),
      title: title,
      shortTitle: base.shortTitle,
      subtitle: obj.subtitle || base.subtitle,
      region: obj.region || base.region,
      refDes: obj.ref_des || base.refDes || null,
      depthM: depthM,
      depthLabel: formatDepth(depthM) ? formatDepth(depthM) + " seafloor" : base.depthLabel,
      contour: obj.contour || base.contour,
      sampleRateHz: sr,
      defaultOffsetS: base.defaultOffsetS,
      filename: srcLabel,
      candidateId: base.candidateId,
      dataOffsetBytes: toFiniteNum(obj.data_offset_bytes) !== null ? toFiniteNum(obj.data_offset_bytes) : base.dataOffsetBytes,
      localizationMode: loc.mode,
      localizationLabel: loc.label,
      license: obj.license || base.license,
      sourceNote: base.sourceNote,
      defaultMoments: base.defaultMoments
    };
  }

  function getLocalizationInfo(data, station) {
    var d = data && typeof data === "object" ? data : {};
    var s = station && typeof station === "object" ? station : null;
    var rawMode = String(d.localization_mode || d.array_mode || d.tracking_mode || "").toLowerCase();
    var ch = toFiniteNum(d.channels || d.n_channels || d.num_channels);
    var isObs3C = (
      rawMode === "obs_3c_polarization" ||
      rawMode.indexOf("obs_3c") !== -1 ||
      (s && s.localizationMode === "obs_3c_polarization" && rawMode !== "proxy") ||
      String(d.preset || "").toLowerCase() === "ooi_axial_obs_live"
    );
    if (isObs3C) {
      return {
        mode: "obs_3c_polarization",
        is3D: true,
        label: "3C OBS POLARIZATION · 200 HZ",
        badgeText: "3C OBS POLARIZATION · 200 HZ",
        shortText: "Jurkevics 3C polarization bearings (200 Hz)"
      };
    }
    var has3dArray = (
      rawMode.indexOf("3d") !== -1 ||
      rawMode.indexOf("tetra") !== -1 ||
      d.is_3d === true ||
      d.supports_3d === true ||
      (d.array_geometry && String(d.array_geometry).toLowerCase().indexOf("tetra") !== -1) ||
      (ch !== null && ch >= 4 && rawMode !== "proxy") ||
      (s && s.localizationMode === "3d_array" && rawMode !== "proxy") ||
      String(d.preset || "").toLowerCase() === "s09_norway_3d"
    );

    if (has3dArray) {
      return {
        mode: "3d_array",
        is3D: true,
        label: "3D Tetrahedral Array",
        badgeText: "3D TETRAHEDRAL ARRAY",
        shortText: "4-ch TDOA 3D bearings"
      };
    }
    return {
      mode: "proxy",
      is3D: false,
      label: "Omnidirectional Range Proxy",
      badgeText: "RANGE PROXY · 1-CH",
      shortText: "No 3D bearing (single hydrophone)"
    };
  }

  function formatSourceMode(data) {
    if (!data || typeof data !== "object") return "Awaiting Stream";
    var hasSpec = Boolean(
      (Array.isArray(data.spectrogram) && data.spectrogram.length > 0) ||
      (data.spectrogram_b64 && String(data.spectrogram_b64).length > 0) ||
      (data.spectrogram_uint8 && String(data.spectrogram_uint8).length > 0)
    );
    if (hasSpec) {
      var shape = Array.isArray(data.spectrogram_shape) ? data.spectrogram_shape : null;
      if (shape && shape.length >= 2) {
        return shape[0] + "\u00d7" + shape[1] + " Spectrogram";
      }
      if (Array.isArray(data.spectrogram) && Array.isArray(data.spectrogram[0])) {
        return data.spectrogram.length + "\u00d7" + data.spectrogram[0].length + " Spectrogram";
      }
      return "64\u00d7300 Spectrogram";
    }
    if (Array.isArray(data.env_bands) && data.env_bands.length > 0) {
      return "3-Band Envelope";
    }
    return "Signal Preview";
  }

  function getContourPaths(contour, depthM) {
    /* Chart area: x=46..444, y=54 (0 m)..186 (3,000 m) */
    var ySurface = 56;
    var yFloorBase = 184;
    var scaleDepth = function (m) {
      return ySurface + clamp(m / 3000, 0.08, 1.0) * (yFloorBase - ySurface);
    };

    if (contour === "seamount") {
      var peakY = depthM !== null ? scaleDepth(depthM) : 158;
      var nodeX = 248;
      return {
        fill: "M46,192 L46,184 Q108,180 156,172 Q204,158 232," + (peakY + 4) +
          " Q248," + (peakY - 2) + " 264," + (peakY + 4) +
          " Q298,160 342,175 Q394,185 444,187 L444,192 Z",
        stroke: "M46,184 Q108,180 156,172 Q204,158 232," + (peakY + 4) +
          " Q248," + (peakY - 2) + " 264," + (peakY + 4) +
          " Q298,160 342,175 Q394,185 444,187",
        nodeX: nodeX,
        nodeY: peakY - 4,
        isExactDepth: depthM !== null,
        caption: depthM !== null ? formatDepth(depthM) : "Seamount seafloor"
      };
    }

    if (contour === "slope") {
      var slopeY = depthM !== null ? scaleDepth(depthM) : 180;
      return {
        fill: "M46,192 L46,72 Q96,74 134,98 Q186,132 238,158 Q284," + (slopeY - 4) +
          " 338," + slopeY + " L444," + slopeY + " L444,192 Z",
        stroke: "M46,72 Q96,74 134,98 Q186,132 238,158 Q284," + (slopeY - 4) +
          " 338," + slopeY + " L444," + slopeY,
        nodeX: 342,
        nodeY: slopeY - 4,
        isExactDepth: depthM !== null,
        caption: depthM !== null ? formatDepth(depthM) : "Continental slope base"
      };
    }

    if (contour === "canyon") {
      return {
        fill: "M46,192 L46,84 Q96,88 128,104 Q166,126 196,158 Q220,178 245,178 Q270,178 298,152 Q334,116 378,98 Q412,86 444,86 L444,192 Z",
        stroke: "M46,84 Q96,88 128,104 Q166,126 196,158 Q220,178 245,178 Q270,178 298,152 Q334,116 378,98 Q412,86 444,86",
        nodeX: 245,
        nodeY: 162,
        isExactDepth: false,
        caption: "Depth unlisted · canyon axis"
      };
    }

    if (contour === "array") {
      return {
        fill: "M46,192 L46,132 Q122,126 184,142 Q245,152 310,144 Q376,134 444,140 L444,192 Z",
        stroke: "M46,132 Q122,126 184,142 Q245,152 310,144 Q376,134 444,140",
        nodeX: 246,
        nodeY: 108,
        isExactDepth: false,
        caption: "0.50 m tetra · depth unlisted"
      };
    }

    return {
      fill: "M46,192 L46,162 Q146,150 245,160 Q344,170 444,158 L444,192 Z",
      stroke: "M46,162 Q146,150 245,160 Q344,170 444,158",
      nodeX: 245,
      nodeY: 120,
      isExactDepth: false,
      caption: depthM !== null ? formatDepth(depthM) : "Site / depth unspecified"
    };
  }

  var bathyIdSeq = 0;

  function renderBathymetry(containerEl, info) {
    if (!containerEl) return null;
    clearNode(containerEl);

    var st = getStation(info);
    var uid = "phBathy" + (++bathyIdSeq);
    var W = 460;
    var H = 216;
    var yTop = 56;
    var yBot = 184;
    var plotX0 = 46;
    var plotX1 = 444;

    var modeBg = "rgba(34, 211, 238, 0.16)";
    var modeStroke = "rgba(34, 211, 238, 0.55)";
    var modeColor = "#cffafe";
    var accent = COLORS.cyan;
    if (st.mode === "LIVE") {
      modeBg = "rgba(52, 211, 153, 0.18)";
      modeStroke = "rgba(52, 211, 153, 0.68)";
      modeColor = "#d1fae5";
      accent = COLORS.emerald;
    } else if (st.mode === "UPLOAD") {
      modeBg = "rgba(167, 139, 250, 0.2)";
      modeStroke = "rgba(167, 139, 250, 0.62)";
      modeColor = "#ede9fe";
      accent = COLORS.violet;
    } else if (st.localizationMode === "3d_array") {
      accent = COLORS.aqua;
    }

    var svg = svgEl("svg", {
      viewBox: "0 0 " + W + " " + H,
      role: "img",
      "aria-label": st.title + " bathymetric observatory profile. " + st.depthLabel + ". " + st.localizationLabel + "."
    });
    svg.appendChild(svgEl("title", null, st.title + " — " + st.region + " — " + (st.filename || "")));

    var defs = svgEl("defs");

    var waterGrad = svgEl("linearGradient", { id: uid + "Water", x1: "0", y1: "0", x2: "0", y2: "1" });
    waterGrad.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#0e4369", "stop-opacity": "0.52" }));
    waterGrad.appendChild(svgEl("stop", { offset: "24%", "stop-color": "#082947", "stop-opacity": "0.62" }));
    waterGrad.appendChild(svgEl("stop", { offset: "60%", "stop-color": "#04162d", "stop-opacity": "0.84" }));
    waterGrad.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#020814", "stop-opacity": "0.96" }));
    defs.appendChild(waterGrad);

    var rockGrad = svgEl("linearGradient", { id: uid + "Rock", x1: "0", y1: "0", x2: "0", y2: "1" });
    rockGrad.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#163554", "stop-opacity": "0.96" }));
    rockGrad.appendChild(svgEl("stop", { offset: "45%", "stop-color": "#0b1f36", "stop-opacity": "0.98" }));
    rockGrad.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#030a16", "stop-opacity": "1" }));
    defs.appendChild(rockGrad);

    var haloGrad = svgEl("radialGradient", { id: uid + "Halo", cx: "50%", cy: "50%", r: "50%" });
    haloGrad.appendChild(svgEl("stop", { offset: "0%", "stop-color": accent, "stop-opacity": "0.58" }));
    haloGrad.appendChild(svgEl("stop", { offset: "45%", "stop-color": accent, "stop-opacity": "0.18" }));
    haloGrad.appendChild(svgEl("stop", { offset: "100%", "stop-color": accent, "stop-opacity": "0" }));
    defs.appendChild(haloGrad);

    svg.appendChild(defs);

    /* Subtle header metadata inside SVG */
    svg.appendChild(svgEl("text", {
      x: 12,
      y: 17,
      fill: COLORS.textPrimary,
      "font-size": 12.2,
      "font-weight": 700,
      "font-family": "ui-sans-serif, -apple-system, BlinkMacSystemFont, sans-serif"
    }, truncate(st.title, 36)));

    var metaLine = formatHz(st.sampleRateHz) + " \u00b7 Nyq " + formatNyquist(st.sampleRateHz) + " \u00b7 " + truncate(st.filename || st.region, 30);
    svg.appendChild(svgEl("text", {
      x: 12,
      y: 33,
      fill: COLORS.textMuted,
      "font-size": 9.8,
      "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace"
    }, metaLine));

    /* Mode pill badge (top right) */
    var badgeW = st.mode === "UPLOAD" ? 58 : (st.mode === "ARCHIVE" ? 64 : 46);
    var badgeX = W - 12 - badgeW;
    svg.appendChild(svgEl("rect", {
      x: badgeX,
      y: 6,
      width: badgeW,
      height: 18,
      rx: 9,
      fill: modeBg,
      stroke: modeStroke,
      "stroke-width": 1
    }));
    svg.appendChild(svgEl("text", {
      x: badgeX + badgeW / 2,
      y: 18.2,
      "text-anchor": "middle",
      fill: modeColor,
      "font-size": 9,
      "font-weight": 700,
      "letter-spacing": "0.08em",
      "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace"
    }, st.mode));

    /* Water column background frame */
    svg.appendChild(svgEl("rect", {
      x: plotX0,
      y: yTop,
      width: plotX1 - plotX0,
      height: 136,
      rx: 6,
      fill: "url(#" + uid + "Water)",
      stroke: "rgba(56, 189, 248, 0.2)",
      "stroke-width": 1
    }));

    /* Pelagic zone bands (subtle right-aligned labels) */
    var zones = [
      { y: yTop, h: 14, label: "PHOTIC", op: 0.08 },
      { y: yTop + 14, h: 29, label: "TWILIGHT", op: 0.05 },
      { y: yTop + 43, h: 43, label: "MIDNIGHT", op: 0.03 },
      { y: yTop + 86, h: 42, label: "ABYSSAL", op: 0.015 }
    ];
    for (var z = 0; z < zones.length; z++) {
      var zn = zones[z];
      svg.appendChild(svgEl("rect", {
        x: plotX0 + 1,
        y: zn.y,
        width: plotX1 - plotX0 - 2,
        height: zn.h,
        fill: "#38bdf8",
        "fill-opacity": zn.op
      }));
      svg.appendChild(svgEl("text", {
        x: plotX1 - 8,
        y: zn.y + 10,
        "text-anchor": "end",
        fill: "rgba(182, 206, 228, 0.36)",
        "font-size": 7.4,
        "letter-spacing": "0.1em",
        "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace"
      }, zn.label));
    }

    /* Depth scale ticks (0 m, 1,000 m, 2,000 m, 3,000 m) */
    var ticks = [0, 1000, 2000, 3000];
    for (var t = 0; t < ticks.length; t++) {
      var dm = ticks[t];
      var ty = yTop + (dm / 3000) * (yBot - yTop);
      svg.appendChild(svgEl("line", {
        x1: plotX0,
        y1: ty,
        x2: plotX1,
        y2: ty,
        stroke: dm === 0 ? "rgba(94, 234, 212, 0.45)" : COLORS.grid,
        "stroke-width": dm === 0 ? 1.1 : 0.8,
        "stroke-dasharray": dm === 0 ? null : "3 4"
      }));
      svg.appendChild(svgEl("text", {
        x: plotX0 - 6,
        y: ty + 3,
        "text-anchor": "end",
        fill: COLORS.textMuted,
        "font-size": 8.6,
        "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace"
      }, dm === 0 ? "0 m" : dm.toLocaleString("en-US") + " m"));
    }

    /* Animated ocean surface wave line */
    var waveD = "M46,56 Q72,51.5 98,56 T150,56 T202,56 T254,56 T306,56 T358,56 T410,56 T444,56";
    svg.appendChild(svgEl("path", {
      d: waveD,
      fill: "none",
      stroke: COLORS.aqua,
      "stroke-width": 1.6,
      "stroke-opacity": 0.78
    }));

    /* Seabed contour */
    var cData = getContourPaths(st.contour, st.depthM);
    svg.appendChild(svgEl("path", {
      d: cData.fill,
      fill: "url(#" + uid + "Rock)"
    }));
    svg.appendChild(svgEl("path", {
      d: cData.stroke,
      fill: "none",
      stroke: accent,
      "stroke-opacity": 0.42,
      "stroke-width": 1.4
    }));

    /* Mooring line to surface marker when station has a verified seafloor node */
    var nx = cData.nodeX;
    var ny = cData.nodeY;
    if (st.contour !== "generic") {
      svg.appendChild(svgEl("line", {
        x1: nx,
        y1: yTop + 2,
        x2: nx,
        y2: ny,
        stroke: accent,
        "stroke-opacity": 0.28,
        "stroke-width": 1,
        "stroke-dasharray": cData.isExactDepth ? "2 3" : "1.5 4"
      }));
    }

    /* Glowing halo + animated pulse ring */
    svg.appendChild(svgEl("circle", {
      cx: nx,
      cy: ny,
      r: 24,
      fill: "url(#" + uid + "Halo)"
    }));

    var pulseRing = svgEl("circle", {
      cx: nx,
      cy: ny,
      r: 6,
      fill: "none",
      stroke: accent,
      "stroke-width": 1.4,
      "stroke-opacity": 0.85
    });
    pulseRing.appendChild(svgEl("animate", {
      attributeName: "r",
      values: "6;21;21",
      dur: "2.8s",
      repeatCount: "indefinite"
    }));
    pulseRing.appendChild(svgEl("animate", {
      attributeName: "stroke-opacity",
      values: "0.85;0;0",
      dur: "2.8s",
      repeatCount: "indefinite"
    }));
    svg.appendChild(pulseRing);

    /* Hydrophone glyph: tetrahedral 4-node array for S09, mooring dot otherwise */
    if (st.contour === "array") {
      var topPt = [nx, ny - 10];
      var aPt = [nx - 10, ny + 7];
      var bPt = [nx + 10, ny + 7];
      var cPt = [nx + 2, ny + 2];
      var struts = [
        [topPt, aPt], [topPt, bPt], [topPt, cPt],
        [aPt, bPt], [aPt, cPt], [bPt, cPt]
      ];
      for (var s = 0; s < struts.length; s++) {
        svg.appendChild(svgEl("line", {
          x1: struts[s][0][0],
          y1: struts[s][0][1],
          x2: struts[s][1][0],
          y2: struts[s][1][1],
          stroke: COLORS.aqua,
          "stroke-width": 1.25,
          "stroke-opacity": 0.88
        }));
      }
      var nodes = [topPt, aPt, bPt, cPt];
      for (var n = 0; n < nodes.length; n++) {
        svg.appendChild(svgEl("circle", {
          cx: nodes[n][0],
          cy: nodes[n][1],
          r: 2.6,
          fill: n === 0 ? "#ecfeff" : accent,
          stroke: "#02131c",
          "stroke-width": 0.8
        }));
      }
    } else {
      svg.appendChild(svgEl("circle", {
        cx: nx,
        cy: ny,
        r: 4.8,
        fill: accent,
        stroke: "#ecfeff",
        "stroke-width": 1.4
      }));
    }

    /* Node annotation callout */
    var calloutX = nx > 300 ? nx - 14 : nx + 14;
    var anchor = nx > 300 ? "end" : "start";
    var calloutY = Math.max(yTop + 26, Math.min(ny - 6, yBot - 16));
    svg.appendChild(svgEl("text", {
      x: calloutX,
      y: calloutY,
      "text-anchor": anchor,
      fill: COLORS.textPrimary,
      "font-size": 9.4,
      "font-weight": 700,
      "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace"
    }, cData.caption));

    /* Bottom site/region footer strip */
    svg.appendChild(svgEl("text", {
      x: 46,
      y: 207,
      fill: COLORS.textSecondary,
      "font-size": 9.1,
      "font-family": "ui-sans-serif, -apple-system, BlinkMacSystemFont, sans-serif"
    }, truncate(st.region, 44)));

    svg.appendChild(svgEl("text", {
      x: 444,
      y: 207,
      "text-anchor": "end",
      fill: (st.localizationMode === "3d_array" || st.localizationMode === "obs_3c_polarization") ? COLORS.aqua : COLORS.textMuted,
      "font-size": 8.8,
      "font-weight": 600,
      "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace"
    }, st.localizationLabel));

    containerEl.appendChild(svg);
    return svg;
  }

  var gaugeIdSeq = 0;

  function renderGauge(containerEl, prob, threshold) {
    if (!containerEl) return null;
    clearNode(containerEl);

    var uid = "phGauge" + (++gaugeIdSeq);
    var thr = isFiniteNum(toFiniteNum(threshold)) ? clamp(toFiniteNum(threshold), 0.05, 0.95) : 0.5;
    var pNum = toFiniteNum(prob);
    var hasVal = pNum !== null;
    var p = hasVal ? clamp(pNum, 0, 1) : 0;

    var color = COLORS.slate;
    var glow = false;
    if (hasVal) {
      if (p >= thr) {
        color = COLORS.emerald;
        glow = true;
      } else if (p >= thr * 0.7) {
        color = COLORS.cyan;
      }
    }

    var cx = 60;
    var cy = 58;
    var r = 46;
    var polar = function (frac) {
      var ang = Math.PI * (1 - frac);
      return [cx + r * Math.cos(ang), cy - r * Math.sin(ang)];
    };
    var startPt = polar(0);
    var endTrack = polar(1);
    var endVal = polar(p);
    var thrIn = [
      cx + (r - 8) * Math.cos(Math.PI * (1 - thr)),
      cy - (r - 8) * Math.sin(Math.PI * (1 - thr))
    ];
    var thrOut = [
      cx + (r + 8) * Math.cos(Math.PI * (1 - thr)),
      cy - (r + 8) * Math.sin(Math.PI * (1 - thr))
    ];

    var trackD = "M" + startPt[0].toFixed(2) + "," + startPt[1].toFixed(2) +
      " A" + r + "," + r + " 0 0 1 " + endTrack[0].toFixed(2) + "," + endTrack[1].toFixed(2);
    var valD = "M" + startPt[0].toFixed(2) + "," + startPt[1].toFixed(2) +
      " A" + r + "," + r + " 0 0 1 " + endVal[0].toFixed(2) + "," + endVal[1].toFixed(2);

    var svg = svgEl("svg", {
      viewBox: "0 0 120 72",
      role: "img",
      "aria-label": hasVal
        ? "Max coda probability " + (p * 100).toFixed(1) + " percent (threshold " + (thr * 100).toFixed(0) + " percent)"
        : "Max coda probability unavailable"
    });

    if (glow) {
      var defs = svgEl("defs");
      var filt = svgEl("filter", { id: uid + "Glow", x: "-30%", y: "-30%", width: "160%", height: "160%" });
      filt.appendChild(svgEl("feGaussianBlur", { stdDeviation: "2.4", result: "blur" }));
      var merge = svgEl("feMerge");
      merge.appendChild(svgEl("feMergeNode", { in: "blur" }));
      merge.appendChild(svgEl("feMergeNode", { in: "SourceGraphic" }));
      filt.appendChild(merge);
      defs.appendChild(filt);
      svg.appendChild(defs);
    }

    svg.appendChild(svgEl("path", {
      d: trackD,
      fill: "none",
      stroke: COLORS.track,
      "stroke-width": 8,
      "stroke-linecap": "round"
    }));

    if (hasVal && p > 0.002) {
      svg.appendChild(svgEl("path", {
        d: valD,
        fill: "none",
        stroke: color,
        "stroke-width": 8,
        "stroke-linecap": "round",
        filter: glow ? "url(#" + uid + "Glow)" : null
      }));
    }

    /* Threshold tick marker */
    svg.appendChild(svgEl("line", {
      x1: thrIn[0].toFixed(2),
      y1: thrIn[1].toFixed(2),
      x2: thrOut[0].toFixed(2),
      y2: thrOut[1].toFixed(2),
      stroke: COLORS.amber,
      "stroke-width": 2,
      "stroke-linecap": "round"
    }));

    svg.appendChild(svgEl("text", {
      x: cx,
      y: 50,
      "text-anchor": "middle",
      fill: hasVal ? color : COLORS.textMuted,
      "font-size": 15.5,
      "font-weight": 700,
      "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace"
    }, hasVal ? (p * 100).toFixed(1) + "%" : "\u2014"));

    svg.appendChild(svgEl("text", {
      x: cx,
      y: 65,
      "text-anchor": "middle",
      fill: COLORS.textMuted,
      "font-size": 7.6,
      "letter-spacing": "0.06em",
      "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace"
    }, "THR " + Math.round(thr * 100) + "%"));

    containerEl.appendChild(svg);
    return svg;
  }

  function normalizeMoments(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m || typeof m !== "object") continue;
      var off = toFiniteNum(m.offset_s);
      if (off === null) off = toFiniteNum(m.window_start_s);
      if (off === null) off = toFiniteNum(m.t);
      if (off === null) continue;
      var key = m.key || m.id || ("m_" + off + "_" + i);
      var lbl = m.label || (off.toFixed(off % 1 === 0 ? 1 : 1) + "s");
      out.push({
        key: String(key),
        label: String(lbl),
        offset_s: off,
        coda_start_s: toFiniteNum(m.coda_start_s),
        coda_end_s: toFiniteNum(m.coda_end_s),
        n_clicks: toFiniteNum(m.n_clicks),
        p_coda_start: toFiniteNum(m.p_coda_start !== undefined ? m.p_coda_start : m.p),
        multi_whale_hint: Boolean(m.multi_whale_hint),
        filename: m.filename || null,
        candidate_id: m.candidate_id || null,
        preset: m.preset || null,
        raw: m
      });
    }
    return out;
  }

  function getDefaultMoments(preset, data) {
    if (data && Array.isArray(data.verified_moments) && data.verified_moments.length > 0) {
      return normalizeMoments(data.verified_moments);
    }
    var st = getStation(preset || data);
    if (!st || !Array.isArray(st.defaultMoments) || st.defaultMoments.length === 0) {
      return [];
    }
    /* Strict file-match safeguard so offsets never attach to a different WAV file */
    var activeFile = data ? (data.filename || data.source_label || "") : "";
    if (activeFile) {
      var filtered = [];
      for (var i = 0; i < st.defaultMoments.length; i++) {
        var dm = st.defaultMoments[i];
        if (!dm.filename || String(activeFile).indexOf(dm.filename) !== -1) {
          filtered.push(dm);
        }
      }
      return normalizeMoments(filtered);
    }
    return normalizeMoments(st.defaultMoments);
  }

  function renderMoments(containerEl, moments, activeKey, onSelectMoment) {
    if (!containerEl) return;
    clearNode(containerEl);

    var labelEl = el("span", { class: "ph-field-label" }, "Verified Moments:");
    containerEl.appendChild(labelEl);

    var list = Array.isArray(moments) ? normalizeMoments(moments) : [];
    if (list.length === 0) {
      containerEl.appendChild(
        el("span", { class: "ph-muted ph-mono", style: "font-size:0.74rem;" }, "No curated offsets for this stream \u2014 use Next +6s or drop audio.")
      );
      return;
    }

    for (var i = 0; i < list.length; i++) {
      (function (m) {
        var isActive = activeKey !== null && activeKey !== undefined &&
          (String(activeKey) === m.key || Number(activeKey) === m.offset_s);
        var btn = el("button", {
          type: "button",
          class: "ph-moment-chip" + (isActive ? " is-active" : ""),
          "aria-pressed": isActive ? "true" : "false",
          "data-moment-key": m.key,
          "data-offset-s": m.offset_s
        });

        if (m.multi_whale_hint) {
          btn.appendChild(el("span", {
            class: "ph-dot",
            style: "background:#34d399;color:#34d399;margin-right:0;",
            "aria-hidden": "true"
          }));
        }

        btn.appendChild(el("span", { class: "ph-mono" }, m.label));
        if (m.n_clicks !== null) {
          btn.appendChild(el("span", { class: "ph-muted" }, m.n_clicks + " clicks"));
        } else if (m.p_coda_start !== null) {
          btn.appendChild(el("span", { class: "ph-muted" }, (m.p_coda_start * 100).toFixed(0) + "%"));
        }

        var titleParts = ["Jump to +" + m.offset_s + "s"];
        if (m.candidate_id) titleParts.push(m.candidate_id);
        if (m.filename) titleParts.push(m.filename);
        if (m.p_coda_start !== null) titleParts.push("P=" + (m.p_coda_start * 100).toFixed(1) + "%");
        btn.setAttribute("title", titleParts.join(" \u00b7 "));

        btn.addEventListener("click", function () {
          if (typeof onSelectMoment === "function") {
            onSelectMoment(m, m.key);
          }
        });

        containerEl.appendChild(btn);
      })(list[i]);
    }
  }

  function updateKPIs(els, data, codas) {
    if (!els || typeof els !== "object") return;
    var d = data && typeof data === "object" ? data : null;

    var codaCount = null;
    if (Array.isArray(codas)) {
      codaCount = codas.length;
    } else if (d && Array.isArray(d.codas)) {
      codaCount = d.codas.length;
    } else if (d && Array.isArray(d.coda_starts)) {
      codaCount = d.coda_starts.length;
    }

    var clickCount = d && Array.isArray(d.clicks) ? d.clicks.length : null;
    var maxP = d ? toFiniteNum(d.max_p_coda_present) : null;
    var thr = d ? toFiniteNum(d.coda_threshold !== undefined ? d.coda_threshold : d.threshold) : null;
    if (thr === null) thr = 0.5;
    var sr = d ? toFiniteNum(d.sample_rate_hz) : null;
    var ms = d ? toFiniteNum(d.inference_ms) : null;

    var modelRaw = d ? (d.model_version || d.model || d.checkpoint_name || null) : null;
    var modelLabel = modelRaw ? String(modelRaw) : "v3 \u00b7 2.67M";
    if (modelLabel.indexOf("phasehunter_coda_") === 0) {
      modelLabel = modelLabel.replace("phasehunter_coda_", "").replace(".pt", "");
    }

    var codaEl = els.codas || els.codaStarts || els.stCodas;
    var clickEl = els.clicks || els.stClicks;
    var probEl = els.prob || els.maxProb || els.stProb;
    var gaugeEl = els.gauge || els.probGauge || els.stGauge;
    var srEl = els.sr || els.sampleRate || els.stSr;
    var nyqEl = els.nyquist || els.stNyquist;
    var latEl = els.latency || els.ms || els.stMs;
    var modelEl = els.model || els.stModel;
    var modelBadgeEl = els.modelBadge || null;
    var locEl = els.locMode || els.localizationMode || els.hudLocBadge || null;
    var sourceModeEl = els.sourceMode || els.sourceModeBadge || null;

    if (codaEl) {
      codaEl.textContent = codaCount !== null ? String(codaCount) : "\u2014";
      codaEl.style.color = codaCount !== null && codaCount > 0 ? COLORS.emerald : "";
    }
    if (clickEl) {
      clickEl.textContent = clickCount !== null ? String(clickCount) : "\u2014";
      clickEl.style.color = clickCount !== null && clickCount > 0 ? COLORS.cyan : "";
    }
    if (probEl) {
      probEl.textContent = maxP !== null ? (maxP * 100).toFixed(1) + "%" : "\u2014";
      if (maxP !== null) {
        probEl.style.color = maxP >= thr ? COLORS.emerald : (maxP >= thr * 0.7 ? COLORS.cyan : COLORS.slate);
      } else {
        probEl.style.color = "";
      }
    }
    if (gaugeEl) {
      renderGauge(gaugeEl, maxP, thr);
    }
    if (srEl) {
      srEl.textContent = sr !== null ? formatHz(sr) : "\u2014";
    }
    if (nyqEl) {
      nyqEl.textContent = sr !== null ? "Nyquist " + formatNyquist(sr) : "Nyquist \u2014";
    }
    if (latEl) {
      latEl.textContent = ms !== null ? (ms >= 1000 ? (ms / 1000).toFixed(2) + " s" : Math.round(ms) + " ms") : "\u2014";
    }
    if (modelEl) {
      modelEl.textContent = truncate(modelLabel, 18);
      modelEl.setAttribute("title", modelLabel);
    }
    if (modelBadgeEl) {
      modelBadgeEl.textContent = truncate(modelLabel, 24);
    }
    if (locEl && d) {
      var st = getStation(d);
      var loc = getLocalizationInfo(d, st);
      locEl.textContent = loc.label;
      locEl.className = loc.is3D ? "ph-pill" : "ph-pill-warn";
    }
    if (sourceModeEl) {
      sourceModeEl.textContent = formatSourceMode(d);
    }
  }

  function startUtcClock(targetEl) {
    if (!targetEl) {
      return function () {};
    }
    if (CLOCK_TIMERS && CLOCK_TIMERS.has(targetEl)) {
      clearInterval(CLOCK_TIMERS.get(targetEl));
      CLOCK_TIMERS.delete(targetEl);
    }

    var tick = function () {
      var now = new Date();
      var iso = now.toISOString();
      var dateStr = iso.slice(0, 10);
      var timeStr = iso.slice(11, 19);
      targetEl.textContent = timeStr + " UTC";
      targetEl.setAttribute("title", dateStr + " " + timeStr + " UTC");
    };

    tick();
    var timerId = setInterval(tick, 1000);
    if (CLOCK_TIMERS) {
      CLOCK_TIMERS.set(targetEl, timerId);
    }
    return function stop() {
      clearInterval(timerId);
      if (CLOCK_TIMERS && CLOCK_TIMERS.get(targetEl) === timerId) {
        CLOCK_TIMERS.delete(targetEl);
      }
    };
  }

  root.WhaleUI = root.WhaleUI || {};
  root.WhaleUI.HUD = {
    STATIONS: STATIONS,
    getStation: getStation,
    getLocalizationInfo: getLocalizationInfo,
    formatSourceMode: formatSourceMode,
    getDefaultMoments: getDefaultMoments,
    renderBathymetry: renderBathymetry,
    renderGauge: renderGauge,
    renderMoments: renderMoments,
    updateKPIs: updateKPIs,
    startUtcClock: startUtcClock
  };
})(window);
