"use strict";
/* Two sperm whales trading clicks. Times and caller labels: Sharma, Gero and colleagues 2024, CC BY 4.0. */
{
  const { $, el, takeOver, setPlaying, toast } = window.Page, roll = $("duet-roll"), seek = $("duet-seek"), button = $("duet-play"), sound = new Audio(), lanes = roll.querySelectorAll(".lane");
  let marks = [], length = 18, frame;
  sound.preload = "none"; sound.src = "assets/sounds/duet.m4a";
  const stop = () => sound.pause();
  function show(follow) {
    const t = sound.currentTime; roll.style.setProperty("--at", t / length * 100 + "%"); seek.value = Math.round(t / length * 1000); seek.setAttribute("aria-valuetext", Math.round(t) + " seconds");
    for (const [mark, at] of marks) mark.classList.toggle("gone", at <= t);
    if (follow && roll.scrollWidth > innerWidth) roll.parentNode.scrollLeft = t / length * roll.offsetWidth - innerWidth * .6;   // phones: keep the needle in view
  }
  function tick() { show(true); if (!sound.paused) frame = requestAnimationFrame(tick); }
  button.onclick = async () => {
    if (!sound.paused) return sound.pause();
    takeOver(stop); roll.classList.add("started");
    try { await sound.play(); } catch (e) { if (e.name !== "AbortError") toast("The whales didn’t load. Check your connection and press play again."); }
  };
  sound.onplay = () => { setPlaying(button, true, "the two whales"); cancelAnimationFrame(frame); tick(); };
  sound.onpause = () => setPlaying(button, false, "the two whales");
  sound.onended = () => { sound.currentTime = 0; roll.classList.remove("started"); show(); };
  seek.oninput = () => { sound.currentTime = seek.value / 1000 * length; roll.classList.add("started"); show(); };
  fetch("assets/sounds/duet.json").then(r => r.json()).then(d => {
    length = d.seconds;
    for (const [whale, times] of d.calls) for (const t of times) { const i = el("i"); i.style.left = t / length * 100 + "%"; lanes[whale - 1].append(i); marks.push([i, t]); }
    const first = d.calls.find(c => c[1].length === 5 && c[1][1] - c[1][0] > .2); $("duet-switch").style.left = `calc(${first[1][0] / length * 100}% - 14px)`; show();
  }).catch(() => { $("duet").hidden = true; });
  const li = el("li"), a = el("a", "Pratyusha Sharma, Shane Gero and colleagues, Dominica dialogues"), l = el("a", "CC BY 4.0"); a.href = "https://doi.org/10.5281/zenodo.10817697"; l.href = "https://creativecommons.org/licenses/by/4.0/";
  li.append(el("b", "Two whales trading clicks. "), a, ", ", l, ". Click times and callers are theirs."); $("credits").append(li);
}
