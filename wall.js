"use strict";
/* 100 recordings people labelled, and what our software said about each. Labels: NOAA. Drawn at random within each outcome. */
{
  const { $, el, takeOver, setPlaying, toast } = window.Page;
  const sound = new Audio(), box = $("one"), pic = $("one-print"), button = $("one-play"); let on, frame, all = [];
  sound.preload = "none";
  const SAY = {
    "11": ["A humpback, and our software found it.", "Look for short curves and hooks."],
    "10": ["Our software missed this one.", "Researchers marked a humpback in this recording. It may be faint or brief."],
    "00": ["No humpback, and it wasn’t fooled.", "This is the ocean with no humpback marked."],
    "01": ["Our software was fooled.", "It said humpback. Researchers marked none here."]
  };
  const day = d => new Date(d + "T12:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const stop = () => sound.pause();
  function move() { pic.style.setProperty("--at", (sound.duration ? sound.currentTime / sound.duration * 100 : 0) + "%"); if (!sound.paused) frame = requestAnimationFrame(move); }
  async function play() {
    takeOver(stop); pic.classList.add("started");
    try { await sound.play(); } catch (e) { if (e.name !== "AbortError") toast("This recording didn’t load. Check your connection and press play again."); }
  }
  sound.onplay = () => { setPlaying(button, true, "the recording"); cancelAnimationFrame(frame); move(); };
  sound.onpause = () => setPlaying(button, false, "the recording");
  sound.onended = () => { sound.currentTime = 0; pic.classList.remove("started"); move(); };
  button.onclick = () => sound.paused ? play() : sound.pause();
  pic.onclick = e => { if (!sound.duration) return; const r = pic.getBoundingClientRect(); sound.currentTime = (e.clientX - r.left) / r.width * sound.duration; pic.classList.add("started"); move(); };
  function open(tile) {
    const [id, whale, said, place, when] = tile.clip, [what, why] = SAY[`${whale}${said}`];
    on?.setAttribute("aria-pressed", "false"); on = tile; tile.setAttribute("aria-pressed", "true"); for (const t of all) t.tabIndex = t === tile ? 0 : t.dataset.first && t.parentNode !== tile.parentNode ? 0 : -1;
    sound.pause(); sound.src = `assets/wall/${id}.m4a`; pic.classList.remove("started"); pic.style.setProperty("--at", "0%");
    pic.style.setProperty("--print", `url("${new URL(`assets/wall/${id}.webp`, document.baseURI).href}")`);
    $("one-what").textContent = what; $("one-why").textContent = why; $("one-where").textContent = `${place}, ${day(when)}`;
    box.hidden = false; play();
  }
  function keys(e) {
    const list = [...e.currentTarget.children], i = list.indexOf(document.activeElement), wide = getComputedStyle(e.currentTarget).gridTemplateColumns.split(" ").length;
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + wide, ArrowUp: i - wide, Home: 0, End: list.length - 1 }[e.key];
    if (i < 0 || to === undefined) return; e.preventDefault(); if (list[to]) { for (const t of list) t.tabIndex = -1; list[to].tabIndex = 0; list[to].focus(); }
  }
  async function build() {
    let clips; try { const r = await fetch("assets/wall/wall.json"); if (!r.ok) throw 0; clips = await r.json(); } catch { return; }
    clips.forEach((clip, k) => {
      const [, whale, said, place, when] = clip, home = $(whale ? "wall-whale" : "wall-none"), b = el("button"); b.type = "button"; b.clip = clip;
      b.style.cssText = `--x:${k % 10 / 9 * 100}%;--y:${Math.floor(k / 10) / 9 * 100}%;--i:${home.children.length}`;
      if (said) b.className = "said"; if (!home.children.length) b.dataset.first = "1"; b.tabIndex = home.children.length ? -1 : 0;
      b.setAttribute("aria-pressed", "false"); b.setAttribute("aria-label", `${SAY[`${whale}${said}`][0]} ${place}, ${day(when)}`); b.onclick = () => open(b); home.append(b); all.push(b);
    });
    const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("asked"); seen.unobserve(e.target); } }), { threshold: .3 });
    for (const id of ["wall-whale", "wall-none"]) { $(id).onkeydown = keys; seen.observe($(id)); }
  }
  const near = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { near.disconnect(); build(); } }, { rootMargin: "1200px" }); near.observe($("tested"));
  const li = el("li"), a = el("a", "NOAA Pacific Islands Fisheries Science Center, Pacific Islands Passive Acoustic Network"); a.href = "https://doi.org/10.25921/Z787-9Y54";
  li.append(el("b", "The 100 test recordings. "), a, ", labels by Ann Allen and colleagues, public NOAA archive."); $("credits").append(li);
}
