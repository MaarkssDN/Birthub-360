function hex2rgb(h){h=h.replace('#','');return [0,2,4].map(i=>parseInt(h.substr(i,2),16))}
function mix(a,b,pa){const A=hex2rgb(a),B=hex2rgb(b);return '#'+A.map((v,i)=>Math.round(v*pa+B[i]*(1-pa)).toString(16).padStart(2,'0')).join('')}
function lum(hex){const c=hex2rgb(hex);const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(c[0])+0.7152*f(c[1])+0.0722*f(c[2])}
function cr(a,b){const l1=Math.max(lum(a),lum(b)),l2=Math.min(lum(a),lum(b));return (l1+0.05)/(l2+0.05)}
// effective token values
const L={ // light
  brand:'#0369a1', onBrand:'#f8fafc', iris:mix('#8b7dff','#0d0d0d',0.65),
  ok:'#22c55e', okActive:mix('#22c55e','#000000',0.70), okSolid:mix('#22c55e','#000000',0.60),
  warn:'#ffc107', warnActive:mix('#ffc107','#000000',0.55),
  info:'#3b82f6', infoActive:mix('#3b82f6','#000000',0.65), infoSolid:mix('#3b82f6','#000000',0.65),
  critical:'#ef4444', criticalActive:mix('#ef4444','#000000',0.55), danger:'#ef4444', dangerActive:mix('#ef4444','#000000',0.65),
  success:'#22c55e', warning:'#ffc107', red:mix('#ef4444','#0d0d0d',0.80), pink:'#d91b7c',
  surface:'#ffffff', surface2:'#edf2f7', bg:'#f4f7fb', ink:'#0f172a', ink2:'#475569',
  btnDanger:mix('#ef4444','#000000',0.82), btnDangerHover:mix('#ef4444','#000000',0.68),
  warningSolid:mix('#f59e0b','#000000',0.55),
};
const D={ // dark
  brand:'#00d4ff', onBrand:'#0d0d0d', iris:'#8b7dff',
  ok:'#22c55e', okActive:mix('#22c55e','#ffffff',0.75), okSolid:mix('#22c55e','#000000',0.60),
  warn:'#ffc107', warnActive:'#ffc107',
  info:mix('#3b82f6','#ffffff',0.80), infoActive:mix('#3b82f6','#ffffff',0.80), infoSolid:mix('#3b82f6','#000000',0.65),
  critical:mix('#ef4444','#ffffff',0.75), criticalActive:mix(mix('#ef4444','#ffffff',0.75),'#ffffff',0.20), danger:'#ef4444', dangerActive:'#ef4444',
  success:'#22c55e', warning:'#ffc107', red:'#ef4444', pink:'#ff2d9b',
  surface:'#14141a', surface2:'#1c1c24', bg:'#0d0d0d', ink:'#f8f9ff', ink2:'#9eadc8',
  btnDanger:mix('#ef4444','#000000',0.82), btnDangerHover:mix('#ef4444','#000000',0.68),
  warningSolid:mix('#f59e0b','#000000',0.55),
};
const white='#ffffff', slate950='#020617', slate700='#334155', slate600='#475569', slate500='#64748b', slate400='#94a3b8', slate300='#cbd5e1', slate200='#e2e8f0', green600='#16a34a', green700='#15803d', blue600='#2563eb', sky600='#0284c7', red600='#dc2626';
function show(theme,T,label,pairs){
  console.log('=== '+theme+' ('+label+')');
  for(const [fg,bgkey] of pairs){
    const bg=T[bgkey]||bgkey;
    console.log('  '+fg+' on '+bgkey+'('+bg+') = '+cr(fg,bg).toFixed(2));
  }
}
const cases=[
 ['bg-brand+white','white','brand'],['bg-brand+onBrand','onBrand','brand'],['bg-brand+slate950','slate950','brand'],
 ['bg-iris+white','white','iris'],['bg-iris/70+white~','white','iris'],
 ['bg-critical+slate950','slate950','critical'],['bg-critical+white','white','critical'],
 ['bg-info-active+white','white','infoActive'],
 ['bg-ok-solid+white','white','okSolid'],
 ['bg-success+white','white','success'],['bg-success+slate950','slate950','success'],
 ['bg-danger-active+white','white','dangerActive'],['bg-btn-danger+white','white','btnDanger'],
 ['bg-warning-active+slate950','slate950','warnActive'],['bg-warning-solid+slate950','slate950','warningSolid'],
 ['bg-red-600+white','white','red600'],['bg-sky-600+white','white','sky600'],['bg-blue-600+white','white','blue600'],
 ['text-green-600+white','green600','surface'],['text-green-700+white','green700','surface'],
 ['slate500+white','slate500','surface'],['slate500+surface(dark modal)','slate500','surface'],
 ['ink2+surface','ink2','surface'],['ink2+surface2','ink2','surface2'],['ink+surface','ink','surface'],['ink+surface2','ink','surface2'],
 ['infoActive+surface(text)','infoActive','surface'],['infoActive+surface2(text)','infoActive','surface2'],
 ['okActive+surface','okActive','surface'],['warnActive+surface','warnActive','surface'],['criticalActive+surface','criticalActive','surface'],
];
L.red600=red600;L.sky600=sky600;L.blue600=blue600;L.slate950=slate950;L.slate500=slate500;L.slate700=slate700;L.slate600=slate600;L.slate400=slate400;L.slate300=slate300;L.slate200=slate200;L.green600=green600;L.green700=green700;L.white=white;
D.red600=red600;D.sky600=sky600;D.blue600=blue600;D.slate950=slate950;D.slate500=slate500;D.slate700=slate700;D.slate600=slate600;D.slate400=slate400;D.slate300=slate300;D.slate200=slate200;D.green600=green600;D.green700=green700;D.white=white;
for(const [label,fg,bg] of cases){
  const l=cr(L[fg]||fg, L[bg]||bg), d=cr(D[fg]||fg, D[bg]||bg);
  const flag=(l<4.5||d<4.5)?'  <<< FAIL':'  ok';
  console.log(label.padEnd(28)+' light='+l.toFixed(2)+' dark='+d.toFixed(2)+flag);
}
