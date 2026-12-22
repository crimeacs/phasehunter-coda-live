"""Pick and make the 100 recordings in assets/wall: drawn at random inside each outcome, so the wall has the measured rates.
Needs the NOAA index (targets.json), our scores for it (wall/scores.json) and the FLAC reader, which are not in this repository."""
import json,random,sys,os,subprocess,io,datetime
from concurrent.futures import ThreadPoolExecutor
import numpy as np, soundfile as sf
from PIL import Image
from scipy.signal import spectrogram,butter,sosfiltfilt
from scipy.ndimage import gaussian_filter
R=os.path.expanduser('~/Documents/poseidon-release-20261221/recall/postpub'); sys.path.insert(0,R)
from xwav import Reader
OUT=os.path.expanduser('~/Documents/poseidon-redesign/assets/wall'); os.makedirs(OUT,exist_ok=True)
T=json.load(open(R+'/targets.json')); S=[o for o in json.load(open('wall/scores.json')) if 'hits' in o and o['w']]
rng=random.Random(20261221); pick=[]
for lab,flag,n in(('Mn',1,40),('Mn',0,20),('Background',0,38),('Background',1,2)):
    pool=sorted(o['id'] for o in S if T[o['id']]['label']==lab and ('humpback' in o['hits'])==bool(flag)); pick+=[(i,lab=='Mn',bool(flag)) for i in rng.sample(pool,n)]
B={o['id']:o for o in S}
def one(a):
    i,whale,flag=a; t=T[i]; w=B[i]['w']; c=[q for q in w if q[2]] or w; at=max(c,key=lambda q:q[1])[0]
    y=Reader(t['flac_compressed_xwav_object']).snippet(int(t['subchunk_index']))[0].astype('f8'); sr=10000; L=len(y)/sr
    s=max(0,min(at+3-10,L-20)); x=y[int(s*sr):int((s+20)*sr)]; x=sosfiltfilt(butter(4,60,'hp',fs=sr,output='sos'),x-x.mean())
    f,tt,P=spectrogram(x,sr,nperseg=1024,noverlap=1024-250,nfft=2048); d=10*np.log10(P+1e-20)
    hz=np.geomspace(80,2000,120); d=np.array([np.interp(hz,f,k) for k in d.T]).T; d-=np.median(d,1,keepdims=True); d=gaussian_filter(d,(1.3,1.5)); lo=np.percentile(d,86); hi=max(np.percentile(d,99.6),lo+6)
    v=(np.clip((d-lo)/(hi-lo),0,1)**.9*255).astype('u1')[::-1]; im=np.zeros((*v.shape,4),'u1'); im[...,3]=v; Image.fromarray(im).resize((800,220),Image.LANCZOS).save(f'{OUT}/{i}.webp',quality=62,alpha_quality=60,method=6)
    x*=.7/np.percentile(np.abs(x),99.95); x=np.clip(x,-.98,.98); n=int(.05*sr); x[:n]*=np.linspace(0,1,n); x[-n:]*=np.linspace(1,0,n); b=io.BytesIO(); sf.write(b,x,sr,format='WAV',subtype='PCM_16')
    subprocess.run(['ffmpeg','-v','error','-y','-i','-','-ar','22050','-c:a','aac','-b:a','40k','-movflags','+faststart',f'{OUT}/{i}.m4a'],input=b.getvalue(),check=True)
    u=datetime.datetime.fromisoformat(t['begin_utc'])+datetime.timedelta(seconds=s); return dict(id=i,whale=whale,flag=flag,site=B[i]['site'],day=u.strftime('%Y-%m-%d'),from_=round(s,1),span=[max(0,at-s),min(20,at-s+6)])
with ThreadPoolExecutor(4) as ex: O=list(ex.map(one,pick))
json.dump(O,open('wall/wall.json','w'))
PLACE=dict(phr_a='Pearl and Hermes Reef, Hawaii',phr_b='Pearl and Hermes Reef, Hawaii',tinian='Tinian, Northern Mariana Islands',saipan='Saipan, Northern Mariana Islands',pagan='Pagan, Northern Mariana Islands',hawaii='Hawaii Island',crosssm='Cross Seamount, south of Hawaii',kauai='Kauai, Hawaii',wake='Wake Island',laddsm_s='Ladd Seamount, Hawaii',kingman='Kingman Reef',palmyra_wt='Palmyra Atoll',palmyra_ns='Palmyra Atoll',equator='the equator, central Pacific',howland='Howland Island')
json.dump([[o['id'],int(o['whale']),int(o['flag']),PLACE[o['site']],o['day']] for o in O],open(OUT+'/wall.json','w'),separators=(',',':'))
G=Image.new('L',(3000,1000))
for k,o in enumerate(O): G.paste(Image.open(f"{OUT}/{o['id']}.webp").getchannel('A').resize((300,100),Image.LANCZOS),(k%10*300,k//10*100))
X=Image.new('RGBA',G.size,(7,52,60,0)); X.putalpha(G); X.save(OUT+'/all.webp',quality=50,alpha_quality=50,method=6)
import collections; print(collections.Counter((o['whale'],o['flag']) for o in O),collections.Counter(o['site'] for o in O),O[0])
