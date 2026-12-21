(() => {
"use strict";
const API = "https://crimeacs--phasehunter-coda-live-livedetector-detect.us-east.modal.run";
const STREAM = "https://s3-us-west-2.amazonaws.com/audio-orcasound-net";
const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };

/* Identified recordings, lowest voice first. hz = true frequencies at the picture's top and bottom. */
const WHALES = [
  { id: "blue", name: "Blue whale", width: 125, voice: "about 20 Hz", hz: ["40 Hz", "10 Hz"],
    where: "Off Casey Station, Antarctica, 21 April 2014.", who: "Identified by researchers of the International Whaling Commission’s Southern Ocean project.",
    speed: "Five minutes, played 20 times faster. At true speed it is too low for most speakers.",
    credit: ["Brian Miller and colleagues, Australian Antarctic Data Centre", "https://doi.org/10.26179/5e6056035c01b", "CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"] },
  { id: "fin", name: "Fin whale", width: 116, voice: "about 20 Hz", hz: ["45 Hz", "10 Hz"],
    where: "Off the Kerguelen Islands, Southern Ocean, 31 May 2014.", who: "Identified by researchers of the International Whaling Commission’s Southern Ocean project.",
    speed: "Three minutes, played 20 times faster. At true speed it is too low for most speakers.",
    credit: ["Brian Miller and colleagues, Australian Antarctic Data Centre", "https://doi.org/10.26179/5e6056035c01b", "CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"] },
  { id: "right", name: "Right whale", width: 104, voice: "about 150 Hz", hz: ["450 Hz", "65 Hz"],
    where: "Stellwagen Bank, off Massachusetts, 29 March 2009.", who: "Identified by Nicole Pegg and Alexandra Carroll, NOAA.",
    speed: "Played twice as fast so small speakers can carry it.",
    credit: ["NOAA Northeast Fisheries Science Center, DCLDE 2013", "https://doi.org/10.25921/zaea-1s39", "public NOAA archive", ""] },
  { id: "humpback", name: "Humpback whale", width: 92, voice: "300 to 3,000 Hz", hz: ["4,200 Hz", "120 Hz"],
    where: "Haro Strait, Washington, 28 October 2021.", who: "Identified by Emily Vierling with Val and Scott Veirs, Orcasound.", speed: "",
    credit: ["Emily Vierling, Orcasound humpback catalogue", "https://www.orcasound.net/portfolio/humpback-catalogue/", "CC BY-NC-SA 4.0, and so is our edit", "https://creativecommons.org/licenses/by-nc-sa/4.0/"] },
  { id: "sperm", name: "Sperm whale", width: 78, voice: "clicks above 2,000 Hz", hz: ["20,000 Hz", "1,500 Hz"],
    where: "Off Dominica, eastern Caribbean, 13 April 2018.", who: "Recorded by Ellen Jacobs, Shane Gero and colleagues for a study of sperm whale clicks.", speed: "",
    credit: ["Ellen Jacobs, Shane Gero and colleagues, The active space of sperm whale codas", "https://doi.org/10.17632/msvscjgtfp.2", "CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"] }
];

/* Only the hydrophones Orcasound lists publicly. */
const STATIONS = [
  ["rpi_orcasound_lab", "Orcasound Lab", "Haro Strait"],
  ["rpi_andrews_bay", "Andrews Bay", "San Juan Island"],
  ["rpi_north_sjc", "North San Juan Channel", "San Juan Islands"],
  ["rpi_port_townsend", "Port Townsend", "Admiralty Inlet"],
  ["rpi_bush_point", "Bush Point", "Whidbey Island"],
  ["rpi_sunset_bay", "Sunset Bay", "Puget Sound"]
];
const ICONS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="i-play" d="M7 4.5v15l12.5-7.5z"/><path class="i-pause" d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/></svg>';

/* One sound at a time. */
let silence = null;
function takeOver(stop) { if (silence && silence !== stop) silence(); silence = stop; }
let context;
function audio() { context = context || new (window.AudioContext || window.webkitAudioContext)(); context.resume(); return context; }
function setPlaying(button, on, name) { button.classList.toggle("on", on); button.setAttribute("aria-label", (on ? "Pause " : "Play ") + name); }

let toastTimer;
function toast(text) { $("toast").textContent = text; $("toast").classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.remove("show"), 2600); }
async function share(title, url) {
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try { await navigator.share({ title, url }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(url); toast("Link copied"); }
  catch { toast(url); }
}

/* ---------- Recorded ---------- */
const player = new Audio(); player.preload = "metadata";
const print = $("print");
let whale, frame;
function progress() {
  const at = player.duration ? player.currentTime / player.duration : 0;
  print.style.setProperty("--at", at * 100 + "%");
  $("seek").value = Math.round(at * 1000);
  $("seek").setAttribute("aria-valuetext", Math.round(player.currentTime) + " seconds");
}
function tick() { progress(); if (!player.paused) frame = requestAnimationFrame(tick); }
const stopWhale = () => player.pause();
async function playWhale() {
  takeOver(stopWhale); print.classList.add("started");
  try { await player.play(); }
  catch (e) { if (e.name !== "AbortError") toast("This recording didn’t load. Check your connection and press play again."); }
}
player.onplay = () => { setPlaying($("play"), true, whale.name); cancelAnimationFrame(frame); tick(); };
player.onpause = () => setPlaying($("play"), false, whale.name);
player.onended = () => { player.currentTime = 0; print.classList.remove("started"); progress(); };
$("play").onclick = () => player.paused ? playWhale() : player.pause();
$("seek").oninput = e => { if (player.duration) { player.currentTime = e.target.value / 1000 * player.duration; print.classList.add("started"); progress(); } };
$("share").onclick = () => share(whale.name + ", recorded in the wild", new URL("listen/" + whale.id + "/", location.href.split(/[?#]/)[0]).href);
function choose(next, play) {
  whale = next; player.pause(); player.src = "assets/sounds/" + whale.id + ".m4a";
  print.classList.remove("started"); print.style.setProperty("--print", `url("${new URL("assets/sounds/" + whale.id + ".webp", document.baseURI).href}")`);
  progress();
  $("what").textContent = whale.name; $("where").textContent = whale.where + (whale.speed ? " " + whale.speed : ""); $("who").textContent = whale.who;
  $("hz-top").textContent = "High notes, " + whale.hz[0]; $("hz-low").textContent = "Low notes, " + whale.hz[1];
  setPlaying($("play"), false, whale.name);
  for (const b of $("voices").children) b.setAttribute("aria-pressed", b.dataset.id === whale.id);
  if (play) playWhale();
}
for (const w of WHALES) {
  const b = el("button"); b.type = "button"; b.dataset.id = w.id; b.style.setProperty("--w", w.width + "%");
  b.append(el("b", w.name), el("span", w.voice));
  b.onclick = () => { choose(w, true); if (print.getBoundingClientRect().top < 0) $("title").scrollIntoView(); };
  $("voices").append(b);
  const li = el("li"), a = el("a", w.credit[0]); a.href = w.credit[1]; li.append(el("b", w.name + ". "), a, ", ");
  if (w.credit[3]) { const l = el("a", w.credit[2]); l.href = w.credit[3]; li.append(l, "."); } else li.append(w.credit[2] + ".");
  $("credits").append(li);
}
const query = new URLSearchParams(location.search);
choose(WHALES.find(w => w.id === query.get("whale")) || WHALES.find(w => w.id === "humpback"));

/* ---------- Live ---------- */
const canvas = $("water"), g = canvas.getContext("2d");
let live = null, analyser, liveNode, drawTimer, checked = false;
function sizeWater() {
  canvas.width = canvas.clientWidth; canvas.height = canvas.clientHeight;
  g.fillStyle = "#07343c"; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "rgba(214,233,228,.35)"; g.fillRect(0, canvas.height >> 1, canvas.width, 1);
}
sizeWater(); addEventListener("resize", () => { if (canvas.width !== canvas.clientWidth) sizeWater(); });
function draw() {
  if (!live || !analyser || live.media.paused) return;
  const bins = new Float32Array(analyser.frequencyBinCount), h = canvas.height, w = canvas.width, step = 2;
  analyser.getFloatFrequencyData(bins);
  g.drawImage(canvas, step, 0, w - step, h, 0, 0, w - step, h);
  const hzPerBin = analyser.context.sampleRate / analyser.fftSize, rows = 72, tall = h / rows, level = new Float32Array(rows);
  for (let r = 0; r < rows; r++) {                         // 100 Hz to 10 kHz, log scale, lowest at the bottom
    const from = Math.floor(100 * Math.pow(100, 1 - (r + 1) / rows) / hzPerBin), to = Math.max(from + 1, Math.ceil(100 * Math.pow(100, 1 - r / rows) / hzPerBin));
    let sum = 0; for (let b = from; b < to; b++) sum += Math.max(-140, bins[b]);
    level[r] = sum / (to - from);
  }
  // Compare each pitch with its own recent average, so a steady hum fades and new sounds stand out.
  // The first second only sets that average.
  live.seen = (live.seen || 0) + 1;
  live.floor = live.floor || level.slice(); live.now = live.now || level.slice();
  const rate = live.seen < 25 ? 1 / live.seen : .008;
  for (let r = 0; r < rows; r++) {
    live.now[r] += (level[r] - live.now[r]) * .45;
    live.floor[r] += (level[r] - live.floor[r]) * rate;
    const v = live.seen < 25 ? 0 : Math.pow(Math.max(0, Math.min(1, (live.now[r] - live.floor[r] - 1.5) / 14)), .9);
    g.fillStyle = `rgb(${7 + 207 * v | 0},${52 + 181 * v | 0},${60 + 168 * v | 0})`;
    g.fillRect(w - step, Math.floor(r * tall), step, Math.ceil(tall));
  }
}
let library;
function loadHls() {
  return library = library || new Promise((ok, no) => { const s = el("script"); s.src = "assets/hls-1.7.5.light.min.js"; s.onload = () => ok(window.Hls); s.onerror = () => { library = null; no(); }; document.head.append(s); });
}
function stopLive() {
  if (!live) return;
  clearInterval(drawTimer); clearTimeout(live.timeout); live.hls?.destroy(); live.media.pause(); live.media.removeAttribute("src"); liveNode?.disconnect(); liveNode = analyser = null;
  live.button.classList.remove("on", "busy"); live.button.setAttribute("aria-pressed", "false"); live = null; $("live-status").textContent = "";
}
async function latest(node) {
  const r = await fetch(`${STREAM}/${node}/latest.txt`, { cache: "no-store" });
  const folder = (await r.text()).trim();
  if (!r.ok || !/^\w+$/.test(folder)) throw Error("offline");
  return `${STREAM}/${node}/hls/${folder}/live.m3u8`;
}
async function playLive([node, name], button) {
  if (live?.node === node) { stopLive(); return; }
  stopLive(); takeOver(stopLive);
  const me = live = { node, button, media: new Audio() };
  me.media.crossOrigin = "anonymous";
  button.classList.add("on", "busy"); button.setAttribute("aria-pressed", "true");
  $("live-status").textContent = `Connecting to ${name}…`;
  const fail = () => { if (live !== me) return; stopLive(); $("live-status").textContent = `${name} isn’t streaming right now. Try another microphone.`; };
  me.timeout = setTimeout(fail, 25000);
  const ctx = audio();                                      // must start inside the tap
  try {
    const [url, Hls] = await Promise.all([latest(node), loadHls()]);
    if (live !== me) return;
    if (Hls.isSupported()) {
      me.hls = new Hls({ liveSyncDurationCount: 2, maxBufferLength: 40, backBufferLength: 30 });
      me.hls.on(Hls.Events.ERROR, (_, e) => { if (e.fatal) fail(); });
      me.hls.loadSource(url); me.hls.attachMedia(me.media);
      liveNode = ctx.createMediaElementSource(me.media); analyser = ctx.createAnalyser(); analyser.fftSize = 4096; analyser.smoothingTimeConstant = .3;
      liveNode.connect(analyser); analyser.connect(ctx.destination);
    } else me.media.src = url;                              // older iPhones: sound without the picture
    me.media.onplaying = () => {
      if (live !== me) return;
      clearTimeout(me.timeout); button.classList.remove("busy"); clearInterval(drawTimer); drawTimer = setInterval(() => { draw(); }, 40); status();
    };
    me.media.onwaiting = () => { if (live === me) $("live-status").textContent = `Waiting for more sound from ${name}…`; };
    const status = () => {
      if (live !== me) return;
      const at = me.hls?.playingDate, lag = at && Math.max(0, Math.round((Date.now() - at) / 1000));
      $("live-status").textContent = `${name}, live` + (lag && lag < 600 ? `, ${lag} seconds behind` : "");
    };
    await me.media.play();
  } catch (e) { if (e?.name !== "AbortError") fail(); }
}
for (const s of STATIONS) {
  const b = el("button"); b.type = "button"; b.setAttribute("aria-pressed", "false");
  const i = el("i"); i.innerHTML = ICONS; const t = el("span"); t.append(el("b", s[1]), el("span", s[2])); b.append(i, t);
  b.onclick = () => playLive(s, b); $("stations").append(b); s.button = b;
}
async function checkStations() {
  await Promise.all(STATIONS.map(async s => {
    let on = false;
    try { const r = await fetch(await latest(s[0]), { method: "HEAD", cache: "no-store" }); on = r.ok && Date.now() - Date.parse(r.headers.get("Last-Modified")) < 180000; }
    catch { on = false; }
    if (live?.node === s[0]) return;
    s.button.disabled = !on; s.button.querySelector("span span").textContent = on ? s[2] : "Offline right now";
  }));
  for (const s of [...STATIONS].sort((a, b) => a.button.disabled - b.button.disabled)) if (!live) $("stations").append(s.button);
}

/* ---------- Latest flag ---------- */
const BAND = { blue: [10, 45, 10], fin: [10, 45, 10], right: [60, 500, 2], humpback: [100, 1900, 1], coda: [2000, 20000, 1] };
function ago(iso) {
  const m = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 60000));
  const f = (n, u) => `${n} ${u}${n === 1 ? "" : "s"} ago`;
  return m < 60 ? f(m, "minute") : m < 2880 ? f(Math.round(m / 60), "hour") : new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) [re[i], re[j]] = [re[j], re[i]]; }
  for (let len = 2; len <= n; len <<= 1) for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
    const a = -2 * Math.PI * k / len, c = Math.cos(a), s = Math.sin(a), p = i + k, q = p + len / 2;
    const x = re[q] * c - im[q] * s, y = re[q] * s + im[q] * c; re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y;
  }
}
function drawFlag(buffer, [lo, hi]) {
  const c = $("flag-print"), x = c.getContext("2d"), every = Math.max(1, Math.floor(buffer.sampleRate / (hi * 5))), src = buffer.getChannelData(0);
  const d = new Float32Array(src.length / every | 0); for (let i = 0; i < d.length; i++) { let s = 0; for (let k = 0; k < every; k++) s += src[i * every + k]; d[i] = s / every; }
  const sr = buffer.sampleRate / every, n = Math.min(1024, 2 ** Math.round(Math.log2(sr * (hi < 100 ? .9 : .06)))), pad = 1024, cols = 150, rows = 80, v = [];
  for (let i = 0; i < cols; i++) {
    const re = new Float64Array(pad), im = new Float64Array(pad), at = Math.round((d.length - n) * i / (cols - 1));
    for (let k = 0; k < n; k++) re[k] = d[at + k] * (.5 - .5 * Math.cos(2 * Math.PI * k / n));
    fft(re, im); for (let r = 0; r < rows; r++) { const b = Math.round((hi - (hi - lo) * r / rows) / sr * pad); v.push(10 * Math.log10(re[b] ** 2 + im[b] ** 2 + 1e-14)); }
  }
  const sorted = [...v].sort((a, b) => a - b), mid = sorted[v.length * .6 | 0], top = sorted[v.length * .998 | 0], small = el("canvas"); small.width = cols; small.height = rows;
  const p = small.getContext("2d"), px = p.createImageData(cols, rows);
  v.forEach((q, i) => { const o = ((i % rows) * cols + (i / rows | 0)) * 4; px.data.set([214, 233, 228, 255 * Math.max(0, Math.min(1, (q - mid) / (top - mid || 1)))], o); });
  p.putImageData(px, 0, 0); x.clearRect(0, 0, c.width, c.height); x.imageSmoothingQuality = "high"; x.drawImage(small, 0, 0, c.width, c.height);
}
async function showFlag() {
  const id = query.get("clip"), shared = id && /^[\w-]{1,160}$/.test(id);
  let item;
  try {
    const r = await fetch(API + (shared ? "/dataset/replay/" + id : "/latest_whale")), data = await r.json();
    if (!r.ok) throw Error(r.status);
    item = shared ? data : data.latest_candidate;
  } catch { if (shared) toast("That shared recording didn’t load. Reload the page to try again."); return; }
  if (!item) return;
  const call = item.whale_calls?.candidates?.[0], coda = item.detection_review?.coda_candidate;
  const withdrawn = (!call && !coda) || item.duplicate_excluded || ["vessel", "false_positive"].includes(item.human_label);
  const kind = call && BAND[call.species] ? call.species : "coda", band = BAND[kind], speed = band[2];
  const name = withdrawn ? "Recording no longer flagged" : call ? "Possible " + call.name.toLowerCase() : "Possible sperm whale clicks";
  const when = item.archive_date ? item.archive_date + "T00:00:00Z" : item.recording_utc || item.utc_timestamp;
  const depth = item.depth_m ? `, ${Math.round(item.depth_m).toLocaleString("en-US")} metres down` : "";
  $("flag-title").textContent = shared ? name : (item.is_live ? "Latest from our software: " : "From the archive: ") + name.toLowerCase();
  const saidWhen = item.archive_date ? new Date(when).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : ago(when);
  $("flag-where").textContent = `${item.station_name}${depth}, ${saidWhen}.`;
  $("flag-note").textContent = (withdrawn ? "Our software or a reviewer has since ruled this one out. " : item.human_label === "confirmed" ? "A listener marked this as a whale. The species isn’t verified. " : "No person has confirmed it yet. ") + (speed > 1 ? `Played ${speed} times faster${speed === 10 ? " and repeated, because the call is very low and brief" : ""}.` : "");
  $("flag").hidden = false; setPlaying($("flag-play"), false, name);
  const link = new URL("?clip=" + (item.sample_id || id), location.href.split(/[?#]/)[0]).href;
  $("flag-share").onclick = () => share(name, link);
  let sound, node;
  const load = () => sound = sound || (async () => {
    const r = await fetch(`${API}/dataset/clip/${item.sample_id || id}.wav`); if (!r.ok) throw Error(r.status);
    const raw = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await r.arrayBuffer());
    drawFlag(raw, band);
    const off = new OfflineAudioContext(1, raw.length, raw.sampleRate), s = off.createBufferSource(); s.buffer = raw; let last = s;
    for (const [type, f] of [["highpass", band[0]], ["highpass", band[0]], ["lowpass", band[1]], ["lowpass", band[1]]]) { const q = off.createBiquadFilter(); q.type = type; q.frequency.value = Math.min(f, raw.sampleRate / 2 - 1); last.connect(q); last = q; }
    last.connect(off.destination); s.start(); const out = await off.startRendering(), d = out.getChannelData(0);
    let peak = 1e-6; for (const v of d) peak = Math.max(peak, Math.abs(v)); const edge = Math.min(d.length / 4, out.sampleRate * .02 * speed) | 0;
    for (let i = 0; i < d.length; i++) d[i] *= .7 / peak * Math.min(1, i / edge, (d.length - 1 - i) / edge);
    return out;
  })().catch(e => { sound = null; throw e; });
  const stop = () => { if (node) { const n = node; node = null; n.onended = null; n.stop(); } setPlaying($("flag-play"), false, name); };
  $("flag-play").onclick = async () => {
    if (node) return stop();
    takeOver(stop); const ctx = audio(); $("flag-play").classList.add("busy");
    try {
      const b = await load(); if (silence !== stop || node) return;
      node = ctx.createBufferSource(); node.buffer = b; node.playbackRate.value = speed; node.connect(ctx.destination);
      const once = b.duration / speed;
      if (speed === 10) { node.loop = true; node.start(); node.stop(ctx.currentTime + once * 5); } else node.start();
      node.onended = () => { node = null; setPlaying($("flag-play"), false, name); };
      setPlaying($("flag-play"), true, name);
    } catch { toast("This recording didn’t load. Press play to try again."); }
    finally { $("flag-play").classList.remove("busy"); }
  };
  load().catch(() => { $("flag-print").hidden = true; });
  if (shared) { document.querySelector(".flag").scrollIntoView({ block: "center" }); }
}
const open = () => { if (!checked) { checked = true; checkStations(); showFlag(); } };
if (query.has("clip")) open();
else new IntersectionObserver((e, o) => { if (e.some(x => x.isIntersecting)) { o.disconnect(); open(); } }, { rootMargin: "600px" }).observe($("live"));
setInterval(() => { if (checked && !document.hidden) checkStations(); }, 120000);
})();
