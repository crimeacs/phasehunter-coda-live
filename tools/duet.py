"""Eighteen seconds of two sperm whales, from published click times. Usage: duet.py sperm-whale-dialogues.csv one-click-source.wav
Times: Sharma, Gero and colleagues 2024, https://doi.org/10.5281/zenodo.10817697, CC BY 4.0, recording sw085a003_20590.
Every mark is replayed with one real click from Jacobs, Gero and colleagues 2024, https://doi.org/10.17632/msvscjgtfp.2, CC BY 4.0."""
import csv, io, json, subprocess, sys
from pathlib import Path
import numpy as np, soundfile as sf
OUT = Path(__file__).resolve().parents[1] / "assets/sounds"; A, D = 20595 + 14.1, 18.0
calls = []
for r in csv.DictReader(open(sys.argv[1])):
    t = float(r["TsTo"]) - A
    if r["REC"] != "sw085a003_20590" or not 0 <= t < D: continue
    c = [t]
    for i in range(1, int(float(r["nClicks"]))): c.append(c[-1] + float(r[f"ICI{i}"]))
    calls.append([int(r["Whale"]), [round(x, 3) for x in c]])
calls.sort(key=lambda c: c[1][0])
x, sr = sf.read(sys.argv[2]); x = x if x.ndim == 1 else x[:, 0]
n = int(.018 * sr); e = np.convolve(x ** 2, np.ones(n), "same"); quiet = np.convolve(x ** 2, np.ones(int(.05 * sr)), "same")
p = [i for i in np.argsort(-np.abs(x))[:4000] if .1 * sr < i < len(x) - .1 * sr]; best = max(p, key=lambda i: np.abs(x[i]) / (1e-9 + np.sqrt(quiet[i - int(.04 * sr)] / (.05 * sr))))
k = x[best - int(.002 * sr):best + n].copy(); k *= np.r_[np.linspace(0, 1, int(.001 * sr)), np.ones(len(k) - int(.001 * sr) - int(.010 * sr)), np.linspace(1, 0, int(.010 * sr)) ** 2]; k /= np.abs(k).max()
y = np.zeros((int(D * sr), 2))
for w, c in calls:
    for t in c: i = int(t * sr); m = min(len(k), len(y) - i); y[i:i + m] += k[:m, None] * ((.62, .12) if w == 1 else (.12, .62))
b = io.BytesIO(); sf.write(b, np.clip(y, -.98, .98), sr, format="WAV"); subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", "-", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", str(OUT / "duet.m4a")], input=b.getvalue(), check=True)
json.dump({"seconds": D, "calls": calls}, open(OUT / "duet.json", "w"), separators=(",", ":")); print(len(calls), "calls", sum(len(c) for _, c in calls), "clicks; click taken at", round(best / sr, 3)); print(calls[-2:])
