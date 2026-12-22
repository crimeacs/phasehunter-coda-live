"""Browser checks for the listening page. Run: python3 tests/listen.py [group ...]
Uses the real API and Orcasound streams, because playing them is the point. Groups run in parallel."""
import faulthandler, functools, http.server, json, os, re, subprocess, sys, threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
SPY = """(() => { const C = AudioNode.prototype.connect; window.taps = [];
AudioNode.prototype.connect = function (d, ...a) { if (d === this.context.destination && this.context instanceof AudioContext) { const t = this.context.createAnalyser(); C.call(this, t); taps.push(t); } return C.call(this, d, ...a); };
window.level = () => Math.max(0, ...taps.map(t => { const b = new Float32Array(t.fftSize); t.getFloatTimeDomainData(b); return Math.max(...b.map(Math.abs)); })); })()"""
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):  # GitHub Pages serves byte ranges and audio seeking needs them; http.server does not
        span, path = self.headers.get("Range"), Path(self.translate_path(self.path))
        if not span or not path.is_file(): return super().do_GET()
        data = path.read_bytes(); a, b = span.split("=")[1].split("-"); a = int(a); b = min(int(b or len(data) - 1), len(data) - 1)
        self.send_response(206); self.send_header("Content-Type", self.guess_type(str(path))); self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Range", f"bytes {a}-{b}/{len(data)}"); self.send_header("Content-Length", str(b - a + 1)); self.end_headers()
        try: self.wfile.write(data[a:b + 1])
        except (BrokenPipeError, ConnectionResetError): pass
def recorded(pg, url):
    pg.goto(url)
    for whale in ("blue", "fin", "right", "humpback", "sperm"):
        pg.click(f"#voices [data-id={whale}]")
        pg.wait_for_function("parseFloat(document.getElementById('print').style.getPropertyValue('--at')) > 1.5")
        assert pg.get_attribute(f"#voices [data-id={whale}]", "aria-pressed") == "true"
    assert pg.get_attribute("#play", "aria-label") == "Pause Sperm whale"
    pg.click("#play"); pg.wait_for_function("!document.getElementById('play').classList.contains('on')")
    pg.focus("#seek"); pg.keyboard.press("End"); assert pg.evaluate("+document.getElementById('seek').value") > 900
def share(pg, url):
    pg.context.grant_permissions(["clipboard-read", "clipboard-write"])
    pg.goto(url); pg.click("#share"); pg.wait_for_selector(".toast.show")
    link = pg.evaluate("navigator.clipboard.readText()"); assert link == url + "listen/humpback/", link
    pg.goto(url + "listen/fin/"); pg.wait_for_url("**/?whale=fin"); assert pg.inner_text("#what") == "Fin whale"
    clip = "ooi_slope_live_20261221T053457Z_0"  # links from before the redesign
    for old, new in (("?preset=ooi_slope_live", "#live"), ("?live=1", "#live"), ("observatory.html", "#live"), ("observatory.html?preset=ooi_slope_live&sample=" + clip, "?clip=" + clip), ("?preset=ooi_slope_live&sample=" + clip, "?clip=" + clip)):
        pg.goto("about:blank"); pg.goto(url + old, wait_until="commit"); pg.wait_for_url(url + new, wait_until="commit"); pg.wait_for_selector("#voices button")
def live(pg, url):
    pg.goto(url + "#live"); pg.wait_for_selector("#stations button:disabled, #flag:not([hidden])")
    pg.wait_for_timeout(1500); b = pg.locator("#stations button:enabled:visible").first; assert b.count(), "no live station"
    b.click(); pg.wait_for_function("/, live/.test(document.getElementById('live-status').textContent)", timeout=30000)
    pg.wait_for_function("level() > 0.0002", timeout=15000)
    pg.wait_for_timeout(6000)
    lit = pg.evaluate("(() => { const c = document.getElementById('water'), d = c.getContext('2d').getImageData(c.width - 200, 0, 200, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 30) n++; return n; })()")
    assert lit > 100, f"live picture is blank ({lit})"
    pg.click("#play"); pg.wait_for_function("!document.querySelector('#stations .on')")  # one sound at a time
def flag(pg, url):
    pg.goto(url + "#live"); pg.wait_for_selector("#flag:not([hidden])", timeout=30000)
    pg.click("#flag-play"); pg.wait_for_selector("#flag-play.on", timeout=20000); pg.wait_for_function("level() > 0.05")
    drawn = pg.evaluate("document.getElementById('flag-print').getContext('2d').getImageData(0, 0, 600, 160).data.some((v, i) => i % 4 === 3 && v > 200)"); assert drawn
    pg.goto(url + "?clip=ooi_slope_live_20261221T013456Z_0"); pg.wait_for_selector("#flag:not([hidden])", timeout=30000)
    assert "possible" in pg.inner_text("#flag-title").lower(), pg.inner_text("#flag-title")
    pg.goto(url + "?clip=ooi_slope_live_20261221T053457Z_0"); pg.wait_for_selector("#flag:not([hidden])", timeout=30000)
    assert "sonar-like" in pg.inner_text("#flag-note")
def offline(pg, url):
    pg.route("**/*amazonaws.com/**", lambda r: r.abort()); pg.route("**/*modal.run/**", lambda r: r.abort())
    pg.goto(url + "#live"); pg.wait_for_function("document.querySelectorAll('#stations button:disabled').length === 8")
    assert pg.get_attribute("#now", "data-live") == "no"
    pg.click("[data-v=norway]"); pg.click("#clicks-play"); pg.wait_for_function("level() > 0.02")  # saved with the page
    assert pg.is_hidden("#flag"); pg.click("#play"); pg.wait_for_selector("#play.on")
CLASH = '''(() => { const r = e => e.getBoundingClientRect(), hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const pins = [...document.querySelectorAll('#stations button')].filter(b => b.offsetWidth), fixed = [...document.querySelectorAll('.live-head h2, .live-head p, .sea-tools > *')].filter(e => e.offsetWidth), bad = [];
  for (const p of pins) { for (const f of fixed) if (hit(r(p), r(f))) bad.push(p.textContent + ' over ' + (f.textContent.trim().slice(0, 20))); for (const q of pins) if (p !== q && hit(r(p), r(q))) bad.push(p.textContent + ' over ' + q.textContent); if (r(p).left < 0 || r(p).right > innerWidth) bad.push(p.textContent + ' off screen'); }
  return pins.length ? bad : ['no pins']; })()'''
def sea(pg, url):
    for w, h in ((1440, 900), (1024, 700), (390, 844)):
        pg.set_viewport_size({"width": w, "height": h}); pg.goto(url + "#live"); pg.wait_for_function("document.querySelectorAll('#stations button:enabled').length > 2"); pg.wait_for_timeout(2500)
        for place in ("salish", "pacific"):
            for angle in ("map", "column"):
                pg.click(f"[data-v={place}]"); pg.click(f"[data-v={angle}]"); pg.wait_for_timeout(1100)
                bad = pg.evaluate(CLASH); assert not bad, f"{w} {place} {angle}: {bad}"
    pg.set_viewport_size({"width": 1440, "height": 900}); pg.click("[data-v=pacific]")
    pg.locator("#stations button:enabled:visible").first.click(); pg.wait_for_function("/, recorded/.test(document.getElementById('live-status').textContent)", timeout=30000); pg.wait_for_function("level() > 0.0002")
    pg.click("[data-v=norway]"); pg.click("#clicks-play"); pg.wait_for_function("/all 44/.test(document.getElementById('clicks-note').textContent)"); pg.wait_for_function("level() > 0.02")
PEAKS = """async run => { const rms = taps[taps.length - 1], b = new Float32Array(rms.fftSize), out = [], end = performance.now() + 1500; while (performance.now() < end) { rms.getFloatTimeDomainData(b); out.push(Math.max(...b.map(Math.abs))); await new Promise(r => setTimeout(r, 25)); } return out; }"""
def clicks(pg, url):  # directions, the four beats, playing one alone, moving through time
    for w, h in ((1440, 900), (1024, 700), (390, 844)):
        pg.set_viewport_size({"width": w, "height": h}); pg.goto(url + "#live"); pg.click("[data-v=norway]"); pg.wait_for_selector("#rows .row:nth-child(5)")
        assert pg.locator("#rows .track i").count() == 44 and [r.split(" ")[0] for r in pg.locator("#rows .row button").all_inner_texts()] == ["22", "7", "5", "4", "6"]
        assert pg.is_hidden("#sea-angle") and not pg.locator("#stations button:visible").count() and pg.is_hidden("#water") and pg.is_hidden(".sea-fine") and pg.is_visible(".norway-fine")
        assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth")
        if w > 820: assert pg.evaluate("document.getElementById('beats').getBoundingClientRect().bottom - document.getElementById('sea').getBoundingClientRect().top <= innerHeight"), "timeline does not fit under the circle"
        assert pg.evaluate("(() => { const c = document.getElementById('around'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let y = 0; y < c.height; y++) if (d[(y * c.width + c.width - 2) * 4 + 3]) n++; return n; })()") == 0, "a label runs off the edge"
    pg.click("#clicks-play"); pg.wait_for_function("level() > 0.02 && +document.getElementById('clicks-seek').value > 1"); assert pg.locator("#rows i.later").count() > 5
    pg.click("#rows .row:nth-child(4) button"); assert "one beat" in pg.inner_text("#clicks-note"); pg.wait_for_function("+document.getElementById('clicks-seek').value < 2.6"); quiet = pg.evaluate(PEAKS); assert max(quiet[:12]) < .001, ("other beats leak in", quiet)
    pg.wait_for_function("level() > 0.01", timeout=6000); pg.wait_for_function("!document.querySelector('#clicks-play.on')", timeout=9000); assert pg.locator("#rows i.later").count() == 0 and pg.inner_text("#clicks-note") == "Or pick one beat"
    pg.focus("#clicks-seek"); pg.keyboard.press("End"); assert 5.8 < pg.evaluate("+document.getElementById('clicks-seek').value") <= 6
    pg.click("[data-v=salish]"); assert pg.is_hidden("#beats") and pg.is_visible("#water") and pg.locator("#stations button:visible").count()
def proof(pg, url):  # the live claim has to follow the stream, not the page
    pg.add_init_script("const T = setInterval; window.setInterval = (f, t) => T(f, t === 30000 ? 4000 : t)")   # the page asks twice a minute; do not wait that long here
    pg.goto(url + "#live"); pg.wait_for_selector("#now[data-live=yes]", timeout=20000)
    a = pg.inner_text("#now-time"); pg.wait_for_timeout(2100); assert a != pg.inner_text("#now-time"), "clock is not ticking"
    ages = pg.evaluate("[...document.querySelectorAll('#stations button:enabled')].map(b => +(b.textContent.match(/from (\\d+) s ago/) || [])[1]).filter(Boolean)"); assert ages and max(ages) < 185, ages
    seen = pg.evaluate("new Promise(r => { const t = setTimeout(() => r(false), 40000); new MutationObserver(m => { if (m.some(x => x.target.classList.contains('fresh'))) { clearTimeout(t); r(true); } }).observe(document.getElementById('stations'), { subtree: true, attributeFilter: ['class'] }); })"); assert seen, "no new sound arrived in 40 s"
    for place, word in (("pacific", "Not live"), ("norway", "2023")): pg.click(f"[data-v={place}]"); assert "Not live" in pg.inner_text("#now") and word in pg.inner_text("#now")
def guess(pg, url):
    pg.context.grant_permissions(["clipboard-read", "clipboard-write"]); right = [0, 0, 1, 0, 1]
    for w, h in ((390, 844), (1440, 900)):
        pg.set_viewport_size({"width": w, "height": h}); pg.goto(url + "#proof"); pg.reload()
        for i, whale in enumerate(right):
            if not i: pg.click("#guess-play")
            pg.wait_for_function("parseFloat(document.getElementById('guess-print').style.getPropertyValue('--at')) > 2")
            assert pg.is_hidden("#guess-tell"), "the clue shows before the answer"
            pg.click(f"#guess-answers [data-a={'yes' if whale != (i == 1) else 'no'}]")  # get the second one wrong on purpose
            assert pg.locator("#guess-score .right").count() == i + 1 - (i >= 1) and pg.locator("#guess-score .wrong").count() == (i >= 1)
            box = pg.evaluate("(() => { const t = document.getElementById('guess-tell').getBoundingClientRect(), p = document.getElementById('guess-print').getBoundingClientRect(); return t.left >= 0 && t.right <= innerWidth && t.top >= p.top && t.bottom <= p.bottom; })()"); assert box, f"clue {i} is outside the picture"
            if i < 4: pg.click("#guess-next")
        assert "4 of 5" in pg.inner_text("#guess-what"); pg.click("#guess-share"); pg.wait_for_selector(".toast.show"); assert pg.evaluate("navigator.clipboard.readText()").endswith("/#proof")
        pg.click("#guess-next"); assert pg.locator("#guess-score .right").count() == 0
        pg.click("#play"); pg.wait_for_selector("#play.on"); pg.wait_for_function("!document.getElementById('guess-play').classList.contains('on')")
def wall(pg, url):  # what the wall shows has to match what it says
    pg.goto(url); pg.locator("#tested").scroll_into_view_if_needed(); pg.wait_for_selector("#wall-none button", state="attached")
    n = lambda q: pg.locator(q).count(); assert (n("#wall-whale button"), n("#wall-whale .said"), n("#wall-none button"), n("#wall-none .said")) == (60, 40, 40, 2)
    for q, say in (("#wall-whale .said", "found it"), ("#wall-whale button:not(.said)", "missed"), ("#wall-none .said", "fooled"), ("#wall-none button:not(.said)", "wasn’t fooled")):
        pg.locator(q).first.click(); pg.wait_for_function("parseFloat(document.getElementById('one-print').style.getPropertyValue('--at')) > 2"); assert say in pg.inner_text("#one-what"), q
    pg.locator("#wall-whale button").first.focus(); pg.keyboard.press("ArrowRight"); pg.keyboard.press("Enter"); pg.wait_for_function("document.querySelectorAll('#wall-whale button')[1].getAttribute('aria-pressed') === 'true'")
    pg.click("#play"); pg.wait_for_function("!document.getElementById('one-play').classList.contains('on')")
def duet(pg, url):  # two whales, published times: the marks, the switch and the sound have to agree
    pg.goto(url); pg.wait_for_selector(".lane i", state="attached"); assert pg.locator(".lane i").count() == 72
    d = json.loads((ROOT / "assets/sounds/duet.json").read_text())["calls"]; new = [c for c in d if len(c[1]) == 5 and c[1][1] - c[1][0] > .2]
    assert {w for w, _ in new[:2]} == {1, 2} and .13 < new[1][1][0] - new[0][1][0] < .15 and new[1][1][0] < new[0][1][1]      # what the page says about them
    pg.click("#duet-play"); pg.wait_for_function("document.querySelectorAll('.lane i.gone').length > 8")
    pg.focus("#duet-seek"); pg.keyboard.press("End"); pg.wait_for_function("document.querySelectorAll('.lane i.gone').length > 70 || !document.getElementById('duet-play').classList.contains('on')")
    pg.click("#play"); pg.wait_for_function("!document.getElementById('duet-play').classList.contains('on')")
def globe(pg, url):  # the hours in the list have to match the hours on the globe, and unheard archives must not glow
    d = json.loads((ROOT / "assets/globe/globe.json").read_text())["stations"]; pg.goto(url); pg.locator("#globe").scroll_into_view_if_needed(); pg.wait_for_selector("#globe[data-ready]")
    total = {}
    for g, *_, h in d: total[g] = total.get(g, 0) + h
    for g, h in total.items():
        if g != "live": said = int(re.sub(r"\D", "", pg.inner_text(f"#globe-list [data-v={g}] span"))); assert abs(said - h) <= max(60, h * .01) if h > 1000 else abs(said - h) < 2, (g, said, h)
    said = int(re.sub(r"\D", "", pg.inner_text("#world-title"))); heard = sum(h for g, h in total.items() if g != "next"); assert said <= heard < said + 1000, (said, heard)
    pg.click("#globe-list [data-v=next]"); pg.wait_for_timeout(1500); assert pg.get_attribute("#globe-list [data-v=next]", "aria-pressed") == "true"
    box = pg.locator("#globe").bounding_box(); tips = set()
    for i in range(-3, 4):
        for j in range(-3, 4): pg.mouse.move(box["x"] + box["width"] / 2 + i * 18, box["y"] + box["height"] / 2 + j * 18); pg.wait_for_timeout(40); tips.add(pg.inner_text("#globe-tip") if pg.is_visible("#globe-tip") else "")
    assert any("haven’t heard yet" in t for t in tips), tips
def nowebgl(pg, url):
    pg.add_init_script("const G = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return k === 'webgl2' ? null : G.call(this, k, ...a); }")
    pg.goto(url + "#live"); pg.wait_for_selector(".flat #stations button:enabled"); assert pg.locator("#stations button:visible").count() > 2; pg.click("[data-v=norway]"); pg.wait_for_selector("#around:visible"); pg.click("#clicks-play"); pg.wait_for_function("level() > 0.02"); pg.click("[data-v=salish]"); assert pg.locator("#stations button:visible").count() > 2
def layout(pg, url):
    import re; names = re.findall(r"^(?:async )?function (\w+)", (ROOT / "listen.js").read_text(), re.M); assert len(names) == len(set(names)), "a function name is used twice"
    for w, h in ((320, 640), (390, 844), (768, 1024), (1024, 700), (1440, 900), (1920, 1080)):
        pg.set_viewport_size({"width": w, "height": h}); pg.goto(url); pg.wait_for_timeout(300)
        assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"sideways scroll at {w}"
        assert pg.evaluate("document.getElementById('play').getBoundingClientRect().bottom <= innerHeight"), f"play button below the fold at {w}x{h}"
def votes(pg):  # stand-in for the vote service, so tests never touch real counts
    import json; box = {}; sent = []
    def handle(r):
        head = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type"}
        if r.request.method == "OPTIONS": return r.fulfill(status=200, headers=head)
        if r.request.url.endswith("/tallies"): return r.fulfill(headers=head, json={"ok": True, "clips": {}, "votes": 0})
        b = json.loads(r.request.post_data); sent.append(b); box[b["voter"]] = b["vote"]; v = list(box.values())
        r.fulfill(headers=head, json={"ok": True, "tally": {"whale": v.count("whale") + 2, "not": v.count("not"), "unsure": v.count("unsure")}})
    pg.route("**/crimeacs--poseidon-votes*/**", handle); return sent
def library(pg, url):
    import json; sent = votes(pg); C = json.loads((ROOT / "library/library.json").read_text())["clips"]; whale = next(c for c in C if c["kind"] == "blue")
    for c in C: assert (ROOT / f"library/{c['id']}.m4a").stat().st_size > 5000 and (ROOT / f"library/{c['id']}.webp").exists(), c["id"]
    pg.context.grant_permissions(["clipboard-read", "clipboard-write"])
    for w, h in ((390, 844), (1440, 900)):
        pg.set_viewport_size({"width": w, "height": h}); pg.goto(url + "library/?clip=" + whale["id"]); pg.wait_for_selector("#blind .play"); pg.evaluate("localStorage.removeItem('poseidon-votes')"); pg.reload(); pg.wait_for_selector("#sheet .tile")
        said = pg.inner_text("#blind"); assert not any(k in said.lower() for k in ("blue", "fin whale", "humpback", "quiet", "monterey", "alaska", "washington", "202", "201")), "the answer shows before the vote: " + said
        pg.click("#blind .play"); pg.wait_for_selector("#blind .play.on"); pg.wait_for_function("parseFloat(document.querySelector('#blind .print').style.getPropertyValue('--at')) > 1")
        pg.click("#blind [data-v=whale]"); pg.wait_for_function("/blue whale/.test(document.getElementById('blind').textContent) && /3 votes|votes: /.test(document.getElementById('blind').textContent)")
        assert sent[-1]["blind"] is True and sent[-1]["clip"] == whale["id"] and set(sent[-1]) == {"clip", "voter", "vote", "blind"}, sent[-1]
        pg.click("#blind .next"); pg.wait_for_function("/then vote/.test(document.getElementById('blind').textContent)"); pg.wait_for_selector("#blind .play.on")
        pg.locator("#sheet .tile").nth(3).click(); pg.wait_for_selector("#sheet .view .play.on"); assert pg.locator(".play.on").count() == 1, "two sounds at once"
        pg.click("#sheet .view [data-v=not]"); pg.wait_for_selector("#sheet .view [data-v=not][aria-pressed=true]"); assert sent[-1]["blind"] is False
        pg.click("#sheet .view [data-v=not]"); pg.wait_for_selector("#sheet .view [data-v=not][aria-pressed=false]"); assert sent[-1]["vote"] == "clear"
        pg.keyboard.press("Escape"); assert pg.locator("#sheet .view").count() == 0
        pg.locator("#sift button", has_text="Fin whale").click(); assert set(pg.locator("#sheet .tile b").all_inner_texts()) == {"Fin whale"}
        n = pg.locator("#sheet .tile").count(); pg.click("#more"); assert pg.locator("#sheet .tile").count() > n
        pg.select_option("#place", "Gulf of Alaska"); assert all("Gulf of Alaska" in t for t in pg.locator("#sheet .tile span").all_inner_texts()) and pg.locator("#sheet .tile").count() > 5
        pg.locator("#years").scroll_into_view_if_needed(); pg.wait_for_selector("#found .view")
        lit = lambda: pg.evaluate("(() => { const c = document.querySelector('#years canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 120) n++; return n / d.length * 4; })()")
        for k, name in (("blue", "blue whale"), ("fin", "fin whale"), ("humpback", "humpback whale")):
            pg.click(f"#who [data-k={k}]"); pg.wait_for_function(f"document.getElementById('found').textContent.includes('{name}')"); pg.wait_for_timeout(1700); assert .02 < lit() < .8, (k, lit())
        b = pg.locator("#years canvas").bounding_box(); pg.locator("#years canvas").click(position={"x": b["width"] * .87, "y": b["height"] * 5.5 / 12}); pg.wait_for_selector("#found .play.on")
        assert "November 2020" in pg.inner_text("#found") and pg.locator(".play.on").count() == 1, pg.inner_text("#found")
        old = pg.get_attribute("#years", "aria-valuetext"); pg.focus("#years"); pg.keyboard.press("ArrowRight"); assert pg.get_attribute("#years", "aria-valuetext") != old
        assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"sideways scroll at {w}"
def slowtally(pg, url):  # totals that arrive after the visitor's own vote must not wipe it
    import time; votes(pg); pg.add_init_script("const F = fetch; window.fetch = (u, o) => String(u).endsWith('/tallies') ? new Promise(r => setTimeout(r, 2500)).then(() => F(u, o)) : F(u, o);")
    pg.goto(url + "library/"); pg.wait_for_selector("#blind .play"); pg.click("#blind [data-v=not]"); pg.wait_for_function("/3 votes/.test(document.getElementById('blind').textContent)"); pg.wait_for_timeout(3000); assert "3 votes" in pg.inner_text("#blind")
def failvote(pg, url):  # a lost vote must say so, and not look counted
    pg.route("**/crimeacs--poseidon-votes*/**", lambda r: r.abort()); pg.goto(url + "library/"); pg.wait_for_selector("#blind .play"); pg.click("#blind [data-v=not]"); pg.wait_for_selector(".toast.show")
    assert "didn’t reach us" in pg.inner_text("#toast"); assert pg.evaluate("localStorage.getItem('poseidon-votes')") is None
def flagvote(pg, url):
    sent = votes(pg); pg.goto(url + "#live"); pg.wait_for_selector("#flag:not([hidden])", timeout=30000); pg.click("#flag-votes [data-v=whale]"); pg.wait_for_selector("#flag-votes [aria-pressed=true]"); assert "3 votes" in pg.inner_text("#flag-tally") and sent[0]["clip"] == sent[0]["clip"].lower()
    assert "ruled this one out" not in pg.inner_text("#flag-note")
def past(pg, url):  # whales logged by people at Orcasound: real archive sound, an honest "not live", and no section when there is nothing to show
    box = (ROOT / "tests/heard.json").read_text(); head = {"Access-Control-Allow-Origin": "*"}; say = "document.getElementById('live-status').textContent"
    pg.add_init_script("const A = window.Audio; window.Audio = function (...a) { return window.heardBy = new A(...a); }")
    pg.route("**/heard", lambda r: r.fulfill(headers=head, content_type="application/json", body=box))
    for w, h in ((390, 844), (1440, 900)):
        pg.set_viewport_size({"width": w, "height": h}); pg.goto(url + "#live"); pg.wait_for_selector("#past-list button"); assert pg.locator("#past-list button").count() == 5
        assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), w
    first = pg.inner_text("#past-list li:first-child"); assert "Southern Resident orcas, J and K pods" in first and "Sunset Bay, December 20 at 3:49 am" in first, first
    pg.click("#past-list li:first-child button"); pg.wait_for_function("/recorded December 20/.test(" + say + ")", timeout=30000); pg.wait_for_function("level() > 0.001", timeout=15000)
    assert pg.get_attribute("#now", "data-live") == "no" and "recording" in pg.inner_text("#now")
    pg.wait_for_timeout(1500); assert pg.evaluate("heardBy.currentTime > 1 && heardBy.duration < 60")
    pg.click("#past-list li:nth-child(2) button"); pg.wait_for_function("document.querySelectorAll('#past-list .on').length === 1 && document.querySelector('#past-list li:nth-child(2) .on')")
    pg.wait_for_function("/recorded December 1/.test(" + say + ")", timeout=30000); pg.evaluate("heardBy.currentTime = heardBy.duration - .3"); pg.wait_for_function("!document.querySelector('#past-list .on')")
    pg.click("[data-v=norway]"); assert pg.is_hidden("#past"); pg.click("[data-v=salish]")
    pg.route("**/live.m3u8", lambda r: r.abort()); pg.click("#past-list li:nth-child(3) button"); pg.wait_for_function("/didn’t load/.test(" + say + ")")
    box = '{"ok": true, "events": []}'; pg.goto(url + "?x"); pg.wait_for_timeout(1500); assert pg.is_hidden("#past")
def broken(pg, url):  # a shared link that fails once must recover, and one that is gone must say so long enough to read
    n = []; real = "ooi_slope_live_20261221T053457Z_0"
    def flaky(r): n.append(1); r.fulfill(status=500, headers={"Access-Control-Allow-Origin": "*"}, body="{}") if len(n) == 1 else r.continue_()
    pg.route("**/dataset/replay/**", flaky); pg.goto(url + "?clip=" + real); pg.wait_for_selector("#flag:not([hidden])", timeout=30000); assert len(n) == 2
    assert "Ocean Observatories Initiative" in pg.inner_text("#flag-credit")
    pg.unroute("**/dataset/replay/**"); pg.goto(url + "?clip=nope_123"); pg.wait_for_selector(".toast.show", timeout=30000); pg.wait_for_timeout(5000); assert pg.is_visible(".toast.show") and "don’t have" in pg.inner_text("#toast")
GROUPS = {f.__name__: f for f in (recorded, share, live, flag, offline, sea, clicks, proof, guess, wall, duet, globe, nowebgl, layout, library, slowtally, failvote, flagvote, past, broken)}
def main(name):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome"); pg = browser.new_page(); pg.set_default_timeout(12000); pg.add_init_script(SPY)
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        GROUPS[name](pg, f"http://localhost:{server.server_port}/"); own = [e for e in errors if e]; print("body done", file=sys.stderr, flush=True); browser.close(); print("closed", file=sys.stderr, flush=True)
    assert not own, own
if __name__ == "__main__":
    if len(sys.argv) == 2: faulthandler.dump_traceback_later(80, exit=True); main(sys.argv[1]); print("ok", sys.argv[1], flush=True); os._exit(0)
    def job(n):
        r = subprocess.run([sys.executable, __file__, n], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True); print(r.stdout.strip() if not r.returncode else f"FAIL {n}\n{r.stdout[-900:]}", flush=True); return r.returncode
    with ThreadPoolExecutor(6) as ex: sys.exit(any(list(ex.map(job, sys.argv[1:] or list(GROUPS)))))      # more browsers than this at once and Chrome stalls
