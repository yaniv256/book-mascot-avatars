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
frame=f"""<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bounce {ver}</title>
<!-- Bounce, a mascot by Dan McCreary (github.com/dmccreary/book-mascots), CC BY-NC-SA 4.0. Traced to vectors by hand over a tracer's projection; mouth keys drawn from frames of a generated clip. -->
<style>html,body{{margin:0;height:100%;background:transparent;overflow:hidden}}svg{{display:block;width:100%;height:100%}}#fig{{transform-box:fill-box;transform-origin:50% 100%}}</style></head><body>
<svg id="stage" xmlns="http://www.w3.org/2000/svg" viewBox="-300 -270 2264 1614" preserveAspectRatio="xMidYMax meet"><defs>{_defs}</defs><g id="trail">{arc}</g><g id="fig"><g id="legs">{legs}</g><g id="upper">{upper}<g id="mouth">{mouth}</g></g><g id="shoes">{shoes}</g></g></svg>
<script>
(function(){{var ID="bounce",KEYS={json.dumps(keys,separators=(',',':'))},LEAVES={json.dumps(leaves)},OPEN=["rest","E","C","aa"];
/* Which mouth for which sound (ARPAbet, stress digits dropped). Checked against the clip by mouth area per frame: AW, AE and EH are his widest mouths (I first sent AW to the round o from one frame seen on a sheet; measured over its 5 uses it is wide). The toothy grin (ee) is for IY and IH only; every other consonant (S, T, D, N, K...) got the small open mouth E in 0.6.0. From 0.7.0 they are ee again, as Rhubarb defines shape B (most consonants): ee is now drawn from the frame a person picked FOR ee (147: teeth together, a dark gap each side), and E (154) is an open mouth with two rows of teeth, wrong for a T or an S. It was ee for all of them until a viewer saw 'very big teeth filling up the whole mouth' about half the time. */
var SOUND={{M:"m",B:"m",P:"m",F:"fv",V:"fv",L:"H",UW:"oo",OW:"oo",W:"oo",OY:"oo",UH:"oo",AO:"E",ER:"E",R:"E",AA:"aa",AY:"aa",AW:"aa",AE:"aa",EH:"aa",AH:"C",EY:"C",IY:"ee",IH:"ee"}};
var LEAD=80;       /* ms the mouth runs ahead of the sound: measured on the clip (mouth area against phoneme times: agreement 0.26 at 0, 0.63 at 80, 0.57 at 100) */
var fig=document.getElementById("fig"),els=LEAVES.map(function(_,i){{return document.getElementById("m"+i)}}),level=0,open=0,swell=0,first=false,delta=0,phones=[],
  cur=null,q=new URLSearchParams(location.search),test=q.get("open"),diag={{phones:0,timed:0,loud:0}};
function now(){{return typeof window.__t==="number"?window.__t:performance.now()}}
function post(m){{try{{parent.postMessage(m,"*")}}catch(_){{}}}}
function cr(P){{var n=P.length/2,d="M"+P[0].toFixed(1)+" "+P[1].toFixed(1);for(var i=0;i<n;i++){{var a=((i-1+n)%n)*2,b=i*2,c=((i+1)%n)*2,e=((i+2)%n)*2;
  d+="C"+(P[b]+(P[c]-P[a])/6).toFixed(1)+" "+(P[b+1]+(P[c+1]-P[a+1])/6).toFixed(1)+" "+(P[c]-(P[e]-P[b])/6).toFixed(1)+" "+(P[c+1]-(P[e+1]-P[b+1])/6).toFixed(1)+" "+P[c].toFixed(1)+" "+P[c+1].toFixed(1)}}return d+"Z"}}
function flat(k){{var o=[];for(var l=0;l<LEAVES.length;l++)o.push(KEYS[k][LEAVES[l]]);return o}}
function mix(A,B,f){{var o=[];for(var l=0;l<A.length;l++){{var a=A[l],b=B[l],P=new Array(a.length);for(var k=0;k<a.length;k++)P[k]=a[k]+(b[k]-a[k])*f;o.push(P)}}return o}}
function show(S){{cur=S;for(var l=0;l<S.length;l++)els[l].setAttribute("d",cr(S[l]))}}
function byLoudness(){{var o=Math.max(0,Math.min(1,open))*(OPEN.length-1),i=Math.min(OPEN.length-2,Math.floor(o));return mix(flat(OPEN[i]),flat(OPEN[i+1]),o-i)}}
/* Travel between mouths: each sound's shape is fully arrived when its sound begins; the move toward it starts inside the previous sound's tail (after 40 % of that sound,
   at most TRAVEL ms before the next begins), eased with a short push and a longer settle. So the mouth is in between two drawn shapes for most of the time, as on the
   traced face this player is modelled on. Was: a jump of at most 80 ms at each sound's start, which a viewer saw as "just playing the keyframes". */
var TRAVEL=150,seq=[];
function plan(){{seq=[];var prevE=null;for(var i=0;i<phones.length;i++){{var p=phones[i];if(prevE===null||p.s-prevE>70)seq.push({{k:"rest",s:prevE===null?p.s-400:prevE+10,e:p.s}});seq.push(p);prevE=p.e}}if(prevE!==null)seq.push({{k:"rest",s:prevE+10,e:prevE+600}})}}
function ease(u){{var w=Math.pow(Math.max(0,Math.min(1,u)),0.7);return w*w*(3-2*w)}}
function shapeAt(t){{var i=-1;for(var q=0;q<seq.length;q++)if(seq[q].s<=t)i=q;else break;if(i<0)return flat("rest");var a=seq[i],b=seq[i+1];if(!b)return flat(a.k);
  var T0=Math.max(a.s+0.4*(b.s-a.s),b.s-TRAVEL);if(t<=T0||a.k===b.k)return flat(a.k);diag.between=(diag.between||0)+1;return mix(flat(a.k),flat(b.k),ease((t-T0)/(b.s-T0)))}}
/* A word that arrives WITHOUT phonemes (a replay, or estimated times) is spelled into rough sounds from its letters and spread over its time, so the mouth still
   makes shapes. Without this the mouth stayed shut on such words: a viewer saw "audio plays without any mouth movements at all" () on a replay. */
function guess(pc){{var w=String(pc.text||"").toLowerCase().replace(/[^a-z]/g,""),s=pc.startMs,e=pc.endMs;if(!w||typeof s!=="number"||typeof e!=="number"||e<=s)return [];
  var D={{th:"DH",sh:"SH",ch:"CH",ee:"IY",ea:"IY",oo:"UW",ou:"AW",ow:"OW",ai:"EY",ay:"EY",oi:"OY",er:"ER",ph:"F",qu:"K"}},S={{a:"AE",e:"EH",i:"IH",o:"AA",u:"AH",y:"IY",b:"B",c:"K",d:"D",f:"F",g:"G",h:"HH",j:"JH",k:"K",l:"L",m:"M",n:"N",p:"P",q:"K",r:"R",s:"S",t:"T",v:"V",w:"W",x:"K",z:"Z"}},o=[];
  for(var i=0;i<w.length;){{var two=w.substr(i,2);if(D[two]){{o.push(D[two]);i+=2}}else{{if(!(w[i]==="e"&&i===w.length-1&&w.length>2))o.push(S[w[i]]||"AH");i++}}}}
  var out=[],step=(e-s)/Math.max(1,o.length);for(var k=0;k<o.length;k++)out.push({{p:o[k],startMs:s+k*step,endMs:s+(k+1)*step}});diag.guessed=(diag.guessed||0)+1;return out}}
function phoneAt(t){{for(var i=0;i<phones.length;i++){{var p=phones[i];if(p.s<=t&&t<p.e)return p}}return null}}
function timed(t){{for(var i=0;i<phones.length;i++)if(phones[i].s-400<=t&&t<=phones[i].e+400)return true;return false}}
addEventListener("message",function(e){{var d=e.data;if(!d||typeof d.b3plugin!=="string")return;
  if(d.b3plugin==="init"){{delta=(d.timeOrigin||performance.timeOrigin)-performance.timeOrigin;if(!boxSent&&(!d.features||d.features.indexOf("box")>=0)){{post({{b3plugin:"box",aspect:+(2264/1614).toFixed(4),ms:400}});boxSent=true;diag.box=2264/1614}}}}   /* 0.18.0: a wider stage, 300 px each side, so reaching arms are not cut (fine with a wider frame; the host takes the box message) */
  if(false);
  else if(d.b3plugin==="level")level=Math.max(0,Math.min(1,Number(d.value)||0));
  else if(d.b3plugin==="timeline"){{var out=[];emph=[];nWords=[];segStarts=[];upw=[];sidew=[];libw=[];((d.value&&d.value.segments)||[]).forEach(function(g){{if(typeof g.startMs==="number")segStarts.push(g.startMs+delta);(g.pieces||[]).forEach(function(pc){{if(/^(yes|yeah|okay|ok|sure|right|agreed|exactly)$/.test(String(pc.text||"").toLowerCase().replace(/[^a-z]/g,""))&&typeof pc.startMs==="number")nWords.push(pc.startMs+delta);if(EMPH.test(String(pc.text||"").toLowerCase().replace(/[^a-z]/g,""))&&typeof pc.startMs==="number")emph.push(pc.startMs+delta);if(UPW.test(String(pc.text||"").toLowerCase().replace(/[^a-z]/g,""))&&typeof pc.startMs==="number")upw.push(pc.startMs+delta);var lw=String(pc.text||"").toLowerCase().replace(/[^a-z]/g,"");for(var gi=0;gi<LIBG.length;gi++)if(LIBG[gi].re.test(lw)&&typeof pc.startMs==="number")libw.push({{t:pc.startMs+delta,g:LIBG[gi]}});if(SIDEW.test(String(pc.text||"").toLowerCase().replace(/[^a-z]/g,""))&&typeof pc.startMs==="number")sidew.push({{t:pc.startMs+delta,left:/\\b(dots?|trail|behind)\\b/i.test(String(g.text||(g.pieces||[]).map(function(x){{return x.text}}).join(" ")))}});var PHS=(pc.phonemes&&pc.phonemes.length)?pc.phonemes:guess(pc);PHS.forEach(function(ph){{
      out.push({{k:SOUND[String(ph.p||"").replace(/[0-9]/g,"").toUpperCase()]||"ee",s:ph.startMs+delta,e:ph.endMs+delta}})}})}})}});out.sort(function(a,b){{return a.s-b.s}});phones=out;diag.phones=out.length;plan()}}}});
function frame(t){{var T=now(),speaking=false;
  if(test!==null){{open=Number(test);show(byLoudness())}}
  else if(timed(T+LEAD)){{diag.timed++;speaking=true;show(shapeAt(T+LEAD))}}
  else{{diag.loud++;speaking=level>0.08;show(flat("rest"))}}   /* no phoneme times for this moment: the mouth WAITS at rest. The loudness fallback (open and closed only) was removed on a viewer's word: "The volume thingy is a fallback that is not performant. If we need to wait for the phonemes, let's wait for them." () */
  drawBlink(T);swell+=(level-swell)*0.3;var breath=Math.sin(T/1400)*0.006,sy=1+breath+swell*0.03,sx=1-breath*0.6-swell*0.018,J=jumpAt(T,speaking);drawBody(T,J);drawBrows(T,J);drawGaze(T,J,speaking);var N=nodAt(T);upperEl.setAttribute("transform","translate("+(22*N).toFixed(1)+","+(30*N).toFixed(1)+") rotate("+(9*N).toFixed(2)+" 1017 1000)");fig.setAttribute("transform","translate(0,"+(-J.y).toFixed(1)+") scale("+(sx*J.sx).toFixed(4)+","+(sy*J.sy).toFixed(4)+")");
  if(!first){{first=true;post({{b3plugin:"first-frame"}})}}}}
window.__frame=frame;window.__diag=diag;
/* the eyes look around, as on the traced face (a viewer asked to try it): quick jumps of gaze (saccades, 70 ms) every 0.7-3 s, mostly at the listener,
   sometimes aside or down while speaking; up at the top of a jump. Pupils and catchlights move together inside the eye, clipped by its white. ?gaze=x,y forces a look. */
var gzEls=[document.getElementById("gaze-eyeL"),document.getElementById("gaze-eyeR")],gx=0,gy=0,gfx=0,gfy=0,gtx=0,gty=0,gT0=0,gNext=600,gTest=q.get("gaze");
function pickGaze(T,speaking){{var r=Math.random();if(r<0.55){{gtx=(Math.random()-0.5)*8;gty=(Math.random()-0.5)*6}}else if(r<0.75){{gtx=(Math.random()<0.5?-1:1)*(18+Math.random()*12);gty=(Math.random()-0.5)*10}}else if(r<0.9){{gtx=(Math.random()-0.5)*14;gty=speaking?14+Math.random()*8:-12}}else{{gtx=(Math.random()-0.5)*30;gty=-14-Math.random()*6}}gfx=gx;gfy=gy;gT0=T;gNext=T+700+Math.random()*2300}}
function drawGaze(T,J,speaking){{if(gTest!==null){{var v=gTest.split(",");gx=Number(v[0]);gy=Number(v[1]||0)}}else{{if(T>=gNext)pickGaze(T,speaking);var u=Math.min(1,(T-gT0)/70);u=u*u*(3-2*u);gx=gfx+(gtx-gfx)*u;gy=gfy+(gty-gfy)*u}}
  var up=(J&&J.f>=62&&J.f<80)?-16*Math.sin(Math.PI*Math.min(1,(J.f-62)/18)):0;var tr="translate("+gx.toFixed(1)+","+(gy+up).toFixed(1)+")";gzEls.forEach(function(e){{if(e)e.setAttribute("transform",tr)}})}}
/* eyebrows (made bigger after a viewer could not catch them: 18-30 px lifts every 2.5-6.5 s, 38 at a jump's top; the nod 9 degrees, 0.9 s): a micro movement (a viewer asked for it): now and then both brows lift a little and settle; at the top of a jump they lift high (his note on
   frame 165). Score control from OnceJS is not wired yet. */
var browEls=[document.getElementById("browL"),document.getElementById("browR")],brNext=2500,brStart=null,brAmp=0,brShown=-1;
function browAt(T,J){{var up=0;if(J&&J.f>=62&&J.f<80)up=Math.max(up,38*Math.sin(Math.PI*Math.min(1,(J.f-62)/18)));
  if(brStart===null&&T>=brNext){{brStart=T;brAmp=18+Math.random()*12}}if(brStart!==null){{var d=T-brStart;if(d<900)up=Math.max(up,brAmp*Math.sin(Math.PI*d/900));else{{brStart=null;brNext=T+2500+Math.random()*4000}}}}return up}}
function drawBrows(T,J){{var u=browAt(T,J);if(Math.abs(u-brShown)<0.2)return;brShown=u;browEls.forEach(function(e){{if(e)e.setAttribute("transform","translate(0,"+(-u).toFixed(1)+")")}})}}
/* the nod of clip frame 24 (a viewer: "nodding and moving sideways a little... we want that gesture in"): the whole figure dips, tips a few degrees and slides a
   little sideways and back, 0.7 s; on words of assent (yes, yeah, okay, sure, right, agreed) and now and then at the start of a sentence. */
var upperEl=document.getElementById("upper"),nStart=null,nLast=-1e9,nWords=[],nTest=q.get("nod"),segStarts=[];
function nodAt(T){{if(nTest!==null){{var v=Number(nTest);return v}}if(nStart===null){{for(var i=0;i<nWords.length;i++)if(nWords[i]-LEAD<=T&&T<nWords[i]+150&&T-nLast>4000){{nStart=T;break}}
  if(nStart===null)for(var j=0;j<segStarts.length;j++)if(segStarts[j]<=T&&T<segStarts[j]+120&&T-nLast>9000&&Math.random()<0.5){{nStart=T;break}}if(nStart===null)return 0}}
  var d=T-nStart;if(d>=900){{nStart=null;nLast=T;return 0}}return Math.sin(Math.PI*d/900)}}
/* the bounce, as the clip does it (frames 54-95, 24 a second, a person's notes in hand/OPEN.md): crouch at 58, take-off 62, feet slanted from 66, flat by 72, landing 79,
   the arms tilted down going up, left high coming down, settling after. Height per frame from the clip (ball centre), HALF its size. Arms, legs and feet blend between
   drawn poses (keys/poses.json); a landing sound at 79. He jumps when he starts to speak (at most every 20 s) and now and then when idle. */
var POSES={json.dumps(poses,separators=(',',':'))},POLY={json.dumps(POLY)},JH={json.dumps(H_JUMP)},JKEYS=[[54,"rest"],[58,"crouch"],[62,"up"],[66,"apex"],[70,"apex"],[72,"fall"],[76,"fall"],[79,"land"],[82,"settle"],[87,"rest"]],
  bodyEls={{}},jStart=null,jLast=-1e9,jIdle=12000+Math.random()*20000,wasSpeaking=false,jTest=q.get("jump"),landed=false,FPS=24;
for(var bk in POSES.rest)bodyEls[bk]=document.getElementById("b-"+bk.replace("/","-"));
function poly(P){{var d="M"+P[0].toFixed(1)+" "+P[1].toFixed(1);for(var i=2;i<P.length;i+=2)d+="L"+P[i].toFixed(1)+" "+P[i+1].toFixed(1);return d+"Z"}}
function jumpAt(T,speaking){{if(jTest!==null)return jumpShape(Number(jTest));
  if(jPlan!==null&&jStart===null&&T>=jPlan){{jStart=T;landed=false;jPlan=null}}\n  else if(jStart===null&&jPlan===null&&((speaking&&!wasSpeaking&&T-jLast>20000)||(!speaking&&T>=jIdle))){{jStart=T;landed=false;post({{b3plugin:"sfx",name:pick(LANDS),at:Math.round(T+(79-54)*1000/FPS-delta)}});sfxSent=true}}wasSpeaking=speaking;
  if(jStart===null)return{{y:0,sx:1,sy:1,f:-1}};var d=T-jStart;if(d>=(95-54)*1000/FPS){{jStart=null;jLast=T;jIdle=T+25000+Math.random()*25000;return{{y:0,sx:1,sy:1,f:-1}}}}
  var J=jumpShape(d);if(!landed&&J.f>=79){{landed=true;thump()}}return J}}
function jumpShape(d){{var f=54+d*FPS/1000,i=Math.max(0,Math.min(JH.length-2,Math.floor(f-54))),u=(f-54)-i,y=JH[i]+(JH[i+1]-JH[i])*Math.max(0,Math.min(1,u));
  var sq=f<56?0:f<58?(f-56)/2:f<61?1-(f-58)/3:f<79?0:f<81?(f-79)/2:f<85?1-(f-81)/4:0;return{{y:y,sx:1+0.04*sq,sy:1-0.06*sq,f:f}}}}
function poseAt(f){{if(f<0)return null;for(var i=0;i<JKEYS.length-1;i++)if(f<JKEYS[i+1][0]){{var a=JKEYS[i],b=JKEYS[i+1];return [a[1],b[1],ease((f-a[0])/(b[0]-a[0]))]}}return null}}
var bShownKey="";
function drawBody(T,J){{if(J.f>=0){{sStart=null;uStart=null;if(libCur&&!gTestLib){{libw.push({{t:T,g:libCur.g}});if(libCur.g.front)armFront(libCur.g.front,false);libCur=null}}for(var wi=0;wi<libw.length;wi++)if(libw[wi].t<T)libw[wi].t=T}}   /* a gesture cut by a jump is not counted as played, so its 5-6 s rest does not swallow the next word; 0.18.3: a library word spoken DURING a jump waits for the landing (its 1.6 s window starts when he lands), so 'Hmm' at the start of a reply is no longer lost under the opening jump; and a library gesture the jump interrupts goes back in line instead of running its clock out unseen (it had started 0.2 s before the jump and was shown only fading out after the landing) */
  var P=poseAt(J.f),g=(P||J.f>=0)?0:pointNow(T),gu=(P||J.f>=0)?0:upAt(T),gs=(P||J.f>=0||gu>0||g>0)?0:sideAt(T),gp=(P||J.f>=0||gu>0||g>0||gs>0)?0:pushArm(T),gl=(P||J.f>=0||gu>0||g>0||gs>0||gp>0)?null:libAt(T),key=(P?P[0]+P[1]+P[2].toFixed(3):"")+"|"+g.toFixed(3)+"|"+gu.toFixed(3)+"|"+gs.toFixed(3)+"|"+gp.toFixed(3)+"|"+(gl?gl.g.name+gl.v.toFixed(3):"");if(key===bShownKey)return;bShownKey=key;
  for(var k in POSES.rest){{var A=P?POSES[P[0]][k]:POSES.rest[k],B=P?POSES[P[1]][k]:A,w=P?P[2]:0,X=new Array(A.length);for(var n=0;n<A.length;n++)X[n]=A[n]+(B[n]-A[n])*w;
    if(g>0&&GEST[k.replace("/","-")]){{var G=GEST[k.replace("/","-")].pose;for(var n2=0;n2<X.length;n2++)X[n2]=X[n2]+(G[n2]-X[n2])*g}}if(gu>0&&GUP[k]){{var U=GUP[k];for(var n3=0;n3<X.length;n3++)X[n3]=X[n3]+(U[n3]-X[n3])*gu}}if(gs>0&&(sLeft?GSIDEL:GSIDE)[k]){{var S=(sLeft?GSIDEL:GSIDE)[k];for(var n4=0;n4<X.length;n4++)X[n4]=X[n4]+(S[n4]-X[n4])*gs}}if(gp>0&&GPUSH[k]){{var Q=GPUSH[k];for(var n5=0;n5<X.length;n5++)X[n5]=X[n5]+(Q[n5]-X[n5])*gp}}if(gl&&gl.g.pose[k]){{var Lp=gl.g.pose[k];for(var n6=0;n6<X.length;n6++)X[n6]=X[n6]+(Lp[n6]-X[n6])*gl.v}}if(gl&&gl.g.orbit&&gl.g.pose[k]&&gl.ph>=0){{var O=gl.g.orbit,an=(O.ccw?-1:1)*2*Math.PI*gl.ph,fk=k.indexOf("hand")===0?1:0.5,ox=O.r*fk*(Math.cos(an)-1),oy=O.r*fk*Math.sin(an);for(var n7=0;n7<X.length;n7+=2){{X[n7]+=ox;X[n7+1]+=oy}}}}   /* orbit: the hand travels a circle during the hold (rewind) */
    bodyEls[k].setAttribute("d",POLY.indexOf(k)>=0?poly(X):cr(X))}}}}
/* the landing sound: the face asks the HOST to play assets/land.wav (b3plugin 'sfx', Elena's host feature): a frame's own audio did not sound on the phone. ?localsound plays the old synthesised thump inside the frame, for testing. */
var AC=null,sfxSent=false,jPlan=null,boxSent=false;var LANDS=["land"],SPRINGS=["dots-b"],lastPick={{}};function pick(L){{var c;do{{c=L[Math.floor(Math.random()*L.length)]}}while(L.length>1&&c===lastPick[L[0]]);lastPick[L[0]]=c;return c}}   /* 0.17.1: the dots use one sound, "spring three" of the SHORT set (sfx/set3/dots-b, 1.2 s), . 0.16.3: the landing is the original sound only (: "stick with just one sound for the bounce, the original one was good"); the dots keep four. 0.16.0: five landings and four spring sounds (ElevenLabs), never the same one twice running */function thump(){{if(!sfxSent)post({{b3plugin:"sfx",name:pick(LANDS)}});sfxSent=false;diag.sfx=(diag.sfx||0)+1;if(q.get("localsound")===null)return;try{{if(!AC)AC=new (window.AudioContext||window.webkitAudioContext)();if(AC.state!=="running")AC.resume();var t=AC.currentTime,o=AC.createOscillator(),g=AC.createGain();
  o.type="sine";o.frequency.setValueAtTime(150,t);o.frequency.exponentialRampToValueAtTime(55,t+0.18);g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(0.5,t+0.01);g.gain.exponentialRampToValueAtTime(0.0001,t+0.25);
  o.connect(g).connect(AC.destination);o.start(t);o.stop(t+0.3);diag.thump=(diag.thump||0)+1;diag.audio=AC.state}}catch(e){{diag.audio="error "+e}}}}
window.__jump=function(T){{jStart=T}};
/* blink: lid and skin blend between two drawings (keys/blink.json). Closing 70 ms, shut 50, opening 120; every 2.4-6 s; a forced value with ?blink= for looking */
var BLINK={json.dumps(blink,separators=(',',':'))},bEls={{}},bNext=1500,bStart=null,bShown=-1,bTest=q.get("blink");["eyeL","eyeR"].forEach(function(e){{bEls[e]={{lid:document.getElementById(e+"-lid"),skin:document.getElementById(e+"-skin")}}}});
function blinkAt(T){{if(bTest!==null)return Number(bTest);if(bStart===null){{if(T>=bNext)bStart=T;else return 0}}var d=T-bStart;if(d<70)return d/70;if(d<120)return 1;if(d<240)return 1-(d-120)/120;bStart=null;bNext=T+2400+Math.random()*3600;return 0}}
function drawBlink(T){{var v=blinkAt(T);v=v*v*(3-2*v);if(Math.abs(v-bShown)<0.001)return;bShown=v;for(var e in BLINK)for(var l in BLINK[e]){{var a=BLINK[e][l].rest,b=BLINK[e][l].shut,P=new Array(a.length);for(var k=0;k<a.length;k++)P[k]=a[k]+(b[k]-a[k])*v;bEls[e][l].setAttribute("d",cr(P))}}}}
window.__blink=function(T){{bStart=T}};
/* the emphasis gesture of clip frame 111: both arms are a second drawing (keys/gesture-point.json); he swings one arm down to point and lifts the other.
   0.2 s out, held 0.45 s, 0.35 s back. On a word of emphasis in the host's timeline (every, all, this, never, ...), at most once in 6 s; ?point= forces a value for looking. */
var GEST={json.dumps(gest,separators=(',',':'))},gEls={{}},gStart=null,gLast=-1e9,gShown=-1,gTest=q.get("point"),EMPH=/^(every|everything|everyone|all|always|never|this|here|now|must|really|exactly|very|look)$/,emph=[];

function pointAt(T){{if(gTest!==null)return Number(gTest);if(gStart===null){{for(var i=0;i<emph.length;i++)if(emph[i]-LEAD-120<=T&&T<emph[i]+200&&T-gLast>6000){{gStart=T;break}}if(gStart===null)return 0}}
  var d=T-gStart;if(d<200)return ease(d/200);if(d<450)return 1;if(d<620)return 1-0.55*ease((d-450)/170);if(d<780)return 0.45+0.55*ease((d-620)/160);if(d<1050)return 1;if(d<1400)return 1-ease((d-1050)/350);gStart=null;gLast=T;return 0}}   /* twice: out, up a little, out again, as he does on 'every' (a viewer's note) */
function pointNow(T){{return pointAt(T)}}
window.__point=function(T){{gStart=T}};
/* the finger pointing up of clip frame 150, on "evidence" and a few words like it (a person: "Evidence is a finger pointing up"). 0.25 s up, held 0.7 s, 0.4 s down. */
var GUP={json.dumps(gup,separators=(',',':'))},uStart=null,uLast=-1e9,UPW=/^(evidence|idea|remember|important|listen|first|wait|aha)$/,upw=[],uTest=q.get("up");
function upAt(T){{if(uTest!==null)return Number(uTest);if(uStart===null){{for(var i=0;i<upw.length;i++)if(upw[i]-LEAD-150<=T&&T<upw[i]+1600&&T-uLast>5000){{uStart=T;break}}if(uStart===null)return 0}}
  var d=T-uStart;if(d<250)return ease(d/250);if(d<950)return 1;if(d<1350)return 1-ease((d-950)/400);uStart=null;uLast=T;return 0}}
/* 0.15.2 (look again, wake 40): a point whose word falls during the speech-start jump was lost (the arm flashed out, the jump cut it, and the 6 s rest then skipped "over there"); a gesture may now start up to 1.6 s after its word, so it plays as soon as he lands.
   0.14.1: when the sentence names the dots or the trail, he points to the picture's LEFT with his other arm (keys/gesture-side-left.json, a mirror), because the dots are on that side (). ?sideleft forces it.
   0.13.0: "see that, over there?" pointing sideways at the experiment beside him (keys/gesture-side.json, from panel 4 of the GPT Image breakdown sheet, sheets/point-1218).
   Timing from that sheet's eased bar: 0.3 s out, held 0.8 s, 0.5 s back. On "there", "see", "over", at most once in 6 s, never while another arm gesture plays; ?side= forces a value. */
var GPUSH={json.dumps(gpush,separators=(",",":"))};var GSIDEL={json.dumps(gsidel,separators=(",",":"))};var GSIDE={json.dumps(gside,separators=(',',':'))},sStart=null,sLeft=q.get("sideleft")!==null,sLast=-1e9,SIDEW=/^(there|see|over)$/,sidew=[],sTest=q.get("side");
function sideAt(T){{if(sTest!==null)return Number(sTest);if(sStart===null){{for(var i=0;i<sidew.length;i++)if(sidew[i].t-LEAD-300<=T&&T<sidew[i].t+1600&&T-sLast>6000){{sStart=T;sLeft=sidew[i].left;break}}if(sStart===null)return 0}}
  var d=T-sStart;if(d<300)return ease(d/300);if(d<1100)return 1;if(d<1600)return 1-ease((d-1100)/500);sStart=null;sLast=T;return 0}}
window.__side=function(T){{sStart=T}};
/* 0.14.0: the blue dots are a real spring ("with actual physics... a spring coefficient... make them an actual spring").
   Each dot i is a unit mass tied to its drawn place by a spring (K0), to its neighbours by springs (KC, so a push travels down the trail as a
   wave) and slowed by damping (C). Semi-implicit Euler at 240 Hz. Bounce turns and pushes the top dot with an open hand (keys/gesture-push.json,
   panel 3 of sheets/dots-1218); at contact the top dot gets a velocity kick outward along the trail and the spring sound plays (ElevenLabs via fal).
   Idle only, now and then (40-90 s), never while speaking; ?push=1 starts one now, ?K0= ?KC= ?C= ?KICK= override the constants for tuning. */
var DOTS=[],K0=Number(q.get("K0")||18),KC=Number(q.get("KC")||60),C=Number(q.get("C")||1.8),KICK=Number(q.get("KICK")||1100),pStart=null,pLast=-1e9,pNext=10000+Math.random()*8000,pTest=q.get("push"),pKicked=false,pT=null;
for(var di=1;di<=13;di++){{var el=document.getElementById("arc/dot"+di);if(el)DOTS.push({{el:el,x:0,y:0,vx:0,vy:0,on:false}})}}
var DREST=[[461,622],[396,669],[344,728],[305,793],[274,863],[252,940],[240,1020],[236,1088],[202,1108],[177,1062],[139,1020],[88,992],[34,974]];
function kick(){{for(var i=0;i<DOTS.length;i++){{var w=Math.exp(-i/2.5);DOTS[i].vx-=KICK*w;DOTS[i].vy-=0.25*KICK*w}}   /* the hand shoves the near end of the trail out, away from him (left in the picture); the far end is pulled after it by the chain springs */
  post({{b3plugin:"sfx",name:pick(SPRINGS)}});diag.pushes=(diag.pushes||0)+1}}
function stepDots(T){{if(!DOTS.length)return;if(pT===null){{pT=T;return}}var dt=Math.min(0.1,(T-pT)/1000);pT=T;if(dt<=0)return;var n=Math.ceil(dt*240),h=dt/n;
  for(var s=0;s<n;s++){{for(var i=0;i<DOTS.length;i++){{var d=DOTS[i],ax=-K0*d.x-C*d.vx,ay=-K0*d.y-C*d.vy;
      if(i>0){{ax+=KC*(DOTS[i-1].x-d.x);ay+=KC*(DOTS[i-1].y-d.y)}}if(i<DOTS.length-1){{ax+=KC*(DOTS[i+1].x-d.x);ay+=KC*(DOTS[i+1].y-d.y)}}
      d.vx+=ax*h;d.vy+=ay*h}}for(var i2=0;i2<DOTS.length;i2++){{DOTS[i2].x+=DOTS[i2].vx*h;DOTS[i2].y+=DOTS[i2].vy*h}}}}
  for(var j=0;j<DOTS.length;j++){{var e=DOTS[j],m=Math.abs(e.x)+Math.abs(e.y)+Math.abs(e.vx)+Math.abs(e.vy);if(m>0.05||e.on){{e.el.setAttribute("transform","translate("+e.x.toFixed(2)+" "+e.y.toFixed(2)+")");e.on=m>0.05}}}}}}
function pushArm(T){{if(pStart===null){{if(pTest!==null&&pLast<0&&T>1500){{pStart=T}}else if(T>pNext&&!wasSpeaking&&jStart===null){{pStart=T}}else return 0}}
  var d=T-pStart;if(d>=500&&!pKicked){{pKicked=true;kick()}}if(d<500)return ease(d/500);if(d<900)return 1;if(d<1500)return 1-ease((d-900)/600);
  pStart=null;pKicked=false;pLast=T;pNext=T+40000+Math.random()*50000;return 0}}
window.__push=function(T){{pStart=T}};window.__dots=function(){{return DOTS.map(function(d){{return [d.x,d.y]}})}};
/* 0.17: the gesture library (keys/library.json: name, words, in/hold/out ms, front side). Each is a second drawing of arm leaves from a
   GPT Image breakdown sheet (sheets/<name>-1218). One plays at a time, on its trigger word (may start up to 1.6 s late, e.g. after the
   speech-start jump), at most once in 6 s each; never during a jump or another arm gesture. ?g=<name> forces one at full pose.
   "front": that arm is drawn in front of the ball while the gesture plays (the hand reaches the face), behind it again at rest. */
var LIBG={json.dumps(LIB,separators=(",",":"))}.map(function(g){{g.re=new RegExp("^("+g.words+")$");g.last=-1e9;return g}}),libw=[],libCur=null,gTestLib=q.get("g");
function armFront(sides,on){{if(sides.length>1){{for(var si=0;si<sides.length;si++)armFront(sides[si],on);return}}var side=sides;var up=document.getElementById("upper"),ball=document.getElementById("body/ball");if(!up||!ball)return;
  var ids=side==="L"?["armL/sil","handL/under","armL/lit","armL/shade","handL/thumb"]:["armR/sil","handR/under","armR/lit","armR/shade","handR/thumb"];
  for(var i=0;i<ids.length;i++){{var el=document.getElementById(ids[i]);if(!el)continue;if(on)up.appendChild(el);else up.insertBefore(el,ball)}}}}
function libAt(T){{if(gTestLib){{for(var i=0;i<LIBG.length;i++)if(LIBG[i].name===gTestLib){{if(!libCur){{libCur={{g:LIBG[i],s:T}};if(LIBG[i].front)armFront(LIBG[i].front,true)}}return {{g:LIBG[i],v:1}}}}return null}}
  if(!libCur){{for(var j=0;j<libw.length;j++){{var w=libw[j];if(w.t-LEAD-300<=T&&T<w.t+1600&&T-w.g.last>(w.g.gap||6000)){{libCur={{g:w.g,s:T}};libw.splice(j,1);if(w.g.front)armFront(w.g.front,true);break}}}}if(!libCur)return null}}
  var g=libCur.g,d=T-libCur.s,v,ph=-1;if(d<g.in)v=ease(d/g.in);else if(d<g.in+g.hold){{v=1;ph=(d-g.in)/g.hold}}else if(d<g.in+g.hold+g.out)v=1-ease((d-g.in-g.hold)/g.out);else{{if(g.front)armFront(g.front,false);g.last=T;libCur=null;return null}}
  return {{g:g,v:v,ph:ph}}}}
window.__g=function(name,T){{for(var i=0;i<LIBG.length;i++)if(LIBG[i].name===name){{libCur={{g:LIBG[i],s:T}};if(LIBG[i].front)armFront(LIBG[i].front,true)}}}};
function loop(t){{frame(t);stepDots(now());requestAnimationFrame(loop)}}
show(flat("rest"));post({{b3plugin:"hello",id:ID,takes:["phonemes","place"],placeLeadMs:442}});   /* 442 + the host's 600 ms zoom = 1042 ms, his clip's crouch-to-landing: he crouches 0.44 s before the zoom, is airborne as it starts and lands as it ends (Elena's offer) */   /* takes phonemes: the host holds each sentence until its word and phoneme times arrive (up to 8 s), so the mouth never starts without them *//* 0.12.3: the speech-start jump is PLANNED when the hosts timeline arrives, before the host hands the sentence to the player, so the host can mix the landing into that sentence. 0.12.2 announced it when speech began: too late (sentence already handed). Registered after the main listener, so segStarts is already filled. */window.addEventListener("message",function(e){{var d=e.data;if(!d||d.b3plugin!=="timeline")return;var n=now();if(segStarts.length&&jStart===null&&jPlan===null&&n-jLast>20000&&segStarts[0]>n-200){{jPlan=Math.max(segStarts[0],n);post({{b3plugin:"sfx",name:pick(LANDS),at:Math.round(jPlan+(79-54)*1000/FPS-delta)}});sfxSent=true;diag.planned=(diag.planned||0)+1}}}});/* 0.12.4: the hosts sentence notice (Elena, host 0.3.2251) comes BEFORE the sentence plays: plan the speech-start jump on the first sentence of a reply, post its landing sound inside that sentence, then always ack with cues so the host never waits the full 120 ms. */window.addEventListener("message",function(e){{var d=e.data;if(!d||d.b3plugin!=="sentence")return;var n=now();if(typeof d.startMs==="number"&&jStart===null&&jPlan===null&&n-jLast>20000){{jPlan=Math.max(d.startMs+delta,n);post({{b3plugin:"sfx",name:pick(LANDS),at:Math.round(jPlan+(79-54)*1000/FPS-delta)}});sfxSent=true;diag.planned=(diag.planned||0)+1}}post({{b3plugin:"cues",msg:d.msg,chunk:d.chunk}});diag.acks=(diag.acks||0)+1}});/* 0.14.2: he bounces between his places (): when the host zooms him from the corner to listening, and back when listening ends, he jumps, so the zoom reads as him bouncing over to you and back home. The host sends {{b3plugin:"event",kind:"listening.start"|"listening.end"}} to faces that take events. The landing sound is asked for as usual (the host drops it while the mic is live). */window.addEventListener("message",function(e){{var d=e.data;if(!d||d.b3plugin!=="event"||(d.kind!=="listening.start"&&d.kind!=="listening.end")||placeSeen)return;var n=now(),SKIP=Number(q.get("jskip")||330);diag.lastEvent=d.kind;diag.events=(diag.events||[]).concat([d.kind+"@"+Math.round(n)]).slice(-6);   /* 0.14.4: he was a little late (): the crouch (clip frames 54-62, ~330 ms) is skipped so he leaves the ground the moment the zoom starts */if(jStart===null&&jPlan===null&&n-jLast>1500){{jStart=n-SKIP;landed=false;post({{b3plugin:"sfx",name:pick(LANDS),at:Math.round(jStart+(79-54)*1000/FPS-delta)}});sfxSent=true;diag.stateJumps=(diag.stateJumps||0)+1}}}});/* 0.15.0: the host's own move (Elena, takes:["place"]): {{kind:"place.move",to,leadMs,durationMs,t}} arrives leadMs BEFORE the move.
   He jumps so he LANDS when the move ends (t+leadMs+durationMs), both ways, including the move back home after the linger
   ("start before the zoom, and end on the end of the zoom"). Once a place.move has been seen, listening events no longer jump him. */
var placeSeen=false;window.addEventListener("message",function(e){{var d=e.data;if(!d||d.b3plugin!=="event"||d.kind!=="place.move")return;placeSeen=true;
  if(!d.durationMs){{if(jPlan!==null)jPlan=null;diag.placeStay=(diag.placeStay||0)+1;return}}   /* a cancelled move or an Auto/Off switch (durationMs 0): stay put, drop any planned jump */
  var n=now(),land=(typeof d.t==="number"?d.t+delta:n)+(d.leadMs||0)+d.durationMs,LANDMS=(79-54)*1000/FPS;diag.placeMoves=(diag.placeMoves||0)+1;diag.lastPlace=d.to;
  var st=land-LANDMS;if(st>n){{jStart=null;jPlan=st}}else{{jPlan=null;jStart=st}}landed=false;post({{b3plugin:"sfx",name:pick(LANDS),at:Math.round(st+LANDMS-delta)}});sfxSent=true}});
requestAnimationFrame(loop);}})();
</script></body></html>"""
open(H+'/frame.html','w').write(frame);h=lambda p:hashlib.sha256(open(p,'rb').read()).hexdigest();voice=H+'/voice.wav'
head=subprocess.run(['git','-C',B,'log','-1','--format=%h'],capture_output=True,text=True).stdout.strip()
man={"id":"bounce","name":f"Bounce {ver}","version":ver,"entry":"frame.html","sandbox":"allow-scripts","needs":["voice"],"optional":["events"],"size":300,"protocol":"b3plugin/0","features":["voice"],
"description":"Bounce, a mascot by Dan McCreary, traced to vectors by hand. His mouth follows the sounds of the words: nine drawn shapes chosen by the host's phoneme times, 0.1 s ahead of the sound as in his clip; where a sentence has no phoneme times the mouth stays at rest (no loudness fallback). He blinks (a drawn closed-eye key) and bounces as in his clip (frames 54-95: crouch, take-off, feet dangling, flat for landing, arms lagging and settling; half the clip's height) with a landing sound, when he starts to speak and now and then when idle. Gestures: on a word of emphasis he points down twice (clip frame 111); on 'evidence' he raises a finger (clip frame 150); a nod with a little sideways slide on words of assent (clip frame 24); his brows move now and then and lift at the top of a jump; his eyes look around in quick jumps.",
"credit":"Character and drawing: Dan McCreary, github.com/dmccreary/book-mascots, CC BY-NC-SA 4.0. Vector tracing and mouth keys: this avatar's maker; same licence.","license":"CC-BY-NC-SA-4.0",
"sha256":{"frame.html":h(H+'/frame.html'),"voice.wav":h(voice),**{"assets/"+n+".wav":h(H+"/assets/"+n+".wav") for n in SFX}},"sfx":[{"name":n,"path":"assets/"+n+".wav","sha256":h(H+"/assets/"+n+".wav")} for n in SFX],"assets":{n:{"url":"assets/"+n+".wav","sha256":h(H+"/assets/"+n+".wav")} for n in SFX},"voice":{"file":"voice.wav"},"build":f"bounce-avatar.dev {head}+ rest.svg, keys/keys.json"}
json.dump(man,open(H+'/manifest.json','w'),indent=1);print(man['name'],len(frame)//1024,'KB')
