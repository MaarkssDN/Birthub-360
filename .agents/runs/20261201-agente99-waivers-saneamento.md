# Run Report — Agente 99 (Vito) · Saneamento de Waivers de Segurança Obsoletos

- MISSÃO_ID: B360-AGENTE99-WAIVERS-SANEAMENTO-20261201
- Data: 2026-12-01 (-03:00)
- Lock: `.agents/MISSAO_ATIVA-AGENTE-99-20261201-WAIVERS-SANEAMENTO.md`
- Base: `ae395c348e` (`integracao/candidata-consolidada-20261129`)
- Branch: `agente/99-waivers-saneamento-20261201`
- Worktree: `D:\Github\Birthub-360-worktrees\agente-99-waivers-saneamento-20261201` (sparse-checkout: `docs/security`, `.github/workflows`, `.agents/runs`, `.trivyignore.yaml`)

## Contexto

Na branch `onda-016/pend185-compose-secrets` (NÃO mergeada), o Agente 93 saneou
`.trivyignore.yaml` no follow-up PEND-185 (commits `095d513ca7`, `4fdf2bdbe8`):
removeu todos os waivers com `expired_at: 2026-11-30` já resolvidos nos lockfiles;
restaram apenas as 3 entradas `picomatch` (`GHSA-FC5Q-39XC-VJPF` upper/lower +
`CVE-2026-112366`, `expired_at: 2026-12-17`). O próprio relatório do 93 registrou a
pendência: fechar formalmente as entradas correspondentes em `AUDIT_WAIVERS.md`
("## Waivers ativos") e nos `allow-ghsas` dos workflows — fail-open residual.
Esta missão executa esse fechamento.

## O que foi saneado

### `docs/security/AUDIT_WAIVERS.md`

Removidas de "## Waivers ativos" (seção passa a ter apenas `effect`
`GHSA-7589-6fvf-x4pw` — duplicado em duas entradas pré-existentes, mantidas — e
`picomatch` `GHSA-FC5Q-39XC-VJPF`/`CVE-2026-112366`):

| Entrada removida | Advisory IDs | Versão resolvida (evidência do relatório Agente 93) |
|---|---|---|
| `better-auth` | GHSA-44JH-23M7-HPCF, GHSA-R4XP-PRCW-77QF, GHSA-965C-763C-88JM | better-auth@1.7.14 |
| `dompurify` | GHSA-CG2G-XH64-V4Q7, GHSA-MRV2-3PQR-J5JR, GHSA-C6GR-QVV4-5V3F | dompurify@3.4.17 |
| `nodemailer` | GHSA-G57G-F23G-4646, GHSA-V53P-9FQP-M79J, GHSA-PRGH-XP8R-P3M5 | nodemailer@10.2.1 |
| `source-map-js` | CVE-2026-93749 | >=1.2.2 |
| `undici` | CVE-2026-84961, CVE-2026-19534 | 6.29.1 / 7.30.x / 8.12.3 |
| `deepmerge-ts` | GHSA-ggr8-5vv4-36mx, CVE-2026-40345 | deepmerge-ts@8.0.2 (>=8.0.0) |

Mantidos: `picomatch` (válido até 2026-12-17) e `effect` `GHSA-7589-6fvf-x4pw`
(válido até 2026-12-20; ver "Pendências" abaixo).

Adicionada entrada datada 2026-12-01 em "## Histórico" com a evidência de
resolução e a lista de IDs fechados. Ajustada referência residual na seção
"Débito conhecido" (menção ao waiver `GHSA-ggr8-5vv4-36mx` agora encerrado).

### `.github/workflows/dependency-review.yml` e `.github/workflows/ci.yml`

`allow-ghsas` reduzido de 9 IDs para 2 (apenas os IDs picomatch, nos dois cases
como antes):

- Removidos: `GHSA-ggr8-5vv4-36mx`, `GHSA-Q2HR-2G5M-VWHR`, `GHSA-QHR7-859C-M2P7`,
  `GHSA-6J4F-FJ2G-MC7P`, `GHSA-G57G-F23G-4646`, `GHSA-V53P-9FQP-M79J`,
  `GHSA-PRGH-XP8R-P3M5`.
- Mantidos: `GHSA-fc5q-39xc-vjpf`, `GHSA-FC5Q-39XC-VJPF`.
- Comentários dos dois arquivos atualizados para refletir o novo estado e citar
  o Histórico (o comentário de topo do `dependency-review.yml` estava defasado —
  citava `GHSA-3f6p-5ww8-9rcr`/mysql2 já removido em 2026-09-25).

## Validação

- `python -c "yaml.safe_load(...)"` nos dois workflows: **YAML OK**.
- `git diff --stat`: somente os 3 arquivos previstos (40 inserções, 87 remoções).
- `.trivyignore.yaml` **não** foi tocado nesta branch (ver dependência de merge).

## Dependências de ordem de merge

1. **`onda-016/pend185-compose-secrets` deve mergear (ou seu `.trivyignore.yaml`
   saneado ser incorporado) em conjunto ou antes desta branch.** Esta branch parte
   de `ae395c348e`, cuja `.trivyignore.yaml` ainda contém ~30 waivers com
   `expired_at: 2026-11-30` (já vencidos — o Trivy os trata como expirados,
   fail-closed, então não há fail-open; mas a limpeza formal do arquivo só existe
   na branch do 93). Sem conflito de conteúdo: esta branch não toca
   `.trivyignore.yaml`.
2. **Conflito potencial em `docs/security/AUDIT_WAIVERS.md`:** a branch
   `onda-016/pend185-compose-secrets` também editou o fim do arquivo (entrada de
   Histórico 2026-12-01 do Agente 93, commits `095d513ca7`/`4fdf2bdbe8`), e esta
   branch adiciona outra entrada de Histórico no mesmo ponto de anexação. Merge
   sequencial exigirá resolução trivial (manter as duas entradas, ordem
   cronológica).
3. **Ordem recomendada:** `onda-016/pend185-compose-secrets` primeiro, depois
   esta branch (rebase/merge resolve o Histórico); ou esta primeiro e o 93
   reconcilia — em ambos os casos o resultado final é o mesmo conjunto de
   waivers ativos.

## Pendências / handoffs

- **`GHSA-7589-6fvf-x4pw` (`effect` via `@prisma/config`/`prisma`)**: waiver ativo
  em "## Waivers ativos" (reavaliar 2026-12-20) mas **nunca espelhado** em
  `.trivyignore.yaml` nem em `allow-ghsas` — a própria entrada registra
  "Espelhos pendentes ... depende de aprovação explícita". A branch do 93
  (`onda-016`) também não o incluiu no `.trivyignore.yaml` saneado. Decisão de
  espelhar (ou não) fica com o dono (Agente 00/08) — fora do escopo cirúrgico
  desta missão, que só removeu obsoletos. Há também **duplicação pré-existente**:
  o mesmo advisory aparece em duas entradas de "## Waivers ativos" (linhas das
  entradas `GHSA-7589-6fvf-x4pw` e `GHSA-7589-6FVF-X4PW`) — não deduplicado por
  regra de alteração cirúrgica; sugiro handoff ao dono para consolidação.
- **Propriedade de arquivos:** `docs/security/**` e `.github/workflows/**` são
  domínio do Agente 08 (QA e Release) conforme AGENTS.md locais — a alteração foi
  executada sob delegação formal (93-Max → 99, pendência da reauditoria do 09).
  Recomendo ciência/handoff ao Agente 08 na integração.
- Worktree usa sparse-checkout (checkout completo excedeu ~15 min neste
  ambiente); demais arquivos não foram materializados — commit contém apenas os
  3 arquivos editados.

## SHAs

- Base: `ae395c348e`
- Branch: `agente/99-waivers-saneamento-20261201` (commit registrado abaixo)
