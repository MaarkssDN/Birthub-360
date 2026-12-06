function lum(hex){const c=hex.replace('#','');const f=i=>{const v=parseInt(c.substr(i,2),16)/255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(0)+0.7152*f(2)+0.0722*f(4)}
function cr(a,b){const l1=Math.max(lum(a),lum(b)),l2=Math.min(lum(a),lum(b));return (l1+0.05)/(l2+0.05)}
const pairs=[
['#ffffff','#0369a1'],['#ffffff','#075985'],['#ffffff','#00b4d8'],['#ffffff','#0284c7'],['#ffffff','#00d4ff'],
['#0d0d0d','#0369a1'],['#0d0d0d','#075985'],['#0d0d0d','#00b4d8'],['#0d0d0d','#0284c7'],['#0d0d0d','#00d4ff'],
['#2563eb','#ffffff'],['#16a34a','#ffffff'],['#15803d','#ffffff'],
['#64748b','#ffffff'],['#64748b','#0f172a'],['#475569','#ffffff'],['#94a3b8','#14141a'],['#9eadc8','#14141a'],['#9eadc8','#1c1c24'],['#9eadc8','#252532'],
['#f8f9ff','#14141a'],['#f8f9ff','#1c1c24'],['#f8f9ff','#252532'],['#0f172a','#ffffff'],['#64748b','#ffffff'],['#475569','#f4f7fb'],
['#3b82f6','#ffffff'],['#60a5fa','#122245'],['#7aa7f8','#122245'],['#22c55e','#14141a'],['#22c55e','#ffffff'],
];
for(const [a,b] of pairs)console.log(a,'on',b,'=',cr(a,b).toFixed(2));
