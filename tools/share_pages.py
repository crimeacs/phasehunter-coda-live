"""Rebuild listen/<whale>/index.html and card.png. Needs: pip install playwright, Google Chrome.
Serve the repository root on port 8137 first: python3 -m http.server 8137"""
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
SITE = "https://crimeacs.github.io/phasehunter-coda-live/"
WHALES = {"blue": ("blue whale", "Antarctica, 2014", 125), "fin": ("fin whale", "Southern Ocean, 2014", 116),
          "right": ("right whale", "Off Massachusetts, 2009", 104), "humpback": ("humpback whale", "Washington State, 2021", 92),
          "sperm": ("sperm whale", "Dominica, 2018", 78)}
STUB = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Hear a real {name}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta property="og:type" content="website"><meta property="og:title" content="Hear a real {name}">
<meta property="og:description" content="{place}. Recorded in the wild by researchers.">
<meta property="og:url" content="{site}listen/{id}/"><meta property="og:image" content="{site}listen/{id}/card.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="The {name}'s call drawn in ink"><meta name="twitter:card" content="summary_large_image">
<script>location.replace("../../?whale={id}")</script></head>
<body><a href="../../?whale={id}">Hear this {name}</a></body></html>
"""
CARD = """<style>@font-face{{font-family:M;src:url(/assets/fonts/mona-sans.woff2);font-weight:300 800;font-stretch:75% 125%}}
*{{margin:0;box-sizing:border-box}}body{{width:1200px;height:630px;background:#e6eeec;color:#07343c;font:500 30px M;overflow:hidden;position:relative}}
h1{{font:700 92px/1 M;font-stretch:{w}%;letter-spacing:-.03em;padding:54px 60px 0}}
i{{position:absolute;left:0;right:0;top:170px;height:300px;background:#07343c;-webkit-mask:url(/assets/sounds/{id}.webp) 0 0/100% 100%}}
b{{position:absolute;left:60px;bottom:42px;width:92px;height:92px;border-radius:50%;background:#ffd02e;display:grid;place-items:center}}
p{{position:absolute;left:180px;bottom:52px;line-height:1.3}}p strong{{display:block;font-weight:700}}</style>
<h1>Hear a {name}</h1><i></i><b><svg width="44" viewBox="0 0 24 24"><path d="M7 4.5v15l12.5-7.5z" fill="#07343c"/></svg></b>
<p><strong>{place}</strong>Ear of Poseidon</p>"""
with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")
    page = browser.new_page(viewport={"width": 1200, "height": 630})
    for id, (name, place, w) in WHALES.items():
        out = ROOT / "listen" / id
        out.mkdir(parents=True, exist_ok=True)
        (out / "index.html").write_text(STUB.format(id=id, name=name, place=place, site=SITE))
        page.goto("http://localhost:8137/")  # gives the card a same-origin base for its assets
        page.set_content(CARD.format(id=id, name=name, place=place, w=w), wait_until="networkidle")
        page.evaluate("document.fonts.ready")
        page.screenshot(path=out / "card.png")
    browser.close()
