"""Make the sounds and pictures for "Is it a whale?". Usage: guess_sounds.py FOLDER
FOLDER holds the 180 s NOAA SanctSound excerpts named in assets/sounds/SOURCES.md. Needs ffmpeg, numpy, scipy, soundfile, Pillow."""
import subprocess, sys, tempfile
from pathlib import Path
import numpy as np, soundfile as sf
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom
from scipy.signal import butter, resample_poly, sosfiltfilt
OUT = Path(__file__).resolve().parents[1] / "assets/sounds/guess"; OUT.mkdir(exist_ok=True); SRC = Path(sys.argv[1])
# name, file, start, length, passband, picture range, tempo (pitch kept), speed (pitch raised), window, floor quantile, gain ceiling
JOBS = [("ship", SRC/"MB01_05.wav", 35, 110, (60, 6000), (60, 3500), 7.5, 1, 2048, .35, .995),
        ("sonar", SRC/"MB03_02.wav", 4, 14, (1200, 5500), (2300, 4300), 1, 1, 4096, .8, .995),
        ("sperm", OUT.parent/"sperm.m4a", 0, 12, (1500, 16000), (1500, 16000), 1, 1, 256, .93, .999),
        ("fish", SRC/"CI01_02.wav", 60, 24, (75, 700), (60, 600), 1, 2, 8192, .6, .998),
        ("right", OUT.parent/"right.m4a", 0, 11, (130, 1000), (130, 900), 1, 1, 2048, .93, .999)]
for name, path, start, length, band, view, tempo, speed, win, lo, hi in JOBS:
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp)/"a.wav"; subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(start), "-t", str(length), "-i", str(path), "-ac", "1", "-c:a", "pcm_f32le", str(wav)], check=True); x, sr = sf.read(wav)
        if sr > 48000: x = resample_poly(x, 6, 25) if sr == 200000 else x; sr = 48000
        x = sosfiltfilt(butter(4, band, "bandpass", fs=sr, output="sos"), x - x.mean())
        hop = max(1, len(x) // 1400); pad = np.pad(x, win // 2); f = np.lib.stride_tricks.sliding_window_view(pad, win)[::hop]
        P = 10*np.log10(np.abs(np.fft.rfft(f*np.hanning(win), 2*win, axis=1))**2 + 1e-20).T; h = np.fft.rfftfreq(2*win, 1/sr); m = (h >= view[0]) & (h <= view[1]); P = P[m]
        P = P - (np.median(P, 1, keepdims=True) if name != "ship" else P.mean(1, keepdims=True)) if name != "fish" else P - gaussian_filter(np.median(P, 1), 40)[:, None]
        P = gaussian_filter(P, (.8, .8) if name != "fish" else (.6, 12)); a, b = np.quantile(P, lo), np.quantile(P, hi); A = np.clip((P - a)/(b - a), 0, 1)**.9
        A = np.clip(zoom(A[::-1], (440/A.shape[0], 1400/A.shape[1]), order=1), 0, 1); img = np.zeros((*A.shape, 4), "u1"); img[..., 3] = (A*255).astype("u1"); Image.fromarray(img).save(OUT/f"{name}.webp", quality=72, alpha_quality=70, method=6)
        y = x / np.quantile(np.abs(x), .9995) * .5; y = np.clip(y, -.9, .9); n = int(.05*sr); y[:n] *= np.linspace(0, 1, n); y[-n:] *= np.linspace(1, 0, n); sf.write(wav, y, int(sr*speed))
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), *(["-af", f"atempo={tempo}"] if tempo != 1 else []), "-ar", "48000", "-b:a", "96k", "-movflags", "+faststart", str(OUT/f"{name}.m4a")], check=True)
