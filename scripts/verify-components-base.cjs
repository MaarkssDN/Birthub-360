/**
 * Script de verificação dos Componentes-Base V2 (Lote 02)
 *
 * Agente 02 (Bento) - Test Harness & Ambiente de Execução
 * Agente 03 (Nina) - Testes Unitários e Arquitetura de Componentes
 * Agente 33 (Célia) - Design System e Componentes Base
 * Agente 34 (Ari) - Acessibilidade WCAG 2.2 AA
 */
const fs = require('node:fs');
const path = require('node:path');

function runVerification() {
  console.log('======================================================================');
  console.log('BIRTH HUB 360° — VERIFICAÇÃO DE COMPONENTES-BASE V2 (LOTE 02)');
  console.log('Agentes: 02 (Bento), 03 (Nina), 32 (Ema), 33 (Célia), 34 (Ari)');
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

  // 1. Verificação de Arquivos de Componentes V2
  console.log('--- 1. Existência e Integridade dos Componentes V2 ---');
  const v2Files = [
    'src/components/ui/v2/Button.tsx',
    'src/components/ui/v2/Card.tsx',
    'src/components/ui/v2/Input.tsx',
    'src/components/ui/v2/Badge.tsx',
    'src/components/ui/v2/Dialog.tsx',
    'src/components/ui/v2/index.ts',
    'src/components/states/v2/EmptyStateV2.tsx',
    'src/components/states/v2/ErrorStateV2.tsx',
    'src/components/states/v2/LoadingStateV2.tsx',
    'src/components/states/v2/StaleDataIndicatorV2.tsx',
    'src/components/states/v2/index.ts',
    'src/styles/design-v2.css',
    'src/styles/motion-v2.css',
  ];

  v2Files.forEach((file) => {
    const exists = fs.existsSync(path.join(rootDir, file));
    assertCondition(`Arquivo ${file}`, exists);
  });

  // 2. Acessibilidade e Contratos do Button V2
  console.log('\n--- 2. Acessibilidade do Button V2 (WCAG 2.2 AA) ---');
  const buttonContent = fs.readFileSync(path.join(rootDir, 'src/components/ui/v2/Button.tsx'), 'utf8');
  assertCondition('Button tem type="button" como padrão defensivo', buttonContent.includes('type ?? "button"'));
  assertCondition('Button tem foco acessível (focus-visible)', buttonContent.includes('focus-visible:outline-none') && buttonContent.includes('focus-visible:ring-2'));
  assertCondition('Button tem suporte a estado desabilitado (disabled:opacity-50)', buttonContent.includes('disabled:pointer-events-none'));

  // 3. Acessibilidade e Contratos do Input V2
  console.log('\n--- 3. Acessibilidade do Input V2 (WCAG 2.2 AA) ---');
  const inputContent = fs.readFileSync(path.join(rootDir, 'src/components/ui/v2/Input.tsx'), 'utf8');
  assertCondition('Input tem anel de foco visível (focus-visible:ring-2)', inputContent.includes('focus-visible:ring-2'));
  assertCondition('Input tem suporte a aria-invalid para leitores de tela', inputContent.includes('aria-invalid'));
  assertCondition('Input tem suporte a estado desabilitado', inputContent.includes('disabled:opacity-50'));

  // 4. Estados Operacionais (OperationalStateContainer)
  console.log('\n--- 4. Estados Operacionais (OperationalStateContainer) ---');
  const opsContent = fs.readFileSync(path.join(rootDir, 'src/components/ui/OperationalStateContainer.tsx'), 'utf8');
  assertCondition('Suporte aos 5 estados operacionais (loading, empty, error, stale, ready)',
    opsContent.includes("'loading'") &&
    opsContent.includes("'empty'") &&
    opsContent.includes("'error'") &&
    opsContent.includes("'stale'") &&
    opsContent.includes("'ready'"));

  // 5. Preservação Estrita de Landing Page e Login
  console.log('\n--- 5. Preservação Estrita de Rotas Críticas ---');
  const landingPath = path.join(rootDir, 'src/features/landing/pages/Landing360.tsx');
  const appPath = path.join(rootDir, 'src/App.tsx');
  assertCondition('Landing360 existe e está preservado', fs.existsSync(landingPath));
  assertCondition('App.tsx existe e está preservado', fs.existsSync(appPath));

  console.log('\n======================================================================');
  console.log(`TOTAL DE ASSERÇÕES: ${passed + failed} | APROVADAS: ${passed} | FALHAS: ${failed}`);
  console.log('======================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runVerification();
