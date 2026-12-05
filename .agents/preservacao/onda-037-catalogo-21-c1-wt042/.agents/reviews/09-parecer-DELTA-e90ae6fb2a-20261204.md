# PARECER 09-SILAS (DELTA) — PR #567 · `integracao/consolidacao-final` @ `e90ae6fb2a`

Auditor: Agente 09 — Silas. **Runtime da Auditoria: Claude (mesma família do executor; DEC-H06 não atendida; exceção autorizada pelo humano em 2026-12-03).**
SHA auditado: `e90ae6fb2a81bda6f3ce6f51ccd5405d61abb06f`. Base do delta: `04b6bd956b` (parecer APROVADO COM RESSALVAS). Delta: 5 arquivos, +30/−63 (`package.json`, `package-lock.json`, `zodSanitizer.ts`, `auditSanitizer.ts`, `prospect.routes.ts`; commits `38f7929558`, `834855075e`, `01c557718a`, `25285982fe`, `e90ae6fb2a`).

## Achado bloqueador (reproduzido)
| Gate | Resultado |
|---|---|
| **`npm ci`** (Node v22.23.5, worktree limpa em C:, `node_modules` removido) em `e90ae6fb2a` | **EXIT 1** — `npm error code EUSAGE … package.json and package-lock.json are in sync … Missing: tar@8.1.2 from lock file` |

`package.json` passou a declarar `overrides.tar = "^8.0.2"` (e `dompurify ^3.5.0`), mas o `package-lock.json` desse SHA **não contém nenhuma entrada `tar`** (as entradas `node_modules/tar`, `tar/node_modules/chownr` e `yallist` foram removidas e `tar@8.1.2` não foi adicionada), enquanto `@capacitor/cli`, `cacache` e `node-gyp` ainda declaram `tar ^7.x`. O lockfile está fora de sincronia com o manifesto.
Consequência: **todo job do CI e todo build Docker que roda `npm ci` falha** neste SHA (CI: `npm ci`; Dockerfile `node:22-slim`). Em `04b6bd956b` o `npm ci` passava (medido).

## Classificação
| # | Classe | Item |
|---|---|---|
| D1 | **OBRIGATÓRIO** | Lockfile dessynchronizado: `npm ci` falha ("Missing: tar@8.1.2 from lock file"). Correção: regenerar `package-lock.json` com `npm install --package-lock-only` (Node 22, mesma versão do CI) até incluir `tar@8.1.2`/dependências, e provar `npm ci` exit 0 num clone limpo; regenerar também `pnpm-lock.yaml` se o repo o mantém (convenção do PR) |
| D2 | OBRIGATÓRIO (a verificar após D1) | `tar` 8 exige Node ≥ 22 e `engines.node` do `package.json` ainda diz `>=20.0.0`; consumidores `@capacitor/cli`/`node-gyp`/`cacache` pedem `tar ^7` — provar que `npm ls tar` fica consistente (sem `invalid`) e que `@capacitor/cli`/`node-gyp` seguem funcionais com tar 8 (API), ou alinhar `engines` |
| D3 | OBRIGATÓRIO (a verificar após D1) | demais gates no novo SHA não puderam ser medidos por D1: tsc, lint, format, unit (`zodSanitizer` é usado de forma ampla; dompurify 3.4.17→3.5.1), integration, build, `npm audit` (alegado 0), gitleaks |
| O1 | OPCIONAL (revisão estática, não executada) | `stripHtmlTags` em loop até estabilizar termina (só remove caracteres), mas o regex lazy `<script\b[^>]*>[\s\S]*?<\/script[^>]*>` já é O(n²) em entrada com muitos `<script` sem fechamento e o laço multiplica por até a profundidade de aninhamento — considerar teste de entrada hostil/limite de tamanho. `Object.fromEntries` em `auditSanitizer` é correto (chaves `__proto__` viram propriedade própria). Remoção de CR/LF em `prospect.routes.ts` é adequada |

## Decisão
**REPROVADO** para `e90ae6fb2a`: o delta quebra a instalação reprodutível (`npm ci` exit 1), o que invalida CI e imagem Docker. Não há outro gate medido neste SHA. O parecer APROVADO COM RESSALVAS de `04b6bd956b` continua valendo **somente** para `04b6bd956b`.
Reabertura: corrigir D1 (lockfile), tratar D2, e solicitar nova revisão do SHA resultante; reexecutarei `npm ci`, tsc, lint, unit completa, integração, build, `npm audit` e gitleaks.

Este parecer não autoriza merge, push nem deploy.
