"""Binary humpback detector using frozen spectrogram representations."""
from functools import lru_cache
from pathlib import Path
import torch
import numpy as np
from scipy.special import expit


@torch.inference_mode()
def encode(y, z=None):
    from whale_calls import features, load_model
    from call_verifier import descriptors
    if z is None:
        z = load_model("song")[:16](features(torch.from_numpy(y), "song"))
    peak = z.amax(dim=-1).flatten(1)
    pooled = torch.cat([peak, z.mean(dim=-1).flatten(1),
                        z.amax(dim=2).std(dim=-1)], dim=-1)
    return np.concatenate([pooled.numpy(), descriptors(y, "song")], axis=1)


@lru_cache
def ensemble():
    with np.load(Path(__file__).with_name("humpback.npz"), allow_pickle=False) as d:
        return tuple(d[k] for k in ("col","cut","left","right","value","base","depth"))


def predict(f):
    col,cut,left,right,value,base,depth = ensemble()
    idx = np.zeros((len(f),len(col)),dtype=int)
    t = np.arange(len(col))[None,:]
    row = np.arange(len(f))[:,None]
    for _ in range(int(depth)):
        idx = np.where(f[row,col[t,idx]]<=cut[t,idx],left[t,idx],right[t,idx])
    return expit(base+value[t,idx].sum(axis=1))


@lru_cache
def guard_trees():
    with np.load(Path(__file__).with_name("humpback-guard.npz"), allow_pickle=False) as d:
        return tuple(d[k] for k in ("col","cut","left","right","value","depth"))


def noise_guard(f):
    """ExtraTrees trained with hard negatives, scored on the same six seconds."""
    col,cut,left,right,value,depth = guard_trees()
    idx = np.zeros((len(f),len(col)),dtype=int)
    tree = np.arange(len(col))[None,:]
    row = np.arange(len(f))[:,None]
    for _ in range(int(depth)):
        idx = np.where(f[row,col[tree,idx]]<=cut[tree,idx],left[tree,idx],right[tree,idx])
    return value[tree,idx].mean(axis=1)


def extend(y, z, spec):
    """Votes are tied to the exact same physical six-second slice as the new score."""
    from call_verifier import verify
    inputs = encode(y, z)
    scores = predict(inputs)
    guard = None
    best = int(scores.argmax())
    relevant = np.flatnonzero(scores >= spec["review_min"])
    review = eligible = False
    vote = None
    if len(relevant):
        from scipy.fft import rfft
        ok, votes = verify(y[relevant], "song")
        power = abs(rfft(y[relevant],axis=1)[:,240:5400])**2
        tone = power.max(axis=1)/np.maximum(power.sum(axis=1),1.e-30)
        approved = relevant[ok[:,1] & (votes[:,1] >= spec["secondary_min"]) &
                            (scores[relevant] >= spec["high_min"])]
        weaker = relevant[(votes[:,1] >= spec["review_vote"]) & (tone < .25)]
        if len(approved):
            guard = noise_guard(inputs)
            approved = approved[guard[approved] >= spec["guard_min"]]
        if len(approved):
            eligible = review = True
            best = int(approved[scores[approved].argmax()])
        elif len(weaker):
            review = True
            best = int(weaker[scores[weaker].argmax()])
        vote = float(votes[np.flatnonzero(relevant==best)[0], 1])
    return dict(score=float(scores[best]), eligible=eligible, review=review,
                vote=vote, version=spec["version"], threshold=spec["high_min"],
                guard_score=float(guard[best]) if guard is not None else None,
                guard_min=spec["guard_min"],
                review_threshold=spec["review_min"], window_index=best)
