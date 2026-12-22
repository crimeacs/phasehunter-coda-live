/* Which way each click came from, seen from above. Directions only: nothing here knows how far away a click was.
   Every mark is [seconds, x, up, z, run]. Runs 0 to 3 are steady beats from one side; -1 came on its own. */
window.Clicks = (() => {
"use strict";
const LENGTH = 6, LEAD = .32, BUOY = "255,208,46", FOAM = "214,233,228", calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
/* The four microphones: three in a triangle, one above the middle. Drawn far bigger than they are. */
const MICS = [[0, .943], [.816, -.471], [-.816, -.471], [0, 0]].map(([x, z]) => [x * .13, z * .13]);
let canvas, pen, box, list = [], runs = [], clock = -1, solo = null, over = null, queued = false, on = {}, wedges = [];
const ask = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
const deg = v => v * Math.PI / 180;
function layout() {                                                       // biggest circle clear of the heading, with room for labels
  const W = canvas.clientWidth, H = canvas.clientHeight, wide = W > 820, left = wide ? Math.max(530, W * .36) : 12, room = wide ? 96 : 74;
  const R = Math.min((W - left - room - 12) / 2, (H - (wide ? 72 : 56)) / 2); return { W, H, R, x: left + (W - left - room - 2 * R) / 2 + R, y: H / 2 };
}
function paint() {
  queued = false; const dpr = Math.min(devicePixelRatio || 1, 2), { W, H, R, x: X, y: Y } = box = layout(), c = pen; if (!W || !list.length) return;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  const at = (a, r) => [X + Math.sin(a) * r * R, Y + Math.cos(a) * r * R], playing = clock >= 0, focus = solo ?? over, dim = k => focus !== null && focus !== k;
  const wedge = (a, b, r = 1) => { c.beginPath(); c.moveTo(X, Y); c.arc(X, Y, r * R, Math.PI / 2 - Math.max(a, b), Math.PI / 2 - Math.min(a, b)); c.closePath(); };
  c.fillStyle = `rgba(${FOAM},.05)`; c.beginPath(); c.arc(X, Y, R, 0, 7); c.fill(); c.strokeStyle = `rgba(${FOAM},.45)`; c.lineWidth = 1.5; c.stroke();
  wedges = runs.filter(r => r.id >= 0).map(r => ({ id: r.id, a: r.marks[0].a, b: r.marks[r.marks.length - 1].a }));
  for (const w of wedges) {
    const g = c.createRadialGradient(X, Y, R * .2, X, Y, R); g.addColorStop(0, `rgba(${FOAM},0)`); g.addColorStop(1, `rgba(${FOAM},${dim(w.id) ? .05 : focus === w.id ? .34 : .2})`);
    c.fillStyle = g; wedge(w.a + deg(1.2), w.b - deg(1.2)); c.fill();
    // the direction slides as time passes: an arrow just outside the circle shows which way
    const s = dim(w.id) ? .25 : 1, end = w.b, tip = at(end - .012, 1.045), n = 1.045 * R; c.strokeStyle = c.fillStyle = `rgba(${FOAM},${.8 * s})`; c.lineWidth = 1.5; c.beginPath(); c.arc(X, Y, n, Math.PI / 2 - w.a, Math.PI / 2 - end); c.stroke();
    const tx = Math.cos(end), ty = -Math.sin(end); c.beginPath(); c.moveTo(tip[0] - tx * 5, tip[1] - ty * 5); c.lineTo(tip[0] + tx * 5 - ty * 4.5, tip[1] + ty * 5 + tx * 4.5); c.lineTo(tip[0] + tx * 5 + ty * 4.5, tip[1] + ty * 5 - tx * 4.5); c.closePath(); c.fill();
    const mid = (w.a + w.b) / 2, p = at(mid, 1.045 + 16 / R), sx = Math.sin(mid), cz = Math.cos(mid); c.font = `600 ${W > 820 ? 16 : 14}px "Mona Sans", sans-serif`; c.fillStyle = `rgba(${FOAM},${dim(w.id) ? .4 : 1})`;
    c.textAlign = sx > .2 ? "left" : sx < -.2 ? "right" : "center"; c.textBaseline = cz > .5 ? "top" : cz < -.5 ? "bottom" : "middle"; c.fillText(runs.find(r => r.id === w.id).short, ...p);
  }
  const hits = MICS.map(() => 0); let waves = [];
  for (const m of list) {
    const age = clock - m.t, faded = dim(m.run), heard = playing && age >= 0 && !(solo !== null && faded), glow = heard ? Math.max(0, 1 - age / .55) : 0;
    if (glow) { const g = c.createLinearGradient(...at(m.a, 1), X, Y); g.addColorStop(0, `rgba(${BUOY},${.75 * glow})`); g.addColorStop(1, `rgba(${BUOY},${.12 * glow})`); c.fillStyle = g; wedge(m.a - deg(1.1), m.a + deg(1.1)); c.fill(); }
    c.strokeStyle = glow > .05 ? `rgb(${BUOY})` : `rgba(${FOAM},${(faded ? .2 : playing && age < 0 ? .35 : .95)})`; c.lineWidth = glow > .05 ? 4 : 2; c.beginPath(); c.moveTo(...at(m.a, glow > .05 ? .86 : .92)); c.lineTo(...at(m.a, 1)); c.stroke();
    if (playing && !calm && age > -LEAD && age < .1 && !(solo !== null && faded)) waves.push([m, -age / LEAD]);
    if (heard && age < .3) MICS.forEach((_, i) => { hits[i] = Math.max(hits[i], 1 - age / .3); });
  }
  for (const [m, s] of waves) {                                           // a click on its way in: it meets one microphone before the next
    const dx = Math.sin(m.a), dy = Math.cos(m.a), r = s * .96, w = .19, fade = s < 0 ? Math.max(0, 1 + s / .3) : Math.min(1, (1 - s) * 4), q = k => [X + (dx * r - dy * w * k) * R, Y + (dy * r + dx * w * k) * R];
    c.strokeStyle = `rgba(${BUOY},${fade})`; c.lineWidth = 3; c.lineCap = "round"; c.beginPath(); c.moveTo(...q(-1)); c.lineTo(...q(1)); c.stroke(); c.lineCap = "butt";
  }
  const mics = MICS.map(([x, z]) => [X + x * R, Y + z * R]); c.strokeStyle = `rgba(${BUOY},.55)`; c.lineWidth = 1.5; c.beginPath(); for (let i = 0; i < 4; i++) for (let k = i + 1; k < 4; k++) { c.moveTo(...mics[i]); c.lineTo(...mics[k]); } c.stroke();
  mics.forEach((p, i) => { if (hits[i]) { c.fillStyle = `rgba(${BUOY},${.4 * hits[i]})`; c.beginPath(); c.arc(...p, 7 + 11 * (1 - hits[i]), 0, 7); c.fill(); } c.fillStyle = `rgb(${BUOY})`; c.beginPath(); c.arc(...p, W > 820 ? 6 : 4.5, 0, 7); c.fill(); });
  c.fillStyle = `rgb(${BUOY})`; c.font = `600 ${W > 820 ? 16 : 14}px "Mona Sans", sans-serif`; c.textAlign = "left"; c.textBaseline = "middle"; const lx = X + (W > 820 ? R * .1 + 14 : 6), ly = Y + (W > 820 ? R * .17 : R * .25); c.fillText("Four microphones,", lx, ly); c.fillText("seen from above", lx, ly + (W > 820 ? 21 : 18));
}
function rows(host) {
  host.replaceChildren();
  for (const r of runs) {
    const row = document.createElement("div"), b = document.createElement("button"), track = document.createElement("div"); row.className = "row"; b.type = "button"; b.setAttribute("aria-pressed", "false"); track.className = "track";
    const s = document.createElement("span"); s.textContent = r.long; b.append(r.short, s); b.title = r.id < 0 ? "Hear only these" : "Hear only this beat"; b.onclick = () => pick(r.id);
    for (const m of r.marks) { m.el = document.createElement("i"); m.el.style.left = m.t / LENGTH * 100 + "%"; track.append(m.el); }
    r.row = row; r.button = b; row.append(b, track); host.append(row); row.onpointerenter = e => { if (e.pointerType === "mouse") { over = r.id; ask(); } }; row.onpointerleave = () => { over = null; ask(); };
  }
  const seek = document.createElement("input"); seek.type = "range"; seek.min = 0; seek.max = LENGTH; seek.step = .01; seek.value = 0; seek.id = "clicks-seek"; seek.setAttribute("aria-label", "Move through the six seconds"); seek.oninput = () => on.seek(+seek.value); host.append(seek);
}
function pick(id) { solo = solo === id ? null : id; for (const r of runs) { r.button.setAttribute("aria-pressed", r.id === solo); r.row.classList.toggle("quiet", solo !== null && r.id !== solo); } on.solo(solo); ask(); }
async function init(el, host, handlers) {
  canvas = el; pen = el.getContext("2d"); on = handlers;
  list = (await (await fetch("assets/sea/norway.json")).json()).map(([t, x, , z, run]) => ({ t, run, a: Math.atan2(x, z) }));
  const half = r => r.map((m, i) => i ? m.t - r[i - 1].t : 0).slice(1).sort((a, b) => a - b)[(r.length - 1) >> 1];
  runs = [0, 1, 2, 3, -1].map(id => { const marks = list.filter(m => m.run === id); return { id, marks, short: id < 0 ? `${marks.length} others` : `${marks.length} clicks`, long: id < 0 ? "from other sides" : `one every ${half(marks).toFixed(1)} s` }; });
  rows(host); new ResizeObserver(ask).observe(el); document.fonts?.ready.then(ask);
  const hit = e => { const b = el.getBoundingClientRect(), dx = e.clientX - b.left - box.x, dy = e.clientY - b.top - box.y, r = Math.hypot(dx, dy) / box.R, a = Math.atan2(dx, dy), w = r > .2 && r < 1.3 && wedges.find(w => a <= Math.max(w.a, w.b) + .06 && a >= Math.min(w.a, w.b) - .06); return w ? w.id : null; };
  el.onpointermove = e => { if (e.pointerType !== "mouse") return; const w = hit(e); if (w !== over) { over = w; el.style.cursor = w === null ? "" : "pointer"; ask(); } };
  el.onpointerleave = () => { over = null; ask(); }; el.onclick = e => { const w = hit(e); if (w !== null) pick(w); };
}
return {
  init, get solo() { return solo; }, times: id => list.filter(m => m.run === id).map(m => m.t),
  time(t) { clock = t; const host = runs[0]?.row.parentElement; if (!host) return; host.style.setProperty("--at", Math.max(0, t) / LENGTH); host.classList.toggle("going", t >= 0); const s = host.lastElementChild; s.value = Math.max(0, t); s.setAttribute("aria-valuetext", Math.max(0, t).toFixed(1) + " seconds");
    for (const m of list) m.el.className = t < 0 ? "" : t < m.t ? "later" : t - m.t < .16 && (solo === null || solo === m.run) ? "now" : ""; ask(); }
};
})();
