// Medição de contraste WCAG 2.2 (fórmula WCAG 2.x) — v8 Birth Hub 360.
// Uso: node medir-contraste.js
// Mede cada par cor de texto × fundo e classifica contra AA
// (texto normal ≥ 4,5:1; texto grande ≥ 3:1).
function lum(hex) {
  const c = hex.replace('#', '');
  const rgb = [0, 2, 4].map(i => parseInt(c.substr(i, 2), 16) / 255)
    .map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function ratio(fg, bg) {
  const l1 = lum(fg), l2 = lum(bg);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}
const LIGHT_BG = '#F4F7FB'; // fundo claro da página
const DARK_BG = '#0D0D0D';  // fundo escuro da página
const DARK_PANEL = '#0D1222'; // painel escuro do h1 no tema escuro / .plate

// Candidatos e cores já em uso (v7) — acc-* claros e escuros
const cores = {
  // candidatos v8 para o h1 no tema claro
  'ciano-h1-claro #007A99': '#007A99',
  'ciano-h1-claro #0284A8': '#0284A8',
  'iris-h1-claro #5B4EDB': '#5B4EDB',
  'iris-h1-claro #4F46C8': '#4F46C8',
  'dourado-h1-claro #9A6A00': '#9A6A00',
  'dourado-h1-claro #8A5E00': '#8A5E00',
  // acc-* do tema claro (v7, já medidos)
  'acc-cyan claro #02648F': '#02648F',
  'acc-iris claro #4638B8': '#4638B8',
  'acc-gold claro #6E4B00': '#6E4B00',
  'acc-pink claro #B81160': '#B81160',
  // neons do tema escuro (v7)
  'neon ciano #00D4FF': '#00D4FF',
  'neon iris #8B7DFF': '#8B7DFF',
  'neon dourado #FFC107': '#FFC107',
  'neon rosa #FF2D9B': '#FF2D9B',
  // neutros de texto
  'lead claro #33406A': '#33406A',
  'strong claro #19234A': '#19234A',
  'muted claro #4E5B85': '#4E5B85',
  'lead escuro #AEB8DC': '#AEB8DC',
  'strong escuro #F2F5FF': '#F2F5FF',
  'muted escuro #9EA8CC': '#9EA8CC',
};

const pares = [
  // h1 claro (texto grande; tags 14-18px = texto normal)
  ['ciano-h1-claro #007A99', LIGHT_BG, 'grande'],
  ['ciano-h1-claro #0284A8', LIGHT_BG, 'grande'],
  ['ciano-h1-claro #007A99', LIGHT_BG, 'normal'],
  ['ciano-h1-claro #0284A8', LIGHT_BG, 'normal'],
  ['iris-h1-claro #5B4EDB', LIGHT_BG, 'grande'],
  ['iris-h1-claro #4F46C8', LIGHT_BG, 'grande'],
  ['iris-h1-claro #5B4EDB', LIGHT_BG, 'normal'],
  ['iris-h1-claro #4F46C8', LIGHT_BG, 'normal'],
  ['dourado-h1-claro #9A6A00', LIGHT_BG, 'grande'],
  ['dourado-h1-claro #8A5E00', LIGHT_BG, 'grande'],
  ['dourado-h1-claro #9A6A00', LIGHT_BG, 'normal'],
  ['dourado-h1-claro #8A5E00', LIGHT_BG, 'normal'],
  // h1 escuro — neons sobre o painel escuro #0D1222
  ['neon ciano #00D4FF', DARK_PANEL, 'grande'],
  ['neon iris #8B7DFF', DARK_PANEL, 'grande'],
  ['neon dourado #FFC107', DARK_PANEL, 'grande'],
  // acc-* claro sobre fundo claro (h2 = grande; subtítulo = normal)
  ['acc-cyan claro #02648F', LIGHT_BG, 'grande'],
  ['acc-cyan claro #02648F', LIGHT_BG, 'normal'],
  ['acc-iris claro #4638B8', LIGHT_BG, 'grande'],
  ['acc-iris claro #4638B8', LIGHT_BG, 'normal'],
  ['acc-gold claro #6E4B00', LIGHT_BG, 'grande'],
  ['acc-gold claro #6E4B00', LIGHT_BG, 'normal'],
  ['acc-pink claro #B81160', LIGHT_BG, 'grande'],
  ['acc-pink claro #B81160', LIGHT_BG, 'normal'],
  // acc-* escuros (neons) sobre fundo escuro
  ['neon ciano #00D4FF', DARK_BG, 'grande'],
  ['neon ciano #00D4FF', DARK_BG, 'normal'],
  ['neon iris #8B7DFF', DARK_BG, 'grande'],
  ['neon iris #8B7DFF', DARK_BG, 'normal'],
  ['neon dourado #FFC107', DARK_BG, 'grande'],
  ['neon dourado #FFC107', DARK_BG, 'normal'],
  ['neon rosa #FF2D9B', DARK_BG, 'grande'],
  ['neon rosa #FF2D9B', DARK_BG, 'normal'],
  // neutros
  ['lead claro #33406A', LIGHT_BG, 'normal'],
  ['strong claro #19234A', LIGHT_BG, 'normal'],
  ['muted claro #4E5B85', LIGHT_BG, 'normal'],
  ['lead escuro #AEB8DC', DARK_BG, 'normal'],
  ['strong escuro #F2F5FF', DARK_BG, 'normal'],
  ['muted escuro #9EA8CC', DARK_BG, 'normal'],
];

let fails = 0;
for (const [nome, bg, tipo] of pares) {
  const fg = cores[nome];
  const r = ratio(fg, bg);
  const min = tipo === 'grande' ? 3 : 4.5;
  const ok = r >= min;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${r.toFixed(2)}:1  ${nome} sobre ${bg} (${tipo}, mínimo ${min}:1)`);
}
console.log(fails === 0 ? `\nTodos os ${pares.length} pares PASSAM em WCAG 2.2 AA.` : `\n${fails} par(es) FALHAM.`);
