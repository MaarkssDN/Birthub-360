# Testes — v7 (ondas 1–5)

## Ambiente

- Data: 2026-12-06.
- SO: Linux (VM). Servidor local: `python3 -m http.server 8123` na pasta v7.
- Navegador: Chromium headless do cache do Playwright
  (`~/.cache/ms-playwright/chromium-1248/chrome-linux/chrome`), via Chrome
  DevTools Protocol com driver Node sem dependências (`/tmp/cdp_test.mjs`,
  `/tmp/cdp_retake.mjs` — scripts de teste, não entregues).
- Nota: o binário `/opt/meta-chromium/chrome` (navegador do usuário) **não**
  inicia em headless aqui (“Hatch WebGL domain policy is required for
  browser startup”); por isso foi usado o Chromium do cache do Playwright.
- O que **não** foi testado: leitor de tela (nenhum disponível), Windows
  real, CI, LCP/CLS/INP de laboratório, zoom 200% com tecnologia assistiva.

## Comandos

```bash
cd ~/workspace/Birth-Hub-360-Landing-v7
python3 -m http.server 8123
node /tmp/cdp_test.mjs      # 53 testes + screenshots
node /tmp/cdp_retake.mjs    # re-verificação da hierarquia + full-page com reveal
node --check /tmp/check.js  # sintaxe do <script> final (extraído do index.html)
python3 -c "...HTMLParser..."  # tags balanceadas, IDs duplicados
ffprobe assets/video/enxame-agentes.mp4
```

## Resultados

### Suíte CDP (`/tmp/cdp_test.mjs`) — 52 PASS / 1 FAIL aparente

| Teste | Resultado |
|---|---|
| Tema padrão é light | PASS |
| meta theme-color light (`#F4F7FB`) | PASS |
| Sem erros de console | PASS |
| Sem exceções JS | PASS |
| Sem overflow horizontal @320/360/390/768/1024/1440/1920 px | PASS (7×) — scrollWidth = innerWidth em 320/360/390 |
| Contraste ≥ 4,5:1 (17 pares, via getComputedStyle) | PASS (17×) — ver `CONTRASTE.md` |
| Ticks do anel visíveis (`--tick` computado) | PASS — `rgba(30, 45, 110, 0.38)` |
| Módulos com código P01..M11 (11×) | PASS |
| Módulo selecionado abre painel (P05) | PASS |
| Sandbox troca para #1038 | PASS |
| Sandbox aprovar registra timeline + desabilita botões | PASS |
| Sandbox reset restaura #1042 | PASS |
| Aba Closer funciona | PASS |
| Seta direita move para Gestão | PASS |
| Dojo feedback aparece (Escuta 42/100) | PASS |
| Simulador padrão 156 h/mês · R$ 10.920 | PASS |
| Simulador recalcula (30 pessoas → 312 h/mês) | PASS |
| Form inválido mostra erro e foca | PASS |
| Form válido gera mailto com os dados | PASS |
| Menu abre @390 px | PASS |
| Menu: link Entrar visível no painel | PASS |
| Menu: Escape fecha e devolve foco ao botão | PASS |
| Toggle tema → dark persiste (localStorage + meta) | PASS |
| Tema dark persiste após reload | PASS |
| Toggle tema → light | PASS |
| Vídeo sem autoplay/loop, preload none, controles, poster | PASS |
| Vídeo carrega (readyState) e poster existe | PASS |
| Feed renomeado p/ ATIVIDADE DEMONSTRATIVA | PASS |
| Feed pausa funciona | PASS |
| Hierarquia h1 único + h2s | **FAIL aparente — ver abaixo** |
| Progresso de leitura atualiza | PASS |
| Nenhum asset com HTTP ≥ 400 | PASS |

**Sobre o “FAIL” da hierarquia:** o seletor do teste (`'.dor-h,.agents-h,…'`)
casava também os `<h2>` com essas classes, então `divTitles` contou 7
sempre. Re-verificado com o seletor correto (`div.dor-h, div.agents-h, …`)
em `/tmp/cdp_retake.mjs`: **PASS — h1 = 1, títulos em `<div>` = 0, h2 = 15,
h3 = 9.**

### Re-verificação (`/tmp/cdp_retake.mjs`)

- Hierarquia: PASS (1× h1, 0× div-título, 15× h2, 9× h3).
- Reveal: 0 seções sem `.in` após rolagem completa da página: PASS.
- Screenshots regenerados após a rolagem (ver `screenshots/`).

### Validações estáticas

- `node --check` no JS final: **OK** (sem erros de sintaxe).
- Parser HTML: **sem tags abertas, sem IDs duplicados**.
- `ffprobe` no vídeo: h264, 1536×576, 10,000 s, 5.056.073 bytes.
- `file` nos assets: fontes (WOFF2/TTF), SVGs e JPEGs íntegros; nenhum
  asset quebrado (0 requests ≥ 400).

### Verificação visual (screenshots conferidos)

- `1440-light.png` / `1440-dark.png`: hero correto nos dois temas; ticks do
  anel visíveis; sandbox com seletor de oportunidades e botões
  Aprovar/Rejeitar; palavra + tag do hero centralizadas juntas (gap 16 px).
- `390-light.png`: menu “Menu” visível; hero sem overflow; sandbox empilha.
- `1440-light-full.png`: página inteira após rolagem (reveal disparado);
  princípios, stats, dor, agentes, vídeo + transcrição, governança, Dojo,
  simulador, módulos com códigos, história, feed, FAQ, formulário com o
  bloqueio registrado, closing e rodapé — todos renderizados.
- `1440-dojo-simulador.png`: simulador (156 h/mês · R$ 10.920), barra de
  progresso no topo e botão “Continuar ↓”.

## NÃO TESTADO

- Leitor de tela (NVDA/VoiceOver) — sem tecnologia assistiva disponível.
- Zoom 200% — NÃO TESTADO.
- Windows real e navegadores fora do Chromium — NÃO TESTADO.
- LCP / CLS / INP — NÃO TESTADO (sem ambiente de medição de laboratório).
- Envio real do formulário — NÃO TESTÁVEL (não existe destinatário/endpoint;
  testado apenas a geração do `mailto:` com os dados).
- Autenticação `/login` — NÃO TESTADA (depende do ambiente integrado).
