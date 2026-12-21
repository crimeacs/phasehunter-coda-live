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

  /* ── 9 Verified Hydrophone & 3C OBS Stations ─────────────────────────────── */
  var STATIONS = {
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
      label: "MBARI 256 kHz 3-Whale",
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
      "@media (prefers-reduced-motion: reduce) {",
      "  .eom-marker-pulse, .eom-marker-lock, .eom-sofar-ring { animation: none !important; }",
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

      if (state.activeKey && STATIONS[state.activeKey] && isSofarActive(state.activePayload)) {
        var st = STATIONS[state.activeKey];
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

      // Render clickable markers
      pinsLayer.innerHTML = "";
      STATION_KEYS.forEach(function (key) {
        var station = STATIONS[key];
        var pos = project(station.lat, station.lon);
        if (pos.x < -8 || pos.x > 108 || pos.y < -8 || pos.y > 108) return;

        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "eom-fallback-pin";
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
      var st = state.activeKey ? STATIONS[state.activeKey] : null;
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
        state.activeKey = STATIONS[presetKey] ? presetKey : null;
        state.activePayload = payload || null;
        rosterApi.setActive(state.activeKey);
        if (state.activeKey) {
          var st = STATIONS[state.activeKey];
          state.centerLat = st.lat;
          state.centerLon = st.lon;
          state.zoom = st.defaultZoom || 7;
          if (cursorEl) cursorEl.textContent = formatCoords(st.lat, st.lon);
        }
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
        setActivePreset: function (presetKey) { rosterApi.setActive(presetKey); },
        flyToTheater: function () {},
        invalidateSize: function () {},
        destroy: function () { rosterApi.destroy(); }
      };
    }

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

    function updateCursorForStation(key) {
      if (!cursorEl) return;
      var st = key && STATIONS[key] ? STATIONS[key] : null;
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

    return {
      setActivePreset: function (presetKey, payload) {
        if (state.destroyed) return;
        var prevKey = state.activeKey;
        var nextKey = STATIONS[presetKey] ? presetKey : null;
        state.activeKey = nextKey;
        state.activePayload = payload || null;

        if (prevKey && prevKey !== nextKey && markers[prevKey]) {
          markers[prevKey].setIcon(makeDivIcon(STATIONS[prevKey], false));
          markers[prevKey].setZIndexOffset(0);
        }

        if (nextKey && markers[nextKey]) {
          var station = STATIONS[nextKey];
          markers[nextKey].setIcon(makeDivIcon(station, true));
          markers[nextKey].setZIndexOffset(1000);
          updateSofarRings(station, payload);
          updateCursorForStation(nextKey);

          var targetZoom = station.defaultZoom || 7;
          // If SOFAR ring is active on a deep station, frame the propagation ring cleanly
          if (isSofarActive(payload) && station.depthM >= 2000) {
            targetZoom = Math.min(targetZoom, 5);
          }
          smoothView([station.lat, station.lon], targetZoom);
        } else {
          updateSofarRings(null, null);
          updateCursorForStation(null);
        }

        rosterApi.setActive(nextKey);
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
        map.remove();
        rosterApi.destroy();
        containerEl.classList.remove("eom-host", "eom-grid-fallback");
      }
    };
  }

  root.EarOceanMap = {
    STATIONS: STATIONS,
    THEATERS: THEATERS,
    createMap: createMap
  };
})(typeof window !== "undefined" ? window : globalThis);
