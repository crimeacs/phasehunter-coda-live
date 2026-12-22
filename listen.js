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

/* Only the hydrophones Orcasound lists publicly, at the positions it gives. */
const STATIONS = [
  { id: "rpi_orcasound_lab", name: "Orcasound Lab", note: "Haro Strait", lat: 48.5583, lon: -123.1736 },
  { id: "rpi_andrews_bay", name: "Andrews Bay", note: "San Juan Island", lat: 48.5467, lon: -123.1664 },
  { id: "rpi_north_sjc", name: "North San Juan Channel", note: "San Juan Islands", lat: 48.5913, lon: -123.0588 },
  { id: "rpi_port_townsend", name: "Port Townsend", note: "Admiralty Inlet", lat: 48.1357, lon: -122.7606 },
  { id: "rpi_bush_point", name: "Bush Point", note: "Whidbey Island", lat: 48.0337, lon: -122.604 },
  { id: "rpi_sunset_bay", name: "Sunset Bay", note: "Puget Sound", lat: 47.865, lon: -122.3339 }
];
/* These don't stream. Our server saves a few seconds from each, every hour. */
const DEEP = [
  { id: "ooi_axial_live", name: "Axial Seamount", depth: 2608, lat: 45.8168, lon: -129.7543 },
  { id: "ooi_slope_live", name: "Oregon Slope", depth: 2908, lat: 44.5152, lon: -125.3895 }
];
const ABOUT = {
  norway: "A click reached these four microphones off Norway at slightly different moments, and that tells us which way it came from. Listen for four steady beats, each from its own side. That hints at more than one animal, but can’t tell us how many, what kind or how far away.",
  salish: "These yellow microphones are underwater right now. Pick one. You will mostly hear water and boats. Sometimes a whale swims by. White arrows are ferries and working ships moving right now.",
  pacific: "Two microphones on the sea floor, nearly three kilometres down. Our software saves a few seconds from each every hour. Pick one to hear the latest."
};
const ICONS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="i-play" d="M7 4.5v15l12.5-7.5z"/><path class="i-pause" d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/></svg>';

/* One sound at a time. */
let silence = null;
function takeOver(stop) { if (silence && silence !== stop) silence(); silence = stop; }
let context;
function audio() { context = context || new (window.AudioContext || window.webkitAudioContext)(); context.resume(); return context; }
function setPlaying(button, on, name) { button.classList.toggle("on", on); button.setAttribute("aria-label", (on ? "Pause " : "Play ") + name); }

let toastTimer;
function toast(text, stay = 2600) { $("toast").textContent = text; $("toast").classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.remove("show"), stay); }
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
{
  const li = el("li"), a = el("a", "Jörg Rychen, Richard Hahnloser and colleagues, WhaleSonic, ETH Zurich"), l = el("a", "CC BY 4.0"); a.href = "https://doi.org/10.3929/ethz-b-000722140"; l.href = "https://creativecommons.org/licenses/by/4.0/";
  li.append(el("b", "Norway clicks. "), a, ", ", l, ". Directions are our own estimates."); $("credits").append(li);
}
const query = new URLSearchParams(location.search);
choose(WHALES.find(w => w.id === query.get("whale")) || WHALES.find(w => w.id === "humpback"));

/* ---------- Is it a whale? ---------- */
/* Labels come from NOAA and the studies named, not from our software. tell = the clue, and where it sits on the picture. */
const ROUNDS = [
  { id: "ship", whale: false, what: "Not a whale. It’s a ship passing by.", why: "The curves are its noise reaching the microphone twice, straight from the ship and bounced off the surface. They tighten as it gets close.", tell: ["Closest here", 53, 6], where: "Monterey Bay, California, 24 April 2020. Almost two minutes, shortened to 15 seconds." },
  { id: "sonar", whale: false, what: "Not a whale. It’s navy sonar.", why: "It sounds alive, but it runs like clockwork. The same pattern came back every 57 seconds.", tell: ["This pattern repeats", 45, 78], where: "Monterey Bay, California, 6 October 2019." },
  { id: "sperm", whale: true, what: "A whale. Sperm whales talk in clicks.", why: "It sounds like a machine, but the clicks come in short, uneven bursts. Whales trade these patterns with each other.", tell: ["Each dark line is a click", 50, 80], where: "Off Dominica, eastern Caribbean, 13 April 2018." },
  { id: "fish", whale: false, what: "Not a whale. It’s a fish, humming.", why: "Male midshipman fish hum one steady note to attract females, sometimes for hours. Nothing rises or falls.", tell: ["The same note, holding steady", 50, 5], where: "Channel Islands, California, 26 April 2019. Played twice as fast." },
  { id: "right", whale: true, what: "A whale. It’s a right whale calling.", why: "Look for the swoop. Each call slides upward in about a second.", tell: ["Swooping up", 27, 60], where: "Off Massachusetts, 29 March 2009. Played twice as fast." }
];
const guessSound = new Audio(); guessSound.preload = "none";
const guessPrint = $("guess-print");
let round = 0, answers = [], guessFrame;
const stopGuess = () => guessSound.pause();
function guessProgress() { guessPrint.style.setProperty("--at", (guessSound.duration ? guessSound.currentTime / guessSound.duration * 100 : 0) + "%"); if (!guessSound.paused) guessFrame = requestAnimationFrame(guessProgress); }
async function playGuess() {
  takeOver(stopGuess); guessPrint.classList.add("started");
  try { await guessSound.play(); } catch (e) { if (e.name !== "AbortError") toast("This sound didn’t load. Check your connection and press play again."); }
}
guessSound.onplay = () => { setPlaying($("guess-play"), true, "the sound"); cancelAnimationFrame(guessFrame); guessProgress(); };
guessSound.onpause = () => setPlaying($("guess-play"), false, "the sound");
guessSound.onended = () => { guessSound.currentTime = 0; guessPrint.classList.remove("started"); guessProgress(); };
$("guess-play").onclick = () => guessSound.paused ? playGuess() : guessSound.pause();
function showScore() {
  [...$("guess-score").children].forEach((li, i) => {
    li.className = i < answers.length ? (answers[i] ? "right" : "wrong") : i === round ? "now-on" : "";
    li.setAttribute("aria-label", `Sound ${i + 1}` + (i < answers.length ? (answers[i] ? ", you were right" : ", you were wrong") : ""));
  });
}
function openRound(n, play) {
  round = n; const r = ROUNDS[n]; guessSound.pause(); guessSound.src = `assets/sounds/guess/${r.id}.m4a`; guessPrint.classList.remove("started");
  guessPrint.style.setProperty("--print", `url("${new URL(`assets/sounds/guess/${r.id}.webp`, document.baseURI).href}")`); guessPrint.style.setProperty("--at", "0%");
  $("guess-what").textContent = n ? "What made this one?" : "Five real sounds from the sea.";
  $("guess-why").textContent = n ? "" : "Some are whales. Some only sound like one. Press play, then choose."; $("guess-where").textContent = "";
  $("guess-tell").hidden = true; $("guess-answers").hidden = false; $("guess-after").hidden = true; showScore();
  if (play) playGuess();
}
function answer(said) {
  const r = ROUNDS[round], right = said === r.whale, last = round === ROUNDS.length - 1; answers.push(right);
  $("guess-what").textContent = (last ? `You got ${answers.filter(Boolean).length} of ${ROUNDS.length}. ` : right ? "Right! " : "Good guess, but no. ") + (last ? "This one is a right whale calling." : r.what); $("guess-why").textContent = r.why; $("guess-where").textContent = r.where;
  const tell = $("guess-tell"); tell.textContent = r.tell[0]; tell.style.setProperty("--x", r.tell[1] + "%"); tell.style.setProperty("--y", r.tell[2] + "%"); tell.hidden = false;
  $("guess-answers").hidden = true; $("guess-after").hidden = false; $("guess-share").hidden = !last; $("guess-next").textContent = last ? "Play again" : "Next sound"; showScore();
  $("guess-next").focus({ preventScroll: true });
}
$("guess-answers").onclick = e => { const b = e.target.closest("button"); if (b) answer(b.dataset.a === "yes"); };
$("guess-next").onclick = () => { const again = round === ROUNDS.length - 1; if (again) answers = []; openRound(again ? 0 : round + 1, true); $("guess-text").focus({ preventScroll: true }); };
$("guess-share").onclick = () => share(`I got ${answers.filter(Boolean).length} of ${ROUNDS.length}. Can you tell a whale from a ship?`, location.href.split(/[?#]/)[0] + "#proof");
for (let i = 0; i < ROUNDS.length; i++) $("guess-score").append(el("li", String(i + 1)));
openRound(0);
{
  const li = el("li"), a = el("a", "NOAA Office of National Marine Sanctuaries and U.S. Navy, SanctSound"); a.href = "https://doi.org/10.25921/saca-sp25";
  li.append(el("b", "Ship, sonar and fish. "), a, ", public NOAA archive."); $("credits").append(li);
}

/* ---------- Live ---------- */
const canvas = $("water"), g = canvas.getContext("2d");
const IDLE = "Pick a yellow microphone to listen.";
let live = null, analyser, liveNode, drawTimer, checked = false;
function sizeWater() {
  canvas.width = canvas.clientWidth; canvas.height = canvas.clientHeight;
  g.fillStyle = "#07343c"; g.fillRect(0, 0, canvas.width, canvas.height);
}
sizeWater(); addEventListener("resize", () => { if (canvas.width !== canvas.clientWidth) sizeWater(); });
function draw() {
  if (!live || !analyser || live.media.paused) return;
  const bins = new Float32Array(analyser.frequencyBinCount), h = canvas.height, w = canvas.width, step = 2;
  analyser.getFloatFrequencyData(bins);
  g.drawImage(canvas, step, 0, w - step, h, 0, 0, w - step, h);
  const hzPerBin = analyser.context.sampleRate / analyser.fftSize, rows = 48, tall = h / rows, level = new Float32Array(rows);
  for (let r = 0; r < rows; r++) {                         // 100 Hz to 10 kHz, log scale, lowest at the bottom
    const from = Math.floor(100 * Math.pow(100, 1 - (r + 1) / rows) / hzPerBin), to = Math.max(from + 1, Math.ceil(100 * Math.pow(100, 1 - r / rows) / hzPerBin));
    let sum = 0; for (let b = from; b < to; b++) sum += Math.max(-140, bins[b]);
    level[r] = sum / (to - from);
  }
  // Compare each pitch with its own recent average, so a steady hum fades and new sounds stand out.
  // The first second only sets that average.
  live.seen = (live.seen || 0) + 1;
  live.floor = live.floor || level.slice(); live.now = live.now || level.slice();
  let loud = 0;
  const rate = live.seen < 25 ? 1 / live.seen : .008;
  for (let r = 0; r < rows; r++) {
    live.now[r] += (level[r] - live.now[r]) * .45;
    live.floor[r] += (level[r] - live.floor[r]) * rate;
    const v = live.seen < 25 ? 0 : Math.pow(Math.max(0, Math.min(1, (live.now[r] - live.floor[r] - 1.5) / 14)), .9);
    g.fillStyle = `rgb(${7 + 207 * v | 0},${52 + 181 * v | 0},${60 + 168 * v | 0})`;
    g.fillRect(w - step, Math.floor(r * tall), step, Math.ceil(tall));
    loud += v;
  }
  live.peak = Math.max(.02, loud / rows, (live.peak || 0) * .995);
  if (live.seen % 2) window.Sea.level(live.seen < 30 ? 0 : loud / rows / live.peak);   // rings on the sea floor: loudness, moment by moment
}
let library;
function loadHls() {
  return library = library || new Promise((ok, no) => { const s = el("script"); s.src = "assets/hls-1.7.5.light.min.js"; s.onload = () => ok(window.Hls); s.onerror = () => { library = null; no(); }; document.head.append(s); });
}
function stopLive() {
  if (!live) return;
  clearInterval(drawTimer); clearTimeout(live.timeout); live.hls?.destroy(); live.media.pause(); live.media.removeAttribute("src"); liveNode?.disconnect(); liveNode = analyser = null;
  live.button.classList.remove("on", "busy"); live.button.setAttribute("aria-pressed", "false"); live = null; $("live-status").textContent = IDLE; showLive(); sizeWater(); window.Sea.stop(); window.Clicks.time(-1);
}
async function latest(node) {
  const r = await fetch(`${STREAM}/${node}/latest.txt`, { cache: "no-store" });
  const folder = (await r.text()).trim();
  if (!r.ok || !/^\w+$/.test(folder)) throw Error("offline");
  return `${STREAM}/${node}/hls/${folder}/live.m3u8`;
}
async function playLive(station) {
  const { id: node, name, button } = station;
  if (live?.node === node) { stopLive(); return; }
  stopLive(); takeOver(stopLive);
  const me = live = { node, button, media: new Audio() };
  window.Sea.play(node);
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
      clearTimeout(me.timeout); button.classList.remove("busy"); clearInterval(drawTimer); drawTimer = setInterval(draw, 40); status();
    };
    me.media.onwaiting = () => { if (live === me) $("live-status").textContent = `Waiting for more sound from ${name}…`; };
    const status = () => {
      if (live !== me) return;
      const at = me.hls?.playingDate, lag = at && Math.max(0, Math.round((Date.now() - at) / 1000));
      $("live-status").textContent = `${name}, live` + (lag && lag < 600 ? `, ${lag} seconds behind` : "") + nearestShip(station);
    };
    await me.media.play();
  } catch (e) { if (e?.name !== "AbortError") fail(); }
}
/* Past visits: half a minute from Orcasound's archive, cut out of the day's playlist here in the browser */
const VISITS = { bigg: ["Bigg’s orcas", "the kind that hunts seals"], resident: ["Southern Resident orcas", "the kind that eats fish"], humpback: ["Humpback whale", ""] };
const seattle = (t, o) => new Date(t * 1000).toLocaleString("en-US", { timeZone: "America/Los_Angeles", ...o });
async function cutOut(visit, seconds) {
  const root = `https://audio-orcasound-net.s3.amazonaws.com/`, q = `${visit.node}/hls/`, at = visit.play;
  const list = await (await fetch(`${root}?list-type=2&prefix=${q}&delimiter=/&start-after=${q}${Math.floor(at) - 90000}&max-keys=200`)).text();
  const folder = Math.max(...[...list.matchAll(/hls\/(\d{9,11})\/</g)].map(m => +m[1]).filter(t => t <= at)); if (!isFinite(folder)) throw Error("gone");
  const r = await fetch(`${root}${q}${folder}/live.m3u8`); if (!r.ok) throw Error(r.status);
  let t = folder, lead = 0; const keep = [];
  for (const m of (await r.text()).matchAll(/#EXTINF:([\d.]+),\s*(?:#EXT-X-PROGRAM-DATE-TIME:(\S+)\s*)?([\w.-]+\.ts)/g)) {
    if (m[2]) t = Date.parse(m[2].replace(/([+-]\d\d)(\d\d)$/, "$1:$2")) / 1000;
    if (t + +m[1] > at && t < at + seconds) { if (!keep.length) lead = Math.max(0, at - t); keep.push(`#EXTINF:${m[1]},\n${root}${q}${folder}/${m[3]}`); }
    t += +m[1];
  }
  if (!keep.length) throw Error("gone");
  return { lead, url: URL.createObjectURL(new Blob([`#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:11\n#EXT-X-PLAYLIST-TYPE:VOD\n${keep.join("\n")}\n#EXT-X-ENDLIST\n`], { type: "application/vnd.apple.mpegurl" })) };
}
async function playPast(visit, seconds, button) {
  if (live?.node === visit.id) { stopLive(); return; }
  stopLive(); takeOver(stopLive);
  const me = live = { node: visit.id, past: visit, button, media: new Audio() }, name = visit.station.replace("Beach Camp at ", "");
  me.media.crossOrigin = "anonymous"; button.classList.add("on", "busy"); button.setAttribute("aria-pressed", "true"); showLive();
  $("live-status").textContent = `Finding the whales at ${name}…`;
  const fail = () => { if (live !== me) return; stopLive(); $("live-status").textContent = "That recording didn’t load. Press it again, or try another."; };
  me.timeout = setTimeout(fail, 25000); const ctx = audio();
  try {
    const [cut, Hls] = await Promise.all([cutOut(visit, seconds), loadHls()]); if (live !== me) return;
    if (Hls.isSupported()) {
      me.hls = new Hls({ startPosition: cut.lead }); me.hls.on(Hls.Events.ERROR, (_, e) => { if (e.fatal) fail(); }); me.hls.loadSource(cut.url); me.hls.attachMedia(me.media);
      liveNode = ctx.createMediaElementSource(me.media); analyser = ctx.createAnalyser(); analyser.fftSize = 4096; analyser.smoothingTimeConstant = .3; liveNode.connect(analyser); analyser.connect(ctx.destination);
    } else { me.media.src = cut.url; me.media.addEventListener("loadedmetadata", () => { me.media.currentTime = cut.lead; }, { once: true }); }
    me.media.onplaying = () => { if (live !== me) return; clearTimeout(me.timeout); button.classList.remove("busy"); clearInterval(drawTimer); drawTimer = setInterval(draw, 40); $("live-status").textContent = `${name}, recorded ${seattle(visit.play, { month: "long", day: "numeric" })}`; };
    me.media.ontimeupdate = () => { if (live === me && me.media.currentTime > cut.lead + seconds) stopLive(); };
    me.media.onended = () => { if (live === me) stopLive(); };
    await me.media.play();
  } catch (e) { if (e?.name !== "AbortError") fail(); }
}
async function showPast() {
  let d; try { const r = await fetch(API + "/heard"); if (!r.ok) return; d = await r.json(); } catch { return; }
  const list = (d.events || []).filter(v => VISITS[v.group || v.kind] || v.kind === "orca").slice(0, 5); if (!list.length) return;
  $("past-list").replaceChildren(...list.map(v => {
    const [kind, note] = VISITS[v.group || v.kind] || ["Orcas", ""], pods = v.pods.length ? `${v.pods.length > 1 ? v.pods.slice(0, -1).join(", ") + " and " : ""}${v.pods.at(-1)} pod${v.pods.length > 1 ? "s" : ""}` : note;
    const li = el("li"), b = el("button"), i = el("i"), t = el("span"); b.type = "button"; b.setAttribute("aria-pressed", "false"); i.innerHTML = ICONS;
    t.append(el("b", kind + (pods ? `, ${pods}` : "")), el("span", `${v.station.replace("Beach Camp at ", "")}, ${seattle(v.play, { month: "long", day: "numeric" })} at ${seattle(v.play, { hour: "numeric", minute: "2-digit" }).toLowerCase()}`));
    b.append(i, t); b.onclick = () => playPast(v, d.seconds || 30, b); li.append(b); return li;
  }));
  $("past").hidden = false;
}
showPast();
/* Latest saved seconds from a deep station */
async function playDeep(s) {
  if (live?.node === s.id) { stopLive(); return; }
  stopLive(); takeOver(stopLive);
  const me = live = { node: s.id, button: s.button, media: { paused: false, pause() { try { me.source?.stop(); } catch {} }, removeAttribute() {} } };
  s.button.classList.add("on", "busy"); s.button.setAttribute("aria-pressed", "true"); window.Sea.play(s.id);
  $("live-status").textContent = `Fetching the latest from ${s.name}…`;
  const ctx = audio();
  try {
    const item = s.item, r = await fetch(`${API}/dataset/clip/${item.sample_id}.wav`); if (!r.ok) throw Error(r.status);
    const buffer = await ctx.decodeAudioData(await r.arrayBuffer()); if (live !== me) return;
    let peak = 1e-6; for (const v of buffer.getChannelData(0)) peak = Math.max(peak, Math.abs(v));
    me.source = ctx.createBufferSource(); me.source.buffer = buffer; liveNode = ctx.createGain(); liveNode.gain.value = Math.min(40, .6 / peak);
    analyser = ctx.createAnalyser(); analyser.fftSize = 4096; analyser.smoothingTimeConstant = .3; me.source.connect(liveNode); liveNode.connect(analyser); analyser.connect(ctx.destination);
    me.source.onended = () => { if (live === me) stopLive(); }; me.source.start();
    drawTimer = setInterval(draw, 40); s.button.classList.remove("busy");
    $("live-status").textContent = `${s.name}, recorded ${ago(item.recording_utc || item.timestamp_utc)}`;
  } catch { if (live === me) { stopLive(); $("live-status").textContent = `The latest from ${s.name} didn’t load. Press it again to retry.`; } }
}
/* Six saved seconds from the Norway microphones, with one beat on its own if asked */
let clicks, from = 0;
async function playClicks(at) {
  stopLive(); takeOver(stopLive); from = 0;
  const button = $("clicks-play"), note = $("clicks-note"), me = live = { node: "norway", button, media: { pause() { try { me.source?.stop(); } catch {} cancelAnimationFrame(me.frame); note.textContent = "Or pick one beat"; }, removeAttribute() {} } };
  button.classList.add("on"); button.setAttribute("aria-pressed", "true"); const ctx = audio();
  try {
    if (!clicks) { note.textContent = "Loading…"; const r = await fetch("assets/sounds/norway.m4a"); if (!r.ok) throw Error(r.status); const b = await ctx.decodeAudioData(await r.arrayBuffer()); let peak = 1e-6; for (const v of b.getChannelData(0)) peak = Math.max(peak, Math.abs(v)); clicks = { b, gain: Math.min(40, .6 / peak) }; if (live !== me) return; }
    const { b, gain } = clicks, only = window.Clicks.solo, start = ctx.currentTime + .03; me.source = ctx.createBufferSource(); me.source.buffer = b; liveNode = ctx.createGain(); liveNode.gain.value = only === null ? gain : 0;
    if (only !== null) for (const t of window.Clicks.times(only)) if (t > at + .02) { const g = liveNode.gain, w = start + t - at; g.setValueAtTime(0, w - .008); g.linearRampToValueAtTime(gain, w - .004); g.setValueAtTime(gain, w + .05); g.linearRampToValueAtTime(0, w + .08); }
    me.source.connect(liveNode); liveNode.connect(ctx.destination); me.source.onended = () => { if (live === me) stopLive(); }; me.source.start(start, at); note.textContent = only === null ? "Playing all 44" : only < 0 ? "Playing only the others" : "Playing one beat";
    me.now = () => Math.min(6, Math.max(at, at + ctx.currentTime - start - (ctx.outputLatency || 0)));
    const step = () => { if (live !== me) return; window.Clicks.time(me.now()); me.frame = requestAnimationFrame(step); }; step();
  } catch { if (live === me) { stopLive(); note.textContent = "That didn’t load. Press to retry."; } }
}
$("clicks-play").onclick = () => live?.node === "norway" ? stopLive() : playClicks(from);
window.Clicks.init($("around"), $("rows"), {
  seek(t) { t = Math.min(t, 5.9); if (live?.node === "norway") playClicks(t); else { from = t; window.Clicks.time(t); } },
  solo() { playClicks(live?.node === "norway" && live.now ? live.now() : from); }
});
for (const s of [...STATIONS, ...DEEP]) {
  const b = s.button = el("button"); b.type = "button"; b.setAttribute("aria-pressed", "false");
  const i = el("i"); i.innerHTML = ICONS; const t = el("span"); s.sub = el("span", s.note || ""); t.append(el("b", s.name), s.sub); b.append(i, t);
  b.onclick = () => s.depth ? playDeep(s) : playLive(s); b.disabled = true; s.place = s.depth ? "pacific" : "salish"; $("stations").append(b);
  window.Sea.pin({ ...s, el: b });
}
/* Proof that it is live: when did each microphone last send sound? The stream's own timestamps answer that. */
let skew = 0;                                                            // visitor clocks can be wrong, so borrow the server's
fetch("favicon.svg", { method: "HEAD", cache: "no-store" }).then(r => { const d = Date.parse(r.headers.get("Date")); if (d) skew = d - Date.now(); }).catch(() => {});
const now = () => Date.now() + skew;
async function heard(s) {
  const r = await fetch(s.stream, { method: "HEAD", cache: "no-store" }), at = Date.parse(r.headers.get("Last-Modified"));
  if (!r.ok || !at) throw 0;
  if (s.at && at > s.at) { s.button.classList.remove("fresh"); void s.button.offsetWidth; s.button.classList.add("fresh"); }   // new sound just arrived
  s.at = at; return now() - at < 180000;
}
const TITLES = { salish: "Now listen to the ocean, live.", pacific: "Listen from the deep sea floor.", norway: "See where each click came from." };
function showLive() {
  const place = sea.dataset.place, on = STATIONS.filter(s => !s.button.disabled), box = $("now");
  for (const s of on) if (s.at) s.sub.textContent = `Live, sound from ${Math.max(1, Math.round((now() - s.at) / 1000))} s ago`;
  if (live?.past) {
    box.dataset.live = "no"; $("now-state").textContent = "Not live."; $("now-time").textContent = "You’re hearing a recording.";
  } else if (place === "salish") {
    box.dataset.live = !asked ? "wait" : on.length ? "yes" : "no";
    $("now-state").textContent = !asked ? "Checking the microphones" : on.length ? "Live now" : "No microphone is streaming right now";
    $("now-time").textContent = on.length ? `${new Date(now()).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles" }).toLowerCase()} in Seattle. ${on.length} microphone${on.length > 1 ? "s" : ""} streaming${ships.length ? `, ${ships.length} ship${ships.length > 1 ? "s" : ""} moving` : ""}.` : "";
  } else {
    box.dataset.live = "no"; $("now-state").textContent = "Not live.";
    const t = DEEP.map(s => s.item && Date.parse(s.item.recording_utc || s.item.timestamp_utc)).filter(Boolean);
    $("now-time").textContent = place === "norway" ? "Recorded 29 December 2023." : t.length ? `Newest recording: ${ago(new Date(Math.max(...t)).toISOString())}.` : "Saved every hour.";
  }
}
let asked = false;
async function checkStations() {
  await Promise.all([...STATIONS.map(async s => {
    let on = false;
    try { s.stream = await latest(s.id); on = await heard(s); } catch { on = false; }
    if (live?.node === s.id) return;
    s.button.disabled = !on; s.sub.textContent = on ? s.note : "Offline right now";
  }), (async () => {
    let items = []; try { items = (await (await fetch(API + "/feed")).json()).items || []; } catch {}
    for (const s of DEEP) {
      if (live?.node === s.id) continue;
      const when = i => i.recording_utc || i.timestamp_utc, found = items.filter(i => i.preset === s.id && /^[\w-]{1,160}$/.test(i.sample_id || "")).sort((a, b) => Date.parse(when(b)) - Date.parse(when(a)))[0];
      s.item = found || s.item; s.button.disabled = !s.item;
      s.sub.textContent = `${s.depth.toLocaleString("en-US")} m down` + (s.item ? `, ${ago(when(s.item))}` : ", no recording right now");
    }
  })()]);
  asked = true; showLive(); window.Sea.refresh();
}
/* While the sea is on screen, ask twice a minute and count in between. */
let watching = false;
new IntersectionObserver(e => { watching = e[e.length - 1].isIntersecting; }).observe($("sea"));
setInterval(() => { if (watching && !document.hidden) showLive(); }, 1000);
setInterval(() => { if (watching && !document.hidden) for (const s of STATIONS) if (!s.button.disabled) heard(s).catch(() => {}); }, 30000);   // Orcasound is run by volunteers: ask gently

/* Ships. Only ferries and working vessels are named; private boats are left out. */
const KINDS = { ferry: "ferry", passenger: "passenger ship", cargo: "cargo ship", tanker: "tanker", tug: "tug" };
let ships = [];
async function checkShips() {
  const found = new Map();
  await Promise.all(["orcasound_lab_live", "orcasound_bush_point_live"].map(async p => {
    try { for (const v of (await (await fetch(API + "/ships?preset=" + p)).json()).vessels || []) if (KINDS[v.ship_type] && v.sog_knots > 1 && isFinite(v.lat) && isFinite(v.lon) && v.name) found.set(v.mmsi, v); } catch {}
  }));
  ships = [...found.values()].map(v => ({ lat: v.lat, lon: v.lon, knots: v.sog_knots, course: v.cog_deg || 0, kind: KINDS[v.ship_type],
    name: v.name.replace(/\s*\(.*/, "").toLowerCase().replace(/(^|[\s-])\S/g, m => m.toUpperCase()).replace(/ Of /g, " of ").replace(/\b(Bc|Cl)\b/g, m => m.toUpperCase()) }));
  window.Sea.ships(ships);
}
function nearestShip(s) {
  const km = v => Math.hypot((v.lat - s.lat) * 111.2, (v.lon - s.lon) * 111.2 * Math.cos(s.lat * Math.PI / 180)), v = [...ships].sort((a, b) => km(a) - km(b))[0];
  return v ? `. Nearest working ship: ${v.name}, ${Math.max(1, Math.round(km(v)))} km away` : "";
}

/* The sea itself */
const sea = $("sea"), press = (group, v) => { for (const b of $(group).children) b.setAttribute("aria-pressed", b.dataset.v === v); };
let solid = window.Sea.init($("scene")), map = false;
function flatten() { solid = false; sea.classList.add("flat"); for (const s of [...STATIONS, ...DEEP]) s.button.hidden = s.place !== sea.dataset.place; }
async function goTo(place, intro) {
  sea.dataset.place = place; press("sea-place", place); $("sea-about").textContent = ABOUT[place]; $("live-title").textContent = TITLES[place]; showLive();
  if (place === "norway") return;
  if (!solid) return flatten();
  try { await window.Sea.show(place, map, intro); } catch { flatten(); }
}
for (const b of $("sea-place").children) b.onclick = () => { stopLive(); goTo(b.dataset.v); };
for (const b of $("sea-angle").children) b.onclick = () => { map = b.dataset.v === "map"; press("sea-angle", b.dataset.v); window.Sea.view(map); };
$("scene").addEventListener("turned", () => { map = false; for (const b of $("sea-angle").children) b.setAttribute("aria-pressed", "false"); });
$("scene").addEventListener("lost", flatten);
$("sea-about").textContent = ABOUT.salish; $("live-status").textContent = IDLE;
new IntersectionObserver((e, o) => { if (e.some(x => x.isIntersecting)) { o.disconnect(); goTo("salish", true); } }, { threshold: .15 }).observe(sea);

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
function credit(preset) {
  const link = (text, href) => { const a = el("a", text); a.href = href; return a; };
  if (preset.startsWith("orcasound_")) return ["Sound by ", link("Orcasound", "https://www.orcasound.net/"), ", ", link("CC BY-NC-SA 4.0", "https://creativecommons.org/licenses/by-nc-sa/4.0/"), ". We cut and filtered it."];
  if (preset.startsWith("ooi_")) return ["Sound by the ", link("Ocean Observatories Initiative", "https://oceanobservatories.org/"), ". We cut and filtered it."];
  return [];
}
async function showFlag() {
  const id = query.get("clip"), shared = id && /^[\w-]{1,160}$/.test(id);
  let item;
  for (let go = 0; !item; go++) try {
    const r = await fetch(API + (shared ? "/dataset/replay/" + id : "/latest_whale")), data = await r.json();
    if (!r.ok) throw Error(r.status);
    item = shared ? data : data.latest_candidate; if (!item) return;
  } catch (e) {
    if (go < 2 && e.message !== "404") { await new Promise(r => setTimeout(r, 1500)); continue; }
    if (shared) toast(e.message === "404" ? "We don’t have that shared recording any more. Here are some others." : "That shared recording didn’t load. Reload the page to try again.", 12000);
    return;
  }
  if (!item) return;
  const call = "selected_call" in item ? (item.selected_call?.kind === "call" ? item.selected_call : null) : item.whale_calls?.candidates?.[0], coda = item.detection_review?.coda_candidate;
  const withdrawn = (!call && !coda) || item.duplicate_excluded || ["vessel", "false_positive"].includes(item.human_label);
  const kind = call && BAND[call.species] ? call.species : "coda", band = BAND[kind], speed = band[2];
  const name = withdrawn ? "Recording no longer flagged" : call ? "Possible " + call.name.toLowerCase() : "Possible sperm whale clicks";
  const when = item.archive_date ? item.archive_date + "T00:00:00Z" : item.recording_utc || item.utc_timestamp;
  const depth = item.depth_m ? `, ${Math.round(item.depth_m).toLocaleString("en-US")} metres down` : "";
  $("flag-title").textContent = shared ? name : (item.is_live ? "Latest from our software: " : "From the archive: ") + name.toLowerCase();
  const saidWhen = item.archive_date ? new Date(when).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : ago(when);
  $("flag-where").textContent = `${item.station_name}${depth}, ${saidWhen}.`;
  $("flag-note").textContent = (withdrawn ? "Our software or a reviewer has since ruled this one out. " : item.human_label === "confirmed" ? "A listener marked this as a whale. The species isn’t verified. " : "No person has confirmed it yet. ") + (speed > 1 ? `Played ${speed} times faster${speed === 10 ? " and repeated, because the call is very low and brief" : ""}.` : "");
  $("flag-credit").replaceChildren(...credit(item.preset || ""));
  if (!withdrawn && item.sonar?.status === "flagged") $("flag-note").textContent += " It also picked up sonar-like pings in this clip, so be extra careful with this one.";
  $("flag").hidden = false; setPlaying($("flag-play"), false, name);
  const link = new URL("?clip=" + (item.sample_id || id), location.href.split(/[?#]/)[0]).href;
  const clip = item.sample_id || id, buttons = [...$("flag-votes").querySelectorAll("button")];
  const showVotes = t => { $("flag-tally").textContent = Votes.say(t); for (const b of buttons) b.setAttribute("aria-pressed", Votes.mine(clip) === b.dataset.v); };
  let voted = false; showVotes(); Votes.tallies().then(t => { if (!voted) showVotes(t[clip.toLowerCase()]); }).catch(() => {});
  $("flag-votes").onclick = async e => {
    const b = e.target.closest("button"); if (!b) return; voted = true; for (const x of buttons) x.disabled = true;
    try { showVotes(await Votes.cast(clip, Votes.mine(clip) === b.dataset.v ? "clear" : b.dataset.v)); } catch (err) { toast(err.name === "TimeoutError" || err.name === "TypeError" ? "Your vote didn’t reach us. Check your connection." : err.message); }
    finally { for (const x of buttons) x.disabled = false; }
  };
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
const open = () => { if (!checked) { checked = true; checkStations(); checkShips(); showFlag(); } };
if (query.has("clip")) open();
else new IntersectionObserver((e, o) => { if (e.some(x => x.isIntersecting)) { o.disconnect(); open(); } }, { rootMargin: "600px" }).observe($("live"));
setInterval(() => { if (checked && !document.hidden) { checkStations(); checkShips(); } }, 120000);
window.Page = { $, el, takeOver, setPlaying, toast };   // shared with wall.js
})();
