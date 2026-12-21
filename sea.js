/* A block of real sea floor you can turn. Raw WebGL2, no library.
   Heights: NOAA NCEI DEM mosaic, packed as gzip of byte-split row deltas (int16). */
window.Sea = (() => {
"use strict";
const PLACES = {
  salish: { box: [-123.6, 47.55, -122, 48.75], size: [400, 320], unit: 1, deep: 380, wall: .24, bands: 50, land: 2000, yaw: -1.86, pitch: .5,
    names: [["Seattle", -122.335, 47.605], ["Victoria", -123.36, 48.44], ["Everett", -122.2, 47.98], ["Olympic Mountains", -123.42, 47.82]] },
  pacific: { box: [-131, 43.6, -123.6, 47.2], size: [460, 300], unit: 4, deep: 4600, wall: .4, bands: 500, land: 1200, yaw: -.34, pitch: .5,
    names: [["Oregon", -123.75, 44.6], ["Washington", -123.72, 46.75]] },
  norway: { open: true, wall: .3, yaw: -.5, pitch: .42, names: [] }          // four microphones: directions only, so no map is drawn
};
const VS = `#version 300 es
in vec3 p; in vec3 n; in float h; uniform mat4 m; out vec3 vp; out vec3 vn; out float vh;
void main(){ vp=p; vn=n; vh=h; gl_Position=m*vec4(p,1.); }`;
const FS = `#version 300 es
precision highp float; in vec3 vp; in vec3 vn; in float vh; uniform int kind; uniform float deep, bands; uniform vec3 src; uniform float lv[48]; out vec4 o;
void main(){
  if(kind==1){ o=vec4(.62,.86,.83,.10); return; }                       // surface
  if(kind==2){ float d=clamp(-vh/deep,0.,1.); o=vec4(mix(vec3(.62,.90,.86),vec3(.10,.40,.45),pow(d,.6)),.42); return; } // cut face, water
  if(kind==3){ o=vec4(vec3(.018,.135,.16)*(1.-.35*clamp(-vp.y,0.,1.)),1.); return; }    // cut face, rock
  float light=.62+.5*max(0.,dot(normalize(vn),normalize(vec3(-.55,.62,-.5))));
  if(vh>0.){ o=vec4(vec3(.34,.475,.47)*light,1.); return; }
  float d=clamp(-vh/deep,0.,1.);
  vec3 c=mix(vec3(.36,.68,.66),vec3(.10,.38,.42),smoothstep(0.,.35,d)); c=mix(c,vec3(.022,.17,.21),smoothstep(.25,1.,d)); c*=light;
  float e=-vh/bands, w=fwidth(e); float line=1.-smoothstep(0.,1.4,abs(fract(e-.5)-.5)/max(w,1e-4)); c+=line*(1.-smoothstep(.25,.8,w))*vec3(.13,.2,.19);
  if(src.z>.5){ float r=distance(vp.xz,src.xy)*42.; int i=int(r); if(i<47){ float a=smoothstep(.15,.95,mix(lv[i],lv[i+1],fract(r)))*(1.-r/47.); c=mix(c,vec3(1.,.82,.18),a*.8); } }
  o=vec4(c,1.);
}`;
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
let gl, prog, U, canvas, host, overlay, pen, place, models = {}, pins = [], names = [], matrix, eye, basis, queued = false, active = null, ships = [], heard = [], clock = -1, levels = new Float32Array(48), hint;
const now = { yaw: 0, pitch: 1.5, dist: 3, x: 0, z: 0, y: 0, sx: 0, sy: 0 }, goal = { ...now };

async function unpack(id) {
  const P = PLACES[id], r = await fetch(`assets/sea/${id}.bin`); if (!r.ok) throw Error(r.status);
  const by = new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  const [W, H] = P.size, n = W * H, h = new Float32Array(n);
  for (let y = 0; y < H; y++) for (let x = 0, v = 0; x < W; x++) { const i = y * W + x, d = by[i] | by[n + i] << 8; v += d << 16 >> 16; h[i] = v * P.unit; }
  return h;
}
function build(id, h) {
  const P = PLACES[id], [W, H] = P.size, [w, s, e, n] = P.box, ratio = (n - s) / ((e - w) * Math.cos((n + s) / 2 * Math.PI / 180)), D = 2 * ratio;
  const up = v => v < 0 ? v / P.deep * P.wall : Math.min(1, v / P.land) ** .7 * .055 + .003;
  const X = x => x / (W - 1) * 2 - 1, Z = y => (y / (H - 1) - .5) * D, at = (x, y) => up(h[y * W + x]);
  const data = [], idx = new Uint32Array((W - 1) * (H - 1) * 6), v = new Float32Array(W * H * 7);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = Math.max(0, x - 1), b = Math.min(W - 1, x + 1), c = Math.max(0, y - 1), d = Math.min(H - 1, y + 1);
    v.set([X(x), at(x, y), Z(y), (at(a, y) - at(b, y)) / (X(b) - X(a)), 1, (at(x, c) - at(x, d)) / (Z(d) - Z(c)), h[y * W + x]], i); i += 7;
  }
  for (let y = 0, i = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) { const a = y * W + x; idx.set([a, a + W, a + 1, a + 1, a + W, a + W + 1], i); i += 6; }
  const base = -P.wall * 1.12, water = [], rock = [], quad = (o, a, b) => o.push(...a[0], ...a[1], ...b[0], ...b[0], ...a[1], ...b[1]);
  const edge = (x, y) => { const q = [X(x), at(x, y), Z(y)], g = h[y * W + x], V = (yy, hh) => [q[0], yy, q[2], 0, 1, 0, hh]; return { w: [V(0, 0), V(Math.min(0, q[1]), Math.min(0, g))], r: [V(q[1], g), V(base, g)] }; };
  const run = pts => { for (let i = 1; i < pts.length; i++) { const a = edge(...pts[i - 1]), b = edge(...pts[i]); quad(water, a.w, b.w); quad(rock, a.r, b.r); } };
  run([...Array(W).keys()].map(x => [x, 0])); run([...Array(W).keys()].map(x => [x, H - 1])); run([...Array(H).keys()].map(y => [0, y])); run([...Array(H).keys()].map(y => [W - 1, y]));
  const T = (x, z) => [x, 0, z, 0, 1, 0, 0], q = D / 2, top = [...T(-1, -q), ...T(-1, q), ...T(1, -q), ...T(1, -q), ...T(-1, q), ...T(1, q)];
  const vao = (arr, ix) => { const a = gl.createVertexArray(); gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    [["p", 3, 0], ["n", 3, 12], ["h", 1, 24]].forEach(([k, c, o]) => { const l = gl.getAttribLocation(prog, k); if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, c, gl.FLOAT, false, 28, o); } });
    if (ix) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); } gl.bindVertexArray(null); return { a, n: ix ? ix.length : arr.length / 7 }; };
  const sample = (x, z) => { const i = Math.round((x + 1) / 2 * (W - 1)), j = Math.round((z / D + .5) * (H - 1)); return i < 0 || j < 0 || i >= W || j >= H ? null : h[j * W + i]; };
  return { D, up, sample, floor: vao(v, idx), water: vao(new Float32Array(water)), rock: vao(new Float32Array(rock)), top: vao(new Float32Array(top)),
    put: (lon, lat) => [(lon - w) / (e - w) * 2 - 1, ((n - lat) / (n - s) - .5) * D] };
}
function look(cam = now) {
  const W = host.clientWidth, H = host.clientHeight, a = W / H, f = 1 / Math.tan(.33), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
  const F = [sy * cp, sp, cy * cp], R = [cy, 0, -sy], Q = [-sy * sp, cp, -cy * sp];                 // towards eye, right, up
  eye = [cam.x + F[0] * cam.dist, cam.y + F[1] * cam.dist, cam.z + F[2] * cam.dist]; basis = { F, R, Q, a, f };
  const dot = v => v[0] * eye[0] + v[1] * eye[1] + v[2] * eye[2], near = .05, far = 20;
  const view = new Float32Array([R[0], Q[0], F[0], 0, R[1], Q[1], F[1], 0, R[2], Q[2], F[2], 0, -dot(R), -dot(Q), -dot(F), 1]);
  // sx and sy slide the finished picture right and down, clear of the heading
  matrix = mul(new Float32Array([f / a, 0, 0, 0, 0, f, 0, 0, -cam.sx, cam.sy, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]), view); 
}
function project(x, y, z) { const m = matrix, w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * .5 + .5) * host.clientWidth, (.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * .5) * host.clientHeight]; }
function paint() {
  queued = false; const M = models[place]; if (!M) return;
  let moving = false;
  for (const k in now) { const d = goal[k] - now[k]; if (Math.abs(d) > .0004) { now[k] += calm ? d : d * .085; moving = true; } else now[k] = goal[k]; }
  const dpr = Math.min(devicePixelRatio || 1, 2), W = host.clientWidth, H = host.clientHeight, P = PLACES[place];
  for (const c of [canvas, overlay]) if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
  look(); gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(.0275, .204, .235, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.useProgram(prog); gl.uniformMatrix4fv(U.m, false, matrix); gl.uniform1f(U.deep, P.deep); gl.uniform1f(U.bands, P.bands); gl.uniform1fv(U.lv, levels);
  const on = pins.find(p => p.id === active && p.place === place); gl.uniform3f(U.src, on ? on.at[0] : 0, on ? on.at[1] : 0, on ? 1 : 0);
  const draw = (g, k, mode = gl.TRIANGLES) => { gl.uniform1i(U.kind, k); gl.bindVertexArray(g.a); g === M.floor ? gl.drawElements(mode, g.n, gl.UNSIGNED_INT, 0) : gl.drawArrays(mode, 0, g.n); };
  if (M.floor) { gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true); draw(M.floor, 0); draw(M.rock, 3);
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); draw(M.top, 1); draw(M.water, 2); gl.depthMask(true); }
  moving = labels(M, dpr) || moving; if (moving) ask();
}
const head = () => { const h = host.parentElement.querySelector('.live-head'); if (getComputedStyle(h).position !== 'absolute') return null; return [h.offsetLeft + h.offsetWidth + 20, h.offsetTop + h.offsetHeight + 12]; };
function labels(M, dpr) {
  const c = pen; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, overlay.width, overlay.height);
  if (!M.floor) directions(c);
  let moving = false; const taken = [], W = host.clientWidth, side = Math.cos(now.pitch);
  const mine = pins.filter(p => p.place === place).map(p => { const y = p.depth ? M.up(-p.depth) : 0; return { p, foot: project(p.at[0], y, p.at[1]), top: project(p.at[0], 0, p.at[1]) }; }).sort((a, b) => b.top[1] - a.top[1]);
  for (const { p, foot, top } of mine) {
    const w = p.el.offsetWidth, h = p.el.offsetHeight; if (!w) continue; let x = Math.max(12, Math.min(W - w - 12, top[0] - 22)), y = top[1] - h - 14 - 26 * side;
    if (!M.floor) { x = top[0] - w / 2; y = Math.max(...[0, 1, 2, 3].map(i => project(Math.sin(i * 1.571), 0, Math.cos(i * 1.571))[1])) + 34; }
    const clear = M.floor && head(); if (clear && y < clear[1] && x < clear[0]) x = clear[0];
    for (let i = 0; i < 80 && taken.some(t => x < t[0] + t[2] + 8 && t[0] < x + w + 8 && y < t[1] + t[3] + 4 && t[1] < y + h + 4); i++) y -= 6;
    taken.push([x, y, w, h]);
    if (!p.pos || calm) p.pos = [x, y]; const dx = x - p.pos[0], dy = y - p.pos[1];
    if (Math.abs(dy) > .4 || Math.abs(dx) > .4) { p.pos[0] += dx * .5; p.pos[1] += dy * .25; moving = true; }
    p.el.style.transform = `translate(${p.pos[0].toFixed(1)}px,${p.pos[1].toFixed(1)}px)`;
    const sx = Math.min(p.pos[0] + 22, p.pos[0] + w), live = !p.el.disabled; if (!M.floor) continue; c.strokeStyle = c.fillStyle = live ? "#ffd02e" : "#9dbdb9"; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(sx, p.pos[1] + h / 2); c.lineTo(top[0], top[1]); c.lineTo(foot[0], foot[1]); c.stroke(); c.beginPath(); c.arc(foot[0], foot[1], 4.5, 0, 7); c.fill();
  }
  if (place === 'salish') fleet(c, M, taken, W);
  for (const n of names) { if (n.place !== place) { n.el.hidden = true; continue; } const [x, y] = project(n.at[0], M.up(Math.max(0, M.sample(...n.at) || 0)), n.at[1]), w = (n.el.hidden = false, n.el.offsetWidth);
    const hit = taken.some(t => x - w / 2 < t[0] + t[2] && t[0] < x + w / 2 && y - 12 < t[1] + t[3] && t[1] < y + 12); n.el.hidden = false; n.el.style.opacity = hit || x < w / 2 || x > W - w / 2 ? 0 : 1; n.el.style.transform = `translate(${x - w / 2}px,${y - 10}px)`; }
  return moving;
}
/* Working ships broadcasting their position. Arrow points the way each is heading. */
function fleet(c, M, taken, W) {
  c.font = '600 13px "Mona Sans", sans-serif'; c.textBaseline = "middle";
  for (const s of ships) {
    const [x, z] = M.put(s.lon, s.lat); s.xy = null; if (Math.abs(x) > 1 || Math.abs(z) > M.D / 2) continue;
    const a = s.course * Math.PI / 180, dx = Math.sin(a), dz = -Math.cos(a), at = (f, l) => project(x + (dx * f - dz * l) * .03, .004, z + (dz * f + dx * l) * .03), pts = [at(1, 0), at(-.7, .55), at(-.35, 0), at(-.7, -.55)];
    c.fillStyle = "#fff"; c.strokeStyle = "#07343c"; c.lineWidth = 1.5; c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.closePath(); c.stroke(); c.fill();
    s.xy = project(x, 0, z); const w = c.measureText(s.name).width, box = [s.xy[0] + 14, s.xy[1] - 9, w, 18];
    if (W < 821 || box[0] + w > W - 8 || taken.some(t => box[0] < t[0] + t[2] + 4 && t[0] < box[0] + w + 4 && box[1] < t[1] + t[3] && t[1] < box[1] + 18)) continue;
    taken.push(box); c.lineWidth = 3.5; c.strokeStyle = "rgba(7,52,60,.85)"; c.lineJoin = "round"; c.strokeText(s.name, box[0], s.xy[1]); c.fillText(s.name, box[0], s.xy[1]);
  }
}
/* Where each click came from. Every dot sits at the same distance because distance is unknown. */
function directions(c) {
  const ring = (R, y, fill) => { c.beginPath(); for (let i = 0; i <= 72; i++) { const a = i / 36 * Math.PI, p = project(Math.sin(a) * R, y, Math.cos(a) * R); i ? c.lineTo(...p) : c.moveTo(...p); } if (fill) { c.fillStyle = fill; c.fill(); } c.stroke(); };
  c.lineWidth = 1.5; c.strokeStyle = "rgba(214,233,228,.5)"; ring(1, 0, "rgba(82,160,158,.2)"); c.strokeStyle = "rgba(214,233,228,.2)"; ring(.66, 0); ring(.33, 0);
  const mic = [[0, .07, 0], [.06, -.03, .035], [-.06, -.03, .035], [0, -.03, -.07]].map(p => project(...p));
  c.strokeStyle = "#ffd02e"; c.beginPath(); for (let i = 0; i < 4; i++) for (let k = i + 1; k < 4; k++) { c.moveTo(...mic[i]); c.lineTo(...mic[k]); } c.stroke();
  for (const [t, x, y, z] of heard) {
    const p = project(x, y, z), foot = project(x, 0, z), age = clock - t, past = clock < 0 || age >= 0, glow = clock >= 0 && age >= 0 ? Math.max(0, 1 - age / .7) : 0;
    c.strokeStyle = "rgba(214,233,228,.18)"; c.lineWidth = 1; c.beginPath(); c.moveTo(...p); c.lineTo(...foot); c.stroke();
    if (glow) { const mid = project(0, 0, 0); c.strokeStyle = `rgba(255,208,46,${glow})`; c.lineWidth = 1 + 3 * glow; c.beginPath(); c.moveTo(...p); c.lineTo(...mid); c.stroke(); c.fillStyle = `rgba(255,208,46,${glow * .35})`; c.beginPath(); c.arc(...p, 8 + 26 * (1 - glow), 0, 7); c.fill(); }
    c.fillStyle = glow ? "#ffd02e" : `rgba(214,233,228,${past ? .85 : .25})`; c.beginPath(); c.arc(...p, 4 + 5 * glow, 0, 7); c.fill();
  }
}
const ask = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
function frameAll(map) {                                                  // closest camera that keeps the whole block in view
  const P = PLACES[place], q = models[place].D / 2, W = host.clientWidth, H = host.clientHeight, wide = W > 820;
  const to = { x: 0, z: 0, y: map ? 0 : -P.wall * .5, yaw: map ? 0 : P.yaw, pitch: map ? 1.5 : P.pitch, dist: 1.6, sx: 0, sy: 0 };
  const h = head(), box = wide ? [h ? h[0] : 24, map ? 84 : 140, W - 28, H - (P.open ? 110 : 40)] : [12, P.open ? 24 : map ? 130 : 180, W - 12, H - (P.open ? 90 : 24)];
  for (; to.dist < 9; to.dist *= 1.02) {
    look(to); const X = [], Y = []; for (const x of [-1, 1]) for (const z of [-q, q]) for (const y of P.open ? [.4, -.4] : [0, -P.wall * 1.12]) { const p = project(x, y, z); X.push(p[0]); Y.push(p[1]); }
    const l = Math.min(...X), r = Math.max(...X), t = Math.min(...Y), b = Math.max(...Y);
    if (r - l <= box[2] - box[0] && b - t <= box[3] - box[1]) { to.sx = (box[0] + box[2] - l - r) / W; to.sy = (box[1] + box[3] - t - b) / H; break; }
  }
  Object.assign(goal, to); look();
}
function pick(ev) {                                                       // sea floor depth under the mouse
  const M = models[place], b = host.getBoundingClientRect(), { F, R, Q, a, f } = basis;
  const nx = ((ev.clientX - b.left) / b.width * 2 - 1 - now.sx) * a / f, ny = (1 - (ev.clientY - b.top) / b.height * 2 + now.sy) / f, d = [0, 1, 2].map(i => R[i] * nx + Q[i] * ny - F[i]);
  for (let t = now.dist * .4; t < now.dist * 2.2; t += .006) { const x = eye[0] + d[0] * t, y = eye[1] + d[1] * t, z = eye[2] + d[2] * t, h = y < .1 && Math.abs(x) <= 1 ? M.sample(x, z) : null; if (h !== null && y <= M.up(h)) return h; }
  return null;
}
async function show(id, map = false, intro = false) {
  if (PLACES[id].open && !models[id]) { heard = await (await fetch("assets/sea/norway.json")).json(); models[id] = { D: 2, up: () => 0, sample: () => null, put: () => [0, 0] }; }
  models[id] = models[id] || build(id, await unpack(id));
  place = id; for (const p of pins) { p.el.hidden = p.place !== id; if (p.place === id) p.at = models[id].put(p.lon, p.lat); p.pos = null; }
  for (const n of names) if (n.place === id) n.at = models[id].put(n.lon, n.lat);
  frameAll(map); if (intro && !map) Object.assign(now, goal, { pitch: 1.5, yaw: 0, dist: goal.dist * 1.1 }); else if (!intro) Object.assign(now, goal, { pitch: Math.min(1.5, goal.pitch + .25), dist: goal.dist * 1.12 });
  ask();
}
function init(el) {
  host = el; canvas = el.querySelector(".sea-view"); overlay = el.querySelector(".sea-lines"); hint = el.querySelector(".sounding"); pen = overlay.getContext("2d");
  gl = window.DecompressionStream && canvas.getContext("webgl2", { antialias: true, alpha: false }); if (!gl) return false;
  prog = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(prog, o); }
  gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(prog)); return false; }
  U = Object.fromEntries(["m", "kind", "deep", "bands", "src", "lv"].map(k => [k, gl.getUniformLocation(prog, k)]));
  for (const id in PLACES) for (const [t, lon, lat] of PLACES[id].names) { const s = document.createElement("span"); s.className = "place-name"; s.textContent = t; s.hidden = true; el.append(s); names.push({ el: s, place: id, lon, lat }); }
  let drag = null;
  canvas.onpointerdown = e => { drag = [e.clientX, e.clientY, e.pointerType]; canvas.setPointerCapture(e.pointerId); el.classList.add("held"); hint.hidden = true; };
  canvas.onpointermove = e => {
    if (!place || !models[place] || !basis) return;
    if (drag) { goal.yaw -= (e.clientX - drag[0]) * .006; if (drag[2] !== "touch") goal.pitch = Math.max(.12, Math.min(1.5, goal.pitch + (e.clientY - drag[1]) * .005)); drag[0] = e.clientX; drag[1] = e.clientY; el.dispatchEvent(new Event("turned")); ask(); return; }
    if (e.pointerType !== "mouse") return;
    const b = el.getBoundingClientRect(), s = place === 'salish' && ships.find(q => q.xy && Math.hypot(q.xy[0] - e.clientX + b.left, q.xy[1] - e.clientY + b.top) < 16), h = s ? 0 : pick(e); hint.hidden = h === null; if (h !== null) { hint.textContent = s ? `${s.name}, ${s.kind}, ${Math.round(s.knots)} knots` : h < 0 ? Math.round(-h).toLocaleString("en-US") + " m deep" : "Land"; hint.style.transform = `translate(${e.clientX - b.left + 16}px,${e.clientY - b.top + 14}px)`; }
  };
  canvas.onpointerup = canvas.onpointercancel = () => { drag = null; el.classList.remove("held"); }; canvas.onpointerleave = () => { hint.hidden = true; };
  canvas.addEventListener("webglcontextlost", () => el.dispatchEvent(new Event("lost")));
  new ResizeObserver(() => { if (models[place]) { const y = goal.yaw, p = goal.pitch; frameAll(p > 1.4); goal.yaw = y; goal.pitch = p; ask(); } }).observe(el); return true;
}
return {
  init, show, view: map => { frameAll(map); ask(); },
  pin: p => { pins.push(p); }, refresh: ask, get place() { return place; },
  play(id) { active = id; levels.fill(0); const p = pins.find(q => q.id === id); if (p && p.place === place && models[place]?.floor) frameAll(goal.pitch > 1.4); ask(); },
  ships(list) { ships = list; ask(); },
  time(t) { clock = t; ask(); },
  stop() { active = null; clock = -1; levels.fill(0); if (models[place]) { frameAll(goal.pitch > 1.4); } ask(); },
  level(v) { levels.copyWithin(1, 0); levels[0] = Math.max(0, Math.min(1, v)); ask(); }
};
})();
