# Testes — v8 (só os dois ajustes do briefing)

Data: 2026-12-06. Escopo: Ajuste 1 (headline direto sobre o fundo claro +
matriz de tons) e Ajuste 2 (correção da contradição da promessa). Nada
mais foi alterado em relação à v7.

## Ambiente

- SO: Linux (VM). Servidores locais: `python3 -m http.server 8123` (v7,
  só para as capturas "antes") e `8124` (v8).
- Navegador: Chromium headless do cache do Playwright
  (`~/.cache/ms-playwright/chromium-1248/chrome-linux/chrome`), via Chrome
  DevTools Protocol com driver Node sem dependências
  (`evidencias/v8/teste-cdp.mjs`).
- O que **não** foi testado: leitor de tela, Windows real, navegadores
  fora do Chromium, zoom 200% com tecnologia assistiva.

## Comandos

```bash
cd ~/workspace/Birth-Hub-360-Landing-v8
python3 -m http.server 8124
node evidencias/v8/teste-cdp.mjs --url http://127.0.0.1:8124/ --out evidencias/v8/screenshots --tag v8
node evidencias/v8/medir-contraste.js
node --check /tmp/v8-check.js   # <script> final extraído do index.html
python3 -c "...HTMLParser..."   # tags balanceadas, IDs duplicados
```

## Resultados — suíte CDP: 112/112 PASS

| Grupo | Checks | Resultado |
|---|---|---|
| Sem erros de console / sem exceções JS | 2 | PASS |
| Sem overflow horizontal @320/360/390/768/1024/1440 px | 6 | PASS |
| Texto livre de "1 dia útil", "resposta em até", "Sessão guiada", "sessão guiada", "sessão de 30 minutos" | 5 | PASS |
| Hero com só o CTA primário (`Experimentar a demonstração` → `#sandbox`); sem link `#demo` no hero; closing aponta p/ `#sandbox`; nenhum link `#demo` na página | 4 | PASS |
| h1 claro sem background / borda / sombra | 2 | PASS |
| mailto gerado, sem "1 dia útil", com "canal oficial de contato pendente", status sem sucesso fingido | 4 | PASS |
| Contraste via `getComputedStyle` — 39 pares no claro + 39 no escuro (h1, h2, h3, subtítulos) | 78 | PASS — ver `MATRIZ-TONS.md` |
| Tema padrão light; toggle dark persiste; toggle volta p/ light | 3 | PASS |
| Sandbox troca p/ #1038; aprovar registra timeline; reset restaura #1042 | 3 | PASS |
| Módulo P05 abre painel; simulador 156 h/mês · R$ 10.920; Dojo mostra feedback | 3 | PASS |
| Vídeo sem autoplay/loop, preload none, poster | 1 | PASS |
| Menu abre @390 px | 1 | PASS |

Verificações estáticas: JS do `<script>` final `node --check` OK; HTML
sem tags abertas e sem IDs duplicados (HTMLParser).

Contraste nominal (`medir-contraste.js`): 36 pares, 34 PASS, 2 FAIL —
os 2 FAIL são os candidatos descartados antes de aplicar (`#0284A8`
4,01:1 e `#9A6A00` 4,41:1 como texto normal sobre `#F4F7FB`).

## Screenshots (`evidencias/v8/screenshots/`)

| Arquivo | O quê |
|---|---|
| `v7-antes-hero-1440-light.png` | Hero v7, claro — painel escuro no h1, 2 CTAs, promessa no `.demo-note` |
| `v7-antes-hero-1440-dark.png` | Hero v7, escuro |
| `v7-antes-hero-390-light.png` | Hero v7, mobile claro |
| `v8-hero-1440-light.png` | Hero v8, claro — headline direto no fundo claro, CTA único |
| `v8-hero-1440-dark.png` | Hero v8, escuro — neons originais preservados |
| `v8-hero-390-light.png` | Hero v8, mobile claro |
| `v8-full-1440-light.png` | Página inteira v8, claro (após rolagem p/ disparar `.reveal`) |
| `v8-full-1440-dark.png` | Página inteira v8, escuro |

Conferência visual: hero claro sem painel, palavras/tags legíveis nas
três cores escurecidas, `.plate` continua sendo o único elemento escuro
da primeira tela; hero escuro idêntico ao da v7 salvo o CTA único e o
`.demo-note`; mobile 390 sem overflow e sem corte de texto.
