"""Make the library's sounds, pictures and list. Every clip gets the same treatment, whale or not.
Usage: library.py CLIPS.npz ITEMS.json. CLIPS holds one 120 s array per id at the rate in ITEMS. Needs ffmpeg, numpy, scipy, soundfile, Pillow."""
import json, subprocess, sys, tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
OUT = Path(__file__).resolve().parents[1] / "library"
LOW, SONG = 12, 1                     # playback speed: blue and fin calls are too low for speakers
WIDE, TALL = 960, 240


def one(job):
    import soundfile as sf
    from PIL import Image
    from scipy.ndimage import gaussian_filter, zoom
    from scipy.signal import istft, resample_poly, stft
    item, x, sr = job
    low = item["mode"] == "low"; lo, hi, win, speed = (12, 70, 2048, LOW) if low else (70, 900, 256, SONG)
    x = np.nan_to_num(x.astype("f8")); x = resample_poly(x, 2000, sr) if sr != 2000 else x; sr = 2000; x = x - x.mean()
    f, t, Z = stft(x, sr, nperseg=win, noverlap=win*7//8); A = np.abs(Z); band = (f >= lo) & (f <= hi)
    floor = np.median(A, 1, keepdims=True) + 1e-12; W = A / floor                  # how far each pitch rises above its own usual level
    if not low:                                                                    # play the busiest 30 seconds
        n = np.searchsorted(t, 30); e = np.convolve(np.log(np.clip(W[band], 1, 30)).mean(0), np.ones(n), "valid"); k = int(e.argmax()); s = slice(k, k + n)
        item["from"] = round(float(t[k]), 1)
    else: s = slice(None)
    gain = np.where(band[:, None], np.clip((W - 1) / 3, .06, 1), 0) / floor ** .85  # quieten what never changes, keep what stands out
    y = istft(Z[:, s] * gain[:, s], sr, nperseg=win, noverlap=win*7//8)[1]
    y = y / np.quantile(np.abs(y), .999) * .55; y = np.tanh(y); m = int(.03 * sr * speed); y[:m] *= np.linspace(0, 1, m); y[-m:] *= np.linspace(1, 0, m)
    with tempfile.TemporaryDirectory() as tmp:
        sf.write(tmp + "/a.wav", y, sr * speed); subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", tmp + "/a.wav", "-ar", "24000" if low else "16000", "-b:a", "56k" if low else "40k", "-movflags", "+faststart", str(OUT / f"{item['id']}.m4a")], check=True)
    P = 20 * np.log10(np.clip(W[band][:, s], 1e-3, None)); P = gaussian_filter(P, (.6, 1)); a, b = 3, max(16, np.quantile(P, .998)); M = np.clip((P - a) / (b - a), 0, 1) ** .85
    M = np.clip(zoom(M[::-1], (TALL / M.shape[0], WIDE / M.shape[1]), order=1), 0, 1); img = np.zeros((*M.shape, 4), "u1"); img[..., :3] = (7, 52, 60); img[..., 3] = (M * 255).astype("u1")
    Image.fromarray(img).save(OUT / f"{item['id']}.webp", quality=50, alpha_quality=45, method=6)
    return item


if __name__ == "__main__":
    Z = np.load(sys.argv[1]); I = json.load(open(sys.argv[2])); OUT.mkdir(exist_ok=True); jobs = [(i, Z[i["id"]], i.pop("rate")) for i in I]
    with ProcessPoolExecutor(6) as ex: done = list(ex.map(one, jobs, chunksize=4))
    p = OUT / "library.json"; old = json.loads(p.read_text())["clips"] if p.exists() else []; ids = {d["id"] for d in done}
    all_ = sorted([c for c in old if c["id"] not in ids] + done, key=lambda c: c["when"])
    p.write_text(json.dumps({"version": 1, "clips": all_}, ensure_ascii=False, separators=(",", ":")).replace('{"id"', '\n{"id"'))
    print(len(done), "made,", len(all_), "in the library")
