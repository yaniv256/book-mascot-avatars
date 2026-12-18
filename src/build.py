#!/usr/bin/env python3
"""build.py <version>: writes slot/frame.html + slot/manifest.json for the daemon slot from rest.svg and keys/keys.json. Install with slot/install.sh (copies to ~/.b3/plugins/avatars/bounce).
The mouth: five leaves whose points blend between drawn keys. Until phoneme timing is wired, loudness walks rest -> E -> C -> aa (a small open bowl, an open smile, wide open)."""
import json,os,sys,hashlib,subprocess
SRC=os.path.dirname(os.path.abspath(__file__));H=os.path.dirname(SRC);B=SRC+'/art';ver=sys.argv[1]   # public layout: src/art holds the drawings, the repo root gets frame.html
SFX=sorted(os.path.splitext(f)[0] for f in os.listdir(H+'/assets') if f.endswith('.wav'))   # every sound in slot/assets goes in the manifest (host limit 16, 256 KB each)
assert len(SFX)<=16
svg=open(B+'/rest.svg').read();inner='\n'.join(l for l in svg[svg.index('>')+1:svg.rindex('</svg>')].split('\n') if 'id="mouth/' not in l)
K=json.load(open(B+'/keys/keys.json'));leaves=list(K['counts']);keys={k:{l:[c for p in v[l] for c in p] for l in leaves} for k,v in K['keys'].items()}
arc='\n'.join(l for l in inner.split('\n') if 'id="arc/' in l);inner='\n'.join(l for l in inner.split('\n') if 'id="arc/' not in l);assert arc.count('<g ')==13   # the dotted trail stays on the ground when he jumps
mouth=''.join(f'<path id="m{i}" fill="{K["fills"][l]}"/>' for i,l in enumerate(leaves))
import re as _re
BL=json.load(open(B+'/keys/blink.json'));blink={e:{l:{s:[c for p in BL[e][l][s] for c in p] for s in ('rest','shut')} for l in ('lid','skin')} for e in ('eyeL','eyeR')}
GP=json.load(open(B+'/keys/gesture-point.json'));GU=json.load(open(B+'/keys/gesture-up.json'));gup={k:[c for p in v['pose'] for c in p] for k,v in GU.items()};GS=json.load(open(B+'/keys/gesture-side.json'));gside={k:[c for p in v['pose'] for c in p] for k,v in GS.items()};LIBM=json.load(open(B+'/keys/library.json'));LIB=[dict(m,pose={k:[c for p in v['pose'] for c in p] for k,v in json.load(open(B+'/keys/'+m['file'])).items()}) for m in LIBM];[m.pop('file') for m in LIB];GSL=json.load(open(B+'/keys/gesture-side-left.json'));gsidel={k:[c for p in v['pose'] for c in p] for k,v in GSL.items()};GPU=json.load(open(B+'/keys/gesture-push.json'));gpush={k:[c for p in v['pose'] for c in p] for k,v in GPU.items()};gest={k.replace('/','-'):{s:[c for p in v[s] for c in p] for s in ('rest','pose')} for k,v in GP.items()}
_F=json.load(open(B+'/clip-ball.json'))['frames'];H_JUMP=[round((412.07-_F[f]['cy'])/99.0*510*0.5,1) for f in range(54,96)]   # the clip's height per frame, half size
PO=json.load(open(B+'/keys/poses.json'));BODY=list(PO['rest']);KINDS=json.load(open(B+'/keys/body-rest.json'))['kind']
poses={n:{k:[c for p in v[k] for c in p] for k in BODY} for n,v in PO.items()};POLY=[k for k in BODY if KINDS[k]=='poly']
for k in BODY:                 # every arm, leg and shoe leaf's path gets an id the player can redraw
    pat=_re.compile(r'(<g id="'+k+r'"[^>]*><path )(fill="[^"]*" d="[^"]*"/></g>)');assert len(pat.findall(inner))==1,k;inner=pat.sub(lambda m:m.group(1)+'id="b-'+k.replace('/','-')+'" '+m.group(2),inner)
for e in ('eyeL','eyeR'):      # the lid's own path becomes one the player draws; the skin goes in just under it
    pat=_re.compile(r'<g id="'+e+r'/lid"[^>]*><path fill="[^"]*" d="[^"]*"/></g>');assert len(pat.findall(inner))==1,e
    inner=pat.sub(f'<path id="{e}-skin" fill="{BL["fill_skin"]}"/><g id="{e}/lid"><path id="{e}-lid" fill="{BL["fill_lid"]}"/></g>',inner)
# gaze: each eye's pupil and catchlight go in a group clipped by that eye's white, so they can move and never leave the eye
_defs=''
for e in ('eyeL','eyeR'):
    _w=_re.search(r'<g id="'+e+r'/white"[^>]*><path fill="[^"]*" d="([^"]*)"/></g>',inner).group(1);_defs+=f'<clipPath id="clip-{e}"><path d="{_w}"/></clipPath>'
    _parts=[_re.search(r'<g id="'+e+'/'+k+r'"[^>]*>.*?</g>',inner).group(0) for k in ('pupil','catch')]
    for _p in _parts:inner=inner.replace(_p,'',1)
    _anchor=_re.search(r'<g id="'+e+r'/white"[^>]*>.*?</g>',inner).group(0);inner=inner.replace(_anchor,_anchor+f'<g clip-path="url(#clip-{e})"><g id="gaze-{e}">'+''.join(_parts)+'</g></g>',1)
_ls=inner.split('\n');legs='\n'.join(l for l in _ls if 'id="leg' in l);shoes='\n'.join(l for l in _ls if 'id="shoe' in l);upper='\n'.join(l for l in _ls if 'id="leg' not in l and 'id="shoe' not in l)
assert legs.count('<g ')==6 and shoes.count('<g ')==18,(legs.count('<g '),shoes.count('<g '))   # the nod moves the upper body only: legs and shoes stay planted (a viewer)
# 0.18.4: the arm and hand leaves carry 4x the points (each segment of the drawn Catmull-Rom outline split at 1/4, 1/2, 3/4 ON the curve),
# in the rest pose and in every pose alike, so point i still means the same place in all of them and the drawn shapes do not change;
# a newly traced gesture (thumbs up, frame 240) can then hold finger creases and knuckles the old 20-27 points could not.
SUB=4
def _crsub(F):
    n=len(F)//2;P=[(F[2*i],F[2*i+1]) for i in range(n)];o=[]
    for i in range(n):
        a,b_,c,e=P[(i-1)%n],P[i],P[(i+1)%n],P[(i+2)%n]
        c1=(b_[0]+(c[0]-a[0])/6,b_[1]+(c[1]-a[1])/6);c2=(c[0]-(e[0]-b_[0])/6,c[1]-(e[1]-b_[1])/6)
        for j in range(SUB):
            t=j/SUB;u=1-t;x=u**3*b_[0]+3*u*u*t*c1[0]+3*u*t*t*c2[0]+t**3*c[0];y=u**3*b_[1]+3*u*u*t*c1[1]+3*u*t*t*c2[1]+t**3*c[1];o+= [round(x,1),round(y,1)]
    return o
_ARM=lambda k:k.startswith(('armL/','armR/','handL/','handR/'))
_base={k:len(v) for k,v in poses['rest'].items() if _ARM(k)}
def _up(d):
    for k in list(d):
        if _ARM(k) and k in _base and len(d[k])==_base[k]: d[k]=_crsub(d[k])
for _n in poses: _up(poses[_n])
for _k,_v in (gest.items() if isinstance(gest,dict) else []):   # the emphasis gesture, keyed 'armL-sil', {rest, pose}
    _kk=_k.replace('-','/',1)
    if _kk in _base:
        for _f in ('rest','pose'):
            if isinstance(_v.get(_f),list) and len(_v[_f])==_base[_kk]: _v[_f]=_crsub(_v[_f])
for _d in (gup,gside,gsidel,gpush,gest if isinstance(gest,dict) else {}): _up(_d)
for _m in LIB: _up(_m['pose'])
FILL = {   # what the build puts into src/player.html: each {{name}} in the page gets this value (the drawings and the data the player reads)
    'ver': ver,
    '_defs': _defs,
    'arc': arc,
    'legs': legs,
    'upper': upper,
    'mouth': mouth,
    'shoes': shoes,
    'keys': json.dumps(keys,separators=(',',':')),
    'leaves': json.dumps(leaves),
    'poses': json.dumps(poses,separators=(',',':')),
    'POLY': json.dumps(POLY),
    'H_JUMP': json.dumps(H_JUMP),
    'blink': json.dumps(blink,separators=(',',':')),
    'gest': json.dumps(gest,separators=(',',':')),
    'gup': json.dumps(gup,separators=(',',':')),
    'gpush': json.dumps(gpush,separators=(",",":")),
    'gsidel': json.dumps(gsidel,separators=(",",":")),
    'gside': json.dumps(gside,separators=(',',':')),
    'LIB': json.dumps(LIB,separators=(",",":")),
}
frame = open(SRC + '/player.html').read()
for _k, _v in FILL.items(): frame = frame.replace('{{' + _k + '}}', str(_v))

open(H+'/frame.html','w').write(frame);h=lambda p:hashlib.sha256(open(p,'rb').read()).hexdigest();voice=H+'/voice.wav'
head=subprocess.run(['git','-C',B,'log','-1','--format=%h'],capture_output=True,text=True).stdout.strip()
man={"id":"bounce","name":f"Bounce {ver}","version":ver,"entry":"frame.html","sandbox":"allow-scripts","needs":["voice"],"optional":["events"],"size":300,"protocol":"b3plugin/0","features":["voice"],
"description":"Bounce, a mascot by Dan McCreary, traced to vectors by hand. His mouth follows the sounds of the words: nine drawn shapes chosen by the host's phoneme times, 0.1 s ahead of the sound as in his clip; where a sentence has no phoneme times the mouth stays at rest (no loudness fallback). He blinks (a drawn closed-eye key) and bounces as in his clip (frames 54-95: crouch, take-off, feet dangling, flat for landing, arms lagging and settling; half the clip's height) with a landing sound, when he starts to speak and now and then when idle. Gestures: on a word of emphasis he points down twice (clip frame 111); on 'evidence' he raises a finger (clip frame 150); a nod with a little sideways slide on words of assent (clip frame 24); his brows move now and then and lift at the top of a jump; his eyes look around in quick jumps.",
"credit":"Character and drawing: Dan McCreary, github.com/dmccreary/book-mascots, CC BY-NC-SA 4.0. Vector tracing and mouth keys: this avatar's maker; same licence.","license":"CC-BY-NC-SA-4.0",
"sha256":{"frame.html":h(H+'/frame.html'),"voice.wav":h(voice),**{"assets/"+n+".wav":h(H+"/assets/"+n+".wav") for n in SFX}},"sfx":[{"name":n,"path":"assets/"+n+".wav","sha256":h(H+"/assets/"+n+".wav")} for n in SFX],"assets":{n:{"url":"assets/"+n+".wav","sha256":h(H+"/assets/"+n+".wav")} for n in SFX},"voice":{"file":"voice.wav"},"build":f"bounce-avatar.dev {head}+ rest.svg, keys/keys.json"}
json.dump(man,open(H+'/manifest.json','w'),indent=1);print(man['name'],len(frame)//1024,'KB')
