/* Ear of Poseidon — 3D Ocean Acoustic Sphere (Three.js r147, classic UMD global window.THREE)
 * No build step. Attaches to window.WhaleUI.Sphere3D (used by app.js) and window.PhaseHunterSphere3D.
 *   { createSphere3D, CLUSTER_PALETTE, azElToUnitVec, detectMode }
 *
 * Axes are the backend's array frame, unmodified: ux = cos(el)sin(az), uy = sin(el) (up), uz = cos(el)cos(az).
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
  var SPHERE_FILL = 0.74;          /* sphere diameter as a fraction of the limiting viewport dimension */
  var DEFAULT_YAW = -0.58;
  var DEFAULT_PITCH = 0.34;
  var MIN_ZOOM = 0.62;
  var MAX_ZOOM = 1.85;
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

  function clusterLabel(keyStr) { return /^\d/.test(keyStr) ? 'W' + keyStr : keyStr; }

  function niceRoundMax(val) {
    var tiers = [25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000, 2500, 3000, 5000, 7500, 10000];
    for (var i = 0; i < tiers.length; i++) {
      if (val <= tiers[i]) { return tiers[i]; }
    }
    return Math.ceil(val / 2500) * 2500;
  }

  function fmtRange(m) {
    return m >= 1000 && m % 1000 === 0 ? (m / 1000) + ' km' : Math.round(m) + ' m';
  }

  function quantile(sorted, q) {
    var pos = (sorted.length - 1) * q;
    var lo = Math.floor(pos);
    var hi = Math.min(sorted.length - 1, lo + 1);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }

  function ascending(a, b) { return a - b; }
  function rangeToRadius(distM, scaleMax) { return 0.28 + 0.67 * clamp(distM / scaleMax, 0, 1); }

  /* Raw API payload -> everything the scene and HUD need. */
  function buildModel(data) {
    var raw = data && typeof data === 'object' ? data : null;
    var geom = (raw && raw.array_geometry) || {};
    var model = {
      mode: detectMode(raw),
      clicks: [], codas: [], clusters: [], trails: [],
      directional: 0, hasDist: false, distIsProxy: false,
      distScaleMax: 1000, durationS: 6,
      nChannels: raw ? firstNum(raw.n_channels, geom.n_channels, 4) : 4,
      station: raw && raw.station ? String(raw.station) : '',
      bearingsUnoriented: /unoriented|no compass/i.test(String(geom.bearing_frame || ''))
    };
    if (!raw) { return model; }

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
      model.distScaleMax = niceRoundMax(quantile(dists, dists.length >= 4 ? 0.95 : 1) * 1.12);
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
      var distM = isNum(c.dist_m) && c.dist_m > 0 ? c.dist_m : null;
      var dir = model.mode === MODE_3D ? clickDirection(c) : null;
      var r = distM === null ? 0.88 : rangeToRadius(distM, model.distScaleMax);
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
        x: dir ? dir.x * r : 0, y: dir ? dir.y * r : 0, z: dir ? dir.z * r : 0,
        keyStr: keyStr, colorIdx: colorIdx
      });
    });
    model.clusters.sort(function (a, b) {
      if (isNum(a.key) && isNum(b.key)) { return a.key - b.key; }
      return a.keyStr < b.keyStr ? -1 : (a.keyStr > b.keyStr ? 1 : 0);
    });

    /* One trail per run of same-cluster clicks with no gap longer than TRAIL_MAX_GAP_S. */
    model.clusters.forEach(function (cl) {
      var run = [];
      function flush() {
        if (run.length > 1) {
          model.trails.push({ points: run, colorIdx: cl.colorIdx, keyStr: cl.keyStr });
        }
        run = [];
      }
      cl.members.map(function (i) { return model.clicks[i]; })
        .sort(function (a, b) { return a.t - b.t; })
        .forEach(function (c) {
          var last = run[run.length - 1];
          if (last) {
            if (c.t - last.t > TRAIL_MAX_GAP_S) {
              flush();
            } else if (Math.abs(c.x - last.x) + Math.abs(c.y - last.y) + Math.abs(c.z - last.z) < 1e-3) {
              return; /* coincident points would give the spline zero length */
            }
          }
          run.push(c);
        });
      flush();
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
    '.ph-s3d-legend{flex:0 1 auto;min-width:0;display:flex;flex-wrap:wrap;gap:3px 12px;margin:0;padding:0;list-style:none;font:500 10.5px/1.4 var(--font-mono,ui-monospace,monospace);text-shadow:0 1px 4px #010409}',
    '.ph-s3d-legend li{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;transition:opacity .2s}',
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
    var hint = el('div', 'ph-s3d-hint', 'Drag to orbit · Scroll to zoom · Double-click to reset');
    var omni = el('div', 'ph-s3d-omni');
    var time = el('div', 'ph-s3d-time');
    var timeHead = el('b');
    legend.setAttribute('aria-label', 'Click clusters');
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
          title.textContent = '3D Tetrahedral TDOA · ' + m.nChannels + '-ch' + (m.station ? ' · ' + m.station : '');
          sub.textContent = m.directional + ' localized clicks · ' +
            (m.hasDist ? (m.distIsProxy ? 'proxy range to ' : 'range to ') + fmtRange(m.distScaleMax) : 'no range') +
            (m.bearingsUnoriented ? ' · array-local bearings, not compass' : '');
        } else if (isOmni) {
          title.textContent = 'Single Hydrophone — Bearing unavailable';
          sub.textContent = '360° omnidirectional · pressure & timing only' +
            (m.hasDist ? ' · range proxy to ' + fmtRange(m.distScaleMax) : '');
        } else {
          title.textContent = 'Standby · 3D Acoustic Observatory';
          sub.textContent = 'Awaiting localization stream';
        }
        pill.hidden = m.mode === 'idle';
        omni.hidden = !isOmni;
        hint.hidden = isOmni;
        legend.hidden = !is3d;
        legend.textContent = '';
        m.clusters.slice(0, 6).forEach(function (c) {
          var li = el('li');
          var dot = el('i');
          dot.style.color = CLUSTER_PALETTE[c.colorIdx].hex;
          li.dataset.key = c.keyStr;
          li.appendChild(dot);
          li.appendChild(document.createTextNode(clusterLabel(c.keyStr) + ' (' + c.count + ')'));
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
      setHighlight: function (matches) {
        Array.prototype.forEach.call(legend.children, function (li) {
          li.style.opacity = matches(li.dataset.key) ? '' : '0.35';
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
          head.appendChild(document.createTextNode('Cluster ' + clusterLabel(c.keyStr)));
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

  var FS_BACKDROP = [
    'varying vec2 vUv; uniform float uTime; uniform float uAspect;',
    'float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }',
    'void main(){',
    '  vec2 p = (vUv - vec2(0.5,0.52)) * vec2(uAspect,1.0);',
    '  float d = length(p);',
    '  vec3 c = mix(vec3(0.016,0.066,0.125), vec3(0.004,0.013,0.031), smoothstep(0.0,0.95,d));',
    /* faint light shafts from the surface */
    '  float a = p.x / (1.45 - vUv.y);',
    '  float shaft = 0.5 + 0.5*sin(a*13.0 + uTime*0.07) * sin(a*5.3 - uTime*0.05 + 1.7);',
    '  c += vec3(0.02,0.075,0.095) * shaft * smoothstep(0.35,1.0,vUv.y) * 0.55;',
    '  c += (hash(gl_FragCoord.xy) - 0.5) / 255.0;',  /* dither: hides banding in the dark gradient */
    '  gl_FragColor = vec4(c,1.0);',
    '}'
  ].join('\n');

  var FS_AURA = [
    'varying vec2 vUv; uniform float uLimb;',
    'void main(){',
    '  vec2 p = (vUv - 0.5) * 4.0;',
    '  float r = length(p) / uLimb;',
    '  float outside = smoothstep(0.985,1.005,r);',
    '  float g = outside * (0.50*exp(-(r-1.0)*26.0) + 0.17*exp(-(r-1.0)*6.0)) * smoothstep(1.85,1.2,r);',
    '  g *= 0.72 + 0.28 * p.y / max(length(p),0.001);',
    '  gl_FragColor = vec4(mix(vec3(0.10,0.62,0.86), vec3(0.30,0.95,0.86), 0.5+0.3*p.y) * g, 1.0);',
    '}'
  ].join('\n');

  var FS_INTERIOR = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW;',
    'void main(){',
    '  float h = 0.5 + 0.5*vP.y;',
    '  gl_FragColor = vec4(mix(vec3(0.003,0.010,0.028), vec3(0.012,0.085,0.135), h*h), 0.62);',
    '}'
  ].join('\n');

  var FS_GLASS = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW; uniform float uTime;',
    'void main(){',
    '  float ndv = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);',
    '  float f = pow(1.0 - ndv, 3.4);',
    '  float edge = pow(1.0 - ndv, 11.0);',
    '  float shimmer = 0.93 + 0.07*sin(vP.y*9.0 + vP.x*5.0 + uTime*0.6);',
    '  float lit = 0.62 + 0.38*vP.y;',
    '  vec3 c = mix(vec3(0.03,0.36,0.62), vec3(0.22,0.92,0.88), 0.5+0.5*vP.y);',
    '  c = c*f*0.62*lit*shimmer + vec3(0.62,1.0,0.97)*edge*0.55*lit;',
    /* soft window highlight, upper left, in view space */
    '  c += vec3(0.30,0.75,0.85) * pow(max(dot(normalize(vN), normalize(vec3(-0.5,0.72,0.55))),0.0), 26.0) * 0.10;',
    '  gl_FragColor = vec4(c, 1.0);',
    '}'
  ].join('\n');

  /* Lines on the unit sphere: bright facing the camera, dim behind. */
  var FS_GRID = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW;',
    'uniform vec3 uColor; uniform float uOpacity;',
    'void main(){',
    '  float facing = dot(normalize(vW), normalize(cameraPosition - vW));',
    '  gl_FragColor = vec4(uColor * uOpacity * mix(0.26,1.0,smoothstep(-0.25,0.45,facing)), 1.0);',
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

  /* Equatorial disc: range rings, azimuth ticks and breathing sonar waves. */
  var FS_DISC = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW;',
    'uniform float uTime; uniform float uWave; uniform float uTicks; uniform vec4 uRings;',
    'float line(float d){ float w = fwidth(d); return 1.0 - smoothstep(w*0.6, w*1.7, abs(d)); }',
    'void main(){',
    '  vec2 p = vP.xz; float r = length(p);',
    '  if (r > 1.0) discard;',
    '  float g = 0.05*smoothstep(0.15,1.0,r);',
    '  for (int i=0;i<4;i++){ if (uRings[i] > 0.0) g += 0.34*line(r - uRings[i]); }',
    '  float deg = degrees(atan(p.x,p.y));',
    '  float minor = abs(fract(deg/10.0+0.5)-0.5)*10.0*0.01745*r;',
    '  float major = abs(fract(deg/30.0+0.5)-0.5)*30.0*0.01745*r;',
    '  g += uTicks*(0.45*line(minor)*step(0.965,r) + 0.60*line(major)*step(0.935,r) + 0.07*line(major)*step(0.28,r));',
    '  float w = 0.0;',
    '  for (int k=0;k<3;k++){',
    '    float ph = fract(uTime/5.4 + float(k)/3.0);',
    '    float d = r - (0.08 + 0.92*ph);',
    '    w += (exp(-d*d*2600.0) + 0.30*exp(d*13.0)*step(d,0.0)) * (1.0-ph) * smoothstep(0.0,0.12,ph);',
    '  }',
    '  gl_FragColor = vec4(vec3(0.16,0.72,0.90)*g + vec3(0.20,0.85,0.92)*w*uWave, 1.0);',
    '}'
  ].join('\n');

  var FS_SHELL = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW;',
    'uniform vec3 uColor; uniform float uOpacity; uniform float uPower;',
    'void main(){',
    '  if (dot(vW,vW) > 1.0) discard;',
    '  float ndv = abs(dot(normalize(vN), normalize(vV)));',
    '  gl_FragColor = vec4(uColor * uOpacity * (pow(1.0-ndv,uPower) + 0.035), 1.0);',
    '}'
  ].join('\n');

  var FS_RING = [
    'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vW;',
    'uniform vec3 uColor; uniform float uOpacity; uniform float uWidth;',
    'void main(){',
    '  if (dot(vW,vW) > 1.002) discard;',
    '  float d = (length(vP.xy) - 0.92) / uWidth;',
    '  float g = exp(-d*d) + 0.16*exp(d*0.55)*step(d,0.0);',
    '  gl_FragColor = vec4(uColor * uOpacity * g * step(length(vP.xy),1.0), 1.0);',
    '}'
  ].join('\n');

  var GLSL_ACTIVATION = [
    'uniform float uPlay;',
    'float activation(float t){ float age = uPlay - t; return age < -0.012 ? 0.0 : exp(-max(age,0.0)*3.6); }',
    'float heard(float t){ return mix(0.62, 0.9, step(t, uPlay)); }'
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
    '  vec3 c = vC * (0.55 + 0.6*ndv) + vec3(0.42)*pow(ndv,5.0)*max(vC.r,max(vC.g,vC.b));',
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
    '  gl_PointSize = (0.13 + 0.12*aMeta.y) * (1.0 + 1.5*vA) * uPx / -mv.z;',
    '  vC = aColor * heard(aMeta.x) * mix(0.10,1.0,aHi) * (0.36 + 0.24*aMeta.y + 0.8*vA);',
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
    '  float a = (0.40 + 0.26*past)*flow + 1.1*comet;',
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
    var U = { time: { value: 0 }, play: { value: 0 }, px: { value: 500 }, limb: { value: 1 }, aspect: { value: 1 } };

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

    var VS_UV = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';
    var unitPlane = own(new THREE.PlaneGeometry(2, 2));
    var unitSphere = own(new THREE.SphereGeometry(1, 96, 64));
    var smallSphere = own(new THREE.SphereGeometry(1, 40, 28));

    var backdrop = mesh(unitPlane, own(new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,1.0,1.0); }',
      fragmentShader: FS_BACKDROP, uniforms: { uTime: U.time, uAspect: U.aspect },
      depthTest: false, depthWrite: false
    })), -100);
    backdrop.frustumCulled = false;

    var aura = mesh(own(new THREE.PlaneGeometry(4, 4)), glow(VS_UV, FS_AURA, { uLimb: U.limb }), -50);
    mesh(unitSphere, own(new THREE.ShaderMaterial({
      vertexShader: VS_VIEW, fragmentShader: FS_INTERIOR, side: THREE.BackSide, transparent: true, depthWrite: false
    })), -40);
    mesh(unitSphere, glow(VS_VIEW, FS_GLASS, { uTime: U.time }), 60);

    /* --- Marine snow --- */
    (function () {
      var n = 620;
      var pos = new Float32Array(n * 3);
      var seed = new Float32Array(n * 4);
      var s = 133791;
      function rand() { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }
      for (var i = 0; i < n; i++) {
        var y = rand() * 2 - 1;
        var a = rand() * TWO_PI;
        var r = 0.95 * Math.cbrt(rand());
        var q = Math.sqrt(1 - y * y) * r;
        pos.set([q * Math.cos(a), y * r, q * Math.sin(a)], i * 3);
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

    /* --- Graticule and equator (3D and standby only: they would imply a bearing in omni mode) --- */
    var gridGroup = new THREE.Group();
    scene.add(gridGroup);
    (function () {
      var v = [];
      function arc(fn) {
        for (var i = 0; i < 128; i++) { v.push.apply(v, fn(i / 128)); v.push.apply(v, fn((i + 1) / 128)); }
      }
      [-60, -30, 30, 60].forEach(function (e) {
        var c = Math.cos(e * DEG);
        var s = Math.sin(e * DEG);
        arc(function (k) { return [c * Math.sin(k * TWO_PI), s, c * Math.cos(k * TWO_PI)]; });
      });
      for (var a = 0; a < 180; a += 30) {
        (function (sa, ca) {
          arc(function (k) {
            return [Math.sin(k * TWO_PI) * sa, Math.cos(k * TWO_PI), Math.sin(k * TWO_PI) * ca];
          });
        })(Math.sin(a * DEG), Math.cos(a * DEG));
      }
      var g = own(new THREE.BufferGeometry());
      g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(v, 3));
      var lines = new THREE.LineSegments(g, glow(VS_VIEW, FS_GRID, {
        uColor: { value: rgb('#38bdf8') }, uOpacity: { value: 0.30 }
      }));
      lines.renderOrder = 2;
      gridGroup.add(lines);
      [[0.0036, 0.95, 0.6, '#7df5ea'], [0.022, 0.24, 2.6, '#22d3ee']].forEach(function (d) {
        var torus = own(new THREE.TorusGeometry(1, d[0], 10, 200));
        torus.rotateX(Math.PI / 2);
        mesh(torus, glow(VS_VIEW, FS_SOFT, {
          uColor: { value: rgb(d[3]) }, uOpacity: { value: d[1] }, uPower: { value: d[2] }
        }), 4, gridGroup);
      });
    })();

    /* --- Equatorial disc --- */
    var discGeo = own(new THREE.PlaneGeometry(2, 2));
    discGeo.rotateX(-Math.PI / 2);
    var discU = {
      uTime: U.time, uWave: { value: 0 }, uTicks: { value: 1 }, uRings: { value: new THREE.Vector4() }
    };
    var disc = mesh(discGeo, glow(VS_VIEW, FS_DISC, discU, {
      side: THREE.DoubleSide, extensions: { derivatives: true }
    }), 3);

    /* --- Labels --- */
    var labelGroup = new THREE.Group();
    scene.add(labelGroup);
    var cardinals = [[0, '0° N'], [90, '90° E'], [180, '180° S'], [270, '270° W']].map(function (d) {
      var sp = label(d[1], 12, '#b5f7ff', labelGroup);
      sp.position.set(Math.sin(d[0] * DEG) * 1.13, 0, Math.cos(d[0] * DEG) * 1.13);
      return sp;
    });
    var elevations = [60, 30, -30, -60].map(function (e) {
      var sp = label((e > 0 ? '+' : '−') + Math.abs(e) + '°', 10, '#8fb6d6', labelGroup);
      sp.userData.el = e * DEG;
      return sp;
    });
    var rangeLabels = [];
    function setRangeLabels(items) {
      rangeLabels.forEach(function (sp) {
        labelGroup.remove(sp);
        labels.splice(labels.indexOf(sp), 1);
        [sp.material.map, sp.material].forEach(function (r) {
          r.dispose();
          disposables.splice(disposables.indexOf(r), 1);
        });
      });
      rangeLabels = items.map(function (it) {
        var sp = label(it.text, 10, '#7df0d6', labelGroup);
        sp.userData.r = it.r;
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

    /* --- Omni mode: hydrophone on a mooring line inside range shells --- */
    var omniGroup = new THREE.Group();
    scene.add(omniGroup);
    [0.28, 0.52, 0.76].forEach(function (r, i) {
      mesh(smallSphere, glow(VS_VIEW, FS_SHELL, {
        uColor: { value: rgb('#38bdf8') }, uOpacity: { value: 0.40 - i * 0.07 }, uPower: { value: 3.2 }
      }), 6 + i, omniGroup).scale.setScalar(r);
    });
    mesh(own(new THREE.CylinderGeometry(0.0022, 0.0022, 1.98, 6, 1, true)), glow(VS_VIEW, FS_SOFT, {
      uColor: { value: rgb('#7dd3fc') }, uOpacity: { value: 0.42 }, uPower: { value: 0.5 }
    }), 9, omniGroup);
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
      group.visible = false;
      scene.add(group);
      pulses.push({ group: group, shell: shellU, ring: ringU, age: Infinity, life: 1, from: 0, to: 1, gain: 1 });
    }
    var Z_AXIS = new THREE.Vector3(0, 0, 1);
    var tmp = new THREE.Vector3();

    function spawnPulse(o) {
      var slot = pulses[0];
      pulses.forEach(function (p) { if (p.age / p.life > slot.age / slot.life) { slot = p; } });
      slot.age = 0;
      slot.life = o.life;
      slot.from = o.from;
      slot.to = o.to;
      slot.gain = o.gain;
      slot.shell.uColor.value.set(o.color);
      slot.ring.uWidth.value = o.width;
      slot.group.position.set(o.x, o.y, o.z);
      /* Wave ring lies tangent to the sphere for a located click, flat on the equator otherwise. */
      tmp.set(o.x, o.y, o.z);
      if (tmp.lengthSq() < 1e-6) { tmp.set(0, 1, 0); }
      slot.group.quaternion.setFromUnitVectors(Z_AXIS, tmp.normalize());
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
        p.shell.uOpacity.value = fade * 0.75;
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
      [0.0042, glow(VS_TRAIL, FS_TRAIL, { uPlay: U.play, uTime: U.time, uOpacity: { value: 0.95 }, uPower: { value: 0.5 } })],
      [0.0190, glow(VS_TRAIL, FS_TRAIL, { uPlay: U.play, uTime: U.time, uOpacity: { value: 0.30 }, uPower: { value: 2.4 } })]
    ];
    var pickMat = own(new THREE.MeshBasicMaterial());
    var pickGeo = own(new THREE.IcosahedronGeometry(1, 1));
    var data = null;

    function clearData() {
      if (!data) { return; }
      scene.remove(data.group);
      data.geometries.forEach(function (g) { g.dispose(); });
      if (data.cores) { data.cores.dispose(); data.pick.dispose(); }
      data = null;
    }

    function setModel(model) {
      clearData();
      clearPulses();
      beam.visible = hoverRing.visible = selectRing.visible = false;
      var is3d = model.mode === MODE_3D;
      var isOmni = model.mode === MODE_OMNI;
      arrayGroup.visible = !isOmni;
      omniGroup.visible = isOmni;
      discU.uTicks.value = isOmni ? 0 : 1;
      discU.uWave.value = isOmni ? 0.55 : (is3d ? 0.10 : 0.34);
      var ranges = is3d && model.hasDist ? [0.5, 1].map(function (f) {
        return { r: rangeToRadius(f, 1), text: fmtRange(model.distScaleMax * f) };
      }) : [];
      setRangeLabels(ranges);
      if (isOmni) {
        discU.uRings.value.set(0.28, 0.52, 0.76, 0.995);
      } else {
        discU.uRings.value.set(ranges.length ? ranges[0].r : 0, ranges.length ? ranges[1].r : 0, 0, 0);
      }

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
      data.geometries.push(coreGeo, haloGeo);
      data.hi.push(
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
    function pick(x, y) {
      if (!data || !data.pick) { return -1; }
      ndc.set(x, y);
      raycaster.setFromCamera(ndc, camera);
      var best = -1;
      var bestScore = Infinity;
      raycaster.intersectObject(data.pick, false).forEach(function (hit) {
        var d = data.placed[hit.instanceId];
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
      setHighlight: function (matches) {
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
        /* Limb of a unit sphere at distance d projects to tan(asin(1/d)); solve for the wanted fill. */
        var fit = Math.min(1, camera.aspect / 1.12);
        baseDist = 1 / Math.sin(Math.atan(SPHERE_FILL * fit * tanV));
        labelUnit = 2 * tanV / h;
        renderer.getDrawingBufferSize(size);
        U.px.value = size.y / (2 * tanV);
        U.aspect.value = camera.aspect;
        labels.forEach(sizeLabel);
        lastDist = 0;
      },
      render: function (s) {
        U.time.value = s.time;
        U.play.value = s.play;
        var cp = Math.cos(s.pitch);
        var dist = baseDist / s.zoom;
        camera.position.set(-Math.sin(s.yaw) * cp, Math.sin(s.pitch), Math.cos(s.yaw) * cp).multiplyScalar(dist);
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld();
        if (Math.abs(dist - lastDist) > 0.01) { lastDist = dist; sizePickTargets(); }

        aura.quaternion.copy(camera.quaternion);
        U.limb.value = dist / Math.sqrt(dist * dist - 1);
        gridGroup.visible = s.showGrid && !omniGroup.visible;
        disc.visible = s.showGrid || omniGroup.visible;
        labelGroup.visible = s.showLabels && !omniGroup.visible;
        if (data) { data.trails.visible = s.showTrails; }

        cardinals.forEach(function (sp) {
          var facing = sp.position.dot(camera.position) / dist;
          sp.material.opacity = 0.38 + 0.62 * clamp((facing + 0.7) / 1.3, 0, 1);
        });
        /* Elevation and range captions slide round with the viewer so they stay readable. */
        var az = -s.yaw + 0.62;
        elevations.forEach(function (sp) {
          var c = Math.cos(sp.userData.el) * 1.02;
          sp.position.set(Math.sin(az) * c, Math.sin(sp.userData.el) * 1.02, Math.cos(az) * c);
          sp.material.opacity = 0.75;
        });
        rangeLabels.forEach(function (sp) {
          sp.position.set(Math.sin(az - 1.05) * sp.userData.r, 0.03, Math.cos(az - 1.05) * sp.userData.r);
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
      onSwitchTo3D: onSwitchTo3D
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
      var h = options.highlightCluster;
      return h === null || h === undefined || h === '' || String(h) === keyStr;
    }
    function applyHighlight() {
      hud.setHighlight(highlightMatches);
      if (stage) { stage.setHighlight(highlightMatches); }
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
        from: is3d ? 0.03 : 0.08, to: is3d ? 0.20 + 0.14 * c.energy : 0.72 + 0.36 * c.energy,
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
            stage.spawnPulse({ x: 0, y: 0, z: 0, color: '#d9fffa', life: 2.4, from: 0.12, to: 1.08, gain: 0.7, width: 0.012 });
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
      }
      stage.render({
        yaw: view.yaw, pitch: view.pitch, zoom: view.zoom, time: animTime, play: playheadS,
        showGrid: options.showGrid, showLabels: options.showLabels, showTrails: options.showTrails,
        hover: hovered, selected: selected && selected.dir ? selected : null,
        beamClick: beamClick, beamStrength: beamStrength, omniGlow: activity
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
          goal.pitch = clamp(goal.pitch + vel.pitch * dt, -MAX_PITCH, MAX_PITCH);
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
      return stage.pick(x / cssW * 2 - 1, 1 - y / cssH * 2);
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
          goal.pitch = clamp(goal.pitch + dy, -MAX_PITCH, MAX_PITCH);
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
      hud.setModel(model);
      if (stage) { stage.setModel(model); }
      applyHighlight();
      readPlayhead();
      hud.setPlayhead(playheadS);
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
          autoSpin: options.autoSpin, counts: getCounts(),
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
    CLUSTER_PALETTE: CLUSTER_PALETTE.slice(),
    azElToUnitVec: azElToUnitVec,
    detectMode: detectMode
  };
  (global.WhaleUI = global.WhaleUI || {}).Sphere3D = api;
  global.PhaseHunterSphere3D = api;
})(typeof window !== 'undefined' ? window : globalThis);
