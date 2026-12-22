# Ear of Poseidon — Live Ocean Bioacoustics Observatory (`PhaseHunter-Coda`)

[![Live Observatory](https://img.shields.io/badge/Live_Observatory-GitHub_Pages-0ea5e9)](https://crimeacs.github.io/phasehunter-coda-live/)
[![HF Space](https://img.shields.io/badge/HF_Space-PhaseHunter--Coda--Live-fbbf24)](https://huggingface.co/spaces/crimeacs/PhaseHunter-Coda-Live)
[![HF Dataset](https://img.shields.io/badge/HF_Dataset-crimeacs%2Fear--of--poseidon-22c55e)](https://huggingface.co/datasets/crimeacs/ear-of-poseidon)
[![HF Model](https://img.shields.io/badge/HF_Model-crimeacs%2FPhaseHunter--Coda-a855f7)](https://huggingface.co/crimeacs/PhaseHunter-Coda)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)

**Ear of Poseidon** is an open, real-time ocean bioacoustics observatory and active-learning pipeline powered by **PhaseHunter-Coda**. It samples public hydrophones, flags possible vessel interference and queues whale calls and coda candidates for listening. Saved clips and historical headlines are unverified observations.

**New here?** [KNOWLEDGE.md](KNOWLEDGE.md) collects what we have learned: how to search an archive, what fools the detectors, which open data are worth using and where the benchmark stands.

## The listening page

`index.html` is for someone hearing about this for the first time. It plays five recordings labelled or recorded by researchers, streams Orcasound hydrophones continuously, shows the latest software flag as "possible", and reports the detector's test results. Paper backgrounds mean recorded, dark water means live, and yellow means you can hear it. Sources are in [assets/sounds/SOURCES.md](assets/sounds/SOURCES.md).

`library/` holds the recordings our software flagged in archives, with quiet-day clips mixed in, and asks visitors to vote. Votes go to a separate service (`votes.py` in the server code) and never change detector output. `tools/library.py` rebuilds the clips.

`observatory.html` is the research view described below. Older `?preset=` and `?live=1` links are sent there.

Run the checks with `python3 tests/listen.py` (needs Playwright for Python and Google Chrome). After changing a clip, rebuild the share pages with `python3 tools/share_pages.py`.

## What the research view opens first

The research view and live station links open the newest playable qualifying whale call or coda across the network. The server compares recording dates across the full saved history. A source clock takes priority over the time of capture. A dated archive uses its original recording date. A reviewer exclusion or a vessel warning on the recording or an identical copy at the station prevents promotion.

While the page is visible, it checks once a minute for a newer candidate. **New candidate** opens the updated recording without interrupting playback when the alert first arrives. **Listen** plays the saved clip. **Hear 10×** speeds up a blue or fin candidate’s low-frequency band where available. **Go live** returns to the selected hydrophone. [Open Orcasound Lab live](https://crimeacs.github.io/phasehunter-coda-live/?preset=orcasound_lab_live&live=1) to bypass replay.

## Replay a detection

[Open the Oregon Slope Base example](https://crimeacs.github.io/phasehunter-coda-live/?preset=ooi_slope_live&sample=ooi_slope_live_20261221T053457Z_0). The saved recording opens on hydrophone HYDBBA102 at the low-frequency pulse near 3.4 seconds. The highlight and lower track share the same spectrogram. Select either the highlight or the active station marker to return to that moment after seeking. **Full spectrum** shows the higher-frequency context. Press **C** to copy a link that keeps the same station and saved recording even if the latest candidate changes.

For a whale call the model scores a six-second window. The marker estimates the strongest sound in the displayed band within that window. For a low-frequency peak within 0.2 seconds of a recorded 14–35 Hz pulse, the marker uses that pulse time. The sound source and call onset remain unverified. A coda uses its first accepted click triplet. Recorded time, when available, comes from the source clock. **Listen** starts up to half a second before the marker. **Hear 10×** plays the entire available low-frequency excerpt with the cursor following the original recording time.

## Reading the detectors

The **interference score** measures resemblance to sonar-like pings. Select it on the recording card or in the water column to inspect timing, frequency, waveform similarity and any affected detectors. The **Ping flags** filter in the Whale Library includes possible and stronger matches. A flag alone cannot identify the source. If the server withholds alerts for a particular detector, another whale call in a separate band can still qualify. The whale and interference scores are separate and uncalibrated.

The server checks five bands between 8 Hz and 24 kHz, limited by the physical sampling rate. The interference score combines a trained classifier and acoustic rules. A score of 0.50 raises a possible warning and 0.80 raises a stronger one. Withholding an alert requires at least 0.90, a repeated waveform, regular timing and an overlapping detector band. The coda check requires at least four peaks and timing errors within both 10 ms and 2% of the median interval. For some overlapping song candidates the system checks the same six seconds again with two widths of the suspected interference band removed. The original call and both filtered versions must qualify for the call to be retained.

The station check can compare up to three minutes of previously processed, non-overlapping windows with known recording times on the same server worker. This context is supporting evidence only. The [NOAA and U.S. Navy SanctSound archive](https://doi.org/10.25921/saca-sp25) and [example index](https://sanctsound.ioos.us/sounds.html) supplied naval sonar, fishing pinger and echosounder examples. Other sources include [Orcasound’s historical sonar recordings](https://www.orcasound.net/mp3s/sonar/) under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), including the [Jeanne Hyde recording used for evaluation](https://www.orcasound.net/2012/02/06/canadian-sonar-in-us-critical-habitat/). These samples do not establish coverage of all sonar types.

**Sonar check unavailable** means there is no usable result, including on older recordings without a screen and on local ONNX previews. **No ping flag** means the check ran and returned no warning. Intermittent sampling leaves gaps, so the time span shown can exceed the audio analyzed.

The server scores six-second windows for blue and fin calls at 250 Hz and humpback and right whale calls at 2 kHz. A short or bandwidth-limited clip can omit one or both detectors. The first classifiers require a score of at least 0.99 for blue, 0.95 for fin and 0.90 for humpback and right whales, plus agreement from a second classifier trained on spectral features and synthetic noise (at least 0.35, 0.65, 0.20 and 0). Blue and fin flags are switched off at Orcasound’s microphones, which hang in 1 to 8 metres of water: sound that low barely travels there. Pacific right whale scores remain available for review because the training examples were Atlantic. The browser ONNX option runs a local coda preview only.

A second humpback detector uses spectral features and the original network's learned representation. It requires a score of 0.95, a verification vote of 0.50 and a noise filter score of 0.631414 on the same six seconds. The noise filter was trained with fish, vessel and equipment recordings and errors from a Pacific background audit. Weaker matches at 0.65 with a 0.35 vote are available for review only. These scores use different scales.

The separate sperm whale coda model requires a decoded rhythm, at least three aligned clicks, presence and start scores of 0.50, a click score of 0.45 and an acoustic review score of 0.50. The featured minimum for that review score is 0.90.

All scores are uncalibrated. Each result is an acoustic candidate for listening. In the Pacific six-second test the combined detector found 457 of 2,212 marked humpback windows, up from 307. A wider background audit found eight potential false alarms in 41,356 windows before noise filtering. These eight windows informed training, so this audit cannot establish the new false alarm rate.

A separate Pacific comparison used human labels assigned to whole segments of roughly 75 seconds. After excluding training dates, overlapping training recordings and conflicting labels, the combined detector flagged 453 of 1,187 humpback segments (38.2%) and 62 of 2,241 background segments (2.8%). The previous version without the additional humpback detector flagged 399 and 60 respectively. The release of 21 December 2026 lowered several cutoffs that were hiding real calls. On all 1,189 humpback and 2,243 background segments it flagged 792 (66.6%) and 101 (4.5%). None of these segments was used to choose the new cutoffs. These sampled recordings cannot establish live precision.

On two held-out Stellwagen Bank days the combined detector found 65 of 1,515 marked humpback windows, up from 41. Two of 67 humpback alerts lacked a definite overlapping label. On the Haro Strait test it found 103 of 236 marked windows, up from 82. The detector found 9.9% of marked fin windows and 15.2% of marked right whale windows at Stellwagen Bank. Across 405 hours of held-out Antarctic recordings, 82.9% of blue whale and 77.1% of fin whale alerts overlapped that species’ annotation. These covered 11.4% and 34.5% of marked windows respectively. These exploratory checks show that high thresholds miss many calls.

The server samples stations hourly and on request. The hourly hydrophone scan checks complete six-second windows in the downloaded buffer, up to one minute, and saves one clip per available station. It selects the latest proposed call or defaults to the first window. The coda detector runs on that selected clip. The low-frequency seismometer uses a separate 30-second excerpt. Radio follows the server’s next available offset and can pause or skip ahead as the source buffer changes. Gaps in coverage and the absence of alerts cannot establish whale absence.

### Research credits

* [NOAA Pacific Islands Fisheries Science Center, Pacific Islands Passive Acoustic Network 10 kHz data, 2021](https://doi.org/10.25921/Z787-9Y54) and [Allen and colleagues, 2021](https://doi.org/10.3389/fmars.2021.607321). The comparison includes the validation and post-publication audits. The validation backgrounds cover humpback song. The post-publication labels describe whole segments. We excluded training dates and source files from the separate evaluation.

* [Miller and colleagues, Australian Antarctic Data Centre](https://doi.org/10.26179/5e6056035c01b), Antarctic blue and fin recordings and annotations, [BioDCASE development data](https://doi.org/10.5281/zenodo.18832958), [eight-deployment subset](https://huggingface.co/datasets/Emulated-Inc/sci-antarctic-whale-calls-new-mooring) at 250 Hz, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
* Emily Vierling, 2022, [Orcasound](https://www.orcasound.net/portfolio/humpback-catalogue/), Haro Strait humpback calls, with Val and Scott Veirs. [Liana Napalkova’s background selections](https://huggingface.co/datasets/Liana/humpbacks-orcasound-em-hW-data-noise). These recordings were resampled and cropped for noncommercial research under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Share-alike applies to adaptations of this material.
* [NOAA NEFSC Passive Acoustics Branch, DCLDE 2013](https://doi.org/10.25921/zaea-1s39), recordings and annotations by Nicole Pegg and Alexandra Carroll, updated July 2025. Six-second excerpts were used for fitting and evaluation.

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

### 2. Dataset
```python
from datasets import load_dataset
whales = load_dataset("crimeacs/ear-of-poseidon", split="train")
live = load_dataset("crimeacs/ear-of-poseidon", "live", split="train")
```
- **Dataset Card:** https://huggingface.co/datasets/crimeacs/ear-of-poseidon
- `whales`: 325 blue, fin and humpback recordings and 208 others for comparison, labelled by software and two AI models. No person has checked them.
- `live`: six-second clips from live microphones, added every hour, with software scores only.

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
| `/heard` | `GET` | Whales logged by people at Orcasound, and the clearest half minute of each |

Quick check:
```bash
BASE="https://crimeacs--phasehunter-coda-live-livedetector-detect.us-east.modal.run"
curl -s "$BASE/latest_whale" | jq .
curl -s "$BASE/ships?preset=orcasound_lab_live" | jq .
```

---

## 4 Ways to Collaborate & Push This Further

1. **Verify live catches (`✓ / ✕ / 🚢`):** Open the [library](https://crimeacs.github.io/phasehunter-coda-live/library/) and vote on what you hear. Votes are public opinions: they never change what the software reports.
2. **Improve cross-archive recall** Combine `S04` + `S07` + `crimeacs/ear-of-poseidon` to close the zero-shot `S07` WhAM domain gap and lift `Focal 0` non-wearer recall (`0.700` → parity with `Focal 1` `0.832`).
3. **Connect new public multi-channel arrays:** Add live or archival multi-channel streams such as **LoVe** (Norway), **ONC Barkley Canyon** (NE Pacific), and **ALOHA** (Hawaii) so we capture more true 3D-bearing, diarized turn-taking encounters.
4. **Join the open scientific benchmark:** Contribute hypotheses, reproductions, and independent controls at [`DenisSergeevitch/whales2human`](https://github.com/DenisSergeevitch/whales2human) (see PR [`#296`](https://github.com/DenisSergeevitch/whales2human/pull/296) and PR [`#165`](https://github.com/DenisSergeevitch/whales2human/pull/165)).

---

## Licence

The code in this repository is under [Apache 2.0](LICENSE). The sounds, pictures of sounds and share cards keep the terms of the people who recorded them, listed in [assets/sounds/SOURCES.md](assets/sounds/SOURCES.md). Orcasound recordings are CC BY-NC-SA 4.0.

## Provenance & Credits

Built as part of the open-science [DenisSergeevitch/whales2human](https://github.com/DenisSergeevitch/whales2human) effort using [PhaseHunter](https://github.com/crimeacs/PhaseHunter). Public observatory audio and reference archives retain their original terms and credits: **NSF OOI Regional Cabled Array**, **Orcasound** (`CC BY-NC-SA 4.0`), **MBARI MARS** (`CC0` / `CC BY 4.0`), **ETH Zurich WhaleSonic `S09`** (`CC BY 4.0`, DOI `10.3929/ethz-b-000722140`), **Gubnitsky et al. `S04`** (*Sci Rep* 2025), and **Paradise et al. `S07`** (`orrp/DSWP`, `CC BY 4.0`).
