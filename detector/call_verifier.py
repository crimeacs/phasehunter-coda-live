"""Second vote from spectral profiles, temporal contrast and hard-negative controls."""
import numpy as np
from functools import lru_cache
from pathlib import Path
from scipy.fft import rfft


def descriptors(x,band):
    """x is a batch of full physical six-second windows."""
    low=band=='low'
    n,hop,fft,lo,hi=(125,20,250,5,95) if low else (240,100,256,4,116)
    y=x-x.mean(axis=1,keepdims=True)
    frames=np.lib.stride_tricks.sliding_window_view(y,n,axis=1)[:,::hop]
    spec=abs(rfft(frames*np.hanning(n).astype('float32'),n=fft,axis=-1))[:,:,lo:hi]
    scale=np.maximum(spec.max(axis=(1,2),keepdims=True),1e-15)
    z=np.log(np.maximum(spec/scale,1.e-5))
    contrast=z-np.median(z,axis=1,keepdims=True)
    spatial=z-np.median(z,axis=2,keepdims=True)
    p=abs(rfft(y,axis=1))**2
    dominant=p.max(axis=1)/np.maximum(p.sum(axis=1),1e-30)
    bs=3 if low else 4
    groups=[dominant[:,None]]
    for values in [z,contrast,spatial]:
        b=values.reshape(len(values),len(values[0]),-1,bs).max(axis=3)
        groups.extend([b.mean(axis=1),b.std(axis=1),b.max(axis=1)])
    return np.concatenate(groups,axis=1)


@lru_cache
def trees(band):
    with np.load(Path(__file__).with_name('verify-'+band+'.npz'),allow_pickle=False) as data:
        return tuple(data[key] for key in ('col','cut','left','right','value'))


def vote(x,band):
    f=descriptors(x,band)
    col,cut,left,right,value=trees(band)
    idx=np.zeros((len(f),len(col)),dtype=int)
    t=np.arange(len(col))[None,:]
    row=np.arange(len(f))[:,None]
    for _ in range(12):
        idx=np.where(f[row,col[t,idx]]<=cut[t,idx],left[t,idx],right[t,idx])
    votes=value[t,idx].mean(axis=1)
    return votes, f[:,0]


def downsweep(x):
    """Seek a transient falling narrow-band ridge around 20 Hz, away from frame edges."""
    win=100
    frames=np.lib.stride_tricks.sliding_window_view(x,win,axis=1)[:,::10]
    z=abs(rfft(frames*np.hanning(win).astype('float32'),n=250,axis=-1))[:,:,8:41]
    z=z/np.maximum(np.median(z,axis=(1,2),keepdims=True),1e-15)
    ridges=z[:,:,7:23]
    hz=ridges.argmax(axis=2)+15
    level=ridges.max(axis=2)
    isolated=level>np.maximum(3.0,2.5*np.median(z,axis=2))
    valid=np.zeros(len(x),dtype=bool)
    for lag in (5,8,11,14):
        hi,lo=hz[:,:-lag],hz[:,lag:]
        falling=(hi>=21)&(hi<=29)&(lo>=15)&(lo<=22)&(hi-lo>=3)
        valid|=np.any(falling&isolated[:,:-lag]&isolated[:,lag:]&(level[:,lag//2:-(lag-lag//2)]>3),axis=1)
    return valid


def verify(x,band):
    p,_=vote(x,band)
    # Only the detector passband can support a tonal rejection. Current and
    # pressure drift below 5 Hz can dominate the full-waveform power at depth.
    lo,hi=(5,95) if band=='low' else (40,900)
    energy=abs(rfft(x,axis=1)[:,6*lo:6*hi])**2
    tone=energy.max(axis=1)/np.maximum(energy.sum(axis=1),1.e-30)
    ok=(p>=.50)&(tone[:,None]<.25)
    if band=='low':
        ok[:,2]&=downsweep(x)&(p[:,2]>=.65)
    return ok,p
