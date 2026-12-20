/* PhaseHunter-Coda Live — Interactive 60 fps 3D Ocean Sphere (Pure Canvas 2D)
 * Zero external CDN, zero Three.js, zero build step. Vanilla ES2019.
 * Attaches to window.WhaleUI.Sphere3D = { createSphere3D, CLUSTER_PALETTE, azElToUnitVec, detectMode }.
 */
(function (global) {
  'use strict';

  var TWO_PI = Math.PI * 2;
  var DEG_TO_RAD = Math.PI / 180;
  var RAD_TO_DEG = 180 / Math.PI;
  var CAM_DIST = 4.6;
  var DEFAULT_YAW = -0.58;
  var DEFAULT_PITCH = 0.34;
  var DEFAULT_ZOOM = 1.0;
  var MIN_ZOOM = 0.62;
  var MAX_ZOOM = 1.85;
  var MIN_PITCH = -1.28;
  var MAX_PITCH = 1.28;
  var AUTO_SPIN_RAD_S = 0.11;
  var IDLE_RESUME_MS = 5200;
  var TRAIL_MAX_GAP_S = 2.0;
  var CLICK_ACTIVE_S = 0.24;
  var CLICK_AFTERGLOW_S = 1.35;
  var OMNI_WAVE_LIFE_S = 2.15;

  /* Bioluminescent multi-whale palette */
  var CLUSTER_PALETTE = [
    { hex: '#22d3ee', rgb: [34, 211, 238], name: 'Cyan' },
    { hex: '#34d399', rgb: [52, 211, 153], name: 'Emerald' },
    { hex: '#a78bfa', rgb: [167, 139, 250], name: 'Violet' },
    { hex: '#fbbf24', rgb: [251, 191, 36], name: 'Amber' },
    { hex: '#fb7185', rgb: [251, 113, 133], name: 'Rose' },
    { hex: '#60a5fa', rgb: [96, 165, 250], name: 'Blue' }
  ];

  /* Regular tetrahedron centered at origin (circumradius ~0.12) */
  var TETRA_R = 0.125;
  var TETRA_VERTS = (function () {
    var invS3 = 1 / Math.sqrt(3);
    var raw = [
      { x: 0, y: 1, z: 0, label: 'Top' },
      { x: 0, y: -1 / 3, z: (2 * Math.sqrt(2)) / 3, label: 'A' },
      { x: Math.sqrt(2 / 3), y: -1 / 3, z: -Math.sqrt(2) / 3, label: 'B' },
      { x: -Math.sqrt(2 / 3), y: -1 / 3, z: -Math.sqrt(2) / 3, label: 'C' }
    ];
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var v = raw[i];
      var len = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) || invS3;
      out.push({
        x: (v.x / len) * TETRA_R,
        y: (v.y / len) * TETRA_R,
        z: (v.z / len) * TETRA_R,
        label: v.label
      });
    }
    return out;
  })();

  var TETRA_EDGES = [
    [0, 1], [0, 2], [0, 3],
    [1, 2], [2, 3], [3, 1]
  ];

  /* Precomputed unit-circle trig table for smooth wireframe rings */
  var RING_SEGMENTS = 72;
  var RING_COS = new Float32Array(RING_SEGMENTS + 1);
  var RING_SIN = new Float32Array(RING_SEGMENTS + 1);
  (function () {
    for (var i = 0; i <= RING_SEGMENTS; i++) {
      var a = (i / RING_SEGMENTS) * TWO_PI;
      RING_COS[i] = Math.cos(a);
      RING_SIN[i] = Math.sin(a);
    }
  })();

  /* Deterministic marine-snow / starfield depth particles */
  var PARTICLE_COUNT = 88;
  var PARTICLES = (function () {
    var arr = [];
    var seed = 133791;
    function rand() {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    for (var i = 0; i < PARTICLE_COUNT; i++) {
      var u = rand() * 2 - 1;
      var theta = rand() * TWO_PI;
      var r = 1.08 + rand() * 1.15;
      var s = Math.sqrt(Math.max(0, 1 - u * u));
      arr.push({
        x: s * Math.cos(theta) * r,
        y: u * r,
        z: s * Math.sin(theta) * r,
        size: 0.7 + rand() * 1.35,
        alpha: 0.14 + rand() * 0.34,
        phase: rand() * TWO_PI,
        tint: i % 5 === 0 ? '#a78bfa' : (i % 3 === 0 ? '#5eead4' : '#bae6fd')
      });
    }
    return arr;
  })();

  function isFiniteNum(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function rgba(rgb, a) {
    return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + clamp(a, 0, 1).toFixed(3) + ')';
  }

  function azElToUnitVec(azDeg, elDeg) {
    var az = azDeg * DEG_TO_RAD;
    var el = elDeg * DEG_TO_RAD;
    var cosEl = Math.cos(el);
    return {
      ux: cosEl * Math.sin(az),
      uy: Math.sin(el),
      uz: cosEl * Math.cos(az)
    };
  }

  function unitVecToAzEl(ux, uy, uz) {
    var el = Math.asin(clamp(uy, -1, 1)) * RAD_TO_DEG;
    var az = Math.atan2(ux, uz) * RAD_TO_DEG;
    az = ((az % 360) + 360) % 360;
    return { azDeg: az, elDeg: el };
  }

  function hasClickDirection(c) {
    if (!c || typeof c !== 'object') {
      return false;
    }
    if (isFiniteNum(c.ux) && isFiniteNum(c.uy) && isFiniteNum(c.uz)) {
      var len2 = c.ux * c.ux + c.uy * c.uy + c.uz * c.uz;
      if (len2 > 1e-8) {
        return true;
      }
    }
    return isFiniteNum(c.az_deg) && isFiniteNum(c.el_deg);
  }

  function detectMode(data) {
    if (!data || typeof data !== 'object') {
      return 'idle';
    }
    var explicit = data.localization_mode;
    if (explicit === '3d_tetrahedral_array' || explicit === 'omnidirectional_range_proxy') {
      return explicit;
    }
    var clicks = Array.isArray(data.clicks) ? data.clicks : [];
    for (var i = 0; i < clicks.length; i++) {
      if (hasClickDirection(clicks[i])) {
        return '3d_tetrahedral_array';
      }
    }
    return 'omnidirectional_range_proxy';
  }

  function getClusterKey(item) {
    if (!item || typeof item !== 'object') {
      return 0;
    }
    if (item.cluster_id !== undefined && item.cluster_id !== null && item.cluster_id !== '') {
      return item.cluster_id;
    }
    if (item.whale_id !== undefined && item.whale_id !== null && item.whale_id !== '') {
      return item.whale_id;
    }
    return 0;
  }

  function clusterColorIdx(key) {
    if (typeof key === 'number' && isFinite(key)) {
      return ((Math.floor(key) % CLUSTER_PALETTE.length) + CLUSTER_PALETTE.length) % CLUSTER_PALETTE.length;
    }
    var s = String(key);
    var m = s.match(/(\d+)\s*$/);
    if (m) {
      return parseInt(m[1], 10) % CLUSTER_PALETTE.length;
    }
    var h = 0;
    for (var i = 0; i < s.length; i++) {
      h = (h * 31 + s.charCodeAt(i)) >>> 0;
    }
    return h % CLUSTER_PALETTE.length;
  }

  function niceRoundMax(val) {
    if (!isFiniteNum(val) || val <= 0) {
      return 1000;
    }
    var tiers = [25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000, 2500, 3000, 5000, 7500, 10000];
    for (var i = 0; i < tiers.length; i++) {
      if (val <= tiers[i]) {
        return tiers[i];
      }
    }
    return Math.ceil(val / 2500) * 2500;
  }

  function fmtRangeLabel(m) {
    if (m >= 1000 && m % 1000 === 0) {
      return (m / 1000) + ' km';
    }
    return Math.round(m) + ' m';
  }

  function quantile(sorted, q) {
    if (!sorted.length) {
      return NaN;
    }
    if (sorted.length === 1) {
      return sorted[0];
    }
    var pos = (sorted.length - 1) * q;
    var lo = Math.floor(pos);
    var hi = Math.min(sorted.length - 1, lo + 1);
    var frac = pos - lo;
    return sorted[lo] * (1 - frac) + sorted[hi] * frac;
  }

  function getClickTime(c) {
    if (isFiniteNum(c.t)) {
      return c.t;
    }
    if (isFiniteNum(c.t_s)) {
      return c.t_s;
    }
    if (isFiniteNum(c.time_s)) {
      return c.time_s;
    }
    return 0;
  }

  function getClickProb(c) {
    if (isFiniteNum(c.p)) {
      return clamp(c.p, 0, 1);
    }
    if (isFiniteNum(c.prob)) {
      return clamp(c.prob, 0, 1);
    }
    if (isFiniteNum(c.confidence)) {
      return clamp(c.confidence, 0, 1);
    }
    return 0.72;
  }

  function createGlowSprite(rgb, innerWhite) {
    if (typeof document === 'undefined') {
      return null;
    }
    var sz = 64;
    var off = document.createElement('canvas');
    off.width = sz;
    off.height = sz;
    var g = off.getContext('2d');
    if (!g) {
      return null;
    }
    var half = sz / 2;
    var grad = g.createRadialGradient(half, half, 0, half, half, half);
    if (innerWhite) {
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.18, rgba(rgb, 0.92));
      grad.addColorStop(0.45, rgba(rgb, 0.34));
      grad.addColorStop(0.75, rgba(rgb, 0.08));
      grad.addColorStop(1, rgba(rgb, 0));
    } else {
      grad.addColorStop(0, rgba(rgb, 0.9));
      grad.addColorStop(0.28, rgba(rgb, 0.45));
      grad.addColorStop(0.62, rgba(rgb, 0.12));
      grad.addColorStop(1, rgba(rgb, 0));
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, sz, sz);
    return off;
  }

  function createSphere3D(canvas, opts) {
    if (!canvas || !canvas.getContext) {
      throw new Error('createSphere3D requires a valid HTMLCanvasElement');
    }
    opts = opts || {};

    var ctx = canvas.getContext('2d');
    var parent = canvas.parentNode && canvas.parentNode.nodeType === 1 ? canvas.parentNode : null;

    var options = {
      autoSpin: opts.autoSpin !== undefined ? Boolean(opts.autoSpin) : true,
      showTrails: opts.showTrails !== undefined ? Boolean(opts.showTrails) : true,
      showLabels: opts.showLabels !== undefined ? Boolean(opts.showLabels) : true,
      showGrid: opts.showGrid !== undefined ? Boolean(opts.showGrid) : true,
      highlightCluster: opts.highlightCluster !== undefined ? opts.highlightCluster : null,
      selectedClickIdx: isFiniteNum(opts.selectedClickIdx) ? Math.floor(opts.selectedClickIdx) : -1
    };

    var showTooltip = opts.showTooltip !== false;
    var showSwitchButton = opts.showSwitchButton !== false && typeof opts.onSwitchTo3D === 'function';
    var switchButtonLabel = opts.switchButtonLabel || 'Switch to Norway 3D Array (s09_norway_3d)';
    var onHoverClick = typeof opts.onHoverClick === 'function' ? opts.onHoverClick : null;
    var onSelectClick = typeof opts.onSelectClick === 'function' ? opts.onSelectClick : null;
    var onSwitchTo3D = typeof opts.onSwitchTo3D === 'function' ? opts.onSwitchTo3D : null;

    /* Offscreen cached glow sprites (zero GC, fast blit) */
    var glowSprites = [];
    var haloSprites = [];
    for (var pi = 0; pi < CLUSTER_PALETTE.length; pi++) {
      glowSprites.push(createGlowSprite(CLUSTER_PALETTE[pi].rgb, true));
      haloSprites.push(createGlowSprite(CLUSTER_PALETTE[pi].rgb, false));
    }
    var neutralGlow = createGlowSprite([186, 230, 253], true);

    /* Media query: prefers-reduced-motion */
    var mqReduced = null;
    var reducedMotion = false;
    function syncReducedMotion() {
      reducedMotion = Boolean(mqReduced && mqReduced.matches);
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
      syncReducedMotion();
    }

    /* Viewport metrics */
    var cssW = 0;
    var cssH = 0;
    var dpr = 1;
    var cx = 0;
    var cy = 0;
    var baseRadius = 120;

    /* Orbit camera state */
    var yaw = DEFAULT_YAW;
    var pitch = DEFAULT_PITCH;
    var zoom = DEFAULT_ZOOM;
    var targetYaw = DEFAULT_YAW;
    var targetPitch = DEFAULT_PITCH;
    var targetZoom = DEFAULT_ZOOM;
    var resetAnimating = false;
    var velYaw = 0;
    var velPitch = 0;
    var userDragging = false;
    var lastInteractMs = 0;
    var userSpinPausedUntil = 0;

    /* Cached trig per frame */
    var cosY = Math.cos(yaw);
    var sinY = Math.sin(yaw);
    var cosP = Math.cos(pitch);
    var sinP = Math.sin(pitch);
    var projScale = baseRadius * zoom;

    /* Preallocated projection scratch objects */
    var scratchP = { sx: 0, sy: 0, rx: 0, ry: 0, rz: 0, depth: 0, scale: 1 };
    var scratchP2 = { sx: 0, sy: 0, rx: 0, ry: 0, rz: 0, depth: 0, scale: 1 };
    var projPool = [];
    var sortOrder = [];
    var tetraProj = [
      { sx: 0, sy: 0, rz: 0 },
      { sx: 0, sy: 0, rz: 0 },
      { sx: 0, sy: 0, rz: 0 },
      { sx: 0, sy: 0, rz: 0 }
    ];

    /* Pointer tracking (supports drag + pinch-to-zoom) */
    var activePointers = {};
    var pointerCount = 0;
    var dragPointerId = null;
    var dragStartX = 0;
    var dragStartY = 0;
    var lastPointerX = 0;
    var lastPointerY = 0;
    var lastPinchDist = 0;
    var dragMoved = false;
    var hoverX = -9999;
    var hoverY = -9999;
    var hoverActive = false;
    var hoveredClickIdx = -1;
    var lastNotifiedHoverIdx = -2;

    /* Dataset state */
    var rawData = null;
    var mode = 'idle';
    var clicks = [];
    var codas = [];
    var trailSegs = [];
    var clusterList = [];
    var counts = { total: 0, directional: 0, clusters: 0 };
    var durationS = 6.0;
    var distScaleMax = 1000;
    var hasAnyDist = false;
    var hasAnyMag = false;
    var metaStation = '';
    var metaSource = '';
    var metaPreset = '';

    /* Timing state */
    var playheadGetter = null;
    var manualPlayheadS = 0;
    var playheadS = 0;
    var animTime = 0;
    var rafId = 0;
    var lastFrameMs = 0;
    var destroyed = false;
    var needsStaticDraw = true;
    var origTouchAction = canvas.style.touchAction;
    var origCursor = canvas.style.cursor;
    var origParentPos = parent ? parent.style.position : '';
    var modifiedParentPos = false;

    canvas.style.touchAction = 'none';
    canvas.style.cursor = 'grab';

    /* Optional floating tooltip & Switch-to-3D pill button inside parent */
    var tooltipEl = null;
    var switchBtnEl = null;
    var switchBtnWrap = null;

    function ensureParentPositioned() {
      if (!parent || typeof window === 'undefined' || !window.getComputedStyle) {
        return;
      }
      var pos = window.getComputedStyle(parent).position;
      if (pos === 'static') {
        parent.style.position = 'relative';
        modifiedParentPos = true;
      }
    }

    if (parent && showTooltip && typeof document !== 'undefined') {
      ensureParentPositioned();
      tooltipEl = document.createElement('div');
      tooltipEl.className = 'ph-canvas-tooltip ph-sphere-tooltip';
      tooltipEl.setAttribute('role', 'status');
      tooltipEl.setAttribute('aria-live', 'polite');
      tooltipEl.style.position = 'absolute';
      tooltipEl.style.zIndex = '8';
      tooltipEl.style.pointerEvents = 'none';
      tooltipEl.style.display = 'none';
      tooltipEl.style.maxWidth = '248px';
      tooltipEl.style.padding = '8px 10px';
      tooltipEl.style.borderRadius = '8px';
      tooltipEl.style.border = '1px solid rgba(94, 234, 212, 0.36)';
      tooltipEl.style.background = 'rgba(4, 12, 26, 0.92)';
      tooltipEl.style.color = '#ecf5ff';
      tooltipEl.style.fontFamily = 'ui-monospace, "SF Mono", Menlo, monospace';
      tooltipEl.style.fontSize = '11px';
      tooltipEl.style.lineHeight = '1.42';
      tooltipEl.style.boxShadow = '0 10px 26px rgba(0, 3, 10, 0.8)';
      parent.appendChild(tooltipEl);
    }

    function onSwitchClick(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (onSwitchTo3D) {
        onSwitchTo3D('s09_norway_3d');
      }
    }

    if (parent && showSwitchButton && typeof document !== 'undefined') {
      ensureParentPositioned();
      switchBtnWrap = document.createElement('div');
      switchBtnWrap.className = 'ph-sphere-switch-wrap';
      switchBtnWrap.style.position = 'absolute';
      switchBtnWrap.style.left = '50%';
      switchBtnWrap.style.bottom = '36px';
      switchBtnWrap.style.transform = 'translateX(-50%)';
      switchBtnWrap.style.zIndex = '7';
      switchBtnWrap.style.display = 'none';
      switchBtnWrap.style.pointerEvents = 'auto';

      switchBtnEl = document.createElement('button');
      switchBtnEl.type = 'button';
      switchBtnEl.className = 'ph-btn ph-btn-sm ph-sphere-switch-btn';
      switchBtnEl.textContent = switchButtonLabel;
      switchBtnEl.style.cursor = 'pointer';
      switchBtnEl.style.whiteSpace = 'nowrap';
      switchBtnEl.style.padding = '7px 14px';
      switchBtnEl.style.borderRadius = '999px';
      switchBtnEl.style.border = '1px solid rgba(34, 211, 238, 0.48)';
      switchBtnEl.style.background = 'linear-gradient(180deg, rgba(12, 42, 68, 0.92), rgba(5, 20, 38, 0.94))';
      switchBtnEl.style.color = '#ecf5ff';
      switchBtnEl.style.fontFamily = 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      switchBtnEl.style.fontSize = '12px';
      switchBtnEl.style.fontWeight = '600';
      switchBtnEl.style.letterSpacing = '0.01em';
      switchBtnEl.style.boxShadow = '0 0 22px -6px rgba(34, 211, 238, 0.55), 0 8px 20px rgba(0, 4, 12, 0.72)';
      switchBtnEl.addEventListener('click', onSwitchClick);

      switchBtnWrap.appendChild(switchBtnEl);
      parent.appendChild(switchBtnWrap);
    }

    function syncSwitchButtonVisibility() {
      if (!switchBtnWrap) {
        return;
      }
      switchBtnWrap.style.display = mode === 'omnidirectional_range_proxy' ? 'block' : 'none';
    }

    function updateTrig() {
      cosY = Math.cos(yaw);
      sinY = Math.sin(yaw);
      cosP = Math.cos(pitch);
      sinP = Math.sin(pitch);
      projScale = baseRadius * zoom;
    }

    function projectPoint(x, y, z, out) {
      var rx = x * cosY + z * sinY;
      var z1 = -x * sinY + z * cosY;
      var ry = y * cosP - z1 * sinP;
      var rz = y * sinP + z1 * cosP;
      var denom = CAM_DIST - rz;
      if (denom < 0.35) {
        denom = 0.35;
      }
      var persp = CAM_DIST / denom;
      out.rx = rx;
      out.ry = ry;
      out.rz = rz;
      out.depth = rz;
      out.scale = persp;
      out.sx = cx + rx * projScale * persp;
      out.sy = cy - ry * projScale * persp;
      return out;
    }

    function distToRNorm(distM) {
      return 0.28 + 0.67 * clamp(distM / distScaleMax, 0, 1);
    }

    function ensureProjPool(n) {
      while (projPool.length < n) {
        projPool.push({
          idx: 0,
          sx: 0,
          sy: 0,
          rz: 0,
          scale: 1,
          orbR: 3,
          age: 999,
          highlight: 1
        });
      }
      if (sortOrder.length !== n) {
        sortOrder.length = n;
      }
      for (var i = 0; i < n; i++) {
        sortOrder[i] = i;
      }
    }

    function setData(data) {
      rawData = data && typeof data === 'object' ? data : null;
      mode = detectMode(rawData);
      clicks = [];
      codas = [];
      trailSegs = [];
      clusterList = [];
      counts = { total: 0, directional: 0, clusters: 0 };
      hasAnyDist = false;
      hasAnyMag = false;
      distScaleMax = 1000;
      metaStation = '';
      metaSource = '';
      metaPreset = '';
      hoveredClickIdx = -1;
      options.selectedClickIdx = -1;
      hideTooltip();

      if (!rawData) {
        durationS = 6.0;
        syncSwitchButtonVisibility();
        markDirty();
        return;
      }

      if (rawData.station) {
        metaStation = String(rawData.station);
      }
      if (rawData.source_label) {
        metaSource = String(rawData.source_label);
      }
      if (rawData.preset) {
        metaPreset = String(rawData.preset);
      }

      var rawClicks = Array.isArray(rawData.clicks) ? rawData.clicks : [];
      var rawCodas = Array.isArray(rawData.codas) ? rawData.codas : [];

      var maxT = 0;
      var dists = [];
      var mags = [];
      var i;
      for (i = 0; i < rawClicks.length; i++) {
        var rc = rawClicks[i];
        if (!rc || typeof rc !== 'object') {
          continue;
        }
        var t = getClickTime(rc);
        if (t > maxT) {
          maxT = t;
        }
        if (isFiniteNum(rc.dist_m) && rc.dist_m > 0) {
          dists.push(rc.dist_m);
        }
        if (isFiniteNum(rc.mag_db)) {
          mags.push(rc.mag_db);
        }
      }

      if (dists.length > 0) {
        hasAnyDist = true;
        dists.sort(function (a, b) { return a - b; });
        var q95 = dists.length >= 4 ? quantile(dists, 0.95) : dists[dists.length - 1];
        distScaleMax = niceRoundMax(q95 * 1.12);
      }

      var magLo = 0;
      var magHi = 1;
      if (mags.length > 0) {
        hasAnyMag = true;
        mags.sort(function (a, b) { return a - b; });
        if (mags.length >= 4) {
          magLo = quantile(mags, 0.05);
          magHi = quantile(mags, 0.95);
        } else {
          magLo = mags[0];
          magHi = mags[mags.length - 1];
        }
        if (magHi - magLo < 3) {
          var mid = (magLo + magHi) * 0.5;
          magLo = mid - 6;
          magHi = mid + 6;
        }
      }

      var clusterMap = Object.create(null);
      var clusterBuckets = Object.create(null);
      var directionalCount = 0;

      for (i = 0; i < rawClicks.length; i++) {
        var c = rawClicks[i];
        if (!c || typeof c !== 'object') {
          continue;
        }
        var ct = getClickTime(c);
        var cp = getClickProb(c);
        var cKey = getClusterKey(c);
        var cKeyStr = String(cKey);
        var colIdx = clusterColorIdx(cKey);

        if (!clusterMap[cKeyStr]) {
          clusterMap[cKeyStr] = {
            key: cKey,
            keyStr: cKeyStr,
            colorIdx: colIdx,
            count: 0
          };
          clusterList.push(clusterMap[cKeyStr]);
        }
        clusterMap[cKeyStr].count++;

        var magDb = isFiniteNum(c.mag_db) ? c.mag_db : null;
        var magNorm = magDb !== null ? clamp((magDb - magLo) / (magHi - magLo), 0, 1) : cp;
        var energy = clamp(0.62 * magNorm + 0.38 * cp, 0.05, 1);

        var hasDist = isFiniteNum(c.dist_m) && c.dist_m > 0;
        var distM = hasDist ? c.dist_m : null;

        var isDir = false;
        var ux = 0;
        var uy = 0;
        var uz = 0;
        var azDeg = null;
        var elDeg = null;

        if (mode === '3d_tetrahedral_array') {
          if (isFiniteNum(c.ux) && isFiniteNum(c.uy) && isFiniteNum(c.uz)) {
            var ulen = Math.sqrt(c.ux * c.ux + c.uy * c.uy + c.uz * c.uz);
            if (ulen > 1e-6) {
              ux = c.ux / ulen;
              uy = c.uy / ulen;
              uz = c.uz / ulen;
              var inv = unitVecToAzEl(ux, uy, uz);
              azDeg = isFiniteNum(c.az_deg) ? c.az_deg : inv.azDeg;
              elDeg = isFiniteNum(c.el_deg) ? c.el_deg : inv.elDeg;
              isDir = true;
            }
          }
          if (!isDir && isFiniteNum(c.az_deg) && isFiniteNum(c.el_deg)) {
            var v = azElToUnitVec(c.az_deg, c.el_deg);
            ux = v.ux;
            uy = v.uy;
            uz = v.uz;
            azDeg = ((c.az_deg % 360) + 360) % 360;
            elDeg = clamp(c.el_deg, -90, 90);
            isDir = true;
          }
        }

        if (isDir) {
          directionalCount++;
        }
        var rNorm = hasDist ? distToRNorm(distM) : 0.88;
        var item = {
          origIdx: i,
          t: ct,
          p: cp,
          magDb: magDb,
          magNorm: magNorm,
          energy: energy,
          hasDist: hasDist,
          distM: distM,
          isDir: isDir,
          ux: ux,
          uy: uy,
          uz: uz,
          x: ux * rNorm,
          y: uy * rNorm,
          z: uz * rNorm,
          rNorm: rNorm,
          azDeg: azDeg,
          elDeg: elDeg,
          clusterKey: cKey,
          clusterKeyStr: cKeyStr,
          colorIdx: colIdx,
          raw: c
        };
        var idx = clicks.length;
        clicks.push(item);

        if (isDir) {
          if (!clusterBuckets[cKeyStr]) {
            clusterBuckets[cKeyStr] = [];
          }
          clusterBuckets[cKeyStr].push(idx);
        }
      }

      /* Sort cluster legend stably */
      clusterList.sort(function (a, b) {
        var an = typeof a.key === 'number';
        var bn = typeof b.key === 'number';
        if (an && bn) {
          return a.key - b.key;
        }
        return a.keyStr < b.keyStr ? -1 : (a.keyStr > b.keyStr ? 1 : 0);
      });

      /* Precompute curved 3D sonar trail segments per cluster */
      if (mode === '3d_tetrahedral_array') {
        var bucketKeys = Object.keys(clusterBuckets);
        for (var bi = 0; bi < bucketKeys.length; bi++) {
          var arr = clusterBuckets[bucketKeys[bi]];
          arr.sort(function (a, b) { return clicks[a].t - clicks[b].t; });
          for (var j = 1; j < arr.length; j++) {
            var a = clicks[arr[j - 1]];
            var b = clicks[arr[j]];
            var dt = b.t - a.t;
            if (dt >= 0 && dt <= TRAIL_MAX_GAP_S) {
              var mx = (a.x + b.x) * 0.5;
              var my = (a.y + b.y) * 0.5;
              var mz = (a.z + b.z) * 0.5;
              var mLen = Math.sqrt(mx * mx + my * my + mz * mz);
              var avgR = (a.rNorm + b.rNorm) * 0.5;
              /* Gently bow midpoint along sphere shell so tracks sweep cleanly around array */
              if (mLen > 0.08) {
                var targetR = Math.min(0.96, avgR * 1.045);
                var lift = (targetR / mLen);
                mx *= lift;
                my *= lift;
                mz *= lift;
              }
              trailSegs.push({
                a: arr[j - 1],
                b: arr[j],
                ax: a.x, ay: a.y, az: a.z,
                mx: mx, my: my, mz: mz,
                bx: b.x, by: b.y, bz: b.z,
                t0: a.t,
                t1: b.t,
                colorIdx: a.colorIdx,
                clusterKeyStr: a.clusterKeyStr
              });
            }
          }
        }
      }

      /* Normalize optional codas */
      for (i = 0; i < rawCodas.length; i++) {
        var cd = rawCodas[i];
        if (!cd || typeof cd !== 'object') {
          continue;
        }
        var ts = isFiniteNum(cd.t_start) ? cd.t_start : (isFiniteNum(cd.start_s) ? cd.start_s : (isFiniteNum(cd.t) ? cd.t : NaN));
        if (!isFiniteNum(ts)) {
          continue;
        }
        var te = isFiniteNum(cd.t_end) ? cd.t_end : (isFiniteNum(cd.end_s) ? cd.end_s : ts + 0.9);
        if (te < ts) {
          te = ts;
        }
        if (te > maxT) {
          maxT = te;
        }
        var cdKey = getClusterKey(cd);
        var cdPattern = cd.rhythm_code || cd.pattern || '';
        var cdN = isFiniteNum(cd.n_clicks) ? cd.n_clicks : (isFiniteNum(cd.click_count) ? cd.click_count : null);
        var cdP = isFiniteNum(cd.p) ? clamp(cd.p, 0, 1) : (isFiniteNum(cd.confidence) ? clamp(cd.confidence, 0, 1) : 0.8);
        codas.push({
          tStart: ts,
          tEnd: te,
          clusterKey: cdKey,
          clusterKeyStr: String(cdKey),
          colorIdx: clusterColorIdx(cdKey),
          pattern: cdPattern ? String(cdPattern) : '',
          nClicks: cdN,
          p: cdP
        });
      }

      durationS = isFiniteNum(rawData.duration_s) && rawData.duration_s > 0
        ? rawData.duration_s
        : Math.max(6.0, maxT + 0.5);

      counts = {
        total: clicks.length,
        directional: directionalCount,
        clusters: clusterList.length
      };

      ensureProjPool(clicks.length);
      syncSwitchButtonVisibility();
      markDirty();
    }

    function setPlayheadGetter(fn) {
      playheadGetter = typeof fn === 'function' ? fn : null;
      markDirty();
    }

    function setPlayhead(tS) {
      if (isFiniteNum(tS)) {
        manualPlayheadS = Math.max(0, tS);
        playheadS = manualPlayheadS;
        markDirty();
      }
    }

    function setAutoSpin(enabled) {
      options.autoSpin = Boolean(enabled);
      if (options.autoSpin) {
        userSpinPausedUntil = 0;
      }
      markDirty();
    }

    function setOptions(next) {
      if (!next || typeof next !== 'object') {
        return;
      }
      if (next.autoSpin !== undefined) {
        options.autoSpin = Boolean(next.autoSpin);
        if (options.autoSpin) {
          userSpinPausedUntil = 0;
        }
      }
      if (next.showTrails !== undefined) {
        options.showTrails = Boolean(next.showTrails);
      }
      if (next.showLabels !== undefined) {
        options.showLabels = Boolean(next.showLabels);
      }
      if (next.showGrid !== undefined) {
        options.showGrid = Boolean(next.showGrid);
      }
      if (next.highlightCluster !== undefined) {
        options.highlightCluster = next.highlightCluster;
      }
      if (next.selectedClickIdx !== undefined) {
        options.selectedClickIdx = isFiniteNum(next.selectedClickIdx) ? Math.floor(next.selectedClickIdx) : -1;
      }
      markDirty();
    }

    function resetView() {
      targetYaw = DEFAULT_YAW;
      targetPitch = DEFAULT_PITCH;
      targetZoom = DEFAULT_ZOOM;
      velYaw = 0;
      velPitch = 0;
      userSpinPausedUntil = 0;
      if (reducedMotion) {
        yaw = DEFAULT_YAW;
        pitch = DEFAULT_PITCH;
        zoom = DEFAULT_ZOOM;
        resetAnimating = false;
      } else {
        resetAnimating = true;
      }
      markDirty();
    }

    function resize() {
      var rect = canvas.getBoundingClientRect();
      var w = Math.round(rect.width);
      var h = Math.round(rect.height);
      if (w <= 0 || h <= 0) {
        cssW = 0;
        cssH = 0;
        return;
      }
      var nextDpr = Math.min(typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1, 2);
      var pxW = Math.round(w * nextDpr);
      var pxH = Math.round(h * nextDpr);
      if (canvas.width !== pxW || canvas.height !== pxH || dpr !== nextDpr) {
        canvas.width = pxW;
        canvas.height = pxH;
      }
      cssW = w;
      cssH = h;
      dpr = nextDpr;
      cx = cssW * 0.5;
      cy = cssH * 0.51;
      var minDim = Math.min(cssW, cssH);
      baseRadius = minDim * (minDim < 320 ? 0.315 : 0.345);
      updateTrig();
      markDirty();
    }

    function clusterAlphaScale(clusterKeyStr) {
      if (options.highlightCluster === null || options.highlightCluster === undefined || options.highlightCluster === '') {
        return 1.0;
      }
      return String(options.highlightCluster) === clusterKeyStr ? 1.0 : 0.16;
    }

    function isHighlightMatch(clusterKeyStr) {
      if (options.highlightCluster === null || options.highlightCluster === undefined || options.highlightCluster === '') {
        return true;
      }
      return String(options.highlightCluster) === clusterKeyStr;
    }

    /* ---------- Drawing helpers ---------- */

    function drawBackdrop() {
      var maxDim = Math.max(cssW, cssH);
      var bg = ctx.createRadialGradient(cx, cy - baseRadius * 0.28, baseRadius * 0.08, cx, cy, maxDim * 0.78);
      bg.addColorStop(0, '#061529');
      bg.addColorStop(0.42, '#030916');
      bg.addColorStop(1, '#010308');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, cssW, cssH);

      /* Ambient abyssal figure-ground halo behind sphere */
      var haloR = baseRadius * (mode === 'omnidirectional_range_proxy' ? 1.15 : 1.32) * zoom;
      if (haloR > 4) {
        var halo = ctx.createRadialGradient(cx, cy, haloR * 0.12, cx, cy, haloR);
        halo.addColorStop(0, mode === 'omnidirectional_range_proxy' ? 'rgba(34, 211, 238, 0.095)' : 'rgba(14, 165, 233, 0.095)');
        halo.addColorStop(0.55, 'rgba(15, 76, 129, 0.045)');
        halo.addColorStop(1, 'rgba(1, 3, 8, 0)');
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, cssW, cssH);
      }
    }

    function drawMarineSnow(driftAngle) {
      var dc = Math.cos(driftAngle);
      var ds = Math.sin(driftAngle);
      for (var i = 0; i < PARTICLES.length; i++) {
        var pt = PARTICLES[i];
        var px = pt.x * dc + pt.z * ds;
        var pz = -pt.x * ds + pt.z * dc;
        projectPoint(px, pt.y, pz, scratchP);
        if (scratchP.sx < -4 || scratchP.sx > cssW + 4 || scratchP.sy < -4 || scratchP.sy > cssH + 4) {
          continue;
        }
        var depthFade = clamp((scratchP.rz + 2.2) / 4.2, 0.15, 1.0);
        var twinkle = reducedMotion ? 1.0 : (0.76 + 0.24 * Math.sin(animTime * 1.1 + pt.phase));
        ctx.globalAlpha = pt.alpha * depthFade * twinkle;
        ctx.fillStyle = pt.tint;
        var r = pt.size * clamp(scratchP.scale * 0.8, 0.55, 1.5);
        ctx.beginPath();
        ctx.arc(scratchP.sx, scratchP.sy, r, 0, TWO_PI);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    function drawDepthRing3D(yVal, rXZ, frontRgb, frontAlpha, backRgb, backAlpha, frontW, backW, dashed) {
      var prev = scratchP;
      var cur = scratchP2;
      projectPoint(RING_COS[0] * rXZ, yVal, RING_SIN[0] * rXZ, prev);

      if (dashed && ctx.setLineDash) {
        ctx.setLineDash([3, 4]);
      }

      /* Batch front and back subpaths separately for crisp 60 fps performance */
      ctx.beginPath();
      var hasBack = false;
      var i;
      for (i = 1; i <= RING_SEGMENTS; i++) {
        projectPoint(RING_COS[i] * rXZ, yVal, RING_SIN[i] * rXZ, cur);
        if ((prev.rz + cur.rz) * 0.5 < 0) {
          ctx.moveTo(prev.sx, prev.sy);
          ctx.lineTo(cur.sx, cur.sy);
          hasBack = true;
        }
        var tmp = prev;
        prev = cur;
        cur = tmp;
      }
      if (hasBack && backAlpha > 0.004) {
        ctx.strokeStyle = rgba(backRgb, backAlpha);
        ctx.lineWidth = backW;
        ctx.stroke();
      }

      prev = scratchP;
      cur = scratchP2;
      projectPoint(RING_COS[0] * rXZ, yVal, RING_SIN[0] * rXZ, prev);
      ctx.beginPath();
      var hasFront = false;
      for (i = 1; i <= RING_SEGMENTS; i++) {
        projectPoint(RING_COS[i] * rXZ, yVal, RING_SIN[i] * rXZ, cur);
        if ((prev.rz + cur.rz) * 0.5 >= 0) {
          ctx.moveTo(prev.sx, prev.sy);
          ctx.lineTo(cur.sx, cur.sy);
          hasFront = true;
        }
        var tmp2 = prev;
        prev = cur;
        cur = tmp2;
      }
      if (hasFront && frontAlpha > 0.004) {
        ctx.strokeStyle = rgba(frontRgb, frontAlpha);
        ctx.lineWidth = frontW;
        ctx.stroke();
      }

      if (dashed && ctx.setLineDash) {
        ctx.setLineDash([]);
      }
    }

    function drawMeridianArc(azRad, frontRgb, frontAlpha, backRgb, backAlpha, frontW, backW) {
      var cosA = Math.cos(azRad);
      var sinA = Math.sin(azRad);
      var segs = 48;
      var i;
      var px, py, pz, prevX, prevY, prevZ;

      /* Back half */
      ctx.beginPath();
      var hasBack = false;
      for (i = 0; i <= segs; i++) {
        var el = -Math.PI * 0.5 + (i / segs) * Math.PI;
        var ce = Math.cos(el);
        px = ce * sinA;
        py = Math.sin(el);
        pz = ce * cosA;
        projectPoint(px, py, pz, scratchP);
        if (i > 0 && (prevZ + scratchP.rz) * 0.5 < 0) {
          ctx.moveTo(prevX, prevY);
          ctx.lineTo(scratchP.sx, scratchP.sy);
          hasBack = true;
        }
        prevX = scratchP.sx;
        prevY = scratchP.sy;
        prevZ = scratchP.rz;
      }
      if (hasBack && backAlpha > 0.004) {
        ctx.strokeStyle = rgba(backRgb, backAlpha);
        ctx.lineWidth = backW;
        ctx.stroke();
      }

      /* Front half */
      ctx.beginPath();
      var hasFront = false;
      for (i = 0; i <= segs; i++) {
        var el2 = -Math.PI * 0.5 + (i / segs) * Math.PI;
        var ce2 = Math.cos(el2);
        px = ce2 * sinA;
        py = Math.sin(el2);
        pz = ce2 * cosA;
        projectPoint(px, py, pz, scratchP);
        if (i > 0 && (prevZ + scratchP.rz) * 0.5 >= 0) {
          ctx.moveTo(prevX, prevY);
          ctx.lineTo(scratchP.sx, scratchP.sy);
          hasFront = true;
        }
        prevX = scratchP.sx;
        prevY = scratchP.sy;
        prevZ = scratchP.rz;
      }
      if (hasFront && frontAlpha > 0.004) {
        ctx.strokeStyle = rgba(frontRgb, frontAlpha);
        ctx.lineWidth = frontW;
        ctx.stroke();
      }
    }

    function drawFilledDisc3D(yVal, rXZ, fillStyle) {
      ctx.beginPath();
      for (var i = 0; i <= RING_SEGMENTS; i++) {
        projectPoint(RING_COS[i] * rXZ, yVal, RING_SIN[i] * rXZ, scratchP);
        if (i === 0) {
          ctx.moveTo(scratchP.sx, scratchP.sy);
        } else {
          ctx.lineTo(scratchP.sx, scratchP.sy);
        }
      }
      ctx.closePath();
      ctx.fillStyle = fillStyle;
      ctx.fill();
    }

    function drawSphereSilhouetteRim() {
      var r = baseRadius * zoom * (CAM_DIST / Math.sqrt(CAM_DIST * CAM_DIST - 1));
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TWO_PI);
      var rim = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.35, r * 0.45, cx, cy, r);
      rim.addColorStop(0, 'rgba(34, 211, 238, 0)');
      rim.addColorStop(0.84, 'rgba(14, 116, 144, 0.06)');
      rim.addColorStop(1, 'rgba(56, 189, 248, 0.24)');
      ctx.fillStyle = rim;
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    function drawWireframeSphere3D() {
      var slateFront = [103, 216, 245];
      var slateBack = [56, 132, 178];
      var aquaFront = [94, 234, 212];

      /* Subtle sea-surface shimmer plane near zenith (+60°) & seafloor nadir tint (-60°/-90°) */
      drawFilledDisc3D(-0.866, 0.50, 'rgba(15, 23, 42, 0.36)');
      drawDepthRing3D(-0.866, 0.50, [100, 116, 139], 0.24, [71, 85, 105], 0.12, 0.9, 0.7, false);

      var shimmerPulse = reducedMotion ? 0.08 : (0.07 + 0.03 * Math.sin(animTime * 1.4));
      drawFilledDisc3D(0.866, 0.50, 'rgba(56, 189, 248, ' + shimmerPulse.toFixed(3) + ')');
      drawDepthRing3D(0.866, 0.50, [125, 211, 252], 0.34, [56, 189, 248], 0.13, 1.0, 0.7, false);

      /* Inner seafloor range reference rings on equatorial plane */
      if (hasAnyDist || mode === 'idle') {
        var fracTiers = [0.25, 0.5, 0.75, 1.0];
        for (var fi = 0; fi < fracTiers.length; fi++) {
          var fr = distToRNorm(distScaleMax * fracTiers[fi]);
          if (fi < 3) {
            drawDepthRing3D(0, fr, aquaFront, 0.16, slateBack, 0.06, 0.8, 0.6, true);
          }
        }
      }

      /* Elevation latitude rings (-60, -30, 0, +30, +60) */
      var lats = [-60, -30, 0, 30, 60];
      for (var li = 0; li < lats.length; li++) {
        var deg = lats[li];
        var rad = deg * DEG_TO_RAD;
        var yVal = Math.sin(rad);
        var rXZ = Math.cos(rad);
        if (deg === 0) {
          drawDepthRing3D(yVal, rXZ, [34, 211, 238], 0.58, [56, 132, 178], 0.19, 1.6, 0.9, false);
        } else {
          drawDepthRing3D(yVal, rXZ, slateFront, 0.24, slateBack, 0.085, 0.9, 0.65, false);
        }
      }

      /* Vertical meridian great-circle arcs (6 full circles = every 30°) */
      for (var mi = 0; mi < 6; mi++) {
        var mDeg = mi * 30;
        var isCardinal = (mDeg === 0 || mDeg === 90);
        drawMeridianArc(
          mDeg * DEG_TO_RAD,
          slateFront,
          isCardinal ? 0.26 : 0.15,
          slateBack,
          isCardinal ? 0.10 : 0.06,
          isCardinal ? 1.0 : 0.75,
          0.6
        );
      }

      /* Subtle vertical zenith-nadir axis */
      projectPoint(0, -1.0, 0, scratchP);
      projectPoint(0, 1.0, 0, scratchP2);
      ctx.beginPath();
      ctx.moveTo(scratchP.sx, scratchP.sy);
      ctx.lineTo(scratchP2.sx, scratchP2.sy);
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.14)';
      ctx.lineWidth = 0.85;
      if (ctx.setLineDash) {
        ctx.setLineDash([2, 5]);
      }
      ctx.stroke();
      if (ctx.setLineDash) {
        ctx.setLineDash([]);
      }

      /* Equatorial compass degree ticks */
      ctx.beginPath();
      for (var aDeg = 0; aDeg < 360; aDeg += 15) {
        var aRad = aDeg * DEG_TO_RAD;
        var sa = Math.sin(aRad);
        var ca = Math.cos(aRad);
        var inner = aDeg % 90 === 0 ? 0.94 : (aDeg % 45 === 0 ? 0.96 : 0.978);
        var outer = aDeg % 90 === 0 ? 1.045 : 1.018;
        projectPoint(sa * inner, 0, ca * inner, scratchP);
        projectPoint(sa * outer, 0, ca * outer, scratchP2);
        if (scratchP.rz >= -0.25) {
          ctx.moveTo(scratchP.sx, scratchP.sy);
          ctx.lineTo(scratchP2.sx, scratchP2.sy);
        }
      }
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.42)';
      ctx.lineWidth = 1.0;
      ctx.stroke();

      drawSphereSilhouetteRim();
    }

    function draw3DLabels() {
      if (!options.showLabels) {
        return;
      }
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      /* Cardinal azimuth labels orbiting outside equator */
      var cardinals = [
        { az: 0, text: '0° N' },
        { az: 90, text: '90° E' },
        { az: 180, text: '180° S' },
        { az: 270, text: '270° W' }
      ];
      ctx.font = '600 11px ui-monospace, "SF Mono", Menlo, monospace';
      for (var i = 0; i < cardinals.length; i++) {
        var cd = cardinals[i];
        var ar = cd.az * DEG_TO_RAD;
        projectPoint(Math.sin(ar) * 1.135, 0, Math.cos(ar) * 1.135, scratchP);
        var front = clamp((scratchP.rz + 1.2) / 2.3, 0.28, 1.0);
        ctx.fillStyle = rgba([165, 243, 252], front * 0.9);
        ctx.fillText(cd.text, scratchP.sx, scratchP.sy);
      }

      /* Pole labels: Zenith Surface & Seafloor Nadir */
      ctx.font = '500 10px ui-monospace, "SF Mono", Menlo, monospace';
      projectPoint(0, 1.115, 0, scratchP);
      ctx.fillStyle = rgba([186, 230, 253], scratchP.rz >= 0 ? 0.85 : 0.45);
      ctx.fillText('+90° Zenith · Surface', scratchP.sx, scratchP.sy);

      projectPoint(0, -1.115, 0, scratchP);
      ctx.fillStyle = rgba([148, 163, 184], scratchP.rz >= 0 ? 0.78 : 0.42);
      ctx.fillText('-90° Nadir · Seafloor', scratchP.sx, scratchP.sy);

      /* Elevation latitude labels on the viewer-facing side of the 0° meridian */
      var elLabels = [60, 30, -30, -60];
      ctx.font = '500 9.5px ui-monospace, "SF Mono", Menlo, monospace';
      var labelAz = -yaw;
      var lSin = Math.sin(labelAz + 0.55);
      var lCos = Math.cos(labelAz + 0.55);
      for (i = 0; i < elLabels.length; i++) {
        var el = elLabels[i];
        var er = el * DEG_TO_RAD;
        var ce = Math.cos(er);
        projectPoint(ce * lSin * 1.03, Math.sin(er), ce * lCos * 1.03, scratchP);
        if (scratchP.rz > -0.15) {
          ctx.fillStyle = rgba([132, 162, 190], clamp((scratchP.rz + 0.4) * 0.7, 0.2, 0.62));
          ctx.fillText((el > 0 ? '+' : '') + el + '°', scratchP.sx, scratchP.sy);
        }
      }

      /* Range ring labels along equatorial plane toward front-right */
      if (hasAnyDist) {
        var rAz = -yaw + 0.68;
        var rSin = Math.sin(rAz);
        var rCos = Math.cos(rAz);
        var ticks = [0.5, 1.0];
        ctx.font = '500 9px ui-monospace, "SF Mono", Menlo, monospace';
        for (i = 0; i < ticks.length; i++) {
          var meters = distScaleMax * ticks[i];
          var rr = distToRNorm(meters);
          projectPoint(rSin * rr, 0, rCos * rr, scratchP);
          ctx.fillStyle = 'rgba(94, 234, 212, 0.62)';
          ctx.fillText(fmtRangeLabel(meters), scratchP.sx, scratchP.sy - 7);
        }
      }
      ctx.restore();
    }

    function drawCenterTetrahedron() {
      var i;
      for (i = 0; i < TETRA_VERTS.length; i++) {
        var v = TETRA_VERTS[i];
        projectPoint(v.x, v.y, v.z, scratchP);
        tetraProj[i].sx = scratchP.sx;
        tetraProj[i].sy = scratchP.sy;
        tetraProj[i].rz = scratchP.rz;
      }

      /* Soft beacon glow at origin */
      projectPoint(0, 0, 0, scratchP);
      if (neutralGlow) {
        var gr = 24 * clamp(zoom, 0.8, 1.35);
        ctx.globalAlpha = reducedMotion ? 0.35 : (0.32 + 0.12 * Math.sin(animTime * 2.2));
        ctx.drawImage(neutralGlow, scratchP.sx - gr, scratchP.sy - gr, gr * 2, gr * 2);
        ctx.globalAlpha = 1;
      }

      /* Struts */
      for (i = 0; i < TETRA_EDGES.length; i++) {
        var ea = tetraProj[TETRA_EDGES[i][0]];
        var eb = tetraProj[TETRA_EDGES[i][1]];
        var front = (ea.rz + eb.rz) * 0.5 >= 0;
        ctx.beginPath();
        ctx.moveTo(ea.sx, ea.sy);
        ctx.lineTo(eb.sx, eb.sy);
        ctx.strokeStyle = front ? 'rgba(103, 232, 249, 0.86)' : 'rgba(56, 189, 248, 0.36)';
        ctx.lineWidth = front ? 1.35 : 0.9;
        ctx.stroke();
      }

      /* Vertices (hydrophone nodes) */
      for (i = 0; i < tetraProj.length; i++) {
        var p = tetraProj[i];
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, i === 0 ? 2.7 : 2.3, 0, TWO_PI);
        ctx.fillStyle = p.rz >= 0 ? '#ecfeff' : 'rgba(103, 232, 249, 0.65)';
        ctx.fill();
        if (options.showLabels && zoom >= 0.85) {
          ctx.font = '600 8.5px ui-monospace, "SF Mono", Menlo, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = 'rgba(165, 243, 252, 0.58)';
          var offY = i === 0 ? -9 : 9;
          ctx.fillText(TETRA_VERTS[i].label, p.sx, p.sy + offY);
        }
      }
    }

    function draw3DTrails() {
      if (!options.showTrails || !trailSegs.length) {
        return;
      }
      var steps = 4;
      ctx.lineCap = 'round';
      for (var i = 0; i < trailSegs.length; i++) {
        var s = trailSegs[i];
        var hScale = clusterAlphaScale(s.clusterKeyStr);
        var ageEnd = playheadS - s.t1;
        var ageStart = playheadS - s.t0;
        var rgb = CLUSTER_PALETTE[s.colorIdx].rgb;

        var alpha = 0.14;
        var lw = 1.0;
        if (ageStart >= -0.05 && ageEnd <= 2.6) {
          var recency = clamp(1 - Math.max(0, ageEnd) / 2.6, 0, 1);
          alpha = 0.22 + 0.56 * recency;
          lw = 1.15 + 1.15 * recency;
        } else if (ageEnd < -0.05) {
          alpha = 0.085;
          lw = 0.85;
        }
        alpha *= hScale;
        if (alpha < 0.015) {
          continue;
        }

        ctx.beginPath();
        for (var k = 0; k <= steps; k++) {
          var u = k / steps;
          var inv = 1 - u;
          var qx = inv * inv * s.ax + 2 * inv * u * s.mx + u * u * s.bx;
          var qy = inv * inv * s.ay + 2 * inv * u * s.my + u * u * s.by;
          var qz = inv * inv * s.az + 2 * inv * u * s.mz + u * u * s.bz;
          projectPoint(qx, qy, qz, scratchP);
          if (k === 0) {
            ctx.moveTo(scratchP.sx, scratchP.sy);
          } else {
            ctx.lineTo(scratchP.sx, scratchP.sy);
          }
        }
        ctx.strokeStyle = rgba(rgb, alpha);
        ctx.lineWidth = lw;
        ctx.stroke();
      }
    }

    function drawClickOrbs3D() {
      var n = clicks.length;
      if (!n) {
        return;
      }
      ensureProjPool(n);

      /* Project all directional clicks into preallocated pool */
      var dirCount = 0;
      var i;
      for (i = 0; i < n; i++) {
        var c = clicks[i];
        if (!c.isDir) {
          continue;
        }
        projectPoint(c.x, c.y, c.z, scratchP);
        var slot = projPool[dirCount];
        slot.idx = i;
        slot.sx = scratchP.sx;
        slot.sy = scratchP.sy;
        slot.rz = scratchP.rz;
        slot.scale = scratchP.scale;
        slot.age = playheadS - c.t;
        slot.highlight = clusterAlphaScale(c.clusterKeyStr);
        slot.orbR = (2.3 + c.energy * 3.1) * clamp(scratchP.scale * 0.92, 0.72, 1.48);
        sortOrder[dirCount] = dirCount;
        dirCount++;
      }

      /* Painter's sort: far (lowest rz) to near (highest rz) */
      var activeSort = sortOrder.slice(0, dirCount);
      activeSort.sort(function (a, b) {
        return projPool[a].rz - projPool[b].rz;
      });

      /* Origin screen point for active bearing rays */
      projectPoint(0, 0, 0, scratchP2);
      var ox = scratchP2.sx;
      var oy = scratchP2.sy;

      /* Pass 1: Bearing rays behind orbs for active/afterglow/hovered/selected clicks */
      for (i = 0; i < activeSort.length; i++) {
        var slotR = projPool[activeSort[i]];
        var clR = clicks[slotR.idx];
        var isSel = slotR.idx === options.selectedClickIdx;
        var isHov = slotR.idx === hoveredClickIdx;
        var ageR = slotR.age;
        var rayAlpha = 0;
        if (isSel || isHov) {
          rayAlpha = 0.85;
        } else if (ageR >= -0.02 && ageR <= 0.95) {
          var rayDecay = ageR <= CLICK_ACTIVE_S ? 1.0 : (1 - (ageR - CLICK_ACTIVE_S) / (0.95 - CLICK_ACTIVE_S));
          rayAlpha = clamp(rayDecay, 0, 1) * 0.78 * slotR.highlight;
        }
        if (rayAlpha > 0.02) {
          var rgbR = CLUSTER_PALETTE[clR.colorIdx].rgb;
          var grad = ctx.createLinearGradient(ox, oy, slotR.sx, slotR.sy);
          grad.addColorStop(0, rgba([236, 254, 255], rayAlpha * 0.9));
          grad.addColorStop(0.5, rgba(rgbR, rayAlpha * 0.65));
          grad.addColorStop(1, rgba(rgbR, rayAlpha));
          ctx.beginPath();
          ctx.moveTo(ox, oy);
          ctx.lineTo(slotR.sx, slotR.sy);
          ctx.strokeStyle = grad;
          ctx.lineWidth = (isSel || isHov) ? 1.8 : 1.4;
          ctx.stroke();

          /* Travelling pulse bead along active bearing ray */
          if (!reducedMotion && ageR >= 0 && ageR < 0.36) {
            var frac = clamp(ageR / 0.36, 0, 1);
            var bx = ox + (slotR.sx - ox) * frac;
            var by = oy + (slotR.sy - oy) * frac;
            ctx.beginPath();
            ctx.arc(bx, by, 2.3, 0, TWO_PI);
            ctx.fillStyle = rgba([255, 255, 255], (1 - frac) * 0.95);
            ctx.fill();
          }
        }
      }

      /* Pass 2: Orbs, glow halos & expanding pulse rings */
      for (i = 0; i < activeSort.length; i++) {
        var slotO = projPool[activeSort[i]];
        var cl = clicks[slotO.idx];
        var rgb = CLUSTER_PALETTE[cl.colorIdx].rgb;
        var age = slotO.age;
        var depthFade = clamp((slotO.rz + 1.25) / 2.25, 0.32, 1.0);
        var isSelected = slotO.idx === options.selectedClickIdx;
        var isHovered = slotO.idx === hoveredClickIdx;

        var flare = 0;
        var coreAlpha = 0.24;
        var pulseProg = -1;

        if (age >= -0.02 && age <= CLICK_ACTIVE_S) {
          flare = 1.0;
          coreAlpha = 1.0;
          pulseProg = clamp(age / CLICK_AFTERGLOW_S, 0, 1);
        } else if (age > CLICK_ACTIVE_S && age <= CLICK_AFTERGLOW_S) {
          var decay = 1 - (age - CLICK_ACTIVE_S) / (CLICK_AFTERGLOW_S - CLICK_ACTIVE_S);
          flare = decay * decay;
          coreAlpha = 0.38 + 0.62 * decay;
          pulseProg = clamp(age / CLICK_AFTERGLOW_S, 0, 1);
        } else if (age > CLICK_AFTERGLOW_S) {
          coreAlpha = 0.34;
        } else {
          /* Upcoming ghost orb */
          coreAlpha = 0.22;
        }

        if (isSelected || isHovered) {
          flare = Math.max(flare, 0.85);
          coreAlpha = 1.0;
        }

        var finalAlpha = coreAlpha * depthFade * slotO.highlight;
        var drawR = slotO.orbR * (1 + flare * 0.55);

        /* Cached radial glow sprite */
        var sprite = flare > 0.15 ? glowSprites[cl.colorIdx] : haloSprites[cl.colorIdx];
        if (sprite && finalAlpha > 0.04) {
          var sr = drawR * (flare > 0.15 ? (3.4 + flare * 2.1) : 2.35);
          ctx.globalAlpha = clamp(finalAlpha * (flare > 0.15 ? 0.92 : 0.42), 0, 1);
          ctx.drawImage(sprite, slotO.sx - sr, slotO.sy - sr, sr * 2, sr * 2);
          ctx.globalAlpha = 1;
        }

        /* Expanding 3D pulse ring when playhead crosses click.t */
        if (pulseProg >= 0 && pulseProg < 1 && slotO.highlight > 0.2 && !reducedMotion) {
          var ringR = drawR + pulseProg * (22 + cl.energy * 16) * slotO.scale;
          var ringA = (1 - pulseProg) * (1 - pulseProg) * 0.88 * depthFade * slotO.highlight;
          ctx.beginPath();
          ctx.arc(slotO.sx, slotO.sy, ringR, 0, TWO_PI);
          ctx.strokeStyle = rgba(rgb, ringA);
          ctx.lineWidth = 1.6 - pulseProg * 0.9;
          ctx.stroke();
        }

        /* Solid crisp orb core */
        ctx.beginPath();
        ctx.arc(slotO.sx, slotO.sy, drawR, 0, TWO_PI);
        if (flare > 0.45) {
          ctx.fillStyle = rgba([245, 254, 255], clamp(finalAlpha, 0, 1));
        } else {
          ctx.fillStyle = rgba(rgb, clamp(finalAlpha, 0.06, 1));
        }
        ctx.fill();

        /* Unit-shell indicator (dashed open ring when dist_m is absent) */
        if (!cl.hasDist && finalAlpha > 0.18) {
          ctx.beginPath();
          ctx.arc(slotO.sx, slotO.sy, drawR + 2.4, 0, TWO_PI);
          if (ctx.setLineDash) {
            ctx.setLineDash([2, 2]);
          }
          ctx.strokeStyle = rgba(rgb, finalAlpha * 0.65);
          ctx.lineWidth = 0.8;
          ctx.stroke();
          if (ctx.setLineDash) {
            ctx.setLineDash([]);
          }
        }

        /* Interactive reticle for hover / selection */
        if (isSelected || isHovered) {
          var retR = drawR + 6.5;
          ctx.beginPath();
          ctx.arc(slotO.sx, slotO.sy, retR, 0, TWO_PI);
          ctx.strokeStyle = isSelected ? '#ffffff' : rgba([186, 230, 253], 0.92);
          ctx.lineWidth = isSelected ? 1.5 : 1.15;
          ctx.stroke();

          var tick = 4;
          ctx.beginPath();
          ctx.moveTo(slotO.sx - retR - tick, slotO.sy);
          ctx.lineTo(slotO.sx - retR + 1, slotO.sy);
          ctx.moveTo(slotO.sx + retR - 1, slotO.sy);
          ctx.lineTo(slotO.sx + retR + tick, slotO.sy);
          ctx.moveTo(slotO.sx, slotO.sy - retR - tick);
          ctx.lineTo(slotO.sx, slotO.sy - retR + 1);
          ctx.moveTo(slotO.sx, slotO.sy + retR - 1);
          ctx.lineTo(slotO.sx, slotO.sy + retR + tick);
          ctx.stroke();
        }
      }
    }

    function drawIdleScanWave() {
      var period = 3.6;
      var prog = reducedMotion ? 0.42 : ((animTime % period) / period);
      var rNorm = 0.14 + prog * 0.86;
      var alpha = (1 - prog) * 0.42;
      drawDepthRing3D(0, rNorm, [34, 211, 238], alpha, [56, 189, 248], alpha * 0.35, 1.4, 0.8, false);
      var prog2 = reducedMotion ? 0.72 : (((animTime + period * 0.5) % period) / period);
      var rNorm2 = 0.14 + prog2 * 0.86;
      var alpha2 = (1 - prog2) * 0.25;
      drawDepthRing3D(0, rNorm2, [94, 234, 212], alpha2, [56, 189, 248], alpha2 * 0.3, 1.0, 0.6, true);
    }

    /* ---------- Omnidirectional Single-Hydrophone Mode (ZERO fake bearings) ---------- */

    function drawOmnidirectionalScene() {
      /* Fixed serene side-elevated acoustic observatory tilt (no compass/azimuth!) */
      var savedY = yaw;
      var savedP = pitch;
      yaw = 0;
      pitch = 0.44;
      updateTrig();

      /* Subtle concentric pressure reference rings (purely radial, unlabelled unless dist_m exists) */
      var refRadii = [0.28, 0.52, 0.76, 1.0];
      var i;
      for (i = 0; i < refRadii.length; i++) {
        var rr = refRadii[i];
        drawDepthRing3D(0, rr, [56, 189, 248], i === 3 ? 0.32 : 0.16, [56, 132, 178], i === 3 ? 0.16 : 0.08, i === 3 ? 1.25 : 0.85, 0.7, i !== 3);
      }

      /* Vertical mooring cable from surface hint down through single hydrophone capsule */
      projectPoint(0, 0.92, 0, scratchP);
      projectPoint(0, -0.95, 0, scratchP2);
      var cableGrad = ctx.createLinearGradient(scratchP.sx, scratchP.sy, scratchP2.sx, scratchP2.sy);
      cableGrad.addColorStop(0, 'rgba(125, 211, 252, 0.04)');
      cableGrad.addColorStop(0.45, 'rgba(125, 211, 252, 0.22)');
      cableGrad.addColorStop(0.55, 'rgba(94, 234, 212, 0.28)');
      cableGrad.addColorStop(1, 'rgba(56, 189, 248, 0.06)');
      ctx.beginPath();
      ctx.moveTo(scratchP.sx, scratchP.sy);
      ctx.lineTo(scratchP2.sx, scratchP2.sy);
      ctx.strokeStyle = cableGrad;
      ctx.lineWidth = 1.2;
      if (ctx.setLineDash) {
        ctx.setLineDash([4, 4]);
      }
      ctx.stroke();
      if (ctx.setLineDash) {
        ctx.setLineDash([]);
      }

      /* Ambient gentle breathing pressure rings */
      var breathCount = 3;
      var period = 4.2;
      for (i = 0; i < breathCount; i++) {
        var phase = reducedMotion ? (0.28 + i * 0.28) : (((animTime + i * (period / breathCount)) % period) / period);
        var br = 0.16 + phase * 0.88;
        var ba = (1 - phase) * 0.18;
        drawDepthRing3D(0, br, [56, 189, 248], ba, [56, 189, 248], ba * 0.5, 1.0, 0.75, false);
      }

      /* Click-driven spherical pressure wavefront shells (energy & timing ONLY — zero fake angles) */
      var activeCount = 0;
      for (i = 0; i < clicks.length; i++) {
        var c = clicks[i];
        var age = playheadS - c.t;
        if (age < -0.02 || age > OMNI_WAVE_LIFE_S) {
          continue;
        }
        activeCount++;
        var prog = clamp(age / OMNI_WAVE_LIFE_S, 0, 1);
        var eased = Math.pow(prog, 0.82);
        var rgb = CLUSTER_PALETTE[c.colorIdx].rgb;
        var hScale = clusterAlphaScale(c.clusterKeyStr);
        var waveAlpha = (1 - prog) * (1 - prog * 0.55) * (0.42 + 0.56 * c.energy) * hScale;
        var waveR = 0.10 + eased * (0.62 + 0.44 * c.energy);

        /* Soft translucent spherical pressure shell fill on initial impulse */
        if (prog < 0.28) {
          var flash = (1 - prog / 0.28) * 0.18 * (0.5 + 0.5 * c.energy) * hScale;
          var pr = waveR * projScale;
          ctx.beginPath();
          ctx.arc(cx, cy, pr, 0, TWO_PI);
          ctx.fillStyle = rgba(rgb, flash);
          ctx.fill();
        }

        /* Equatorial 3D-tilted pressure ring */
        drawDepthRing3D(0, waveR, rgb, waveAlpha, rgb, waveAlpha * 0.48, 1.4 + c.energy * 1.9, 1.0, false);

        /* Spherical outer pressure contour (circle = isotropic 360° wavefront) */
        ctx.beginPath();
        ctx.arc(cx, cy, waveR * projScale, 0, TWO_PI);
        ctx.strokeStyle = rgba(rgb, waveAlpha * 0.38);
        ctx.lineWidth = 0.9 + c.energy * 0.8;
        ctx.stroke();

        /* Honest range-proxy label ONLY when backend supplied dist_m */
        if (options.showLabels && c.hasDist && prog < 0.65 && activeCount <= 3) {
          ctx.save();
          ctx.font = '500 9.5px ui-monospace, "SF Mono", Menlo, monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = rgba(rgb, clamp(waveAlpha * 1.15, 0.25, 0.85));
          ctx.fillText('~' + Math.round(c.distM) + ' m proxy', cx, cy - waveR * projScale - 9);
          ctx.restore();
        }
      }

      /* Coda harmonic double-shell pulse */
      for (i = 0; i < codas.length; i++) {
        var cd = codas[i];
        var cdAge = playheadS - cd.tStart;
        if (cdAge >= -0.02 && cdAge <= 2.4) {
          var cProg = clamp(cdAge / 2.4, 0, 1);
          var cRgb = CLUSTER_PALETTE[cd.colorIdx].rgb;
          var cR = 0.14 + cProg * 0.96;
          var cA = (1 - cProg) * 0.56 * clusterAlphaScale(cd.clusterKeyStr);
          drawDepthRing3D(0, cR, cRgb, cA, cRgb, cA * 0.45, 2.0, 1.1, false);
          if (cR > 0.22) {
            drawDepthRing3D(0, cR - 0.08, [236, 254, 255], cA * 0.5, cRgb, cA * 0.25, 1.0, 0.7, true);
          }
        }
      }

      /* Honest range-proxy ring caption when backend has dist_m */
      if (options.showLabels && hasAnyDist) {
        ctx.save();
        ctx.font = '500 9.5px ui-monospace, "SF Mono", Menlo, monospace';
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(94, 234, 212, 0.62)';
        projectPoint(0.76, 0, 0, scratchP);
        ctx.fillText('Range proxy · ' + fmtRangeLabel(distScaleMax) + ' (no bearing)', scratchP.sx - 64, scratchP.sy + 26);
        ctx.restore();
      }

      /* Center single-hydrophone glowing capsule beacon */
      projectPoint(0, 0, 0, scratchP);
      if (neutralGlow) {
        var gr = (34 + (activeCount > 0 ? 12 : 0)) * zoom;
        ctx.globalAlpha = clamp(0.45 + Math.min(0.45, activeCount * 0.12), 0.35, 0.9);
        ctx.drawImage(neutralGlow, scratchP.sx - gr, scratchP.sy - gr, gr * 2, gr * 2);
        ctx.globalAlpha = 1;
      }

      var capW = 10 * zoom;
      var capH = 26 * zoom;
      var capX = scratchP.sx - capW * 0.5;
      var capY = scratchP.sy - capH * 0.5;
      ctx.save();
      roundRectPath(capX, capY, capW, capH, capW * 0.5);
      var capGrad = ctx.createLinearGradient(capX, capY, capX + capW, capY);
      capGrad.addColorStop(0, '#0f3f5c');
      capGrad.addColorStop(0.5, '#67e8f9');
      capGrad.addColorStop(1, '#0c4a6e');
      ctx.fillStyle = capGrad;
      ctx.fill();
      ctx.strokeStyle = '#ecfeff';
      ctx.lineWidth = 1.0;
      ctx.stroke();

      /* Acoustic ceramic element band */
      ctx.fillStyle = 'rgba(236, 254, 255, 0.92)';
      ctx.fillRect(capX + 1.5, scratchP.sy - 3 * zoom, capW - 3, 6 * zoom);
      ctx.restore();

      /* Linear time progress bar at bottom edge (time separated strictly from angle!) */
      drawOmniTimeBar();

      yaw = savedY;
      pitch = savedP;
      updateTrig();
    }

    function drawOmniTimeBar() {
      var barW = clamp(cssW - 56, 120, 420);
      var barX = (cssW - barW) * 0.5;
      var barY = cssH - 18;
      var dur = durationS > 0 ? durationS : 6.0;

      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(barX, barY);
      ctx.lineTo(barX + barW, barY);
      ctx.stroke();

      /* Click timestamp ticks along strictly linear time axis */
      for (var i = 0; i < clicks.length; i++) {
        var c = clicks[i];
        var frac = clamp(c.t / dur, 0, 1);
        var tx = barX + frac * barW;
        ctx.strokeStyle = rgba(CLUSTER_PALETTE[c.colorIdx].rgb, 0.45 + 0.45 * c.p);
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(tx, barY - 4);
        ctx.lineTo(tx, barY + 4);
        ctx.stroke();
      }

      /* Current playhead marker */
      var pFrac = clamp(playheadS / dur, 0, 1);
      var px = barX + pFrac * barW;
      ctx.beginPath();
      ctx.arc(px, barY, 3.6, 0, TWO_PI);
      ctx.fillStyle = '#ecfeff';
      ctx.fill();
      ctx.restore();
    }

    function roundRectPath(x, y, w, h, r) {
      var rr = Math.min(r, w * 0.5, h * 0.5);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    }

    function findActiveCoda() {
      for (var i = 0; i < codas.length; i++) {
        var cd = codas[i];
        if (playheadS >= cd.tStart - 0.08 && playheadS <= cd.tEnd + 0.45) {
          return cd;
        }
      }
      return null;
    }

    function drawHudBadges() {
      ctx.save();
      var padX = 14;
      var topY = 14;

      /* Top-left honest mode badge */
      var badgeTitle;
      var badgeSub = '';
      var dotColor = '#22d3ee';
      if (mode === '3d_tetrahedral_array') {
        badgeTitle = '3D Tetrahedral TDOA · 4-ch';
        if (metaStation) {
          badgeTitle += ' · ' + metaStation;
        } else if (metaPreset) {
          badgeTitle += ' · ' + metaPreset;
        }
        badgeSub = hasAnyDist
          ? (counts.directional + ' localized clicks · range up to ' + fmtRangeLabel(distScaleMax))
          : (counts.directional + ' unit-direction clicks · no range');
      } else if (mode === 'omnidirectional_range_proxy') {
        dotColor = '#fbbf24';
        badgeTitle = 'Single Hydrophone — Bearing unavailable';
        badgeSub = '360° omnidirectional · pressure & timing only';
      } else {
        dotColor = '#67e8f9';
        badgeTitle = 'Standby · 3D Acoustic Observatory';
        badgeSub = 'Awaiting localization stream';
      }

      ctx.font = '600 11px ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      var titleW = ctx.measureText(badgeTitle).width;
      ctx.font = '500 10px ui-monospace, "SF Mono", Menlo, monospace';
      var subW = badgeSub ? ctx.measureText(badgeSub).width : 0;
      var boxW = Math.min(cssW - 28, Math.max(titleW + 28, subW + 28));
      var boxH = badgeSub ? 40 : 25;

      roundRectPath(padX, topY, boxW, boxH, 9);
      ctx.fillStyle = 'rgba(4, 12, 26, 0.72)';
      ctx.fill();
      ctx.strokeStyle = mode === 'omnidirectional_range_proxy'
        ? 'rgba(251, 191, 36, 0.34)'
        : 'rgba(56, 189, 248, 0.28)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(padX + 12, topY + 13, 3.3, 0, TWO_PI);
      ctx.fillStyle = dotColor;
      ctx.fill();

      ctx.font = '600 11px ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ecf5ff';
      ctx.fillText(badgeTitle, padX + 21, topY + 13, boxW - 28);

      if (badgeSub) {
        ctx.font = '500 10px ui-monospace, "SF Mono", Menlo, monospace';
        ctx.fillStyle = 'rgba(182, 206, 228, 0.8)';
        ctx.fillText(badgeSub, padX + 21, topY + 29, boxW - 28);
      }

      /* Top-right active coda / playhead pill */
      if (mode !== 'idle' && cssW >= 420) {
        var activeCoda = findActiveCoda();
        var rightText = 't = ' + playheadS.toFixed(2) + ' s';
        var rightColor = 'rgba(182, 206, 228, 0.88)';
        if (activeCoda && activeCoda.pattern) {
          rightText = 'CODA ' + activeCoda.pattern + ' · ' + playheadS.toFixed(2) + ' s';
          rightColor = CLUSTER_PALETTE[activeCoda.colorIdx].hex;
        }
        ctx.font = '600 10.5px ui-monospace, "SF Mono", Menlo, monospace';
        var rw = ctx.measureText(rightText).width + 20;
        var rx = cssW - padX - rw;
        roundRectPath(rx, topY, rw, 24, 12);
        ctx.fillStyle = 'rgba(4, 12, 26, 0.72)';
        ctx.fill();
        ctx.strokeStyle = activeCoda ? rgba(CLUSTER_PALETTE[activeCoda.colorIdx].rgb, 0.45) : 'rgba(56, 189, 248, 0.24)';
        ctx.stroke();
        ctx.fillStyle = rightColor;
        ctx.textAlign = 'center';
        ctx.fillText(rightText, rx + rw * 0.5, topY + 12.5);
      }

      /* Bottom-left cluster palette legend */
      if (clusterList.length > 0 && cssH >= 240 && mode === '3d_tetrahedral_array') {
        var maxLegend = Math.min(clusterList.length, 6);
        var ly = cssH - 18;
        var lx = padX;
        ctx.font = '500 10px ui-monospace, "SF Mono", Menlo, monospace';
        ctx.textAlign = 'left';
        for (var i = 0; i < maxLegend; i++) {
          var item = clusterList[i];
          var lbl = 'W' + item.keyStr + ' (' + item.count + ')';
          var lw = ctx.measureText(lbl).width + 18;
          if (lx + lw > cssW - 220 && cssW > 420) {
            break;
          }
          var dimmed = !isHighlightMatch(item.keyStr);
          ctx.globalAlpha = dimmed ? 0.35 : 0.92;
          ctx.beginPath();
          ctx.arc(lx + 4, ly, 3.3, 0, TWO_PI);
          ctx.fillStyle = CLUSTER_PALETTE[item.colorIdx].hex;
          ctx.fill();
          ctx.fillStyle = '#b6cee4';
          ctx.fillText(lbl, lx + 11, ly + 0.5);
          lx += lw + 8;
        }
        ctx.globalAlpha = 1;
      }

      /* Bottom-right subtle interaction hint (3D mode & idle) */
      if ((mode === '3d_tetrahedral_array' || mode === 'idle') && cssW >= 360) {
        ctx.font = '500 10px ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(132, 162, 190, 0.72)';
        ctx.fillText('Drag to orbit · Scroll to zoom · Double-click to reset', cssW - padX, cssH - 17);
      }

      ctx.restore();
    }

    /* ---------- Tooltip & Hit Testing ---------- */

    function hideTooltip() {
      if (tooltipEl) {
        tooltipEl.style.display = 'none';
      }
    }

    function updateTooltipContent(clickIdx, sx, sy) {
      if (!tooltipEl || clickIdx < 0 || clickIdx >= clicks.length || mode !== '3d_tetrahedral_array') {
        hideTooltip();
        return;
      }
      var c = clicks[clickIdx];
      var col = CLUSTER_PALETTE[c.colorIdx].hex;
      while (tooltipEl.firstChild) {
        tooltipEl.removeChild(tooltipEl.firstChild);
      }

      var header = document.createElement('div');
      header.style.display = 'flex';
      header.style.alignItems = 'center';
      header.style.gap = '6px';
      header.style.marginBottom = '3px';
      header.style.fontWeight = '700';

      var dot = document.createElement('span');
      dot.style.display = 'inline-block';
      dot.style.width = '7px';
      dot.style.height = '7px';
      dot.style.borderRadius = '999px';
      dot.style.background = col;
      header.appendChild(dot);

      var title = document.createElement('span');
      title.textContent = 'Cluster ' + c.clusterKeyStr + ' · t = ' + c.t.toFixed(3) + ' s';
      header.appendChild(title);
      tooltipEl.appendChild(header);

      var lines = [];
      if (c.isDir) {
        lines.push('Az ' + c.azDeg.toFixed(1) + '°  ·  El ' + (c.elDeg >= 0 ? '+' : '') + c.elDeg.toFixed(1) + '°');
      }
      lines.push(c.hasDist ? ('Range ' + c.distM.toFixed(1) + ' m') : 'Range n/a (unit direction)');
      var stats = 'p = ' + (c.p * 100).toFixed(1) + '%';
      if (c.magDb !== null) {
        stats += '  ·  ' + c.magDb.toFixed(1) + ' dB';
      }
      lines.push(stats);

      for (var i = 0; i < lines.length; i++) {
        var row = document.createElement('div');
        row.style.color = i === 2 ? '#b6cee4' : '#ecf5ff';
        row.textContent = lines[i];
        tooltipEl.appendChild(row);
      }

      tooltipEl.style.display = 'block';
      var tw = tooltipEl.offsetWidth || 180;
      var th = tooltipEl.offsetHeight || 64;
      var left = sx + 14;
      if (left + tw > cssW - 10) {
        left = sx - tw - 14;
      }
      left = clamp(left, 8, Math.max(8, cssW - tw - 8));
      var top = clamp(sy - th * 0.5, 8, Math.max(8, cssH - th - 8));
      tooltipEl.style.left = Math.round(left) + 'px';
      tooltipEl.style.top = Math.round(top) + 'px';
    }

    function hitTestClick(px, py) {
      if (mode !== '3d_tetrahedral_array' || !clicks.length) {
        return -1;
      }
      var bestIdx = -1;
      var bestDist2 = Infinity;
      var bestZ = -Infinity;
      for (var i = 0; i < clicks.length; i++) {
        var c = clicks[i];
        if (!c.isDir) {
          continue;
        }
        projectPoint(c.x, c.y, c.z, scratchP);
        var dx = px - scratchP.sx;
        var dy = py - scratchP.sy;
        var d2 = dx * dx + dy * dy;
        var orbR = (2.3 + c.energy * 3.1) * clamp(scratchP.scale * 0.92, 0.72, 1.48);
        var hitR = Math.max(12, orbR + 7);
        if (d2 <= hitR * hitR) {
          if (scratchP.rz > bestZ + 0.08 || (Math.abs(scratchP.rz - bestZ) <= 0.08 && d2 < bestDist2)) {
            bestIdx = i;
            bestDist2 = d2;
            bestZ = scratchP.rz;
          }
        }
      }
      return bestIdx;
    }

    function notifyHover(idx, px, py) {
      if (idx === lastNotifiedHoverIdx) {
        if (idx >= 0) {
          updateTooltipContent(idx, px, py);
        }
        return;
      }
      lastNotifiedHoverIdx = idx;
      if (idx >= 0) {
        updateTooltipContent(idx, px, py);
        if (!userDragging) {
          canvas.style.cursor = 'pointer';
        }
        if (onHoverClick) {
          onHoverClick(clicks[idx].raw, clicks[idx].origIdx, { x: px, y: py });
        }
      } else {
        hideTooltip();
        if (!userDragging) {
          canvas.style.cursor = 'grab';
        }
        if (onHoverClick) {
          onHoverClick(null, -1, null);
        }
      }
    }

    /* ---------- Main Frame Render ---------- */

    function renderFrame() {
      if (destroyed || cssW <= 0 || cssH <= 0) {
        return;
      }
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      drawBackdrop();
      drawMarineSnow(reducedMotion ? 0 : animTime * 0.032);

      if (mode === 'omnidirectional_range_proxy') {
        drawOmnidirectionalScene();
      } else {
        if (options.showGrid) {
          drawWireframeSphere3D();
        } else {
          drawSphereSilhouetteRim();
        }
        drawCenterTetrahedron();
        if (mode === 'idle') {
          drawIdleScanWave();
        } else {
          draw3DTrails();
          drawClickOrbs3D();
        }
        draw3DLabels();
      }

      drawHudBadges();
      ctx.restore();
      needsStaticDraw = false;
    }

    function markDirty() {
      needsStaticDraw = true;
      if (!destroyed && !rafId) {
        startLoop();
      }
    }

    function step(nowMs) {
      rafId = 0;
      if (destroyed) {
        return;
      }
      var docHidden = typeof document !== 'undefined' && document.hidden;
      if (docHidden) {
        lastFrameMs = nowMs;
        return;
      }

      var dt = lastFrameMs > 0 ? clamp((nowMs - lastFrameMs) / 1000, 0, 0.06) : 0.016;
      lastFrameMs = nowMs;

      if (!reducedMotion) {
        animTime += dt;
      }

      /* Poll live playhead */
      if (playheadGetter) {
        var nextT = playheadGetter();
        if (isFiniteNum(nextT)) {
          playheadS = Math.max(0, nextT);
        } else {
          playheadS = manualPlayheadS;
        }
      } else {
        playheadS = manualPlayheadS;
      }

      /* Smooth view reset easing */
      var moving = false;
      if (resetAnimating) {
        var ease = 1 - Math.pow(0.001, dt);
        yaw += (targetYaw - yaw) * ease;
        pitch += (targetPitch - pitch) * ease;
        zoom += (targetZoom - zoom) * ease;
        if (
          Math.abs(targetYaw - yaw) < 0.002 &&
          Math.abs(targetPitch - pitch) < 0.002 &&
          Math.abs(targetZoom - zoom) < 0.002
        ) {
          yaw = targetYaw;
          pitch = targetPitch;
          zoom = targetZoom;
          resetAnimating = false;
        } else {
          moving = true;
        }
      } else if (!userDragging && (Math.abs(velYaw) > 0.001 || Math.abs(velPitch) > 0.001)) {
        /* Inertial orbit damping */
        yaw += velYaw * dt;
        pitch = clamp(pitch + velPitch * dt, MIN_PITCH, MAX_PITCH);
        var damp = Math.pow(0.035, dt);
        velYaw *= damp;
        velPitch *= damp;
        if (Math.abs(velYaw) <= 0.001) {
          velYaw = 0;
        }
        if (Math.abs(velPitch) <= 0.001) {
          velPitch = 0;
        }
        moving = true;
      }

      /* Auto-slow-spin when enabled, not dragging, not hovering orb, and idle cooldown elapsed */
      var canSpin = options.autoSpin &&
        !reducedMotion &&
        !userDragging &&
        !resetAnimating &&
        hoveredClickIdx < 0 &&
        mode !== 'omnidirectional_range_proxy' &&
        nowMs >= userSpinPausedUntil;
      if (canSpin) {
        yaw += AUTO_SPIN_RAD_S * dt;
        moving = true;
      }

      updateTrig();

      if (hoverActive && !userDragging && mode === '3d_tetrahedral_array') {
        var hIdx = hitTestClick(hoverX, hoverY);
        hoveredClickIdx = hIdx;
        notifyHover(hIdx, hoverX, hoverY);
      }

      renderFrame();

      /* Keep looping at 60 fps while animating; calm idle only when reduced-motion & static */
      var shouldContinue = !reducedMotion || moving || needsStaticDraw || Boolean(playheadGetter);
      if (shouldContinue) {
        rafId = requestAnimationFrame(step);
      }
    }

    function startLoop() {
      if (destroyed || rafId || typeof requestAnimationFrame !== 'function') {
        return;
      }
      lastFrameMs = 0;
      rafId = requestAnimationFrame(step);
    }

    function renderNow() {
      if (playheadGetter) {
        var t = playheadGetter();
        if (isFiniteNum(t)) {
          playheadS = Math.max(0, t);
        }
      }
      updateTrig();
      renderFrame();
    }

    /* ---------- Pointer, Touch, Wheel & Visibility Events ---------- */

    function getLocalXY(ev) {
      var rect = canvas.getBoundingClientRect();
      return {
        x: ev.clientX - rect.left,
        y: ev.clientY - rect.top
      };
    }

    function getPinchDistance() {
      var ids = Object.keys(activePointers);
      if (ids.length < 2) {
        return 0;
      }
      var a = activePointers[ids[0]];
      var b = activePointers[ids[1]];
      var dx = a.x - b.x;
      var dy = a.y - b.y;
      return Math.sqrt(dx * dx + dy * dy);
    }

    function onPointerDown(ev) {
      if (ev.button !== undefined && ev.button !== 0 && ev.pointerType === 'mouse') {
        return;
      }
      var pt = getLocalXY(ev);
      activePointers[ev.pointerId] = pt;
      pointerCount = Object.keys(activePointers).length;
      if (canvas.setPointerCapture) {
        try {
          canvas.setPointerCapture(ev.pointerId);
        } catch (err) {
          /* ignore synthetic events */
        }
      }
      lastInteractMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      userSpinPausedUntil = lastInteractMs + IDLE_RESUME_MS;
      resetAnimating = false;
      velYaw = 0;
      velPitch = 0;

      if (pointerCount === 1) {
        userDragging = true;
        dragPointerId = ev.pointerId;
        dragStartX = pt.x;
        dragStartY = pt.y;
        lastPointerX = pt.x;
        lastPointerY = pt.y;
        dragMoved = false;
        canvas.style.cursor = 'grabbing';
      } else if (pointerCount === 2) {
        lastPinchDist = getPinchDistance();
      }
      markDirty();
    }

    function onPointerMove(ev) {
      var pt = getLocalXY(ev);
      if (activePointers[ev.pointerId]) {
        activePointers[ev.pointerId] = pt;
      }
      hoverX = pt.x;
      hoverY = pt.y;
      hoverActive = true;

      if (pointerCount >= 2) {
        var pd = getPinchDistance();
        if (lastPinchDist > 4 && pd > 4) {
          zoom = clamp(zoom * (pd / lastPinchDist), MIN_ZOOM, MAX_ZOOM);
          dragMoved = true;
        }
        lastPinchDist = pd;
        lastInteractMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        userSpinPausedUntil = lastInteractMs + IDLE_RESUME_MS;
        markDirty();
        return;
      }

      if (userDragging && ev.pointerId === dragPointerId && mode !== 'omnidirectional_range_proxy') {
        var dx = pt.x - lastPointerX;
        var dy = pt.y - lastPointerY;
        lastPointerX = pt.x;
        lastPointerY = pt.y;
        if (Math.abs(pt.x - dragStartX) + Math.abs(pt.y - dragStartY) > 5) {
          dragMoved = true;
          hideTooltip();
        }
        var sens = 0.0072 / clamp(zoom, 0.75, 1.35);
        yaw += dx * sens;
        pitch = clamp(pitch + dy * sens, MIN_PITCH, MAX_PITCH);
        velYaw = dx * sens * 44;
        velPitch = dy * sens * 44;
        lastInteractMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        userSpinPausedUntil = lastInteractMs + IDLE_RESUME_MS;
        markDirty();
        return;
      }

      if (mode === '3d_tetrahedral_array') {
        var idx = hitTestClick(pt.x, pt.y);
        hoveredClickIdx = idx;
        notifyHover(idx, pt.x, pt.y);
        markDirty();
      }
    }

    function onPointerUp(ev) {
      var pt = getLocalXY(ev);
      if (canvas.releasePointerCapture) {
        try {
          canvas.releasePointerCapture(ev.pointerId);
        } catch (err) {
          /* ignore */
        }
      }
      var wasClick = userDragging && ev.pointerId === dragPointerId && !dragMoved;
      delete activePointers[ev.pointerId];
      pointerCount = Object.keys(activePointers).length;
      if (pointerCount === 0) {
        userDragging = false;
        dragPointerId = null;
        lastPinchDist = 0;
        canvas.style.cursor = hoveredClickIdx >= 0 ? 'pointer' : 'grab';
      }

      if (wasClick && mode === '3d_tetrahedral_array') {
        var idx = hitTestClick(pt.x, pt.y);
        options.selectedClickIdx = idx;
        hoveredClickIdx = idx;
        notifyHover(idx, pt.x, pt.y);
        if (onSelectClick) {
          if (idx >= 0) {
            onSelectClick(clicks[idx].raw, clicks[idx].origIdx);
          } else {
            onSelectClick(null, -1);
          }
        }
      }
      markDirty();
    }

    function onPointerLeave() {
      if (!userDragging) {
        hoverActive = false;
        hoveredClickIdx = -1;
        notifyHover(-1, 0, 0);
        markDirty();
      }
    }

    function onWheel(ev) {
      if (mode === 'omnidirectional_range_proxy') {
        return;
      }
      ev.preventDefault();
      var delta = ev.deltaY;
      if (ev.deltaMode === 1) {
        delta *= 16;
      } else if (ev.deltaMode === 2) {
        delta *= 120;
      }
      var factor = Math.exp(-delta * 0.0012);
      zoom = clamp(zoom * factor, MIN_ZOOM, MAX_ZOOM);
      resetAnimating = false;
      markDirty();
    }

    function onDoubleClick() {
      if (mode !== 'omnidirectional_range_proxy') {
        resetView();
      }
    }

    function onVisibilityChange() {
      if (typeof document !== 'undefined' && !document.hidden) {
        lastFrameMs = 0;
        markDirty();
      }
    }

    function onWindowResize() {
      resize();
    }

    function onReducedMotionChange() {
      syncReducedMotion();
      markDirty();
    }

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('dblclick', onDoubleClick);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    var resizeObserver = null;
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(function () {
        resize();
      });
      resizeObserver.observe(parent || canvas);
    } else if (typeof window !== 'undefined') {
      window.addEventListener('resize', onWindowResize);
    }

    if (mqReduced) {
      if (mqReduced.addEventListener) {
        mqReduced.addEventListener('change', onReducedMotionChange);
      } else if (mqReduced.addListener) {
        mqReduced.addListener(onReducedMotionChange);
      }
    }

    function destroy() {
      if (destroyed) {
        return;
      }
      destroyed = true;
      if (rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('dblclick', onDoubleClick);

      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      } else if (typeof window !== 'undefined') {
        window.removeEventListener('resize', onWindowResize);
      }
      if (mqReduced) {
        if (mqReduced.removeEventListener) {
          mqReduced.removeEventListener('change', onReducedMotionChange);
        } else if (mqReduced.removeListener) {
          mqReduced.removeListener(onReducedMotionChange);
        }
      }
      if (switchBtnEl) {
        switchBtnEl.removeEventListener('click', onSwitchClick);
      }
      if (switchBtnWrap && switchBtnWrap.parentNode) {
        switchBtnWrap.parentNode.removeChild(switchBtnWrap);
      }
      if (tooltipEl && tooltipEl.parentNode) {
        tooltipEl.parentNode.removeChild(tooltipEl);
      }
      if (parent && modifiedParentPos) {
        parent.style.position = origParentPos;
      }
      canvas.style.touchAction = origTouchAction;
      canvas.style.cursor = origCursor;
    }

    /* Initial size & iconic standby frame */
    resize();
    startLoop();

    return {
      setData: setData,
      setPlayheadGetter: setPlayheadGetter,
      setPlayhead: setPlayhead,
      setAutoSpin: setAutoSpin,
      setOptions: setOptions,
      resetView: resetView,
      getMode: function () { return mode; },
      getCounts: function () {
        return {
          total: counts.total,
          directional: counts.directional,
          clusters: counts.clusters
        };
      },
      getState: function () {
        return {
          mode: mode,
          yaw: yaw,
          pitch: pitch,
          zoom: zoom,
          playheadS: playheadS,
          selectedClickIdx: options.selectedClickIdx,
          hoveredClickIdx: hoveredClickIdx,
          autoSpin: options.autoSpin,
          counts: {
            total: counts.total,
            directional: counts.directional,
            clusters: counts.clusters
          }
        };
      },
      resize: resize,
      renderNow: renderNow,
      destroy: destroy
    };
  }

  var api = {
    createSphere3D: createSphere3D,
    CLUSTER_PALETTE: CLUSTER_PALETTE.slice(),
    azElToUnitVec: azElToUnitVec,
    detectMode: detectMode
  };

  var ns = global.WhaleUI = global.WhaleUI || {};
  ns.Sphere3D = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
