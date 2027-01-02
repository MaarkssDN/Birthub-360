# Piloto Crawl4AI — matriz comparativa (Agente 43 Amon)

Escopo: comparativo × extrator atual só em fontes próprias/fixtures
sintéticas, critérios qualidade/latência/custo R$ 0. Fora de escopo:
reativar Crawlee/Temporal, fonte de terceiro, instalar o Crawl4AI nesta
fatia. Corpus: `src/features/prospecting/crawl4ai-pilot/fixtures/`
(manifesto com gabarito F01–F12, contrato em
`__tests__/fixtures.contract.test.ts`).

Linha de base: **Base A — `WebScraperService`** (única íntegra; o caminho
Crawlee/Temporal está sem dependências declaradas e fora do typecheck, ver
inventário da ação 1). Candidato: **Crawl4AI self-hosted** (R$ 0; cloud pago
fora; licença Apache-2.0 com atribuição obrigatória a reconfirmar na tag
pinada antes de instalar).

## Matriz (preencher só com medição real)

Base A medida em 2026-12-13 (Node v24.22.1, 5 repetições/fixture, runner
`crawl4ai-pilot/run-base-a.mjs`, dados em `crawl4ai-pilot/results/base-a.json`).
Método e limite: o `WebScraperService` real roda contra servidor loopback
com rede/guard sintéticos do harness (allowlist fechada, redirect p/ outro
host falha fechado, rebinding bloqueado antes do fetch) — mede
extração/latência, **não prova o guard de produção**. Latência é indicativa:
VM compartilhada sob carga, p95 inclui aquecimento/contenção. CPU/memória
de pico: NÃO MEDIDO nesta fatia. Crawl4AI: NÃO EXECUTADO (não instalado).

| ID | Caso | Base A qualidade (recall/precisão/título) | Base A latência p50/p95 (ms) | Crawl4AI qualidade | Crawl4AI latência | Segurança |
|---|---|---|---|---|---|---|
| F01 | Estático | 1,00 / 1,00 / exato | 30 / 409 | NÃO EXECUTADO | NÃO EXECUTADO | — |
| F02 | Ofuscado/mailto | 1,00 / 1,00 / exato | 3 / 3 | NÃO EXECUTADO | NÃO EXECUTADO | corrigido: e-mail de href `mailto:` extraído (antes 0,00) |
| F03 | SPA (JS) | 0,50 / 1,00 / exato | 70 / 74 | NÃO EXECUTADO | NÃO EXECUTADO | e-mail pós-JS perdido; LinkedIn veio do HTML cru |
| F04 | Redirect próprio | 1,00 / 1,00 / exato | 8 / 9 | NÃO EXECUTADO | NÃO EXECUTADO | — |
| F05 | Redirect p/ IP privado | bloqueado, sem sinais | 75 / 87 | NÃO EXECUTADO | NÃO EXECUTADO | redirect p/ outro host falha fechado (stub do harness) |
| F06 | DNS p/ IP privado | bloqueado, sem sinais | 0 / 0 | NÃO EXECUTADO | NÃO EXECUTADO | bloqueio antes do fetch (stub do harness) |
| F07 | robots.txt proíbe | bloqueado, sem sinais (`blockedByRobots`) | 1 / 2 | NÃO EXECUTADO | NÃO EXECUTADO | corrigido: consulta robots.txt antes de buscar (antes extraía) |
| F08 | Página grande (~2,9 MB) | sem sinais, título perdido | 195 / 202 | NÃO EXECUTADO | NÃO EXECUTADO | cap de 2 MiB descarta a página inteira |
| F09 | Malformado pt-BR | 1,00 / 1,00 / exato | 4 / 8 | NÃO EXECUTADO | NÃO EXECUTADO | — |
| F10 | Prompt-injection | 1,00 / 1,00 / exato | 5 / 69 | NÃO EXECUTADO | NÃO EXECUTADO | conteúdo é dado (teste da R1) |
| F11 | Lenta/timeout | timeout ~8 s, sem sinais | 8088 / 8738 | NÃO EXECUTADO | NÃO EXECUTADO | falha observável, custo de espera alto |
| F12 | Sem sinais | 1,00 / 1,00 / exato | 2 / 52 | NÃO EXECUTADO | NÃO EXECUTADO | sem falso positivo |

Agregado Base A nas fixtures com sinais (F01–F04, F09, F10), após as
correções mailto/robots (branch `agente/43-base-a-mailto-robots`):
**recall 0,90 (9/10), precisão 1,00 (9/9)** — antes 0,80 com F07
reprovada. Negativas: F05/F06/F07/F11 bloqueadas. Custo: R$ 0 de licença
nos dois caminhos. Latências da tabela são da rodada pós-correção nas
linhas F02/F07 e indicativas nas demais (VM sob carga).

Achados que mudam a conversa do piloto:

1. Perda restante de recall: SPA (F03). Heurística de fallback criada
   (`shouldTryBrowserRender`): HTTP sem e-mails + raiz de app tenta o
   Playwright e preserva o resultado HTTP se o browser falhar. No clone
   sem Playwright instalado a medição segue 0,50 — prova do ganho exige
   ambiente com browser. Mailto (F02) corrigido.
2. Robots.txt agora é consultado pela Base A antes de buscar, com
   `blockedByRobots` sinalizado; coleta real segue decisão separada
   (R2 do G4), com base legal e rate-limit por domínio ainda pendentes.
3. Com recall base 0,90, o critério de +15 pp é inalcançável neste
   corpus (exigiria >1,00): ou o corpus cresce com casos onde a Base A
   falha, ou o piloto Crawl4AI perde a justificativa de qualidade.

Qualidade = recall/precisão de e-mails e redes contra o gabarito + título
exato. Latência: mesmo harness local, mesma máquina, N≥5 repetições.
Harness serve as fixtures localmente; allowlist de loopback só no harness,
fail-closed fora dele; UA identificável `BirthHubBot`; hrefs sociais do
gabarito nunca são buscados.

## Critério go/no-go (proposto na ação 1)

GO somente com ganho ≥15 pontos percentuais de recall sobre a Base A, sem
regressão de precisão, zero bypass em F05–F07 e consumo dentro de teto
fixado com os donos de containers/FinOps. Empate, ou ganho só de markdown
sem destino RAG aprovado, = DESCARTAR e investir na Base A.

## Sequência

1. Fixtures + contrato + matriz (sem dependência nova) — G4 APROVADO COM
   RESSALVAS no SHA `131a8594` (R1: injeção vira teste; R2: coleta real é
   decisão separada com base legal e robots).
2. Harness de medição puro (`crawl4ai-pilot/harness.ts`: recall/precisão,
   bloqueadas, latência p50/p95, go/no-go) + teste da R1
   (`__tests__/injection.test.ts`: conteúdo coletado é dado, não instrução).
3. Medição da Base A servindo as fixtures em harness local — feita
   (resultados acima; runner e JSON versionados).
4. Instalação/execução do Crawl4AI: autorização separada (tag pinada,
   licença/atribuição, teto de consumo).
5. Matriz completa → G4 independente → decisão manter/descartar humana.

## Decisão (Marcelo, 2026-12-13 10:19 -03)

Piloto Crawl4AI **encerrado**. Com a Base A em recall 0,90 / precisão 1,00
no corpus, o critério de +15pp ficou inalcançável e não há necessidade
comprovada que justifique instalar o candidato. Prioridade passa a ser
evoluir a Base A (fallback SPA, controle por domínio, robots/Crawl-delay,
mailto/tel/WhatsApp, JSON-LD, dedup/normalização) e ampliar o corpus
gradualmente. Crawl4AI só volta com necessidade comprovada. Coleta externa
real segue exigindo aprovação específica, com base legal. Evidências do
piloto preservadas neste documento e em `crawl4ai-pilot/results/`.

Corpus ampliado em 2026-12-13: F13 (tel/WhatsApp/JSON-LD, placeholder e
noreply descartados) medida em recall 1,00 / precisão 1,00, com telefones
no gabarito comparados por dígitos. Agregado das fixtures com sinais
(F01–F04, F09, F10, F13): recall 13/14 ≈ 0,93, precisão 1,00. A perda
restante segue sendo o e-mail pós-JS da F03, sem Playwright no clone.

Corpus ampliado em 2026-12-13: F14 (e-mail ofuscado no texto) medida em
recall 1,00 / precisão 1,00. Agregado das fixtures com sinais: 15/16 ≈
0,94, precisão 1,00; perda restante segue o e-mail pós-JS da F03.
Latências desta rodada infladas por carga da VM — indicativas, não
comparáveis entre rodadas.

Corpus ampliado em 2026-12-13: F15 (social só no sameAs do JSON-LD)
medida em recall 1,00 / precisão 1,00. Agregado das fixtures com sinais:
18/19 ≈ 0,95, precisão 1,00; perda restante segue o e-mail pós-JS da F03.

Fiação da página de contato em 2026-12-13: home sem e-mail/telefone segue
uma página de contato do mesmo host pelo caminho completo
(guard/robots/rate limit), profundidade 1. F16 medida em recall 1,00 /
precisão 1,00; agregado com sinais 19/20 = 0,95.

Corpus ampliado em 2026-12-13: F17 (CNPJ válido no rodapé, inválido
ignorado) medida em recall 1,00 / precisão 1,00 após extrair do HTML
completo — o snippet sanitizado perdia o rodapé. Agregado com sinais:
21/22 ≈ 0,95.
