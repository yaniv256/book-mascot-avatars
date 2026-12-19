'use strict';
const el = id => document.getElementById(id);
const canvas = document.querySelector('canvas'), c = canvas.getContext('2d');
c.scale(3,3);
const nodes = [], edges = [];
// Join adjacent rings at shared vertices.
for(let row=0;row<4;row++) for(let col=0;col<3;col++){
  const ring=[];
  for(let i=0;i<6;i++){
    const a=(i+.5)*Math.PI/3;
    const x=66+26*(Math.sqrt(3)*(col+row%2/2)+Math.cos(a));
    const y=62+26*(1.5*row+Math.sin(a));
    let n=nodes.find(v=>Math.hypot(v.x-x,v.y-y)<.1);
    if(!n){n={x,y,a};nodes.push(n)}
    ring.push(n);
  }
  ring.forEach((n,i)=>{
    const next=ring[(i+1)%6];
    if(!edges.some(([a,b])=>a===next&&b===n)) edges.push([n,next]);
  });
}
nodes.sort((a,b)=>Math.round(a.y)-Math.round(b.y)||a.x-b.x);
let temperature=20,bonds=false,freeze=0,last=0;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const send=data=>{if(parent!==window) parent.postMessage(data,location.origin)};
function update(){
  const ice=temperature<0, density=ice?.92:temperature>=32?.99:1;
  el('temp').value=temperature;
  el('degrees').textContent=temperature+' °C';
  el('phase').textContent=ice?'Ice':'Liquid water';
  el('density').textContent='Density ≈ '+density.toFixed(2)+' g/cm³';
  el('hands').setAttribute('aria-pressed',String(bonds));
  el('key').hidden=!bonds;
  el('hint').textContent=ice?'Count the molecules around one gap. What happens to the gap when you melt the ice?':'Can you make the dancers form rings? Slide below 0 °C.';
  canvas.setAttribute('aria-label',nodes.length+' molecules '+(ice?'forming rings of six. An ice cube floats in water.':'moving close together in liquid water.')+(bonds?' Dashed lines show bonds.':''));
  send({type:'ice-state',temperature,bonds,density,phase:ice?'ice':'water'});
}
function setTemperature(t){
  if(!Number.isFinite(t)||t< -20||t>40)return;
  temperature=Math.round(t);update();
}
function showBonds(value){if(typeof value==='boolean'){bonds=value;update()}}
el('temp').oninput=e=>setTemperature(+e.target.value);
el('hands').onclick=()=>showBonds(!bonds);
document.querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>setTemperature(+b.dataset.t));
addEventListener('message',e=>{
  if(e.origin!==location.origin||e.source!==parent||parent===window)return;
  if(e.data?.type==='setTemperature')setTemperature(e.data.value);
  if(e.data?.type==='showBonds')showBonds(e.data.value);
});
function dot(x,y,r,color){
  c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fill();
}
function line(x,y,X,Y){
  c.beginPath();c.moveTo(x,y);c.lineTo(X,Y);c.stroke();
}
function draw(now){
  const t=reduced.matches?0:now/1000;
  const target=Number(temperature<0);
  freeze=reduced.matches?target:freeze+Math.sign(target-freeze)*Math.min(Math.abs(target-freeze),(now-last)/800);
  last=now;
  const k=freeze*freeze*(3-2*freeze);
  c.clearRect(0,0,400,242);
  const speed=1+Math.max(0,temperature)/12;
  nodes.forEach((n,i)=>{
    const row=Math.floor(i/7);
    const j=3.7-k*3.3;
    n.u=(1-k)*(51+22*(i%7)+row%2*10)+k*n.x+j*Math.sin(t*speed+i*31);
    n.v=(1-k)*(65+21*row)+k*n.y+j*Math.cos(t*speed+i*7);
  });
  if(bonds){
    c.strokeStyle='#77edd9';c.lineWidth=2.2;c.setLineDash([3,3]);
    if(k>.5)for(const [a,b] of edges)line(a.u,a.v,b.u,b.v);
    else nodes.forEach((a,i)=>{
      for(const h of [1,7]){
        const b=nodes[i+h];
        if(b&&Math.hypot(a.u-b.u,a.v-b.v)<24)line(a.u,a.v,b.u,b.v);
      }
    });
    c.setLineDash([]);
  }
  nodes.forEach((n,i)=>{
    c.save();c.translate(n.u,n.v);c.rotate(n.a+(1-k)*(i+Math.sin(t*speed+i)));
    dot(4.6,-6,4,'white');dot(4.6,6,4,'white');
    dot(0,0,6.3,'#ff5457');dot(-1.8,-1.8,2,'#ffb1a0');c.restore();
  });
  c.strokeStyle='#456278';c.lineWidth=1;line(245,28,245,214);
  c.fillStyle='#349ccc';c.fillRect(276,96,94,82);
  c.fillStyle='#c6f6ff';c.globalAlpha=k;c.fillRect(298,92,50,50);
  c.fillStyle='#ffffff';c.fillRect(302,96,5,40);c.globalAlpha=1;
  c.strokeStyle='#bbebff';c.lineWidth=3;
  line(275,60,275,179);line(371,60,371,179);line(274,179,372,179);
  line(275,96,371,96);
  for(let y=73;y<175;y+=16)line(275,y,285,y);
  c.fillStyle='white';c.textAlign='center';c.font='bold 15px system-ui';
  c.fillText(k>.5?'Ice floats':'Water',323,208);
  requestAnimationFrame(draw);
}
send({type:'ice-ready'});update();requestAnimationFrame(draw);
