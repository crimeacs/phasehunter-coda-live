# Whale call detector, frozen copy of 21 December 2026

These are the files the server used on 21 December 2026 to score blue, fin, humpback and right whale calls. They are here so that others can repeat studies that used them, such as [Seen but silent](https://github.com/DenisSergeevitch/whales2human/pull/4329). The live server may have changed since. The sperm whale coda model, the sonar check and the web service are not included.

```python
import sys; sys.path.insert(0, "detector")
from whale_calls import analyze_calls          # needs numpy, scipy, torch, safetensors
result = analyze_calls(samples, sample_rate)   # one channel, at least 5 s, 6 s for humpback
result["candidates"], result.get("humpback_extension")
```

`analyze_calls` is the part that works on its own. Other functions in `whale_calls.py` need server files that are not here. `SHA256SUMS` lists all ten files. Check with `shasum -a 256 -c SHA256SUMS`.

## Read this before you trust a flag

- Scores are not probabilities. A flag means "possible, listen to it".
- **Sea lions and seals set off the humpback flag.** It fired on 143 of 630 half-minutes that analysts had logged as sea lion or seal at one Channel Islands station (23%). A smaller sample from the same station gave 12%.
- It misses many calls. Test results are in the [main README](../README.md).

## Licence

- **Code** (`.py`, `.json`): Apache 2.0, like the rest of this repository.
- **Trained weights** (`.npz`, `.safetensors`): [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), so no commercial use. Part of the training sound has that licence: humpback calls recorded by Orcasound in Haro Strait, labelled by Emily Vierling with Val and Scott Veirs, and background clips chosen by Liana Napalkova.
- Other training sound: NOAA (Stellwagen Bank and the Pacific Islands) and the Australian Antarctic Data Centre. Full credits are in the [main README](../README.md#research-credits). No recordings are included here.
