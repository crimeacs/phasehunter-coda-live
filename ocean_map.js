/* Ear of Poseidon — Dark Bathymetric Ocean Map (Palantir Gaia-inspired)
 * Powered by Leaflet (window.L) with zero-API-key Esri World Ocean Base
 * seafloor bathymetry tiles (dark-inverted) and a resilient #04080e ocean-grid fallback.
 *
 * Zero build tools. Exports: window.EarOceanMap = { STATIONS, THEATERS, createMap }
 */
(function (root) {
  "use strict";

  var STYLE_TAG_ID = "ear-ocean-map-styles";
  var TILE_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}";
  var DEFAULT_OCEAN_BG = "#04080e";
  var WHALE_CLUSTER_COLORS = ["#22d3ee", "#34d399", "#a78bfa", "#fbbf24", "#fb7185", "#60a5fa"];

  /* ── Hydrophone & 3C OBS Stations ─────────────────────────────── */
  var STATIONS = {
    s06_dominica_vertical_4ch: {
      id: "s06_dominica_vertical_4ch", label: "Dominica 4-Ch Vertical Array",
      region: "Eastern Caribbean", lat: 15.30, lon: -61.45, depthM: 40, depthLabel: "40 m",
      kind: "archive", theater: "global", badge: "VERTICAL", shortTag: "4 CH · VERTICAL", defaultZoom: 8
    },
    s08_hiceas_hawaii_6ch: {
      id: "s08_hiceas_hawaii_6ch", label: "Hawaii 6-Ch Towed Array",
      region: "Central Pacific", lat: 20.5, lon: -157.8, depthM: 15, depthLabel: "15 m",
      kind: "archive", theater: "global", badge: "TOWED", shortTag: "6 CH · TOWED", defaultZoom: 7
    },
    s09_norway_3d: {
      id: "s09_norway_3d",
      label: "Norway 4-Ch 3D Array",
      region: "Andenes Canyon, Norway",
      lat: 69.31,
      lon: 16.12,
      depthM: 1200,
      depthLabel: "1200 m",
      arrayApertureM: 10.2,
      arrayLabel: "10.2 m",
      kind: "3d",
      theater: "norway",
      badge: "3D ARRAY",
      shortTag: "1200m · 10.2m 3D",
      defaultZoom: 7
    },
    ooi_axial_obs_live: {
      id: "ooi_axial_obs_live",
      label: "OOI Axial 3C OBS 200 Hz",
      region: "Axial Seamount 3C OBS",
      lat: 45.8168,
      lon: -129.7543,
      depthM: 2608,
      depthLabel: "2608 m",
      kind: "3d_live",
      theater: "pacific",
      badge: "3D LIVE",
      shortTag: "2608m · 3D LIVE",
      defaultZoom: 7
    },
    ooi_axial_live: {
      id: "ooi_axial_live",
      label: "OOI Axial 64 kHz Live",
      region: "Axial Seamount Hydrophone",
      lat: 45.83,
      lon: -129.74,
      depthM: 2608,
      depthLabel: "2608 m",
      kind: "live",
      theater: "pacific",
      badge: "LIVE",
      shortTag: "2608m · LIVE",
      defaultZoom: 7
    },
    ooi_slope_live: {
      id: "ooi_slope_live",
      label: "OOI Oregon Slope 64 kHz",
      region: "Oregon Slope Base",
      lat: 44.5152,
      lon: -125.3895,
      depthM: 2908,
      depthLabel: "2908 m",
      kind: "live",
      theater: "pacific",
      badge: "LIVE",
      shortTag: "2908m · LIVE",
      defaultZoom: 7
    },
    orcasound_lab_live: {
      id: "orcasound_lab_live",
      label: "Orcasound Lab Live",
      region: "Orcasound Lab, Haro Strait",
      lat: 48.5583,
      lon: -123.1736,
      depthM: 12,
      depthLabel: "12 m",
      kind: "live",
      theater: "salish",
      badge: "LIVE",
      shortTag: "12m · LIVE",
      defaultZoom: 9
    },
    orcasound_bush_point_live: {
      id: "orcasound_bush_point_live",
      label: "Bush Point Live",
      region: "Bush Point, Puget Sound",
      lat: 48.0337,
      lon: -122.6040,
      depthM: 15,
      depthLabel: "15 m",
      kind: "live",
      theater: "salish",
      badge: "LIVE",
      shortTag: "15m · LIVE",
      defaultZoom: 9
    },
    orcasound_port_townsend_live: {
      id: "orcasound_port_townsend_live",
      label: "Port Townsend Live",
      region: "Port Townsend MSC",
      lat: 48.1357,
      lon: -122.7595,
      depthM: 10,
      depthLabel: "10 m",
      kind: "live",
      theater: "salish",
      badge: "LIVE",
      shortTag: "10m · LIVE",
      defaultZoom: 9
    },
    mbari_2022_whales: {
      id: "mbari_2022_whales",
      label: "MBARI 256 kHz archive",
      region: "MBARI MARS Monterey Canyon",
      lat: 36.7125,
      lon: -122.1868,
      depthM: 891,
      depthLabel: "891 m",
      kind: "archive",
      theater: "monterey",
      badge: "ARCHIVE",
      shortTag: "891m · ARCHIVE",
      defaultZoom: 11
    },
    mbari_2025_discovery: {
      id: "mbari_2025_discovery",
      label: "MBARI 2025 Discovery",
      region: "MBARI 2025 Candidate",
      lat: 36.718,
      lon: -122.180,
      depthM: 891,
      depthLabel: "891 m",
      kind: "archive",
      theater: "monterey",
      badge: "ARCHIVE",
      shortTag: "891m · ARCHIVE",
      defaultZoom: 11
    }
  };

  var STATION_KEYS = Object.keys(STATIONS);
  // Reuse the station marker when another recording from the same site is selected.
  function mapKey(key) {
    if (key === "s09_norway_dec01_3d") return "s09_norway_3d";
    if (key === "mbari_2022_quiet" || key === "mbari_2022_whales_peak") return "mbari_2022_whales";
    return key;
  }

  // Keep the recording identity even when two presets share a map marker.
  // The 3C station can use a different instrument from its default.
  function activateStation(state, preset, payload) {
    var key = mapKey(preset);
    state.activePreset = preset;
    state.activeKey = Object.hasOwn(STATIONS, key) ? key : null;
    state.activePayload = payload || null;
    var station = state.activeKey && STATIONS[key];
    if (station && payload && payload.preset === preset &&
        Number.isFinite(payload.lat) && Math.abs(payload.lat) <= 85 &&
        Number.isFinite(payload.lon) && Math.abs(payload.lon) <= 180) {
      station = Object.assign({}, station, {lat: payload.lat, lon: payload.lon});
      if (key === "ooi_axial_obs_live") {
        station.label = payload.station_name || station.label;
        station.region = payload.region || station.region;
        if (Number.isFinite(payload.depth_m)) {
          station.depthM = payload.depth_m;
          station.depthLabel = station.depthM + " m";
        }
      }
    }
    state.activeStation = station;
  }

  // Return a pixel offset from map center. A stacked mobile card outside the
  // map needs no adjustment. Leave room for the marker halo and map legend.
  function focusOffset(state, preset, container, card) {
    if (state.destroyed || !state.activeStation || state.activePreset !== preset) return null;
    var box = container.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    var offset = {x: 0, y: 0};
    if (!card || card.hidden) return offset;
    var cover = card.getBoundingClientRect();
    var x = box.left + box.width / 2, y = box.top + box.height / 2;
    if (!cover.width || !cover.height || cover.bottom <= box.top || cover.top >= box.bottom ||
        cover.right < x - 32 || cover.left > x + 32 || cover.bottom < y - 32 || cover.top > y + 32) return offset;
    // The recording card is anchored at the upper left of the stage.
    var right = box.right - cover.right;
    var below = box.bottom - cover.bottom - 40;
    if (right >= below && right >= 52) offset.x = (cover.right - box.left) / 2;
    else if (below >= 52) offset.y = (cover.bottom - box.top - 40) / 2;
    else if (cover.top - box.top >= 52) {
      // On short laptop displays use the strip beside the collapsed roster.
      offset.x = box.width / 4;
      offset.y = (cover.top - box.bottom) / 2;
    }
    else return null;
    return offset;
  }

  /* ── Operational Theaters ────────────────────────────────────────────────── */
  var THEATERS = {
    global: {
      id: "global",
      label: "Global Array",
      center: [48.5, -58.0],
      zoom: 2
    },
    norway: {
      id: "norway",
      label: "Norwegian Sea",
      center: [69.31, 16.12],
      zoom: 7
    },
    pacific: {
      id: "pacific",
      label: "NE Pacific",
      center: [45.25, -127.6],
      zoom: 6
    },
    salish: {
      id: "salish",
      label: "Salish Sea",
      center: [48.28, -122.85],
      zoom: 9
    },
    monterey: {
      id: "monterey",
      label: "Monterey Canyon",
      center: [36.715, -122.183],
      zoom: 11
    }
  };

  /* ── Helpers ─────────────────────────────────────────────────────────────── */
  function formatCoords(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return "--.--°N, --.--°E";
    }
    var ns = lat >= 0 ? "N" : "S";
    var ew = lon >= 0 ? "E" : "W";
    return Math.abs(lat).toFixed(2) + "°" + ns + ", " + Math.abs(lon).toFixed(2) + "°" + ew;
  }

  function prefersReducedMotion() {
    try {
      return !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (_) {
      return false;
    }
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function resolveTheater(theaterKey) {
    if (!theaterKey) return THEATERS.global;
    var key = String(theaterKey).toLowerCase().trim();
    if (THEATERS[key]) return THEATERS[key];
    if (key === "all" || key === "world") return THEATERS.global;
    if (key === "ne_pacific" || key === "ooi" || key === "axial") return THEATERS.pacific;
    if (key === "orcasound" || key === "puget") return THEATERS.salish;
    if (key === "mbari" || key === "mars") return THEATERS.monterey;
    if (key === "arctic" || key === "andenes") return THEATERS.norway;
    return THEATERS.global;
  }

  function extractInfrasound(payload) {
    if (!payload || typeof payload !== "object") return null;
    if (payload.infrasound && typeof payload.infrasound === "object") {
      return payload.infrasound;
    }
    if (payload.data && payload.data.infrasound && typeof payload.data.infrasound === "object") {
      return payload.data.infrasound;
    }
    return null;
  }

  function isSofarActive(payload) {
    var infra = extractInfrasound(payload);
    return !!(infra && infra.sofar_status === "active_call");
  }

  function computeSofarRadii(station, payload) {
    var infra = extractInfrasound(payload);
    if (infra && Number.isFinite(Number(infra.sofar_range_km)) && Number(infra.sofar_range_km) > 0) {
      var customM = Math.max(120000, Math.min(1800000, Number(infra.sofar_range_km) * 1000));
      return { outer: customM, inner: Math.round(customM * 0.35) };
    }
    // Deep pelagic / abyssal stations couple into the basin-scale SOFAR channel (~1200 km);
    // shelf / canyon stations show a tighter regional propagation ring (~350 km).
    if (station && station.depthM >= 2000) {
      return { outer: 1200000, inner: 350000 };
    }
    return { outer: 350000, inner: 140000 };
  }

  /* ── Scoped Tactical Styles (injected once) ──────────────────────────────── */
  function ensureStyles() {
    if (typeof document === "undefined") return;
    if (document.getElementById(STYLE_TAG_ID)) return;

    var css = [
      /* Container & bathymetric abyssal canvas */
      ".eom-host {",
      "  position: relative;",
      "  background-color: " + DEFAULT_OCEAN_BG + ";",
      "  overflow: hidden;",
      "  isolation: isolate;",
      "}",
      ".eom-host.leaflet-container {",
      "  background-color: " + DEFAULT_OCEAN_BG + ";",
      "  font-family: var(--font-sans, ui-sans-serif, system-ui, -apple-system, sans-serif);",
      "  color: var(--text-primary, #ecf5ff);",
      "}",
      ".eom-host .leaflet-tile-pane {",
      "  filter: invert(1) hue-rotate(192deg) brightness(0.68) contrast(1.20) saturate(1.15);",
      "}",
      /* Subtle bathymetric grid overlay (always faint; intensifies on tile fallback) */
      ".eom-host::after {",
      "  content: '';",
      "  position: absolute;",
      "  inset: 0;",
      "  pointer-events: none;",
      "  z-index: 350;",
      "  background-image:",
      "    linear-gradient(to right, rgba(34, 211, 238, 0.045) 1px, transparent 1px),",
      "    linear-gradient(to bottom, rgba(34, 211, 238, 0.045) 1px, transparent 1px),",
      "    radial-gradient(ellipse 80% 70% at 50% 50%, transparent 55%, rgba(2, 6, 15, 0.52) 100%);",
      "  background-size: 48px 48px, 48px 48px, 100% 100%;",
      "}",
      ".eom-host.eom-grid-fallback::after {",
      "  background-image:",
      "    linear-gradient(to right, rgba(34, 211, 238, 0.11) 1px, transparent 1px),",
      "    linear-gradient(to bottom, rgba(34, 211, 238, 0.11) 1px, transparent 1px),",
      "    radial-gradient(ellipse 85% 75% at 50% 45%, rgba(12, 34, 58, 0.34), rgba(4, 8, 14, 0.92) 80%);",
      "  background-size: 40px 40px, 40px 40px, 100% 100%;",
      "}",

      /* Custom Leaflet divIcon markers */
      ".eom-div-icon {",
      "  background: transparent !important;",
      "  border: none !important;",
      "}",
      ".eom-marker {",
      "  position: relative;",
      "  width: 28px;",
      "  height: 28px;",
      "  display: flex;",
      "  align-items: center;",
      "  justify-content: center;",
      "  cursor: pointer;",
      "  transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);",
      "}",
      ".eom-marker:hover { transform: scale(1.16); }",
      ".eom-marker.is-active { transform: scale(1.22); }",

      /* Core dot */
      ".eom-marker-core {",
      "  position: relative;",
      "  z-index: 3;",
      "  width: 8px;",
      "  height: 8px;",
      "  border-radius: 50%;",
      "  transition: box-shadow 180ms ease, background-color 180ms ease;",
      "}",

      /* 3D / 3D Live — Cyan Tactical Reticle */
      ".eom-marker--3d .eom-marker-core,",
      ".eom-marker--3d_live .eom-marker-core {",
      "  width: 7px;",
      "  height: 7px;",
      "  background: #22d3ee;",
      "  box-shadow: 0 0 10px rgba(34, 211, 238, 0.95), 0 0 0 2px rgba(4, 8, 14, 0.85);",
      "}",
      ".eom-marker-reticle {",
      "  position: absolute;",
      "  inset: 3px;",
      "  border-radius: 50%;",
      "  border: 1.5px solid rgba(34, 211, 238, 0.85);",
      "  box-shadow: 0 0 10px rgba(34, 211, 238, 0.35), inset 0 0 6px rgba(34, 211, 238, 0.2);",
      "}",
      ".eom-marker-reticle::before,",
      ".eom-marker-reticle::after {",
      "  content: '';",
      "  position: absolute;",
      "  background: rgba(34, 211, 238, 0.85);",
      "}",
      ".eom-marker-reticle::before {",
      "  left: 50%;",
      "  top: -4px;",
      "  bottom: -4px;",
      "  width: 1px;",
      "  transform: translateX(-0.5px);",
      "  background: linear-gradient(to bottom, #22d3ee 0 4px, transparent 4px calc(100% - 4px), #22d3ee calc(100% - 4px) 100%);",
      "}",
      ".eom-marker-reticle::after {",
      "  top: 50%;",
      "  left: -4px;",
      "  right: -4px;",
      "  height: 1px;",
      "  transform: translateY(-0.5px);",
      "  background: linear-gradient(to right, #22d3ee 0 4px, transparent 4px calc(100% - 4px), #22d3ee calc(100% - 4px) 100%);",
      "}",

      /* Live — Emerald Pulsing Dot */
      ".eom-marker--live .eom-marker-core {",
      "  width: 8px;",
      "  height: 8px;",
      "  background: #34d399;",
      "  box-shadow: 0 0 10px rgba(52, 211, 153, 0.92), 0 0 0 2px rgba(4, 8, 14, 0.85);",
      "}",
      ".eom-marker-pulse {",
      "  position: absolute;",
      "  inset: 4px;",
      "  border-radius: 50%;",
      "  border: 1.5px solid rgba(52, 211, 153, 0.78);",
      "  animation: eom-pulse-ring 2.2s cubic-bezier(0.22, 1, 0.36, 1) infinite;",
      "  pointer-events: none;",
      "}",
      ".eom-marker--3d_live .eom-marker-pulse {",
      "  border-color: rgba(34, 211, 238, 0.75);",
      "}",

      /* Archive — Subtle Amber / Slate Dot */
      ".eom-marker--archive .eom-marker-core {",
      "  width: 7px;",
      "  height: 7px;",
      "  background: #fbbf24;",
      "  border: 1.5px solid #94a3b8;",
      "  box-shadow: 0 0 8px rgba(251, 191, 36, 0.55), 0 0 0 2px rgba(4, 8, 14, 0.85);",
      "}",
      ".eom-marker--archive .eom-marker-halo {",
      "  position: absolute;",
      "  inset: 6px;",
      "  border-radius: 50%;",
      "  border: 1px dashed rgba(148, 163, 184, 0.55);",
      "}",

      /* Active tactical target lock */
      ".eom-marker-lock {",
      "  display: none;",
      "  position: absolute;",
      "  inset: -4px;",
      "  border-radius: 50%;",
      "  border: 1.5px solid #5eead4;",
      "  box-shadow: 0 0 14px rgba(34, 211, 238, 0.55);",
      "  animation: eom-lock-spin 9s linear infinite;",
      "  pointer-events: none;",
      "}",
      ".eom-marker.is-active .eom-marker-lock {",
      "  display: block;",
      "  border-style: dashed;",
      "}",

      /* Leaflet Dark Tooltip */
      ".eom-tooltip.leaflet-tooltip {",
      "  background: rgba(5, 13, 28, 0.94);",
      "  border: 1px solid rgba(56, 189, 248, 0.34);",
      "  border-radius: 7px;",
      "  color: #ecf5ff;",
      "  padding: 6px 9px;",
      "  box-shadow: 0 10px 24px rgba(0, 3, 10, 0.78);",
      "  backdrop-filter: blur(8px);",
      "  -webkit-backdrop-filter: blur(8px);",
      "  font-family: var(--font-sans, ui-sans-serif, system-ui, sans-serif);",
      "  pointer-events: none;",
      "}",
      ".eom-tooltip.leaflet-tooltip-top::before { border-top-color: rgba(56, 189, 248, 0.38); }",
      ".eom-tooltip.leaflet-tooltip-bottom::before { border-bottom-color: rgba(56, 189, 248, 0.38); }",
      ".eom-tooltip.leaflet-tooltip-left::before { border-left-color: rgba(56, 189, 248, 0.38); }",
      ".eom-tooltip.leaflet-tooltip-right::before { border-right-color: rgba(56, 189, 248, 0.38); }",
      ".eom-tt-head {",
      "  display: flex;",
      "  align-items: center;",
      "  justify-content: space-between;",
      "  gap: 8px;",
      "  font-size: 11.5px;",
      "  font-weight: 700;",
      "  letter-spacing: -0.01em;",
      "  color: #f4f9ff;",
      "}",
      ".eom-tt-badge {",
      "  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);",
      "  font-size: 9px;",
      "  font-weight: 700;",
      "  letter-spacing: 0.06em;",
      "  padding: 1px 5px;",
      "  border-radius: 999px;",
      "  text-transform: uppercase;",
      "  border: 1px solid rgba(56, 189, 248, 0.34);",
      "  color: #5eead4;",
      "  background: rgba(34, 211, 238, 0.1);",
      "}",
      ".eom-tt-badge--live { color: #34d399; border-color: rgba(52, 211, 153, 0.42); background: rgba(52, 211, 153, 0.1); }",
      ".eom-tt-badge--archive { color: #fbbf24; border-color: rgba(251, 191, 36, 0.38); background: rgba(251, 191, 36, 0.08); }",
      ".eom-tt-sub {",
      "  margin-top: 2px;",
      "  font-size: 10.5px;",
      "  color: #9bb7d4;",
      "}",
      ".eom-tt-coords {",
      "  margin-top: 3px;",
      "  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);",
      "  font-size: 10px;",
      "  color: #6f94b8;",
      "  font-variant-numeric: tabular-nums;",
      "}",

      /* SOFAR propagation ring */
      ".eom-sofar-ring {",
      "  animation: eom-sofar-breathe 3.6s ease-in-out infinite;",
      "}",

      /* Live AIS Ship Chevron Markers & Tooltips */
      ".eom-ship-div-icon {",
      "  background: transparent !important;",
      "  border: none !important;",
      "}",
      ".eom-ship-marker {",
      "  position: relative;",
      "  width: 24px;",
      "  height: 24px;",
      "  display: flex;",
      "  align-items: center;",
      "  justify-content: center;",
      "  cursor: pointer;",
      "  transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);",
      "}",
      ".eom-ship-marker:hover { transform: scale(1.22); }",
      ".eom-ship-chevron {",
      "  position: relative;",
      "  z-index: 2;",
      "  width: 16px;",
      "  height: 16px;",
      "  display: block;",
      "  transform-origin: 50% 50%;",
      "}",
      ".eom-ship-marker--audible .eom-ship-chevron {",
      "  color: #ff5c77;",
      "  filter: drop-shadow(0 0 6px rgba(255, 92, 119, 0.95));",
      "}",
      ".eom-ship-marker--approaching .eom-ship-chevron {",
      "  color: #fbbf24;",
      "  filter: drop-shadow(0 0 5px rgba(251, 191, 36, 0.85));",
      "}",
      ".eom-ship-marker--distant .eom-ship-chevron {",
      "  color: #94a3b8;",
      "  filter: drop-shadow(0 0 3px rgba(148, 163, 184, 0.45));",
      "}",
      ".eom-ship-pulse {",
      "  position: absolute;",
      "  inset: 2px;",
      "  border-radius: 50%;",
      "  border: 1.5px solid rgba(255, 92, 119, 0.85);",
      "  animation: eom-pulse-ring 1.9s cubic-bezier(0.22, 1, 0.36, 1) infinite;",
      "  pointer-events: none;",
      "}",
      ".eom-ship-tt-line {",
      "  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);",
      "  font-size: 10.5px;",
      "  font-weight: 600;",
      "  line-height: 1.35;",
      "  color: #ecf5ff;",
      "  white-space: nowrap;",
      "  font-variant-numeric: tabular-nums;",
      "}",
      ".eom-ship-tt-tag {",
      "  font-weight: 700;",
      "  letter-spacing: 0.04em;",
      "}",
      ".eom-ship-tt-tag--audible { color: #ff7a90; }",
      ".eom-ship-tt-tag--approaching { color: #fbbf24; }",
      ".eom-ship-tt-tag--distant { color: #94a3b8; }",

      /* Salish Sea Multi-Node Corroboration Corridor */
      ".eom-corridor-line {",
      "  animation: eom-corridor-flow 1.8s linear infinite;",
      "}",
      ".eom-corridor-line--ship {",
      "  filter: drop-shadow(0 0 6px rgba(255, 92, 119, 0.85));",
      "}",
      ".eom-corridor-line--bio {",
      "  filter: drop-shadow(0 0 7px rgba(167, 139, 250, 0.92));",
      "}",
      ".eom-corridor-line--neutral {",
      "  filter: drop-shadow(0 0 6px rgba(34, 211, 238, 0.8));",
      "}",
      ".eom-corridor-label-icon {",
      "  background: transparent !important;",
      "  border: none !important;",
      "}",
      ".eom-corridor-pill {",
      "  position: absolute;",
      "  left: 0;",
      "  top: 0;",
      "  transform: translate(-50%, -50%);",
      "  padding: 3px 8px;",
      "  border-radius: 999px;",
      "  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);",
      "  font-size: 9.5px;",
      "  font-weight: 700;",
      "  letter-spacing: 0.03em;",
      "  white-space: nowrap;",
      "  font-variant-numeric: tabular-nums;",
      "  background: rgba(5, 11, 22, 0.92);",
      "  backdrop-filter: blur(8px);",
      "  -webkit-backdrop-filter: blur(8px);",
      "  pointer-events: none;",
      "}",
      ".eom-corridor-pill--ship {",
      "  color: #fcd34d;",
      "  border: 1px solid rgba(255, 92, 119, 0.72);",
      "  box-shadow: 0 0 14px rgba(255, 92, 119, 0.42), 0 4px 12px rgba(0, 0, 0, 0.7);",
      "}",
      ".eom-corridor-pill--bio {",
      "  color: #ddd6fe;",
      "  border: 1px solid rgba(34, 211, 238, 0.78);",
      "  box-shadow: 0 0 16px rgba(167, 139, 250, 0.55), 0 4px 12px rgba(0, 0, 0, 0.7);",
      "}",
      ".eom-corridor-pill--neutral {",
      "  color: #67e8f9;",
      "  border: 1px solid rgba(34, 211, 238, 0.55);",
      "  box-shadow: 0 0 12px rgba(34, 211, 238, 0.35), 0 4px 12px rgba(0, 0, 0, 0.7);",
      "}",

      /* Live 3D Diarized Whale Track Overlay */
      ".eom-whale-div-icon {",
      "  background: transparent !important;",
      "  border: none !important;",
      "}",
      ".eom-whale-marker {",
      "  position: relative;",
      "  width: 22px;",
      "  height: 22px;",
      "  display: flex;",
      "  align-items: center;",
      "  justify-content: center;",
      "  cursor: pointer;",
      "}",
      ".eom-whale-dot {",
      "  width: 9px;",
      "  height: 9px;",
      "  border-radius: 50%;",
      "  border: 1.5px solid #04080e;",
      "  position: relative;",
      "  z-index: 2;",
      "}",
      ".eom-whale-halo {",
      "  position: absolute;",
      "  inset: 2px;",
      "  border-radius: 50%;",
      "  border: 1px solid currentColor;",
      "  opacity: 0.6;",
      "  animation: eom-pulse-ring 2.6s cubic-bezier(0.22, 1, 0.36, 1) infinite;",
      "  pointer-events: none;",
      "}",
      ".eom-whale-tag {",
      "  position: absolute;",
      "  left: 16px;",
      "  top: 50%;",
      "  transform: translateY(-50%);",
      "  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);",
      "  font-size: 9px;",
      "  font-weight: 700;",
      "  line-height: 1;",
      "  padding: 2px 4px;",
      "  border-radius: 3px;",
      "  background: rgba(4, 10, 20, 0.88);",
      "  border: 1px solid currentColor;",
      "  white-space: nowrap;",
      "  pointer-events: none;",
      "  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.9);",
      "}",
      ".eom-whale-arrow-icon {",
      "  background: transparent !important;",
      "  border: none !important;",
      "  pointer-events: none;",
      "}",
      ".eom-whale-track {",
      "  filter: drop-shadow(0 0 4px rgba(34, 211, 238, 0.55));",
      "}",

      /* Palantir-style Compact Station Roster Rows */
      ".eom-roster-row {",
      "  width: 100%;",
      "  display: flex;",
      "  align-items: center;",
      "  gap: 8px;",
      "  padding: 6px 8px;",
      "  margin: 0;",
      "  border: 1px solid rgba(56, 189, 248, 0.12);",
      "  border-radius: 7px;",
      "  background: rgba(5, 13, 28, 0.62);",
      "  color: #d6e6f7;",
      "  text-align: left;",
      "  cursor: pointer;",
      "  transition: background-color 140ms ease, border-color 140ms ease, transform 140ms ease;",
      "  font-family: var(--font-sans, ui-sans-serif, system-ui, sans-serif);",
      "}",
      ".eom-roster-row + .eom-roster-row { margin-top: 4px; }",
      ".eom-roster-row:hover {",
      "  background: rgba(12, 29, 56, 0.84);",
      "  border-color: rgba(56, 189, 248, 0.34);",
      "}",
      ".eom-roster-row.is-active {",
      "  background: linear-gradient(90deg, rgba(34, 211, 238, 0.16) 0%, rgba(8, 22, 44, 0.9) 100%);",
      "  border-color: rgba(34, 211, 238, 0.56);",
      "  box-shadow: inset 2px 0 0 #22d3ee;",
      "  color: #f4f9ff;",
      "}",
      ".eom-roster-dot {",
      "  flex: none;",
      "  width: 8px;",
      "  height: 8px;",
      "  border-radius: 50%;",
      "  position: relative;",
      "}",
      ".eom-roster-dot--3d,",
      ".eom-roster-dot--3d_live {",
      "  background: #22d3ee;",
      "  box-shadow: 0 0 0 2px rgba(34, 211, 238, 0.25), 0 0 8px rgba(34, 211, 238, 0.8);",
      "}",
      ".eom-roster-dot--live {",
      "  background: #34d399;",
      "  box-shadow: 0 0 0 2px rgba(52, 211, 153, 0.22), 0 0 8px rgba(52, 211, 153, 0.78);",
      "}",
      ".eom-roster-dot--archive {",
      "  background: #fbbf24;",
      "  border: 1px solid #94a3b8;",
      "  box-shadow: 0 0 5px rgba(251, 191, 36, 0.4);",
      "}",
      ".eom-roster-main {",
      "  flex: 1 1 auto;",
      "  min-width: 0;",
      "  display: flex;",
      "  flex-direction: column;",
      "  gap: 1px;",
      "}",
      ".eom-roster-name {",
      "  font-size: 11.5px;",
      "  font-weight: 600;",
      "  line-height: 1.2;",
      "  white-space: nowrap;",
      "  overflow: hidden;",
      "  text-overflow: ellipsis;",
      "  color: inherit;",
      "}",
      ".eom-roster-region {",
      "  font-size: 10px;",
      "  line-height: 1.2;",
      "  white-space: nowrap;",
      "  overflow: hidden;",
      "  text-overflow: ellipsis;",
      "  color: #7f9dbb;",
      "}",
      ".eom-roster-tag {",
      "  flex: none;",
      "  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);",
      "  font-size: 9.5px;",
      "  font-weight: 600;",
      "  letter-spacing: 0.04em;",
      "  padding: 2px 6px;",
      "  border-radius: 4px;",
      "  white-space: nowrap;",
      "  font-variant-numeric: tabular-nums;",
      "  color: #9dc3e6;",
      "  background: rgba(2, 6, 15, 0.72);",
      "  border: 1px solid rgba(56, 189, 248, 0.18);",
      "}",
      ".eom-roster-row.is-active .eom-roster-tag {",
      "  color: #5eead4;",
      "  border-color: rgba(94, 234, 212, 0.36);",
      "}",

      /* Offline / No-Leaflet SVG Fallback */
      ".eom-fallback-stage {",
      "  position: relative;",
      "  width: 100%;",
      "  height: 100%;",
      "  min-height: 220px;",
      "  background: radial-gradient(ellipse 80% 70% at 50% 48%, #071426 0%, " + DEFAULT_OCEAN_BG + " 78%);",
      "  overflow: hidden;",
      "  user-select: none;",
      "}",
      ".eom-fallback-svg {",
      "  position: absolute;",
      "  inset: 0;",
      "  width: 100%;",
      "  height: 100%;",
      "  display: block;",
      "}",
      ".eom-fallback-pins {",
      "  position: absolute;",
      "  inset: 0;",
      "}",
      ".eom-fallback-pin {",
      "  position: absolute;",
      "  transform: translate(-50%, -50%);",
      "  background: transparent;",
      "  border: none;",
      "  padding: 0;",
      "  cursor: pointer;",
      "}",
      ".eom-fallback-watermark {",
      "  position: absolute;",
      "  right: 10px;",
      "  bottom: 8px;",
      "  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);",
      "  font-size: 9.5px;",
      "  letter-spacing: 0.08em;",
      "  text-transform: uppercase;",
      "  color: rgba(132, 162, 190, 0.55);",
      "  pointer-events: none;",
      "}",

      /* Keyframes */
      "@keyframes eom-pulse-ring {",
      "  0% { transform: scale(0.55); opacity: 0.9; }",
      "  75% { transform: scale(1.65); opacity: 0.08; }",
      "  100% { transform: scale(1.8); opacity: 0; }",
      "}",
      "@keyframes eom-lock-spin {",
      "  from { transform: rotate(0deg); }",
      "  to { transform: rotate(360deg); }",
      "}",
      "@keyframes eom-sofar-breathe {",
      "  0%, 100% { opacity: 0.85; }",
      "  50% { opacity: 0.42; }",
      "}",
      "@keyframes eom-corridor-flow {",
      "  from { stroke-dashoffset: 28; }",
      "  to { stroke-dashoffset: 0; }",
      "}",
      "@media (prefers-reduced-motion: reduce) {",
      "  .eom-marker-pulse, .eom-marker-lock, .eom-sofar-ring, .eom-ship-pulse, .eom-corridor-line, .eom-whale-halo { animation: none !important; }",
      "}"
    ].join("\n");

    var styleEl = document.createElement("style");
    styleEl.id = STYLE_TAG_ID;
    styleEl.textContent = css;
    (document.head || document.documentElement).appendChild(styleEl);
  }

  /* ── Marker & Tooltip Markup ─────────────────────────────────────────────── */
  function buildMarkerHtml(station, isActive) {
    var kind = station.kind || "archive";
    var cls = "eom-marker eom-marker--" + kind + (isActive ? " is-active" : "");
    var parts = ['<div class="' + cls + '" data-station="' + escapeHtml(station.id) + '">'];
    parts.push('<span class="eom-marker-lock"></span>');
    if (kind === "3d" || kind === "3d_live") {
      parts.push('<span class="eom-marker-reticle"></span>');
    }
    if (kind === "live" || kind === "3d_live") {
      parts.push('<span class="eom-marker-pulse"></span>');
    }
    if (kind === "archive") {
      parts.push('<span class="eom-marker-halo"></span>');
    }
    parts.push('<span class="eom-marker-core"></span>');
    parts.push("</div>");
    return parts.join("");
  }

  function buildTooltipHtml(station) {
    var badgeMod = station.kind === "live"
      ? " eom-tt-badge--live"
      : (station.kind === "archive" ? " eom-tt-badge--archive" : "");
    var meta = station.region + " · " + station.depthLabel +
      (station.arrayLabel ? " · " + station.arrayLabel + " array" : "");
    return [
      '<div class="eom-tt-head">',
      "  <span>" + escapeHtml(station.label) + "</span>",
      '  <span class="eom-tt-badge' + badgeMod + '">' + escapeHtml(station.badge) + "</span>",
      "</div>",
      '<div class="eom-tt-sub">' + escapeHtml(meta) + "</div>",
      '<div class="eom-tt-coords">' + escapeHtml(formatCoords(station.lat, station.lon)) + "</div>"
    ].join("");
  }

  /* ── Live AIS Ship Traffic Helpers ───────────────────────────────────────── */
  function formatShipDuration(sec) {
    var s = Number(sec);
    if (!Number.isFinite(s)) return null;
    if (s <= 0) return "Now";
    var total = Math.round(s);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var rem = total % 60;
    if (h > 0) return h + "h " + (m < 10 ? "0" : "") + m + "m";
    if (m > 0) return m + "m " + (rem < 10 ? "0" : "") + rem + "s";
    return rem + "s";
  }

  function extractVesselsFromPayload(payload) {
    if (!payload || typeof payload !== "object") return [];
    var vc = payload.vessel_check && typeof payload.vessel_check === "object"
      ? payload.vessel_check
      : (payload.data && payload.data.vessel_check && typeof payload.data.vessel_check === "object"
        ? payload.data.vessel_check
        : null);
    if (vc && Array.isArray(vc.nearby_vessels)) {
      return vc.nearby_vessels;
    }
    return [];
  }

  function normalizeVessel(raw) {
    if (!raw || typeof raw !== "object") return null;
    var lat = Number(raw.lat != null ? raw.lat : raw.latitude);
    var lon = Number(raw.lon != null ? raw.lon : (raw.lng != null ? raw.lng : raw.longitude));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

    var cogRaw = raw.cog_deg != null ? raw.cog_deg : (raw.cog != null ? raw.cog : (raw.heading_deg != null ? raw.heading_deg : raw.heading));
    var cogDeg = Number.isFinite(Number(cogRaw)) ? ((Number(cogRaw) % 360) + 360) % 360 : 0;

    var sogRaw = raw.sog_kt != null ? raw.sog_kt : (raw.sog != null ? raw.sog : (raw.speed_kt != null ? raw.speed_kt : (raw.speed_knots != null ? raw.speed_knots : raw.speed)));
    var sogKt = Number.isFinite(Number(sogRaw)) ? Math.max(0, Number(sogRaw)) : 0;

    var distRaw = raw.dist_km != null ? raw.dist_km : (raw.distance_km != null ? raw.distance_km : raw.range_km);
    var distKm = Number.isFinite(Number(distRaw)) ? Math.max(0, Number(distRaw)) : null;

    var cpaSecRaw = raw.cpa_eta_s != null ? raw.cpa_eta_s
      : (raw.eta_cpa_s != null ? raw.eta_cpa_s
        : (raw.cpa_time_s != null ? raw.cpa_time_s
          : (raw.cpa_s != null ? raw.cpa_s
            : (raw.cpa_min != null ? Number(raw.cpa_min) * 60
              : (raw.eta_s != null ? raw.eta_s : null)))));
    var cpaEtaS = (cpaSecRaw != null && Number.isFinite(Number(cpaSecRaw))) ? Number(cpaSecRaw) : null;

    var dbRaw = raw.est_rl_db != null ? raw.est_rl_db : (raw.received_level_db != null ? raw.received_level_db : (raw.rl_db != null ? raw.rl_db : raw.est_db));
    var estRlDb = (dbRaw != null && Number.isFinite(Number(dbRaw))) ? Number(dbRaw) : null;

    var statusTag = raw.status_tag ? String(raw.status_tag).toLowerCase() : "";
    var audibleNow = Boolean(raw.audible_now || statusTag === "audible_now" || statusTag === "audible");
    var tier = audibleNow
      ? "audible"
      : (statusTag === "approaching" ? "approaching" : "distant");

    var name = String(raw.name || raw.ship_name || raw.vessel_name || (raw.mmsi ? ("MMSI " + raw.mmsi) : "UNKNOWN VESSEL")).trim();

    return {
      name: name,
      lat: lat,
      lon: lon,
      cogDeg: cogDeg,
      sogKt: sogKt,
      distKm: distKm,
      cpaEtaS: cpaEtaS,
      estRlDb: estRlDb,
      audibleNow: audibleNow,
      statusTag: statusTag || tier,
      tier: tier
    };
  }

  function projectPointKm(lat, lon, bearingDeg, distKm) {
    var rad = (bearingDeg * Math.PI) / 180;
    var dLat = (distKm * Math.cos(rad)) / 111.32;
    var cosLat = Math.max(Math.abs(Math.cos((lat * Math.PI) / 180)), 0.12);
    var dLon = (distKm * Math.sin(rad)) / (111.32 * cosLat);
    return [lat + dLat, lon + dLon];
  }

  function buildShipMarkerHtml(v) {
    var cls = "eom-ship-marker eom-ship-marker--" + v.tier;
    var parts = ['<div class="' + cls + '">'];
    if (v.audibleNow) {
      parts.push('<span class="eom-ship-pulse"></span>');
    }
    parts.push(
      '<svg class="eom-ship-chevron" viewBox="0 0 18 18" style="transform:rotate(' + v.cogDeg.toFixed(1) + 'deg)" aria-hidden="true">' +
        '<path d="M9 1.5 L15 15.5 L9 12.2 L3 15.5 Z" fill="currentColor" stroke="#04080e" stroke-width="1.2" stroke-linejoin="round" />' +
      "</svg>"
    );
    parts.push("</div>");
    return parts.join("");
  }

  function buildShipTooltipHtml(v) {
    var parts = [escapeHtml(v.name.toUpperCase())];
    parts.push(v.sogKt.toFixed(1) + " kt");
    if (v.distKm != null) {
      parts.push(v.distKm.toFixed(1) + " km");
    }
    if (v.cpaEtaS != null) {
      var durStr = formatShipDuration(v.cpaEtaS);
      if (durStr) {
        parts.push(durStr === "Now" ? "CPA Now" : ("CPA in " + durStr));
      }
    }
    var dbSeg = v.estRlDb != null ? ("Est. " + Math.round(v.estRlDb) + " dB") : "";
    var tagTxt = v.audibleNow
      ? "AUDIBLE NOW"
      : (v.tier === "approaching" ? "APPROACHING" : "DISTANT");
    var tagHtml = '<span class="eom-ship-tt-tag eom-ship-tt-tag--' + v.tier + '">(' + tagTxt + ")</span>";
    if (dbSeg) {
      parts.push(dbSeg + " " + tagHtml);
    } else {
      parts.push(tagHtml);
    }
    return '<div class="eom-ship-tt-line">' + parts.join(" &middot; ") + "</div>";
  }

  function resolveStationCoords(activeStation, fallbackKey) {
    if (activeStation && typeof activeStation === "object" && Number.isFinite(Number(activeStation.lat)) && Number.isFinite(Number(activeStation.lon))) {
      return { lat: Number(activeStation.lat), lon: Number(activeStation.lon) };
    }
    if (typeof activeStation === "string" && STATIONS[activeStation]) {
      return { lat: STATIONS[activeStation].lat, lon: STATIONS[activeStation].lon };
    }
    if (fallbackKey && STATIONS[fallbackKey]) {
      return { lat: STATIONS[fallbackKey].lat, lon: STATIONS[fallbackKey].lon };
    }
    return null;
  }

  /* ── Salish Sea Multi-Node Corroboration Corridor Helpers ────────────────── */
  function resolveSalishStation(val) {
    if (!val) return null;
    if (typeof val === "object") {
      if (Number.isFinite(Number(val.lat)) && Number.isFinite(Number(val.lon))) {
        return {
          id: val.id || val.preset || val.station || "salish_node",
          label: val.label || val.name || val.station || "Salish Node",
          lat: Number(val.lat),
          lon: Number(val.lon)
        };
      }
      var nested = val.preset || val.station || val.id || val.name || val.node;
      if (nested) return resolveSalishStation(nested);
      return null;
    }
    var raw = String(val).trim();
    if (STATIONS[raw]) return STATIONS[raw];
    var low = raw.toLowerCase();
    if (low.indexOf("bush") >= 0) return STATIONS.orcasound_bush_point_live;
    if (low.indexOf("townsend") >= 0 || low === "pt" || low === "pt_townsend") return STATIONS.orcasound_port_townsend_live;
    if (low.indexOf("lab") >= 0 || low.indexOf("haro") >= 0 || low === "orcasound") return STATIONS.orcasound_lab_live;
    return null;
  }

  function normalizeCorridor(corroborateData) {
    if (!corroborateData || typeof corroborateData !== "object") return null;
    if (corroborateData.ok === false) return null;

    var src = corroborateData;
    if (Array.isArray(corroborateData.pairs) && corroborateData.pairs.length > 0 && !corroborateData.node_a && !corroborateData.station_a) {
      var firstPair = corroborateData.pairs[0];
      if (firstPair && typeof firstPair === "object") {
        src = Object.assign({}, corroborateData, firstPair);
      }
    } else if (corroborateData.best_pair && typeof corroborateData.best_pair === "object") {
      src = Object.assign({}, corroborateData, corroborateData.best_pair);
    } else if (corroborateData.corridor && typeof corroborateData.corridor === "object") {
      src = Object.assign({}, corroborateData, corroborateData.corridor);
    }

    var attr = String(src.attribution || corroborateData.attribution || "").toLowerCase().trim();
    var isShip = attr === "ais_ship_candidate" || attr === "ais_ship_confirmed";
    var isTone = attr === "unverified_tonal_match" || attr === "corroborated_biological_candidate";
    var explicitCorroborated = Boolean(
      src.corroborated ||
      corroborateData.corroborated ||
      src.is_corroborated ||
      isShip ||
      isTone
    );

    if (!explicitCorroborated) return null;

    var stA = resolveSalishStation(src.node_a || src.station_a || src.from_station || src.source_station);
    var stB = resolveSalishStation(src.node_b || src.station_b || src.to_station || src.target_station);

    if ((!stA || !stB) && Array.isArray(src.pair) && src.pair.length >= 2) {
      stA = stA || resolveSalishStation(src.pair[0]);
      stB = stB || resolveSalishStation(src.pair[1]);
    }
    if ((!stA || !stB) && Array.isArray(src.stations) && src.stations.length >= 2) {
      stA = stA || resolveSalishStation(src.stations[0]);
      stB = stB || resolveSalishStation(src.stations[1]);
    }
    if ((!stA || !stB) && Array.isArray(src.nodes) && src.nodes.length >= 2) {
      stA = stA || resolveSalishStation(src.nodes[0]);
      stB = stB || resolveSalishStation(src.nodes[1]);
    }
    if (!stA || !stB || stA.id === stB.id) {
      stA = STATIONS.orcasound_bush_point_live;
      stB = STATIONS.orcasound_port_townsend_live;
    }

    var freqRaw = src.freq_hz != null ? src.freq_hz
      : (src.peak_freq_hz != null ? src.peak_freq_hz
        : (src.matched_freq_hz != null ? src.matched_freq_hz
          : (src.shared_freq_hz != null ? src.shared_freq_hz : src.tonal_hz)));
    var freqHz = (freqRaw != null && Number.isFinite(Number(freqRaw))) ? Number(freqRaw) : null;

    var snrRaw = src.delta_snr_db != null ? src.delta_snr_db
      : (src.snr_diff_db != null ? src.snr_diff_db
        : (src.corroboration_snr_db != null ? src.corroboration_snr_db : src.snr_db));
    var deltaSnrDb = (snrRaw != null && Number.isFinite(Number(snrRaw))) ? Number(snrRaw) : null;

    var vesselObj = src.matched_vessel || src.ais_vessel || src.vessel || null;
    var vesselName = String(
      src.vessel_name ||
      src.ship_name ||
      (vesselObj && typeof vesselObj === "object" ? (vesselObj.name || vesselObj.ship_name || vesselObj.vessel_name || "") : (vesselObj || "")) ||
      ""
    ).trim();

    var mode = isShip ? "ship" : (isTone ? "bio" : "neutral");
    var labelParts = [];
    if (isTone) {
      labelParts.push("Shared tone · source unknown");
      if (freqHz != null) labelParts.push(freqHz.toFixed(1) + " Hz");
      if (deltaSnrDb != null) labelParts.push("ΔSNR " + (deltaSnrDb >= 0 ? "+" : "") + deltaSnrDb.toFixed(1) + " dB");
    } else {
      if (freqHz != null) labelParts.push(freqHz.toFixed(1) + " Hz");
      if (deltaSnrDb != null) labelParts.push("ΔSNR " + (deltaSnrDb >= 0 ? "+" : "") + deltaSnrDb.toFixed(1) + " dB");
      if (vesselName) labelParts.push(vesselName.toUpperCase());
      if (!labelParts.length) {
        labelParts.push(isShip ? "Nearby AIS vessel" : "Multi-Node Corroboration");
      }
    }

    return {
      stationA: stA,
      stationB: stB,
      attribution: attr || "corroborated",
      mode: mode,
      label: labelParts.join(" · "),
      midLat: (stA.lat + stB.lat) / 2,
      midLon: (stA.lon + stB.lon) / 2
    };
  }

  function ensureShipLegendItem(containerEl) {
    if (typeof document === "undefined" || !containerEl) return;
    var pane = containerEl.parentElement;
    var legend = pane ? pane.querySelector(".map-legend") : document.querySelector(".map-legend");
    if (!legend) return;
    if (legend.textContent && legend.textContent.indexOf("Live Ship (AIS)") >= 0) return;
    var item = document.createElement("span");
    item.innerHTML = '<i class="lg lg--amber"></i>Live Ship (AIS)';
    var cursorReadout = legend.querySelector(".map-cursor-readout");
    if (cursorReadout) {
      legend.insertBefore(item, cursorReadout);
    } else {
      legend.appendChild(item);
    }
  }

  /* ── Roster Builder ──────────────────────────────────────────────────────── */
  function buildRoster(rosterEl, countEl, onSelect) {
    var rowMap = Object.create(null);

    if (countEl) {
      countEl.textContent = String(STATION_KEYS.length);
    }

    if (!rosterEl) {
      return {
        setActive: function () {},
        destroy: function () {}
      };
    }

    rosterEl.innerHTML = "";
    var frag = document.createDocumentFragment();

    STATION_KEYS.forEach(function (key) {
      var st = STATIONS[key];
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "eom-roster-row";
      btn.setAttribute("data-preset", key);
      btn.setAttribute("aria-pressed", "false");
      btn.title = st.label + " — " + st.region + " (" + st.depthLabel + ")";

      var dot = document.createElement("span");
      dot.className = "eom-roster-dot eom-roster-dot--" + st.kind;
      dot.setAttribute("aria-hidden", "true");

      var main = document.createElement("span");
      main.className = "eom-roster-main";

      var nameEl = document.createElement("span");
      nameEl.className = "eom-roster-name";
      nameEl.textContent = st.label;

      var regionEl = document.createElement("span");
      regionEl.className = "eom-roster-region";
      regionEl.textContent = st.region;

      main.appendChild(nameEl);
      main.appendChild(regionEl);

      var tag = document.createElement("span");
      tag.className = "eom-roster-tag";
      tag.textContent = st.shortTag || (st.depthLabel + " · " + st.badge);

      btn.appendChild(dot);
      btn.appendChild(main);
      btn.appendChild(tag);

      btn.addEventListener("click", function () {
        if (typeof onSelect === "function") {
          onSelect(key);
        }
      });

      rowMap[key] = btn;
      frag.appendChild(btn);
    });

    rosterEl.appendChild(frag);

    return {
      setActive: function (presetKey) {
        STATION_KEYS.forEach(function (key) {
          var row = rowMap[key];
          if (!row) return;
          var active = key === presetKey;
          row.classList.toggle("is-active", active);
          row.setAttribute("aria-pressed", active ? "true" : "false");
        });
      },
      destroy: function () {
        rosterEl.innerHTML = "";
      }
    };
  }

  /* ── Offline / No-Leaflet Grid Fallback ──────────────────────────────────── */
  function createFallbackMap(containerEl, opts, rosterApi) {
    var onSelectPreset = typeof opts.onSelectPreset === "function" ? opts.onSelectPreset : function () {};
    var cursorEl = opts.cursorEl || null;

    var state = {
      activeKey: null,
      activePayload: null,
      ships: [],
      shipStation: null,
      corridor: null,
      centerLat: THEATERS.global.center[0],
      centerLon: THEATERS.global.center[1],
      zoom: THEATERS.global.zoom,
      destroyed: false
    };

    containerEl.innerHTML = "";
    containerEl.classList.add("eom-host", "eom-grid-fallback");

    var stage = document.createElement("div");
    stage.className = "eom-fallback-stage";

    var svgNS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "eom-fallback-svg");
    svg.setAttribute("viewBox", "0 0 1000 500");
    svg.setAttribute("preserveAspectRatio", "none");

    var pinsLayer = document.createElement("div");
    pinsLayer.className = "eom-fallback-pins";

    var watermark = document.createElement("div");
    watermark.className = "eom-fallback-watermark";
    watermark.textContent = "TACTICAL BATHYMETRIC GRID";

    stage.appendChild(svg);
    stage.appendChild(pinsLayer);
    stage.appendChild(watermark);
    containerEl.appendChild(stage);

    function getViewportBounds() {
      var spanLon = Math.max(2.2, 340 / Math.pow(1.68, Math.max(0, state.zoom - 1)));
      var spanLat = Math.max(1.2, spanLon * 0.48);
      return {
        minLon: state.centerLon - spanLon / 2,
        maxLon: state.centerLon + spanLon / 2,
        minLat: Math.max(-85, state.centerLat - spanLat / 2),
        maxLat: Math.min(85, state.centerLat + spanLat / 2)
      };
    }

    function project(lat, lon) {
      var b = getViewportBounds();
      var x = ((lon - b.minLon) / (b.maxLon - b.minLon)) * 100;
      var y = ((b.maxLat - lat) / (b.maxLat - b.minLat)) * 100;
      return { x: x, y: y };
    }

    function unproject(nx, ny) {
      var b = getViewportBounds();
      return {
        lon: b.minLon + nx * (b.maxLon - b.minLon),
        lat: b.maxLat - ny * (b.maxLat - b.minLat)
      };
    }

    function render() {
      if (state.destroyed) return;

      // Render lat/lon tactical graticule + optional SOFAR ring
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      var b = getViewportBounds();
      var step = state.zoom >= 9 ? 0.5 : (state.zoom >= 6 ? 5 : 30);

      for (var lon = Math.ceil(b.minLon / step) * step; lon <= b.maxLon; lon += step) {
        var px = ((lon - b.minLon) / (b.maxLon - b.minLon)) * 1000;
        var vLine = document.createElementNS(svgNS, "line");
        vLine.setAttribute("x1", px.toFixed(1));
        vLine.setAttribute("y1", "0");
        vLine.setAttribute("x2", px.toFixed(1));
        vLine.setAttribute("y2", "500");
        vLine.setAttribute("stroke", "rgba(34, 211, 238, 0.12)");
        vLine.setAttribute("stroke-width", "1");
        svg.appendChild(vLine);
      }

      for (var lat = Math.ceil(b.minLat / step) * step; lat <= b.maxLat; lat += step) {
        var py = ((b.maxLat - lat) / (b.maxLat - b.minLat)) * 500;
        var hLine = document.createElementNS(svgNS, "line");
        hLine.setAttribute("x1", "0");
        hLine.setAttribute("y1", py.toFixed(1));
        hLine.setAttribute("x2", "1000");
        hLine.setAttribute("y2", py.toFixed(1));
        hLine.setAttribute("stroke", "rgba(34, 211, 238, 0.12)");
        hLine.setAttribute("stroke-width", "1");
        svg.appendChild(hLine);
      }

      if (state.activeStation && isSofarActive(state.activePayload)) {
        var st = state.activeStation;
        var p = project(st.lat, st.lon);
        var cx = p.x * 10;
        var cy = p.y * 5;
        var radii = computeSofarRadii(st, state.activePayload);
        var degLat = radii.outer / 111320;
        var rPx = Math.max(18, Math.min(220, (degLat / (b.maxLat - b.minLat)) * 500));

        var ring = document.createElementNS(svgNS, "circle");
        ring.setAttribute("cx", cx.toFixed(1));
        ring.setAttribute("cy", cy.toFixed(1));
        ring.setAttribute("r", rPx.toFixed(1));
        ring.setAttribute("fill", "rgba(34, 211, 238, 0.06)");
        ring.setAttribute("stroke", "#22d3ee");
        ring.setAttribute("stroke-width", "1.4");
        ring.setAttribute("stroke-dasharray", "6 6");
        ring.setAttribute("class", "eom-sofar-ring");
        svg.appendChild(ring);
      }

      if (state.corridor) {
        var cA = project(state.corridor.stationA.lat, state.corridor.stationA.lon);
        var cB = project(state.corridor.stationB.lat, state.corridor.stationB.lon);
        var cLine = document.createElementNS(svgNS, "line");
        cLine.setAttribute("x1", (cA.x * 10).toFixed(1));
        cLine.setAttribute("y1", (cA.y * 5).toFixed(1));
        cLine.setAttribute("x2", (cB.x * 10).toFixed(1));
        cLine.setAttribute("y2", (cB.y * 5).toFixed(1));
        cLine.setAttribute("stroke", state.corridor.mode === "ship" ? "#ff6b6b" : (state.corridor.mode === "bio" ? "#a78bfa" : "#22d3ee"));
        cLine.setAttribute("stroke-width", "2.4");
        cLine.setAttribute("stroke-dasharray", "8 6");
        cLine.setAttribute("class", "eom-corridor-line eom-corridor-line--" + state.corridor.mode);
        svg.appendChild(cLine);
      }

      // Render clickable markers
      pinsLayer.innerHTML = "";
      STATION_KEYS.forEach(function (key) {
        var station = key === state.activeKey ? state.activeStation : STATIONS[key];
        var pos = project(station.lat, station.lon);
        if (pos.x < -8 || pos.x > 108 || pos.y < -8 || pos.y > 108) return;

        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "eom-fallback-pin";
        if (key === state.activeKey) btn.style.zIndex = "1";
        btn.style.left = pos.x.toFixed(2) + "%";
        btn.style.top = pos.y.toFixed(2) + "%";
        btn.title = station.label + " · " + station.region + " (" + station.depthLabel + ")";
        btn.innerHTML = buildMarkerHtml(station, key === state.activeKey);
        btn.addEventListener("click", function () {
          onSelectPreset(key);
        });
        pinsLayer.appendChild(btn);
      });
    }

    function onMouseMove(ev) {
      if (!cursorEl) return;
      var rect = stage.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var nx = (ev.clientX - rect.left) / rect.width;
      var ny = (ev.clientY - rect.top) / rect.height;
      var ll = unproject(nx, ny);
      cursorEl.textContent = formatCoords(ll.lat, ll.lon);
    }

    function onMouseLeave() {
      if (!cursorEl) return;
      var st = state.activeStation;
      cursorEl.textContent = st
        ? formatCoords(st.lat, st.lon)
        : formatCoords(state.centerLat, state.centerLon);
    }

    stage.addEventListener("mousemove", onMouseMove);
    stage.addEventListener("mouseleave", onMouseLeave);

    if (cursorEl) {
      cursorEl.textContent = formatCoords(state.centerLat, state.centerLon);
    }
    render();

    return {
      setActivePreset: function (presetKey, payload) {
        if (state.destroyed) return;
        activateStation(state, presetKey, payload);
        rosterApi.setActive(state.activeKey);
        if (state.activeStation) {
          var st = state.activeStation;
          state.centerLat = st.lat;
          state.centerLon = st.lon;
          state.zoom = st.defaultZoom || 7;
          if (cursorEl) cursorEl.textContent = formatCoords(st.lat, st.lon);
        }
        state.ships = extractVesselsFromPayload(payload);
        state.shipStation = state.activeStation;
        render();
      },
      focusStation: function (presetKey, card) {
        var offset = focusOffset(state, presetKey, stage, card);
        if (!offset) return false;
        var st = state.activeStation;
        state.zoom = st.defaultZoom || 7;
        var bounds = getViewportBounds();
        state.centerLat = st.lat + offset.y / stage.clientHeight * (bounds.maxLat - bounds.minLat);
        state.centerLon = st.lon - offset.x / stage.clientWidth * (bounds.maxLon - bounds.minLon);
        if (cursorEl) cursorEl.textContent = formatCoords(st.lat, st.lon);
        render();
        return true;
      },
      setShips: function (vessels, activeStation) {
        if (state.destroyed) return;
        state.ships = Array.isArray(vessels) ? vessels : [];
        state.shipStation = activeStation || state.activeStation;
        render();
      },
      setCorridor: function (corroborateData) {
        if (state.destroyed) return;
        state.corridor = normalizeCorridor(corroborateData);
        render();
      },
      flyToTheater: function (theaterKey) {
        if (state.destroyed) return;
        var th = resolveTheater(theaterKey);
        state.centerLat = th.center[0];
        state.centerLon = th.center[1];
        state.zoom = th.zoom;
        render();
      },
      invalidateSize: function () {
        render();
      },
      destroy: function () {
        if (state.destroyed) return;
        state.destroyed = true;
        stage.removeEventListener("mousemove", onMouseMove);
        stage.removeEventListener("mouseleave", onMouseLeave);
        rosterApi.destroy();
        containerEl.innerHTML = "";
        containerEl.classList.remove("eom-host", "eom-grid-fallback");
      }
    };
  }

  /* ── Primary Leaflet Map Factory ─────────────────────────────────────────── */
  function createMap(containerEl, opts) {
    ensureStyles();

    var options = opts && typeof opts === "object" ? opts : {};
    var onSelectPreset = typeof options.onSelectPreset === "function" ? options.onSelectPreset : function () {};
    var cursorEl = options.cursorEl || null;
    var rosterEl = options.rosterEl || null;
    var countEl = options.countEl || null;

    var rosterApi = buildRoster(rosterEl, countEl, function (presetKey) {
      onSelectPreset(presetKey);
    });

    if (!containerEl) {
      return {
        setActivePreset: function (presetKey) { rosterApi.setActive(mapKey(presetKey)); },
        focusStation: function () { return false; },
        setShips: function () {},
        setCorridor: function () {},
        flyToTheater: function () {},
        invalidateSize: function () {},
        destroy: function () { rosterApi.destroy(); }
      };
    }

    ensureShipLegendItem(containerEl);

    var L = root.L;
    if (!L || typeof L.map !== "function") {
      return createFallbackMap(containerEl, options, rosterApi);
    }

    containerEl.classList.add("eom-host");

    var map = L.map(containerEl, {
      center: THEATERS.global.center,
      zoom: THEATERS.global.zoom,
      minZoom: 2,
      maxZoom: 15,
      zoomControl: false,
      attributionControl: false,
      worldCopyJump: true,
      preferCanvas: false
    });

    var tileErrorCount = 0;
    var tileLayer = L.tileLayer(TILE_URL, {
      maxNativeZoom: 13,
      maxZoom: 18,
      crossOrigin: true
    });

    tileLayer.on("tileerror", function () {
      tileErrorCount += 1;
      if (tileErrorCount >= 2) {
        containerEl.classList.add("eom-grid-fallback");
      }
    });

    tileLayer.on("tileload", function () {
      if (tileErrorCount > 0) {
        tileErrorCount = 0;
        containerEl.classList.remove("eom-grid-fallback");
      }
    });

    tileLayer.addTo(map);

    var state = {
      activeKey: null,
      activePayload: null,
      destroyed: false
    };

    var markers = Object.create(null);
    var sofarLayer = L.layerGroup().addTo(map);
    var shipLayer = L.layerGroup().addTo(map);
    var corridorLayer = L.layerGroup().addTo(map);
    var whaleLayerGroup = L.layerGroup().addTo(map);

    function makeDivIcon(station, isActive) {
      return L.divIcon({
        className: "eom-div-icon",
        html: buildMarkerHtml(station, isActive),
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });
    }

    // Create all 9 station markers
    STATION_KEYS.forEach(function (key) {
      var station = STATIONS[key];
      var marker = L.marker([station.lat, station.lon], {
        icon: makeDivIcon(station, false),
        title: station.label,
        riseOnHover: true,
        keyboard: true
      });

      marker.bindTooltip(buildTooltipHtml(station), {
        direction: "top",
        offset: [0, -14],
        opacity: 0.98,
        className: "eom-tooltip"
      });

      marker.on("click", function () {
        onSelectPreset(key);
      });

      marker.addTo(map);
      markers[key] = marker;
    });

    function updateSofarRings(station, payload) {
      sofarLayer.clearLayers();
      if (!station || !isSofarActive(payload)) return;

      var radii = computeSofarRadii(station, payload);
      var latlng = [station.lat, station.lon];

      // Outer SOFAR propagation contour
      L.circle(latlng, {
        radius: radii.outer,
        color: "#22d3ee",
        weight: 1.4,
        opacity: 0.72,
        dashArray: "7 7",
        fillColor: "#22d3ee",
        fillOpacity: 0.05,
        interactive: false,
        className: "eom-sofar-ring"
      }).addTo(sofarLayer);

      // Inner acoustic wavefront ring
      L.circle(latlng, {
        radius: radii.inner,
        color: "#5eead4",
        weight: 1,
        opacity: 0.45,
        dashArray: "3 6",
        fillColor: "#5eead4",
        fillOpacity: 0.03,
        interactive: false
      }).addTo(sofarLayer);
    }

    function updateShips(vessels, activeStation) {
      shipLayer.clearLayers();
      if (!Array.isArray(vessels) || !vessels.length) return;

      var stCoords = resolveStationCoords(activeStation, state.activeKey);

      for (var i = 0; i < vessels.length; i++) {
        var v = normalizeVessel(vessels[i]);
        if (!v) continue;

        var strokeColor = v.audibleNow
          ? "#ff5c77"
          : (v.tier === "approaching" ? "#fbbf24" : "#94a3b8");

        // 1. Projected 10-minute heading vector ahead of the ship in its cog_deg direction
        if (v.sogKt > 0.2) {
          var dist10MinKm = (v.sogKt * 1.852) / 6.0;
          var endPt = projectPointKm(v.lat, v.lon, v.cogDeg, dist10MinKm);
          L.polyline([[v.lat, v.lon], endPt], {
            color: strokeColor,
            weight: v.audibleNow ? 2.0 : 1.5,
            opacity: v.audibleNow ? 0.85 : (v.tier === "approaching" ? 0.7 : 0.45),
            interactive: false
          }).addTo(shipLayer);
        }

        // 2. Dashed acoustic propagation line from ship to active hydrophone when audible or approaching
        if (stCoords && (v.audibleNow || v.statusTag === "approaching")) {
          L.polyline([[v.lat, v.lon], [stCoords.lat, stCoords.lon]], {
            color: v.audibleNow ? "#ff5c77" : "#fbbf24",
            weight: v.audibleNow ? 1.6 : 1.2,
            opacity: v.audibleNow ? 0.72 : 0.48,
            dashArray: "5 6",
            interactive: false
          }).addTo(shipLayer);
        }

        // 3. Oriented amber/coral ship chevron marker rotated to cog_deg
        var shipIcon = L.divIcon({
          className: "eom-ship-div-icon",
          html: buildShipMarkerHtml(v),
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        });

        var shipMarker = L.marker([v.lat, v.lon], {
          icon: shipIcon,
          title: v.name,
          zIndexOffset: v.audibleNow ? 850 : (v.tier === "approaching" ? 700 : 500),
          riseOnHover: true
        });

        shipMarker.bindTooltip(buildShipTooltipHtml(v), {
          direction: "top",
          offset: [0, -12],
          opacity: 0.98,
          className: "eom-tooltip"
        });

        shipMarker.addTo(shipLayer);
      }
    }

    function updateCorridor(corroborateData) {
      corridorLayer.clearLayers();
      var corr = normalizeCorridor(corroborateData);
      if (!corr) return;

      var ptA = [corr.stationA.lat, corr.stationA.lon];
      var ptB = [corr.stationB.lat, corr.stationB.lon];
      var glowColor = corr.mode === "ship" ? "#ff5c77" : (corr.mode === "bio" ? "#a78bfa" : "#22d3ee");
      var dashColor = corr.mode === "ship" ? "#fbbf24" : (corr.mode === "bio" ? "#22d3ee" : "#5eead4");

      // Soft outer glow corridor
      L.polyline([ptA, ptB], {
        color: glowColor,
        weight: 6.5,
        opacity: 0.24,
        interactive: false
      }).addTo(corridorLayer);

      // Glowing dashed multi-node corroboration corridor
      L.polyline([ptA, ptB], {
        color: dashColor,
        weight: 2.6,
        opacity: 0.94,
        dashArray: "8 6",
        interactive: false,
        className: "eom-corridor-line eom-corridor-line--" + corr.mode
      }).addTo(corridorLayer);

      // Midpoint tactical label pill
      var midIcon = L.divIcon({
        className: "eom-corridor-label-icon",
        html: '<div class="eom-corridor-pill eom-corridor-pill--' + corr.mode + '">' + escapeHtml(corr.label) + "</div>",
        iconSize: [0, 0],
        iconAnchor: [0, 0]
      });

      L.marker([corr.midLat, corr.midLon], {
        icon: midIcon,
        interactive: false,
        zIndexOffset: 920
      }).addTo(corridorLayer);
    }

    function updateWhales(station, payload) {
      whaleLayerGroup.clearLayers();
      if (!station || !payload || !payload.is_3d || !Array.isArray(payload.whales) || payload.whales.length === 0) {
        return;
      }

      var whales = payload.whales.slice(0, 8);
      for (var i = 0; i < whales.length; i++) {
        var w = whales[i];
        if (!w || typeof w !== "object") continue;

        var azStartRaw = Number(w.az_start_deg);
        var azEndRaw = Number(w.az_end_deg);
        if (!Number.isFinite(azStartRaw) && !Number.isFinite(azEndRaw)) continue;
        var azStart = Number.isFinite(azStartRaw) ? ((azStartRaw % 360) + 360) % 360 : ((azEndRaw % 360) + 360) % 360;
        var azEnd = Number.isFinite(azEndRaw) ? ((azEndRaw % 360) + 360) % 360 : azStart;

        var rawDistM = Number(w.dist_median_m);
        var hasReportedDist = Number.isFinite(rawDistM) && rawDistM > 0;
        var clampedDistM = hasReportedDist
          ? Math.max(400, Math.min(3000, rawDistM))
          : Math.max(400, Math.min(3000, 950 + (i % 6) * 320));
        // Visual offset scaled so all 6 whales remain legible around the array reticle at zoom 10–12
        var visualKm = (clampedDistM / 1000) * 1.35;

        var clusterNum = Number.isFinite(Number(w.cluster_id)) ? Math.floor(Number(w.cluster_id)) : i;
        var colorIdx = ((clusterNum % WHALE_CLUSTER_COLORS.length) + WHALE_CLUSTER_COLORS.length) % WHALE_CLUSTER_COLORS.length;
        var color = WHALE_CLUSTER_COLORS[colorIdx];
        var label = String(w.whale_id || ("W" + i));

        // Shortest signed azimuth sweep from azStart -> azEnd
        var dAz = ((azEnd - azStart + 540) % 360) - 180;
        var hasSweep = Math.abs(dAz) >= 1.5;

        var endPt = projectPointKm(station.lat, station.lon, azEnd, visualKm);
        var startPt = projectPointKm(station.lat, station.lon, azStart, visualKm);

        // Short curved swim track from az_start_deg -> az_end_deg
        if (hasSweep) {
          var steps = 8;
          var arcPts = [];
          for (var s = 0; s <= steps; s++) {
            var frac = s / steps;
            var azCur = azStart + dAz * frac;
            var bulge = 1 + 0.08 * Math.sin(frac * Math.PI);
            arcPts.push(projectPointKm(station.lat, station.lon, azCur, visualKm * bulge));
          }
          L.polyline(arcPts, {
            color: color,
            weight: 2.2,
            opacity: 0.88,
            interactive: false,
            className: "eom-whale-track"
          }).addTo(whaleLayerGroup);

          // Faint start-of-window anchor dot
          L.circleMarker(startPt, {
            radius: 2.5,
            color: color,
            weight: 1,
            opacity: 0.7,
            fillColor: color,
            fillOpacity: 0.55,
            interactive: false
          }).addTo(whaleLayerGroup);

          // Directional swim arrowhead near endPt along tangent direction
          var prevPt = arcPts[steps - 1];
          var headingRad = Math.atan2(
            (endPt[1] - prevPt[1]) * Math.max(Math.abs(Math.cos((station.lat * Math.PI) / 180)), 0.12),
            endPt[0] - prevPt[0]
          );
          var headingDeg = (headingRad * 180) / Math.PI;
          var arrowIcon = L.divIcon({
            className: "eom-whale-arrow-icon",
            html:
              '<svg width="12" height="12" viewBox="0 0 12 12" style="transform:rotate(' + headingDeg.toFixed(1) + 'deg);display:block;overflow:visible">' +
                '<path d="M6 1 L10 9.5 L6 7.5 L2 9.5 Z" fill="' + color + '" stroke="#04080e" stroke-width="0.9" />' +
              "</svg>",
            iconSize: [12, 12],
            iconAnchor: [6, 6]
          });
          L.marker(endPt, {
            icon: arrowIcon,
            interactive: false,
            zIndexOffset: 760
          }).addTo(whaleLayerGroup);
        } else {
          // Stationary / single-click bearing ray tick from array toward whale
          var innerPt = projectPointKm(station.lat, station.lon, azEnd, visualKm * 0.55);
          L.polyline([innerPt, endPt], {
            color: color,
            weight: 1.5,
            opacity: 0.55,
            dashArray: "3 4",
            interactive: false
          }).addTo(whaleLayerGroup);
        }

        // Glowing cluster-colored whale dot + W0..W5 label
        var whaleIcon = L.divIcon({
          className: "eom-whale-div-icon",
          html:
            '<div class="eom-whale-marker" style="color:' + color + '">' +
              '<span class="eom-whale-halo"></span>' +
              '<span class="eom-whale-dot" style="background:' + color + ';box-shadow:0 0 9px ' + color + '"></span>' +
              '<span class="eom-whale-tag" style="color:' + color + '">' + escapeHtml(label) + "</span>" +
            "</div>",
          iconSize: [22, 22],
          iconAnchor: [11, 11]
        });

        var nClicks = Number.isFinite(Number(w.n_clicks)) ? Number(w.n_clicks) : null;
        var sweepStr = (dAz >= 0 ? "+" : "") + dAz.toFixed(1) + "°";
        var subParts = [
          "Az " + azStart.toFixed(0) + "° &rarr; " + azEnd.toFixed(0) + "° (" + sweepStr + ")"
        ];
        if (nClicks != null) subParts.push(nClicks + " clicks");
        var distLine = hasReportedDist
          ? ("Local offset ~" + Math.round(clampedDistM) + " m · array-local bearing")
          : "Array-local bearing · schematic local offset";

        var ttHtml = [
          '<div class="eom-tt-head">',
          "  <span>" + escapeHtml(label) + " · 3D Whale Track</span>",
          '  <span class="eom-tt-badge">ARRAY-LOCAL</span>',
          "</div>",
          '<div class="eom-tt-sub">' + subParts.join(" · ") + "</div>",
          '<div class="eom-tt-coords">' + escapeHtml(distLine) + "</div>"
        ].join("");

        var whaleMarker = L.marker(endPt, {
          icon: whaleIcon,
          title: label + " (array-local bearing)",
          zIndexOffset: 820,
          riseOnHover: true
        });
        whaleMarker.bindTooltip(ttHtml, {
          direction: "top",
          offset: [0, -10],
          opacity: 0.98,
          className: "eom-tooltip"
        });
        whaleMarker.addTo(whaleLayerGroup);
      }
    }

    function updateCursorForStation(key) {
      if (!cursorEl) return;
      var st = key && key === state.activeKey ? state.activeStation : null;
      if (st) {
        cursorEl.textContent = formatCoords(st.lat, st.lon);
      } else {
        var c = map.getCenter();
        cursorEl.textContent = formatCoords(c.lat, c.lng);
      }
    }

    function onMapMouseMove(ev) {
      if (!cursorEl || !ev || !ev.latlng) return;
      cursorEl.textContent = formatCoords(ev.latlng.lat, ev.latlng.lng);
    }

    function onMapMouseOut() {
      updateCursorForStation(state.activeKey);
    }

    map.on("mousemove", onMapMouseMove);
    map.on("mouseout", onMapMouseOut);

    // Keep Leaflet sized cleanly if container resizes
    var resizeObserver = null;
    if (typeof root.ResizeObserver === "function") {
      resizeObserver = new root.ResizeObserver(function () {
        if (!state.destroyed) {
          map.invalidateSize({ animate: false });
        }
      });
      resizeObserver.observe(containerEl);
    }

    updateCursorForStation(null);

    function smoothView(center, zoom) {
      if (prefersReducedMotion()) {
        map.setView(center, zoom, { animate: false });
      } else {
        map.flyTo(center, zoom, {
          duration: 1.05,
          easeLinearity: 0.25
        });
      }
    }

    function updateStationMarker(marker, station, active) {
      marker.setLatLng([station.lat, station.lon]);
      marker.setTooltipContent(buildTooltipHtml(station));
      marker.setIcon(makeDivIcon(station, active));
      marker.setZIndexOffset(active ? 1000 : 0);
      var element = marker.getElement();
      if (element) {
        element.title = station.label;
        element.setAttribute("aria-label", station.label);
      }
    }

    return {
      setActivePreset: function (presetKey, payload) {
        if (state.destroyed) return;
        var prevKey = state.activeKey;
        activateStation(state, presetKey, payload);
        var nextKey = state.activeKey;

        if (prevKey && prevKey !== nextKey && markers[prevKey]) {
          updateStationMarker(markers[prevKey], STATIONS[prevKey], false);
        }

        if (nextKey && markers[nextKey]) {
          var station = state.activeStation;
          updateStationMarker(markers[nextKey], station, true);
          updateSofarRings(station, payload);
          updateCursorForStation(nextKey);

          var targetZoom = station.defaultZoom || 7;
          // If SOFAR ring is active on a deep station, frame the propagation ring cleanly
          if (isSofarActive(payload) && station.depthM >= 2000) {
            targetZoom = Math.min(targetZoom, 5);
          }
          smoothView([station.lat, station.lon], targetZoom);
          updateShips(extractVesselsFromPayload(payload), station);
          updateWhales(station, payload);
        } else {
          updateSofarRings(null, null);
          updateShips(extractVesselsFromPayload(payload), null);
          updateWhales(null, null);
          updateCursorForStation(null);
        }

        rosterApi.setActive(nextKey);
      },

      focusStation: function (presetKey, card) {
        var offset = focusOffset(state, presetKey, containerEl, card);
        if (!offset || !markers[state.activeKey]) return false;
        var zoom = state.activeStation.defaultZoom || 7;
        // Cancel the previous animated theater/ring framing before positioning
        // this instrument. Only an explicit caller may recenter after a pan.
        map.stop();
        map.invalidateSize({animate: false, pan: false});
        var point = map.project(markers[state.activeKey].getLatLng(), zoom);
        map.setView(map.unproject(point.subtract([offset.x, offset.y]), zoom), zoom, {animate: false});
        updateCursorForStation(state.activeKey);
        return true;
      },

      setShips: function (vessels, activeStation) {
        if (state.destroyed) return;
        updateShips(vessels, activeStation);
      },

      setCorridor: function (corroborateData) {
        if (state.destroyed) return;
        updateCorridor(corroborateData);
      },

      flyToTheater: function (theaterKey) {
        if (state.destroyed) return;
        var theater = resolveTheater(theaterKey);
        smoothView(theater.center, theater.zoom);
      },

      invalidateSize: function () {
        if (state.destroyed) return;
        map.invalidateSize({ animate: false });
      },

      destroy: function () {
        if (state.destroyed) return;
        state.destroyed = true;
        if (resizeObserver) {
          resizeObserver.disconnect();
          resizeObserver = null;
        }
        map.off("mousemove", onMapMouseMove);
        map.off("mouseout", onMapMouseOut);
        sofarLayer.clearLayers();
        shipLayer.clearLayers();
        corridorLayer.clearLayers();
        whaleLayerGroup.clearLayers();
        map.remove();
        rosterApi.destroy();
        containerEl.classList.remove("eom-host", "eom-grid-fallback");
      }
    };
  }

  root.EarOceanMap = {
    STATIONS: STATIONS,
    THEATERS: THEATERS,
    mapKey: mapKey,
    createMap: createMap
  };
})(typeof window !== "undefined" ? window : globalThis);
