# Parecer de Auditoria Independente — Reauditoria Leva 3 (follow-ups)

- **Auditor:** Agente 09 — Silas (Auditor Independente, Squad 00)
- **Data:** 2026-12-01
- **Regime:** SOMENTE-LEITURA em código; única escrita: este parecer.
- **Escopo:** 2 refs de follow-up de correções da leva 2.

---

## REF 1 — `4fdf2bdbe8` · branch `onda-016/pend185-compose-secrets` · worktree `onda-016-pend185`

Follow-up do Agente 93 sobre `25f1c4cfa9` (já auditada com ressalvas). Commits: `095d513ca7` (fix) + `4fdf2bdbe8` (run report).

### Verificações

**`.trivyignore.yaml` — CONFORME**
- YAML válido (parse via `yaml.safe_load`): 3 vulnerabilidades restantes, todas `expired_at: 2026-12-17`.
- Diff contra `25f1c4cfa9`: todas as ~40 entradas removidas tinham `expired_at: 2026-11-30` (vencido na data do commit) — verificado linha a linha via `git show 25f1c4cfa9:.trivyignore.yaml`. **Nenhuma entrada ativa foi removida indevidamente**; as 3 restantes são o trio legítimo picomatch (`GHSA-FC5Q-39XC-VJPF` maiúsculo/minúsculo + `CVE-2026-112366`), mesmo advisory sob IDs distintos — deduplicação correta é do Trivy, não do arquivo.
- Resolubilidade conferida nos lockfiles: `deepmerge-ts@8.0.2`, `better-auth@1.7.14`, `dompurify@3.4.17`, `nodemailer@10.2.1`, `brace-expansion@2.1.7`, `source-map-js@1.2.2`, `undici@6.29.1` (raiz), `re2js@2.9.1` (`agente-codigo-local`), `picomatch@4.0.7` (ainda vulnerável, waiver legítimo até 2026-12-17). Claims do relatório conferem com os lockfiles.
- **Histórico registrado** em `docs/security/AUDIT_WAIVERS.md` ("## Histórico", entrada 2026-12-01) com evidências por pacote e pendência explicitamente delegada ao dono (Agente 00/08).

**`docker-compose.yml` — CONFORME**
- `MEILI_MASTER_KEY` convertido para `${MEILI_MASTER_KEY:?defina MEILI_MASTER_KEY no .env}` (linha 33), consistente com `MINIO_ROOT_PASSWORD` (linhas 62/89) e `LITELLM_MASTER_KEY` (linha 101) — mesmo padrão fail-closed já existente no arquivo.
- `docker compose config` sem env: falha corretamente em `MEILI_MASTER_KEY`, `MINIO_ROOT_PASSWORD` e `LITELLM_MASTER_KEY` (fail-closed comprovado). Com `MEILI_MASTER_KEY=x MINIO_ROOT_PASSWORD=x LITELLM_MASTER_KEY=x`: `COMPOSE_OK` — sintaxe válida.
- `.env.example:379` documenta `MEILI_MASTER_KEY=` (vazio), coerente com o comentário adicionado.
- **Secrets:** nenhum segredo commitado; o waiver removido era justamente um default de senha (`birthhub_meili_master_key`). Nenhum segredo novo introduzido.
- Diff cirúrgico: 4 arquivos, todos diretamente relacionados à missão (+118/−161).

### Ressalva registrada (não bloqueante)
- As entradas correspondentes em `## Waivers ativos` de `docs/security/AUDIT_WAIVERS.md` e os espelhos `allow-ghsas` em `.github/workflows/dependency-review.yml`/`ci.yml` permanecem obsoletos — fail-open residual no gate de dependency-review. O próprio Histórico delega formalmente esse fechamento ao dono (Agente 00/08); fora do escopo cirúrgico deste follow-up. Recomenda-se abrir handoff para remoção.

### Veredito: **APROVADO_COM_RESSALVAS**

---

## REF 2 — `5e1c374a4e` · branch `onda-045/pend180-pii-auditlog-dlq` · worktree `onda-045-pend180`

Follow-up da 08-Dora (format-only) sobre `35382321d9` (REPROVADO apenas por formato em `audit.unit.test.ts:77`).

### Verificações

- **Diff do commit é APENAS formatação:** `src/lib/audit/__tests__/audit.unit.test.ts`, +3/−1 — quebra de linha de um `as { ... }` type assertion (linhas 77–79). Zero mudança semântica.
- **`format:check` (`biome format src`) na branch:** 9 arquivos falham — exatamente os reportados. Lista:
  - `src/features/bug-reports/bugReport.api.ts`
  - `src/features/crm/application/LeadUseCases.ts`
  - `src/features/integrations/bitrix/bitrix.webhook.ts`
  - `src/features/integrations/whatsapp/__tests__/whatsapp.service.send.test.ts`
  - `src/features/integrations/whatsapp/whatsapp.service.ts`
  - `src/features/mobile/__tests__/offlineSync.idempotency.test.ts`
  - `src/features/prospecting/services/enrichment.service.ts`
  - `src/features/prospecting/services/enrichment/__tests__/cnpjDiscovery.test.ts`
  - `src/features/prospecting/services/enrichment/cnpjDiscovery.ts`
- **SAME-AS-BASE confirmado:** a branch tocou apenas 6 arquivos (`64706eb370~1..HEAD`): `src/lib/audit/__tests__/audit.unit.test.ts`, `src/lib/audit/audit.service.ts`, `src/lib/queue/deadLetter.ts`, `src/lib/security/auditSanitizer.ts`, `tests/unit/lib/queue/deadLetter.test.ts`, `tests/unit/lib/security/auditSanitizer.test.ts` — **nenhum dos 9 arquivos reprovados foi modificado pela branch**. Dívida de formato 100% herdada da base; `audit.unit.test.ts` (o arquivo reprovado em `35382321d9`) agora passa no formatter.
- **Testes:** `npx vitest run src/lib/audit/__tests__/audit.unit.test.ts` falhou com `Timeout waiting for worker to respond` em ambos os pools (`threads` e `forks`) — **limitação ambiental conhecida** (vitest workers), não relacionada ao commit. Sem evidência de regressão introduzida; o commit é format-only por inspeção do diff.
- **Secrets:** nenhum.

### Veredito: **APROVADO_COM_RESSALVAS**
- Ressalva: `format:check` global permanece vermelho por 9 arquivos pré-existentes na base (dívida herdada, fora do escopo). Execução de testes bloqueada pela limitação ambiental de workers do Vitest — recomendo rodar a suíte em CI/ambiente saudável antes do merge se ainda não rodou.

---

## Síntese

| Ref | Veredito | Bloqueio |
|---|---|---|
| `4fdf2bdbe8` (PEND-185) | APROVADO_COM_RESSALVAS | Fechamento formal de `Waivers ativos`/`allow-ghsas` pendente — handoff para Agente 00/08 |
| `5e1c374a4e` (PEND-180) | APROVADO_COM_RESSALVAS | 9 arquivos fora de formato são SAME-AS-BASE; vitest workers indisponível no ambiente local |

Nenhum REPROVADO. Ambas as refs corrigem exatamente as ressalvas apontadas na leva 2 sem efeitos colaterais detectados.
