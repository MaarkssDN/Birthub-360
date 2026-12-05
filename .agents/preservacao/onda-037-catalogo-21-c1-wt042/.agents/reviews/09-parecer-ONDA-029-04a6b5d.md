# PARECER 09-SILAS — ONDA-029 · T01 · Waivers Trivy

- **Auditor:** Agente 09 (Silas) — auditoria independente, somente leitura
- **Data:** 2026-11-29
- **Objeto auditado:** commit `04a6b5d2a3941802738dd998a404beecd5dfad7a` — branch `onda-029/waivers` (local; **sem upstream remoto**)
- **Base:** `2f7feeaa2c` (`feat/squad-100-criacao-20261125`)
- **Escopo do commit:** `.trivyignore.yaml`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.github/workflows/ci.yml`, `.github/workflows/dependency-review.yml`, `docs/security/AUDIT_WAIVERS.md` (+125/−273)
- **Worktree:** `D:\Github\Birthub-360-worktrees\onda-029-waivers` (somente arquivos de evidência untracked: `npm-audit-*.json/txt`)

## Veredito: **y — APROVADO COM RESSALVAS**

## O que foi verificado de forma independente

| Verificação | Resultado |
|---|---|
| `.trivyignore.yaml` 40 → 3 entradas | Confirmado. Restam apenas `GHSA-FC5Q-39XC-VJPF` + `GHSA-fc5q-39xc-vjpf` (picomatch ReDoS, `expired_at 2026-12-17`) e `CVE-2026-112366` (mesmo achado, ID CVE). Fail-closed por `expired_at` preservado. |
| `effect` resolvido na origem | Confirmado: override `effect: ^3.22.5` em `pnpm-workspace.yaml` **e** `pnpm-lock.yaml`; resolução `effect@3.22.5` nos snapshots (>= 3.22.1 corrigido). GHSA-7589-6fvf-x4pw removido de ambos `allow-ghsas`. |
| `allow-ghsas` 9 → 2 GHSAs | Confirmado em `ci.yml` e `dependency-review.yml`, listas idênticas e consistentes com `.trivyignore.yaml`. |
| Versões instaladas ≥ patch | Spot-check no lockfile: `deepmerge-ts@8.0.2`, `dompurify@3.4.17`, `brace-expansion@2.1.7`, `nodemailer@10.3.1`, `better-auth@1.7.15`, `undici@6.29.1/7.30.2/8.12.4`, `source-map-js@1.2.2` — plausíveis vs. advisories, mas **não verificado advisory a advisory** (ver ressalvas). |
| Segredos/PII no diff | Nenhum. |
| Escopo | Cirúrgico: só arquivos de governança de dependências; zero `src/` de produção. |

## Ressalvas

1. **`trivy fs` nunca executado** (executor: falha de download do trivy-db). A eficácia da supressão dos 37 waivers removidos não foi comprovada por scanner. Mitigação: o gate `trivy-fs-pr-gate` é fail-closed — waiver removido indevidamente falha o CI, não passa silencioso. **Exigido:** run do job Trivy no CI (ou `trivy fs` local) antes do merge.
2. **`pnpm-lock.yaml` com drift pré-existente** declarado pelo executor (bloco `overrides:` dessincronizado). O diff do lockfile é mínimo e coerente, mas recomendo `pnpm install --lockfile-only` canônico antes do merge para regenerar o lock.
3. **Duplicidade não resolvida com `fix/onda009-trivy-waivers-20261129`** (`746f15a354`, base `ae395c348e`): ambas tocam `.trivyignore.yaml`, `AUDIT_WAIVERS.md`, `ci.yml`, `dependency-review.yml` → conflito certo. A versão ONDA-029 é semanticamente mais completa (effect na origem + matriz de evidências), mas a ONDA-009 tem `tests/unit/security/trivy-pr-gate.test.ts` que esta não tocou. **Deliberação do Agente 00 obrigatória antes do merge.**
4. **Divergência de ownership:** `ONDA-029.txt` (proposta) diz que a ONDA-029 é "consultora" e "NÃO edita arquivos de waiver" (dona única = ONDA-009); o pacote oficial `PROMPT-SESSAO-SECUNDARIA.txt` (que prevalece em divergência) autoriza T01 a editar `.trivyignore.yaml` na branch `onda-029/waivers`. Registrar formalmente qual prevalece — o código seguiu o pacote oficial.
5. **Branch não publicada** (`onda-029/waivers` sem upstream) — commits existem só localmente; risco de perda se a máquina falhar antes do push autorizado.

## Diagnóstico para o Agente 00 (retorno ao executor)

- **Onda/Tarefa:** ONDA-029 / T01 · **PEND:** PEND-178 · **Arquivo:** `.trivyignore.yaml`, `AUDIT_WAIVERS.md`, workflows, `pnpm-lock.yaml` · **SHA:** `04a6b5d2a3…`
- **Problema:** eficácia dos waivers removidos não comprovada por scanner; drift de lockfile; conflito garantido com `fix/onda009-trivy-waivers-20261129`; ambiguidade de ownership.
- **Correção necessária:** rodar `trivy fs` (ou aguardar `trivy-fs-pr-gate` no CI do PR); `pnpm install --lockfile-only`; deliberação Agente 00 sobre qual branch é canônica (recomendação do executor: esta); formalizar prevalência pacote oficial × proposta.
- **Teste obrigatório:** `trivy fs` exit 0 com `.trivyignore.yaml` final + `security:audit-waivers`.
- **Critério de aceite:** scan limpo sem waivers além dos 3 picomatch vigentes; lockfile canônico; decisão de merge registrada.
- **Dependência:** ONDA-009 (ownership de waivers), ONDA-033 (ambiente para trivy se local falhar).
- **Responsável pela retomada:** executor ONDA-029 / Agente 00 para deliberação de duplicidade.
