# Parecer de auditoria independente — Landing Birth Hub 360 v8

**Auditor:** Silas (Agente 09 — auditor independente; não sou o executor da v8).
**Data:** 2026-12-06. **Base auditada:** `~/workspace/Birth-Hub-360-Landing-v8/`
(cópia da v7; v7 intacta; repo oficial intocado — a landing é proposta externa standalone).
**Escopo da v8 (só os dois ajustes do briefing):** (1) headline direto sobre o
fundo claro + matriz de tons; (2) correção da contradição da promessa
("Solicitar demonstração" / "resposta em até 1 dia útil" / formulário sem
destinatário). Nada mais foi alterado em relação à v7, segundo o executor —
verificado por mim nas regressões abaixo.

**Decisão que prevalece (Marcelo, 13:19, superou a de 12:52):** antes de divulgar
para captar clientes, corrigir a contradição; enquanto o canal oficial estiver
pendente, "Experimentar a demonstração" é a ação que a página efetivamente entrega.

## Método (independente — não reutilizei os números do executor)

- Scripts PRÓPRIOS do auditor, em `evidencias/v8/`:
  `silas-v8-audit.mjs` (suíte CDP completa, 39 checks), `silas-v8-suplemento.mjs`
  (rects, cores das linhas do h1, URLs de rede), `silas-v8-shots-fresh.mjs`
  (capturas frescas sem interações), `silas-v8-pixels.py` (amostragem de pixels),
  `silas-v8-tabs.mjs` (abas de Papéis). Nenhum número do executor foi aceito sem
  medir de novo.
- Navegador: Chromium headless do cache do Playwright
  (`chromium-1248`), via CDP com driver Node sem dependências; perfil novo
  (localStorage vazio) para o teste de tema padrão. Servidor local
  `python3 -m http.server` (127.0.0.1).
- Contraste medido de TRÊS formas: (a) `getComputedStyle` por elemento (cor
  computada × fundo efetivo, fórmula WCAG); (b) amostragem de pixels nos
  screenshots de página inteira — fundo real atrás dos glifos, incluindo os
  glows atmosféricos (`radial-gradient` no `body`), usando o extremo que
  PIORA o contraste; (c) cores das linhas do h1 (`.r1/.r2/.r3` × `.w`/`.tag`).
  Critério: WCAG 2.2 AA ≥ 4,5:1 em TODOS os pares título/subtítulo, claro e escuro.
- Verificação estática: parser HTML (tags balanceadas, IDs duplicados), grep
  dos termos proibidos, varredura de URLs remotas e de autoplay, `ffprobe` do vídeo.

## 1. Contraste — APROVADO (medições próprias)

### 1.1 Headline (Ajuste 1 — núcleo)

| Linha | Claro (palavra + tag) | Claro medido* | Escuro (neon) | Escuro medido* |
|---|---|---|---|---|
| 1 — Dados / que conectam. | `#007A99` | **4,61:1** | `#00D4FF` | **10,98:1** |
| 2 — Inteligência / que decide. | `#5B4EDB` | **5,49:1** | `#8B7DFF` | **5,99:1** |
| 3 — Execução / que acontece. | `#8A5E00` | **5,31:1** | `#FFC107` | **11,92:1** |

\* Amostragem de pixels (pior caso, com glow) = valores nominais
(`getComputedStyle`): idênticos. Palavra e tag com a mesma cor em cada linha.
Centro das 3 linhas: desvio 0,0 px do centro do `h1` (centralizadas).
**h1 claro sem painel:** `background: transparent`, `background-image: none`,
`border-width: 0`, `box-shadow: none`, `padding: 0` (medido). **`.plate`
continua escuro no claro:** fundo `rgb(16, 19, 30)`, luminância 0,0067 —
é o único elemento escuro da primeira tela (conferido no screenshot).

### 1.2 Todos os títulos/subtítulos

- `getComputedStyle`: **44 pares no claro e 44 no escuro, todos ≥ 4,5:1.**
  Pior claro: 5,95:1 (h2 rosa `#B81160` — Dor, Dojo, Demonstração).
  Pior escuro: 5,29:1 (h3 rosa "RLS multi-tenant" sobre cartão `#12151F`).
- Amostragem de pixels (pior caso com glows): **pior claro 5,68:1**
  (h2 Dor); **pior escuro 5,21:1** (h2 Dor). Todos os 44+44 pares passam.
  O glow atmosférico altera no máximo ~0,4:1 (ex.: Demonstração 5,95 → 5,79).
- Nenhum título branco (`#FFFFFF`) ou preto (`#000000`) em nenhum tema.
- Matriz de tons sem repetição entre vizinhos, claro e escuro (sequência de
  h2 medida: rosa → íris → ciano → dourado → rosa → íris → dourado → ciano →
  íris → rosa → dourado; subtítulos sem repetição vizinha). Confirmado por
  leitura computada das cores em ordem de página.

## 2. Contradição da promessa (Ajuste 2) — APROVADO

| Verificação | Resultado |
|---|---|
| grep em `index.html`: "1 dia útil" | **0** |
| grep: "Solicitar demonstração" | **0** |
| grep: "Sessão guiada" / "sessão guiada" | **0** |
| Texto renderizado (6 termos, incl. "sessão de 30 minutos", "resposta em até") | **0** |
| Hero: CTA único "Experimentar a demonstração" → `#sandbox` | PASS |
| Links `href="#demo"` na página | **0** (as 3 ocorrências de `#demo` são seletores JS `#demo-form`, `#demo-nome` etc., não links) |
| Encerramento: CTA → `#sandbox` | PASS (linha 977) |
| `.demo-note` | "Demonstração interativa local · nenhum envio externo." |
| mailto gerado (dados reais Ana Teste / ana@empresa.com) | contém "canal oficial de contato pendente", **sem** "1 dia útil" |
| Form vazio | valida, mostra erros, NÃO gera mailto |
| Form enviado | status "Abrindo seu aplicativo de e-mail com a solicitação pronta…", sem "Recebido." — sem sucesso fingido |
| FAQ "Como funciona a demonstração?" | descreve demonstração interativa local, sem prometer sessão com especialista |

## 3. Regressões — APROVADO

| Grupo | Resultado |
|---|---|
| Tema padrão claro (perfil novo); toggle → dark persiste em `birthhub_theme`; persiste após reload; volta para light | PASS |
| Sandbox: troca para #1038; aprovar registra timeline (3→4 itens); reset restaura #1042 | PASS |
| Módulos: P05 abre painel ("Previsibilidade Comercial", `aria-expanded=true`) | PASS |
| Simulador: padrão 15·8h·30%·R$70 = **156 h/mês · R$ 10.920**; 20 pessoas → 208 h/mês · R$ 14.560 | PASS |
| Dojo: escolha exibe feedback (não o placeholder) | PASS |
| Papéis (abas): Closer (íris `#4638B8`), Gestão (dourado `#6E4B00`), SDR (ciano `#02648F`); painéis `hidden` abrem com `aria-selected=true` | PASS 3/3 |
| Menu móvel @390 px: abre/fecha, `aria-expanded`, rótulo "Fechar menu" | PASS |
| Overflow horizontal @320/360/390/768/1024/1440 px | PASS (scrollW = innerW em todos) |
| Vídeo: 1 único `<video>`, sem autoplay/loop, `preload="none"`, poster local; toca (tempo avança), duração **10,0 s**; `ffprobe`: 1536×576 h264+aac, 5.056.073 bytes, SHA-256 `0ba55ef9…dff8e9` — **idêntico ao da v7** (preservado) | PASS |
| Console: zero erros / zero exceções JS | PASS |
| Rede: só `127.0.0.1` + `data:` (ícones SVG internos do controle de mídia do Chrome) — nenhuma URL remota | PASS |
| HTML estático: 0 tags abertas, 0 IDs duplicados (80 IDs únicos), 0 URLs `http(s)`, 0 `autoplay`, 0 `<audio>`, 0 `<iframe>` | PASS |

## 4. Correções de medição do próprio auditor (transparência)

A primeira rodada da minha suíte marcou 6 FAILs — todos eram artefatos do meu
script, não defeitos da página, e foram corrigidos com método revisado antes
deste parecer:

1. **`.plate` "não escuro":** meu regex exigia canal azul 20–29; o valor real
   é `rgb(16, 19, 30)` (azul 30). Corrigido para teste por luminância (0,0067 — escuro).
2. **"Títulos não centralizados":** eu testava `text-align` computado. O `h1`
   centraliza as linhas por flex (`justify-content:center`) e o `h2` da
   oportunidade / `h3` do Copiloto são internos do painel (UI, não títulos de
   página — regra da v6). Corrigido para medição pelo retângulo do TEXTO
   (Range): h1 e todos os h2 de seção com desvio 0,0 px.
3. **"Fundo com gradiente atrás do texto":** o `body` tem 3 glows radiais
   atmosféricos. Em vez de reprovar por existir gradiente, medi o contraste
   real por amostragem de pixels (seção 1.2): todos passam.
4. **"Rede com host vazio":** eram URIs `data:` dos ícones internos do
   controle de mídia do Chrome — não são requisições remotas (lista completa
   de 15 URLs conferida).
5. **Amostragem de pixels — 3 falsos "abaixo de 4,5":** o ponto dourado
   decorativo do `.demo-note` e o rótulo ciano "Inteligência" ao lado do h3
   do Copiloto caíram na zona amostrada. Corrigido com filtro por cor de
   fundo mediana (outliers descartados): pior caso real claro 5,68 / escuro 5,21.

## 5. Ressalvas

- **R1 (menor, pré-existente, fora do escopo da v8):** os títulos de grupo
  da seção Módulos — `#pillars-title` ("Pilares operacionais", ciano) e
  `#complementary-title` ("Complementares", dourado) — estão **alinhados à
  esquerda** (centro do texto 273 px e 206 px à esquerda do centro da seção;
  `text-align: start`). Todos os demais títulos estão centralizados (desvio
  0,0 px). A regra de centralização (linha 582 do CSS) não os inclui — o
  mesmo em v7 (confirmado no `index.html` da v7), ou seja, a v8 não introduziu
  nem piorou isso. Contraste passa (6,07 / 7,32 no claro; 10,98 / 11,92 no
  escuro). Correção sugerida (não aplicada pelo auditor): incluí-los na regra
  da linha 582.
- **R2 (em aberto desde a v7, fora do escopo da v8):** o vídeo de 45–60 s
  não foi produzido — só storyboard/roteiro (`STORYBOARD-VIDEO-60S.md`).
  O vídeo real de 10 s está preservado (seção 3).

## Veredicto

# APROVADO COM RESSALVAS

Os dois ajustes do briefing estão implementados e verificados por medição
independente: headline sem painel no claro com tons escurecidos legíveis
(4,61/5,49/5,31), matriz de tons sem repetição vizinha, contradição da
promessa removida por grep, no texto renderizado e no mailto gerado, e todas
as regressões passando (sandbox, módulos, Dojo, simulador, abas, tema, menu,
formulário, vídeo). Nenhum P0. As ressalvas são R1 (2 subtítulos de grupo
alinhados à esquerda, pré-existente) e R2 (vídeo 45–60 s pendente desde a v7).
A página pode ser empacotada e entregue como v8.

## Evidências

- `silas-v8-audit-resultados.json` — 39 checks da suíte CDP + contrastes.
- `silas-v8-suplemento.json` — rects, cores das linhas do h1, URLs de rede.
- `silas-v8-pixels.json` — amostragem de pixels por título/subtítulo.
- `screenshots/silas-v8-*.png` — hero claro/escuro, página inteira claro/escuro
  (e versões "fresh"), hero 390 px, formulário, aba Closer.
- Scripts do auditor: `silas-v8-audit.mjs`, `silas-v8-suplemento.mjs`,
  `silas-v8-shots-fresh.mjs`, `silas-v8-tabs.mjs`, `silas-v8-pixels.py`.
