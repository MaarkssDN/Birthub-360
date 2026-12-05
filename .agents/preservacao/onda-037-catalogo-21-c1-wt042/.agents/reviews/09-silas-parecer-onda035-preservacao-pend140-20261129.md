# PARECER 09-SILAS — ONDA-035 · Preservação Temática PEND-140 (14 branches `onda-035/*`)

- **Data:** 2026-11-29
- **Auditor:** Agente 09 (Silas) — Auditor Independente e Gate Final
- **Escopo:** branches locais `onda-035/*` (14 branches, 15 commits) sobre base `2f7feeaa2c`; preservação dos 368 arquivos do manifesto `PEND140-DELTA-20261129\MANIFESTO-SHA256-20261129-003432.csv`.
- **Artefatos de governança verificados:** `32-ONDAS-DE-EXECUCAO/ONDA-035/RELATORIO-CONSOLIDADO-ONDA-035.md` ✅ e `MAPA-COMMITS.csv` ✅ existem (não é achado).

## Veredito

**APROVADO_COM_RESSALVAS** — conteúdo commitado confere com o manifesto (amostra de 122 arquivos, 10 por branch), escopo por branch confere com o MAPA, sem segredos reais nos diffs e `dados-migracoes` corretamente isolada para deliberação do Squad 10/11. Ressalvas não-bloqueantes abaixo.

## Evidências reproduzíveis

### 1. Contagem de commits e arquivos por branch

`git log --oneline 2f7feeaa2c..<branch>` e `git diff --name-only 2f7feeaa2c..<branch>`:

| Branch | Commits | Arquivos | MAPA-COMMITS.csv |
|---|---|---|---|
| crm-cadencias | 1 | 26 | 26 ✅ |
| dados-migracoes | 1 | 2 | 2 ✅ |
| governanca-agents | 2 | 71 | 71 ✅ |
| ia-voice-hub | 1 | 36 | 36 ✅ |
| identidade-visual | 1 | 65 | 65 ✅ |
| integracoes-email | 1 | 8 | 8 ✅ |
| integracoes-p0 | 1 | 25 | 25 ✅ |
| misc-triagem | 1 | 17 | 17 ✅ |
| mobile-pwa | 1 | 3 | 3 ✅ |
| privacidade-whatsapp | 1 | 9 | 9 ✅ |
| prospeccao-outbound | 1 | 10 | 10 ✅ |
| saneamento-homologacao | 1 | 16 | 16 ✅ |
| security-suite | 1 | 20 | 20 ✅ |
| ux-produto | 1 | 31 | 31 ✅ |

Total: 338 arquivos do manifesto + 1 arquivo novo documentado (`.agents/MISSAO_ATIVA-ONDA-035.md`, lock de missão — declarado no relatório §3).

### 2. Pertinência ao manifesto

Para cada branch, `git diff --name-only` comparado ao conjunto de paths do manifesto: **0 arquivos fora do manifesto** em todas as 14 branches (com `core.quotepath=false` para paths não-ASCII). Única exceção legítima: `.agents/MISSAO_ATIVA-ONDA-035.md` (arquivo novo, não existia no manifesto — lock de governança declarado).

### 3. Integridade de conteúdo (amostra ~10 arquivos/branch)

Script independente: para cada branch, amostra aleatória (seed=35) de até 10 arquivos; `git show <branch>:<path>` comparado byte-a-byte (normalizando CRLF→LF) com a cópia preservada em `PEND140-DELTA-20261129\files\<path>`.

**Resultado: 122/122 arquivos idênticos** (após normalização de fim de linha).

Nota metodológica: o SHA-256 do manifesto foi calculado sobre os arquivos de trabalho **com CRLF**; o blob Git armazena **LF** (`core.autocrlf=true`). Verificado em `src/lib/resilience/withRetry.ts`: `sha256(blob)==sha256(manifesto)` após reintroduzir `\r` por linha. Ou seja, a divergência de hash aparente é artefato de normalização de EOL, **não** corrupção de conteúdo. Recomenda-se registrar essa ressalva metodológica para auditorias futuras de DELTA.

### 4. Varredura de segredos nos diffs

`git diff 2f7feeaa2c..<branch>` filtrado por linhas `+` com padrões `sk_live|sk_test|whsec_|AIza…|PRIVATE KEY|ghp_|glpat-|xox*-|AKIA…`:

- **Única ocorrência:** `tests/unit/features/api-keys/apiKey.middleware.test.ts` — `expect(await verifyApiKey('sk_live_abc')).toBeNull();` → **fixture de teste benigno** (placeholder que deve ser rejeitado), consistente com os "2 falsos positivos" declarados no relatório.
- `SEGREDOS-BLOQUEADOS.csv` existe e documenta os 2 PDFs com PII bloqueados.
- O relatório declara gitleaks indisponível e uso de alternativa autorizada (grep); a varredura independente acima confirma o resultado.

### 5. Isolamento `onda-035/dados-migracoes`

`git show --stat 9b2236451f`: somente 2 arquivos, ambos `prisma/migrations/**` (`20261120120000_swarm_audit_log`, `20261124120000_add_deletedby_deletereason_4_models`), +84 linhas. **Corretamente isolada em branch própria**, sem tocar `prisma/schema.prisma`. Permanece pendente de deliberação formal do Squad 10/11 (Pietro/Vera) antes de qualquer merge — o relatório §7 já sinaliza isso; mantido como condição de merge, não como defeito da preservação.

## Ressalvas

1. **EOL CRLF↔LF:** blobs commitados estão em LF enquanto o manifesto/DELTA está em CRLF. Conteúdo logicamente idêntico, mas diffs futuros contra working tree CRLF podem gerar ruído. Registrar convenção antes do merge.
2. **30 arquivos não commitados** (6 CONFLITO-ATIVO, 1 reservado ONDA-033, 2 PDFs PII, 21 `_aoc_import` lixo) — decisão de destino pendente de governança; correto não terem sido commitados.
3. **Worktrees `--no-checkout` esparsas:** o working tree delas contém só os arquivos do tema; o índice está completo. Risco operacional documentado no relatório §5 — nenhum agente deve rodar `git add -A`/`reset --hard` nelas.
4. **Sem push/merge** — correto; merges dependem de deliberação do orquestrador (ordem sugerida no relatório §7 é sensata: dados-migracoes por último).

## Reprodutibilidade

Todos os comandos acima são somente-leitura (`git log`, `git diff`, `git show`, `sha256sum`, leitura de CSV). Nenhum arquivo fora de `.agents/reviews/` foi modificado.
