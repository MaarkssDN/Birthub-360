# ONDA-036 — Relatório de Publicação Controlada (2026-12-01)

- **Executor:** Agente 94 — Tess (CI/CD e Operações Git/Deploy)
- **Data/Hora (UTC):** 2026-12-01T23:05Z
- **Repositório remoto:** `https://github.com/MaarkssDN/Birthub-360.git`
- **Branch de integração (alvo dos PRs):** `onda-036/saneado-candidata-20261129` (`3ac2307523c9bbec2e9261d72c6e430536365f3e`)
- **Base saneada:** `onda-036/saneado-base-squad100` (`e9fa87faa2fb0f137ce60ffed80a812a5577d148`)
- **Regras respeitadas:** zero `--force`, zero push em `main`, zero merge, zero auto-merge, zero impressão de valores de segredos.

---

## 1. Resumo Consolidado (Ref → SHA → Gitleaks → PII → PR URL → Status CI)

| Ordem | Ref | SHA Conferido (`git rev-parse`) | Parecer Agente 09 | Gitleaks (`gitleaks git --redact`) | PII no Diff | Operação Git / PR URL | Status CI (`gh pr checks`) |
|---|---|---|---|---|---|---|---|
| Base | `onda-036/saneado-base-squad100` | `e9fa87faa2fb0f137ce60ffed80a812a5577d148` (OK) | `09-parecer-ONDA-036-SANEAMENTO-20261201.md` (APROVADO c/ ressalvas herdadas) | **PASS (EXIT 0)** — 11 commits (`origin/main..ref`), `no leaks found` | **LIMPO** (conforme parecer 09) | `git push origin` OK (sem PR) | N/A |
| Alvo | `onda-036/saneado-candidata-20261129` | `3ac2307523c9bbec2e9261d72c6e430536365f3e` (OK) | `09-parecer-ONDA-036-SANEAMENTO-20261201.md` (base de integração) | **PASS (EXIT 0)** — 16 commits (`origin/main..ref`), `no leaks found` | **LIMPO** (conforme parecer 09) | `git push origin` OK (base alvo dos PRs) | N/A |
| PR a) | `onda-036/saneado-leadusecases` | `3d703355a9603df55649110a94ebd2784c3c4c37` (OK) | `09-parecer-ONDA-036-SANEAMENTO-20261201.md` + `09-parecer-REAUDITORIA-CRM-90eec7a-20261130.md` (**APROVADO**) | **PASS (EXIT 0)** — 12 commits (`origin/main..ref`), `no leaks found` | **LIMPO** (0 ocorrências) | https://github.com/MaarkssDN/Birthub-360/pull/557 | `SonarQube`: `pending`; `validate-agent-rules`: `pending`; `CodeRabbit`: `skipping` (`EXIT=8`) |
| PR b) | `chore/onda-020-security-suite-failopen` | `b7d5984d69b298f14586ea6b94e81cfb4ae41046` (OK) | `09-parecer-ONDA-020-b7d5984-20261201.md` + `09-parecer-ONDA-036-SANEAMENTO-20261201.md` (**APROVADO**) | **PASS (EXIT 0)** — 3 commits (`origin/main..ref`), `no leaks found` | **LIMPO** (0 ocorrências) | https://github.com/MaarkssDN/Birthub-360/pull/558 | `CodeRabbit`: `skipping` (demais workflows ainda não reportados no momento da consulta, `EXIT=0`) |
| PR c) | `onda-036/saneado-onda-021` | `4adf56f03015c8596d745a7083df6c0a842cc71b` (OK) | `09-parecer-ONDA-036-SANEAMENTO-20261201.md` + `09-parecer-REAUDITORIA-ONDA-021-99b2806-20261130.md` (**APROVADO**) | **PASS (EXIT 0)** — 15 commits (`origin/main..ref`), `no leaks found` | **LIMPO** (4 constantes sintéticas de CNPJ em testes unitários, sem dados pessoais) | https://github.com/MaarkssDN/Birthub-360/pull/559 | `CodeRabbit`: `skipping` (demais workflows ainda não reportados no momento da consulta, `EXIT=0`) |
| PR d) | `onda-036/saneado-onda-023` | `662855f9d7d90e29e50fd823fbd3d606cdf9b053` (OK) | `09-parecer-ONDA-036-SANEAMENTO-20261201.md` + `09-parecer-REAUDITORIA-ONDA-023-465f2af-20261130.md` (**APROVADO**) | **PASS (EXIT 0)** — 15 commits (`origin/main..ref`), `no leaks found` | **LIMPO** (0 ocorrências) | https://github.com/MaarkssDN/Birthub-360/pull/560 | `SonarQube`: `pending`; `validate-agent-rules`: `pending`; `CodeRabbit`: `skipping` (`EXIT=8`) |
| PR e) | `onda-045/pend178-waivers` | `f10c4568483d0960796d7213993822223e85a38b` (OK) | `09-parecer-ONDA-045-WAIVERS-7fca35c-20261201.md` (**APROVADO**) | **PASS (EXIT 0)** — `--log-opts="ae395c348e..f10c456848"`, 2 commits, `no leaks found` | **LIMPO** (0 ocorrências) | https://github.com/MaarkssDN/Birthub-360/pull/561 | `SonarQube`: `pending`; `validate-agent-rules`: `pending`; `CodeRabbit`: `skipping` (`EXIT=8`) |
| PR f) | `onda-036/saneado-pend171-drift-monitor` | `3ef5d1313fde9637751393bd217ab941adc537c4` (OK) | `09-parecer-PEND-171-3ef5d13-20261201.md` (**APROVADO_COM_RESSALVAS**) | **PASS (EXIT 0)** — 26 commits (`origin/main..ref`), `no leaks found` | **LIMPO** (0 ocorrências) | https://github.com/MaarkssDN/Birthub-360/pull/562 | `SonarQube`: `pending`; `validate-agent-rules`: `pending` (`EXIT=8`) |

---

## 2. Evidências do PASSO 0B

1. **Verificação de SHAs (`git rev-parse`):** 7/7 refs conferiram exatamente com os prefixos esperados (`e9fa87faa2`, `3ac2307523`, `3d703355a9`, `b7d5984d69`, `4adf56f030`, `662855f9d7`, `f10c456848`).
2. **Gitleaks (`8.30.1`):**
   - Para as 6 refs saneadas / ONDA-020 (`origin/main..<ref>`), executado `gitleaks git --redact --gitleaks-ignore-path <tmp-.gitleaksignore-de-candidata>` → **6/6 `EXIT=0` (`no leaks found`)**.
   - Para `onda-045/pend178-waivers`, executado `gitleaks git --redact --log-opts="ae395c348e..f10c456848"` → **`EXIT=0` (`2 commits scanned, no leaks found`)**.
3. **PII no diff:** varredura de padrões de CPF, CNPJ, e-mail pessoal e telefone em `git diff <merge-base>..<ref>` para as 5 refs de PR. Apenas `onda-036/saneado-onda-021` retornou 4 constantes sintéticas de CNPJ (`CNPJ_A`, `CNPJ_B`, `CNPJ_C`, `VALID_CNPJ_FORMATTED`) usadas em testes unitários, sem qualquer dado pessoal (PII).

---

## 3. Observações de CI e Próximos Passos

- Todos os 6 PRs (#557–#562) foram abertos com base `onda-036/saneado-candidata-20261129`, sem merge e sem auto-merge.
- **Conflito previsto (PR #559 vs PR #562):** conforme ressalva R2 de `09-parecer-PEND-171-3ef5d13-20261201.md`, `onda-036/saneado-onda-021` (`4adf56f030`, PR #559) e `onda-036/saneado-pend171-drift-monitor` (`3ef5d1313f`, PR #562) modificam ambas `src/bootstrap/workers.ts` e `worker.ts`; ao integrar, preservar os registros de workers de ambas as ondas.
- Os workflows de CI no GitHub Actions (`SonarQube`, `validate-agent-rules`, entre outros disparados para a branch base `onda-036/saneado-candidata-20261129`) ainda estavam em estado `pending` ou recém-disparados no momento imediato da checagem após criação.
- Recomenda-se revalidar `gh pr checks <557..562>` após a conclusão das execuções no GitHub Actions antes de qualquer decisão humana de merge.
