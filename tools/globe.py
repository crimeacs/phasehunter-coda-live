"""Where the recordings come from. Usage: globe.py ne_110m_land.geojson
Coastline: Natural Earth 1:110m, public domain. NOAA positions: the metadata files beside the recordings. Hours: what we processed.
Antarctic and Pacific island positions marked ~ are approximate."""
import json, sys
from pathlib import Path
land = []
for f in json.load(open(sys.argv[1]))["features"]:
    g = f["geometry"]
    for p in [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]: land.append([round(v, 1) for q in p[0] for v in q])
S = []
def add(group, *rows):
    for name, lat, lon, hours in rows: S.append([group, name, lat, lon, hours])
add("monterey", ("Monterey Bay", 36.71, -122.19, 91584))
add("west", ("Olympic Coast, offshore", 47.77, -125.52, 2480), ("Channel Islands, offshore", 33.90, -119.58, 3308), ("Cordell Bank", 37.88, -126.44, 1912), ("Channel Islands 1", 34.04, -120.08, 217), ("Channel Islands 2", 34.09, -120.52, 235),
    ("Channel Islands 3", 33.49, -119.02, 178), ("Channel Islands 4", 33.85, -120.12, 414), ("Channel Islands 5", 34.02, -119.32, 340), ("Olympic Coast 1", 48.39, -124.65, 176), ("Olympic Coast 2", 48.49, -125.00, 216), ("Olympic Coast 3", 47.32, -124.42, 219), ("Olympic Coast 4", 48.04, -124.73, 100))
add("north", ("Arctic Ocean, north of Alaska", 72.49, -156.60, 3368), ("Gulf of Alaska", 50.20, -145.10, 1500))
add("east", ("Gulf of Mexico", 28.25, -86.83, 3616), ("Southeastern US, offshore", 29.33, -78.02, 988), ("Northeastern US, offshore", 40.13, -66.25, 1352), ("Buck Island, Caribbean", 17.79, -64.65, 2660), ("Florida Keys 1", 24.43, -81.93, 209), ("Florida Keys 3", 24.46, -81.77, 76),
    ("Gray’s Reef 1", 31.40, -80.89, 218), ("Gray’s Reef 3", 31.37, -80.90, 168), ("Stellwagen Bank", 42.40, -70.12, 168))
add("antarctica", ("Kerguelen Plateau ~", -62.5, 81.8, 600), ("Casey ~", -63.8, 111.8, 381), ("Elephant Island ~", -61.8, -54.6, 403), ("Balleny Islands ~", -65.4, 167.5, 204), ("Ross Sea ~", -74.5, 172, 176), ("Maud Rise ~", -65, 2.5, 83), ("Greenwich meridian ~", -64, 0, 32))
n = dict(crosssm=(138, "Cross Seamount ~", 18.7, -158.3), equator=(62, "The equator ~", 0, -170), hawaii=(242, "Hawaii Island ~", 19.6, -156.0), kauai=(165, "Kauai ~", 21.9, -159.9), kingman=(60, "Kingman Reef ~", 6.4, -162.4), ladd=(67, "Ladd Seamount ~", 28.6, -176.7), pagan=(342, "Pagan ~", 18.1, 145.7),
    palmyra=(184, "Palmyra Atoll ~", 5.9, -162.1), phr=(1061, "Pearl and Hermes Reef ~", 27.8, -175.9), saipan=(437, "Saipan ~", 15.3, 145.5), tinian=(337, "Tinian ~", 15.0, 145.8), wake=(335, "Wake Island ~", 19.3, 166.6), howland=(2, "Howland Island ~", .8, -176.6))
assert sum(v[0] for v in n.values()) == 3432
add("islands", *[(name, lat, lon, round(k * 75 / 3600, 1)) for k, name, lat, lon in n.values()])
add("next", ("Kerguelen Plateau ~", -62.5, 81.8, 25000), ("Casey ~", -63.8, 111.8, 16700), ("Prydz Bay ~", -66.2, 76.5, 7200), ("Dumont d’Urville ~", -65.5, 140.5, 5900), ("KOMBI 1", -66.57, 62.06, 10500), ("KOMBI 2", -66.52, 62.44, 11500))
add("live", ("Seattle’s inland sea", 48.3, -122.9, 0), ("Oregon Slope", 44.52, -125.39, 0), ("Axial Seamount", 45.82, -129.75, 0))
out = Path(__file__).resolve().parents[1] / "assets/globe/globe.json"; out.write_text(json.dumps({"land": land, "stations": S}, ensure_ascii=False, separators=(",", ":")))
G = {}
for g, *_, h in S: G[g] = G.get(g, 0) + h
print({k: round(v) for k, v in G.items()}, "heard", round(sum(v for k, v in G.items() if k != "next")), out.stat().st_size)
