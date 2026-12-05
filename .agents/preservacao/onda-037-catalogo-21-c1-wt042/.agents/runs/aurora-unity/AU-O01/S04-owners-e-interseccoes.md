# AU-O01-S04 · Owners, Dependências e Interseções — AURORA UNITY × NEXUS PRIME

- **Slot:** AU-O01-S04 · Executor: 01 — Ória · Modo DOC · Base `4a0c45071a92` · 2026-12-04

## 1. Ownership vigente (`.agents/MATRIZ_PROPRIEDADE.md`, verificado)

Áreas que a AURORA UNITY tocará nas fases EXEC (referência para serialização futura):

| Recurso | Owner(s) | Relevância AURORA |
|---|---|---|
| `src/styles/**`, `tailwind.config.*` | **33 — Célia** (Squad 30) | globals.css, official-identity.css, luxury-tokens.css |
| `src/components/ui/**` | **33 — Célia** | primitivos Card/Button/Table/Input/Modal etc. (itens 56–70) |
| `src/components/feedback/**` | **32 — Ema** | Empty/Error/Loading/Stale (itens 63–66) |
| `src/components/a11y/**` | **34 — Ari** | a11y residual (itens 89–95) |
| `src/components/motion/**` | **35 — Mia** | motion (itens 19–20, 96–98) |
| `src/components/layout/**`, `src/App.tsx` | **31 — Noa** | sidebar/page header/safe areas (itens 46–55) |
| `src/components/index.ts`, `identidade-visual/**`, `documentacao-aplicacao/**` | **39 — Tina** | identidade/marca |
| `src/features/landing/**` | **36 — Léo** | hero/landing (itens 79–88 parcial) |
| `src/features/onboarding/ui/**` | **37 — Suri** | onboarding (itens 79–88) |
| `src/features/analytics/ui/**`, `src/components/charts/**` | **38 — Nara** | charts/legendas (itens 31–34) |
| `src/features/voice-hub/**` | **60 — Aurora** (Squad 60) | tokens.ts duplicados (itens 1–7) — **atenção: nome colide com a missão, agente diferente** |
| `.github/workflows/**`, `scripts/deploy/**` | **94 — Tess** | integração CI do validador (item 17) |
| `.agents/reviews/**` | **09 — Silas** | pareceres |
| `.agents/templates/**` | **01 — Ória** (este slot) | templates de handoff |
| `identidade-visual/**` | 39 — Tina (matriz) — mas arquivos V2 também citados por missões DEM | ver §3 |

**Discrepância a registrar (fato):** o pacote afirma "Agente 03 tem ownership de estilos/UI conforme histórico" (`00_LEIA_PRIMEIRO.txt`), mas a **MATRIZ_PROPRIEDADE vigente** dá `src/styles/**` e `src/components/ui/**` ao **Agente 33 — Célia**. A atribuição de slots do pacote mapeia S01→33-Célia, S02→39-Tina, S03→30-Violeta — coerente com a matriz, não com o texto "Agente 03". **Ação:** 00 deve registrar no despacho que a autoridade é a matriz vigente; a frase do pacote é histórica. Itens que tocam `src/features/voice-hub/components/tokens.ts` exigem coordenação com Squad 60 (Aurora) e Squad 100 se houver handoff.

## 2. Locks ativos verificados (arquivos lidos)

| Lock | Missão | Escopo | Interseção com AURORA |
|---|---|---|---|
| `.agents/MISSAO_ATIVA-AURORA-UNITY.md` | B360-MISSAO-AURORA-UNITY-001 | Fases 0/0.1 (DOC/LEITURA); Fase 1+ bloqueada | — (esta missão) |
| `.agents/MISSAO_ATIVA-DEVIN-20261204-IMPLEMENTACAO-P0P1.md` | B360-MISSAO-NEXUS-PRIME-001 | Backend P0/P1: sanitizer-pii, stop-whatsapp, voz-b07, bitrix-sync-ttl, featureflag-p2021 | **Baixa:** `devin-voz-b07` toca `src/features/voice-hub/commands/command.processor.ts` — vizinho de `voice-hub/components/tokens.ts` (itens 1–7). Sem colisão de arquivo, mas mesma feature → serializar leitura/escrita em voice-hub. Escopo explicitamente "INTERSEÇÃO AURORA UNITY: Bloco J subordinado; nenhuma refatoração visual concorrente". |
| `.agents/MISSAO_ATIVA-BIRTH-ZERO.md` | B360-MISSAO-BIRTH-ZERO-001 | Inventário/classificação Git (somente leitura) | Nenhuma em arquivos; ambas escrevem em `.agents/` (áreas distintas). |
| `.agents/MISSAO_ATIVA-BIRTH-FORGE.md` | B360-MISSAO-BIRTH-FORGE-001 | Pesquisa de 100 repos open-source (LEITURA) | Nenhuma. |
| `.agents/MISSAO_ATIVA-ONDA-037.md` (+RETOMADA, ONDA-035, ONDA-044, SWARM-60/70 etc.) | Legados/em execução | Trabalho no checkout atual e branches `onda-*` | **Preservar:** working tree suja contém alterações dessas missões — proibido tocar (registrado no lock AURORA §Base Git). |

## 3. Interseções NEXUS PRIME (fato + risco)

- **Bloco J do inventário NEXUS é explicitamente "SUBORDINADO À AURORA UNITY"** (`NEXUS-PRIME-INVENTARIO-RECONCILIADO.md` §J, coluna "Gate AURORA = SIM" para NX-J01/J02/J03/J05/J06): homologação de pacote visual ONDA-010, brandbook L6, onboarding, 4 estados, command palette — **todos sobrepostos aos itens 63–66 e 79–88 da AURORA**. Risco de double-work: NEXUS não deve executar esses itens; AURORA deve referenciar NX-J* como "coberto por AU-Oxx" ao consolidar.
- **Branches/worktrees ativas:** `C:\Users\Marcelo\birthub-wt\devin-*` (5), branches `devin/20261204-*`. Escopo backend — sem overlap de paths de UI, exceto voice-hub (ver §2).
- **Deliberações pendentes relevantes à AURORA** (`NEXUS-PRIME-DELIBERACOES.md`):
  - **DEL-09** (janela de merges aprovados) e **DEL-12** (GO/NO-GO) — condicionam qualquer integração futura dos resultados AURORA.
  - **DEL-13** (Propostas 01–03 produto) — tangencial.
  - Itens do inventário NEXUS que tocam UI sem gate explícito: NX-J04 (jornada ativação) — "Gate AURORA: —"; NX-X08 (código morto) pode incluir CSS/TS órfãos (`src/index.css`, `luxury-tokens.css`) — **coordenar com BIRTH ZERO antes de propor remoção** (P3: remoção de arquivo morto exige evidência de zero consumidores + gate).
- **Handoffs Aurora Glass prévios** (`.agents/handoffs/00-para-humano-aurora-glass-*`, `01/02-para-humano-*`, `devin-para-00-preservacao-aurora-glass-v3-20261127.md`) — decisões humanas de 28/11 sobre inventário Aurora Glass v3.1; **devem ser relidos por AU-O01-S03** antes de qualquer ADR de preservação (não verificados integralmente neste slot).

## 4. Dependências internas da missão (do pacote `03`)

Cadeia linear de gates: AU-O01 (DOC) → AU-O02 (LEITURA, baseline) → AU-O03..O12 (EXEC, cada um depende da auditoria do anterior) → AU-O13 (VALIDAÇÃO visual) → AU-O14 (VALIDAÇÃO final, SHA candidato fixado). Exceções à dependência exigem prova de independência + lock/ownership/gates confirmados pelo 00. **Fase 9 (AU-O14) é independente** por natureza (auditoria), mas o pacote a encadeia após AU-O13.

## 5. Riscos de ownership a escalar ao 00

1. **"Agente 03" vs matriz vigente (33-Célia)** — §1. Resolver antes de despachar AU-O03+.
2. **`design-v2.css`/`motion-v2.css` inexistentes com esses nomes** — a autoridade do pacote pode referir-se a `identidade-visual/v2/03-design-system/tokens/birthhub360-v2.css` e `public/design-lab/identidade-v2/04-motion-system/tokens/motion.css`, ou a arquivos ainda não localizados. AU-O01-S01 deve emitir o ADR de autoridade; até lá, "globals.css única autoridade técnica" permanece a leitura segura.
3. **`src/index.css` + `luxury-tokens.css` órfãos** (audit 2026-11-13; reverificado: `main.tsx` importa apenas `globals.css`+`official-identity.css`) — remoção NÃO autorizada; eventual destino é decisão humana (P3/BIRTH ZERO).
4. **Itens 8–10/18/30 sem slot** — ver matriz §4; não bloqueiam ondas, mas bloqueiam o fechamento "100/100" de AU-O14-S01 sem deliberação.
