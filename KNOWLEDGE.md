# What we have learned

A working memory for people and agents joining this project. Read it before you train, search an archive or change the live detector. Last updated 21 December 2026. Numbers marked *read* come from someone else's page and were not checked by us.

## Where the project stands

| Part | State |
|---|---|
| Live listening | Open microphones near Seattle and on the Pacific sea floor, checked once an hour. Flags are shown as "possible" |
| Humpback detector | Flags 792 of 1,189 recordings with humpbacks and 101 of 2,243 without, on Pacific recordings labelled by people |
| Historical search | 54,950,400 six-second pieces from 3,816 days in Monterey Bay, plus recordings from ten NOAA stations |
| Library | 325 finds that passed our software and two AI readers. No person has checked them |
| Antarctic benchmark | Training in progress. Best published score on the hidden test is 54.9, and 67.9 on the public validation split |

## Finding whales in an archive

1. Count call shapes per day and compare with the same audio played backwards. Real calls have a direction in time, noise mostly does not.
2. Take the strongest day per species and leave at least a week between finds in one place. This counts recordings, not animals.
3. Mix in random quiet moments, remove names and dates, and give the pictures to two readers from different model families. Report how often they call the random moments whales. Ours did so in 12 of 140.
4. Check for airguns before calling pulses a fin whale. Distant surveys repeat every 15 or 16 seconds, steady to a tenth of a second, and often carry energy at 80 to 300 Hz.
5. Songs in the high Arctic may be bowhead whales or bearded seals. Leave them unsettled.
6. Never split training and test data at random. Split by place, or at least by recording day.

Traps we fell into:

- Google's humpback model needs sound above 1 kHz. It found 59 of 60 known humpbacks at a 16 kHz sampling rate and 19 of 60 when the sound was cut at 2.5 kHz.
- A language model that listens to raw audio could not tell blue or fin calls from chance. Show it pictures of the sound. The table below has the numbers.
- Our own cutoffs hid real whales. Lowering them took the humpback detector from about 38% to 67% of recordings, while false alarms rose from 2.8% to 4.5%.
- A detector's score is not a probability, even at 0.99.
- **Blue whale song keeps getting lower, so a fixed detector slowly goes deaf.** Ours stopped at a start pitch of 43.5 Hz, while the song in Monterey Bay fell from about 45.5 Hz in 2015 to 42.9 Hz in 2026. Searching down to 39.5 Hz raised our count from 529,626 to 581,054. Check the pitch range every year.
- **Count a split call once.** The blue whale's long note often breaks in two, and the second half can pass as a new call.
- **Test repeat finders on real song, not planted copies.** [FAST](https://github.com/stanford-futuredata/FAST) finds earthquakes by looking for sounds that repeat. On identical calls planted in plain noise it found 81% and our blue whale detector 19%. On real song hidden in quiet hours, the order flipped: 59% against 90% at medium loudness. That test leans towards our detector, which picked the true calls.
- **FAST beat a simple spectrum match only for ship noise.** We compared 2,197 labelled clips from two sites off British Columbia. Orcas, humpbacks and dolphins showed no clear gain with two-second fingerprints. We tried one kind of fingerprint, so this doesn't settle it.

### How well GPT-6.3 Astra hears whales

Tested on 21 December 2026 with 260 clips labelled by researchers. Each cell is precision / recall: how often it is right when it names that whale, and how many of the real ones it finds.

| Whale and clip | Astra, from sound | Astra, from a picture | Our live detector |
|---|---|---|---|
| Humpback, 72 s | 88% / 88% | 86% / 82% | 98% / 65% |
| Humpback, 6 s | 88% / 23% | 74% / 47% | 75% / 20% |
| Right whale, 6 s | 0% / 0% | 100% / 87% | 96% / 87% |
| Blue whale, 6 s | 10% / 3% | 58% / 78% | 100% / 38% |
| Fin whale, 6 s | 50% / 10% | 92% / 30% | 100% / 40% |

Only 30 to 60 clips per species, so any figure could be off by 10 points or more. Half to two thirds of the clips held a whale. In real recordings most do not, and precision falls: at 1 clip in 20, Astra's 88% would be about 28%. Use it as a second reader for clips already flagged.

## Listening live

- **Depth matters.** Sound near 20 Hz barely travels in a few metres of water. Our detector once gave 0.99 to waves at Port Townsend, in about 7 metres. Blue and fin flags are now off at shallow stations.
- **Boats, sonar, and orca clicks fool click detectors.** The sonar warning also reacts to orca clicks, seals and ferries. Treat it as a hint.
- **One station can flood the feed.** Another Orcasound project had 2,375 flags from one squeaking object in six weeks (*read*).
- **People are better than our software near Seattle.** Orcasound volunteers log visits. About 3 in 10 logged visits had calls in the first minute, so we search for the clearest half minute.
- **"False positive" at OrcaHello means "not a Southern Resident orca".** In one month, 752 of 1,111 such clips carried another whale tag.
- **OrcaHello's open interface returns moderators' email addresses.** Remove them on the server. Never store or show them.

## Open data worth using

| Data | What is there | Watch out for |
|---|---|---|
| [DCLDE 2027 killer whales](https://storage.googleapis.com/noaa-passive-bioacoustic/dclde/2027/dclde_2027_killer_whales/Annotations.csv) | 59,107 orca and 124,977 humpback labels. 1,730 Southern Resident calls at three Orcasound stations | Those calls come from about one to three days per station. The licence file is named CC BY but contains the ShareAlike text. One file's date is a day off |
| [Vierling humpback catalogue](https://www.orcasound.net/portfolio/humpback-catalogue/) | About 1,441 labelled calls with times and frequencies | Only three days, one station. Some recordings are already in our training data |
| [PODS-AI](https://github.com/orcasound/pods-ai) | Labelled orca, humpback, boat and noise clips, and an open [model](https://huggingface.co/davethaler/whale-call-detector) | It flagged 91% of 45 confirmed clips in our small test. That is optimistic, and we have not measured its false alarms |
| [Gray whale tags, Stanford](https://purl.stanford.edu/bn098hs8476) | 104 labelled calls with sound | Four whales, recorded on their backs. Not enough for a live detector |
| [BioDCASE Antarctic whales](https://doi.org/10.5281/zenodo.18832958) | About 1,880 hours with every blue and fin call marked | Labels are uneven between sites. Test labels are not public |
| [Orcasound sperm whale, 2018](https://www.orcasound.net/data/raw/spermWhaleClicks/) | One lone male, two stations | No listener, so it cannot show how whales answer each other |

## Orcas

Orcas make most of the visits near Seattle, and our detector has no orca class. Its highest band stops at 1 kHz, below most of an orca call. A new class needs a higher band, separate days for testing, and a comparison with PODS-AI. Until then the page plays visits that people logged.

## Sperm whale codas

- **A whale's next coda is best predicted by its own last one.** On 14 days off Dominica, the caller's own last coda beat the last coda by anyone by 0.82 bits per coda, on every day. Knowing the order of its last two added nothing we could measure.
- **We found no separate sign that the other whale's coda shapes the next one.** It saved 0.03 bits per coda, below the 0.05 we had set, on 9 of 14 days. If every whale copied one coda in ten, it should have shown up; one in twenty could be missed. This doesn't show that whales ignore each other.
- **Always report "repeat the caller's own last coda" as the baseline** for any next-coda model. [WhaleLM](https://doi.org/10.1101/2024.10.31.621071) doesn't show it in its main text.
- **A partner's later codas are not a clean control.** If whales copy each other, those later codas contain echoes of the caller. Plant copies that carry forward, and check the control can tell the difference before relying on it. Ours couldn't.
- **WhaleLM's 86.4%** is about the tagged whale's own next dive, against 50% chance.
- **On the site:** don't say whales answer with a particular coda, and don't say "language" or "grammar". "Two whales trading clicks" describes what was recorded.
- Full test: [whales2human #1111](https://github.com/DenisSergeevitch/whales2human/pull/1111). It's exploratory, because these recordings had been studied before.
- **DolphinGemma:** as of 22 December 2026 we found no weights, code, data or published scores to use.

## The Antarctic benchmark

The task is to find each blue and fin whale call and mark when it starts and ends. A find counts if it overlaps the true call by more than 30%.

- The 2026 winner scored 54.9 on hidden test recordings and 67.9 on public validation recordings. Expect a drop of 10 points or more in a new place.
- **Our live detector scores 30 on validation.** On the same files and scorer, the open NAVE model scores 54 and the official YOLO baseline 45. Ours has no class for downsweeps and was built to flag six-second windows, not to mark each call. One of the three validation sites was in its training data. On the other two it scores 33, NAVE 55 and the baseline 46.
- NAVE has a permissive licence (MIT) and published weights, so it is the open model to beat. It was trained on Antarctic sound. Test it on Pacific recordings before using it live.
- Treating the sound picture as an image and drawing boxes around calls beats labelling each moment. The best single models did this.
- Do not flip pictures or paste them together during training. Time and pitch have a direction. One team gained 3.6 points by turning those off (*read*).
- **Choosing cutoffs on two sites costs about 2 points.** Across six held-out training sites, plain cutoffs of 0.5 scored 60.4 and cutoffs tuned on two other sites 58.0. The perfect cutoff for each site would give 64.2, but nobody knows it in advance. Centring scores per recording and a calibrator using loudness and noise both made things worse.
- **The "new place" problem may partly be the labels.** The best cutoff for blue whale song was 0.25 at one site and 0.675 at another, on calls that were about equally loud. Annotators may simply have been stricter at one of them. We have not proved this.
- Fin labels are almost absent at three of our six held-out sites (17, 3 and 0). One site holds about 80% of the second group's blue whale song labels. Report each site as well as the total.
- Training twice as long lowered the score on both groups of sites.
- **Masking part of the sound and learning to fill it in is a side bet.** The closest study gained about 1 point from it on new sites (*read*). Letting a model learn from its own confident guesses looks stronger. We are testing both.
- DINOv3 weights require anything built on them to carry Meta's licence, so we do not use them.
- **For more unlabelled sound, start with the [Australian Antarctic Data Centre](https://data.aad.gov.au/).** It holds about 138,000 usable hours from the same region under CC BY 4.0. It also holds the full recordings behind the hidden test sites: Dumont d'Urville 2019 and 2021, Kerguelen 2019 and 2020. Exclude those before downloading. Two moorings run into the next year, so use Kerguelen 2016 only from 11 March and 2021 only from 10 February.
- Casey 2019 now has [labels from three analysts](https://data.aad.gov.au/metadata/records/AAS_4636_Common_Ground_Annotated_Acoustic_Dataset). Keep it out of training: it is a fresh test.
- Downsweeps are hardest. One team looked at 80 confident "mistakes" and found 78 were real calls nobody had marked (*read*).
- Choose every setting on held-out training sites. Score validation once. Say so when a number was tuned on validation.

## Talking about results

- Say "possible" until a person or an independent source confirms it.
- Say how many recordings, how many days and how many places. They are different numbers.
- No listening result here shows what a whale means, or that one whale answered another. That question belongs to [whales2human](https://github.com/DenisSergeevitch/whales2human).
- Credit whoever made the recording, name the licence, and say what you changed.
