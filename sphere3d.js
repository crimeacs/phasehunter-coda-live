/* Ear of Poseidon — 3D Underwater Acoustic Column (Three.js r147, classic UMD global window.THREE)
 * No build step. Attaches to window.WhaleUI.Sphere3D (used by app.js) and window.PhaseHunterSphere3D.
 *   { createSphere3D, summarizeWhales, CLUSTER_PALETTE, azElToUnitVec, detectMode }
 *
 * Axes are the backend's array frame, unmodified: ux = cos(el)sin(az), uy = sin(el) (up), uz = cos(el)cos(az).
 * Scene, top to bottom: water surface and light shafts, swimming whales around a flat range plane at array depth,
 * the moored array, then the seafloor. File, factory and API names keep "sphere" so existing callers still work.
 * Playback state (which clicks glow) is evaluated in shaders from one uPlay uniform, so the per-frame
 * JS cost does not grow with the number of clicks.
 */
(function (global) {
  'use strict';

  var TWO_PI = Math.PI * 2;
  var DEG = Math.PI / 180;
  var MODE_3D = '3d_tetrahedral_array';
  var MODE_OMNI = 'omnidirectional_range_proxy';

  var FOV = 40;
  var DEFAULT_YAW = -1.0;
  var DEFAULT_PITCH = 0.24;
  var MIN_ZOOM = 0.62;
  var MAX_ZOOM = 1.85;
  var MIN_PITCH = -0.08;           /* the camera never goes under the seafloor */
  var MAX_PITCH = 1.28;
  var AUTO_SPIN_RAD_S = 0.11;
  var IDLE_RESUME_MS = 5200;
  var TRAIL_MAX_GAP_S = 2.0;
  var BEAM_LIFE_S = 0.9;
  var PULSE_POOL = 16;
  var PULSE_LIFE_3D = 1.25;
  var PULSE_LIFE_OMNI = 2.15;
  var TETRA_R = 0.15;
  var PICK_RADIUS_PX = 11;

  /* Ocean column. Scene units, not metres: horizontal distance is range, the vertical layout is schematic. */
  var VIEW_HALF_H = 1.52;          /* half extents the camera must fit at the orbit centre */
  var VIEW_HALF_W = 1.72;
  var VIEW_CENTER_Y = 0.02;
  var SURFACE_Y = 1.42;
  var SURFACE_R = 5.2;
  var RANGE_R0 = 0.30;             /* scene radius of range 0: keeps near clicks clear of the array */
  var RANGE_R1 = 1.30;             /* scene radius of the outermost range ring */
  var DISC_R = 1.42;
  var RANGE_RINGS_M = [500, 1500, 3000];
  var TERRAIN_R = 2.9;
  var TERRAIN_STRETCH = 1.5;       /* horizontal scale of the relief */
  var TERRAIN_RELIEF = 1.25;
  var TERRAIN_SEGS = 190;
  var TERRAIN_TOP = -1.07;
  var WHALE_LEN = 0.46;            /* drawn far larger than life so the animal is readable */
  var TRACK_SMOOTH_S = 0.55;
  var IPI_MIN_CONF = 3;            /* same gate as the backend roster */

  var CLUSTER_PALETTE = [
    { hex: '#22d3ee', rgb: [34, 211, 238], name: 'Cyan' },
    { hex: '#34d399', rgb: [52, 211, 153], name: 'Emerald' },
    { hex: '#a78bfa', rgb: [167, 139, 250], name: 'Violet' },
    { hex: '#fbbf24', rgb: [251, 191, 36], name: 'Amber' },
    { hex: '#fb7185', rgb: [251, 113, 133], name: 'Rose' },
    { hex: '#60a5fa', rgb: [96, 165, 250], name: 'Blue' }
  ];

  /* ------------------------------------------------------------------ */
  /* Pure data helpers                                                   */
  /* ------------------------------------------------------------------ */

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function nowMs() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }

  function firstNum() {
    for (var i = 0; i < arguments.length; i++) {
      if (isNum(arguments[i])) { return arguments[i]; }
    }
    return NaN;
  }

  function azElToUnitVec(azDeg, elDeg) {
    var az = azDeg * DEG;
    var el = elDeg * DEG;
    var c = Math.cos(el);
    return { ux: c * Math.sin(az), uy: Math.sin(el), uz: c * Math.cos(az) };
  }

  /* Unit direction plus az/el for a click, or null when it carries no bearing. */
  function clickDirection(c) {
    if (!c || typeof c !== 'object') { return null; }
    var hasAngles = isNum(c.az_deg) && isNum(c.el_deg);
    var x, y, z;
    if (isNum(c.ux) && isNum(c.uy) && isNum(c.uz)) {
      var len = Math.sqrt(c.ux * c.ux + c.uy * c.uy + c.uz * c.uz);
      if (len > 1e-4) {
        x = c.ux / len; y = c.uy / len; z = c.uz / len;
        return {
          x: x, y: y, z: z,
          az: ((firstNum(c.az_deg, Math.atan2(x, z) / DEG) % 360) + 360) % 360,
          el: firstNum(c.el_deg, Math.asin(clamp(y, -1, 1)) / DEG)
        };
      }
    }
    if (!hasAngles) { return null; }
    var v = azElToUnitVec(c.az_deg, c.el_deg);
    return { x: v.ux, y: v.uy, z: v.uz, az: ((c.az_deg % 360) + 360) % 360, el: clamp(c.el_deg, -90, 90) };
  }

  function detectMode(data) {
    if (!data || typeof data !== 'object') { return 'idle'; }
    if (data.localization_mode === MODE_3D || data.localization_mode === MODE_OMNI) {
      return data.localization_mode;
    }
    if (data.is_3d === false) { return MODE_OMNI; }
    if (data.is_3d === true) { return MODE_3D; }
    var clicks = Array.isArray(data.clicks) ? data.clicks : [];
    return clicks.some(clickDirection) ? MODE_3D : MODE_OMNI;
  }

  function getClusterKey(item) {
    var ids = [item.cluster_id, item.whale_id];
    for (var i = 0; i < ids.length; i++) {
      if (ids[i] !== undefined && ids[i] !== null && ids[i] !== '') { return ids[i]; }
    }
    return 0;
  }

  function clusterColorIdx(key) {
    var n = CLUSTER_PALETTE.length;
    if (isNum(key)) { return ((Math.floor(key) % n) + n) % n; }
    var s = String(key);
    var m = s.match(/(\d+)\s*$/);
    if (m) { return parseInt(m[1], 10) % n; }
    var h = 0;
    for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) >>> 0; }
    return h % n;
  }

  function clusterLabel(model, keyStr) { return model.labels[keyStr] || 'Cluster ' + keyStr; }

  /* Rings sit at 500 m, 1.5 km and 3 km; the trio scales together when the data needs a different reach. */
  function ringScale(maxDist) {
    var tiers = [0.1, 0.2, 0.5, 1, 2, 5, 10];
    for (var i = 0; i < tiers.length; i++) {
      if (maxDist <= RANGE_RINGS_M[2] * tiers[i]) { return tiers[i]; }
    }
    return Math.ceil(maxDist / RANGE_RINGS_M[2]);
  }

  function fmtRange(m) {
    return m >= 1000 ? String(Math.round(m / 100) / 10) + ' km' : Math.round(m) + ' m';
  }

  function quantile(sorted, q) {
    var pos = (sorted.length - 1) * q;
    var lo = Math.floor(pos);
    var hi = Math.min(sorted.length - 1, lo + 1);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }

  function ascending(a, b) { return a - b; }
  function rangeToRadius(distM, scaleMax) { return RANGE_R0 + (RANGE_R1 - RANGE_R0) * clamp(distM / scaleMax, 0, 1); }
  /* Steep bearings are held between seafloor and surface. */
  function clampDepth(y) { return clamp(y, TERRAIN_TOP + 0.12, SURFACE_Y - 0.18); }

  function median(values) { return values.length ? quantile(values.slice().sort(ascending), 0.5) : null; }
  function numOrNull(v) { return isNum(v) ? v : null; }

  /* One record per whale cluster, ordered W0, W1, ... Uses the backend roster (data.whales) when present and
   * otherwise derives the same fields from the clicks. The 3D view and the roster cards both read this, so a
   * label always means the same cluster in both. IPI spread always comes from the clicks. */
  function summarizeWhales(data) {
    var raw = data && typeof data === 'object' ? data : {};
    var clicks = Array.isArray(raw.detections_3d) && raw.detections_3d.length ? raw.detections_3d : raw.clicks;
    var groups = Object.create(null);
    var order = [];
    (Array.isArray(clicks) ? clicks : []).forEach(function (c) {
      if (!c || typeof c !== 'object') { return; }
      var id = getClusterKey(c);
      if (!groups[id]) { groups[id] = { id: id, clicks: [] }; order.push(groups[id]); }
      groups[id].clicks.push(c);
    });
    function time(c) { return firstNum(c.t, c.t_s, c.time_s, 0); }
    order.forEach(function (g) { g.clicks.sort(function (a, b) { return time(a) - time(b); }); });

    function derive(g) {
      var located = g.clicks.map(function (c) { return { t: time(c), dir: clickDirection(c) }; })
        .filter(function (c) { return c.dir; });
      var first = located[0];
      var last = located[located.length - 1];
      var sweep = first ? ((last.dir.az - first.dir.az + 540) % 360) - 180 : null;
      var span = first ? last.t - first.t : 0;
      return {
        nClicks: g.clicks.length,
        azStart: first ? first.dir.az : null, azEnd: first ? last.dir.az : null, azSweep: sweep,
        angSpeed: span >= 0.05 ? Math.abs(sweep) / span : null,
        elMedian: median(located.map(function (c) { return c.dir.el; })),
        tdoaResidMed: median(g.clicks.map(function (c) { return c.tdoa_resid_ms; }).filter(isNum)),
        distMedian: null
      };
    }
    function ipiStats(g) {
      var v = (g ? g.clicks : []).filter(function (c) { return isNum(c.ipi_ms) && c.ipi_conf >= IPI_MIN_CONF; })
        .map(function (c) { return c.ipi_ms; }).sort(ascending);
      return { n: v.length, med: v.length > 1 ? quantile(v, 0.5) : null,
        lo: v.length > 1 ? quantile(v, 0.25) : null, hi: v.length > 1 ? quantile(v, 0.75) : null };
    }

    var out;
    if (Array.isArray(raw.whales) && raw.whales.length) {
      out = raw.whales.filter(function (w) { return w && typeof w === 'object'; }).map(function (w, i) {
        var id = getClusterKey(w);
        var ipi = ipiStats(groups[id]);
        return {
          clusterId: id, label: 'W' + String(id),
          nClicks: firstNum(w.n_clicks, groups[id] ? groups[id].clicks.length : 0),
          azStart: numOrNull(w.az_start_deg), azEnd: numOrNull(w.az_end_deg), azSweep: numOrNull(w.az_sweep_deg),
          angSpeed: w.n_clicks > 1 ? numOrNull(w.bearing_sweep_deg_s !== undefined ? w.bearing_sweep_deg_s : w.ang_speed_deg_s) : null,
          elMedian: numOrNull(w.el_median_deg), distMedian: null,
          tdoaResidMed: numOrNull(w.tdoa_resid_median_ms),
          ipiMs: numOrNull(w.ipi_ms), ipiN: firstNum(w.ipi_n_valid, ipi.n), ipiLo: ipi.lo, ipiHi: ipi.hi,
          ipiIqrMs: numOrNull(w.ipi_iqr_ms), ipiQuality: typeof w.ipi_quality === 'string' ? w.ipi_quality : null,
          lengthM: w.ipi_quality === 'locked' ? numOrNull(w.est_length_m) : null
        };
      });
    } else {
      order.sort(function (a, b) {
        return b.clicks.length - a.clicks.length || time(a.clicks[0]) - time(b.clicks[0]);
      });
      out = order.map(function (g, i) {
        var w = derive(g);
        var ipi = ipiStats(g);
        w.clusterId = g.id;
        w.label = 'W' + i;
        w.ipiMs = ipi.med;
        w.ipiN = ipi.n;
        w.ipiLo = ipi.lo;
        w.ipiHi = ipi.hi;
        /* Gordon (1991) length from inter-pulse interval, clamped like the backend. */
        w.lengthM = ipi.med === null ? null : clamp(4.833 + 1.453 * ipi.med - 0.001 * ipi.med * ipi.med, 7, 18.5);
        return w;
      });
    }
    out.forEach(function (w) { w.colorIdx = clusterColorIdx(w.clusterId); });
    return out;
  }

  /* ---------- Seafloor ---------- */

  var TERRAIN_BY_PRESET = [
    [/norway|s09|mbari|monterey|canyon/i, 'submarine_canyon'],
    [/axial|seamount/i, 'volcanic_seamount'],
    [/slope/i, 'abyssal_slope'],
    [/orcasound|bush_point|port_townsend/i, 'coastal_shelf']
  ];
  var TERRAIN_TYPES = ['submarine_canyon', 'volcanic_seamount', 'coastal_shelf', 'abyssal_slope', 'open_ocean'];

  function seafloorInfo(raw) {
    var profile = (raw && raw.bathymetry_profile) || {};
    var preset = String((raw && raw.preset) || '');
    var type = TERRAIN_TYPES.indexOf(profile.terrain_type) >= 0 ? profile.terrain_type : null;
    TERRAIN_BY_PRESET.forEach(function (rule) { if (!type && rule[0].test(preset)) { type = rule[1]; } });
    return {
      type: type || 'open_ocean',
      /* An upload has no known site, so its default depth would be invented. */
      depthM: raw && !raw.is_upload && isNum(profile.seafloor_depth_m) ? profile.seafloor_depth_m : null,
      seed: /mbari|monterey/i.test(preset + ' ' + (profile.site || '')) ? 2 : 1
    };
  }

  function smooth(a, b, x) { var k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); }

  /* Procedural relief in scene units: height(x, z) plus hydrothermal glow heat(x, z). Not survey data. */
  function makeTerrain(type, seed) {
    function hash(i, j) {
      var h = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453;
      return h - Math.floor(h);
    }
    function noise(x, y) {
      var i = Math.floor(x);
      var j = Math.floor(y);
      var u = smooth(0, 1, x - i);
      var v = smooth(0, 1, y - j);
      return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
    }
    function fbm(x, y) { return 0.55 * noise(x, y) + 0.29 * noise(x * 2.1 + 5, y * 2.1) + 0.16 * noise(x * 4.3, y * 4.3 + 9) - 0.5; }

    /* v runs along the canyon / down the slope. The angle gives the opening camera a view up the valley. */
    var ca = Math.cos(1.36);
    var sa = Math.sin(1.36);
    var bend = seed === 2 ? 0.34 : 0.17;
    var shapes = {
      submarine_canyon: function (u, v) {
        var n = fbm(u * 2.4 + 3, v * 2.4);
        var d = Math.abs(u - bend * Math.sin(1.9 * v + seed) - 0.06 * Math.sin(5.1 * v));
        var wall = 1 - Math.exp(-Math.pow(d / 0.46, 1.15));
        var gully = Math.pow(Math.abs(Math.sin(v * 5.2 + n * 3.2 + (u > 0 ? 1.1 : 0))), 0.7) - 0.6;
        return -1.72 + 0.64 * wall + 0.40 * gully * wall * (1 - wall) + 0.11 * n * wall;
      },
      volcanic_seamount: function (u, v) {
        var n = fbm(u * 2.6, v * 2.6 + 4);
        var r = Math.sqrt(u * u * 1.35 + v * v * 0.8) + 0.12 * n;
        var breach = 1 - 0.55 * Math.exp(-Math.pow((Math.atan2(u, v) - 0.55) / 0.42, 2));
        var rim = 0.40 * breach * Math.exp(-Math.pow((r - 0.70) / (r < 0.70 ? 0.10 : 0.24), 2));
        var rift = 0.17 * Math.exp(-Math.pow(u / 0.13, 2)) * smooth(0.65, 1.0, Math.abs(v));
        return -1.78 + 0.27 * Math.exp(-Math.pow(r / 1.05, 4)) + rim + rift + 0.13 * n;
      },
      coastal_shelf: function (u, v) {
        var n = fbm(u * 1.9, v * 1.9);
        return -1.16 - 0.42 * smooth(-0.15, 1.35, v + 0.35 * n) + 0.10 * n + 0.012 * Math.sin(v * 21 + n * 7);
      },
      abyssal_slope: function (u, v) {
        var n = fbm(u * 1.7, v * 1.7 + 2);
        var fall = smooth(-1.5, 0.95, v);
        return -1.12 - 0.62 * fall + 0.055 * Math.sin(u * 7.5 + n * 4) * fall * (1 - fall) * 4 + 0.10 * n;
      },
      open_ocean: function (u, v) { return -1.42 + 0.26 * fbm(u * 1.6, v * 1.6); }
    };
    var shape = shapes[type];
    function toU(x, z) { return (x * ca - z * sa) / TERRAIN_STRETCH; }
    function toV(x, z) { return (x * sa + z * ca) / TERRAIN_STRETCH; }
    return {
      height: function (x, z) { return TERRAIN_TOP + Math.min(0, shape(toU(x, z), toV(x, z)) - TERRAIN_TOP) * TERRAIN_RELIEF; },
      heat: function (x, z) {
        if (type !== 'volcanic_seamount') { return 0; }
        var u = toU(x, z);
        var v = toV(x, z);
        var fissure = Math.exp(-Math.pow((u - 0.30 - 0.07 * Math.sin(v * 6)) / 0.05, 2)) * smooth(0.62, 0.35, Math.abs(v));
        var rift = Math.exp(-Math.pow(u / 0.05, 2)) * smooth(0.75, 0.95, Math.abs(v)) * 0.45;
        return (fissure + rift) * clamp(0.75 + 1.6 * fbm(u * 5, v * 5), 0, 1);
      }
    };
  }

  /* Smoothed track through one run of located clicks. The range is a received-level proxy that can jump by a
   * kilometre between clicks, so az, el and range are averaged over neighbouring clicks before drawing. */
  function smoothRun(run) {
    var az = [];
    run.forEach(function (c, i) {
      var a = Math.atan2(c.dir.x, c.dir.z);
      if (i) { a = az[i - 1] + Math.atan2(Math.sin(a - az[i - 1]), Math.cos(a - az[i - 1])); }
      az.push(a);
    });
    var pts = run.map(function (c) {
      var w = 0;
      var a = 0;
      var e = 0;
      var r = 0;
      run.forEach(function (d, j) {
        var k = Math.exp(-0.5 * Math.pow((d.t - c.t) / TRACK_SMOOTH_S, 2));
        w += k; a += k * az[j]; e += k * Math.asin(clamp(d.dir.y, -1, 1)); r += k * d.r;
      });
      a /= w; e /= w; r /= w;
      return { t: c.t, x: Math.cos(e) * Math.sin(a) * r, y: clampDepth(Math.sin(e) * r), z: Math.cos(e) * Math.cos(a) * r, az: a, el: e };
    });
    /* Heading uses only the bearing sweep (least squares over the run), never the uncalibrated range. */
    var n = pts.length;
    var mt = 0;
    var ma = 0;
    var me = 0;
    pts.forEach(function (p) { mt += p.t / n; ma += p.az / n; me += p.el / n; });
    var tt = 0;
    var ta = 0;
    var te = 0;
    pts.forEach(function (p) { tt += (p.t - mt) * (p.t - mt); ta += (p.t - mt) * (p.az - ma); te += (p.t - mt) * (p.el - me); });
    return { points: pts, azRate: tt > 1e-6 ? ta / tt : 0, elRate: tt > 1e-6 ? te / tt : 0 };
  }

  /* Where a whale is drawn at time t: on its track at the playhead, held at the ends of each run.
   * hx,hy,hz is null-like (known = false) when one click gives no direction of travel. */
  function whaleAt(track, t, out) {
    var run = track.runs[0];
    track.runs.forEach(function (r) { if (r.points[0].t <= t) { run = r; } });
    var p = run.points;
    var i = 0;
    while (i < p.length - 2 && p[i + 1].t < t) { i++; }
    var a = p[i];
    var b = p[Math.min(i + 1, p.length - 1)];
    var k = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0;
    out.x = a.x + (b.x - a.x) * k;
    out.y = a.y + (b.y - a.y) * k;
    out.z = a.z + (b.z - a.z) * k;
    var az = a.az + (b.az - a.az) * k;
    var e = a.el + (b.el - a.el) * k;
    var hx = run.azRate * Math.cos(e) * Math.cos(az) - run.elRate * Math.sin(e) * Math.sin(az);
    var hy = run.elRate * Math.cos(e);
    var hz = -run.azRate * Math.cos(e) * Math.sin(az) - run.elRate * Math.sin(e) * Math.cos(az);
    var len = Math.sqrt(hx * hx + hy * hy + hz * hz);
    out.known = len > 0.005;
    if (!out.known) { hx = Math.cos(az); hy = 0; hz = -Math.sin(az); len = 1; }
    out.hx = hx / len; out.hy = hy / len; out.hz = hz / len;
    out.heard = track.times[0] <= t + 0.012;
    out.sinceClick = Infinity;
    track.times.forEach(function (ct) { if (ct <= t + 0.012) { out.sinceClick = Math.max(0, t - ct); } });
    return out;
  }

  /* Raw API payload -> everything the scene and HUD need. */
  function buildModel(data) {
    var raw = data && typeof data === 'object' ? data : null;
    var geom = (raw && raw.array_geometry) || {};
    var model = {
      mode: detectMode(raw),
      arrayKind: raw && raw.preset === 's06_dominica_vertical_4ch' ? 'vertical' :
        raw && raw.preset === 's08_hiceas_hawaii_6ch' ? 'towed' :
        raw && raw.preset === 'ooi_axial_obs_live' ? 'obs' : 'tetra',
      clicks: [], codas: [], clusters: [], trails: [], tracks: [],
      directional: 0, hasDist: false, distIsProxy: false,
      distScaleMax: RANGE_RINGS_M[2], durationS: 6,
      nChannels: raw ? firstNum(raw.n_channels, geom.n_channels, 4) : 4,
      station: raw && raw.station ? String(raw.station) : '',
      seafloor: seafloorInfo(raw), labels: Object.create(null),
      bearingsUnoriented: /unoriented|no compass/i.test(String(geom.bearing_frame || ''))
    };
    if (!raw) { return model; }
    var rank = Object.create(null);
    summarizeWhales(raw).forEach(function (w, i) {
      model.labels[String(w.clusterId)] = w.label;
      rank[String(w.clusterId)] = i;
    });

    var src = (Array.isArray(raw.clicks) ? raw.clicks : []);
    var dists = [];
    var mags = [];
    var maxT = 0;
    src.forEach(function (c) {
      if (!c || typeof c !== 'object') { return; }
      if (isNum(c.dist_m) && c.dist_m > 0) {
        dists.push(c.dist_m);
        if (c.dist_is_proxy) { model.distIsProxy = true; }
      }
      if (isNum(c.mag_db)) { mags.push(c.mag_db); }
    });
    if (dists.length) {
      model.hasDist = true;
      dists.sort(ascending);
      model.distScaleMax = RANGE_RINGS_M[2] * ringScale(quantile(dists, dists.length >= 4 ? 0.95 : 1));
    }
    var magLo = 0;
    var magHi = 1;
    if (mags.length) {
      mags.sort(ascending);
      magLo = quantile(mags, mags.length >= 4 ? 0.05 : 0);
      magHi = quantile(mags, mags.length >= 4 ? 0.95 : 1);
      if (magHi - magLo < 3) {
        var mid = (magLo + magHi) / 2;
        magLo = mid - 6;
        magHi = mid + 6;
      }
    }

    var byKey = Object.create(null);
    src.forEach(function (c, origIdx) {
      if (!c || typeof c !== 'object') { return; }
      var t = firstNum(c.t, c.t_s, c.time_s, 0);
      var p = clamp(firstNum(c.p, c.prob, c.confidence, 0.72), 0, 1);
      var key = getClusterKey(c);
      var keyStr = String(key);
      var colorIdx = clusterColorIdx(key);
      var magDb = isNum(c.mag_db) ? c.mag_db : null;
      var magNorm = magDb === null ? p : clamp((magDb - magLo) / (magHi - magLo), 0, 1);
      var distM = null;
      var dir = model.mode === MODE_3D ? clickDirection(c) : null;
      var r = 1.0;
      maxT = Math.max(maxT, t);

      if (!byKey[keyStr]) {
        byKey[keyStr] = { key: key, keyStr: keyStr, colorIdx: colorIdx, count: 0, members: [] };
        model.clusters.push(byKey[keyStr]);
      }
      byKey[keyStr].count++;
      if (dir) {
        model.directional++;
        byKey[keyStr].members.push(model.clicks.length);
      }
      model.clicks.push({
        raw: c, origIdx: origIdx, t: t, p: p, magDb: magDb,
        energy: clamp(0.62 * magNorm + 0.38 * p, 0.05, 1),
        distM: distM, distIsProxy: Boolean(c.dist_is_proxy), dir: dir,
        r: r, x: dir ? dir.x * r : 0, y: dir ? clampDepth(dir.y * r) : 0, z: dir ? dir.z * r : 0,
        keyStr: keyStr, colorIdx: colorIdx
      });
    });
    function rankOf(cl) { return rank[cl.keyStr] === undefined ? Infinity : rank[cl.keyStr]; }
    model.clusters.sort(function (a, b) { return rankOf(a) === rankOf(b) ? 0 : rankOf(a) - rankOf(b); });

    /* One smoothed run per stretch of same-cluster clicks with no gap longer than TRAIL_MAX_GAP_S. */
    model.clusters.forEach(function (cl) {
      var located = cl.members.map(function (i) { return model.clicks[i]; }).sort(function (a, b) { return a.t - b.t; });
      if (!located.length) { return; }
      var runs = [];
      located.forEach(function (c, i) {
        if (!i || c.t - located[i - 1].t > TRAIL_MAX_GAP_S) { runs.push([]); }
        runs[runs.length - 1].push(c);
      });
      runs = runs.map(smoothRun);
      model.tracks.push({
        keyStr: cl.keyStr, colorIdx: cl.colorIdx, label: clusterLabel(model, cl.keyStr), runs: runs,
        times: located.map(function (c) { return c.t; })
      });
      runs.forEach(function (run) {
        /* coincident points would give the spline zero length */
        var pts = run.points.filter(function (p, i, all) {
          return !i || Math.abs(p.x - all[i - 1].x) + Math.abs(p.y - all[i - 1].y) + Math.abs(p.z - all[i - 1].z) > 1e-4;
        });
        if (pts.length > 1) { model.trails.push({ points: pts, colorIdx: cl.colorIdx, keyStr: cl.keyStr }); }
      });
    });

    (Array.isArray(raw.codas) ? raw.codas : []).forEach(function (cd) {
      if (!cd || typeof cd !== 'object') { return; }
      var ts = firstNum(cd.t_start, cd.start_s, cd.t);
      if (!isNum(ts)) { return; }
      var te = Math.max(ts, firstNum(cd.t_end, cd.end_s, ts + 0.9));
      maxT = Math.max(maxT, te);
      var key = getClusterKey(cd);
      model.codas.push({
        tStart: ts, tEnd: te, keyStr: String(key), colorIdx: clusterColorIdx(key),
        pattern: String(cd.rhythm_code || cd.pattern || '')
      });
    });

    model.durationS = isNum(raw.duration_s) && raw.duration_s > 0 ? raw.duration_s : Math.max(6, maxT + 0.5);
    return model;
  }

  /* ------------------------------------------------------------------ */
  /* DOM overlay                                                         */
  /* ------------------------------------------------------------------ */

  var STYLE_ID = 'ph-s3d-style';
  var CSS = [
    '.ph-s3d-hud{position:absolute;inset:0;z-index:5;padding:12px;display:flex;flex-direction:column;justify-content:space-between;gap:8px;pointer-events:none;font:500 11px/1.4 var(--font-sans,system-ui,sans-serif);color:#b6cee4}',
    '.ph-s3d-row{display:flex;justify-content:space-between;gap:8px 14px;min-width:0}',
    '.ph-s3d-top{align-items:flex-start}.ph-s3d-bottom{align-items:flex-end}',
    '.ph-s3d-badge,.ph-s3d-pill{background:rgba(3,10,22,.66);border:1px solid rgba(56,189,248,.24);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}',
    '.ph-s3d-badge{flex:0 1 auto;min-width:0;padding:6px 11px 7px;border-radius:10px}',
    '.ph-s3d-title{display:flex;align-items:center;gap:7px;font-weight:650;color:#ecf5ff}',
    '.ph-s3d-dot{flex:none;width:7px;height:7px;border-radius:50%;background:#22d3ee;box-shadow:0 0 9px currentColor;color:#22d3ee}',
    '.ph-s3d-sub{margin-top:1px;padding-left:14px;font-size:10.5px;color:#9dbad4}',
    '.ph-s3d-hud.is-omni .ph-s3d-badge{border-color:rgba(251,191,36,.36)}',
    '.ph-s3d-hud.is-omni .ph-s3d-dot{background:#fbbf24;color:#fbbf24}',
    '.ph-s3d-pill{flex:none;padding:4px 11px;border-radius:999px;font:600 10.5px/1.4 var(--font-mono,ui-monospace,monospace);font-variant-numeric:tabular-nums;white-space:nowrap}',
    '.ph-s3d-legend{flex:0 1 auto;min-width:0;display:flex;flex-wrap:wrap;gap:2px 1px;margin:0 0 -4px -7px;padding:0;list-style:none;font:500 10.5px/1.4 var(--font-mono,ui-monospace,monospace);text-shadow:0 1px 4px #010409}',
    '.ph-s3d-legend li{display:flex}',
    '.ph-s3d-legend button{pointer-events:auto;display:inline-flex;align-items:center;gap:5px;min-height:24px;margin:0;padding:2px 7px;border:1px solid transparent;border-radius:999px;background:none;color:inherit;font:inherit;text-shadow:inherit;white-space:nowrap;cursor:pointer;transition:opacity .2s,border-color .2s,background .2s}',
    '.ph-s3d-legend button:hover{border-color:rgba(125,211,252,.4);background:rgba(3,10,22,.6)}',
    '.ph-s3d-legend button[aria-pressed="true"]{border-color:currentColor;background:rgba(3,10,22,.78);color:#ecf5ff}',
    '.ph-s3d-legend i{width:7px;height:7px;border-radius:50%;box-shadow:0 0 8px currentColor;background:currentColor}',
    '.ph-s3d-hint{flex:none;margin-left:auto;font-size:10.5px;color:#84a2be;white-space:nowrap;text-shadow:0 1px 4px #010409}',
    '.ph-s3d-omni{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;align-items:center;gap:10px}',
    '.ph-s3d-omni .ph-sphere-switch-btn{pointer-events:auto;max-width:100%}',
    '.ph-s3d-time{position:relative;width:min(420px,90%);height:9px}',
    '.ph-s3d-time::before{content:"";position:absolute;left:0;right:0;top:4px;height:1px;background:rgba(148,163,184,.34)}',
    '.ph-s3d-time i{position:absolute;top:0;width:1.5px;height:9px;margin-left:-.75px;border-radius:1px;opacity:.8}',
    '.ph-s3d-time b{position:absolute;left:0;top:1px;width:7px;height:7px;margin-left:-3.5px;border-radius:50%;background:#ecfeff;box-shadow:0 0 8px #67e8f9}',
    '.ph-s3d-hud.is-narrow .ph-s3d-row{flex-wrap:wrap}',
    '.ph-s3d-hud.is-narrow .ph-s3d-hint{display:none}',
    '.ph-s3d-tip{white-space:nowrap;font-size:11px}',
    '.ph-s3d-tip strong{display:flex;align-items:center;gap:6px;margin-bottom:3px}',
    '.ph-s3d-tip strong i{width:7px;height:7px;border-radius:50%}',
    '.ph-s3d-tip dl{display:grid;grid-template-columns:auto auto;gap:0 12px;margin:0}',
    '.ph-s3d-tip dt{color:#84a2be}.ph-s3d-tip dd{margin:0;text-align:right}',
    '.ph-s3d-fallback{position:absolute;inset:0;z-index:4;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:64px 24px;text-align:center;color:#b6cee4;font-size:13px}',
    '.ph-s3d-fallback strong{color:#ecf5ff;font-size:14px}'
  ].join('\n');

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) { node.className = className; }
    if (text !== undefined) { node.textContent = text; }
    return node;
  }

  function createHud(parent, cfg) {
    if (!document.getElementById(STYLE_ID)) {
      var style = el('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    var root = el('div', 'ph-s3d-hud');
    var top = el('div', 'ph-s3d-row ph-s3d-top');
    var badge = el('div', 'ph-s3d-badge');
    var titleRow = el('div', 'ph-s3d-title');
    var title = el('span');
    var sub = el('div', 'ph-s3d-sub');
    var pill = el('div', 'ph-s3d-pill');
    titleRow.appendChild(el('span', 'ph-s3d-dot'));
    titleRow.appendChild(title);
    badge.appendChild(titleRow);
    badge.appendChild(sub);
    top.appendChild(badge);
    top.appendChild(pill);

    var bottom = el('div', 'ph-s3d-row ph-s3d-bottom');
    var legend = el('ul', 'ph-s3d-legend');
    var hint = el('div', 'ph-s3d-hint', 'Whales enlarged · Drag to orbit · Scroll to zoom');
    var omni = el('div', 'ph-s3d-omni');
    var time = el('div', 'ph-s3d-time');
    var timeHead = el('b');
    legend.setAttribute('aria-label', 'Whales: select one to isolate it');
    time.setAttribute('aria-hidden', 'true');
    var button = null;
    function onSwitch(ev) {
      ev.preventDefault();
      cfg.onSwitchTo3D('s09_norway_3d');
    }
    if (cfg.showSwitchButton) {
      button = el('button', 'ph-sphere-switch-btn', cfg.switchButtonLabel);
      button.type = 'button';
      button.addEventListener('click', onSwitch);
      omni.appendChild(button);
    }
    omni.appendChild(time);
    [legend, omni, hint].forEach(function (n) { bottom.appendChild(n); });
    root.appendChild(top);
    root.appendChild(bottom);
    parent.appendChild(root);

    var tip = null;
    if (cfg.showTooltip) {
      tip = el('div', 'ph-canvas-tooltip ph-sphere-tooltip ph-s3d-tip');
      tip.setAttribute('role', 'status');
      tip.hidden = true;
      parent.appendChild(tip);
    }

    var model = null;
    var lastPill = '';
    var tipIdx = -1;
    var fallback = null;

    return {
      setModel: function (m) {
        model = m;
        lastPill = '';
        var is3d = m.mode === MODE_3D;
        var isOmni = m.mode === MODE_OMNI;
        root.classList.toggle('is-omni', isOmni);
        if (is3d) {
          var geometry = {vertical:'Vertical array', towed:'Towed array', obs:'OBS polarization', tetra:'Tetrahedral TDOA'};
          title.textContent = geometry[m.arrayKind] + ' · ' + m.nChannels + '-ch' + (m.station ? ' · ' + m.station : '');
          sub.textContent = m.arrayKind === 'vertical' ? 'Elevation only · azimuth unknown' :
            m.arrayKind === 'towed' ? 'Cone angle only · position unknown' :
            m.directional + ' clicks · ' +
            (m.hasDist ? (m.distIsProxy ? 'proxy range to ' : 'range to ') + fmtRange(m.distScaleMax) : 'no range') +
            (m.bearingsUnoriented ? ' · array-local, not compass' : '');
        } else if (isOmni) {
          title.textContent = 'Single Hydrophone — Bearing unavailable';
          sub.textContent = '360° omnidirectional · pressure & timing only' +
            (m.hasDist ? ' · range proxy to ' + fmtRange(m.distScaleMax) : '');
        } else {
          title.textContent = 'Standby · Open Water Column';
          sub.textContent = 'Awaiting localization stream';
        }
        pill.hidden = m.mode === 'idle';
        omni.hidden = !isOmni;
        hint.hidden = isOmni;
        legend.hidden = !is3d;
        legend.textContent = '';
        m.clusters.slice(0, 6).forEach(function (c) {
          var li = el('li');
          var btn = el('button');
          var dot = el('i');
          dot.style.color = CLUSTER_PALETTE[c.colorIdx].hex;
          btn.type = 'button';
          btn.dataset.key = c.keyStr;
          btn.title = 'Isolate ' + clusterLabel(m, c.keyStr) + ' in 3D';
          btn.appendChild(dot);
          btn.appendChild(document.createTextNode(clusterLabel(m, c.keyStr) + ' (' + c.count + ')'));
          btn.addEventListener('click', function () { cfg.onToggleWhale(c.key); });
          li.appendChild(btn);
          legend.appendChild(li);
        });
        time.textContent = '';
        if (isOmni) {
          m.clicks.forEach(function (c) {
            var tick = el('i');
            tick.style.left = clamp(c.t / m.durationS, 0, 1) * 100 + '%';
            tick.style.background = CLUSTER_PALETTE[c.colorIdx].hex;
            time.appendChild(tick);
          });
          time.appendChild(timeHead);
        }
      },
      setHighlight: function (matches, soloKey) {
        legend.querySelectorAll('button').forEach(function (btn) {
          btn.style.opacity = matches(btn.dataset.key) ? '' : '0.45';
          btn.setAttribute('aria-pressed', String(btn.dataset.key === soloKey));
        });
      },
      setPlayhead: function (t) {
        if (!model || model.mode === 'idle') { return; }
        var coda = null;
        for (var i = 0; i < model.codas.length && !coda; i++) {
          var cd = model.codas[i];
          if (cd.pattern && t >= cd.tStart - 0.08 && t <= cd.tEnd + 0.45) { coda = cd; }
        }
        var text = (coda ? 'CODA ' + coda.pattern + ' · ' : 't = ') + t.toFixed(2) + ' s';
        if (text === lastPill) { return; }
        lastPill = text;
        pill.textContent = text;
        pill.style.color = coda ? CLUSTER_PALETTE[coda.colorIdx].hex : '';
        timeHead.style.left = clamp(t / model.durationS, 0, 1) * 100 + '%';
      },
      setNarrow: function (narrow) { root.classList.toggle('is-narrow', narrow); },
      showTip: function (idx, c, x, y, w, h) {
        if (!tip) { return; }
        if (idx !== tipIdx) {
          tipIdx = idx;
          tip.textContent = '';
          var head = el('strong');
          var dot = el('i');
          dot.style.background = CLUSTER_PALETTE[c.colorIdx].hex;
          head.appendChild(dot);
          head.appendChild(document.createTextNode(clusterLabel(model, c.keyStr)));
          tip.appendChild(head);
          var dl = el('dl');
          [
            ['Time', c.t.toFixed(3) + ' s'],
            ['Az', c.dir.az.toFixed(1) + '°'],
            ['El', (c.dir.el >= 0 ? '+' : '') + c.dir.el.toFixed(1) + '°'],
            ['Dist', c.distM === null ? 'n/a' : (c.distIsProxy ? '~' : '') + Math.round(c.distM) + ' m' + (c.distIsProxy ? ' (proxy)' : '')],
            ['Mag', c.magDb === null ? 'n/a' : c.magDb.toFixed(1) + ' dB'],
            ['p(click)', (c.p * 100).toFixed(1) + '%']
          ].forEach(function (row) {
            dl.appendChild(el('dt', '', row[0]));
            dl.appendChild(el('dd', '', row[1]));
          });
          tip.appendChild(dl);
        }
        tip.hidden = false;
        var tw = tip.offsetWidth;
        var th = tip.offsetHeight;
        var left = x + 16 + tw > w - 8 ? x - tw - 16 : x + 16;
        tip.style.left = Math.round(clamp(left, 8, Math.max(8, w - tw - 8))) + 'px';
        tip.style.top = Math.round(clamp(y - th / 2, 8, Math.max(8, h - th - 8))) + 'px';
      },
      hideTip: function () {
        tipIdx = -1;
        if (tip) { tip.hidden = true; }
      },
      setFallback: function (heading, detail) {
        if (fallback) { fallback.remove(); fallback = null; }
        if (heading) {
          fallback = el('div', 'ph-s3d-fallback');
          fallback.setAttribute('role', 'status');
          fallback.appendChild(el('strong', '', heading));
          fallback.appendChild(el('span', '', detail));
          parent.appendChild(fallback);
        }
      },
      destroy: function () {
        if (button) { button.removeEventListener('click', onSwitch); }
        this.setFallback(null);
        root.remove();
        if (tip) { tip.remove(); }
      }
    };
  }

  /* ------------------------------------------------------------------ */
  /* Shaders                                                             */
  /* ------------------------------------------------------------------ */

  var VS_VIEW = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW;',
    'void main(){',
    '  vec4 mv = modelViewMatrix * vec4(position,1.0);',
    '  vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);',
    '  vP = position; vW = (modelMatrix * vec4(position,1.0)).xyz;',
    '  gl_Position = projectionMatrix * mv;',
    '}'
  ].join('\n');

  /* Open water by view elevation: teal towards the surface, blue-black towards the deep. */
  var FS_BACKDROP = [
    'varying vec2 vUv; uniform float uTime; uniform float uAspect; uniform vec3 uView;',  /* pitch, tan(fov/2), yaw */
    'float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }',
    'void main(){',
    '  vec2 q = (vUv - 0.5) * 2.0 * uView.y;',
    '  float e = atan(q.y) - uView.x;',
    '  float up = smoothstep(-0.62, 0.20, e);',
    '  vec3 c = mix(vec3(0.002,0.007,0.020), vec3(0.006,0.052,0.098), smoothstep(0.0,0.62,up));',
    '  c = mix(c, vec3(0.020,0.205,0.265), smoothstep(0.55,1.0,up));',
    '  float side = q.x * uAspect;',
    '  c *= 1.0 - 0.42*smoothstep(0.15,0.75,abs(side));',
    '  float a = side / (1.25 - vUv.y*0.55);',
    '  float shaft = 0.5 + 0.5*sin(a*19.0 + uView.z*3.0 + uTime*0.07) * sin(a*8.3 - uTime*0.05 + 1.7);',
    '  c += vec3(0.02,0.095,0.11) * shaft * smoothstep(0.45,1.0,up) * 0.55;',
    '  c += (hash(gl_FragCoord.xy) - 0.5) / 255.0;',  /* dither: hides banding in the dark gradient */
    '  gl_FragColor = vec4(c,1.0);',
    '}'
  ].join('\n');

  /* Light shaft: a soft cone hanging from the surface, fading out with depth. */
  var FS_SHAFT = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW;',
    'uniform float uTime; uniform float uPhase; uniform float uGain;',
    'void main(){',
    '  float k = pow(clamp(dot(normalize(vN), normalize(vV)),0.0,1.0), 1.7);',
    '  float h = clamp(vP.y + 0.5, 0.0, 1.0);',
    '  float fall = pow(h, 1.45) * smoothstep(1.0, 0.94, h);',
    '  float ang = atan(vP.x, vP.z);',
    '  float streak = 0.70 + 0.30*sin(ang*7.0 + uPhase*3.0 + uTime*0.22) * sin(ang*3.0 - uTime*0.13 + uPhase);',
    '  float breathe = 0.80 + 0.20*sin(uTime*0.35 + uPhase*2.1);',
    '  gl_FragColor = vec4(mix(vec3(0.10,0.52,0.66), vec3(0.50,0.98,0.93), h) * k * fall * streak * breathe * uGain, 1.0);',
    '}'
  ].join('\n');

  /* Soft tube: densest where the surface faces the viewer, so thin geometry reads as light. */
  var FS_SOFT = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW;',
    'uniform vec3 uColor; uniform float uOpacity; uniform float uPower;',
    'void main(){',
    '  float k = pow(clamp(dot(normalize(vN), normalize(vV)),0.0,1.0), uPower);',
    '  gl_FragColor = vec4(uColor * uOpacity * k, 1.0);',
    '}'
  ].join('\n');

  /* Flat range plane at array depth: rings, compass ticks and breathing sonar waves. */
  var FS_DISC = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW;',
    'uniform float uTime; uniform float uWave; uniform float uTicks; uniform vec4 uRings;',
    'float line(float d, float px){ float w = fwidth(d); return 1.0 - smoothstep(w*px, w*(px+1.0), abs(d)); }',
    'void main(){',
    '  vec2 p = vP.xz; float r = length(p);',
    '  if (r > 1.0) discard;',
    '  float g = 0.035 + 0.045*r;',
    '  for (int i=0;i<4;i++){ if (uRings[i] > 0.0) g += (0.50 + 0.25*step(0.90,uRings[i]))*line(r - uRings[i], 0.35); }',
    '  float deg = degrees(atan(p.x,p.y));',
    '  float minor = abs(fract(deg/10.0+0.5)-0.5)*10.0*0.01745*r;',
    '  float major = abs(fract(deg/30.0+0.5)-0.5)*30.0*0.01745*r;',
    '  float card = abs(fract(deg/90.0+0.5)-0.5)*90.0*0.01745*r;',
    '  float rim = step(0.916,r);',
    '  g += uTicks*(0.60*line(minor,0.3)*rim*step(r,0.955) + 0.95*line(major,0.6)*rim + 0.16*line(card,0.4)*step(0.2,r));',
    '  float w = 0.0;',
    '  for (int k=0;k<3;k++){',
    '    float ph = fract(uTime/5.4 + float(k)/3.0);',
    '    float d = r - (0.08 + 0.92*ph);',
    '    w += (exp(-d*d*2600.0) + 0.30*exp(d*13.0)*step(d,0.0)) * (1.0-ph) * smoothstep(0.0,0.12,ph);',
    '  }',
    '  gl_FragColor = vec4(vec3(0.20,0.80,0.90)*g + vec3(0.20,0.85,0.92)*w*uWave, 1.0);',
    '}'
  ].join('\n');

  var FS_SHELL = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW;',
    'uniform vec3 uColor; uniform float uOpacity; uniform float uPower;',
    'void main(){',
    '  if (vW.y > ' + SURFACE_Y.toFixed(2) + ') discard;',  /* waves stop at the water surface */
    '  float ndv = abs(dot(normalize(vN), normalize(vV)));',
    '  gl_FragColor = vec4(uColor * uOpacity * (pow(1.0-ndv,uPower) + 0.035), 1.0);',
    '}'
  ].join('\n');

  var FS_RING = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW;',
    'uniform vec3 uColor; uniform float uOpacity; uniform float uWidth;',
    'void main(){',
    '  float d = (length(vP.xy) - 0.92) / uWidth;',
    '  float g = exp(-d*d) + 0.16*exp(d*0.55)*step(d,0.0);',
    '  gl_FragColor = vec4(uColor * uOpacity * g * step(length(vP.xy),1.0), 1.0);',
    '}'
  ].join('\n');

  var GLSL_ACTIVATION = [
    'uniform float uPlay;',
    'float activation(float t){ float age = uPlay - t; return age < -0.012 ? 0.0 : exp(-max(age,0.0)*3.6); }',
    'float heard(float t){ return mix(0.72, 1.0, step(t, uPlay)); }'
  ].join('\n');

  var VS_CORE = [
    GLSL_ACTIVATION,
    'attribute vec3 aColor; attribute vec2 aMeta; attribute float aHi;',
    'varying vec3 vN; varying vec3 vV; varying vec3 vC; varying float vA;',
    'void main(){',
    '  vA = activation(aMeta.x) * aHi;',
    '  float s = (0.0125 + 0.0135*aMeta.y) * (1.0 + 0.85*vA) * mix(0.7,1.0,aHi);',
    '  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position*s,1.0);',
    '  vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);',
    '  vC = aColor * heard(aMeta.x) * mix(0.22,1.0,aHi);',
    '  gl_Position = projectionMatrix * mv;',
    '}'
  ].join('\n');

  var FS_CORE = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vC; varying float vA;',
    'void main(){',
    '  float ndv = clamp(dot(normalize(vN), normalize(vV)),0.0,1.0);',
    '  vec3 c = vC * (0.72 + 0.45*ndv) + vec3(0.42)*pow(ndv,5.0)*max(vC.r,max(vC.g,vC.b));',
    '  gl_FragColor = vec4(mix(c, vec3(1.0), clamp(vA,0.0,1.0)*0.85), 1.0);',
    '}'
  ].join('\n');

  var VS_HALO = [
    GLSL_ACTIVATION,
    'attribute vec3 aColor; attribute vec2 aMeta; attribute float aHi;',
    'uniform float uPx; varying vec3 vC; varying float vA;',
    'void main(){',
    '  vA = activation(aMeta.x) * aHi;',
    '  vec4 mv = modelViewMatrix * vec4(position,1.0);',
    '  gl_Position = projectionMatrix * mv;',
    '  gl_PointSize = (0.095 + 0.075*aMeta.y) * (1.0 + 2.2*vA) * uPx / -mv.z;',
    '  vC = aColor * heard(aMeta.x) * mix(0.10,1.0,aHi) * (0.22 + 0.16*aMeta.y + 0.85*vA);',
    '}'
  ].join('\n');

  var FS_HALO = [
    'varying vec3 vC; varying float vA;',
    'void main(){',
    '  float r = length(gl_PointCoord - 0.5) * 2.0;',
    '  if (r > 1.0) discard;',
    '  float g = exp(-r*r*7.0) + 0.22*pow(1.0-r,2.0);',
    '  gl_FragColor = vec4(vC*g + vec3(0.7)*vA*exp(-r*r*40.0), 1.0);',
    '}'
  ].join('\n');

  var VS_TRAIL = [
    'attribute vec3 aColor; attribute float aTime; attribute float aHi;',
    'varying vec3 vN; varying vec3 vV; varying vec3 vC; varying float vT;',
    'void main(){',
    '  vec4 mv = modelViewMatrix * vec4(position,1.0);',
    '  vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);',
    '  vC = aColor * mix(0.10,1.0,aHi); vT = aTime;',
    '  gl_Position = projectionMatrix * mv;',
    '}'
  ].join('\n');

  var FS_TRAIL = [
    'uniform float uPlay; uniform float uTime; uniform float uOpacity; uniform float uPower;',
    'varying vec3 vN; varying vec3 vV; varying vec3 vC; varying float vT;',
    'void main(){',
    '  float k = pow(clamp(dot(normalize(vN), normalize(vV)),0.0,1.0), uPower);',
    '  float age = uPlay - vT;',
    '  float past = smoothstep(-0.05,0.05,age);',
    '  float comet = past * exp(-max(age,0.0)*2.2);',
    '  float flow = 0.86 + 0.14*sin(vT*16.0 - uTime*2.4);',
    '  float a = (0.52 + 0.30*past)*flow + 1.1*comet;',
    '  gl_FragColor = vec4((vC*a + vec3(0.55)*comet*k) * k * uOpacity, 1.0);',
    '}'
  ].join('\n');

  /* Pulses run from the whale towards the array, the way the sound travels. */
  var FS_BEAM = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW;',
    'uniform vec3 uColor; uniform float uOpacity; uniform float uTime;',
    'void main(){',
    '  float k = pow(clamp(dot(normalize(vN), normalize(vV)),0.0,1.0), 2.4);',
    '  float pulse = pow(0.5 + 0.5*sin(vP.y*26.0 + uTime*11.0), 5.0);',
    '  gl_FragColor = vec4((uColor*(0.40 + 0.9*pulse) + vec3(0.35)*pulse) * k * uOpacity, 1.0);',
    '}'
  ].join('\n');

  /* Seafloor: depth-tinted fill, bathymetric contours (every fourth one bold) and a survey grid. */
  var VS_TERRAIN = [
    'attribute float aHeat; varying vec3 vP; varying vec3 vNw; varying float vHeat;',
    'void main(){ vP = position; vNw = normal; vHeat = aHeat; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }'
  ].join('\n');

  var FS_TERRAIN = [
    'varying vec3 vP; varying vec3 vNw; varying float vHeat; uniform float uTime; uniform vec2 uSpan; uniform float uRadius;',
    'float iso(float v, float px){ float w = max(fwidth(v),1e-5); return (1.0 - smoothstep(px*0.5, px*0.5+1.0, abs(fract(v-0.5)-0.5)/w)) * smoothstep(0.55,0.22,w); }',
    'void main(){',
    '  float r = length(vP.xz) / uRadius;',
    '  float fade = 1.0 - smoothstep(0.55, 0.98, r);',
    '  if (fade < 0.004) discard;',
    '  float h = clamp((vP.y - uSpan.x) / (uSpan.y - uSpan.x), 0.0, 1.0);',
    '  vec3 n = normalize(vNw);',
    '  float lit = 0.35 + 0.65 * max(dot(n, normalize(vec3(-0.55,0.62,0.45))), 0.0);',
    '  vec3 deep = vec3(0.30,0.27,0.92); vec3 shoal = vec3(0.16,0.90,0.80);',
    '  vec3 tint = mix(deep, shoal, smoothstep(0.05,0.92,h));',
    '  vec3 c = mix(vec3(0.010,0.014,0.055), vec3(0.012,0.115,0.145), h) * (0.40 + 1.25*lit) + tint*0.075*lit*lit;',
    '  float level = vP.y / 0.056;',
    '  c += tint * (0.34*iso(level,0.5) + 0.62*iso(level/4.0,1.0));',
    '  c += vec3(0.20,0.55,0.85) * 0.085 * max(iso(vP.x/0.21,0.2), iso(vP.z/0.21,0.2));',
    '  float ph = fract(uTime/7.0); float d = r - ph*0.95;',
    '  c += tint * 0.22 * exp(-d*d*900.0) * (1.0-ph);',
    '  c += vec3(1.0,0.46,0.16) * vHeat * (0.62 + 0.12*sin(uTime*1.3 + vP.x*14.0));',
    '  gl_FragColor = vec4(c, fade*0.92);',
    '}'
  ].join('\n');

  /* Depth only, so near ridges hide far ones without the faded rim cutting holes. */
  var FS_TERRAIN_DEPTH = 'varying vec3 vP; uniform float uRadius; void main(){ if (length(vP.xz) > uRadius*0.80) discard; gl_FragColor = vec4(0.0); }';

  /* Undulating water surface: caustic web in world space, brightest under the sun. */
  var VS_SURFACE = [
    'varying vec3 vW; varying float vH; uniform float uTime;',
    'void main(){',
    '  vec3 p = position;',
    '  vH = 0.5*sin(p.x*1.9 + uTime*0.62) + 0.32*sin(p.z*2.7 - uTime*0.80 + p.x*0.7) + 0.18*sin((p.x - p.z)*4.6 + uTime*1.15);',
    '  p.y += 0.055*vH; vW = (modelMatrix * vec4(p,1.0)).xyz;',
    '  gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0);',
    '}'
  ].join('\n');
  var FS_SURFACE = [
    'varying vec3 vW; varying float vH; uniform float uTime; uniform float uGain;',
    'void main(){',
    '  float r = length(vW.xz);',
    '  float fade = 1.0 - smoothstep(' + (SURFACE_R * 0.35).toFixed(2) + ', ' + SURFACE_R.toFixed(2) + ', r);',
    '  fade *= smoothstep(0.7, 2.6, distance(vW, cameraPosition));',  /* the camera can sit right at the waterline */
    '  if (fade < 0.004) discard;',
    '  vec2 q = vW.xz * 3.1; vec2 i = q; float c = 0.0;',
    '  for (int n=0;n<3;n++){',
    '    float t = uTime * 0.32 * (1.0 - 0.28*float(n)) + float(n)*2.1;',
    '    i = q + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));',
    '    c += 1.0 / max(length(vec2(sin(i.x+t), cos(i.y+t))) * 4.0, 0.22);',
    '  }',
    '  float web = pow(clamp(c/3.0 - 0.16, 0.0, 1.0), 1.35);',
    '  float sun = exp(-dot(vW.xz - vec2(-0.5,-1.2), vW.xz - vec2(-0.5,-1.2)) * 0.16);',
    '  float g = 0.10 + 0.05*vH + web*(0.42 + 0.75*sun) + 0.12*sun;',
    '  gl_FragColor = vec4(mix(vec3(0.08,0.55,0.66), vec3(0.62,1.0,0.94), clamp(web + 0.25*sun,0.0,1.0)) * g * fade * uGain, 1.0);',
    '}'
  ].join('\n');

  /* Whale billboard: head at the origin, tail towards -x, with a slow fluke beat. */
  var VS_WHALE = [
    'varying vec2 vUv; uniform float uTime; uniform float uPhase;',
    'void main(){',
    '  vUv = uv; vec3 p = position; float k = clamp(-p.x,0.0,1.0);',
    '  p.y += 0.055*k*k*sin(uTime*1.7 + uPhase - k*1.6);',
    '  gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0);',
    '}'
  ].join('\n');
  var FS_WHALE = [
    'varying vec2 vUv; uniform sampler2D uMap; uniform float uOpacity; uniform float uFlash;',
    'void main(){',
    '  vec4 t = texture2D(uMap, vUv);',
    '  gl_FragColor = vec4(t.rgb * (1.0 + 0.55*uFlash), t.a * uOpacity);',
    '}'
  ].join('\n');
  /* Plumb line under a whale, dashed in world height. */
  var FS_PLUMB = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW;',
    'uniform vec3 uColor; uniform float uOpacity; uniform float uTime;',
    'void main(){',
    '  float k = fract(vW.y*14.0 + uTime*0.35);',
    '  gl_FragColor = vec4(uColor * uOpacity * smoothstep(0.0,0.10,k)*smoothstep(0.62,0.52,k), 1.0);',
    '}'
  ].join('\n');
  var FS_WHALE_FOOT = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW; uniform vec3 uColor; uniform float uOpacity;',
    'void main(){ float r = length(vP.xy); float a = (r-0.88)/0.05; float b = (r-0.50)/0.05;',
    '  gl_FragColor = vec4(uColor * uOpacity * (exp(-a*a) + 0.6*exp(-b*b) + 0.5*exp(-r*r*40.0) + 0.10*step(r,0.88)), 1.0); }'
  ].join('\n');

  /* Sperm whale in profile, nose right, on a 1000-unit body axis. Outline adapted from Coda Atlas (src/whale.js). */
  var WHALE_TEX_W = 1536;
  var WHALE_TEX_H = 560;
  var WHALE_TEX_BODY = 0.88;       /* body length as a fraction of the texture width; the rest is glow */
  function paintWhaleTexture(hex) {
    var canvas = document.createElement('canvas');
    canvas.width = WHALE_TEX_W;
    canvas.height = WHALE_TEX_H;
    var g = canvas.getContext('2d');
    var body = new Path2D('M81 0C110 -19 164 -17 223 -32Q234 -34 241 -41L248 -36Q263 -39 274 -49L282 -43Q299 -47 308 -60L317 -52' +
      'Q334 -56 346 -71L353 -63Q367 -65 381 -89C395 -106 422 -84 449 -83C545 -100 635 -101 724 -96C792 -97 885 -120 955 -105' +
      'Q966 -105 973 -101C994 -98 998 -66 999 -29C1002 21 991 48 980 54Q964 64 939 64L935 74Q930 84 914 84C847 87 794 101 715 107' +
      'C591 120 457 85 356 59Q277 42 235 39C172 27 126 18 81 0Z');
    var fluke = new Path2D('M147 1C110 -18 106 -68 9 -88Q-2 -90 5 -82C14 -65 18 -22 44 -8L60 2C35 17 27 57 3 88Q-4 98 11 94C78 82 111 51 147 1Z');
    var flipper = new Path2D('M664 54C625 38 579 84 536 128C527 138 530 149 549 148Q626 145 673 76Z');
    function ramp(x0, y0, x1, y1, stops) {
      var r = g.createLinearGradient(x0, y0, x1, y1);
      stops.forEach(function (s) { r.addColorStop(s[0], s[1]); });
      return r;
    }
    function stroke(d, color, w) { g.strokeStyle = color; g.lineWidth = w; g.stroke(new Path2D(d)); }
    var k = WHALE_TEX_W * WHALE_TEX_BODY / 1000;
    g.setTransform(k, 0, 0, k, WHALE_TEX_W * (1 - WHALE_TEX_BODY) / 2, WHALE_TEX_H / 2 - 8);
    g.lineCap = g.lineJoin = 'round';
    /* cluster-coloured glow behind the outline */
    g.fillStyle = hex;
    g.shadowColor = hex;
    [58, 22].forEach(function (blur) {
      g.shadowBlur = blur;
      [body, fluke, flipper].forEach(function (p) { g.fill(p); });
    });
    g.shadowBlur = 0;
    g.fillStyle = ramp(16, -86, 112, 85, [[0, '#b5e3ed'], [0.3, '#658da4'], [0.55, '#194261'], [0.75, '#6c9aab'], [1, '#163353']]);
    g.fill(fluke);
    g.fillStyle = ramp(712, -111, 692, 115, [[0, '#ffffff'], [0.09, '#d3f1fb'], [0.27, '#9cc4d6'], [0.52, '#648da6'], [0.74, '#345a75'], [0.9, '#1c3f5a'], [1, '#8fb8ca']]);
    g.fill(body);
    g.save();
    g.clip(body);
    /* wrinkled flank */
    var seed = 431;
    function rand() { seed = 48271 * seed % 2147483647; return seed / 2147483647; }
    for (var i = 0; i < 46; i++) {
      var x = 240 + i * 10.1;
      var y = -64 + rand() * 52;
      var h = 25 + rand() * 82;
      stroke('M' + x + ' ' + y + 'q-11 ' + h * 0.3 + ' -3 ' + h * 0.55 + 't8 ' + h * 0.45, i % 2 ? '#ceedf626' : '#071f3740', 3.5);
    }
    stroke('M735 64C786 75 879 64 978 53', '#90b0c066', 16);
    stroke('M733 59C773 79 851 60 955 61', '#061a2c', 7);
    g.restore();
    g.fillStyle = ramp(576, 81, 620, 142, [[0, '#799cad'], [0.3, '#456980'], [0.65, '#14324d'], [1, '#09253e']]);
    g.fill(flipper);
    /* tint everything painted so far with the cluster colour, keeping the shading */
    g.globalCompositeOperation = 'source-atop';
    g.globalAlpha = 0.5;
    g.fillStyle = hex;
    g.fillRect(-200, -400, 1400, 800);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = hex;
    g.lineWidth = 3.5;
    [body, fluke, flipper].forEach(function (p) { g.stroke(p); });
    stroke('M400 -72C584 -100 639 -79 727 -84S944 -117 976 -91', '#f0ffffb0', 5);
    g.beginPath();
    g.ellipse(711, 40, 9, 7, -0.19, 0, TWO_PI);
    g.fillStyle = '#020d18';
    g.fill();
    g.strokeStyle = '#d9f4ff';
    g.lineWidth = 2;
    g.stroke();
    return canvas;
  }

  /* Dashed depth line from an orb to the seafloor. aMeta.x is the click time. */
  var VS_DROP = [
    GLSL_ACTIVATION,
    'attribute vec3 aColor; attribute vec2 aMeta; attribute float aHi; attribute float aLen;',
    'uniform float uSolo; varying vec3 vC; varying float vLen;',
    'void main(){',
    '  float a = activation(aMeta.x) * aHi;',
    '  vC = aColor * mix(0.035, mix(0.30,0.62,uSolo), aHi) * heard(aMeta.x) + (aColor*0.8 + 0.25)*a;',
    '  vLen = aLen; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);',
    '}'
  ].join('\n');
  var FS_DROP = [
    'varying vec3 vC; varying float vLen; uniform float uTime;',
    'void main(){',
    '  float k = fract(vLen*20.0 - uTime*0.35);',
    '  gl_FragColor = vec4(vC * (0.14 + 0.86*smoothstep(0.0,0.10,k)*smoothstep(0.62,0.52,k)), 1.0);',
    '}'
  ].join('\n');

  /* Footprint ring lying on the seafloor under each orb. */
  var VS_FOOT = [
    GLSL_ACTIVATION,
    'attribute vec3 aColor; attribute vec2 aMeta; attribute float aHi; uniform float uSolo;',
    'varying vec2 vQ; varying vec3 vC; varying float vA;',
    'void main(){',
    '  vA = activation(aMeta.x) * aHi; vQ = position.xy;',
    '  float s = (0.030 + 0.016*aMeta.y) * (1.0 + 1.1*vA) * mix(0.75,1.0,aHi);',
    '  vC = aColor * mix(0.07, mix(0.62,1.0,uSolo), aHi) * heard(aMeta.x);',
    '  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position*s,1.0);',
    '}'
  ].join('\n');
  var FS_FOOT = [
    'varying vec2 vQ; varying vec3 vC; varying float vA;',
    'void main(){',
    '  float r = length(vQ); float d = (r - 0.74) / 0.15;',
    '  float g = exp(-d*d) + 0.75*exp(-r*r*34.0) + 0.14*smoothstep(1.0,0.0,r);',
    '  gl_FragColor = vec4((vC*(1.0 + 1.3*vA) + vec3(0.35)*vA) * g * step(r,1.0), 1.0);',
    '}'
  ].join('\n');

  var VS_SNOW = [
    'attribute vec4 aSeed; uniform float uTime; uniform float uPx; varying vec4 vC;',
    'void main(){',
    '  float a = uTime * (0.010 + 0.018*aSeed.x);',
    '  vec3 p = position;',
    '  p.xz = mat2(cos(a),-sin(a),sin(a),cos(a)) * p.xz;',
    '  p += 0.022 * vec3(sin(uTime*0.23 + aSeed.y*6.28), 1.4*sin(uTime*0.15 + aSeed.z*6.28), cos(uTime*0.19 + aSeed.w*6.28));',
    '  vec4 mv = modelViewMatrix * vec4(p,1.0);',
    '  gl_Position = projectionMatrix * mv;',
    '  gl_PointSize = max(1.5, (0.009 + 0.017*aSeed.w*aSeed.w) * uPx / -mv.z);',
    '  float tw = 0.62 + 0.38*sin(uTime*(0.4+aSeed.x) + aSeed.z*6.28);',
    '  vC = vec4(mix(vec3(0.42,0.80,0.95), vec3(0.40,0.98,0.82), aSeed.y), tw*(0.12 + 0.30*aSeed.w));',
    '}'
  ].join('\n');

  var FS_SNOW = [
    'varying vec4 vC;',
    'void main(){',
    '  float r = length(gl_PointCoord - 0.5) * 2.0;',
    '  gl_FragColor = vec4(vC.rgb * vC.a * smoothstep(1.0,0.0,r), 1.0);',
    '}'
  ].join('\n');

  /* ------------------------------------------------------------------ */
  /* WebGL scene                                                         */
  /* ------------------------------------------------------------------ */

  function createStage(THREE, canvas) {
    var renderer = new THREE.WebGLRenderer({
      canvas: canvas, antialias: true, alpha: false, powerPreference: 'high-performance'
    });
    renderer.setClearColor(0x01040b, 1);

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 30);
    var disposables = [];
    function own(resource) { disposables.push(resource); return resource; }

    /* Shared by reference between materials, so one write updates all of them. */
    var U = { time: { value: 0 }, play: { value: 0 }, px: { value: 500 }, aspect: { value: 1 },
      view: { value: new THREE.Vector3(0, Math.tan(FOV * DEG / 2), 0) } };

    /* Additive light. Everything luminous uses this; only orb cores write depth. */
    function glow(vs, fs, uniforms, extra) {
      var def = {
        vertexShader: vs, fragmentShader: fs, uniforms: uniforms || {},
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
      };
      Object.keys(extra || {}).forEach(function (k) { def[k] = extra[k]; });
      return own(new THREE.ShaderMaterial(def));
    }
    function rgb(hex) { return new THREE.Color(hex); }
    function mesh(geo, mat, order, parent) {
      var m = new THREE.Mesh(geo, mat);
      m.renderOrder = order;
      (parent || scene).add(m);
      return m;
    }

    var Z_AXIS = new THREE.Vector3(0, 0, 1);
    var unitPlane = own(new THREE.PlaneGeometry(2, 2));
    var smallSphere = own(new THREE.SphereGeometry(1, 40, 28));

    var backdrop = mesh(unitPlane, own(new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,1.0,1.0); }',
      fragmentShader: FS_BACKDROP, uniforms: { uTime: U.time, uAspect: U.aspect, uView: U.view },
      depthTest: false, depthWrite: false
    })), -100);
    backdrop.frustumCulled = false;

    /* --- Seafloor. Drawn first, then depth is cleared so ridges never hide a whale or its drop-line. --- */
    var derivs = { derivatives: true };
    var terrainU = { uTime: U.time, uSpan: { value: new THREE.Vector2(-1.8, -1.07) }, uRadius: { value: TERRAIN_R } };
    var terrain = null;
    var terrainKey = '';
    var terrainGeo = own(new THREE.PlaneGeometry(TERRAIN_R * 2, TERRAIN_R * 2, TERRAIN_SEGS, TERRAIN_SEGS));
    terrainGeo.rotateX(-Math.PI / 2);
    terrainGeo.setAttribute('aHeat', new THREE.BufferAttribute(new Float32Array(terrainGeo.attributes.position.count), 1));
    var terrainMeshes = [
      mesh(terrainGeo, own(new THREE.ShaderMaterial({
        vertexShader: VS_TERRAIN, fragmentShader: FS_TERRAIN_DEPTH, uniforms: terrainU,
        side: THREE.DoubleSide, colorWrite: false, transparent: true
      })), -91),
      mesh(terrainGeo, own(new THREE.ShaderMaterial({
        vertexShader: VS_TERRAIN, fragmentShader: FS_TERRAIN, uniforms: terrainU,
        side: THREE.DoubleSide, transparent: true, depthWrite: false, extensions: derivs
      })), -90)
    ];
    terrainMeshes.forEach(function (m) { m.frustumCulled = false; });
    terrainMeshes[1].onAfterRender = function () { renderer.clearDepth(); };

    /* Mooring cable from the array to its anchor on the seafloor. */
    var plumb = mesh(own(new THREE.CylinderGeometry(0.0034, 0.0034, 1, 6, 1, true)), glow(VS_VIEW, FS_SOFT, {
      uColor: { value: rgb('#bae6fd') }, uOpacity: { value: 0.85 }, uPower: { value: 0.5 }
    }), 8);
    var plumbFoot = mesh(unitPlane, glow(VS_VIEW, [
      'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW;',
      'void main(){ float r = length(vP.xy); float a = (r-0.9)/0.05; float b = (r-0.45)/0.05;',
      '  gl_FragColor = vec4(vec3(0.45,0.85,1.0) * (0.55*exp(-a*a) + 0.40*exp(-b*b)), 1.0); }'
    ].join('\n'), {}, { side: THREE.DoubleSide }), 8);
    plumbFoot.scale.setScalar(0.11);

    function setSeafloor(info) {
      var key = info.type + ':' + info.seed;
      if (key === terrainKey) { return; }
      terrainKey = key;
      terrain = makeTerrain(info.type, info.seed);
      var pos = terrainGeo.attributes.position;
      var heat = terrainGeo.attributes.aHeat;
      var lo = Infinity;
      var hi = -Infinity;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i);
        var z = pos.getZ(i);
        var y = terrain.height(x, z);
        pos.setY(i, y);
        heat.setX(i, terrain.heat(x, z));
        if (x * x + z * z < TERRAIN_R * TERRAIN_R) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
      }
      pos.needsUpdate = heat.needsUpdate = true;
      terrainGeo.computeVertexNormals();
      terrainU.uSpan.value.set(lo, hi);
      var floorY = terrain.height(0, 0);
      plumb.scale.y = -floorY;
      plumb.position.y = floorY / 2;
      layOnFloor(plumbFoot, 0, 0, 0.012);
    }

    /* Rest a unit plane on the relief at (x, z). */
    var floorN = new THREE.Vector3();
    function layOnFloor(obj, x, z, lift) {
      var e = 0.03;
      floorN.set(terrain.height(x - e, z) - terrain.height(x + e, z), 2 * e,
        terrain.height(x, z - e) - terrain.height(x, z + e)).normalize();
      obj.quaternion.setFromUnitVectors(Z_AXIS, floorN);
      obj.position.set(x, terrain.height(x, z), z).addScaledVector(floorN, lift);
    }

    /* --- Water surface and the light shafts that hang from it --- */
    var surfaceGeo = own(new THREE.PlaneGeometry(SURFACE_R * 2, SURFACE_R * 2, 72, 72));
    surfaceGeo.rotateX(-Math.PI / 2);
    var surfaceU = { uTime: U.time, uGain: { value: 1 } };
    var surface = mesh(surfaceGeo, glow(VS_SURFACE, FS_SURFACE, surfaceU, { side: THREE.DoubleSide }), -60);
    surface.position.y = SURFACE_Y;
    surface.frustumCulled = false;

    var shaftGain = { value: 1 };
    [[-1.05, -0.75, 0.20, 2.35, 0.30], [-0.30, -1.25, 0.14, 2.05, 0.24], [0.45, -0.55, 0.17, 2.45, 0.25],
      [1.20, -1.05, 0.22, 2.15, 0.28], [0.10, 0.75, 0.12, 1.85, 0.17]].forEach(function (d, i) {
      var cone = own(new THREE.CylinderGeometry(d[2], d[2] * 2.5, 1, 40, 12, true));
      var m = mesh(cone, glow(VS_VIEW, FS_SHAFT, {
        uTime: U.time, uPhase: { value: i * 1.7 }, uGain: { value: d[4] }
      }), -50 + i);
      m.scale.y = d[3];
      m.rotation.z = -0.16;       /* one sun, so every shaft leans the same way */
      m.rotation.x = 0.07;
      m.position.set(d[0] - 0.08 * d[3], SURFACE_Y - d[3] / 2 + 0.03, d[1]);
    });

    /* --- Marine snow --- */
    (function () {
      var n = 900;
      var pos = new Float32Array(n * 3);
      var seed = new Float32Array(n * 4);
      var s = 133791;
      function rand() { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }
      for (var i = 0; i < n; i++) {
        var a = rand() * TWO_PI;
        var r = 2.1 * Math.sqrt(rand());
        pos.set([r * Math.cos(a), TERRAIN_TOP + (SURFACE_Y - TERRAIN_TOP) * rand(), r * Math.sin(a)], i * 3);
        seed.set([rand(), rand(), rand(), rand()], i * 4);
      }
      var g = own(new THREE.BufferGeometry());
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
      var pts = new THREE.Points(g, glow(VS_SNOW, FS_SNOW, { uTime: U.time, uPx: U.px }));
      pts.renderOrder = 5;
      scene.add(pts);
    })();

    /* --- Text sprites, constant size in CSS pixels --- */
    var labels = [];
    function label(text, px, color, parent, order) {
      var ss = 3;
      var c = document.createElement('canvas');
      var g = c.getContext('2d');
      var font = '600 ' + px * ss + 'px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
      g.font = font;
      var w = Math.ceil(g.measureText(text).width / ss) + 8;
      var h = px + 8;
      c.width = w * ss;
      c.height = h * ss;
      g.font = font;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.shadowColor = 'rgba(1,5,14,0.95)';
      g.shadowBlur = 3 * ss;
      g.fillStyle = color;
      g.fillText(text, c.width / 2, c.height / 2);
      g.fillText(text, c.width / 2, c.height / 2);
      var tex = own(new THREE.CanvasTexture(c));
      tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      var mat = own(new THREE.SpriteMaterial({
        map: tex, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false
      }));
      var sp = new THREE.Sprite(mat);
      sp.renderOrder = order || 80;
      sp.userData = { w: w, h: h, text: text };
      parent.add(sp);
      labels.push(sp);
      sizeLabel(sp);
      return sp;
    }
    var labelUnit = 0.0016;
    function sizeLabel(sp) { sp.scale.set(sp.userData.w * labelUnit, sp.userData.h * labelUnit, 1); }

    /* --- Range plane at array depth --- */
    var discGeo = own(new THREE.PlaneGeometry(2, 2));
    discGeo.rotateX(-Math.PI / 2);
    var discU = {
      uTime: U.time, uWave: { value: 0 }, uTicks: { value: 1 }, uRings: { value: new THREE.Vector4() }
    };
    var disc = mesh(discGeo, glow(VS_VIEW, FS_DISC, discU, {
      side: THREE.DoubleSide, extensions: { derivatives: true }
    }), 3);
    disc.scale.set(DISC_R, 1, DISC_R);

    /* --- Labels --- */
    var labelGroup = new THREE.Group();
    scene.add(labelGroup);
    var cardinals = [[0, '0° N'], [90, '90° E'], [180, '180° S'], [270, '270° W']].map(function (d) {
      var sp = label(d[1], 12, '#b5f7ff', labelGroup);
      sp.position.set(Math.sin(d[0] * DEG) * DISC_R * 1.07, 0, Math.cos(d[0] * DEG) * DISC_R * 1.07);
      return sp;
    });
    function removeLabel(sp) {
      sp.parent.remove(sp);
      labels.splice(labels.indexOf(sp), 1);
      [sp.material.map, sp.material].forEach(function (r) {
        r.dispose();
        disposables.splice(disposables.indexOf(r), 1);
      });
    }
    /* Ocean-column captions stay on in omni mode: they carry no bearing. */
    var columnGroup = new THREE.Group();
    scene.add(columnGroup);
    var surfaceLabel = label('OCEAN SURFACE', 9, '#cffafe', columnGroup);
    var floorLabel = null;
    var floorLabelX = 1.5;        /* right end of the text */
    var surfaceLabelX = 0.55;     /* between the badge and the time pill */
    function setFloorLabel(depthM) {
      var text = depthM === null ? 'SEAFLOOR · schematic'
        : 'SEAFLOOR ~' + Math.round(depthM).toLocaleString('en-US') + ' m · schematic';
      if (floorLabel && floorLabel.userData.text === text) { return; }
      if (floorLabel) { removeLabel(floorLabel); }
      floorLabel = label(text, 9, '#a5b4fc', columnGroup);
    }
    var rangeLabels = [];
    function setRangeLabels(items, az) {
      rangeLabels.forEach(removeLabel);
      rangeLabels = items.map(function (it) {
        var sp = label(it.text, 10, '#7df0d6', labelGroup);
        sp.position.set(Math.sin(az) * it.r, 0.05, Math.cos(az) * it.r);
        return sp;
      });
    }

    /* --- Tetrahedral array --- */
    var arrayGroup = new THREE.Group();
    scene.add(arrayGroup);
    var haloTex = (function () {
      var c = document.createElement('canvas');
      c.width = c.height = 64;
      var g = c.getContext('2d');
      var grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      [[0, 1], [0.2, 0.6], [0.5, 0.14], [1, 0]].forEach(function (s) {
        grad.addColorStop(s[0], 'rgba(255,255,255,' + s[1] + ')');
      });
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      return own(new THREE.CanvasTexture(c));
    })();
    function halo(color, size, opacity, parent) {
      var sp = new THREE.Sprite(own(new THREE.SpriteMaterial({
        map: haloTex, color: color, opacity: opacity, transparent: true,
        depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending
      })));
      sp.scale.set(size, size, 1);
      sp.renderOrder = 20;
      parent.add(sp);
      return sp;
    }
    // Schematic array axes. The two linear arrays have no full 3D bearing.
    function linearSensors(count, towed) {
      var group = new THREE.Group();
      scene.add(group);
      var material = own(new THREE.MeshBasicMaterial({color:'#a5fff2'}));
      var span = TETRA_R * 3;
      mesh(own(new THREE.CylinderGeometry(.003,.003,span,8)), material, 10, group);
      for (var j = 0; j < count; j++) {
        var node = mesh(smallSphere, material, 11, group);
        node.scale.setScalar(.014);
        node.position.y = span * (j/(count-1)-.5);
        halo('#5eead4',.12,.8,group).position.copy(node.position);
      }
      if (towed) group.rotation.z = Math.PI/2;
      group.visible = false;
      return group;
    }
    var verticalSensors = linearSensors(4,false), towedSensors = linearSensors(6,true);
    var nodeHalos = [];
    (function () {
      var k = Math.SQRT2 / 3;
      var verts = [
        ['Top', 0, 1, 0], ['A', 0, -1 / 3, 2 * k],
        ['B', Math.sqrt(2 / 3), -1 / 3, -k], ['C', -Math.sqrt(2 / 3), -1 / 3, -k]
      ].map(function (d) {
        return { name: d[0], p: new THREE.Vector3(d[1], d[2], d[3]).multiplyScalar(TETRA_R) };
      });
      var nodeMat = own(new THREE.MeshBasicMaterial({ color: '#eafffd' }));
      var edgeMats = [
        [0.0030, glow(VS_VIEW, FS_SOFT, { uColor: { value: rgb('#a5fff2') }, uOpacity: { value: 1.0 }, uPower: { value: 0.5 } })],
        [0.0130, glow(VS_VIEW, FS_SOFT, { uColor: { value: rgb('#22d3ee') }, uOpacity: { value: 0.34 }, uPower: { value: 2.2 } })]
      ];
      var up = new THREE.Vector3(0, 1, 0);
      verts.forEach(function (a, i) {
        var node = mesh(smallSphere, nodeMat, 10, arrayGroup);
        node.position.copy(a.p);
        node.scale.setScalar(0.0125);
        var h = halo('#5eead4', 0.12, 0.8, arrayGroup);
        h.position.copy(a.p);
        nodeHalos.push(h);
        label(a.name, 9, '#d9fffa', arrayGroup).position.copy(a.p).multiplyScalar(1.36);
        verts.slice(i + 1).forEach(function (b) {
          var d = b.p.clone().sub(a.p);
          edgeMats.forEach(function (em) {
            var e = mesh(own(new THREE.CylinderGeometry(em[0], em[0], d.length(), 8, 1, true)), em[1], 12, arrayGroup);
            e.position.copy(a.p).addScaledVector(d, 0.5);
            e.quaternion.setFromUnitVectors(up, d.clone().normalize());
          });
        });
      });
      var face = own(new THREE.TetrahedronGeometry(1));
      var faceVerts = [];
      [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]].forEach(function (f) {
        f.forEach(function (j) { faceVerts.push(verts[j].p.x, verts[j].p.y, verts[j].p.z); });
      });
      face.setAttribute('position', new THREE.Float32BufferAttribute(faceVerts, 3));
      mesh(face, own(new THREE.MeshBasicMaterial({
        color: '#22d3ee', transparent: true, opacity: 0.07, side: THREE.DoubleSide,
        depthWrite: false, blending: THREE.AdditiveBlending
      })), 11, arrayGroup);
      halo('#22d3ee', 0.62, 0.30, arrayGroup);
    })();

    /* --- Beam between the array and one click --- */
    var beamU = { uColor: { value: rgb('#ffffff') }, uOpacity: { value: 0 }, uTime: U.time };
    var beamGeo = own(new THREE.CylinderGeometry(0.0085, 0.0085, 1, 10, 1, true));
    beamGeo.translate(0, 0.5, 0);
    var beam = mesh(beamGeo, glow(VS_VIEW, FS_BEAM, beamU), 25);
    beam.visible = false;

    /* --- Omni mode: one moored hydrophone. Range rings only: it has no bearing to draw. --- */
    var omniGroup = new THREE.Group();
    scene.add(omniGroup);
    var capsule = mesh(own(new THREE.CapsuleGeometry(0.026, 0.072, 8, 20)), own(new THREE.ShaderMaterial({
      vertexShader: VS_VIEW,
      fragmentShader: [
        'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW;',
        'void main(){',
        '  float ndv = clamp(dot(normalize(vN), normalize(vV)),0.0,1.0);',
        '  float band = 1.0 - smoothstep(0.011,0.014,abs(vP.y));',
        '  vec3 c = mix(vec3(0.05,0.27,0.40), vec3(0.45,0.94,0.98), pow(ndv,1.8));',
        '  gl_FragColor = vec4(mix(c, vec3(0.94,1.0,1.0), band*0.9) + 0.25*pow(1.0-ndv,3.0), 1.0);',
        '}'
      ].join('\n')
    })), 10, omniGroup);
    capsule.name = 'hydrophone';
    var capsuleHalo = halo('#67e8f9', 0.5, 0.5, omniGroup);

    /* --- Pulse pool: expanding shell + ring, re-used for both modes --- */
    var pulses = [];
    for (var pi = 0; pi < PULSE_POOL; pi++) {
      var group = new THREE.Group();
      var shellU = { uColor: { value: rgb('#fff') }, uOpacity: { value: 0 }, uPower: { value: 3.0 } };
      var ringU = { uColor: { value: shellU.uColor.value }, uOpacity: { value: 0 }, uWidth: { value: 0.05 } };
      mesh(smallSphere, glow(VS_VIEW, FS_SHELL, shellU), 30, group);
      mesh(unitPlane, glow(VS_VIEW, FS_RING, ringU, { side: THREE.DoubleSide }), 31, group);
      group.rotation.x = -Math.PI / 2;   /* ripples spread level, like the range plane */
      group.visible = false;
      scene.add(group);
      pulses.push({ group: group, shell: shellU, ring: ringU, age: Infinity, life: 1, from: 0, to: 1, gain: 1, shellGain: 0.7 });
    }
    var tmp = new THREE.Vector3();

    function spawnPulse(o) {
      var slot = pulses[0];
      pulses.forEach(function (p) { if (p.age / p.life > slot.age / slot.life) { slot = p; } });
      slot.age = 0;
      slot.life = o.life;
      slot.from = o.from;
      slot.to = o.to;
      slot.gain = o.gain;
      slot.shellGain = o.shellGain;
      slot.shell.uColor.value.set(o.color);
      slot.ring.uWidth.value = o.width;
      slot.group.position.set(o.x, o.y, o.z);
    }

    /* Returns true while any pulse is still expanding. */
    function advancePulses(dt) {
      var live = false;
      pulses.forEach(function (p) {
        p.age += dt;
        var k = p.age / p.life;
        p.group.visible = k < 1;
        if (k >= 1) { return; }
        live = true;
        p.group.scale.setScalar(p.from + (p.to - p.from) * (1 - Math.pow(1 - k, 2.2)));
        var fade = (1 - k) * (1 - k) * p.gain;
        p.shell.uOpacity.value = fade * p.shellGain;
        p.ring.uOpacity.value = fade * 1.25;
      });
      return live;
    }
    function clearPulses() { pulses.forEach(function (p) { p.age = Infinity; p.group.visible = false; }); }

    /* --- Selection / hover reticles --- */
    function reticle(color) {
      var m = mesh(unitPlane, glow(VS_VIEW, FS_RING, {
        uColor: { value: rgb(color) }, uOpacity: { value: 0.95 }, uWidth: { value: 0.07 }
      }, { depthTest: false }), 70);
      m.scale.setScalar(0.062);
      m.visible = false;
      return m;
    }
    var hoverRing = reticle('#ecfeff');
    var selectRing = reticle('#fde68a');

    /* --- Per-dataset objects. Materials persist; only geometry is rebuilt. --- */
    var coreMat = own(new THREE.ShaderMaterial({
      vertexShader: VS_CORE, fragmentShader: FS_CORE, uniforms: { uPlay: U.play }
    }));
    var haloMat = glow(VS_HALO, FS_HALO, { uPlay: U.play, uPx: U.px });
    var trailMats = [
      [0.0050, glow(VS_TRAIL, FS_TRAIL, { uPlay: U.play, uTime: U.time, uOpacity: { value: 0.95 }, uPower: { value: 0.5 } })],
      [0.0240, glow(VS_TRAIL, FS_TRAIL, { uPlay: U.play, uTime: U.time, uOpacity: { value: 0.30 }, uPower: { value: 2.4 } })]
    ];
    var soloU = { value: 0 };
    var dropMat = glow(VS_DROP, FS_DROP, { uPlay: U.play, uTime: U.time, uSolo: soloU });
    var footMat = glow(VS_FOOT, FS_FOOT, { uPlay: U.play, uSolo: soloU }, { side: THREE.DoubleSide });
    var pickMat = own(new THREE.MeshBasicMaterial());
    var pickGeo = own(new THREE.IcosahedronGeometry(1, 1));
    var data = null;

    /* --- Swimming whales: one billboard per located cluster, with a plumb line and a footprint --- */
    var whaleTextures = {};
    function whaleTexture(colorIdx) {
      if (!whaleTextures[colorIdx]) {
        var tex = own(new THREE.CanvasTexture(paintWhaleTexture(CLUSTER_PALETTE[colorIdx].hex)));
        tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        whaleTextures[colorIdx] = tex;
      }
      return whaleTextures[colorIdx];
    }
    var whaleGeo = own(new THREE.PlaneGeometry(1 / WHALE_TEX_BODY, WHALE_TEX_H / WHALE_TEX_W / WHALE_TEX_BODY, 28, 1));
    whaleGeo.translate(-0.47, 0, 0);
    var stemGeo = own(new THREE.CylinderGeometry(0.0034, 0.0034, 1, 6, 1, true));
    stemGeo.translate(0, -0.5, 0);
    var whales = [];
    function clearWhales() {
      whales.forEach(function (w) {
        removeLabel(w.tag);
        scene.remove(w.group);
        w.materials.forEach(function (m) {
          m.dispose();
          disposables.splice(disposables.indexOf(m), 1);
        });
      });
      whales = [];
    }
    function buildWhales(tracks) {
      tracks.forEach(function (track, i) {
        var hex = CLUSTER_PALETTE[track.colorIdx].hex;
        var group = new THREE.Group();
        var bodyU = { uMap: { value: whaleTexture(track.colorIdx) }, uTime: U.time, uPhase: { value: i * 1.9 },
          uOpacity: { value: 1 }, uFlash: { value: 0 } };
        var stemU = { uColor: { value: rgb(hex) }, uOpacity: { value: 0.8 }, uTime: U.time };
        var footU = { uColor: { value: rgb(hex) }, uOpacity: { value: 0.8 } };
        var bodyMat = own(new THREE.ShaderMaterial({
          vertexShader: VS_WHALE, fragmentShader: FS_WHALE, uniforms: bodyU,
          transparent: true, depthWrite: false, side: THREE.DoubleSide
        }));
        var stemMat = glow(VS_VIEW, FS_PLUMB, stemU);
        var footMat2 = glow(VS_VIEW, FS_WHALE_FOOT, footU, { side: THREE.DoubleSide });
        var w = {
          track: track, group: group, materials: [bodyMat, stemMat, footMat2], bodyU: bodyU, stemU: stemU, footU: footU,
          stem: mesh(stemGeo, stemMat, 14, group), foot: mesh(unitPlane, footMat2, 14, group),
          body: mesh(whaleGeo, bodyMat, 22, group), at: {}, face: 0, dim: 1,
          tag: label(track.label, 11, hex, group)
        };
        w.foot.scale.setScalar(0.085);
        scene.add(group);
        whales.push(w);
      });
    }
    var heading = new THREE.Vector3();
    var turn = new THREE.Quaternion();
    var whaleClock = 0;
    /* Face the viewer, nose along the screen direction of travel, belly always down. */
    function placeWhales(s) {
      var dt = s.still ? Infinity : clamp(s.time - whaleClock, 0, 0.1);
      whaleClock = s.time;
      whales.forEach(function (w) {
        var at = whaleAt(w.track, s.play, w.at);
        heading.set(at.hx, at.hy, at.hz).applyQuaternion(turn.copy(camera.quaternion).invert());
        var side = heading.x < 0 ? -1 : 1;
        if (w.face === 0) { w.face = side; }
        w.face += (side - w.face) * (1 - Math.exp(-7 * dt));
        var tilt = clamp(Math.atan2(heading.y, Math.max(Math.abs(heading.x), 0.55)), -0.6, 0.6);
        var foreshorten = Math.max(0.66, Math.sqrt(heading.x * heading.x + heading.y * heading.y));
        var flash = at.sinceClick < 1.5 ? Math.exp(-at.sinceClick * 4.5) : 0;
        w.body.position.set(at.x, at.y, at.z);
        w.body.quaternion.copy(camera.quaternion).multiply(turn.setFromAxisAngle(Z_AXIS, tilt * w.face));
        w.body.scale.set(WHALE_LEN * foreshorten * w.face, WHALE_LEN, 1);
        w.bodyU.uFlash.value = flash * w.dim;
        w.bodyU.uOpacity.value = (at.heard ? 1 : 0.9) * (w.dim ? 1 : 0.16);
        var fy = terrain.height(at.x, at.z);
        w.stem.position.set(at.x, at.y, at.z);
        w.stem.scale.y = at.y - fy;
        w.stemU.uOpacity.value = (w.dim ? 0.85 : 0.10) + 0.5 * flash * w.dim;
        layOnFloor(w.foot, at.x, at.z, 0.016);
        w.footU.uOpacity.value = (w.dim ? 0.85 : 0.10) + 0.5 * flash * w.dim;
        /* The tag rides above the middle of the back. */
        heading.set(-0.5 * WHALE_LEN * foreshorten * w.face, 0.135 - 0.5 * WHALE_LEN * tilt, 0).applyQuaternion(camera.quaternion);
        w.tag.position.set(at.x, at.y, at.z).add(heading);
        w.tag.material.opacity = w.dim ? 1 : 0.22;
        w.tag.visible = s.showLabels;
      });
    }

    function clearData() {
      clearWhales();
      if (!data) { return; }
      scene.remove(data.group);
      data.geometries.forEach(function (g) { g.dispose(); });
      if (data.cores) { data.cores.dispose(); data.pick.dispose(); data.feet.dispose(); }
      data = null;
    }

    /* Azimuth (radians) furthest from every click, so range captions do not cover the data. */
    function emptiestAzimuth(clicks) {
      var best = 0;
      var bestGap = -1;
      for (var a = 15; a < 360; a += 10) {
        var gap = 180;
        clicks.forEach(function (c) {
          if (c.dir) { gap = Math.min(gap, Math.abs(((c.dir.az - a + 540) % 360) - 180)); }
        });
        if (gap > bestGap) { bestGap = gap; best = a; }
      }
      return best * DEG;
    }

    function setModel(model) {
      clearData();
      clearPulses();
      beam.visible = hoverRing.visible = selectRing.visible = false;
      var is3d = model.mode === MODE_3D;
      var isOmni = model.mode === MODE_OMNI;
      setSeafloor(model.seafloor);
      setFloorLabel(model.seafloor.depthM);
      arrayGroup.visible = !isOmni && model.arrayKind === 'tetra';
      verticalSensors.visible = is3d && model.arrayKind === 'vertical';
      towedSensors.visible = is3d && model.arrayKind === 'towed';
      omniGroup.visible = isOmni;
      discU.uTicks.value = isOmni ? 0 : 1;
      discU.uWave.value = isOmni ? 0.55 : (is3d ? 0.14 : 0.34);
      var ranges = is3d && model.hasDist ? RANGE_RINGS_M.map(function (m) {
        var dist = m * model.distScaleMax / RANGE_RINGS_M[2];
        return { r: rangeToRadius(dist, model.distScaleMax), text: fmtRange(dist) };
      }) : [];
      setRangeLabels(ranges, emptiestAzimuth(model.clicks));
      /* Without a range estimate the rings stay as an unlabelled plane. */
      var rings = RANGE_RINGS_M.map(function (m) { return rangeToRadius(m, RANGE_RINGS_M[2]) / DISC_R; });
      discU.uRings.value.set(rings[0], rings[1], rings[2], 0);
      buildWhales(model.tracks);

      data = { group: new THREE.Group(), geometries: [], trails: new THREE.Group(), hi: [], placed: [] };
      scene.add(data.group);
      data.group.add(data.trails);
      model.clicks.forEach(function (c, i) { if (c.dir) { data.placed.push({ c: c, idx: i }); } });
      var n = data.placed.length;
      if (!n) { return; }

      var pos = new Float32Array(n * 3);
      var col = new Float32Array(n * 3);
      var meta = new Float32Array(n * 2);
      var hi = new Float32Array(n).fill(1);
      var color = new THREE.Color();
      data.placed.forEach(function (d, i) {
        color.set(CLUSTER_PALETTE[d.c.colorIdx].hex).toArray(col, i * 3);
        pos.set([d.c.x, d.c.y, d.c.z], i * 3);
        meta.set([d.c.t, d.c.energy], i * 2);
      });

      var coreGeo = new THREE.SphereGeometry(1, 20, 14);
      coreGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(col, 3));
      coreGeo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(meta, 2));
      coreGeo.setAttribute('aHi', new THREE.InstancedBufferAttribute(hi, 1));
      data.cores = new THREE.InstancedMesh(coreGeo, coreMat, n);
      data.pick = new THREE.InstancedMesh(pickGeo, pickMat, n); /* raycast target only, never drawn */
      var mtx = new THREE.Matrix4();
      data.placed.forEach(function (d, i) {
        data.cores.setMatrixAt(i, mtx.makeTranslation(d.c.x, d.c.y, d.c.z));
      });
      data.cores.frustumCulled = false;
      data.cores.renderOrder = 15;
      data.group.add(data.cores);

      var haloGeo = new THREE.BufferGeometry();
      haloGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      haloGeo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
      haloGeo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 2));
      haloGeo.setAttribute('aHi', new THREE.BufferAttribute(hi, 1));
      var halos = new THREE.Points(haloGeo, haloMat);
      halos.renderOrder = 18;
      data.group.add(halos);

      /* Drop-lines and seafloor footprints */
      var dPos = new Float32Array(n * 6);
      var dCol = new Float32Array(n * 6);
      var dMeta = new Float32Array(n * 4);
      var dLen = new Float32Array(n * 2);
      var footGeo = unitPlane.clone();
      footGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(col, 3));
      footGeo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(meta, 2));
      footGeo.setAttribute('aHi', new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1));
      data.feet = new THREE.InstancedMesh(footGeo, footMat, n);
      var rest = new THREE.Object3D();
      data.placed.forEach(function (d, i) {
        var fy = terrain.height(d.c.x, d.c.z);
        dPos.set([d.c.x, d.c.y, d.c.z, d.c.x, fy, d.c.z], i * 6);
        for (var e = 0; e < 2; e++) {
          color.set(CLUSTER_PALETTE[d.c.colorIdx].hex).toArray(dCol, i * 6 + e * 3);
          dMeta.set([d.c.t, d.c.energy], i * 4 + e * 2);
        }
        dLen[i * 2 + 1] = d.c.y - fy;
        layOnFloor(rest, d.c.x, d.c.z, 0.014);
        rest.updateMatrix();
        data.feet.setMatrixAt(i, rest.matrix);
      });
      var dropGeo = new THREE.BufferGeometry();
      dropGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
      dropGeo.setAttribute('aColor', new THREE.BufferAttribute(dCol, 3));
      dropGeo.setAttribute('aMeta', new THREE.BufferAttribute(dMeta, 2));
      dropGeo.setAttribute('aLen', new THREE.BufferAttribute(dLen, 1));
      dropGeo.setAttribute('aHi', new THREE.BufferAttribute(new Float32Array(n * 2).fill(1), 1));
      var drops = new THREE.LineSegments(dropGeo, dropMat);
      [data.feet, drops].forEach(function (o, i) {
        o.frustumCulled = false;
        o.renderOrder = 13 + i;
        data.group.add(o);
      });

      data.geometries.push(coreGeo, haloGeo, footGeo, dropGeo);
      data.hi.push(
        { attr: footGeo.attributes.aHi, keyAt: function (i) { return data.placed[i].c.keyStr; } },
        { attr: dropGeo.attributes.aHi, keyAt: function (i) { return data.placed[i >> 1].c.keyStr; } },
        { attr: coreGeo.attributes.aHi, keyAt: function (i) { return data.placed[i].c.keyStr; } },
        { attr: haloGeo.attributes.aHi, keyAt: function (i) { return data.placed[i].c.keyStr; } }
      );

      model.trails.forEach(function (tr) {
        var pts = tr.points;
        var curve = new THREE.CatmullRomCurve3(pts.map(function (p) {
          return new THREE.Vector3(p.x, p.y, p.z);
        }), false, 'centripetal');
        var segs = Math.min(600, (pts.length - 1) * 14);
        var radial = 7;
        curve.arcLengthDivisions = segs * 2;
        color.set(CLUSTER_PALETTE[tr.colorIdx].hex);
        trailMats.forEach(function (tm) {
          var g = new THREE.TubeGeometry(curve, segs, tm[0], radial, false);
          var count = g.attributes.position.count;
          var times = new Float32Array(count);
          var cols = new Float32Array(count * 3);
          for (var s = 0; s <= segs; s++) {
            /* Tube rings are spaced by arc length; map each back to the click times it lies between. */
            var f = curve.getUtoTmapping(s / segs) * (pts.length - 1);
            var i0 = Math.min(pts.length - 2, Math.floor(f));
            var t = pts[i0].t + (pts[i0 + 1].t - pts[i0].t) * (f - i0);
            for (var k = 0; k <= radial; k++) {
              var vi = s * (radial + 1) + k;
              times[vi] = t;
              color.toArray(cols, vi * 3);
            }
          }
          g.setAttribute('aTime', new THREE.BufferAttribute(times, 1));
          g.setAttribute('aColor', new THREE.BufferAttribute(cols, 3));
          g.setAttribute('aHi', new THREE.BufferAttribute(new Float32Array(count).fill(1), 1));
          mesh(g, tm[1], 16, data.trails);
          data.geometries.push(g);
          data.hi.push({ attr: g.attributes.aHi, keyAt: function () { return tr.keyStr; } });
        });
      });
      sizePickTargets();
    }

    function sizePickTargets() {
      if (!data || !data.pick) { return; }
      var r = PICK_RADIUS_PX * camera.position.length() * labelUnit;
      var m = new THREE.Matrix4().makeScale(r, r, r);
      data.placed.forEach(function (d, i) {
        data.pick.setMatrixAt(i, m.setPosition(d.c.x, d.c.y, d.c.z));
      });
    }

    var raycaster = new THREE.Raycaster();
    var ndc = new THREE.Vector2();
    function pick(x, y, matches) {
      if (!data || !data.pick) { return -1; }
      ndc.set(x, y);
      raycaster.setFromCamera(ndc, camera);
      var best = -1;
      var bestScore = Infinity;
      raycaster.intersectObject(data.pick, false).forEach(function (hit) {
        var d = data.placed[hit.instanceId];
        if (!matches(d.c.keyStr)) { return; }
        /* Prefer the orb nearest the cursor; break near-ties towards the viewer. */
        var score = raycaster.ray.distanceToPoint(tmp.set(d.c.x, d.c.y, d.c.z)) + hit.distance * 0.02;
        if (score < bestScore) { bestScore = score; best = d.idx; }
      });
      return best;
    }

    function setBeam(c, strength) {
      beam.visible = Boolean(c) && strength > 0.01;
      if (!beam.visible) { return; }
      tmp.set(c.x, c.y, c.z);
      beam.scale.set(1, tmp.length(), 1);
      beam.quaternion.setFromUnitVectors(beam.up, tmp.normalize());
      beamU.uColor.value.set(CLUSTER_PALETTE[c.colorIdx].hex);
      beamU.uOpacity.value = strength;
    }

    function placeRing(ring, c) {
      ring.visible = Boolean(c);
      if (c) {
        ring.position.set(c.x, c.y, c.z);
        ring.quaternion.copy(camera.quaternion);
      }
    }

    var baseDist = 4;
    var lastDist = 0;
    var size = new THREE.Vector2();
    return {
      setModel: setModel,
      setHighlight: function (matches, solo) {
        soloU.value = solo ? 1 : 0;
        whales.forEach(function (w) { w.dim = matches(w.track.keyStr) ? 1 : 0; });
        if (!data) { return; }
        data.hi.forEach(function (h) {
          for (var i = 0; i < h.attr.count; i++) { h.attr.array[i] = matches(h.keyAt(i)) ? 1 : 0; }
          h.attr.needsUpdate = true;
        });
      },
      resize: function (w, h, dpr) {
        renderer.setPixelRatio(dpr);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        var tanV = Math.tan(FOV * DEG / 2);
        baseDist = Math.max(VIEW_HALF_H / tanV, VIEW_HALF_W / (tanV * camera.aspect));
        labelUnit = 2 * tanV / h;
        renderer.getDrawingBufferSize(size);
        U.px.value = size.y / (2 * tanV);
        U.aspect.value = camera.aspect;
        /* Keep the wide seafloor caption inside narrow canvases. */
        var narrow = w < 560;
        floorLabelX = baseDist * tanV * camera.aspect * (narrow ? 0.9 : 0.93);
        surfaceLabel.userData.fits = !narrow;   /* phones: the badge covers that strip */
        labels.forEach(sizeLabel);
        lastDist = 0;
      },
      render: function (s) {
        U.time.value = s.time;
        U.play.value = s.play;
        var cp = Math.cos(s.pitch);
        var dist = baseDist / s.zoom;
        camera.position.set(-Math.sin(s.yaw) * cp, Math.sin(s.pitch), Math.cos(s.yaw) * cp).multiplyScalar(dist);
        camera.position.y += VIEW_CENTER_Y;
        camera.lookAt(0, VIEW_CENTER_Y, 0);
        camera.updateMatrixWorld();
        var eye = camera.position.length();
        if (Math.abs(dist - lastDist) > 0.01) { lastDist = dist; sizePickTargets(); }

        U.view.value.x = s.pitch;
        U.view.value.z = s.yaw;
        /* From above, the surface thins out so the column below stays readable. */
        surfaceU.uGain.value = 1 - 0.72 * clamp((camera.position.y - SURFACE_Y + 0.1) / 0.9, 0, 1);
        columnGroup.visible = s.showLabels;
        /* Captions sit at the viewer's right of each layer. */
        surfaceLabel.visible = surfaceLabel.userData.fits && camera.position.y < SURFACE_Y + 0.5;
        surfaceLabel.position.set(Math.cos(s.yaw) * surfaceLabelX, SURFACE_Y - 0.1, Math.sin(s.yaw) * surfaceLabelX);
        floorLabel.center.set(1, 0.5);
        floorLabel.position.set(Math.cos(s.yaw) * floorLabelX, -1.0, Math.sin(s.yaw) * floorLabelX);
        disc.visible = s.showGrid || omniGroup.visible;
        placeWhales(s);
        labelGroup.visible = s.showLabels && !omniGroup.visible;
        if (data) { data.trails.visible = s.showTrails; }

        cardinals.forEach(function (sp) {
          var facing = sp.position.dot(camera.position) / eye;
          sp.material.opacity = 0.38 + 0.62 * clamp((facing + 0.7) / 1.3, 0, 1);
        });
        nodeHalos.forEach(function (h, i) {
          h.material.opacity = 0.62 + 0.28 * Math.sin(s.time * 1.9 + i * 1.57);
        });
        capsuleHalo.material.opacity = 0.42 + 0.10 * Math.sin(s.time * 1.5) + 0.4 * s.omniGlow;

        setBeam(s.beamClick, s.beamStrength);
        placeRing(hoverRing, s.hover);
        placeRing(selectRing, s.selected);
        renderer.render(scene, camera);
      },
      whaleInfo: function () {
        return whales.map(function (w) {
          return { label: w.track.label, cluster: w.track.keyStr, x: w.at.x, y: w.at.y, z: w.at.z,
            headingKnown: w.at.known, heard: w.at.heard, dimmed: !w.dim };
        });
      },
      pick: pick,
      spawnPulse: spawnPulse,
      advancePulses: advancePulses,
      info: function () {
        return {
          geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
          programs: renderer.info.programs.length, calls: renderer.info.render.calls
        };
      },
      destroy: function (releaseContext) {
        clearData();
        disposables.forEach(function (r) { r.dispose(); });
        disposables.length = 0;
        scene.clear();
        renderer.dispose();
        if (releaseContext) { renderer.forceContextLoss(); }
      }
    };
  }

  /* ------------------------------------------------------------------ */
  /* Public factory                                                      */
  /* ------------------------------------------------------------------ */

  function createSphere3D(target, opts) {
    if (!target || target.nodeType !== 1) {
      throw new Error('createSphere3D requires a canvas or container element');
    }
    opts = opts || {};
    var ownsCanvas = typeof target.getContext !== 'function';
    var canvas = ownsCanvas ? el('canvas') : target;
    if (ownsCanvas) {
      canvas.style.cssText = 'display:block;width:100%;height:100%';
      target.appendChild(canvas);
    }
    var parent = canvas.parentElement;
    if (!parent) { throw new Error('createSphere3D canvas must be attached to a parent element'); }

    function fn(v) { return typeof v === 'function' ? v : null; }
    function flag(v, dflt) { return v === undefined ? dflt : Boolean(v); }
    var onHoverClick = fn(opts.onHoverClick);
    var onSelectClick = fn(opts.onSelectClick);
    var onSwitchTo3D = fn(opts.onSwitchTo3D);
    var onSelectWhale = fn(opts.onSelectWhale);
    var selectedWhale = null;     /* cluster id shown solo, or null for all */
    var options = {
      autoSpin: flag(opts.autoSpin, true),
      showTrails: flag(opts.showTrails, true),
      showLabels: flag(opts.showLabels, true),
      showGrid: flag(opts.showGrid, true),
      highlightCluster: opts.highlightCluster === undefined ? null : opts.highlightCluster,
      selectedClickIdx: isNum(opts.selectedClickIdx) ? Math.floor(opts.selectedClickIdx) : -1
    };

    var saved = { touch: canvas.style.touchAction, cursor: canvas.style.cursor, pos: parent.style.position };
    canvas.style.touchAction = 'none';
    canvas.style.cursor = 'grab';
    if (getComputedStyle(parent).position === 'static') { parent.style.position = 'relative'; }

    var hud = createHud(parent, {
      showTooltip: opts.showTooltip !== false,
      showSwitchButton: opts.showSwitchButton !== false && Boolean(onSwitchTo3D),
      switchButtonLabel: opts.switchButtonLabel || 'Switch to Norway 3D Array (s09_norway_3d)',
      onSwitchTo3D: onSwitchTo3D,
      onToggleWhale: function (id) { setSelectedWhale(String(id) === String(selectedWhale) ? null : id); }
    });

    var stage = null;
    try {
      if (!global.THREE) { throw new Error('three.js did not load'); }
      stage = createStage(global.THREE, canvas);
    } catch (err) {
      if (global.console) { console.warn('[Sphere3D] WebGL view unavailable:', err); }
      canvas.style.visibility = 'hidden';
      hud.setFallback('3D view unavailable', global.THREE
        ? 'This browser could not start WebGL. The spectrogram and coda views below still work.'
        : 'The 3D library could not be loaded. Check your connection and reload the page.');
    }

    var mqReduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var reducedMotion = Boolean(mqReduced && mqReduced.matches);

    var model = buildModel(null);
    var cssW = 0;
    var cssH = 0;
    var view = { yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, zoom: 1 };
    var goal = { yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, zoom: 1 };
    var vel = { yaw: 0, pitch: 0 };
    var spinPausedUntil = 0;

    var playheadGetter = null;
    var manualPlayheadS = 0;
    var playheadS = 0;
    var prevPlayheadS = null;     /* null = next frame is a jump, not a sweep */

    var pointers = {};
    var dragId = null;
    var drag = { x0: 0, y0: 0, x: 0, y: 0, t: 0, moved: false };
    var pinchDist = 0;
    var hover = { x: 0, y: 0, active: false };
    var hoveredIdx = -1;

    var rafId = 0;
    var lastMs = 0;
    var animTime = 0;
    var dirty = true;
    var onScreen = true;
    var contextLost = false;
    var destroyed = false;

    function highlightMatches(keyStr) {
      var h = selectedWhale === null ? options.highlightCluster : selectedWhale;
      return h === null || h === undefined || h === '' || String(h) === keyStr;
    }
    function applyHighlight() {
      hud.setHighlight(highlightMatches, selectedWhale === null ? null : String(selectedWhale));
      if (stage) { stage.setHighlight(highlightMatches, selectedWhale !== null); }
    }

    /* Spotlight one whale (by cluster id) and dim the rest; null, or an id not in this window, shows all. */
    function setSelectedWhale(id) {
      if (destroyed) { return null; }
      var match = id === null || id === undefined ? null
        : model.clusters.filter(function (c) { return c.keyStr === String(id); })[0];
      var next = match ? match.key : null;
      if (next === selectedWhale) { return next; }
      selectedWhale = next;
      var sel = model.clicks[options.selectedClickIdx];
      if (sel && !highlightMatches(sel.keyStr)) { options.selectedClickIdx = -1; }
      setHover(-1);
      applyHighlight();
      if (onSelectWhale) { onSelectWhale(next); }
      invalidate();
      return next;
    }

    /* ---------- Playhead ---------- */

    function readPlayhead() {
      var t = playheadGetter ? playheadGetter() : NaN;
      playheadS = Math.max(0, isNum(t) ? t : manualPlayheadS);
    }

    function pulseClick(c) {
      if (!highlightMatches(c.keyStr) || (model.mode === MODE_3D && !c.dir)) { return; }
      var is3d = model.mode === MODE_3D;
      stage.spawnPulse({
        x: c.x, y: c.y, z: c.z, color: CLUSTER_PALETTE[c.colorIdx].hex,
        life: is3d ? PULSE_LIFE_3D : PULSE_LIFE_OMNI,
        from: is3d ? 0.03 : 0.08, to: is3d ? 0.26 + 0.20 * c.energy : 0.90 + 0.40 * c.energy, shellGain: is3d ? 0.6 : 0.22,
        gain: 0.55 + 0.45 * c.energy, width: is3d ? 0.055 : 0.022
      });
    }

    /* Fire a shockwave for every click (and, in omni mode, coda onset) the playhead just crossed. */
    function firePulses() {
      var prev = prevPlayheadS;
      prevPlayheadS = playheadS;
      if (reducedMotion || prev === playheadS) { return; }
      var sweep = prev !== null && playheadS > prev && playheadS - prev < 0.4;
      function crossed(t) {
        return sweep ? t > prev && t <= playheadS : Math.abs(t - playheadS) < 0.02;
      }
      model.clicks.forEach(function (c) { if (crossed(c.t)) { pulseClick(c); } });
      if (model.mode === MODE_OMNI) {
        model.codas.forEach(function (cd) {
          if (crossed(cd.tStart) && highlightMatches(cd.keyStr)) {
            stage.spawnPulse({ x: 0, y: 0, z: 0, color: '#d9fffa', life: 2.4, from: 0.12, to: 1.36, gain: 0.7, width: 0.012, shellGain: 0.2 });
          }
        });
      }
    }

    function latestClick() {
      var best = null;
      model.clicks.forEach(function (c) {
        if (c.t <= playheadS + 0.012 && playheadS - c.t < BEAM_LIFE_S && highlightMatches(c.keyStr) &&
            (!best || c.t > best.t)) { best = c; }
      });
      return best;
    }

    /* Solo view keeps a beam on the whale between clicks: its latest click so far, else its first. */
    function soloClick() {
      var best = null;
      model.clicks.forEach(function (c) {
        if (!c.dir || !highlightMatches(c.keyStr)) { return; }
        var heard = c.t <= playheadS + 0.012;
        if (!best || (heard && (best.t > playheadS + 0.012 || c.t > best.t)) || (!heard && c.t < best.t && best.t > playheadS)) {
          best = c;
        }
      });
      return best;
    }

    /* ---------- Frame ---------- */

    function draw() {
      if (!stage || contextLost || cssW <= 0) { return; }
      var hovered = model.clicks[hoveredIdx] || null;
      var selected = model.clicks[options.selectedClickIdx] || null;
      var active = latestClick();
      var activity = active ? 1 - Math.max(0, playheadS - active.t) / BEAM_LIFE_S : 0;
      var beamClick = null;
      var beamStrength = 0;
      if (model.mode === MODE_3D) {
        beamClick = [hovered, active, selected].filter(function (c) { return c && c.dir; })[0] || null;
        beamStrength = beamClick === active && beamClick !== hovered ? 0.25 + 0.75 * activity : 0.8;
        if (selectedWhale !== null) {
          beamClick = beamClick || soloClick();
          beamStrength = Math.max(beamStrength, 0.9);
        }
      }
      stage.render({
        yaw: view.yaw, pitch: view.pitch, zoom: view.zoom, time: animTime, play: playheadS,
        showGrid: options.showGrid, showLabels: options.showLabels, showTrails: options.showTrails,
        hover: hovered, selected: selected && selected.dir ? selected : null,
        beamClick: beamClick, beamStrength: beamStrength, omniGlow: activity, still: reducedMotion
      });
      dirty = false;
    }

    function step(ms) {
      rafId = 0;
      if (destroyed || !onScreen || document.hidden) { lastMs = 0; return; }
      var dt = lastMs ? clamp((ms - lastMs) / 1000, 0, 0.06) : 0.016;
      lastMs = ms;
      if (!reducedMotion) { animTime += dt; }

      readPlayhead();
      if (playheadS !== prevPlayheadS) { dirty = true; }
      hud.setPlayhead(playheadS);

      if (stage) {
        firePulses();
        if (stage.advancePulses(dt)) { dirty = true; }

        if (dragId === null) {
          goal.yaw += vel.yaw * dt;
          goal.pitch = clamp(goal.pitch + vel.pitch * dt, MIN_PITCH, MAX_PITCH);
          var damp = Math.exp(-3.4 * dt);
          vel.yaw = Math.abs(vel.yaw) < 0.002 ? 0 : vel.yaw * damp;
          vel.pitch = Math.abs(vel.pitch) < 0.002 ? 0 : vel.pitch * damp;
          if (options.autoSpin && !reducedMotion && hoveredIdx < 0 && ms >= spinPausedUntil) {
            goal.yaw += AUTO_SPIN_RAD_S * dt;
          }
        }
        var ease = reducedMotion ? 1 : 1 - Math.exp(-dt * (dragId === null ? 9 : 22));
        ['yaw', 'pitch', 'zoom'].forEach(function (k) {
          var d = goal[k] - view[k];
          if (Math.abs(d) < 1e-5) { view[k] = goal[k]; return; }
          view[k] += d * ease;
          dirty = true;
        });

        if (!reducedMotion || dirty) {
          draw();
          if (hover.active && dragId === null) { updateHover(); }
        }
      }
      schedule();
    }

    function schedule() {
      if (!destroyed && !rafId && onScreen && !document.hidden) { rafId = requestAnimationFrame(step); }
    }
    function invalidate() { dirty = true; schedule(); }

    /* ---------- Hover, select, orbit ---------- */

    function pickAt(x, y) {
      if (!stage || model.mode !== MODE_3D || cssW <= 0) { return -1; }
      return stage.pick(x / cssW * 2 - 1, 1 - y / cssH * 2, highlightMatches);
    }

    function setHover(idx) {
      var changed = idx !== hoveredIdx;
      hoveredIdx = idx;
      var c = model.clicks[idx];
      if (c) {
        hud.showTip(idx, c, hover.x, hover.y, cssW, cssH);
      } else {
        hud.hideTip();
      }
      if (!changed) { return; }
      dirty = true;
      canvas.style.cursor = dragId !== null ? 'grabbing' : (c ? 'pointer' : 'grab');
      if (onHoverClick) {
        if (c) { onHoverClick(c.raw, c.origIdx, { x: hover.x, y: hover.y }); } else { onHoverClick(null, -1, null); }
      }
    }
    function updateHover() { setHover(pickAt(hover.x, hover.y)); }

    function localXY(ev) {
      var r = canvas.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    }
    function pinchDistance() {
      var ids = Object.keys(pointers);
      var a = pointers[ids[0]];
      var b = pointers[ids[1]];
      return Math.hypot(a.x - b.x, a.y - b.y);
    }
    function pauseSpin() { spinPausedUntil = nowMs() + IDLE_RESUME_MS; }

    function onPointerDown(ev) {
      if (ev.pointerType === 'mouse' && ev.button !== 0) { return; }
      var pt = localXY(ev);
      pointers[ev.pointerId] = pt;
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* synthetic event */ }
      pauseSpin();
      vel.yaw = vel.pitch = 0;
      if (Object.keys(pointers).length === 1) {
        dragId = ev.pointerId;
        drag = { x0: pt.x, y0: pt.y, x: pt.x, y: pt.y, t: nowMs(), moved: false };
        canvas.style.cursor = 'grabbing';
      } else {
        pinchDist = pinchDistance();
        drag.moved = true;
      }
      invalidate();
    }

    function onPointerMove(ev) {
      var pt = localXY(ev);
      if (pointers[ev.pointerId]) { pointers[ev.pointerId] = pt; }
      hover.x = pt.x;
      hover.y = pt.y;
      hover.active = ev.pointerType !== 'touch';
      if (Object.keys(pointers).length >= 2) {
        var d = pinchDistance();
        if (pinchDist > 4 && d > 4) { goal.zoom = clamp(goal.zoom * d / pinchDist, MIN_ZOOM, MAX_ZOOM); }
        pinchDist = d;
        pauseSpin();
      } else if (ev.pointerId === dragId) {
        if (Math.hypot(pt.x - drag.x0, pt.y - drag.y0) > 5 && !drag.moved) {
          drag.moved = true;
          setHover(-1);
        }
        if (drag.moved) {
          var now = nowMs();
          var gap = Math.max(0.004, (now - drag.t) / 1000);
          var sens = 0.0072 / clamp(view.zoom, 0.75, 1.35);
          var dx = (pt.x - drag.x) * sens;
          var dy = (pt.y - drag.y) * sens;
          goal.yaw += dx;
          goal.pitch = clamp(goal.pitch + dy, MIN_PITCH, MAX_PITCH);
          vel.yaw = vel.yaw * 0.6 + clamp(dx / gap, -5, 5) * 0.4;
          vel.pitch = vel.pitch * 0.6 + clamp(dy / gap, -5, 5) * 0.4;
          drag.t = now;
          pauseSpin();
        }
        drag.x = pt.x;
        drag.y = pt.y;
      }
      invalidate();
    }

    function onPointerUp(ev) {
      if (!pointers[ev.pointerId]) { return; }
      delete pointers[ev.pointerId];
      var isClick = ev.type === 'pointerup' && ev.pointerId === dragId && !drag.moved;
      var left = Object.keys(pointers);
      if (left.length) {
        /* Finger lifted from a pinch: carry on orbiting with the one that remains. */
        dragId = pointers[left[0]] ? Number(left[0]) : null;
        drag.x = pointers[left[0]].x;
        drag.y = pointers[left[0]].y;
      } else {
        dragId = null;
        if (nowMs() - drag.t > 90) { vel.yaw = vel.pitch = 0; } /* held still before release: no fling */
      }
      canvas.style.cursor = hoveredIdx >= 0 ? 'pointer' : 'grab';
      if (isClick && model.mode === MODE_3D) {
        var pt = localXY(ev);
        hover.x = pt.x;
        hover.y = pt.y;
        var idx = pickAt(pt.x, pt.y);
        var c = model.clicks[idx];
        options.selectedClickIdx = idx;
        setHover(idx);
        if (c && !reducedMotion) { pulseClick(c); }
        if (onSelectClick) {
          if (c) { onSelectClick(c.raw, c.origIdx); } else { onSelectClick(null, -1); }
        }
      }
      invalidate();
    }

    function onPointerLeave() {
      hover.active = false;
      if (dragId === null) { setHover(-1); }
      invalidate();
    }

    function onWheel(ev) {
      var delta = ev.deltaY * (ev.deltaMode === 1 ? 16 : (ev.deltaMode === 2 ? 120 : 1));
      var next = clamp(goal.zoom * Math.exp(-delta * 0.0012), MIN_ZOOM, MAX_ZOOM);
      if (next === goal.zoom) { return; } /* at the limit: let the page scroll */
      ev.preventDefault();
      goal.zoom = next;
      pauseSpin();
      invalidate();
    }

    function resetView() {
      vel.yaw = vel.pitch = 0;
      spinPausedUntil = 0;
      /* Unwind whole turns so the camera takes the short way home. */
      view.yaw = DEFAULT_YAW + Math.atan2(Math.sin(view.yaw - DEFAULT_YAW), Math.cos(view.yaw - DEFAULT_YAW));
      goal = { yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, zoom: 1 };
      invalidate();
    }

    /* ---------- Size, visibility, context ---------- */

    function resize() {
      var w = canvas.clientWidth;
      var h = canvas.clientHeight;
      cssW = w;
      cssH = h;
      if (w <= 0 || h <= 0) { return; }
      hud.setNarrow(w < 560);
      if (stage) {
        stage.resize(w, h, Math.min(global.devicePixelRatio || 1, 2));
        draw(); /* setSize clears the buffer; repaint now to avoid a black flash */
      }
      invalidate();
    }

    function onVisibility() { lastMs = 0; prevPlayheadS = null; invalidate(); }
    function onMotionChange() { reducedMotion = mqReduced.matches; invalidate(); }
    function onContextLost(ev) {
      ev.preventDefault();
      contextLost = true;
      hud.setFallback('3D view paused', 'The graphics context was lost. Restoring…');
    }
    function onContextRestored() {
      contextLost = false;
      hud.setFallback(null);
      invalidate();
    }

    var listeners = [[document, 'visibilitychange', onVisibility]];
    if (stage) {
      listeners.push(
        [canvas, 'pointerdown', onPointerDown], [canvas, 'pointermove', onPointerMove],
        [canvas, 'pointerup', onPointerUp], [canvas, 'pointercancel', onPointerUp],
        [canvas, 'pointerleave', onPointerLeave], [canvas, 'wheel', onWheel, { passive: false }],
        [canvas, 'dblclick', resetView],
        [canvas, 'webglcontextlost', onContextLost], [canvas, 'webglcontextrestored', onContextRestored]
      );
    }
    if (mqReduced && mqReduced.addEventListener) { listeners.push([mqReduced, 'change', onMotionChange]); }
    var resizeObserver = null;
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(parent);
    } else {
      listeners.push([global, 'resize', resize]);
    }
    listeners.forEach(function (l) { l[0].addEventListener(l[1], l[2], l[3]); });

    var viewObserver = null;
    if (typeof IntersectionObserver === 'function') {
      viewObserver = new IntersectionObserver(function (entries) {
        onScreen = entries[entries.length - 1].isIntersecting;
        if (onScreen) { onVisibility(); }
      });
      viewObserver.observe(canvas);
    }

    /* ---------- API ---------- */

    function setData(data) {
      if (destroyed) { return; }
      model = buildModel(data);
      options.selectedClickIdx = -1;
      prevPlayheadS = null;
      setHover(-1);
      /* Cluster ids restart with every window, so a selection cannot carry over. */
      var hadSelection = selectedWhale !== null;
      selectedWhale = null;
      hud.setModel(model);
      if (stage) { stage.setModel(model); }
      applyHighlight();
      readPlayhead();
      hud.setPlayhead(playheadS);
      if (hadSelection && onSelectWhale) { onSelectWhale(null); }
      invalidate();
    }

    function setAutoSpin(enabled) {
      options.autoSpin = Boolean(enabled);
      if (options.autoSpin) { spinPausedUntil = 0; }
      invalidate();
    }

    function getCounts() {
      return { total: model.clicks.length, directional: model.directional, clusters: model.clusters.length };
    }

    hud.setModel(model);
    if (stage) { stage.setModel(model); }
    resize();

    return {
      setData: setData,
      setPlayheadGetter: function (getter) { playheadGetter = fn(getter); invalidate(); },
      setPlayhead: function (tS) {
        if (isNum(tS)) { manualPlayheadS = Math.max(0, tS); invalidate(); }
      },
      setAutoSpin: setAutoSpin,
      setSelectedWhale: setSelectedWhale,
      getSelectedWhale: function () { return selectedWhale; },
      setOptions: function (next) {
        if (!next || typeof next !== 'object') { return; }
        ['showTrails', 'showLabels', 'showGrid'].forEach(function (k) {
          if (next[k] !== undefined) { options[k] = Boolean(next[k]); }
        });
        if (next.autoSpin !== undefined) { setAutoSpin(next.autoSpin); }
        if (next.selectedClickIdx !== undefined) {
          options.selectedClickIdx = isNum(next.selectedClickIdx) ? Math.floor(next.selectedClickIdx) : -1;
        }
        if (next.highlightCluster !== undefined) {
          options.highlightCluster = next.highlightCluster;
          applyHighlight();
        }
        invalidate();
      },
      resetView: resetView,
      getMode: function () { return model.mode; },
      getCounts: getCounts,
      getState: function () {
        return {
          mode: model.mode, yaw: view.yaw, pitch: view.pitch, zoom: view.zoom, playheadS: playheadS,
          selectedClickIdx: options.selectedClickIdx, hoveredClickIdx: hoveredIdx,
          selectedWhale: selectedWhale, terrain: model.seafloor.type,
          autoSpin: options.autoSpin, counts: getCounts(), whales: stage && !destroyed ? stage.whaleInfo() : [],
          webgl: stage && !destroyed ? stage.info() : null
        };
      },
      resize: resize,
      renderNow: function () {
        if (destroyed) { return; }
        readPlayhead();
        hud.setPlayhead(playheadS);
        draw();
      },
      destroy: function () {
        if (destroyed) { return; }
        destroyed = true;
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        listeners.forEach(function (l) { l[0].removeEventListener(l[1], l[2], l[3]); });
        if (resizeObserver) { resizeObserver.disconnect(); }
        if (viewObserver) { viewObserver.disconnect(); }
        /* A caller-owned canvas keeps its context: a force-lost canvas could never be re-used. */
        if (stage) { stage.destroy(ownsCanvas); }
        hud.destroy();
        canvas.style.touchAction = saved.touch;
        canvas.style.cursor = saved.cursor;
        canvas.style.visibility = '';
        parent.style.position = saved.pos;
        if (ownsCanvas) { canvas.remove(); }
      }
    };
  }

  var api = {
    createSphere3D: createSphere3D,
    summarizeWhales: summarizeWhales,
    CLUSTER_PALETTE: CLUSTER_PALETTE.slice(),
    azElToUnitVec: azElToUnitVec,
    detectMode: detectMode
  };
  (global.WhaleUI = global.WhaleUI || {}).Sphere3D = api;
  global.PhaseHunterSphere3D = api;
})(typeof window !== 'undefined' ? window : globalThis);
