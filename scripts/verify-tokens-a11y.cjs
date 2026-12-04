/**
 * Script de verificação matemática de tokens e acessibilidade WCAG 2.2 AA.
 * Executa nativamente no Node.js (sem dependências de binários externos ou risco de Device Guard).
 *
 * Agente 02 (Bento) - Test Harness
 * Agente 03 (Nina) - Verificação de Arquitetura e Tokens
 * Agente 34 (Ari) - Acessibilidade WCAG 2.2 AA
 */
const fs = require('node:fs');
const path = require('node:path');

function parseHexToRgb(hex) {
  const cleanHex = hex.replace('#', '').trim();
  const fullHex = cleanHex.length === 3
    ? cleanHex.split('').map((c) => c + c).join('')
    : cleanHex;
  const num = parseInt(fullHex, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function calculateLuminance([r, g, b]) {
  const srgb = [r / 255, g / 255, b / 255].map((val) => {
    return val <= 0.04045 ? val / 12.92 : Math.pow((val + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

function calculateContrastRatio(hexForeground, hexBackground) {
  const lum1 = calculateLuminance(parseHexToRgb(hexForeground));
  const lum2 = calculateLuminance(parseHexToRgb(hexBackground));
  const lighter = Math.max(lum1, lum2);
  const darker = Math.min(lum1, lum2);
  return (lighter + 0.05) / (darker + 0.05);
}

function runVerification() {
  console.log('======================================================================');
  console.log('BIRTH HUB 360° — VERIFICAÇÃO DE TOKENS E ACESSIBILIDADE WCAG 2.2 AA');
  console.log('Lote 01 — Tokens e Fundamentos (Agentes 02, 03, 33, 34, 39)');
  console.log('======================================================================\n');

  let passed = 0;
  let failed = 0;

  function assertCondition(desc, condition, details = '') {
    if (condition) {
      console.log(`[PASS] ${desc} ${details}`);
      passed++;
    } else {
      console.error(`[FAIL] ${desc} ${details}`);
      failed++;
    }
  }

  const rootDir = process.cwd();
  const globalsCss = fs.readFileSync(path.join(rootDir, 'src/styles/globals.css'), 'utf8');
  const tokensCss = fs.readFileSync(path.join(rootDir, 'identidade-visual/birthhub360/tokens/birthhub360.css'), 'utf8');

  // 1. Integridade dos Tokens V2
  console.log('--- 1. Tokens Canônicos V2 ---');
  assertCondition('Azul Neon (#00D4FF)', tokensCss.includes('--color-heading-cyan: #00D4FF'));
  assertCondition('Rosa Neon (#FF2D9B)', tokensCss.includes('--color-heading-pink: #FF2D9B'));
  assertCondition('Dourado Neon (#FFC107)', tokensCss.includes('--color-heading-gold: #FFC107'));
  assertCondition('Íris (#8B7DFF)', tokensCss.includes('--color-heading-iris: #8B7DFF'));
  assertCondition('Dark Canvas (#0D0D0D)', tokensCss.includes('--palette-neon-black: #0D0D0D'));
  assertCondition('Texto Claro (#F8F9FF)', tokensCss.includes('--palette-neon-white: #F8F9FF'));

  // 2. Contraste Dark Mode
  console.log('\n--- 2. Contraste WCAG 2.2 AA (Dark Mode) ---');
  const darkCanvas = '#0D0D0D';
  const darkCard = '#14141A';
  const textPrimary = '#F8F9FF';
  const textMuted = '#9EADC8';
  const cyanBrand = '#00D4FF';

  const r1 = calculateContrastRatio(textPrimary, darkCanvas);
  assertCondition('Texto primário contra dark canvas (>= 4.5:1)', r1 >= 4.5, `(Medido: ${r1.toFixed(2)}:1)`);

  const r2 = calculateContrastRatio(textPrimary, darkCard);
  assertCondition('Texto primário contra dark card (>= 4.5:1)', r2 >= 4.5, `(Medido: ${r2.toFixed(2)}:1)`);

  const r3 = calculateContrastRatio(textMuted, darkCanvas);
  assertCondition('Texto secundário contra dark canvas (>= 4.5:1)', r3 >= 4.5, `(Medido: ${r3.toFixed(2)}:1)`);

  const r4 = calculateContrastRatio(cyanBrand, darkCanvas);
  assertCondition('Neon Cyan UI/Headings contra dark canvas (>= 3.0:1)', r4 >= 3.0, `(Medido: ${r4.toFixed(2)}:1)`);

  // 3. Contraste Light Mode
  console.log('\n--- 3. Contraste WCAG 2.2 AA (Light Mode Adaptado) ---');
  const lightCanvas = '#F4F7FB';
  const lightTextPrimary = '#0F172A';
  const lightTextSecondary = '#475569';
  const lightBrand = '#0369A1';
  const lightDanger = '#B91C1C';
  const lightGold = '#92400E';

  const r5 = calculateContrastRatio(lightTextPrimary, lightCanvas);
  assertCondition('Texto primário light contra light canvas (>= 4.5:1)', r5 >= 4.5, `(Medido: ${r5.toFixed(2)}:1)`);

  const r6 = calculateContrastRatio(lightTextSecondary, lightCanvas);
  assertCondition('Texto secundário light contra light canvas (>= 4.5:1)', r6 >= 4.5, `(Medido: ${r6.toFixed(2)}:1)`);

  const r7 = calculateContrastRatio(lightBrand, lightCanvas);
  assertCondition('Brand adaptado no claro (#0369A1) contra light canvas (>= 4.5:1)', r7 >= 4.5, `(Medido: ${r7.toFixed(2)}:1)`);

  const r8 = calculateContrastRatio(lightDanger, lightCanvas);
  assertCondition('Danger adaptado no claro (#B91C1C) contra light canvas (>= 4.5:1)', r8 >= 4.5, `(Medido: ${r8.toFixed(2)}:1)`);

  const r9 = calculateContrastRatio(lightGold, lightCanvas);
  assertCondition('Gold adaptado no claro (#92400E) contra light canvas (>= 4.5:1)', r9 >= 4.5, `(Medido: ${r9.toFixed(2)}:1)`);

  // 4. Ausência de !important arbitrário
  console.log('\n--- 4. Governança de CSS & !important ---');
  // Remove comentários primeiro
  const cssWithoutComments = globalsCss.replace(/\/\*[\s\S]*?\*\//g, '');
  // Remove blocos permitidos de prefers-reduced-motion (WCAG 2.3.3)
  const cssWithoutMotion = cssWithoutComments.replace(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\}\s*\}/g, '');
  const invalidImportantMatches = cssWithoutMotion.match(/!important/g);
  const invalidImportantCount = invalidImportantMatches ? invalidImportantMatches.length : 0;

  assertCondition('Nenhum !important fora de prefers-reduced-motion em globals.css', invalidImportantCount === 0, `(Infratores: ${invalidImportantCount})`);

  // 5. Tipografia Canônica Self-Hosted
  console.log('\n--- 5. Tipografia Canônica Self-Hosted ---');
  assertCondition('Fontes legadas descartadas ausentes (Nunito/Outfit/Plus Jakarta)',
    !globalsCss.includes('font-family: "Nunito"') &&
    !globalsCss.includes('font-family: "Outfit"') &&
    !globalsCss.includes('font-family: "Plus Jakarta Sans"'));
  assertCondition('Fontes oficiais ativas (Sora, Inter, IBM Plex Mono)',
    globalsCss.includes('font-family: "Sora"') &&
    globalsCss.includes('font-family: "Inter"') &&
    globalsCss.includes('font-family: "IBM Plex Mono"'));

  console.log('\n======================================================================');
  console.log(`TOTAL DE ASSERÇÕES: ${passed + failed} | APROVADAS: ${passed} | FALHAS: ${failed}`);
  console.log('======================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runVerification();
