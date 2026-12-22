"use strict";
/* A globe of where the recordings come from. Heat = hours heard, on a log scale. Plain canvas, no library. */
{
  const { $, el } = window.Page, canvas = $("globe"), g = canvas.getContext("2d"), heat = document.createElement("canvas"), hg = heat.getContext("2d"), tip = $("globe-tip"), list = $("globe-list"), R = Math.PI / 180, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const VIEW = { monterey: [-122, 34], west: [-122, 40], north: [-150, 60], east: [-76, 30], antarctica: [60, -72], islands: [-178, 14], next: [88, -62], live: [-125, 46] }, SIZE = 200, SPREAD = 2.4;
  let land = [], spots = [], lon = -122, lat = 30, goal = null, spin = !calm, seen = false, frame = 0, size = 0, dpr = 1, over = null, was = 0;
  const vec = (lo, la) => { const c = Math.cos(la * R); return [c * Math.sin(lo * R), Math.sin(la * R), c * Math.cos(lo * R)]; };
  function turn() { const a = Math.cos(lon * R), b = Math.sin(lon * R), c = Math.cos(lat * R), d = Math.sin(lat * R); return ([x, y, z]) => { const u = x * a - z * b, w = x * b + z * a; return [u, y * c - w * d, y * d + w * c]; }; }
  const RAMP = [[0, 38, 122, 124, 0], [.12, 38, 122, 124, .75], [.42, 118, 170, 96, .85], [.68, 255, 208, 46, .95], [1, 255, 250, 224, 1]], table = new Uint8ClampedArray(1024);
  for (let i = 0; i < 256; i++) { const v = i / 255; let k = 1; while (RAMP[k][0] < v) k++; const p = RAMP[k - 1], q = RAMP[k], f = (v - p[0]) / (q[0] - p[0]); for (let j = 0; j < 4; j++) table[i * 4 + j] = (p[j + 1] + (q[j + 1] - p[j + 1]) * f) * (j === 3 ? 255 : 1); }
  heat.width = heat.height = SIZE;
  function warm(T) {
    const img = hg.createImageData(SIZE, SIZE), near = spots.filter(s => s.heard).map(s => [...T(s.v), s.hours]).filter(p => p[2] > -.25), k = 1 / (2 * (SPREAD * R) ** 2);
    for (let j = 0, o = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++, o += 4) {
      const x = (i + .5) / SIZE * 2 - 1, y = 1 - (j + .5) / SIZE * 2, r = x * x + y * y; if (r > 1) continue; const z = Math.sqrt(1 - r); let sum = 0;
      for (const p of near) { const d = 2 - 2 * (x * p[0] + y * p[1] + z * p[2]); if (d < .06) sum += p[3] * Math.exp(-d * k); }
      const v = Math.min(255, Math.log10(1 + sum) / 5 * 255 | 0) * 4; if (v) { img.data[o] = table[v]; img.data[o + 1] = table[v + 1]; img.data[o + 2] = table[v + 2]; img.data[o + 3] = table[v + 3]; }
    }
    hg.putImageData(img, 0, 0);
  }
  function draw() {
    const w = canvas.width, c = w / 2, r = c * .94, T = turn(), X = p => c + p[0] * r, Y = p => c - p[1] * r;
    g.clearRect(0, 0, w, w); g.save(); g.beginPath(); g.arc(c, c, r, 0, 7); g.fillStyle = "#0b454e"; g.fill(); g.clip();
    g.fillStyle = "#2f666b"; g.beginPath();
    for (const ring of land) {
      let any = false; const pts = ring.map(v => { const p = T(v); if (p[2] > 0) any = true; else { const n = Math.hypot(p[0], p[1]) || 1; p[0] *= 1.02 / n; p[1] *= 1.02 / n; } return p; }); if (!any) continue;
      pts.forEach((p, i) => i ? g.lineTo(X(p), Y(p)) : g.moveTo(X(p), Y(p))); g.closePath();
    }
    g.fill("evenodd"); warm(T); g.imageSmoothingQuality = "high"; g.drawImage(heat, c - r, c - r, 2 * r, 2 * r); g.restore();
    for (const s of spots) {
      const p = T(s.v); s.at = p[2] > .05 ? [X(p) / dpr, Y(p) / dpr] : null; if (!s.at) continue; const x = X(p), y = Y(p);
      g.beginPath(); if (s.group === "next") { g.arc(x, y, 9 * dpr, 0, 7); g.lineWidth = 2 * dpr; g.strokeStyle = "#d6e9e4"; g.setLineDash([3 * dpr, 3 * dpr]); g.stroke(); g.setLineDash([]); }
      else { g.arc(x, y, (s === over ? 5 : 2) * dpr, 0, 7); g.fillStyle = s.group === "live" ? "#fff" : "#07343c"; g.fill(); if (s.group === "live") { g.beginPath(); g.arc(x, y, 6 * dpr, 0, 7); g.lineWidth = 1.5 * dpr; g.strokeStyle = "#fff"; g.stroke(); } }
    }
  }
  const hours = h => h >= 1000 ? (Math.round(h / 100) * 100).toLocaleString("en-US") : h >= 10 ? String(Math.round(h)) : h.toFixed(1);
  function label() {
    if (!over?.at) { tip.hidden = true; return; }
    tip.replaceChildren(el("b", over.name), el("span", over.group === "live" ? "Live, checked every hour" : over.group === "next" ? `About ${hours(over.hours)} hours we can use but haven’t heard yet` : `${hours(over.hours)} hours heard`)); if (over.rough) tip.append(el("span", "Position is approximate"));
    tip.hidden = false; tip.style.left = Math.max(90, Math.min(size - 90, over.at[0])) + "px"; tip.style.top = over.at[1] + "px";
  }
  function step(t) {
    frame = 0; const dt = Math.min(50, t - was || 16); was = t;
    if (goal) { const a = ((goal[0] - lon + 540) % 360) - 180, b = goal[1] - lat, k = calm ? 1 : 1 - Math.exp(-dt / 160); lon += a * k; lat += b * k; if (Math.abs(a) + Math.abs(b) < .2) goal = null; }
    else if (spin) lon -= dt * .006;
    draw(); label(); if (seen && (goal || spin)) ask();
  }
  function ask() { if (!frame) frame = requestAnimationFrame(step); }
  function fit() { size = canvas.clientWidth; dpr = Math.min(2, devicePixelRatio || 1); const w = Math.round(size * dpr); if (w && canvas.width !== w) { canvas.width = canvas.height = w; ask(); } }
  function pick(e) { const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let best = null, far = 22; for (const s of spots) if (s.at) { const d = Math.hypot(s.at[0] - x, s.at[1] - y); if (d < far) { far = d; best = s; } } return best; }
  let held = null;
  canvas.onpointerdown = e => { held = [e.clientX, e.clientY, lon, lat]; spin = false; goal = null; canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = e => { if (held) { const k = 150 / size; lon = held[2] - (e.clientX - held[0]) * k; lat = Math.max(-90, Math.min(90, held[3] + (e.clientY - held[1]) * k)); over = null; ask(); } else { const s = pick(e); if (s !== over) { over = s; if (s) spin = false; ask(); } } };
  canvas.onpointerup = e => { if (held && Math.hypot(e.clientX - held[0], e.clientY - held[1]) < 6) { over = pick(e); ask(); } held = null; }; canvas.onpointercancel = () => { held = null; };
  canvas.onkeydown = e => { const d = { ArrowLeft: [-15, 0], ArrowRight: [15, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] }[e.key]; if (!d) return; e.preventDefault(); spin = false; const [a, b] = goal || [lon, lat]; goal = [a + d[0], Math.max(-90, Math.min(90, b + d[1]))]; ask(); };
  list.onclick = e => { const b = e.target.closest("button"); if (!b) return; for (const o of list.querySelectorAll("button")) o.setAttribute("aria-pressed", o === b); spin = false; over = null; goal = VIEW[b.dataset.v]; ask(); };
  new IntersectionObserver(es => { const on = es[es.length - 1].isIntersecting; if (on && !land.length) load(); seen = on; if (on) ask(); }, { rootMargin: "200px" }).observe(canvas);
  let asked = false;
  async function load() {
    if (asked) return; asked = true;
    try { const d = await (await fetch("assets/globe/globe.json")).json(); land = d.land.map(r => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(vec(r[i], r[i + 1])); return o; });
      spots = d.stations.map(([group, name, la, lo, h]) => ({ group, name: name.replace(" ~", ""), rough: name.endsWith("~"), v: vec(lo, la), hours: h, heard: group !== "next" && h > 0 })); canvas.dataset.ready = "1"; fit(); ask(); } catch { asked = false; }
  }
  const link = (t, h) => { const a = el("a", t); a.href = h; return a; }, li = el("li");
  li.append(el("b", "The globe. "), "Recordings from ", link("MBARI", "https://docs.mbari.org/pacific-sound/"), ", ", link("NOAA", "https://www.ncei.noaa.gov/products/passive-acoustic-data"), " and the ", link("Antarctic blue and fin whale library", "https://doi.org/10.5281/zenodo.18832958"), ". Next: the ", link("Australian Antarctic Data Centre", "https://doi.org/10.26179/fhsv-ft93"), ". Coastline: Natural Earth. Antarctic and Pacific island positions are approximate."); $("credits").append(li);
  addEventListener("resize", fit); fit();
}
