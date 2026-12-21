/*!
 * PhaseHunter Coda DNA & Multi-Whale Acoustic Timeline Module
 * Vanilla ES2019 | Zero build step | Zero external dependencies
 *
 * Exposes: window.WhaleUI.CodaDNA
 *
 * Scientific honesty:
 * - Never infers speaker identity, words, translations, or intent.
 * - Badges backend-decoded codas as "API decoded" and client-grouped
 *   coda_starts + clicks as "derived from picks".
 * - Marks client-side rhythm labels strictly as descriptive timing geometry.
 * - Uses neutral emerald/cyan unless backend supplies multi-whale clusters
 *   (>= 2 distinct cluster labels) or multi_whale_hint.
 */
(function (root) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var STYLE_ID = 'ph-coda-dna-styles';

  var NEUTRAL_CLUSTER = {
    color: '#34d399',
    glow: 'rgba(52, 211, 153, 0.42)',
    soft: 'rgba(52, 211, 153, 0.14)',
    border: 'rgba(52, 211, 153, 0.45)',
    label: 'Acoustic stream'
  };

  var CLUSTER_PALETTE = [
    { color: '#34d399', glow: 'rgba(52, 211, 153, 0.44)', soft: 'rgba(52, 211, 153, 0.14)', border: 'rgba(52, 211, 153, 0.48)' },
    { color: '#38bdf8', glow: 'rgba(56, 189, 248, 0.44)', soft: 'rgba(56, 189, 248, 0.14)', border: 'rgba(56, 189, 248, 0.48)' },
    { color: '#f59e0b', glow: 'rgba(245, 158, 11, 0.42)', soft: 'rgba(245, 158, 11, 0.14)', border: 'rgba(245, 158, 11, 0.48)' },
    { color: '#c084fc', glow: 'rgba(192, 132, 252, 0.44)', soft: 'rgba(192, 132, 252, 0.14)', border: 'rgba(192, 132, 252, 0.48)' },
    { color: '#fb7185', glow: 'rgba(251, 113, 133, 0.42)', soft: 'rgba(251, 113, 133, 0.14)', border: 'rgba(251, 113, 133, 0.48)' },
    { color: '#2dd4bf', glow: 'rgba(45, 212, 191, 0.42)', soft: 'rgba(45, 212, 191, 0.14)', border: 'rgba(45, 212, 191, 0.48)' },
    { color: '#a3e635', glow: 'rgba(163, 230, 53, 0.38)', soft: 'rgba(163, 230, 53, 0.13)', border: 'rgba(163, 230, 53, 0.44)' },
    { color: '#f472b6', glow: 'rgba(244, 114, 182, 0.42)', soft: 'rgba(244, 114, 182, 0.14)', border: 'rgba(244, 114, 182, 0.48)' }
  ];

  // Runtime UI state for lightweight 60fps playhead & selection sync
  var state = {
    activeIdx: -1,
    loopingIdx: -1,
    hoveredIdx: -1,
    playheadT: null,
    timeline: null,
    cards: [],
    lastCodas: [],
    lastDurationS: 6
  };

  /* --------------------------------------------------------------------------
   * Utilities
   * ------------------------------------------------------------------------ */

  function isFiniteNum(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function toNum(v) {
    if (typeof v === 'number' && isFinite(v)) {
      return v;
    }
    if (typeof v === 'string' && v.trim() !== '') {
      var parsed = Number(v);
      if (isFinite(parsed)) {
        return parsed;
      }
    }
    return null;
  }

  function firstNum(obj, keys) {
    if (!obj || typeof obj !== 'object') {
      return null;
    }
    for (var i = 0; i < keys.length; i++) {
      var n = toNum(obj[keys[i]]);
      if (n !== null) {
        return n;
      }
    }
    return null;
  }

  function firstStr(obj, keys) {
    if (!obj || typeof obj !== 'object') {
      return null;
    }
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (v !== undefined && v !== null) {
        var s = String(v).trim();
        if (s !== '') {
          return s;
        }
      }
    }
    return null;
  }

  function clamp(val, lo, hi) {
    if (val < lo) return lo;
    if (val > hi) return hi;
    return val;
  }

  function medianOf(arr) {
    if (!arr || arr.length === 0) return null;
    var sorted = arr.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 1) {
      return sorted[mid];
    }
    return (sorted[mid - 1] + sorted[mid]) * 0.5;
  }

  function meanOf(arr) {
    if (!arr || arr.length === 0) return null;
    var sum = 0;
    for (var i = 0; i < arr.length; i++) {
      sum += arr[i];
    }
    return sum / arr.length;
  }

  function stdOf(arr, mean) {
    if (!arr || arr.length < 2) return 0;
    var m = isFiniteNum(mean) ? mean : meanOf(arr);
    var acc = 0;
    for (var i = 0; i < arr.length; i++) {
      var d = arr[i] - m;
      acc += d * d;
    }
    return Math.sqrt(acc / arr.length);
  }

  function pearsonR(values) {
    var n = values.length;
    if (n < 3) return 0;
    var xMean = (n - 1) * 0.5;
    var yMean = meanOf(values);
    var num = 0;
    var dx2 = 0;
    var dy2 = 0;
    for (var i = 0; i < n; i++) {
      var dx = i - xMean;
      var dy = values[i] - yMean;
      num += dx * dy;
      dx2 += dx * dx;
      dy2 += dy * dy;
    }
    var denom = Math.sqrt(dx2 * dy2);
    if (denom <= 1e-12) return 0;
    return num / denom;
  }

  function maxAdjacentRatio(values) {
    var maxR = 1;
    for (var i = 1; i < values.length; i++) {
      var a = values[i - 1];
      var b = values[i];
      if (a > 0 && b > 0) {
        var r = a > b ? (a / b) : (b / a);
        if (r > maxR) maxR = r;
      }
    }
    return maxR;
  }

  function hashClusterIndex(clusterKey) {
    var s = String(clusterKey).trim();
    var mNum = s.match(/(?:^|[^0-9])([0-9]+)$/);
    if (mNum) {
      return Math.abs(parseInt(mNum[1], 10)) % CLUSTER_PALETTE.length;
    }
    if (/^[A-Za-z]$/.test(s)) {
      return (s.toUpperCase().charCodeAt(0) - 65) % CLUSTER_PALETTE.length;
    }
    // FNV-1a 32-bit deterministic hash
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul ? Math.imul(h, 16777619) : ((h * 16777619) >>> 0);
    }
    return (h >>> 0) % CLUSTER_PALETTE.length;
  }

  function getPaletteEntry(idx, useClusterPalette) {
    if (!useClusterPalette || idx === null || idx === undefined || idx < 0) {
      return NEUTRAL_CLUSTER;
    }
    return CLUSTER_PALETTE[idx % CLUSTER_PALETTE.length];
  }

  function formatClusterLabel(cluster) {
    var s = String(cluster === null || cluster === undefined ? '' : cluster).trim();
    if (/^W\d+$/i.test(s)) return s.toUpperCase();
    return 'Cluster ' + s;
  }

  function formatSec(s, alwaysSign) {
    if (!isFiniteNum(s)) return '—';
    var sign = alwaysSign && s >= 0 ? '+' : (s < 0 ? '-' : '');
    var abs = Math.abs(s);
    if (abs >= 60) {
      var mins = Math.floor(abs / 60);
      var rem = abs - mins * 60;
      return sign + mins + ':' + (rem < 10 ? '0' : '') + rem.toFixed(1);
    }
    return sign + abs.toFixed(abs >= 10 ? 1 : 2) + 's';
  }

  function formatMs(s) {
    if (!isFiniteNum(s)) return '—';
    var ms = s * 1000;
    if (ms >= 100) return Math.round(ms) + ' ms';
    if (ms >= 10) return ms.toFixed(0) + ' ms';
    return ms.toFixed(1) + ' ms';
  }

  function formatProb(p) {
    if (!isFiniteNum(p)) return '—';
    var pct = clamp(p, 0, 1) * 100;
    if (pct > 0 && pct < 1) return pct.toFixed(1) + '%';
    return Math.round(pct) + '%';
  }

  function formatThr(thr) {
    if (!isFiniteNum(thr)) return null;
    if (thr >= 0 && thr <= 1) {
      return thr.toFixed(2) + ' (' + Math.round(thr * 100) + '%)';
    }
    return String(thr);
  }

  function estimateSvgTextWidth(text, fontSize) {
    var s = String(text || '');
    return s.length * (fontSize * 0.58) + 4;
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgEl(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var v = attrs[k];
        if (v !== undefined && v !== null) {
          node.setAttribute(k, String(v));
        }
      }
    }
    return node;
  }

  function clearEl(node) {
    if (!node) return;
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function addSvgTitle(parent, text) {
    if (!text) return;
    var t = document.createElementNS(SVG_NS, 'title');
    t.textContent = String(text);
    parent.appendChild(t);
  }

  function getLoopRange(coda, durationS) {
    if (!coda || !isFiniteNum(coda.t_start)) {
      return null;
    }
    var dur = isFiniteNum(durationS) && durationS > 0
      ? durationS
      : (isFiniteNum(coda.t_end) ? coda.t_end + 0.18 : coda.t_start + 0.5);
    var endRef = isFiniteNum(coda.t_end) ? Math.max(coda.t_start, coda.t_end) : coda.t_start;
    var startS = Math.max(0, coda.t_start - 0.12);
    var endS = Math.min(dur, endRef + 0.18);
    if (endS < startS) {
      endS = Math.min(dur, startS + 0.18);
    }
    return {
      start_s: Number(startS.toFixed(4)),
      end_s: Number(endS.toFixed(4))
    };
  }

  /* --------------------------------------------------------------------------
   * Scoped Stylesheet Injection (zero external CSS required)
   * ------------------------------------------------------------------------ */

  function ensureStyles() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById(STYLE_ID)) return;

    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.type = 'text/css';
    style.textContent = [
      ':root {',
      '  --ph-dna-surface: rgba(7, 20, 31, 0.86);',
      '  --ph-dna-surface-hi: rgba(11, 29, 43, 0.94);',
      '  --ph-dna-well: rgba(2, 11, 18, 0.72);',
      '  --ph-dna-border: rgba(125, 211, 252, 0.14);',
      '  --ph-dna-border-hi: rgba(125, 211, 252, 0.34);',
      '  --ph-dna-text: #e6f4f8;',
      '  --ph-dna-muted: #8fb2c2;',
      '  --ph-dna-dim: #5d7e8f;',
      '  --ph-dna-accent: #34d399;',
      '  --ph-dna-cyan: #38bdf8;',
      '  --ph-dna-amber: #f59e0b;',
      '  --ph-dna-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;',
      '  --ph-dna-sans: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;',
      '}',
      '.ph-tl-wrap {',
      '  font-family: var(--ph-dna-sans);',
      '  color: var(--ph-dna-text);',
      '  background: linear-gradient(180deg, rgba(6, 18, 28, 0.92), rgba(3, 12, 20, 0.96));',
      '  border: 1px solid var(--ph-dna-border);',
      '  border-radius: 14px;',
      '  padding: 12px 14px 10px;',
      '  box-shadow: inset 0 1px 0 rgba(186, 230, 253, 0.08), 0 10px 28px -18px rgba(0, 0, 0, 0.85);',
      '}',
      '.ph-tl-head {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  flex-wrap: wrap;',
      '  gap: 8px 12px;',
      '  margin-bottom: 8px;',
      '}',
      '.ph-tl-title-group {',
      '  display: flex;',
      '  align-items: center;',
      '  flex-wrap: wrap;',
      '  gap: 8px;',
      '}',
      '.ph-tl-title {',
      '  font-size: 12px;',
      '  font-weight: 600;',
      '  letter-spacing: 0.08em;',
      '  text-transform: uppercase;',
      '  color: #cbe6f1;',
      '}',
      '.ph-tl-meta {',
      '  font-family: var(--ph-dna-mono);',
      '  font-variant-numeric: tabular-nums;',
      '  font-size: 11px;',
      '  color: var(--ph-dna-muted);',
      '}',
      '.ph-tl-legend {',
      '  display: flex;',
      '  align-items: center;',
      '  flex-wrap: wrap;',
      '  gap: 6px;',
      '}',
      '.ph-tl-chip {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 5px;',
      '  font-size: 10.5px;',
      '  font-family: var(--ph-dna-mono);',
      '  color: #c7e2ed;',
      '  background: rgba(15, 38, 54, 0.65);',
      '  border: 1px solid rgba(125, 211, 252, 0.16);',
      '  border-radius: 999px;',
      '  padding: 2px 8px;',
      '}',
      '.ph-tl-chip-dot {',
      '  width: 7px;',
      '  height: 7px;',
      '  border-radius: 50%;',
      '  flex-shrink: 0;',
      '}',
      '.ph-tl-hint {',
      '  font-size: 10.5px;',
      '  color: var(--ph-dna-dim);',
      '}',
      '.ph-tl-stage {',
      '  position: relative;',
      '  width: 100%;',
      '  border-radius: 10px;',
      '  background: radial-gradient(ellipse at 50% 100%, rgba(14, 116, 144, 0.11), rgba(2, 10, 17, 0.84) 72%);',
      '  border: 1px solid rgba(125, 211, 252, 0.10);',
      '  overflow: hidden;',
      '  user-select: none;',
      '  -webkit-user-select: none;',
      '}',
      '.ph-tl-svg {',
      '  display: block;',
      '  width: 100%;',
      '  height: 76px;',
      '  cursor: crosshair;',
      '}',
      '.ph-tl-coda {',
      '  cursor: pointer;',
      '  outline: none;',
      '}',
      '.ph-tl-coda .ph-tl-cap {',
      '  transition: opacity 140ms ease, filter 140ms ease, stroke-width 140ms ease;',
      '  opacity: 0.84;',
      '}',
      '.ph-tl-coda:hover .ph-tl-cap,',
      '.ph-tl-coda:focus-visible .ph-tl-cap,',
      '.ph-tl-coda.is-hovered .ph-tl-cap {',
      '  opacity: 1;',
      '  stroke-width: 1.8;',
      '}',
      '.ph-tl-coda.is-active .ph-tl-cap {',
      '  opacity: 1;',
      '  stroke-width: 2;',
      '}',
      '.ph-tl-coda.is-playing .ph-tl-halo {',
      '  opacity: 0.56;',
      '}',
      '.ph-tl-coda.is-looping .ph-tl-cap {',
      '  stroke-dasharray: none;',
      '  opacity: 1;',
      '}',
      '.ph-tl-coda-ring {',
      '  fill: none;',
      '  opacity: 0;',
      '  transition: opacity 160ms ease;',
      '}',
      '.ph-tl-coda.is-active .ph-tl-coda-ring,',
      '.ph-tl-coda.is-looping .ph-tl-coda-ring {',
      '  opacity: 0.95;',
      '}',
      '.ph-tl-playhead-group {',
      '  pointer-events: none;',
      '}',
      '.ph-tl-loop-band {',
      '  pointer-events: none;',
      '}',
      '.ph-dna-grid {',
      '  display: grid;',
      '  grid-template-columns: repeat(auto-fill, minmax(308px, 1fr));',
      '  gap: 14px;',
      '  font-family: var(--ph-dna-sans);',
      '  color: var(--ph-dna-text);',
      '}',
      '.ph-coda-card {',
      '  position: relative;',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 10px;',
      '  padding: 13px 14px 12px;',
      '  border-radius: 14px;',
      '  background: linear-gradient(170deg, var(--ph-dna-surface-hi), var(--ph-dna-surface));',
      '  border: 1px solid var(--ph-dna-border);',
      '  box-shadow: inset 0 1px 0 rgba(186, 230, 253, 0.08), 0 12px 26px -20px rgba(0, 0, 0, 0.9);',
      '  transition: border-color 160ms ease, box-shadow 180ms ease, transform 160ms ease;',
      '}',
      '.ph-coda-card:hover,',
      '.ph-coda-card.is-hovered {',
      '  border-color: var(--ph-dna-border-hi);',
      '}',
      '.ph-coda-card.is-active {',
      '  border-color: var(--ph-card-color, var(--ph-dna-accent));',
      '  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 0 0 1px var(--ph-card-border, rgba(52, 211, 153, 0.4)), 0 0 24px -8px var(--ph-card-glow, rgba(52, 211, 153, 0.42));',
      '}',
      '.ph-coda-card.is-playing {',
      '  border-color: var(--ph-card-color, var(--ph-dna-accent));',
      '  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 0 28px -6px var(--ph-card-glow, rgba(52, 211, 153, 0.52));',
      '}',
      '.ph-coda-card.is-looping::before {',
      '  content: "";',
      '  position: absolute;',
      '  inset: -1px;',
      '  border-radius: 14px;',
      '  border: 1px dashed var(--ph-card-color, var(--ph-dna-cyan));',
      '  pointer-events: none;',
      '  opacity: 0.72;',
      '}',
      '.ph-coda-head {',
      '  display: flex;',
      '  align-items: flex-start;',
      '  justify-content: space-between;',
      '  gap: 8px;',
      '}',
      '.ph-coda-head-left {',
      '  display: flex;',
      '  align-items: center;',
      '  flex-wrap: wrap;',
      '  gap: 6px;',
      '  min-width: 0;',
      '}',
      '.ph-coda-head-right {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: flex-end;',
      '  flex-wrap: wrap;',
      '  gap: 5px;',
      '  flex-shrink: 0;',
      '}',
      '.ph-coda-num {',
      '  font-size: 13px;',
      '  font-weight: 700;',
      '  letter-spacing: 0.01em;',
      '  color: #edf9fc;',
      '  font-variant-numeric: tabular-nums;',
      '}',
      '.ph-badge {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 4px;',
      '  padding: 2px 7px;',
      '  border-radius: 999px;',
      '  font-size: 10.5px;',
      '  font-weight: 600;',
      '  line-height: 1.35;',
      '  white-space: nowrap;',
      '  font-family: var(--ph-dna-mono);',
      '  border: 1px solid rgba(125, 211, 252, 0.16);',
      '  background: rgba(12, 34, 49, 0.72);',
      '  color: #cde8f3;',
      '}',
      '.ph-badge-rhythm {',
      '  color: var(--ph-card-color, var(--ph-dna-accent));',
      '  background: var(--ph-card-soft, rgba(52, 211, 153, 0.12));',
      '  border-color: var(--ph-card-border, rgba(52, 211, 153, 0.34));',
      '}',
      '.ph-badge-cluster {',
      '  color: #f0f9ff;',
      '  background: var(--ph-card-soft, rgba(52, 211, 153, 0.14));',
      '  border-color: var(--ph-card-border, rgba(52, 211, 153, 0.42));',
      '}',
      '.ph-badge-origin-api {',
      '  font-weight: 500;',
      '  font-size: 10px;',
      '  color: #7dd3fc;',
      '  background: rgba(14, 116, 144, 0.22);',
      '  border-color: rgba(56, 189, 248, 0.34);',
      '}',
      '.ph-badge-origin-derived {',
      '  font-weight: 500;',
      '  font-size: 10px;',
      '  color: #fcd34d;',
      '  background: rgba(120, 53, 15, 0.26);',
      '  border: 1px dashed rgba(245, 158, 11, 0.45);',
      '}',
      '.ph-dna-well {',
      '  position: relative;',
      '  border-radius: 10px;',
      '  background: radial-gradient(ellipse at 50% 85%, rgba(16, 70, 92, 0.24), var(--ph-dna-well) 74%);',
      '  border: 1px solid rgba(125, 211, 252, 0.11);',
      '  padding: 6px 6px 4px;',
      '  overflow: hidden;',
      '}',
      '.ph-dna-svg {',
      '  display: block;',
      '  width: 100%;',
      '  height: auto;',
      '}',
      '.ph-dna-click .ph-dna-bar,',
      '.ph-dna-click .ph-dna-dot {',
      '  transition: opacity 90ms linear, transform 90ms ease;',
      '  transform-box: fill-box;',
      '  transform-origin: center bottom;',
      '}',
      '.ph-dna-click.is-passed .ph-dna-bar {',
      '  opacity: 0.98;',
      '}',
      '.ph-dna-click.is-fired .ph-dna-halo {',
      '  opacity: 0.72;',
      '}',
      '.ph-dna-click.is-fired .ph-dna-dot {',
      '  transform: scale(1.38);',
      '  opacity: 1;',
      '}',
      '.ph-dna-click.is-fired .ph-dna-bar {',
      '  fill: #ecfeff;',
      '}',
      '.ph-dna-caption {',
      '  font-family: var(--ph-dna-mono);',
      '  font-size: 10px;',
      '  color: var(--ph-dna-dim);',
      '  margin-top: 3px;',
      '  padding: 0 4px 1px;',
      '  display: flex;',
      '  justify-content: space-between;',
      '  gap: 8px;',
      '  flex-wrap: wrap;',
      '}',
      '.ph-coda-meta {',
      '  display: grid;',
      '  grid-template-columns: repeat(4, minmax(0, 1fr));',
      '  gap: 6px;',
      '  padding: 7px 9px;',
      '  border-radius: 9px;',
      '  background: rgba(3, 13, 22, 0.56);',
      '  border: 1px solid rgba(125, 211, 252, 0.08);',
      '}',
      '.ph-meta-cell {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 2px;',
      '  min-width: 0;',
      '}',
      '.ph-meta-label {',
      '  font-size: 9.5px;',
      '  letter-spacing: 0.06em;',
      '  text-transform: uppercase;',
      '  color: var(--ph-dna-dim);',
      '  white-space: nowrap;',
      '  overflow: hidden;',
      '  text-overflow: ellipsis;',
      '}',
      '.ph-meta-value {',
      '  font-family: var(--ph-dna-mono);',
      '  font-variant-numeric: tabular-nums;',
      '  font-size: 12px;',
      '  font-weight: 600;',
      '  color: #e4f4f9;',
      '  white-space: nowrap;',
      '}',
      '.ph-coda-actions {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 7px;',
      '  flex-wrap: wrap;',
      '}',
      '.ph-btn {',
      '  appearance: none;',
      '  -webkit-appearance: none;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '  gap: 5px;',
      '  font-family: var(--ph-dna-sans);',
      '  font-size: 11.5px;',
      '  font-weight: 600;',
      '  line-height: 1;',
      '  padding: 7px 11px;',
      '  border-radius: 8px;',
      '  border: 1px solid rgba(125, 211, 252, 0.18);',
      '  background: rgba(12, 34, 50, 0.8);',
      '  color: #d7edf5;',
      '  cursor: pointer;',
      '  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, box-shadow 140ms ease;',
      '}',
      '.ph-btn:hover {',
      '  background: rgba(19, 49, 70, 0.92);',
      '  border-color: rgba(125, 211, 252, 0.38);',
      '  color: #f0f9ff;',
      '}',
      '.ph-btn:focus-visible {',
      '  outline: 2px solid var(--ph-dna-cyan);',
      '  outline-offset: 2px;',
      '}',
      '.ph-btn-jump {',
      '  border-color: var(--ph-card-border, rgba(52, 211, 153, 0.35));',
      '  background: var(--ph-card-soft, rgba(52, 211, 153, 0.12));',
      '  color: #ecfdf5;',
      '}',
      '.ph-btn-jump:hover {',
      '  border-color: var(--ph-card-color, var(--ph-dna-accent));',
      '  box-shadow: 0 0 14px -5px var(--ph-card-glow, rgba(52, 211, 153, 0.5));',
      '}',
      '.ph-btn-loop.is-looping {',
      '  border-color: var(--ph-card-color, var(--ph-dna-cyan));',
      '  background: var(--ph-card-soft, rgba(56, 189, 248, 0.22));',
      '  color: #f0f9ff;',
      '  box-shadow: 0 0 16px -4px var(--ph-card-glow, rgba(56, 189, 248, 0.55));',
      '}',
      '.ph-btn-details {',
      '  margin-left: auto;',
      '  color: var(--ph-dna-muted);',
      '  background: transparent;',
      '}',
      '.ph-coda-details {',
      '  border-top: 1px solid rgba(125, 211, 252, 0.11);',
      '  padding-top: 9px;',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 7px;',
      '}',
      '.ph-coda-details[hidden] {',
      '  display: none;',
      '}',
      '.ph-detail-row {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 3px;',
      '}',
      '.ph-detail-label {',
      '  font-size: 10px;',
      '  letter-spacing: 0.06em;',
      '  text-transform: uppercase;',
      '  color: var(--ph-dna-dim);',
      '}',
      '.ph-detail-mono {',
      '  font-family: var(--ph-dna-mono);',
      '  font-variant-numeric: tabular-nums;',
      '  font-size: 11px;',
      '  line-height: 1.48;',
      '  color: #cbe6f1;',
      '  background: rgba(2, 10, 17, 0.72);',
      '  border: 1px solid rgba(125, 211, 252, 0.09);',
      '  border-radius: 7px;',
      '  padding: 6px 8px;',
      '  word-break: break-word;',
      '  max-height: 110px;',
      '  overflow-y: auto;',
      '}',
      '.ph-detail-note {',
      '  font-size: 11px;',
      '  line-height: 1.45;',
      '  color: var(--ph-dna-muted);',
      '}',
      '.ph-detail-foot {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 8px;',
      '}',
      '.ph-btn-copy {',
      '  font-size: 10.5px;',
      '  padding: 5px 9px;',
      '}',
      '.ph-btn-copy.is-copied {',
      '  border-color: rgba(52, 211, 153, 0.55);',
      '  color: #6ee7b7;',
      '}',
      '.ph-dna-empty {',
      '  font-family: var(--ph-dna-sans);',
      '  color: var(--ph-dna-text);',
      '  text-align: center;',
      '  padding: 28px 20px;',
      '  border-radius: 14px;',
      '  background: radial-gradient(ellipse at 50% 35%, rgba(14, 116, 144, 0.14), rgba(3, 12, 20, 0.92) 72%);',
      '  border: 1px solid rgba(125, 211, 252, 0.14);',
      '}',
      '.ph-empty-rings {',
      '  display: block;',
      '  width: 68px;',
      '  height: 68px;',
      '  margin: 0 auto 10px;',
      '  opacity: 0.78;',
      '}',
      '.ph-empty-title {',
      '  font-size: 15px;',
      '  font-weight: 600;',
      '  color: #dff2f8;',
      '  margin: 0 0 6px;',
      '}',
      '.ph-empty-sub {',
      '  font-size: 12.5px;',
      '  line-height: 1.5;',
      '  color: var(--ph-dna-muted);',
      '  max-width: 440px;',
      '  margin: 0 auto 14px;',
      '}',
      '.ph-empty-stats {',
      '  display: inline-flex;',
      '  flex-wrap: wrap;',
      '  justify-content: center;',
      '  gap: 8px;',
      '  margin-bottom: 12px;',
      '}',
      '.ph-empty-stat {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 6px;',
      '  padding: 5px 10px;',
      '  border-radius: 999px;',
      '  font-family: var(--ph-dna-mono);',
      '  font-variant-numeric: tabular-nums;',
      '  font-size: 11px;',
      '  color: #cde8f3;',
      '  background: rgba(9, 27, 40, 0.8);',
      '  border: 1px solid rgba(125, 211, 252, 0.15);',
      '}',
      '.ph-empty-stat-k {',
      '  color: var(--ph-dna-dim);',
      '}',
      '.ph-empty-tip {',
      '  font-size: 11.5px;',
      '  color: #7da5b8;',
      '  margin: 0;',
      '}',
      '@media (max-width: 520px) {',
      '  .ph-dna-grid { grid-template-columns: 1fr; }',
      '  .ph-coda-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }',
      '  .ph-btn-details { margin-left: 0; }',
      '}',
      '@media (prefers-reduced-motion: reduce) {',
      '  .ph-coda-card, .ph-tl-coda .ph-tl-cap, .ph-dna-click .ph-dna-bar, .ph-dna-click .ph-dna-dot, .ph-btn {',
      '    transition: none;',
      '  }',
      '}'
    ].join('\n');
    document.head.appendChild(style);
  }

  /* --------------------------------------------------------------------------
   * Rhythm Classification (Descriptive Timing Geometry Only)
   * ------------------------------------------------------------------------ */

  function classifyRhythm(icisS) {
    var raw = Array.isArray(icisS) ? icisS : [];
    var valid = [];
    for (var i = 0; i < raw.length; i++) {
      var v = toNum(raw[i]);
      if (v !== null && v > 0) {
        valid.push(v);
      }
    }

    var nIci = valid.length;
    var nClicks = nIci + 1;

    if (nIci === 0) {
      return {
        code: 'Ungrouped',
        label: 'Ungrouped',
        category: 'sparse',
        detail: 'Fewer than 2 intervals to characterize timing geometry.',
        groups: null,
        median_s: null,
        mean_s: null,
        cv: null,
        trend: 'none',
        derived: true
      };
    }

    var median = medianOf(valid);
    var mean = meanOf(valid);
    var std = stdOf(valid, mean);
    var cv = mean > 0 ? (std / mean) : 0;
    var totalSpan = 0;
    for (var k = 0; k < nIci; k++) {
      totalSpan += valid[k];
    }

    if (nIci === 1) {
      var isShort = valid[0] <= 0.28;
      var isSparsePair = valid[0] > 0.65;
      var pairLabel = isShort ? 'Short burst' : (isSparsePair ? 'Sparse' : 'Pair');
      return {
        code: pairLabel,
        label: pairLabel,
        category: isShort ? 'short' : 'sparse',
        detail: '2 clicks separated by ' + formatMs(valid[0]) + ' (descriptive timing only).',
        groups: null,
        median_s: median,
        mean_s: mean,
        cv: 0,
        trend: 'none',
        derived: true
      };
    }

    // Monotonic trend metrics (for smooth accelerating / decelerating sequences)
    var r = pearsonR(valid);
    var half = Math.floor(nIci / 2);
    var firstHalf = meanOf(valid.slice(0, half));
    var secondHalf = meanOf(valid.slice(nIci - half));
    var relShift = mean > 0 ? ((secondHalf - firstHalf) / mean) : 0;
    var maxRatio = maxAdjacentRatio(valid);
    var isSmoothTrend = nIci >= 3 && Math.abs(r) >= 0.92 && Math.abs(relShift) >= 0.26 && cv >= 0.16 && maxRatio < 1.85;

    if (isSmoothTrend) {
      var accel = r < 0;
      var trendLabel = accel ? 'Accelerating' : 'Decelerating';
      return {
        code: trendLabel,
        label: trendLabel,
        category: accel ? 'accelerating' : 'decelerating',
        detail: (accel ? 'Intervals shorten' : 'Intervals lengthen') +
          ' smoothly across ' + nClicks + ' clicks (r=' + r.toFixed(2) + ', CV=' + (cv * 100).toFixed(0) + '%).',
        groups: null,
        median_s: median,
        mean_s: mean,
        cv: cv,
        trend: accel ? 'accelerating' : 'decelerating',
        derived: true
      };
    }

    // Grouped notation (e.g. 1+1+3) for 3-12 clicks splitting on gaps > 1.45x median ICI
    if (nClicks >= 3 && nClicks <= 12) {
      var splitThreshold = median * 1.45;
      var groups = [];
      var curSize = 1;
      var hasSplit = false;
      for (var g = 0; g < nIci; g++) {
        if (valid[g] > splitThreshold && (valid[g] - median) > 0.02) {
          groups.push(curSize);
          curSize = 1;
          hasSplit = true;
        } else {
          curSize += 1;
        }
      }
      groups.push(curSize);

      if (hasSplit && groups.length >= 2 && groups.length < nClicks) {
        var code = groups.join('+');
        return {
          code: code,
          label: code,
          category: 'grouped',
          detail: 'Descriptive click groups split where ICI > 1.45× median (' + formatMs(splitThreshold) + ').',
          groups: groups,
          median_s: median,
          mean_s: mean,
          cv: cv,
          trend: r <= -0.7 ? 'accelerating' : (r >= 0.7 ? 'decelerating' : 'none'),
          derived: true
        };
      }
    }

    // Dense / long bursts (>12 clicks) or ungrouped 3-12 click bouts
    if (nIci >= 3 && Math.abs(r) >= 0.78 && Math.abs(relShift) >= 0.25 && cv >= 0.16) {
      var trendCode = r < 0 ? 'Accelerating' : 'Decelerating';
      return {
        code: trendCode,
        label: trendCode,
        category: r < 0 ? 'accelerating' : 'decelerating',
        detail: (r < 0 ? 'Intervals tend to shorten' : 'Intervals tend to lengthen') +
          ' (r=' + r.toFixed(2) + ', CV=' + (cv * 100).toFixed(0) + '%).',
        groups: null,
        median_s: median,
        mean_s: mean,
        cv: cv,
        trend: r < 0 ? 'accelerating' : 'decelerating',
        derived: true
      };
    }

    if (mean > 0.65 || (nClicks <= 4 && median > 0.55)) {
      return {
        code: 'Sparse',
        label: 'Sparse',
        category: 'sparse',
        detail: 'Wide spacing (median ICI ' + formatMs(median) + ', CV ' + (cv * 100).toFixed(0) + '%).',
        groups: null,
        median_s: median,
        mean_s: mean,
        cv: cv,
        trend: 'none',
        derived: true
      };
    }

    if (nClicks > 12 && median <= 0.085) {
      return {
        code: 'Dense burst',
        label: 'Dense burst',
        category: 'dense',
        detail: nClicks + ' rapid clicks (median ICI ' + formatMs(median) + '; grouped notation omitted above 12 clicks).',
        groups: null,
        median_s: median,
        mean_s: mean,
        cv: cv,
        trend: 'none',
        derived: true
      };
    }

    if (cv <= 0.18) {
      return {
        code: 'Regular',
        label: 'Regular',
        category: 'regular',
        detail: 'Evenly spaced timing (median ICI ' + formatMs(median) + ', CV ' + (cv * 100).toFixed(0) + '%).',
        groups: null,
        median_s: median,
        mean_s: mean,
        cv: cv,
        trend: 'none',
        derived: true
      };
    }

    if (nClicks <= 4 && totalSpan <= 0.45) {
      return {
        code: 'Short burst',
        label: 'Short burst',
        category: 'short',
        detail: nClicks + ' clicks within ' + formatMs(totalSpan) + ' (median ICI ' + formatMs(median) + ').',
        groups: null,
        median_s: median,
        mean_s: mean,
        cv: cv,
        trend: 'none',
        derived: true
      };
    }

    return {
      code: 'Variable',
      label: 'Variable',
      category: 'variable',
      detail: 'Uneven spacing without a sharp >1.45× gap split (median ICI ' + formatMs(median) + ', CV ' + (cv * 100).toFixed(0) + '%).',
      groups: null,
      median_s: median,
      mean_s: mean,
      cv: cv,
      trend: 'none',
      derived: true
    };
  }

  /* --------------------------------------------------------------------------
   * Normalization (v1 coda_starts + clicks OR upgraded v2 codas[])
   * ------------------------------------------------------------------------ */

  function normalizeClicksList(rawClicks) {
    if (!Array.isArray(rawClicks)) return [];
    var out = [];
    for (var i = 0; i < rawClicks.length; i++) {
      var item = rawClicks[i];
      var t = null;
      var p = null;
      if (typeof item === 'number') {
        t = isFinite(item) ? item : null;
      } else if (item && typeof item === 'object') {
        t = firstNum(item, ['t', 't_s', 'time_s', 'start_s']);
        p = firstNum(item, ['p', 'prob', 'confidence', 'score']);
      }
      if (t !== null && t >= 0) {
        out.push({ t: t, p: p !== null ? clamp(p, 0, 1) : null });
      }
    }
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }

  function inferDurationS(data, extraTimes) {
    var d = firstNum(data, ['duration_s', 'window_s', 'dur_s']);
    if (d !== null && d > 0) {
      return d;
    }
    var maxT = 0;
    if (Array.isArray(extraTimes)) {
      for (var i = 0; i < extraTimes.length; i++) {
        if (isFiniteNum(extraTimes[i]) && extraTimes[i] > maxT) {
          maxT = extraTimes[i];
        }
      }
    }
    return maxT > 0 ? (maxT + 0.25) : 6.0;
  }

  function buildIcisFromTimes(times) {
    var icis = [];
    for (var i = 1; i < times.length; i++) {
      var dt = times[i] - times[i - 1];
      if (dt > 0) {
        icis.push(dt);
      }
    }
    return icis;
  }

  function matchClickProbs(clickTimes, allClicks) {
    var probs = [];
    for (var i = 0; i < clickTimes.length; i++) {
      var t = clickTimes[i];
      var bestP = null;
      var bestDist = 0.018;
      for (var j = 0; j < allClicks.length; j++) {
        var dist = Math.abs(allClicks[j].t - t);
        if (dist <= bestDist && allClicks[j].p !== null) {
          bestDist = dist;
          bestP = allClicks[j].p;
        }
        if (allClicks[j].t > t + bestDist) {
          break;
        }
      }
      probs.push(bestP);
    }
    return probs;
  }

  function finalizeClusterColors(codas, data) {
    var distinctClusters = {};
    var clusterKeys = [];
    var hasMultiHint = Boolean(data && data.multi_whale_hint);

    for (var i = 0; i < codas.length; i++) {
      var c = codas[i];
      if (c.multi_whale_hint) hasMultiHint = true;
      if (c.cluster !== null && c.cluster !== undefined && c.cluster !== '') {
        var key = String(c.cluster);
        if (!distinctClusters[key]) {
          distinctClusters[key] = true;
          clusterKeys.push(key);
        }
      }
    }

    var useClusterPalette = clusterKeys.length >= 2 || (hasMultiHint && clusterKeys.length >= 1);

    for (var j = 0; j < codas.length; j++) {
      var item = codas[j];
      var hasCluster = item.cluster !== null && item.cluster !== undefined && item.cluster !== '';
      var paletteIdx = (useClusterPalette && hasCluster) ? hashClusterIndex(item.cluster) : null;
      var pal = getPaletteEntry(paletteIdx, useClusterPalette && hasCluster);
      item.cluster_index = paletteIdx;
      item.multi_whale_active = useClusterPalette;
      item.color = pal.color;
      item.color_glow = pal.glow;
      item.color_soft = pal.soft;
      item.color_border = pal.border;
    }

    return codas;
  }

  function normalizeCodas(data) {
    if (!data || typeof data !== 'object') {
      return [];
    }

    var windowClicks = normalizeClicksList(data.clicks);
    var extraTimes = [];
    for (var ec = 0; ec < windowClicks.length; ec++) {
      extraTimes.push(windowClicks[ec].t);
    }

    var codas = [];

    // Path A: Upgraded v2 API (`data.codas`)
    if (Array.isArray(data.codas) && data.codas.length > 0) {
      for (var i = 0; i < data.codas.length; i++) {
        var raw = data.codas[i];
        if (!raw || typeof raw !== 'object') continue;

        var rawClickField = raw.click_times_s !== undefined
          ? raw.click_times_s
          : (raw.clicks_s !== undefined ? raw.clicks_s : raw.clicks);

        var clickTimes = [];
        var clickProbs = [];
        var clicksReconstructed = false;

        if (Array.isArray(rawClickField) && rawClickField.length > 0) {
          var pairs = [];
          for (var ci = 0; ci < rawClickField.length; ci++) {
            var entry = rawClickField[ci];
            if (typeof entry === 'number' && isFinite(entry)) {
              pairs.push({ t: entry, p: null });
            } else if (entry && typeof entry === 'object') {
              var ct = firstNum(entry, ['t', 't_s', 'time_s', 'start_s']);
              var cp = firstNum(entry, ['p', 'prob', 'confidence', 'score']);
              if (ct !== null) {
                pairs.push({ t: ct, p: cp !== null ? clamp(cp, 0, 1) : null });
              }
            }
          }
          pairs.sort(function (a, b) { return a.t - b.t; });
          for (var pi = 0; pi < pairs.length; pi++) {
            clickTimes.push(pairs[pi].t);
            clickProbs.push(pairs[pi].p);
          }
          // Backfill missing per-click confidences from window-level picks if nearby
          var anyMissing = false;
          for (var mi = 0; mi < clickProbs.length; mi++) {
            if (clickProbs[mi] === null) { anyMissing = true; break; }
          }
          if (anyMissing && windowClicks.length > 0) {
            var matched = matchClickProbs(clickTimes, windowClicks);
            for (var mj = 0; mj < clickProbs.length; mj++) {
              if (clickProbs[mj] === null) clickProbs[mj] = matched[mj];
            }
          }
        }

        // Parse ICIs (seconds or ms)
        var icisS = [];
        if (Array.isArray(raw.icis_s) && raw.icis_s.length > 0) {
          for (var si = 0; si < raw.icis_s.length; si++) {
            var iv = toNum(raw.icis_s[si]);
            if (iv !== null && iv > 0) icisS.push(iv);
          }
        } else if (Array.isArray(raw.icis_ms) && raw.icis_ms.length > 0) {
          for (var msi = 0; msi < raw.icis_ms.length; msi++) {
            var msv = toNum(raw.icis_ms[msi]);
            if (msv !== null && msv > 0) icisS.push(msv / 1000);
          }
        } else if (clickTimes.length >= 2) {
          icisS = buildIcisFromTimes(clickTimes);
        }

        var tStart = firstNum(raw, ['t_start', 'start_s', 't']);
        if (tStart === null && clickTimes.length > 0) {
          tStart = clickTimes[0];
        }
        if (tStart === null) continue;
        if (tStart < 0) tStart = 0;

        // If API supplied ICIs without click timestamps, reconstruct display positions honestly
        if (clickTimes.length === 0 && icisS.length > 0) {
          clicksReconstructed = true;
          var accT = tStart;
          clickTimes.push(accT);
          clickProbs.push(null);
          for (var ri = 0; ri < icisS.length; ri++) {
            accT += icisS[ri];
            clickTimes.push(accT);
            clickProbs.push(null);
          }
        }

        var apiDurationMs = firstNum(raw, ['duration_ms']);
        var tEnd = firstNum(raw, ['t_end', 'end_s']);
        if (tEnd === null) {
          if (clickTimes.length > 0) {
            tEnd = clickTimes[clickTimes.length - 1];
          } else if (icisS.length > 0) {
            var sumIci = 0;
            for (var qi = 0; qi < icisS.length; qi++) sumIci += icisS[qi];
            tEnd = tStart + sumIci;
          } else if (apiDurationMs !== null && apiDurationMs > 0) {
            tEnd = tStart + apiDurationMs / 1000;
          } else {
            tEnd = tStart;
          }
        }
        if (tEnd < tStart) tEnd = tStart;

        var spanS = clickTimes.length >= 2
          ? Math.max(0, clickTimes[clickTimes.length - 1] - clickTimes[0])
          : (tEnd > tStart ? (tEnd - tStart) : (apiDurationMs !== null && apiDurationMs > 0 ? apiDurationMs / 1000 : 0));

        var pCoda = firstNum(raw, ['p', 'p_coda', 'p_coda_start', 'max_p', 'confidence']);
        if (pCoda !== null) {
          pCoda = clamp(pCoda, 0, 1);
        } else {
          var maxCp = null;
          for (var cpi = 0; cpi < clickProbs.length; cpi++) {
            if (isFiniteNum(clickProbs[cpi]) && (maxCp === null || clickProbs[cpi] > maxCp)) {
              maxCp = clickProbs[cpi];
            }
          }
          pCoda = maxCp;
        }

        var explicitN = firstNum(raw, ['n_clicks', 'click_count']);
        var nClicks = explicitN !== null && explicitN >= 0
          ? Math.round(explicitN)
          : (clickTimes.length > 0 ? clickTimes.length : (icisS.length > 0 ? icisS.length + 1 : 0));

        var apiRhythm = firstStr(raw, ['rhythm_code', 'rhythm_pattern', 'rhythm_type', 'pattern', 'label']);
        var rhythmInfo = classifyRhythm(icisS);
        var cluster = firstStr(raw, ['whale_id', 'cluster_id', 'cluster', 'speaker_id']);
        var apiId = firstStr(raw, ['id']);
        var rawMultiHint = Boolean(raw.multi_whale_hint || data.multi_whale_hint || (apiRhythm !== null && /multi[-\s]?whale/i.test(apiRhythm)));

        extraTimes.push(tStart, tEnd);

        codas.push({
          id: apiId !== null ? apiId : ('api-' + (codas.length + 1)),
          source: 'api',
          anchor_t: tStart,
          t_start: tStart,
          t_end: tEnd,
          duration_s: spanS,
          p_coda: pCoda,
          n_clicks: nClicks,
          click_times_s: clickTimes,
          click_probs: clickProbs,
          clicks_reconstructed: clicksReconstructed,
          icis_s: icisS,
          mean_ici_s: meanOf(icisS),
          median_ici_s: medianOf(icisS),
          rhythm_code: apiRhythm !== null ? apiRhythm : rhythmInfo.code,
          rhythm_source: apiRhythm !== null ? 'api' : 'derived',
          rhythm_info: rhythmInfo,
          cluster: cluster,
          multi_whale_hint: rawMultiHint
        });
      }

      codas.sort(function (a, b) { return a.t_start - b.t_start; });
      return finalizeClusterColors(codas, data);
    }

    // Path B: Legacy v1 API (`data.coda_starts` + `data.clicks`)
    if (Array.isArray(data.coda_starts) && data.coda_starts.length > 0) {
      var starts = [];
      for (var sIdx = 0; sIdx < data.coda_starts.length; sIdx++) {
        var stObj = data.coda_starts[sIdx];
        var stT = null;
        var stP = null;
        if (typeof stObj === 'number' && isFinite(stObj)) {
          stT = stObj;
        } else if (stObj && typeof stObj === 'object') {
          stT = firstNum(stObj, ['t', 't_start', 'start_s', 'time_s']);
          stP = firstNum(stObj, ['p', 'p_coda', 'max_p', 'prob']);
        }
        if (stT !== null && stT >= 0) {
          starts.push({
            t: stT,
            p: stP !== null ? clamp(stP, 0, 1) : null,
            cluster: (stObj && typeof stObj === 'object') ? firstStr(stObj, ['whale_id', 'cluster_id', 'cluster', 'speaker_id']) : null
          });
          extraTimes.push(stT);
        }
      }

      starts.sort(function (a, b) { return a.t - b.t; });
      var durationS = inferDurationS(data, extraTimes);
      var clickCursor = 0;

      for (var j = 0; j < starts.length; j++) {
        var st = starts[j];
        var winStart = Math.max(0, st.t - 0.03);
        var nextStart = (j + 1 < starts.length) ? starts[j + 1].t : Infinity;
        var rawUpper = Math.min(nextStart - 0.02, st.t + 1.85, durationS);
        var winEnd = rawUpper >= winStart ? rawUpper : Math.min(durationS, Math.max(winStart, nextStart - 0.005));

        // Advance cursor deterministically so adjacent codas never double-claim a pick
        while (clickCursor < windowClicks.length && windowClicks[clickCursor].t < winStart) {
          clickCursor += 1;
        }

        var selected = [];
        var scan = clickCursor;
        while (scan < windowClicks.length && windowClicks[scan].t <= winEnd) {
          var cand = windowClicks[scan];
          if (selected.length >= 3 && (cand.t - selected[selected.length - 1].t) > 0.85) {
            break;
          }
          selected.push(cand);
          scan += 1;
        }
        clickCursor = scan;

        var cTimes = [];
        var cProbs = [];
        for (var sc = 0; sc < selected.length; sc++) {
          cTimes.push(selected[sc].t);
          cProbs.push(selected[sc].p);
        }

        var dIcis = buildIcisFromTimes(cTimes);
        var dStart = cTimes.length > 0 ? cTimes[0] : st.t;
        var dEnd = cTimes.length > 0 ? cTimes[cTimes.length - 1] : st.t;
        var dSpan = cTimes.length >= 2 ? Math.max(0, dEnd - dStart) : 0;
        var dRhythm = classifyRhythm(dIcis);
        if (cTimes.length === 0) {
          dRhythm = {
            code: 'No picks',
            label: 'No picks',
            category: 'empty',
            detail: 'No picked clicks fell inside the association window around this coda_start.',
            groups: null,
            median_s: null,
            mean_s: null,
            cv: null,
            trend: 'none',
            derived: true
          };
        }

        var dPeakP = st.p;
        if (dPeakP === null) {
          for (var dp = 0; dp < cProbs.length; dp++) {
            if (isFiniteNum(cProbs[dp]) && (dPeakP === null || cProbs[dp] > dPeakP)) {
              dPeakP = cProbs[dp];
            }
          }
        }

        codas.push({
          id: 'derived-' + (j + 1),
          source: 'derived',
          anchor_t: st.t,
          t_start: dStart,
          t_end: dEnd,
          duration_s: dSpan,
          p_coda: dPeakP,
          n_clicks: cTimes.length,
          click_times_s: cTimes,
          click_probs: cProbs,
          clicks_reconstructed: false,
          icis_s: dIcis,
          mean_ici_s: meanOf(dIcis),
          median_ici_s: medianOf(dIcis),
          rhythm_code: dRhythm.code,
          rhythm_source: 'derived',
          rhythm_info: dRhythm,
          cluster: st.cluster,
          multi_whale_hint: Boolean(data.multi_whale_hint)
        });
      }

      return finalizeClusterColors(codas, data);
    }

    return [];
  }

  /* --------------------------------------------------------------------------
   * Internal State Sync Helpers (zero rebuild at 60fps)
   * ------------------------------------------------------------------------ */

  function syncCardClasses() {
    for (var i = 0; i < state.cards.length; i++) {
      var entry = state.cards[i];
      if (!entry || !entry.card) continue;
      entry.card.classList.toggle('is-active', i === state.activeIdx);
      entry.card.classList.toggle('is-looping', i === state.loopingIdx);
      entry.card.classList.toggle('is-hovered', i === state.hoveredIdx);
      if (entry.loopBtn) {
        var looping = i === state.loopingIdx;
        entry.loopBtn.classList.toggle('is-looping', looping);
        entry.loopBtn.setAttribute('aria-pressed', looping ? 'true' : 'false');
        entry.loopBtn.textContent = looping ? 'Looping' : 'Loop';
      }
    }
  }

  function syncTimelineClassesAndLoopBand() {
    var tl = state.timeline;
    if (!tl) return;
    for (var i = 0; i < tl.capsules.length; i++) {
      var cap = tl.capsules[i];
      if (!cap || !cap.group) continue;
      cap.group.classList.toggle('is-active', i === state.activeIdx);
      cap.group.classList.toggle('is-looping', i === state.loopingIdx);
      cap.group.classList.toggle('is-hovered', i === state.hoveredIdx);
    }
    if (tl.loopBand) {
      if (state.loopingIdx >= 0 && state.loopingIdx < state.lastCodas.length) {
        var coda = state.lastCodas[state.loopingIdx];
        var range = getLoopRange(coda, tl.durationS);
        if (range) {
          var x0 = tl.timeToX(range.start_s);
          var x1 = tl.timeToX(range.end_s);
          tl.loopBand.setAttribute('x', x0.toFixed(1));
          tl.loopBand.setAttribute('width', Math.max(2, x1 - x0).toFixed(1));
          tl.loopBand.setAttribute('fill', coda.color_soft || NEUTRAL_CLUSTER.soft);
          tl.loopBand.setAttribute('stroke', coda.color_border || NEUTRAL_CLUSTER.border);
          tl.loopBand.style.display = '';
          return;
        }
      }
      tl.loopBand.style.display = 'none';
    }
  }

  function setActiveCoda(idx) {
    state.activeIdx = (typeof idx === 'number' && isFinite(idx) && idx >= 0) ? Math.floor(idx) : -1;
    syncCardClasses();
    syncTimelineClassesAndLoopBand();
  }

  function setLoopingCoda(idx) {
    state.loopingIdx = (typeof idx === 'number' && isFinite(idx) && idx >= 0) ? Math.floor(idx) : -1;
    syncCardClasses();
    syncTimelineClassesAndLoopBand();
  }

  function setHoveredCoda(idx) {
    state.hoveredIdx = (typeof idx === 'number' && isFinite(idx) && idx >= 0) ? Math.floor(idx) : -1;
    syncCardClasses();
    syncTimelineClassesAndLoopBand();
  }

  function updatePlayhead(tS) {
    var hasTime = isFiniteNum(tS) && tS >= 0;
    state.playheadT = hasTime ? tS : null;

    // 1. Move timeline SVG playhead without rebuilding DOM
    var tl = state.timeline;
    if (tl && tl.playheadGroup) {
      if (!hasTime) {
        if (tl.playheadVisible) {
          tl.playheadGroup.style.display = 'none';
          tl.playheadVisible = false;
        }
      } else {
        var clampedT = clamp(tS, 0, tl.durationS);
        var px = tl.timeToX(clampedT);
        if (!tl.playheadVisible) {
          tl.playheadGroup.style.display = '';
          tl.playheadVisible = true;
        }
        tl.playheadLine.setAttribute('x1', px.toFixed(1));
        tl.playheadLine.setAttribute('x2', px.toFixed(1));
        tl.playheadDot.setAttribute('cx', px.toFixed(1));
      }

      for (var ti = 0; ti < tl.capsules.length; ti++) {
        var cap = tl.capsules[ti];
        var capPlaying = hasTime && tS >= (cap.coda.t_start - 0.04) && tS <= (Math.max(cap.coda.t_end, cap.coda.t_start + 0.08) + 0.08);
        if (capPlaying !== cap.isPlaying) {
          cap.isPlaying = capPlaying;
          cap.group.classList.toggle('is-playing', capPlaying);
        }
      }
    }

    // 2. Sync coda card highlights, sweep bar, and individual click bars
    for (var ci = 0; ci < state.cards.length; ci++) {
      var entry = state.cards[ci];
      if (!entry) continue;
      var coda = entry.coda;
      var playEnd = Math.max(coda.t_end, coda.t_start + 0.08);
      var isPlaying = hasTime && tS >= (coda.t_start - 0.04) && tS <= (playEnd + 0.08);
      if (isPlaying !== entry.isPlaying) {
        entry.isPlaying = isPlaying;
        entry.card.classList.toggle('is-playing', isPlaying);
      }

      // Sweep cursor inside barcode SVG
      var inSweep = hasTime && tS >= (coda.t_start - 0.12) && tS <= (playEnd + 0.18);
      if (entry.sweepGroup) {
        if (!inSweep) {
          if (entry.sweepVisible) {
            entry.sweepGroup.style.display = 'none';
            entry.sweepVisible = false;
          }
        } else {
          if (!entry.sweepVisible) {
            entry.sweepGroup.style.display = '';
            entry.sweepVisible = true;
          }
          var sx = entry.timeToX(tS);
          entry.sweepLine.setAttribute('x1', sx.toFixed(1));
          entry.sweepLine.setAttribute('x2', sx.toFixed(1));
          entry.sweepWash.setAttribute('x', Math.max(entry.padX, sx - 12).toFixed(1));
          entry.sweepWash.setAttribute('width', Math.min(14, Math.max(0, sx - entry.padX)).toFixed(1));
        }
      }

      // Individual click bars
      if (entry.clickNodes.length > 0 && (inSweep || entry.hadActiveClicks)) {
        var anyActive = false;
        for (var ki = 0; ki < entry.clickNodes.length; ki++) {
          var cn = entry.clickNodes[ki];
          var passed = hasTime && inSweep && tS >= (cn.t - 0.01);
          var fired = hasTime && inSweep && tS >= (cn.t - 0.045) && tS <= (cn.t + 0.095);
          if (passed !== cn.passed) {
            cn.passed = passed;
            cn.group.classList.toggle('is-passed', passed);
          }
          if (fired !== cn.fired) {
            cn.fired = fired;
            cn.group.classList.toggle('is-fired', fired);
          }
          if (passed || fired) anyActive = true;
        }
        entry.hadActiveClicks = anyActive;
      }
    }
  }

  /* --------------------------------------------------------------------------
   * Interactive Full-Window SVG Acoustic Timeline
   * ------------------------------------------------------------------------ */

  function chooseTickStep(durationS) {
    var targets = [0.2, 0.5, 1, 2, 5, 10, 15, 30, 60];
    for (var i = 0; i < targets.length; i++) {
      if ((durationS / targets[i]) <= 8.5) {
        return targets[i];
      }
    }
    return Math.ceil(durationS / 8);
  }

  function disconnectTimelineObserver() {
    if (state.timeline && state.timeline.resizeObserver) {
      try {
        state.timeline.resizeObserver.disconnect();
      } catch (e) {
        // Ignore observer cleanup errors
      }
    }
  }

  function buildTimelineSvg(width, durationS, clicks, codas, callbacks, capsuleOut) {
    var height = 76;
    var padL = 14;
    var padR = 14;
    var innerW = Math.max(80, width - padL - padR);
    var railY = 56;
    var capCenterY = 30;
    var capH = 18;

    function timeToX(t) {
      return padL + (clamp(t, 0, durationS) / durationS) * innerW;
    }

    var svg = svgEl('svg', {
      'class': 'ph-tl-svg',
      viewBox: '0 0 ' + width + ' ' + height,
      role: 'group',
      'aria-label': 'Interactive acoustic timeline covering 0 to ' + durationS.toFixed(1) + ' seconds'
    });

    // Subtle track rails
    svg.appendChild(svgEl('line', {
      x1: padL, y1: railY, x2: width - padR, y2: railY,
      stroke: 'rgba(125, 211, 252, 0.16)', 'stroke-width': 1
    }));
    svg.appendChild(svgEl('line', {
      x1: padL, y1: capCenterY, x2: width - padR, y2: capCenterY,
      stroke: 'rgba(125, 211, 252, 0.08)', 'stroke-width': 1, 'stroke-dasharray': '3 4'
    }));

    // Time grid ticks + labels
    var step = chooseTickStep(durationS);
    var ticksGroup = svgEl('g', { 'class': 'ph-tl-ticks' });
    for (var tickT = 0; tickT <= durationS + 1e-6; tickT += step) {
      var tx = timeToX(tickT);
      ticksGroup.appendChild(svgEl('line', {
        x1: tx.toFixed(1), y1: 8, x2: tx.toFixed(1), y2: railY + 3,
        stroke: 'rgba(125, 211, 252, 0.06)', 'stroke-width': 1
      }));
      var anchor = tickT === 0 ? 'start' : (Math.abs(tickT - durationS) < 0.01 ? 'end' : 'middle');
      var label = svgEl('text', {
        x: tx.toFixed(1), y: 70,
        'text-anchor': anchor,
        fill: '#6c8ea0',
        'font-size': 10,
        'font-family': 'ui-monospace, SFMono-Regular, Menlo, monospace'
      });
      label.textContent = (step < 1 ? tickT.toFixed(1) : Math.round(tickT)) + 's';
      ticksGroup.appendChild(label);
    }
    svg.appendChild(ticksGroup);

    // Loop range highlight band (positioned dynamically)
    var loopBand = svgEl('rect', {
      'class': 'ph-tl-loop-band',
      x: 0, y: 12, width: 0, height: railY - 12,
      rx: 6, ry: 6,
      fill: NEUTRAL_CLUSTER.soft,
      stroke: NEUTRAL_CLUSTER.border,
      'stroke-width': 1,
      'stroke-dasharray': '4 3',
      style: 'display:none;'
    });
    svg.appendChild(loopBand);

    // Background click density ticks across bottom rail
    var ticksLayer = svgEl('g', { 'class': 'ph-tl-clicks', 'pointer-events': 'none' });
    for (var k = 0; k < clicks.length; k++) {
      var ck = clicks[k];
      if (ck.t < 0 || ck.t > durationS) continue;
      var cx = timeToX(ck.t);
      var ch = ck.p !== null ? (4 + ck.p * 8) : 7;
      ticksLayer.appendChild(svgEl('line', {
        x1: cx.toFixed(1),
        y1: (railY - ch).toFixed(1),
        x2: cx.toFixed(1),
        y2: railY,
        stroke: 'rgba(148, 210, 232, ' + (ck.p !== null ? (0.18 + ck.p * 0.28).toFixed(2) : '0.26') + ')',
        'stroke-width': 1.2
      }));
    }
    svg.appendChild(ticksLayer);

    // Glowing capsule bars for every coda span
    var codasLayer = svgEl('g', { 'class': 'ph-tl-codas' });
    for (var i = 0; i < codas.length; i++) {
      (function (idx, coda) {
        var x0 = timeToX(coda.t_start);
        var x1 = timeToX(coda.t_end);
        var w = Math.max(10, x1 - x0);
        if (x0 + w > width - padR) {
          x0 = Math.max(padL, (width - padR) - w);
        }
        var y0 = capCenterY - capH * 0.5;

        // Slight vertical stagger only if overlapping previous capsule in multi-whale views
        var rowOffset = 0;
        if (idx > 0 && codas[idx - 1].t_end > coda.t_start + 0.01) {
          rowOffset = (idx % 2 === 1) ? -5 : 5;
        }
        var cy = y0 + rowOffset;

        var g = svgEl('g', {
          'class': 'ph-tl-coda',
          role: 'button',
          tabindex: 0,
          'data-coda-idx': idx,
          'aria-label': 'Coda ' + (idx + 1) + ', ' + formatSec(coda.t_start, true) +
            ', ' + coda.n_clicks + ' clicks, rhythm ' + coda.rhythm_code +
            (coda.source === 'api' ? ', API decoded' : ', derived from picks')
        });

        var titleParts = [
          'Coda #' + (idx + 1) + ' (' + coda.rhythm_code + ')',
          formatSec(coda.t_start, true) + ' → ' + formatSec(coda.t_end, true),
          coda.n_clicks + (coda.n_clicks === 1 ? ' click' : ' clicks'),
          coda.source === 'api' ? 'API decoded' : 'derived from picks'
        ];
        if (coda.cluster !== null) {
          titleParts.push(formatClusterLabel(coda.cluster) + ' (no identity implied)');
        }
        addSvgTitle(g, titleParts.join(' · '));

        // Soft phosphor halo
        g.appendChild(svgEl('rect', {
          'class': 'ph-tl-halo',
          x: (x0 - 2).toFixed(1),
          y: (cy - 2).toFixed(1),
          width: (w + 4).toFixed(1),
          height: (capH + 4).toFixed(1),
          rx: (capH + 4) * 0.5,
          ry: (capH + 4) * 0.5,
          fill: coda.color_glow,
          opacity: 0.24
        }));

        // Main capsule bar
        g.appendChild(svgEl('rect', {
          'class': 'ph-tl-cap',
          x: x0.toFixed(1),
          y: cy.toFixed(1),
          width: w.toFixed(1),
          height: capH,
          rx: capH * 0.5,
          ry: capH * 0.5,
          fill: coda.color_soft,
          stroke: coda.color,
          'stroke-width': 1.25,
          'stroke-dasharray': coda.source === 'derived' ? '4 2' : null
        }));

        // Selection ring
        g.appendChild(svgEl('rect', {
          'class': 'ph-tl-coda-ring',
          x: (x0 - 3).toFixed(1),
          y: (cy - 3).toFixed(1),
          width: (w + 6).toFixed(1),
          height: (capH + 6).toFixed(1),
          rx: (capH + 6) * 0.5,
          ry: (capH + 6) * 0.5,
          stroke: '#e0f2fe',
          'stroke-width': 1.25
        }));

        // Tiny internal click tick notches inside capsule
        for (var kc = 0; kc < coda.click_times_s.length; kc++) {
          var kx = timeToX(coda.click_times_s[kc]);
          if (kx >= x0 + 2 && kx <= x0 + w - 2) {
            g.appendChild(svgEl('line', {
              x1: kx.toFixed(1), y1: (cy + 4).toFixed(1),
              x2: kx.toFixed(1), y2: (cy + capH - 4).toFixed(1),
              stroke: coda.color,
              'stroke-width': coda.click_times_s.length > 20 ? 0.9 : 1.5,
              'stroke-linecap': 'round',
              opacity: 0.9
            }));
          }
        }

        // Index label inside wide capsule
        if (w >= 26) {
          var lbl = svgEl('text', {
            x: (x0 + 7).toFixed(1),
            y: (cy - 4).toFixed(1),
            fill: coda.color,
            'font-size': 9.5,
            'font-weight': 700,
            'font-family': 'ui-monospace, SFMono-Regular, Menlo, monospace',
            opacity: 0.9
          });
          lbl.textContent = '#' + (idx + 1);
          g.appendChild(lbl);
        }

        g.addEventListener('click', function (ev) {
          ev.stopPropagation();
          setActiveCoda(idx);
          if (callbacks && typeof callbacks.onSelectCoda === 'function') {
            callbacks.onSelectCoda(coda, idx);
          }
        });

        g.addEventListener('dblclick', function (ev) {
          ev.stopPropagation();
          var range = getLoopRange(coda, durationS);
          setActiveCoda(idx);
          setLoopingCoda(idx);
          if (range && callbacks && typeof callbacks.onLoopCoda === 'function') {
            callbacks.onLoopCoda({
              start_s: range.start_s,
              end_s: range.end_s,
              index: idx,
              coda: coda
            });
          }
        });

        g.addEventListener('mouseenter', function () {
          setHoveredCoda(idx);
          if (callbacks && typeof callbacks.onHoverCoda === 'function') {
            callbacks.onHoverCoda(coda, idx);
          }
        });

        g.addEventListener('mouseleave', function () {
          if (state.hoveredIdx === idx) setHoveredCoda(-1);
          if (callbacks && typeof callbacks.onHoverCoda === 'function') {
            callbacks.onHoverCoda(null, idx);
          }
        });

        g.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            setActiveCoda(idx);
            if (callbacks && typeof callbacks.onSelectCoda === 'function') {
              callbacks.onSelectCoda(coda, idx);
            }
          } else if (ev.key === 'l' || ev.key === 'L') {
            ev.preventDefault();
            var range = getLoopRange(coda, durationS);
            setActiveCoda(idx);
            setLoopingCoda(idx);
            if (range && callbacks && typeof callbacks.onLoopCoda === 'function') {
              callbacks.onLoopCoda({
                start_s: range.start_s,
                end_s: range.end_s,
                index: idx,
                coda: coda
              });
            }
          }
        });

        codasLayer.appendChild(g);
        capsuleOut.push({ group: g, coda: coda, idx: idx, isPlaying: false });
      }(i, codas[i]));
    }
    svg.appendChild(codasLayer);

    // Animated playhead line (updated smoothly via attribute mutation)
    var playheadGroup = svgEl('g', {
      'class': 'ph-tl-playhead-group',
      style: 'display:none;'
    });
    var playheadLine = svgEl('line', {
      x1: padL, y1: 4, x2: padL, y2: railY + 2,
      stroke: '#e0f2fe',
      'stroke-width': 1.75,
      'stroke-linecap': 'round'
    });
    var playheadDot = svgEl('circle', {
      cx: padL, cy: 6, r: 3.2,
      fill: '#38bdf8',
      stroke: '#e0f2fe',
      'stroke-width': 1
    });
    playheadGroup.appendChild(playheadLine);
    playheadGroup.appendChild(playheadDot);
    svg.appendChild(playheadGroup);

    // Optional seek on clicking empty track background
    svg.addEventListener('click', function (ev) {
      if (!callbacks || typeof callbacks.onSeek !== 'function') return;
      var rect = svg.getBoundingClientRect ? svg.getBoundingClientRect() : null;
      if (!rect || rect.width <= 0) return;
      var relX = ((ev.clientX - rect.left) / rect.width) * width;
      var t = clamp(((relX - padL) / innerW) * durationS, 0, durationS);
      callbacks.onSeek(t);
    });

    return {
      svg: svg,
      loopBand: loopBand,
      playheadGroup: playheadGroup,
      playheadLine: playheadLine,
      playheadDot: playheadDot,
      playheadVisible: false,
      timeToX: timeToX
    };
  }

  function renderTimeline(containerEl, codas, data, callbacks) {
    ensureStyles();
    disconnectTimelineObserver();
    if (!containerEl) return null;

    clearEl(containerEl);
    var safeCodas = Array.isArray(codas) ? codas : [];
    var safeData = data && typeof data === 'object' ? data : {};
    var clicks = normalizeClicksList(safeData.clicks);
    var extraTimes = [];
    for (var i = 0; i < safeCodas.length; i++) {
      extraTimes.push(safeCodas[i].t_end, safeCodas[i].t_start);
    }
    for (var j = 0; j < clicks.length; j++) {
      extraTimes.push(clicks[j].t);
    }
    var durationS = inferDurationS(safeData, extraTimes);

    state.lastCodas = safeCodas;
    state.lastDurationS = durationS;

    var wrap = el('div', 'ph-tl-wrap');
    var head = el('div', 'ph-tl-head');
    var titleGrp = el('div', 'ph-tl-title-group');
    titleGrp.appendChild(el('span', 'ph-tl-title', 'Acoustic Timeline'));
    titleGrp.appendChild(el('span', 'ph-tl-meta',
      '0.0s–' + durationS.toFixed(1) + 's · ' +
      safeCodas.length + (safeCodas.length === 1 ? ' coda' : ' codas') + ' · ' +
      clicks.length + (clicks.length === 1 ? ' pick' : ' picks')
    ));
    head.appendChild(titleGrp);

    // Cluster legend (only show multi-cluster chips when backend supplies clusters)
    var legend = el('div', 'ph-tl-legend');
    var seenClusters = {};
    var clusterEntries = [];
    for (var ci = 0; ci < safeCodas.length; ci++) {
      var c = safeCodas[ci];
      if (c.multi_whale_active && c.cluster !== null && !seenClusters[c.cluster]) {
        seenClusters[c.cluster] = true;
        clusterEntries.push({ name: c.cluster, color: c.color });
      }
    }
    if (clusterEntries.length > 0) {
      for (var li = 0; li < clusterEntries.length; li++) {
        var chip = el('span', 'ph-tl-chip');
        chip.title = 'Backend-reported acoustic cluster label (does not confirm individual whale identity)';
        var dot = el('span', 'ph-tl-chip-dot');
        dot.style.background = clusterEntries[li].color;
        chip.appendChild(dot);
        chip.appendChild(document.createTextNode(formatClusterLabel(clusterEntries[li].name)));
        legend.appendChild(chip);
      }
    } else if (safeCodas.length > 0) {
      legend.appendChild(el('span', 'ph-tl-hint', 'Click capsule to jump · Double-click to loop'));
    }
    head.appendChild(legend);
    wrap.appendChild(head);

    var stage = el('div', 'ph-tl-stage');
    wrap.appendChild(stage);
    containerEl.appendChild(wrap);

    function mountSvg(measuredW) {
      var w = Math.max(320, Math.round(measuredW || 720));
      clearEl(stage);
      var capsules = [];
      var built = buildTimelineSvg(w, durationS, clicks, safeCodas, callbacks, capsules);
      stage.appendChild(built.svg);
      state.timeline = {
        container: containerEl,
        stage: stage,
        width: w,
        durationS: durationS,
        capsules: capsules,
        loopBand: built.loopBand,
        playheadGroup: built.playheadGroup,
        playheadLine: built.playheadLine,
        playheadDot: built.playheadDot,
        playheadVisible: false,
        timeToX: built.timeToX,
        resizeObserver: state.timeline ? state.timeline.resizeObserver : null
      };
      syncTimelineClassesAndLoopBand();
      if (state.playheadT !== null) {
        updatePlayhead(state.playheadT);
      }
    }

    var initialW = stage.clientWidth || containerEl.clientWidth || 720;
    mountSvg(initialW);

    if (typeof ResizeObserver === 'function') {
      var ro = new ResizeObserver(function (entries) {
        if (!entries || !entries.length) return;
        var nextW = Math.round(entries[0].contentRect.width || 0);
        if (nextW >= 240 && state.timeline && Math.abs(nextW - state.timeline.width) >= 18) {
          mountSvg(nextW);
        }
      });
      ro.observe(stage);
      if (state.timeline) {
        state.timeline.resizeObserver = ro;
      }
    }

    return wrap;
  }

  /* --------------------------------------------------------------------------
   * Signature SVG Coda DNA Rhythm Barcode
   * ------------------------------------------------------------------------ */

  function buildBarcodeSvg(coda) {
    var W = 360;
    var H = 96;
    var padX = 20;
    var innerW = W - padX * 2;
    var spineY = 66;
    var maxBarH = 44;
    var minBarH = 16;

    var times = coda.click_times_s || [];
    var probs = coda.click_probs || [];
    var n = times.length;
    var hasRange = n >= 2 && times[n - 1] > times[0];
    var t0 = hasRange ? times[0] : coda.t_start;
    var t1 = hasRange ? times[n - 1] : Math.max(coda.t_end, t0);
    var span = Math.max(0, t1 - t0);

    function timeToX(t) {
      if (n === 1) {
        return W * 0.5;
      }
      if (span <= 1e-6) {
        return W * 0.5;
      }
      return padX + (clamp(t, t0, t1) - t0) / span * innerW;
    }

    var svg = svgEl('svg', {
      'class': 'ph-dna-svg',
      viewBox: '0 0 ' + W + ' ' + H,
      role: 'img',
      'aria-label': 'Coda rhythm barcode: ' + coda.n_clicks + ' clicks, pattern ' + coda.rhythm_code
    });

    // Subtle quarter-span vertical guides
    for (var qi = 1; qi <= 3; qi++) {
      var gx = padX + innerW * (qi / 4);
      svg.appendChild(svgEl('line', {
        x1: gx.toFixed(1), y1: 12, x2: gx.toFixed(1), y2: spineY,
        stroke: 'rgba(125, 211, 252, 0.055)',
        'stroke-width': 1,
        'stroke-dasharray': '2 3'
      }));
    }

    // Horizontal spine axis
    svg.appendChild(svgEl('line', {
      x1: padX - 4, y1: spineY, x2: W - padX + 4, y2: spineY,
      stroke: n > 0 ? 'rgba(186, 230, 253, 0.30)' : 'rgba(186, 230, 253, 0.16)',
      'stroke-width': 1.25,
      'stroke-dasharray': n > 0 ? null : '4 4'
    }));

    // Subtle phosphor sweep synced to updatePlayhead(tS)
    var sweepGroup = svgEl('g', {
      'class': 'ph-dna-sweep',
      'pointer-events': 'none',
      style: 'display:none;'
    });
    var sweepWash = svgEl('rect', {
      x: padX, y: 10, width: 0, height: spineY - 10,
      fill: coda.color_soft,
      opacity: 0.65
    });
    var sweepLine = svgEl('line', {
      x1: padX, y1: 8, x2: padX, y2: spineY + 6,
      stroke: '#e0f2fe',
      'stroke-width': 1.5,
      opacity: 0.9
    });
    sweepGroup.appendChild(sweepWash);
    sweepGroup.appendChild(sweepLine);
    svg.appendChild(sweepGroup);

    var clickNodes = [];
    var skippedLabels = 0;
    var drawnLabels = 0;

    if (n === 0) {
      var emptyMsg = svgEl('text', {
        x: W * 0.5, y: spineY - 18,
        'text-anchor': 'middle',
        fill: '#6c8ea0',
        'font-size': 11,
        'font-family': 'ui-monospace, SFMono-Regular, Menlo, monospace'
      });
      emptyMsg.textContent = coda.duration_s > 0
        ? ('API span ' + formatMs(coda.duration_s) + ' (no click timestamps)')
        : 'No matched picks inside association window';
      svg.appendChild(emptyMsg);
    } else {
      // 1. ICI duration brackets & ms labels underneath spine axis
      if (n >= 2) {
        var lastRightX = -Infinity;
        var bracketY = spineY + 9;
        var fontSize = 9.5;
        for (var ii = 1; ii < n; ii++) {
          var dt = times[ii] - times[ii - 1];
          if (dt <= 0) continue;
          var xA = timeToX(times[ii - 1]);
          var xB = timeToX(times[ii]);
          var segW = xB - xA;
          var midX = (xA + xB) * 0.5;

          if (segW >= 5) {
            var pathD;
            if (segW >= 22) {
              var dip = Math.min(8, segW * 0.16);
              pathD = 'M ' + xA.toFixed(1) + ' ' + (spineY + 2) +
                ' L ' + xA.toFixed(1) + ' ' + (spineY + dip).toFixed(1) +
                ' L ' + xB.toFixed(1) + ' ' + (spineY + dip).toFixed(1) +
                ' L ' + xB.toFixed(1) + ' ' + (spineY + 2);
            } else {
              pathD = 'M ' + xA.toFixed(1) + ' ' + (spineY + 2) +
                ' Q ' + midX.toFixed(1) + ' ' + bracketY +
                ' ' + xB.toFixed(1) + ' ' + (spineY + 2);
            }
            svg.appendChild(svgEl('path', {
              d: pathD,
              fill: 'none',
              stroke: coda.color_border,
              'stroke-width': 1,
              opacity: 0.72
            }));
          }

          var lblText = Math.round(dt * 1000) + 'ms';
          var neededW = estimateSvgTextWidth(lblText, fontSize);
          var leftEdge = midX - neededW * 0.5;
          var rightEdge = midX + neededW * 0.5;
          if (segW >= neededW - 2 && leftEdge > (lastRightX + 4) && leftEdge >= 2 && rightEdge <= W - 2) {
            var iciTxt = svgEl('text', {
              x: midX.toFixed(1),
              y: spineY + 21,
              'text-anchor': 'middle',
              fill: '#99bdcd',
              'font-size': fontSize,
              'font-family': 'ui-monospace, SFMono-Regular, Menlo, monospace'
            });
            iciTxt.textContent = lblText;
            svg.appendChild(iciTxt);
            lastRightX = rightEdge;
            drawnLabels += 1;
          } else {
            skippedLabels += 1;
          }
        }
      }

      // 2. Proportional vertical pulse bars + glowing phosphor caps
      var barW = clamp((innerW / Math.max(1, n)) * 0.36, 1.6, 6.2);
      var showDots = barW >= 2.1 && n <= 42;
      var dotR = clamp(barW * 0.62, 2.2, 4.0);

      for (var ci = 0; ci < n; ci++) {
        var ct = times[ci];
        var cp = probs[ci];
        var bx = timeToX(ct);
        var hasConf = isFiniteNum(cp);
        var barH = hasConf ? (minBarH + clamp(cp, 0, 1) * (maxBarH - minBarH)) : 34;
        var by = spineY - barH;

        var cg = svgEl('g', { 'class': 'ph-dna-click' });
        var tip = 'Click ' + (ci + 1) + ' @ ' + formatSec(ct, true) +
          (hasConf ? (' · conf ' + formatProb(cp)) : ' · conf n/a');
        addSvgTitle(cg, tip);

        // Soft halo behind bar
        cg.appendChild(svgEl('rect', {
          'class': 'ph-dna-halo',
          x: (bx - barW * 0.95).toFixed(1),
          y: (by - 2).toFixed(1),
          width: (barW * 1.9).toFixed(1),
          height: (barH + 2).toFixed(1),
          rx: barW,
          fill: coda.color_glow,
          opacity: hasConf ? (0.16 + cp * 0.24).toFixed(2) : '0.22'
        }));

        // Main pulse bar with rounded phosphor cap
        cg.appendChild(svgEl('rect', {
          'class': 'ph-dna-bar',
          x: (bx - barW * 0.5).toFixed(1),
          y: by.toFixed(1),
          width: barW.toFixed(1),
          height: barH.toFixed(1),
          rx: barW * 0.5,
          fill: coda.color,
          opacity: hasConf ? (0.62 + cp * 0.34).toFixed(2) : '0.84'
        }));

        if (showDots) {
          cg.appendChild(svgEl('circle', {
            'class': 'ph-dna-dot',
            cx: bx.toFixed(1),
            cy: by.toFixed(1),
            r: dotR.toFixed(1),
            fill: '#ecfeff',
            stroke: coda.color,
            'stroke-width': 1.2,
            opacity: hasConf ? (0.72 + cp * 0.28).toFixed(2) : '0.86'
          }));
        }

        svg.appendChild(cg);
        clickNodes.push({ t: ct, group: cg, passed: false, fired: false });
      }

      // Endpoint span ticks
      var startTick = svgEl('text', {
        x: padX, y: 11,
        'text-anchor': 'start',
        fill: '#5d7e8f',
        'font-size': 8.5,
        'font-family': 'ui-monospace, SFMono-Regular, Menlo, monospace'
      });
      startTick.textContent = '0 ms';
      svg.appendChild(startTick);

      if (n >= 2 && span > 0) {
        var endTick = svgEl('text', {
          x: W - padX, y: 11,
          'text-anchor': 'end',
          fill: '#5d7e8f',
          'font-size': 8.5,
          'font-family': 'ui-monospace, SFMono-Regular, Menlo, monospace'
        });
        endTick.textContent = Math.round(span * 1000) + ' ms';
        svg.appendChild(endTick);
      }
    }

    return {
      svg: svg,
      sweepGroup: sweepGroup,
      sweepLine: sweepLine,
      sweepWash: sweepWash,
      clickNodes: clickNodes,
      padX: padX,
      timeToX: timeToX,
      skippedLabels: skippedLabels,
      drawnLabels: drawnLabels
    };
  }

  /* --------------------------------------------------------------------------
   * Clipboard Copy Utility
   * ------------------------------------------------------------------------ */

  function copyText(text, onDone) {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(function () {
        if (onDone) onDone(true);
      }, function () {
        fallbackCopy(text, onDone);
      });
      return;
    }
    fallbackCopy(text, onDone);
  }

  function fallbackCopy(text, onDone) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (onDone) onDone(Boolean(ok));
    } catch (e) {
      if (onDone) onDone(false);
    }
  }

  function buildCopyPayload(coda, idx) {
    var lines = [];
    lines.push('Coda #' + (idx + 1) + ' (' + (coda.source === 'api' ? 'API decoded' : 'derived from picks') + ')');
    lines.push('Start: ' + coda.t_start.toFixed(4) + ' s | End: ' + coda.t_end.toFixed(4) + ' s | Span: ' + Math.round(coda.duration_s * 1000) + ' ms');
    lines.push('Clicks: ' + coda.n_clicks + ' | Rhythm (' + (coda.rhythm_source === 'api' ? 'API pattern' : 'descriptive geometry') + '): ' + coda.rhythm_code);
    if (isFiniteNum(coda.p_coda)) {
      lines.push('Peak P(coda): ' + (coda.p_coda * 100).toFixed(1) + '%');
    }
    if (coda.cluster !== null) {
      lines.push('Cluster (no identity implied): ' + coda.cluster);
    }
    if (coda.click_times_s.length > 0) {
      lines.push('Click times (s): ' + coda.click_times_s.map(function (t) { return t.toFixed(4); }).join(', '));
    }
    if (coda.icis_s.length > 0) {
      lines.push('ICIs (ms): ' + coda.icis_s.map(function (d) { return Math.round(d * 1000); }).join(', '));
    }
    return lines.join('\n');
  }

  /* --------------------------------------------------------------------------
   * Empty State
   * ------------------------------------------------------------------------ */

  function renderEmptyState(containerEl, data) {
    var wrap = el('div', 'ph-dna-empty');
    wrap.setAttribute('role', 'status');

    var svg = svgEl('svg', {
      'class': 'ph-empty-rings',
      viewBox: '0 0 68 68',
      'aria-hidden': 'true'
    });
    svg.appendChild(svgEl('circle', { cx: 34, cy: 34, r: 29, fill: 'none', stroke: 'rgba(56, 189, 248, 0.14)', 'stroke-width': 1 }));
    svg.appendChild(svgEl('circle', { cx: 34, cy: 34, r: 20, fill: 'none', stroke: 'rgba(52, 211, 153, 0.22)', 'stroke-width': 1, 'stroke-dasharray': '3 4' }));
    svg.appendChild(svgEl('circle', { cx: 34, cy: 34, r: 10, fill: 'rgba(56, 189, 248, 0.08)', stroke: 'rgba(125, 211, 252, 0.35)', 'stroke-width': 1.2 }));
    svg.appendChild(svgEl('circle', { cx: 34, cy: 34, r: 2.5, fill: '#7dd3fc' }));
    wrap.appendChild(svg);

    wrap.appendChild(el('h3', 'ph-empty-title', 'No codas above threshold'));
    wrap.appendChild(el('p', 'ph-empty-sub',
      'No candidate coda sequences crossed the active detection threshold in this window. ' +
      'Sparse echolocation clicks or quiet ambient passages can still appear on the spectrogram.'
    ));

    var clicksCount = (data && Array.isArray(data.clicks)) ? data.clicks.length : 0;
    var maxP = firstNum(data, ['max_p_coda_present', 'max_p_coda', 'p_coda_max']);
    var thr = firstNum(data, ['coda_thr', 'coda_threshold', 'threshold', 'thr']);

    var stats = el('div', 'ph-empty-stats');
    var statClicks = el('span', 'ph-empty-stat');
    statClicks.appendChild(el('span', 'ph-empty-stat-k', 'Click picks'));
    statClicks.appendChild(el('span', null, String(clicksCount)));
    stats.appendChild(statClicks);

    var statMaxP = el('span', 'ph-empty-stat');
    statMaxP.appendChild(el('span', 'ph-empty-stat-k', 'Max P(coda)'));
    statMaxP.appendChild(el('span', null, maxP !== null ? formatProb(maxP) : '—'));
    stats.appendChild(statMaxP);

    var statThr = el('span', 'ph-empty-stat');
    statThr.appendChild(el('span', 'ph-empty-stat-k', 'Threshold'));
    statThr.appendChild(el('span', null, thr !== null ? formatThr(thr) : 'active'));
    stats.appendChild(statThr);

    wrap.appendChild(stats);
    wrap.appendChild(el('p', 'ph-empty-tip',
      'Try switching to a confirmed encounter moment or stepping +6s to inspect the next acoustic window.'
    ));

    containerEl.appendChild(wrap);
    return wrap;
  }

  /* --------------------------------------------------------------------------
   * Interactive Coda DNA Cards
   * ------------------------------------------------------------------------ */

  function renderCards(containerEl, codas, data, callbacks) {
    ensureStyles();
    if (!containerEl) return null;

    clearEl(containerEl);
    state.cards = [];

    var safeCodas = Array.isArray(codas) ? codas : [];
    var safeData = data && typeof data === 'object' ? data : {};
    var extraTimes = [];
    for (var ti = 0; ti < safeCodas.length; ti++) {
      extraTimes.push(safeCodas[ti].t_end, safeCodas[ti].t_start);
    }
    var durationS = inferDurationS(safeData, extraTimes);

    state.lastCodas = safeCodas;
    state.lastDurationS = durationS;

    if (safeCodas.length === 0) {
      return renderEmptyState(containerEl, safeData);
    }

    var grid = el('div', 'ph-dna-grid');

    for (var i = 0; i < safeCodas.length; i++) {
      (function (idx, coda) {
        var card = el('article', 'ph-coda-card');
        card.setAttribute('data-coda-idx', String(idx));
        card.setAttribute('data-coda-id', coda.id);
        card.style.setProperty('--ph-card-color', coda.color || NEUTRAL_CLUSTER.color);
        card.style.setProperty('--ph-card-glow', coda.color_glow || NEUTRAL_CLUSTER.glow);
        card.style.setProperty('--ph-card-soft', coda.color_soft || NEUTRAL_CLUSTER.soft);
        card.style.setProperty('--ph-card-border', coda.color_border || NEUTRAL_CLUSTER.border);

        // Header
        var head = el('div', 'ph-coda-head');
        var headLeft = el('div', 'ph-coda-head-left');
        var headRight = el('div', 'ph-coda-head-right');

        var numEl = el('span', 'ph-coda-num', 'Coda #' + (idx + 1));
        if (coda.id) {
          numEl.title = 'ID: ' + coda.id;
        }
        headLeft.appendChild(numEl);

        var clickBadgeText = coda.n_clicks === 0
          ? '0 picks'
          : (coda.n_clicks + (coda.n_clicks === 1 ? ' click' : ' clicks'));
        headLeft.appendChild(el('span', 'ph-badge', clickBadgeText));

        var rhythmBadge = el('span', 'ph-badge ph-badge-rhythm', coda.rhythm_code);
        rhythmBadge.title = coda.rhythm_source === 'api'
          ? 'Timing pattern reported by API (descriptive only, not a semantic label).'
          : ('Descriptive rhythm geometry computed client-side from ICIs (not a semantic label). ' + (coda.rhythm_info ? coda.rhythm_info.detail : ''));
        headLeft.appendChild(rhythmBadge);

        if (coda.cluster !== null) {
          var clusterBadge = el('span', 'ph-badge ph-badge-cluster', formatClusterLabel(coda.cluster));
          clusterBadge.title = 'Backend-supplied acoustic cluster label (does not confirm individual whale identity).';
          headRight.appendChild(clusterBadge);
        }

        var originBadge = el(
          'span',
          'ph-badge ' + (coda.source === 'api' ? 'ph-badge-origin-api' : 'ph-badge-origin-derived'),
          coda.source === 'api' ? 'API decoded' : 'derived from picks'
        );
        originBadge.title = coda.source === 'api'
          ? 'Coda bounds and timing supplied directly by the backend API.'
          : 'ICIs grouped client-side from coda_starts and nearby click picks (max 1.85s span, 0.85s gap cap after 3 clicks).';
        headRight.appendChild(originBadge);

        head.appendChild(headLeft);
        head.appendChild(headRight);
        card.appendChild(head);

        // Signature SVG Coda DNA Rhythm Barcode
        var well = el('div', 'ph-dna-well');
        var barcode = buildBarcodeSvg(coda);
        well.appendChild(barcode.svg);

        if (barcode.skippedLabels > 0 || coda.clicks_reconstructed) {
          var cap = el('div', 'ph-dna-caption');
          if (barcode.skippedLabels > 0) {
            cap.appendChild(el('span', null,
              coda.icis_s.length + ' intervals · median ' + formatMs(coda.median_ici_s) +
              ' (see Details for full sequence)'
            ));
          }
          if (coda.clicks_reconstructed) {
            cap.appendChild(el('span', null, 'click offsets from API ICIs'));
          }
          well.appendChild(cap);
        }
        card.appendChild(well);

        // Metadata row
        var meta = el('div', 'ph-coda-meta');
        var metaItems = [
          { k: 'Start', v: formatSec(coda.t_start, true) },
          { k: 'Span', v: coda.duration_s > 0 ? formatMs(coda.duration_s) : '—' },
          { k: 'Mean ICI', v: coda.mean_ici_s !== null ? formatMs(coda.mean_ici_s) : '—' },
          { k: 'Peak P(coda)', v: coda.p_coda !== null ? formatProb(coda.p_coda) : '—' }
        ];
        for (var mi = 0; mi < metaItems.length; mi++) {
          var cell = el('div', 'ph-meta-cell');
          cell.appendChild(el('span', 'ph-meta-label', metaItems[mi].k));
          cell.appendChild(el('span', 'ph-meta-value', metaItems[mi].v));
          meta.appendChild(cell);
        }
        card.appendChild(meta);

        // Actions row
        var actions = el('div', 'ph-coda-actions');
        var jumpBtn = el('button', 'ph-btn ph-btn-jump', 'Jump');
        jumpBtn.type = 'button';
        jumpBtn.addEventListener('click', function () {
          setActiveCoda(idx);
          if (callbacks && typeof callbacks.onSelectCoda === 'function') {
            callbacks.onSelectCoda(coda, idx);
          }
        });

        var loopBtn = el('button', 'ph-btn ph-btn-loop', 'Loop');
        loopBtn.type = 'button';
        loopBtn.setAttribute('aria-pressed', 'false');
        loopBtn.addEventListener('click', function () {
          if (state.loopingIdx === idx) {
            setLoopingCoda(-1);
            if (callbacks && typeof callbacks.onStopLoop === 'function') {
              callbacks.onStopLoop();
            } else if (callbacks && typeof callbacks.onLoopCoda === 'function') {
              callbacks.onLoopCoda(null);
            }
            return;
          }
          var range = getLoopRange(coda, durationS);
          setActiveCoda(idx);
          setLoopingCoda(idx);
          if (range && callbacks && typeof callbacks.onLoopCoda === 'function') {
            callbacks.onLoopCoda({
              start_s: range.start_s,
              end_s: range.end_s,
              index: idx,
              coda: coda
            });
          }
        });

        var detailsId = 'ph-coda-details-' + idx + '-' + String(coda.id).replace(/[^a-zA-Z0-9_-]/g, '');
        var detailsBtn = el('button', 'ph-btn ph-btn-details', 'Details');
        detailsBtn.type = 'button';
        detailsBtn.setAttribute('aria-expanded', 'false');
        detailsBtn.setAttribute('aria-controls', detailsId);

        actions.appendChild(jumpBtn);
        actions.appendChild(loopBtn);
        actions.appendChild(detailsBtn);
        card.appendChild(actions);

        // Collapsible exact sequence drawer
        var details = el('div', 'ph-coda-details');
        details.id = detailsId;
        details.hidden = true;

        var tsRow = el('div', 'ph-detail-row');
        tsRow.appendChild(el('span', 'ph-detail-label',
          coda.clicks_reconstructed ? 'Click offsets reconstructed from API ICIs (s)' : 'Click timestamps (s)'
        ));
        tsRow.appendChild(el('div', 'ph-detail-mono',
          coda.click_times_s.length > 0
            ? coda.click_times_s.map(function (t) { return t.toFixed(4); }).join(', ')
            : 'No individual click timestamps recorded.'
        ));
        details.appendChild(tsRow);

        var iciRow = el('div', 'ph-detail-row');
        iciRow.appendChild(el('span', 'ph-detail-label', 'ICI sequence (ms)'));
        iciRow.appendChild(el('div', 'ph-detail-mono',
          coda.icis_s.length > 0
            ? coda.icis_s.map(function (d) { return Math.round(d * 1000); }).join(' → ')
            : '—'
        ));
        details.appendChild(iciRow);

        var noteText = coda.rhythm_source === 'api'
          ? 'Pattern label reported by API (descriptive timing metadata, not a semantic label).'
          : ('Client-side descriptive rhythm geometry: ' + (coda.rhythm_info ? coda.rhythm_info.detail : coda.rhythm_code) + ' Not a semantic label.');
        if (coda.source === 'derived') {
          noteText += ' Grouped deterministically from coda_starts and nearby picks (window [-0.03s, +1.85s], capped at 0.85s gap after 3 clicks).';
        }
        details.appendChild(el('p', 'ph-detail-note', noteText));

        var foot = el('div', 'ph-detail-foot');
        var loopInfo = getLoopRange(coda, durationS);
        foot.appendChild(el('span', 'ph-tl-hint',
          loopInfo ? ('Loop pad: ' + formatSec(loopInfo.start_s, true) + ' → ' + formatSec(loopInfo.end_s, true)) : ''
        ));

        var copyBtn = el('button', 'ph-btn ph-btn-copy', 'Copy');
        copyBtn.type = 'button';
        var copyResetTimer = null;
        copyBtn.addEventListener('click', function () {
          var payload = buildCopyPayload(coda, idx);
          copyText(payload, function (ok) {
            copyBtn.textContent = ok ? 'Copied' : 'Copy failed';
            copyBtn.classList.toggle('is-copied', ok);
            if (copyResetTimer) clearTimeout(copyResetTimer);
            copyResetTimer = setTimeout(function () {
              copyBtn.textContent = 'Copy';
              copyBtn.classList.remove('is-copied');
            }, 1600);
          });
        });
        foot.appendChild(copyBtn);
        details.appendChild(foot);
        card.appendChild(details);

        detailsBtn.addEventListener('click', function () {
          var open = details.hidden;
          details.hidden = !open;
          detailsBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
          detailsBtn.textContent = open ? 'Hide details' : 'Details';
        });

        card.addEventListener('mouseenter', function () {
          setHoveredCoda(idx);
          if (callbacks && typeof callbacks.onHoverCoda === 'function') {
            callbacks.onHoverCoda(coda, idx);
          }
        });

        card.addEventListener('mouseleave', function () {
          if (state.hoveredIdx === idx) setHoveredCoda(-1);
          if (callbacks && typeof callbacks.onHoverCoda === 'function') {
            callbacks.onHoverCoda(null, idx);
          }
        });

        grid.appendChild(card);

        state.cards.push({
          card: card,
          coda: coda,
          idx: idx,
          loopBtn: loopBtn,
          sweepGroup: barcode.sweepGroup,
          sweepLine: barcode.sweepLine,
          sweepWash: barcode.sweepWash,
          sweepVisible: false,
          clickNodes: barcode.clickNodes,
          padX: barcode.padX,
          timeToX: barcode.timeToX,
          isPlaying: false,
          hadActiveClicks: false
        });
      }(i, safeCodas[i]));
    }

    containerEl.appendChild(grid);
    syncCardClasses();
    if (state.playheadT !== null) {
      updatePlayhead(state.playheadT);
    }
    return grid;
  }

  function destroy() {
    disconnectTimelineObserver();
    state.timeline = null;
    state.cards = [];
    state.playheadT = null;
  }

  /* --------------------------------------------------------------------------
   * Public Namespace
   * ------------------------------------------------------------------------ */

  root.WhaleUI = root.WhaleUI || {};
  root.WhaleUI.CodaDNA = {
    normalizeCodas: normalizeCodas,
    classifyRhythm: classifyRhythm,
    renderTimeline: renderTimeline,
    renderCards: renderCards,
    updatePlayhead: updatePlayhead,
    setActiveCoda: setActiveCoda,
    setLoopingCoda: setLoopingCoda,
    setHoveredCoda: setHoveredCoda,
    getLoopRange: getLoopRange,
    destroy: destroy,
    PALETTE: CLUSTER_PALETTE.slice()
  };
  root.WhaleUI.CodaCards = root.WhaleUI.CodaDNA;
}(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this)));
