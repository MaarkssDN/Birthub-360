# PARECER 09-SILAS — ONDA-035 · Preservação Integral PEND-140 (14 branches, 15 commits)

- **Auditor:** Agente 09 (Silas) — auditoria independente, somente leitura
- **Data:** 2026-11-29
- **Objeto auditado:** 15 commits em 14 branches `onda-035/<tema>`, base `2f7feeaa2cbee6f9620b45c712e67995e76c3c1f`
- **Worktrees:** `D:\Github\Birthub-360-worktrees\onda-035-*` (todas `--no-checkout` + `read-tree`, exceto `integracoes-p0` com checkout integral)
- **Pacote:** `32-ONDAS-DE-EXECUCAO/ONDA-035/` (consolidado, MAPA-COMMITS.csv, PROMPT-SESSAO-SECUNDARIA.txt, SEGREDOS-BLOQUEADOS.csv)

## Veredito da onda: **APROVADO COM RESSALVAS**

## Verificação independente executada

| Verificação | Resultado |
|---|---|
| Existência e base dos 15 commits | ✅ Todos existem; 14 com parent exato `2f7feeaa2c`; `governanca-agents` = 2 commits encadeados (`faf96b0335` base + `69cb5d1183` lock). |
| Contagem de arquivos × MAPA-COMMITS.csv | ✅ 339 entradas = 338 do manifesto + 1 lock `MISSAO_ATIVA-ONDA-035.md` (80 M + 259 A, **0 deleções**). |
| Paths commitados × manifesto | ✅ Diff exato: **todo** path commitado consta em `MANIFESTO-SHA256-20261129-003432.csv`; exatamente **30** paths do manifesto ficaram fora (6 CONFLITO-ATIVO + `docker-compose.opensource.yml` (ONDA-033) + 2 PDFs PII + 21 `_aoc_import/**`), coincidindo com o relatório §4. |
| Conteúdo × DELTA SHA-256 | ✅ Spot-check (`package.json`, `autonomousSdr.service.ts`): blob commitado = cópia DELTA **idêntica módulo normalização CRLF→LF** (hash LF igual: `71ca050e…`, `51e1178a…`). Atenção: hashes do manifesto são dos arquivos CRLF em disco; blobs git são LF — diferença cosmética de EOL, não de conteúdo. |
| Arquivos proibidos | ✅ Zero `docker-compose*`, `Dockerfile*`, `_aoc_import`, `.pdf`, `CONFLITO`, `.env` em qualquer commit. |
| `git add -A` indiscriminado | ✅ Não detectado — commits contêm exatamente os paths das listas de tema. |
| Checkout principal | ✅ Não tocado (working tree sujo atual é de outras frentes; commits só existem nas worktrees/branches). |
| Push/merge | ✅ Nenhum — coerente com a regra (publicação é ONDA-036). |

## SHAs auditados (todos verificados individualmente)

| Tema | Branch | SHA(s) | Veredito |
|---|---|---|---|
| governanca-agents | `onda-035/governanca-agents` | `faf96b0335` + `69cb5d1183` | g |
| integracoes-p0 | `onda-035/integracoes-p0` | `ecacbde607` | g |
| prospeccao-outbound | `onda-035/prospeccao-outbound` | `e66dc2103b` | g |
| integracoes-email | `onda-035/integracoes-email` | `06d36f07fa` | g |
| privacidade-whatsapp | `onda-035/privacidade-whatsapp` | `0ad803184c` | g |
| saneamento-homologacao | `onda-035/saneamento-homologacao` | `f153845b79` | g |
| security-suite | `onda-035/security-suite` | `9e51b25387` | g |
| ia-voice-hub | `onda-035/ia-voice-hub` | `6483e5d06b` | g |
| identidade-visual | `onda-035/identidade-visual` | `7a3e497712` | g |
| crm-cadencias | `onda-035/crm-cadencias` | `c3d7d707c0` | g |
| mobile-pwa | `onda-035/mobile-pwa` | `3bf0b31557` | g |
| ux-produto | `onda-035/ux-produto` | `cbfae1d907` | g |
| dados-migracoes | `onda-035/dados-migracoes` | `9b2236451f` | y |
| misc-triagem | `onda-035/misc-triagem` | `fc733c23ca` | y |

## Itens do checklist

| Item | Veredito | Fundamento |
|---|---|---|
| M01 Leitura do plano residual | **y** | `PEND-140-RESIDUAL-PLANO.md` existe e a execução é consistente com ele, mas a leitura em si não é verificável; assumo boa-fé documentada. |
| M02 Validação pré-commit | **g** | Manifesto + DELTA existem; spot-checks SHA-256 passam; 6 conflitos pulados conforme regra dura. |
| M03 Execução isolada | **g** | Worktrees próprias, base única verificada, listas explícitas de paths — método `--no-checkout`+`read-tree` é desvio documentado e equivalente (commits idênticos ao prescrito). |
| M04 Preservação integral / sem `add -A` | **g** | Verificado: 339 paths = manifesto+lock, zero deleções. |
| M05 Reconciliação dos 71 arquivos de ruído (D-A2) | **y** | 30 arquivos ficaram fora com motivo documentado, mas o prompt fala em **71** arquivos de ruído e o relatório só reconcilia explicitamente 21 `_aoc_import` + 2 PDFs + conflitos. Os demais ~48 não são nominalmente reconciliados — possível contagem agregada diferente; registrar no inventário. |
| M06 Auditoria por pacote + testes por domínio | **y** | Classificação auditável e coerente; **testes por domínio NÃO executados** (declarado: worktrees esparsas sem node_modules). Para onda de preservação é defensável, mas o prompt pedia — pendente se a governança exigir. |
| M07 Controle de deleções / status parcial | **g** | Zero deleções publicadas; conclusão parcial registrada (push pendente). |
| M08 Fila de publicação ONDA-036 | **g** | Nada publicado; branches aguardam Tabela Única de Refs do Agente 00. |

## Riscos e pendências

1. **Branches sem upstream** — 14 branches `onda-035/*` só existem localmente; risco de perda até push autorizado (ONDA-036).
2. **`dados-migracoes` (`9b2236451f`)**: contém 2 migrações Prisma — propriedade Squad 10/11 (Pietro/Vera); merge exige deliberação de ownership, não é bloqueio de preservação.
3. **Worktrees `--no-checkout` são armadilhas**: working tree esparso, índice completo — qualquer `git add -A`/`reset --hard` nelas destrói a ilusão de "deleted". Documentado no relatório; reforço aqui para quem reutilizar.
4. **Normalização CRLF→LF**: conteúdo preservado, mas hashes SHA-256 do manifesto (arquivos CRLF) não batem com blobs (LF). Se a verificabilidade bit-a-bit for exigida, registrar que a diferença é apenas EOL.
5. **30 arquivos fora do Git** permanecem só no DELTA local + quarentena — incluindo 2 PDFs com PII (correto bloquear) e `_aoc_import` (21 JSONL de payloads de conversas — destino a deliberação: higiene × preservação em outro meio).
6. **Segredos**: gitleaks indisponível; executor usou grep de padrões (0 segredos reais, 2 falsos positivos). Não reauditei os 339 arquivos por regex de segredo — recomendo varredura dedicada antes de qualquer push (ONDA-036 deve exigir).

## Próximos passos

- Agente 00: registrar ONDA-035 como **preservação auditada**; incluir as 14 refs na Tabela Única de Refs para a ONDA-036 somente após (a) deliberação dos 30 excluídos e (b) varredura de segredos dedicada.
- Ressalvas M05/M06: se a governança exigir reconciliação nominal dos 71 ruídos e/ou testes por domínio, retornar ao executor.
