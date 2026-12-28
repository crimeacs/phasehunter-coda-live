"""Six-second call classifiers. Physical sample rates only, never sped-up playback."""
from functools import lru_cache
from pathlib import Path
import math
import json
import numpy as np
import torch
from torch import nn
from scipy.signal import resample_poly

ROOT = Path(__file__).parent
VERSION = "calls-1"
BANDS = {"low": (250, ("background", "blue", "fin")), "song": (2000, ("background", "humpback", "right"))}
NAMES = {"blue":"Blue whale", "fin":"Fin whale", "humpback":"Humpback whale",
         "right":"Right whale"}


def sample(x, sr, target):
    if sr == target:
        return x
    gcd = math.gcd(int(sr), target)
    return resample_poly(x, target // gcd, int(sr) // gcd).astype('float32')


def features(x, band):
    """Normalized spectral energy, transient change and an absolute frequency axis."""
    low = band == "low"
    n, hop, start, stop = (192, 25, 6, 70) if low else (192, 96, 3, 83)
    win = torch.hann_window(n)
    s = torch.stft(x, n, hop, window=win, return_complex=True).abs()[:, start:stop]
    scale = s.amax(dim=(1,2), keepdim=True).clamp_min(1e-12)
    z = (s/scale).clamp_min(1e-5).log()
    delta = z-z.median(dim=-1, keepdim=True).values
    hz = torch.linspace(-1,1,stop-start)[None,:,None].expand_as(z)
    return torch.stack(((z-z.mean(dim=(1,2),keepdim=True))/2, delta/2, hz),dim=1)


def network(band):
    layers = []
    channels = 3
    for out in (12, 20, 32, 48):
        layers += [nn.Conv2d(channels, out, 3, padding=1, bias=False),
                   nn.BatchNorm2d(out), nn.ReLU(), nn.MaxPool2d(2)]
        channels = out
    return nn.Sequential(*layers, nn.AdaptiveMaxPool2d((4,1)), nn.Flatten(),
                         nn.Dropout(.25), nn.Linear(4*channels, len(BANDS[band][1])))


@lru_cache
def load_model(band):
    from safetensors.torch import load_file
    model = network(band)
    model.load_state_dict(load_file(str(ROOT/f"calls-{band}.safetensors")))
    return model.eval()


@lru_cache
def policy():
    return json.loads((ROOT/"call_policy.json").read_text())


@lru_cache
def history():
    return json.loads((ROOT/"call_history.json").read_text())


def saved_calls(row):
    stored = row.get("whale_calls")
    backfill = history().get(row.get("sample_id"))
    if not stored:
        stored = backfill
    elif (stored.get("version")==VERSION and "humpback_extension" not in stored
          and backfill and "humpback_extension" in backfill):
        stored = dict(stored, humpback_extension=backfill["humpback_extension"])
    if stored and stored.get("version") == VERSION:
        return dict(stored, secondary_min=policy()["secondary_min"],
                    humpback_enabled=policy().get("humpback_enabled",False))
    return None


def candidates(scores, thresholds):
    result = []
    for species, limit in thresholds.items():
        score = scores.get(species)
        if isinstance(score, (int,float)) and 0.90 <= limit <= score <= 1:
            result.append(dict(species=species, name=NAMES[species], score=score,
                               threshold=limit, version=VERSION, kind="call"))
    return sorted(result,key=lambda r:-r['score'])


def windows(x, rate, seconds=6):
    size = rate*seconds
    if len(x) < size:
        return np.pad(x, (0,size-len(x)))[None,:]
    offsets = list(range(0,len(x)-size+1,3*rate))
    if offsets[-1] != len(x)-size:
        offsets.append(len(x)-size)
    return np.stack([x[i:i+size] for i in offsets])


@torch.inference_mode()
def analyze_calls(wav, sr, preset=""):
    x = np.asarray(wav, dtype=np.float32)
    result = dict(version=VERSION, scores={}, candidates=[], calibrated=False,
                  humpback_enabled=policy().get("humpback_enabled",False),
                  secondary_min=policy()["secondary_min"],
                  review_only=policy()["review_only"], thresholds=policy()["thresholds"])
    if (x.ndim != 1 or sr < 200 or len(x) < sr*5 or not np.isfinite(x).all()
            or float(np.ptp(x)) < 1e-10):
        return dict(result, abstention="insufficient_signal")
    x = x - x.mean()
    from call_verifier import verify
    # The right whale reference calls are Atlantic. Retain Pacific scores for review.
    if preset.startswith(("ooi_", "orcasound_", "mbari_", "s08_hiceas", "haro")):
        result["review_only"] = sorted(set(result["review_only"]+["right"]))
    scores = result["scores"]
    checks = result["verification"] = {}
    passed = {}
    for band, (rate, labels) in BANDS.items():
        if sr < (200 if band == 'low' else rate):
            continue
        y = windows(sample(x,sr,rate),rate)
        if float(np.max(np.abs(y))) < 1e-9:
            continue
        model = load_model(band)
        spec = features(torch.from_numpy(y), band)
        if band == "song" and len(x) >= sr*6:
            from humpback import extend
            z = model[:16](spec)
            logits = model[16:](z)
            ext = extend(y, z, policy()["humpback_extension"])
            ext["offset_s"] = round(min(ext.pop("window_index")*3, max(0,len(x)/sr-6)),3)
            result["humpback_extension"] = ext
        else:
            logits = model(spec)
        probs = logits.softmax(dim=-1).numpy()
        for j, name in enumerate(labels[1:],1):
            best = int(np.argmax(probs[:,j]))
            score = scores[name] = float(probs[best,j])
            limit = result["thresholds"].get(name)
            if name in result["review_only"] or not limit or score < limit:
                continue
            eligible = np.flatnonzero(probs[:,j] >= limit)
            ok, votes = verify(y[eligible], band)
            accepted = eligible[ok[:,j]]
            if len(accepted):
                best = int(accepted[probs[accepted,j].argmax()])
                passed[name] = scores[name] = float(probs[best,j])
            checks[name] = dict(passed=bool(len(accepted)),
                vote=float(votes[np.flatnonzero(eligible==best)[0],j]),
                offset_s=round(min(best*3, max(0,len(x)/sr-6)),3))
    result["candidates"] = candidates(passed, result["thresholds"])
    return result


@lru_cache
def recording_times():
    return json.loads((ROOT/"recording_utc.json").read_text())


def observed_at(row):
    return row.get("recording_utc") or recording_times().get(row.get("sample_id"))


def selected_call(row, human_label=None):
    """Revalidate stored scores with the current policy. A veto applies to both heads."""
    from guard_service import archived_review, flag
    if (row.get("duplicate_excluded") or human_label in ("false_positive","vessel") or row.get("human_label") in ("false_positive","vessel")
            or row.get("is_vessel") or archived_review(row).get("vessel_flag")
            or flag(dict(row,status=row.get("vessel_status")))):
        return None
    stored = saved_calls(row)
    if not stored or stored.get("abstention"):
        return None
    from sonar_guard import vetoes
    blocked = vetoes(row)
    for c in candidates(stored.get("scores",{}), policy()["thresholds"]):
        if c["species"] in blocked:
            continue
        check = stored.get("verification",{}).get(c["species"],{})
        species = c["species"]
        vote = check.get("vote")
        if (check.get("passed") is not True or type(vote) not in (int,float)
                or not policy()["secondary_min"][species] <= vote <= 1
                or species in stored.get("review_only",[]) or species in policy()["review_only"]
                or (species=="right" and str(row.get("preset") or "").startswith(
                    ("ooi_", "orcasound_", "mbari_", "s08_hiceas", "haro")))):
            continue
        if c in stored.get("candidates",[]) and stored.get("thresholds",{}).get(c["species"])==c["threshold"]:
            return c
    return None if "humpback" in blocked else extended_call(stored)


def extended_call(stored):
    """Recheck the independent binary head. Never promote a listening-only score."""
    if (not stored or not policy().get("humpback_enabled") or stored.get("version") != VERSION
            or stored.get("abstention") or "humpback" in stored.get("review_only",[])
            or "humpback" in policy()["review_only"]):
        return None
    spec = policy()["humpback_extension"]
    ext = stored.get("humpback_extension") or {}
    score, vote = ext.get("score"), ext.get("vote")
    guard = ext.get("guard_score")
    if (ext.get("version") == spec["version"] and ext.get("eligible") is True
            and ext.get("guard_min") == spec["guard_min"] and type(guard) in (int,float)
            and spec["guard_min"] <= guard <= 1
            and ext.get("review") is True and ext.get("threshold") == spec["high_min"]
            and type(score) in (int,float) and spec["high_min"] <= score <= 1
            and type(vote) in (int,float) and spec["secondary_min"] <= vote <= 1):
        return dict(kind="call",species="humpback",name=NAMES["humpback"],score=score,
                    version=spec["version"],threshold=spec["high_min"])
    return None


def proposed_species(stored):
    labels = [c["species"] for c in (stored or {}).get("candidates",[])]
    if "humpback" not in labels and extended_call(stored):
        labels.append("humpback")
    return labels


def check_overlap(screen, review, wav, sr, preset):
    """Preserve a song only if the original and both masked views qualify.

    A periodic signal near the lower edge of the song band can coexist with
    higher song units. Require the same physical six seconds, both model
    thresholds and no remaining same-band veto in either filtered view.
    This can only recheck an existing proposal. Never score a new alert here.
    """
    blocked = set((screen or {}).get('blocked', []))
    songs = blocked.intersection(('humpback','right'))
    peak = (screen or {}).get('peak_hz') or 0
    if (not songs or sr<2000 or len(wav)!=6*sr or not 95<=peak<900
            or blocked.intersection(('fin','blue')) or screen.get('basis')!='periodic'):
        return screen
    keep = songs.intersection(proposed_species(review))
    if not keep: return screen
    from scipy.signal import butter, sosfiltfilt
    from sonar_guard import analyze
    for width in (25,50):
        filt = butter(6, [peak-width,peak+width], btype="bandstop",fs=sr,output="sos")
        clean = sosfiltfilt(filt, np.asarray(wav,dtype=np.float64))
        keep.difference_update(analyze(clean,sr)['blocked'])
        keep.intersection_update(proposed_species(analyze_calls(clean,sr,preset)))
        if not keep: break
    return dict(screen,blocked=sorted(blocked-keep),mask_retained=sorted(keep))


def apply_calls(payload, wav, sr, preset):
    review = analyze_calls(wav, sr, preset)
    if payload.get("sonar"):
        payload["sonar"] = check_overlap(payload["sonar"], review, wav, sr, preset)
    payload["whale_calls"] = review
    candidate = selected_call(payload)
    if candidate:
        title = candidate["name"]+" call candidate"
        payload["interpretation"].update(headline=title, category="call_candidate",
            summary=f"{title} · acoustic score {candidate['score']:.3f}",
            confidence_label="Candidate", caveat="Species unverified. Score is not a probability.")



@lru_cache
def clip_keys():
    return json.loads((ROOT/"clip_keys.json").read_text())


def exclude_duplicates(rows, label):
    """Propagate reviewer and vessel vetoes across byte-identical saved station clips."""
    from guard_service import archived_review, flag
    def key(row):
        sid = row.get("sample_id")
        return row.get("preset"),row.get("audio_sha256") or clip_keys().get(sid) or sid or row.get("id") or id(row)
    veto = {key(r) for r in rows if label(r) in ("vessel","false_positive") or
            r.get("is_vessel") or archived_review(r).get("vessel_flag") or
            flag(dict(r,status=r.get("vessel_status")))}
    # Only merge vetoes for identical saved samples at the same station.
    from sonar_guard import saved
    blocked = {}
    for r in rows:
        info = saved(r)
        if info and info.get("blocked"):
            blocked.setdefault(key(r),[]).append(info)
    out = []
    for r in rows:
        k=key(r)
        if k in blocked:
            copies=blocked[k]
            strongest=max(copies,key=lambda a:a.get("score") or 0)
            info=dict(strongest,blocked=sorted({v for a in copies for v in a["blocked"]}))
            r=dict(r,sonar=info)
        out.append(dict(r,duplicate_excluded=True) if k in veto else r)
    return out
