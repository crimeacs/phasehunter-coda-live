# Sounds on the listening page

Each clip was trimmed, band-limited, level-adjusted and encoded as AAC. The `.webp` files are spectrograms of the same clips, with background and isolated specks reduced for display.

| File | Source and labels | Excerpt | Change | Terms |
|---|---|---|---|---|
| blue | IWC-SORP annotated library, Miller et al. 2020, [10.26179/5e6056035c01b](https://doi.org/10.26179/5e6056035c01b), via the [BioDCASE set](https://doi.org/10.5281/zenodo.18832958) | casey2014, 2014-04-21T01-00-00, 1100 s for 300 s. Five blue Z calls marked | 14–60 Hz, 20× speed | CC BY 4.0 |
| fin | Same library | kerguelen2014, 2014-05-31T18-00-00, 2140.877 s for 200 s. Fifteen fin pulses marked, no blue calls marked | 13–45 Hz, 20× speed | CC BY 4.0 |
| right | NOAA NEFSC, DCLDE 2013, [10.25921/zaea-1s39](https://doi.org/10.25921/zaea-1s39). Labels by Nicole Pegg and Alexandra Carroll | NOPP6_EST_20090329_130000_CH10, 476 s for 22 s. Fin whale calls are also marked; the filter removes their 20 Hz band | above 65 Hz, 2× speed | Public NOAA archive, no separate licence stated |
| humpback | Emily Vierling with Val and Scott Veirs, [Orcasound catalogue](https://www.orcasound.net/portfolio/humpback-catalogue/) | OS_10_28_2021_18_54_00, 1182.4 s for 35 s | above 180 Hz | CC BY-NC-SA 4.0. The clip, its picture and its share card carry the same licence |
| sperm | Jacobs, Gero et al. 2024, [10.17632/msvscjgtfp.2](https://doi.org/10.17632/msvscjgtfp.2) | mergedwav_master_1610883135_deployment1_file010__20180413_190642, 0.3 s for 12 s, one hydrophone. Species from the study, not a per-click label | above 1.5 kHz | CC BY 4.0 |
| norway | Rychen, Hahnloser et al. 2026, WhaleSonic, [10.3929/ethz-b-000722140](https://doi.org/10.3929/ethz-b-000722140) | 2023-12-29--17-12-53--01-55-12 Rec-A, first 6 s | Resampled to 48 kHz. Click times and directions in `../sea/norway.json` are our estimates, grouped into runs 0 to 3 by steady timing and direction (-1 = single clicks); species, range and number of animals are not established | CC BY 4.0 |

## Is it a whale?

Files in `guess/`, made by `tools/guess_sounds.py`. Ship, sonar and fish: NOAA Office of National Marine Sanctuaries and U.S. Navy, SanctSound Raw Passive Acoustic Data, 2020, [10.25921/saca-sp25](https://doi.org/10.25921/saca-sp25), public NOAA archive, no separate licence stated. Labels come from NOAA's [sound gallery](https://sanctsound.ioos.us/sounds.html), which names the same station and time.

| File | Original and time (UTC) | Change |
|---|---|---|
| ship | MB01_05, 2020-04-24, 110 s from 17:12:52 | 60–6,000 Hz, shortened 7.5× with pitch kept |
| sonar | MB03_02, 2019-10-06, 14 s near 17:52:35 | 1,200–5,500 Hz |
| fish | CI01_02, 2019-04-26, 24 s from 08:59:21. Plainfin midshipman | 75–700 Hz, 2× speed |
| sperm, right | First 12 s and 11 s of the clips above | Filtered again |

Sea floor: [NOAA NCEI DEM global mosaic](https://www.ncei.noaa.gov/products/coastal-elevation-models), resampled to 400×320 (47.55–48.75° N, 122–123.6° W) and 460×300 (43.6–47.2° N, 123.6–131° W). Ask that service for matching width and height per degree, or it silently widens the area.

Live audio streams directly from [Orcasound](https://www.orcasound.net/). Typeface: Mona Sans, SIL Open Font License. Player: hls.js 1.7.5, Apache 2.0.

## Library

Clips in `../../library/` come from [Pacific Ocean Sound Recordings](https://docs.mbari.org/pacific-sound/), Monterey Bay Aquarium Research Institute, 2 kHz daily files, CC BY 4.0; the [NOAA and National Park Service Ocean Noise Reference Station Network](https://doi.org/10.25921/M5WM-NC97), ids starting `nrs`; and [SanctSound](https://doi.org/10.25921/saca-sp25), NOAA Office of National Marine Sanctuaries and U.S. Navy, ids starting `ci`, `oc`, `fk` or `gr`. Both NOAA sets are public in the [NOAA passive bioacoustic archive](https://www.ncei.noaa.gov/products/passive-acoustic-data). Each entry in `library.json` gives the start time in UTC. We took 120 seconds, turned down steady background noise and evened out the volume. Clips marked `low` are filtered to 12–70 Hz and played 12× faster. Clips marked `song` are filtered to 70–900 Hz and cut to the busiest 30 seconds. `kind` is our finding, not a researcher's label: the software, then two AI models reading unnamed spectrograms, and for humpbacks also Google's multispecies whale model.

## The 100 test recordings (assets/wall)

NOAA Pacific Islands Fisheries Science Center (2021), Pacific Islands Passive Acoustic Network 10 kHz data, https://doi.org/10.25921/Z787-9Y54, public NOAA archive. Labels by Ann N. Allen and colleagues; each covers a whole recording of about 75 seconds. We drew 100 of 3,432 at random within each outcome (40 found, 20 missed, 38 quiet, 2 false alarms). Each clip is the 20 seconds around the moment our software scored highest. We removed sound below 60 Hz and evened out the volume. Pictures cover 80 to 2,000 Hz.

## Two whales trading clicks (duet.m4a, duet.json)

Click times and caller labels: Pratyusha Sharma, Shane Gero and colleagues (2024), https://doi.org/10.5281/zenodo.10817697, CC BY 4.0, recording sw085a003_20590, 18 seconds from 26 March 2015. The caller labels are the authors' and have not been independently proven. The sound is ours: one real click from Jacobs, Gero and colleagues (2024), https://doi.org/10.17632/msvscjgtfp.2, CC BY 4.0, repeated at every published time, one whale to each side.

## The globe (assets/globe/globe.json, built by tools/globe.py)

Coastline: Natural Earth 1:110m land, public domain. Hours are what our software processed: MBARI Pacific Sound (3,816 days), NOAA Ocean Noise Reference Stations and SanctSound (23,950 hours), NOAA Stellwagen Bank (28 March to 3 April 2009, 168 hours), the BioDCASE 2026 development set (1,880 hours, https://doi.org/10.5281/zenodo.18832958) and 3,432 NOAA Pacific Islands recordings of about 75 seconds. NOAA mainland, Alaska and Caribbean positions come from the metadata beside the recordings. Positions marked ~ are approximate and were not checked against a deployment table. The dashed rings are recordings from the Australian Antarctic Data Centre (https://doi.org/10.26179/fhsv-ft93) that we can use but have not processed; hours are file counts at about one hour a file.
