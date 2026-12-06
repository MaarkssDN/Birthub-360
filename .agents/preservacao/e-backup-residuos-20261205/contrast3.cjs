function hex2rgb(h){h=h.replace('#','');return [0,2,4].map(i=>parseInt(h.substr(i,2),16))}
function mix(a,b,pa){const A=hex2rgb(a),B=hex2rgb(b);return '#'+A.map((v,i)=>Math.round(v*pa+B[i]*(1-pa)).toString(16).padStart(2,'0')).join('')}
function lum(hex){const c=hex2rgb(hex);const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(c[0])+0.7152*f(c[1])+0.0722*f(c[2])}
function cr(a,b){const l1=Math.max(lum(a),lum(b)),l2=Math.min(lum(a),lum(b));return (l1+0.05)/(l2+0.05)}
const W='#ffffff',K='#0d0d0d',S950='#020617';
const warnActL=mix('#ffc107','#000000',0.55), warnActD='#ffc107';
const warnSol=mix('#f59e0b','#000000',0.55);
const irisL=mix('#8b7dff','#0d0d0d',0.65), irisD='#8b7dff';
const infoActL=mix('#3b82f6','#000000',0.65), infoActD=mix('#3b82f6','#ffffff',0.80);
const crit='#ef4444';
const cases=[
 ['warnActL',warnActL],['warnActD',warnActD],['warnSol',warnSol],['irisL',irisL],['irisD',irisD],
 ['infoActL',infoActL],['infoActD',infoActD],['crit',crit],
 ['sky700','#0369a1'],['sky800','#075985'],['red700','#b91c1c'],['emerald700','#047857'],
];
for(const [n,c] of cases)console.log(n,c,'lum',lum(c).toFixed(3));
console.log('---');
const tests=[
 ['white on warnActL',W,warnActL],['S950 on warnActL',S950,warnActL],['white on warnActD',W,warnActD],['S950 on warnActD',S950,warnActD],
 ['white on warnSol',W,warnSol],['S950 on warnSol',S950,warnSol],
 ['white on irisL',W,irisL],['S950 on irisL',S950,irisL],['white on irisD',W,irisD],['S950 on irisD',S950,irisD],['K on irisD',K,irisD],['K on irisL',K,irisL],
 ['white on infoActL',W,infoActL],['K on infoActD',K,infoActD],['K on infoActL',K,infoActL],
 ['white on crit',W,crit],['S950 on crit',S950,crit],['K on crit',K,crit],
 ['white on sky700',W,'#0369a1'],['white on sky800',W,'#075985'],
 ['slate400 on slate900(#0f172a)', '#94a3b8','#0f172a'],['slate400 on surface dark #14141a','#94a3b8','#14141a'],
 ['ink2dark #9eadc8 on #14141a','#9eadc8','#14141a'],['ink2dark on #1c1c24','#9eadc8','#1c1c24'],
];
for(const [l,a,b] of tests)console.log(l.padEnd(38),cr(a,b).toFixed(2));
