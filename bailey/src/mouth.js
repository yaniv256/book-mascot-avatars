// Bailey the Beaver speaks. The picture is Dan McCreary's (CC BY-NC-SA); only the mouth and the eyelids are drawn here, in the picture's own colours.
const INK='#2b1509', MUZZLE='#f8c68a', FUR='#ac5627', RED='#f1481b', TOOTH='#fffcf5', CAVE='#2e1402', W=623, H=793, PADX=138, PADT=90, PADB=22, MX=130;
// one mouth: h how far the jaw drops, w half width of the opening, p how far the corners come in (0 smile, 1 pucker), t tongue 0..1, u tongue up at the teeth, f lower lip on the teeth
const SHAPES={ rest:{h:0,w:44,p:0,t:0,u:0,f:0}, m:{h:0,w:40,p:.22,t:0,u:0,f:0}, ee:{h:30,w:60,p:-.06,t:.35,u:0,f:0}, eh:{h:46,w:58,p:0,t:.7,u:0,f:0}, aa:{h:66,w:56,p:.08,t:1,u:0,f:0}, ao:{h:58,w:47,p:.35,t:.6,u:0,f:0}, oo:{h:44,w:38,p:.75,t:0,u:0,f:0}, fv:{h:16,w:50,p:.12,t:0,u:0,f:1}, l:{h:42,w:54,p:.05,t:1,u:1,f:0}, s:{h:22,w:56,p:0,t:.1,u:0,f:0} };
const OF={M:'m',B:'m',P:'m',IY:'ee',IH:'ee',Y:'ee',EY:'eh',EH:'eh',AE:'aa',AH:'eh',AA:'aa',AY:'aa',AW:'aa',AO:'ao',OY:'ao',ER:'ao',R:'ao',OW:'ao',UW:'oo',UH:'oo',W:'oo',F:'fv',V:'fv',L:'l',N:'l',TH:'l',DH:'l',S:'s',Z:'s',SH:'oo',ZH:'oo',CH:'oo',JH:'oo',T:'s',D:'l',K:'eh',G:'eh',NG:'eh',HH:'eh'};
const KEYS=Object.keys(SHAPES.rest), ease=(x)=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x);}, bump=(t,a,b,c,d)=>ease((t-a)/(b-a))*(1-ease((t-c)/(d-c)));
function score(clip){ // the mouth as a list of moments [t, shape], the lips a little ahead of the sound
  const S=[], words=clip.segments[0].pieces; for(const w of words) for(const p of w.phonemes){ const s=OF[p.p]||'eh'; let a=p.startMs/1000-.045,b=p.endMs/1000-.045; if((s==='m'||s==='fv')&&b-a<.085){ const c=(a+b)/2; a=c-.0425; b=c+.0425; } S.push({a,b,s,v:/^[AEIOU]/.test(p.p)}); }
  const loud=[]; words.forEach((w,i)=>{ const long=w.phonemes.reduce((m,p)=>Math.max(m,/^[AEIOU]/.test(p.p)?p.endMs-p.startMs:0),0); if(long>95&&w.text.length>3) loud.push(w.phonemes.find(p=>/^[AEIOU]/.test(p.p)&&p.endMs-p.startMs===long).startMs/1000); });
  const ends=words.filter((w,i)=>!words[i+1]||words[i+1].startMs-w.endMs>260).map(w=>w.endMs/1000); return {S,loud,ends,words}; }
function mouthAt(sc,t){ // weights: each sound a hill, closures win over neighbours
  const o={}; let sum=0; KEYS.forEach(k=>o[k]=0); for(const x of sc.S){ if(x.b<t-.12||x.a>t+.12) continue; const close=x.s==='m'||x.s==='fv', e=close?.035:.055, g=ease((t-x.a+e)/(2*e))*(1-ease((t-x.b+e)/(2*e)))*(close?10:1); if(g<=0) continue; sum+=g; for(const k of KEYS) o[k]+=g*SHAPES[x.s][k]*(k==='h'&&!close?Math.min(1.12,.72+(x.b-x.a)*3.2):1); }
  const rest=Math.max(0,1-sum), n=sum+rest; for(const k of KEYS) o[k]=(o[k]+rest*SHAPES.rest[k])/n; return o; }
function drawMouth(g,m,smile){ // in the picture's own pixels
  const cx=258, p=m.p-smile*.10, half=86-34*p, cy=274+16*Math.max(0,p)-smile*3, by=303+2*Math.max(0,p); g.lineCap=g.lineJoin='round'; g.strokeStyle=INK;
  const top=297, h=m.h, w=Math.min(m.w,half-12);
  if(h>3){ const c=new Path2D(), y0=304; c.moveTo(cx-w,y0); c.bezierCurveTo(cx-w*.98,top+h*.66,cx-w*.58,top+h+6,cx,top+h+6); c.bezierCurveTo(cx+w*.58,top+h+6,cx+w*.98,top+h*.66,cx+w,y0); c.lineTo(cx,300); c.closePath(); g.fillStyle=CAVE; g.fill(c);
    if(m.t>.03){ g.save(); g.clip(c); g.fillStyle=RED; g.beginPath(); g.ellipse(cx,top+h+18-m.t*12-m.u*(h*.42),w*(.60-.22*m.u),20+m.u*10,0,0,7); g.fill(); g.restore(); } g.lineWidth=10; g.stroke(c); }
  g.lineWidth=11; g.beginPath(); g.moveTo(cx,270); g.lineTo(cx,297); g.stroke();
  for(const s of [-1,1]){ g.beginPath(); g.moveTo(cx+s*half,cy); g.bezierCurveTo(cx+s*half*.90,cy+17,cx+s*half*.66,by+1,cx+s*half*.42,by); g.quadraticCurveTo(cx+s*half*.13,by-1,cx,297); g.stroke(); }
  // the two front teeth belong to the upper lip: they never move with the jaw
  g.fillStyle=TOOTH; g.lineWidth=9.5; g.beginPath(); g.moveTo(cx-34,303); g.lineTo(cx-28,333); g.quadraticCurveTo(cx-26,338,cx-20,338); g.lineTo(cx+20,338); g.quadraticCurveTo(cx+26,338,cx+28,333); g.lineTo(cx+34,303); g.quadraticCurveTo(cx+14,302,cx,297); g.quadraticCurveTo(cx-14,302,cx-34,303); g.closePath(); g.fill(); g.stroke(); g.lineWidth=5.5; g.beginPath(); g.moveTo(cx,298); g.lineTo(cx,337); g.stroke();
  if(m.f>.15){ g.fillStyle=MUZZLE; const y=346-22*m.f; g.beginPath(); g.moveTo(cx-46,y+3); g.quadraticCurveTo(cx,y-6,cx+46,y+3); g.quadraticCurveTo(cx+30,362,cx,362); g.quadraticCurveTo(cx-30,362,cx-46,y+3); g.fill(); g.lineWidth=9; g.beginPath(); g.moveTo(cx-44,y+2); g.quadraticCurveTo(cx,y+9,cx+44,y+2); g.stroke(); } }
function drawLids(g,c,happy){ if(c<.02) return; for(const x of [170.5,343.5]){ const y=209.5; g.save(); g.beginPath(); g.ellipse(x,y,29,35,0,0,7); g.clip(); g.fillStyle=FUR; const e=y-36+c*74; g.fillRect(x-30,y-36,60,e-(y-36)); g.restore(); if(c>.12){ g.strokeStyle=INK; g.lineCap='round'; g.lineWidth=happy?11:9; const q=Math.min(e,y+8), b=(1-c)*-6+(happy?-22:9)*c, half=c>.85?25:Math.sqrt(Math.max(0,1-((q-y)/33)**2))*26; g.beginPath(); g.moveTo(x-half,q); g.quadraticCurveTo(x,q+b,x+half,q); g.stroke(); } } }
function drawSly(g,c){ // read off clip frame 104: flat heavy lids with a curl at the nose end, the whites showing, the pupils turned inward
  for(const [x,s] of [[170.5,1],[343.5,-1]]){ const y=209.5, lid=y-37+c*29, e=(v)=>Math.sqrt(Math.max(0,1-((v-y)/36)**2))*30; g.save(); g.beginPath(); g.ellipse(x,y,29,35,0,0,7); g.clip();
    g.fillStyle='#fffcf5'; g.globalAlpha=Math.min(1,c*2.5); g.fillRect(x-32,y-38,64,76); g.fillStyle=INK; g.beginPath(); g.ellipse(x+s*7*c,y+3,17,24,0,0,7); g.fill(); g.fillStyle='#fff'; g.beginPath(); g.ellipse(x+s*7*c+6,y-1+c*3,5,5.5,0,0,7); g.fill(); g.globalAlpha=1;
    g.fillStyle=FUR; g.fillRect(x-32,y-40,64,lid-(y-40)); g.restore(); g.strokeStyle=INK; g.lineCap=g.lineJoin='round'; g.lineWidth=6; g.globalAlpha=Math.min(1,c*2.5); g.beginPath(); g.ellipse(x,y,29,35,0,Math.asin(Math.max(-1,(lid-y)/35)),Math.PI-Math.asin(Math.max(-1,(lid-y)/35))); g.stroke(); g.globalAlpha=1;
    if(c>.15){ g.lineWidth=8; g.beginPath(); g.moveTo(x-s*(e(lid)+3),lid); g.lineTo(x+s*(e(lid)-2),lid); g.quadraticCurveTo(x+s*(e(lid)+9),lid-1,x+s*(e(lid)+5),lid-14*c); g.stroke(); } } }
function pose(sc,t){ // everything that isn't the mouth
  const say=(w)=>{ const x=sc.words.find(q=>q.text.toLowerCase().startsWith(w)); return x?x.startMs/1000:-9; };
  let nod=0; for(const l of sc.loud) nod+=bump(t,l-.10,l+.04,l+.08,l+.34); nod=Math.min(1.2,nod);
  const blinks=[...sc.ends.map(e=>e+.06)]; for(let b=1.7;b<60;b+=3.1+((b*7)%5)*.22) if(!sc.ends.some(e=>Math.abs(e-b)<1)) blinks.push(b); let lid=0; for(const b of blinks) lid=Math.max(lid,bump(t,b,b+.07,b+.10,b+.20));
  const joy=say('everything'), hop=t>joy-.16&&t<joy+.46?Math.sin(Math.PI*Math.min(1,Math.max(0,(t-joy+.02)/.44))):0, squash=bump(t,joy-.20,joy-.08,joy-.04,joy+.03)+bump(t,joy+.40,joy+.45,joy+.47,joy+.62);
  const happy=bump(t,joy+.05,joy+.14,joy+.75,joy+.92); let smile=Math.max(bump(t,-1,-.5,say('welcome')+.9,say('welcome')+1.4),bump(t,joy-.1,joy+.1,joy+1.2,joy+1.6),bump(t,sc.ends[sc.ends.length-1],sc.ends[sc.ends.length-1]+.2,99,100));
  const know=say('know'), q=bump(t,know-.5,know-.1,say('species')+.3,say('species')+.7);
  return {nod,lid:Math.max(lid,happy),happy:happy>.3,hop,squash,smile,tilt:.030*Math.sin(t*1.15)+.012*Math.sin(t*2.7+1)+.055*q,breath:Math.sin(t*2.1)}; }
let work=null;
function paint(g,plate,sc,t){ compose(g,plate,mouthAt(sc,t),pose(sc,t)); }
function compose(g,plate,m,P){ work=work||Object.assign(document.createElement('canvas'),{width:W+2*MX,height:H}); const k=work.getContext('2d'); k.setTransform(1,0,0,1,0,0); k.clearRect(0,0,W+2*MX,H); k.setTransform(1,0,0,1,MX,0); if(P.torso!=null&&typeof drawTorso==='function') drawTorso(k,plate,P.torso); else k.drawImage(plate,0,0); drawMouth(k,m,P.smile); if(P.sly>.02&&P.lid<.3) drawSly(k,P.sly); drawLids(k,P.lid,P.happy); k.setTransform(1,0,0,1,0,0);
  g.clearRect(0,0,W+2*PADX,H+PADT+PADB); const sy=1-.055*P.squash+.02*P.hop+.004*P.breath, jaw=m.h*.13; let y0=0; const at=(y)=>{ const up=ease((470-y)/150), chin=bump(y,325,372,384,440)*jaw; return y+chin+up*5.5*P.nod-(up*1.8)*P.breath; };
  for(let y=0;y<H;y+=2){ const n=Math.min(2,H-y), a=at(y), b=at(y+n), Y=(v)=>PADT+H-(H-v)*sy-P.hop*62, head=ease((455-y)/120), dx=P.tilt*(head*(430-y)*.62+(H-y)*.10), sx=1+.03*P.squash; const wy=Y(a), hy=Y(b)-wy; g.drawImage(work,0,y,W+2*MX,n,PADX+dx+W/2-(W/2+MX)*sx,wy,(W+2*MX)*sx,Math.max(.4,hy)+.7); } }
if(typeof window!=='undefined') Object.assign(window,{SHAPES,score,mouthAt,drawMouth,drawLids,paint,W,H,PADX,PADT,PADB,pose});
