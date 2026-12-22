(() => {
"use strict";
const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
const ICONS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="i-play" d="M7 4.5v15l12.5-7.5z"/><path class="i-pause" d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/></svg>';
const NAMES = { blue: "Blue whale", fin: "Fin whale", humpback: "Humpback whale", unsettled: "Not settled", quiet: "Quiet day" };
const LISTEN = { low: "Two minutes, played 12 times faster because it is so low.", song: "Thirty seconds at real speed." };
const TELL = {
  blue: "Look for long bars that slope gently down. Each is one call, lasting 10 to 20 seconds in real life.",
  fin: "Look for the row of short, dark strokes low on the picture. Each is a pulse of about one second.",
  humpback: "Look for curves and hooks. Humpbacks sing in notes that bend.",
  quiet: "Our software found nothing on this day, so we kept it for comparison."
};
const CREDIT = {
  mbari: ["Monterey Bay", "Monterey Bay Aquarium Research Institute, Pacific Ocean Sound Recordings", "https://docs.mbari.org/pacific-sound/", "CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"],
  nrs: ["Ocean Noise Reference Stations", "NOAA and U.S. National Park Service", "https://doi.org/10.25921/M5WM-NC97", "public NOAA archive", ""],
  sanctsound: ["SanctSound", "NOAA Office of National Marine Sanctuaries and U.S. Navy", "https://doi.org/10.25921/saca-sp25", "public NOAA archive", ""]
};
let toastTimer;
function toast(t) { $("toast").textContent = t; $("toast").classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.remove("show"), 2800); }
async function share(title, url) {
  if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ title, url }); return; } catch (e) { if (e.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { toast(url); }
}
const date = c => new Date(c.when).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const both = c => c.readers[0].filter(s => c.readers[1].includes(s));
const list = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a.at(-1);
const said = a => list(a.map(s => "a " + NAMES[s].toLowerCase()));
function verdict(c) {
  const seen = both(c);
  if (c.kind === "quiet") return seen.length ? ["Picked as a quiet day, but listen again.", `Our software missed it. Both AI readers saw ${said(seen)}${c.mode === "low" && seen.join() === "humpback" ? ", higher than this clip can play" : ""}.`] : ["We think there’s no whale here.", TELL.quiet];
  if (c.kind === "unsettled") return ["We aren’t sure either.", c.note || `Our software and both AI readers said ${NAMES[c.flag].toLowerCase()}. Google’s whale detector disagreed.`];
  return [`We think it’s a ${NAMES[c.kind].toLowerCase()}.`, TELL[c.kind]];
}
let tallies = {}, playing = null;

/* One recording, large. Blind hides our answer until the visitor votes. */
function viewer(c, blind, next) {
  const root = el("div", "", "view"), print = el("div", "", "print"), ink = el("div", "", "ink"), heard = el("div", "", "ink heard"), needle = el("div", "", "needle"), seek = el("input", "", "seek");
  print.style.setProperty("--print", `url("${new URL(c.id + ".webp", document.baseURI).href}")`);
  seek.type = "range"; seek.min = 0; seek.max = 1000; seek.value = 0; seek.setAttribute("aria-label", "Position in recording");
  const hz = c.mode === "low" ? ["70 Hz", "12 Hz"] : ["900 Hz", "70 Hz"];
  print.append(ink, heard, needle, seek, el("span", "High notes, " + hz[0], "hz top"), el("span", "Low notes, " + hz[1], "hz low"));
  const deck = el("div", "", "deck"), play = el("button", "", "play"); play.type = "button"; play.innerHTML = ICONS;
  const about = el("div", "", "about"), what = el("p", "", "what"), why = el("p"), who = el("p", "", "who"), bar = el("div", "", "tally"); about.tabIndex = -1; about.setAttribute("aria-live", "polite"); about.append(what, why, who, bar);
  const answers = el("div", "", "answers"), buttons = [["whale", "Whale"], ["not", "Not a whale"], ["unsure", "Not sure"]].map(([v, t]) => { const b = el("button", t); b.type = "button"; b.dataset.v = v; answers.append(b); return b; });
  const after = el("div", "", "answers"), go = el("button", "Next sound", "next"), send = el("button", "Share"); go.type = send.type = "button"; after.append(send); if (next) after.prepend(go);
  deck.append(play, about, answers, after); root.append(print, deck);
  const sound = new Audio(); sound.preload = "none"; sound.src = c.id + ".m4a"; let frame, told = !blind;
  const name = () => told ? NAMES[c.kind] : "the recording";
  const label = on => { play.classList.toggle("on", on); play.setAttribute("aria-label", (on ? "Pause " : "Play ") + name()); };
  const at = () => { const p = sound.duration ? sound.currentTime / sound.duration : 0; print.style.setProperty("--at", p * 100 + "%"); seek.value = Math.round(p * 1000); };
  const tick = () => { at(); if (!sound.paused) frame = requestAnimationFrame(tick); };
  root.stop = () => sound.pause();
  root.play = async () => { if (playing && playing !== root) playing.stop(); playing = root; print.classList.add("started"); try { await sound.play(); } catch (e) { if (e.name !== "AbortError" && e.name !== "NotAllowedError") toast("This recording didn’t load. Check your connection and press play again."); label(false); } };
  sound.onplay = () => { label(true); cancelAnimationFrame(frame); tick(); }; sound.onpause = () => label(false);
  sound.onended = () => { sound.currentTime = 0; print.classList.remove("started"); at(); };
  play.onclick = () => sound.paused ? root.play() : sound.pause();
  seek.oninput = () => { if (sound.duration) { sound.currentTime = seek.value / 1000 * sound.duration; print.classList.add("started"); at(); } };
  function draw() {
    const t = tallies[c.id], mine = Votes.mine(c.id), v = verdict(c);
    what.textContent = told ? v[0] : "Press play, then vote."; why.textContent = told ? v[1] : LISTEN[c.mode] + " We’ll tell you what we think afterwards.";
    who.textContent = told ? `${c.place}, ${date(c)}. ${LISTEN[c.mode]} ${Votes.say(t)}` : ""; bar.replaceChildren();
    if (told && t && t.whale + t.not + t.unsure > 1) for (const [k, cls] of [["whale", ""], ["not", "no"], ["unsure", "un"]]) if (t[k]) { const i = el("i", "", cls); i.style.flex = t[k]; bar.append(i); }
    answers.hidden = blind && told; after.hidden = !told; for (const b of buttons) b.setAttribute("aria-pressed", b.dataset.v === mine); label(!sound.paused);
  }
  answers.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return; const wasBlind = !told, v = !wasBlind && Votes.mine(c.id) === b.dataset.v ? "clear" : b.dataset.v;
    for (const x of buttons) x.disabled = true;
    if (wasBlind) { told = true; draw(); (next ? go : send).focus({ preventScroll: true }); }
    try { tallies[c.id] = await Votes.cast(c.id, v, wasBlind); draw(); if (!wasBlind) toast(v === "clear" ? "Vote removed" : "Vote counted"); mark(c); }
    catch (err) { toast(err.name === "TimeoutError" || err.name === "TypeError" ? "Your vote didn’t reach us. Check your connection." : err.message); }
    finally { for (const x of buttons) x.disabled = false; }
  };
  go.onclick = () => next(); send.onclick = () => share("Is there a whale in this one?", new URL("?clip=" + c.id, location.href.split(/[?#]/)[0]).href);
  draw(); root.draw = draw; return root;
}

let clips = [], shown = [], limit = 24, kind = "all", place = "", open = null;
const tiles = new Map();
function small(c) { const t = tallies[c.id], n = t ? t.whale + t.not + t.unsure : 0; return `${c.place.split(",")[0]}, ${date(c)}` + (n ? `. ${n} ${n === 1 ? "vote" : "votes"}` : ""); }
function mark(c) { const t = tiles.get(c.id); if (t) t.lastChild.textContent = small(c); }
function tile(c) {
  if (tiles.has(c.id)) return tiles.get(c.id);
  const b = el("button", "", "tile"), img = el("img"); b.type = "button"; img.loading = "lazy"; img.alt = ""; img.width = 960; img.height = 320; img.src = c.id + ".webp";
  b.append(img, el("b", NAMES[c.kind]), el("span", small(c))); b.setAttribute("aria-expanded", "false"); b.onclick = () => show(c); tiles.set(c.id, b); return b;
}
function close() { if (!open) return; open.view.stop(); open.view.remove(); tiles.get(open.c.id).setAttribute("aria-expanded", "false"); document.querySelector(".plot .on")?.classList.remove("on"); open = null; }
function show(c, scroll) {
  const again = open && open.c === c; close(); if (again) return;
  if (!shown.includes(c)) { kind = "all"; place = $("place").value = ""; sift(); }
  while (shown.indexOf(c) >= limit) limit += 24; sheet();
  const t = tile(c), view = viewer(c, false); t.after(view); t.setAttribute("aria-expanded", "true"); open = { c, view };
  document.querySelector(`.plot [data-id="${c.id}"]`)?.classList.add("on"); view.play();
  if (scroll) t.scrollIntoView({ block: "center" }); else if (view.getBoundingClientRect().bottom > innerHeight) view.scrollIntoView({ block: "end" });
}
addEventListener("keydown", e => { if (e.key === "Escape" && open) { const t = tiles.get(open.c.id); close(); t.focus(); } });
function sheet() { const v = open?.view; $("sheet").replaceChildren(...shown.slice(0, limit).map(tile)); if (v) tiles.get(open.c.id).after(v); $("more").hidden = shown.length <= limit; }
function sift() {
  const here = clips.filter(c => !place || c.place === place); shown = here.filter(c => kind === "all" || c.kind === kind).sort((a, b) => a.when < b.when ? 1 : -1);
  $("sift").replaceChildren(...[["all", "Everything"], ...Object.entries(NAMES)].map(([k, t]) => [k, t, here.filter(c => k === "all" || c.kind === k).length]).filter(x => x[2]).map(([k, t, n]) => {
    const b = el("button", t + " "); b.type = "button"; b.append(el("span", String(n))); b.setAttribute("aria-pressed", k === kind); b.onclick = () => { close(); kind = k; limit = 24; sift(); sheet(); $("sift").querySelector("[aria-pressed=true]").focus({ preventScroll: true }); }; return b;
  }));
}
function places() { for (const p of [...new Set(clips.map(c => c.place))].sort()) $("place").append(new Option(p, p)); }
$("place").onchange = () => { close(); place = $("place").value; if (!clips.some(c => (!place || c.place === place) && (kind === "all" || c.kind === kind))) kind = "all"; limit = 24; sift(); sheet(); };
$("more").onclick = () => { const n = limit; limit += 24; sheet(); $("sheet").querySelectorAll(".tile")[n]?.focus({ preventScroll: true }); };
function years() {
  const ys = clips.map(c => +c.when.slice(0, 4)), from = Math.min(...ys), rows = Math.max(...ys) - from + 1;
  for (const k of ["blue", "fin", "humpback"]) {
    const box = el("div"), plot = el("div", "", "plot"), months = el("div", "", "months"); plot.style.setProperty("--rows", rows);
    for (let r = 0; r < rows; r++) { const b = el("b", String(from + r)); b.style.top = r * 20 + "px"; plot.append(b); }
    for (const c of clips.filter(c => c.kind === k)) {
      const d = new Date(c.when), y = d.getUTCFullYear(), b = el("button"); b.type = "button"; b.tabIndex = -1; b.dataset.id = c.id; b.title = b.ariaLabel = `${NAMES[k]}, ${date(c)}`;
      b.style.left = (d - Date.UTC(y, 0)) / (Date.UTC(y + 1, 0) - Date.UTC(y, 0)) * 100 + "%"; b.style.top = (y - from) * 20 + "px"; b.onclick = () => show(c, true); plot.append(b);
    }
    for (const m of ["Jan", "Apr", "Jul", "Oct", "Dec"]) months.append(el("span", m)); box.append(el("h3", NAMES[k]), plot, months); $("years").append(box);
  }
}
/* Half of the blind clips come from quiet days, so "whale" is never the safe guess. */
function pick(not) {
  const fresh = clips.filter(c => c !== not && !Votes.mine(c.id)), pool = fresh.length ? fresh : clips.filter(c => c !== not), quiet = pool.filter(c => c.kind === "quiet"), rest = pool.filter(c => c.kind !== "quiet");
  const from = quiet.length && (Math.random() < .5 || !rest.length) ? quiet : rest; return from[Math.random() * from.length | 0];
}
function ask(c, play) {
  const view = viewer(c, true, () => { const n = pick(c); ask(n, true); $("blind").querySelector(".about").focus({ preventScroll: true }); });
  $("blind").firstChild?.stop(); $("blind").replaceChildren(view); if (play) view.play();
}
(async () => {
  try { const r = await fetch("library.json"); if (!r.ok) throw Error(r.status); clips = (await r.json()).clips; }
  catch { $("blind").append(el("p", "The library didn’t load. Reload the page to try again.", "deck")); return; }
  const id = new URLSearchParams(location.search).get("clip"); ask(clips.find(c => c.id === id) || pick()); places(); sift(); sheet(); years();
  for (const s of new Set(clips.map(c => c.source))) { const [n, by, url, lic, lurl] = CREDIT[s], li = el("li"), a = el("a", by); a.href = url; li.append(el("b", n + ". "), a, ", "); if (lurl) { const l = el("a", lic); l.href = lurl; li.append(l, "."); } else li.append(lic + "."); $("credits").append(li); }
  try { tallies = { ...await Votes.tallies(), ...tallies }; /* a vote cast while this was loading is newer */ clips.forEach(mark); $("blind").firstChild.draw(); open?.view.draw(); } catch {}
})();
})();
