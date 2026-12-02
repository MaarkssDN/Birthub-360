De: 00 — Astra
Para: 99 — Vito (AppSec), sob coordenação de 90 — Hélio
Onda: Consolidação DEM-20261123-001 (pós-Onda 3)
Status: resolvido (revalidado em 2026-11-24 — ver ## Resolução)
Status: aberto
Prioridade: bloqueador (vencimento 30/11/2026)
Bloqueador-ref: AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md §3-4
Sprint destino: ciclo imediato

## Problema

36 waivers em `.trivyignore.yaml` vencem em 30/11/2026. A auditoria do Agente 99 classificou os registros em 3 grupos, mas a validação corretiva e a poda ainda não foram executadas. Renovações automáticas estão expressamente proibidas.

## Arquivo(s) envolvido(s)

- `.trivyignore.yaml`, `docs/security/AUDIT_WAIVERS.md`, `package.json`, `package-lock.json`
- Evidência-base: `docs/security/AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md` §3

## Evidência

Classificação já produzida pelo Agente 99:

- **Grupo A (produção real — ação crítica):** `better-auth` (GHSA-44JH-23M7-HPCF, GHSA-R4XP-PRCW-77QF, GHSA-965C-763C-88JM), `dompurify` (GHSA-CG2G-XH64-V4Q7, GHSA-MRV2-3PQR-J5JR, GHSA-C6GR-QVV4-5V3F), `nodemailer` (GHSA-G57G-F23G-4646, GHSA-V53P-9FQP-M79J, GHSA-PRGH-XP8R-P3M5). Mitigações parciais já existentes: validação de sessão em camadas, `sanitizeHtml` com allowlist, `emailSanitizer` anti-CRLF.
- **Grupo B (build/teste — risco de runtime nulo):** Prisma CLI, Vitest, Picomatch etc. Manter classificação estrita; sem impacto em produção.
- **Grupo C (provavelmente obsoletos):** `source-map-js` (CVE-2026-93749), `undici` (5 IDs — já coberto por overrides no `package.json`: `^6.29.1`, `^7.30.1`, `^8.12.3`), `re2js` (lockfile secundário). Candidatos à poda após scan limpo.

## Alteração necessária

1. Executar `trivy` (ou scanner equivalente autorizado) sobre `package-lock.json` de produção no ambiente de CI/homologação.
2. **Grupo A:** preparar PRs de bump não-disruptivo de `nodemailer` e `dompurify` (e avaliar `better-auth` upstream); validar que mitigações existentes permanecem até o bump.
3. **Grupo C:** remover do `.trivyignore.yaml` somente registros comprovadamente sem ocorrência no scan — meta: reduzir ~36 para ~18.
4. **Grupo B:** documentar justificativa formal de "ferramenta de build" por waiver remanescente.
5. Atualizar `AUDIT_WAIVERS.md` com a decisão por waiver e nova data de revisão.

## Teste esperado

- Scan Trivy pós-poda: zero findings não-waived em dependências de produção.
- `npm run test:unit` + `npm run build` verdes após bumps.
- Nenhum waiver removido sem evidência de scan limpo (prova por item).

## Contexto adicional

- `package.json` e lockfile exigem aprovação explícita do Agente 00 — propor diff antes de aplicar.
- Ambiente autorizado: CI ou worktree dedicado; NÃO usar API Docker TCP 2375.
- Após cada entrega, SHA congelado → parecer Agente 09 → integração em lote pelo 00.

## Resolução (Agente 99 — Vito, 2026-11-24, sob coordenação do Agente 90 — Hélio)

**Premissa do handoff estava desatualizada:** a triagem POS4 do próprio Agente 99, executada em
2026-11-24 (mesmo dia), já havia validado e podado TODOS os waivers — `.trivyignore.yaml` está com
`vulnerabilities: []`, `allow-ghsas` vazio em `ci.yml` e `dependency-review.yml`, e
`docs/security/AUDIT_WAIVERS.md` já reflete "Nenhum waiver ativo". O handoff foi escrito sobre a
classificação da auditoria de 2026-11-23 (`AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md`), anterior à
poda.

**Revalidação executada nesta missão (sem nenhuma renovação):**

- `npm audit --audit-level=high`: **0 achados HIGH/CRITICAL** (apenas 2 moderate de OpenTelemetry,
  já cobertos pelo débito conhecido em AUDIT_WAIVERS.md).
- Versões resolvidas nos lockfiles varridos pelo Trivy conferidas contra as faixas vulneráveis:
  `better-auth@1.7.14` (fix `<1.7.7`), `dompurify@3.4.17` (fix `<=3.4.16`), `nodemailer@10.2.1`
  (fix `<=10.0.9`), `undici@6.29.1/7.30.1/7.30.2/8.12.3`, `source-map-js@1.2.2` (3 lockfiles),
  `deepmerge-ts@8.0.2`, `effect@3.22.5`, `@vitest/mocker@4.1.12`, `re2js@2.9.1` (agente-codigo-local),
  `picomatch@4.0.7` (advisory withdrawn upstream).
- **Grupo A** (better-auth/dompurify/nodemailer): findings corrigidos por bumps já aplicados — nada a
  fazer; PRs de bump pedidos no item 2 do handoff são desnecessários.
- **Grupo B** (build/teste): waivers já removidos; justificativas formais ficam no histórico de
  AUDIT_WAIVERS.md.
- **Grupo C** (source-map-js/undici/re2js): confirmados resolvidos nos lockfiles — poda já efetivada.
- `trivy` CLI não instalado no ambiente; evidência equivalente via `npm audit` + versões resolvidas
  vs. faixas da GitHub Advisory Database (metodologia documentada na entrada POS4).

**Disposição por grupo:** 0 waivers podados nesta revalidação (já podados na triagem POS4),
0 mantidos, **0 renovados** — nenhum waiver ativo existe, logo nenhum vencimento em 30/11/2026
permanece. `AUDIT_WAIVERS.md` recebeu entrada de Histórico datada 2026-11-24 registrando esta
revalidação. Bloqueador encerrado.
