# Ear of Poseidon — Live Ocean Bioacoustics Observatory (`PhaseHunter-Coda`)

[![Live Observatory](https://img.shields.io/badge/Live_Observatory-GitHub_Pages-0ea5e9)](https://crimeacs.github.io/phasehunter-coda-live/)
[![HF Space](https://img.shields.io/badge/HF_Space-PhaseHunter--Coda--Live-fbbf24)](https://huggingface.co/spaces/crimeacs/PhaseHunter-Coda-Live)
[![HF Dataset](https://img.shields.io/badge/HF_Dataset-crimeacs%2Fear--of--poseidon-22c55e)](https://huggingface.co/datasets/crimeacs/ear-of-poseidon)
[![HF Model](https://img.shields.io/badge/HF_Model-crimeacs%2FPhaseHunter--Coda-a855f7)](https://huggingface.co/crimeacs/PhaseHunter-Coda)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)

**Ear of Poseidon** is an open, real-time ocean bioacoustics observatory and active-learning pipeline powered by **PhaseHunter-Coda**. It samples public hydrophones, flags possible vessel interference and queues coda candidates for listening. Saved clips and historical headlines are unverified observations.

## What opens first

The home page and live station links load the newest saved detection from a live hydrophone with a review score of at least 0.90, a decoded coda candidate and no vessel or reviewer exclusion. This search includes saved recordings older than 24 hours. When none qualifies, a dated archive clip that passes the same checks appears instead. The score helps prioritize listening. It is uncalibrated.

**Listen** plays the displayed recording. **Go Live** opens the requested hydrophone. For a direct stream link, use [Orcasound Lab live](https://crimeacs.github.io/phasehunter-coda-live/?preset=orcasound_lab_live&live=1). Links to a specific archive or offset still open that recording.

## Reading the detectors

The server runs v4 seed 137 with the coda-review-1 policy. A coda candidate requires a presence score and start score of at least 0.50, a decoded rhythm with three model clicks scoring at least 0.45, and an acoustic review score of at least 0.50. The first click must be within 45 ms of a start. Consecutive gaps must be 12–650 ms. Possible vessel interference keeps a clip out of the latest candidate list.

Click, start, presence and review scores measure different things. None estimates the local probability of a whale. The detector targets sperm whale coda-like rhythms. The search covers eligible recordings across the network. Orcasound is a hydrophone network. Other whale calls and songs need separate validation. A blank candidate list cannot establish absence. Historical replays preserve their original pick times and leave unavailable scores blank. Browser ONNX runs the base model and shows a local rhythm preview only.


---

## Why This Exists

Decoding sperm whale communication is currently bottlenecked by **data geometry and domain shift**, not just model size:

1. **Historical archives lack statistical power for turn-taking:** Existing multi-whale, identity-verified sperm whale archives contain too few independent encounters to separate companion identity from recording date (`35.3%` statistical power on `S01 + S82R`).
2. **Single-archive detectors fail cross-ocean and miss quiet listeners:** Neural coda detectors trained on one archive degrade zero-shot on other ocean basins (`S07` WhAM) and systematically under-detect quieter non-wearer callers (`Focal 0` recall `0.700` vs. tag-wearer `Focal 1` `0.832`).
3. **Live hydrophones are drowned in ship traffic:** Public cabled and coastal hydrophones (`OOI`, `Orcasound`) stream 24/7, but naive click detectors fire constantly on container-ship propeller cavitation. Ear of Poseidon pairs live audio with **real-time AIS acoustic arrival modeling** (`OOCL SEATTLE` `140.6 Hz` tonal verified within `1.0 dB` across `16.2 km`), **DEMON cavitation checks**, and **acoustic review** to help prioritize listening.

---

## Use It Right Now (Apache-2.0, Zero Auth)

Everything below is publicly accessible with no API key or login required:

### 1. Live Observatory (`Ear of Poseidon`)
- **GitHub Pages:** https://crimeacs.github.io/phasehunter-coda-live/
- **Hugging Face Space:** https://huggingface.co/spaces/crimeacs/PhaseHunter-Coda-Live

### 2. Two-Line ML Dataset (`255+` Windows, Auto-Growing Hourly on Modal)
```python
from datasets import load_dataset
ds = load_dataset("crimeacs/ear-of-poseidon", split="train")
```
- **Dataset Card:** https://huggingface.co/datasets/crimeacs/ear-of-poseidon
- Pairs 48 kHz mono hydrophone clips, 10× time-compressed 10–120 Hz SOFAR infrasound clips, click/coda timestamps, 4-channel 3D tetrahedral TDOA bearings (where available), and AIS/DEMON vessel-guard scores.

### 3. Safe Weights & Browser-Ready ONNX
- **Model Hub:** https://huggingface.co/crimeacs/PhaseHunter-Coda
- **`safetensors` checkpoints:** `model_seed137.safetensors`, `model_seed42.safetensors`, `model_seed2026.safetensors`
- **Browser / Edge ONNX:** `phasehunter_coda_v4.onnx` (`10.36 MB`) — runs client-side directly inside the observatory via ONNX Runtime Web.

### 4. Public Live APIs
Base URL: `https://crimeacs--phasehunter-coda-live-livedetector-detect.us-east.modal.run`

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/latest_whale` | `GET` | Featured recording in `latest_candidate`, its `featured_source` and the separate 24-hour live list |
| `/dataset.jsonl` | `GET` | Streaming JSONL of harvested observatory windows |
| `/feed` | `GET` | Saved events with separate scores and review status |
| `/ships?preset=<preset>` | `GET` | Real-time AIS vessels + acoustic arrival model near a station |
| `/corroborate` | `GET` | Cross-station tonal coincidences, which may include ships |
| `/label` | `POST` | Submit community verification (`✓` whale / `✕` false positive / `🚢` ship) |

Quick check:
```bash
BASE="https://crimeacs--phasehunter-coda-live-livedetector-detect.us-east.modal.run"
curl -s "$BASE/latest_whale" | jq .
curl -s "$BASE/ships?preset=orcasound_lab_live" | jq .
```

---

## 4 Ways to Collaborate & Push This Further

1. **Verify live catches (`✓ / ✕ / 🚢`):** Open the **Whale Library** in the observatory (or call `POST /label`) to confirm real whales, reject false positives, or flag vessels. These are community labels. Treat them as provisional pending independent review.
2. **Improve cross-archive recall** Combine `S04` + `S07` + `crimeacs/ear-of-poseidon` to close the zero-shot `S07` WhAM domain gap and lift `Focal 0` non-wearer recall (`0.700` → parity with `Focal 1` `0.832`).
3. **Connect new public multi-channel arrays:** Add live or archival multi-channel streams such as **LoVe** (Norway), **ONC Barkley Canyon** (NE Pacific), and **ALOHA** (Hawaii) so we capture more true 3D-bearing, diarized turn-taking encounters.
4. **Join the open scientific benchmark:** Contribute hypotheses, reproductions, and independent controls at [`DenisSergeevitch/whales2human`](https://github.com/DenisSergeevitch/whales2human) (see PR [`#296`](https://github.com/DenisSergeevitch/whales2human/pull/296) and PR [`#165`](https://github.com/DenisSergeevitch/whales2human/pull/165)).

---

## Provenance & Credits

Built as part of the open-science [DenisSergeevitch/whales2human](https://github.com/DenisSergeevitch/whales2human) effort using [PhaseHunter](https://github.com/crimeacs/PhaseHunter). Public observatory audio and reference archives retain their original terms and credits: **NSF OOI Regional Cabled Array**, **Orcasound** (`CC BY-NC-SA 4.0`), **MBARI MARS** (`CC0` / `CC BY 4.0`), **ETH Zurich WhaleSonic `S09`** (`CC BY 4.0`, DOI `10.3929/ethz-b-000722140`), **Gubnitsky et al. `S04`** (*Sci Rep* 2025), and **Paradise et al. `S07`** (`orrp/DSWP`, `CC BY 4.0`).
