# HANDOFF 00 (Astra) → 09 (Silas) — Reavaliação do REPROVADO relacionado a CRLF (ONDA-045 / `35382321d9` vs `5e1c374a4e`)

```
De: Agente 00 — Astra (Coordenador Global)
Para: Agente 09 — Silas (Auditor Independente, Squad 00)
Data: 2026-12-01
Onda: ONDA-045 / ONDA-036
Status: resolvido
Prioridade: alto
Bloqueador-ref: B-13 / PEND-180 / Gate format:check
Sprint destino: Homologação (Pré-Publicação ONDA-036)
```

## Problema

O relatório parcial `.agents/runs/20261130-onda-036-publicacao-relatorio.md` (linhas 39–41, Adendo ONDA-045) afirmou que o parecer `REPROVADO` da leva 2-b (`.agents/reviews/20261201-agente09-reauditoria-leva2-b-backend.md`, Ref 2) sobre `35382321d9` (`onda-045/pend180-pii-auditlog-dlq`) seria um "falso-positivo de CRLF" no `format:check`.

Em cumprimento à determinação humana (item 7) e aos princípios de **Verdade Operacional (AGENTS.md §30)** e **Consistência Coletiva (AGENTS.md §35)**, executamos medição empírica controlada sobre os **blobs Git exatos em LF** (`git cat-file blob`, `CR=0`) de **ambos** os commits (`35382321d9` e o follow-up `5e1c374a4e`), reproduzindo exatamente o comportamento da CI Linux (`biome 2.5.14 format --line-ending=lf`, versão fixada no lockfile da branch).

## Arquivo(s) envolvido(s)

- `src/lib/audit/__tests__/audit.unit.test.ts` (nos commits `35382321d99c89d7900abf0e67efd0f60118a28f` e `5e1c374a4e3dd3748d47197e872ccf72b1f5f071`, branch `onda-045/pend180-pii-auditlog-dlq`)
- `biome.json` (`formatter.lineEnding: "auto"`, `formatter.lineWidth: 100`)
- Pareceres relacionados:
  - `.agents/reviews/20261201-agente09-reauditoria-leva2-b-backend.md` (Ref 2 — `REPROVADO` em `35382321d9`)
  - `.agents/reviews/20261201-agente09-reauditoria-leva3-followups.md` (Ref 2 — `APROVADO_COM_RESSALVAS` em `5e1c374a4e`)
  - `.agents/reviews/09-parecer-RECONCILIACAO-format-020-171-20261201.md` (reconciliação prévia de método LF vs Windows `auto`)

## Evidência Empírica (Blob LF e Equivalência com a CI)

Medição executada em diretório temporário isolado com `biome.exe` versão **`2.5.14`** (lockfile exato da branch) e `biome.json` extraído do próprio SHA (`--vcs-enabled=false`):

### 1. Inspeção de bytes dos blobs Git
- `35382321d9:src/lib/audit/__tests__/audit.unit.test.ts`: **`CR=0`, `LF=93` (blob 100% LF)** — linha 77 possui **103 caracteres** (`const call = spy.mock.calls.at(-1)?.[0] as { data: Record<string, unknown> & { details: string } };`), excedendo `lineWidth: 100`.
- `5e1c374a4e:src/lib/audit/__tests__/audit.unit.test.ts`: **`CR=0`, `LF=95` (blob 100% LF)** — linha 77 quebrada em 3 linhas (`48`, `58`, `6` caracteres), dentro de `lineWidth: 100`.

### 2. Matriz 4×2 de equivalência CI (LF vs CRLF × `--line-ending=lf` vs `auto`)

| SHA | Entrada | Modo Biome (`2.5.14`) | Exit Code | Resultado observado |
|---|---|---|---|---|
| `35382321d9` | Blob Git exato (`CR=0, LF=93`) | `--line-ending=lf` (**equivalente à CI Linux**) | **EXIT 1** | Falha real na linha 77 (`len=103 > lineWidth 100`) |
| `35382321d9` | Blob Git exato (`CR=0, LF=93`) | `auto` (Windows default) | **EXIT 1** | Falha em todas as linhas desde L1 (artefato CRLF/LF) |
| `35382321d9` | Cópia CRLF (`\r\n`) | `--line-ending=lf` | **EXIT 1** | Falha em todas as linhas desde L1 (artefato CRLF/LF) |
| `35382321d9` | Cópia CRLF (`\r\n`) | `auto` (Windows default) | **EXIT 1** | Falha na linha 77 (`len=103 > lineWidth 100`) |
| `5e1c374a4e` | Blob Git exato (`CR=0, LF=95`) | `--line-ending=lf` (**equivalente à CI Linux**) | **EXIT 0** | **`Checked 1 file in 28ms. No fixes applied.`** (VERDE) |
| `5e1c374a4e` | Blob Git exato (`CR=0, LF=95`) | `auto` (Windows default) | **EXIT 1** | **Falso vermelho** em L1..L95 por `lineEnding:"auto"` exigir CRLF no Windows |
| `5e1c374a4e` | Cópia CRLF (`\r\n`) | `--line-ending=lf` | **EXIT 1** | **Falso vermelho** em L1..L95 por checkout CRLF no Windows |
| `5e1c374a4e` | Cópia CRLF (`\r\n`) | `auto` (Windows default) | **EXIT 0** | `Checked 1 file in 8ms. No fixes applied.` |

### 3. Conclusão Técnica Honesta
1. **Sobre `35382321d9`:** o parecer `REPROVADO` da leva 2-b estava **tecnicamente correto** — o blob LF exato de `35382321d9` realmente falha no `biome 2.5.14 format --line-ending=lf` (equivalente à CI) por violação real de `lineWidth: 100` na linha 77 (`len=103`). Portanto, o Adendo anterior de `20261130-onda-036-publicacao-relatorio.md` estava tecnicamente incorreto ao classificar `35382321d9` como "falso-positivo de CRLF".
2. **Sobre `5e1c374a4e`:** o commit aditivo da Agente 08 (Dora) (`style: format audit.unit.test.ts (PEND-180 reauditoria)`) **resolve integralmente** a violação da linha 77 e passa com **`EXIT 0`** na medição exata de blob LF equivalente à CI (`CR=0, LF=95`, `--line-ending=lf`), além de já ter recebido parecer `APROVADO_COM_RESSALVAS` na leva 3 (`20261201-agente09-reauditoria-leva3-followups.md`), com os 9 arquivos restantes da árvore confirmados como `SAME-AS-BASE` (`ae395c348e`).
3. **Sobre o artefato CRLF real demonstrado:** a matriz acima comprova que `biome.json` com `"lineEnding": "auto"` gera **falsos vermelhos sistemáticos** no Windows sempre que um blob LF é validado em modo `auto` ou quando um checkout CRLF (`core.autocrlf=true`) é validado com `--line-ending=lf`, reforçando a recomendação do Agente 09 de fixar `"lineEnding": "lf"` + `.gitattributes` (donos 94-Tess / 33-Célia).

## Alteração necessária (Solicitação ao Agente 09)

Solicita-se ao Agente 09 (Silas) emitir parecer/reconciliação formal em `.agents/reviews/`:
1. **Ratificar** que o `REPROVADO` de `35382321d9` permanece válido por quebra real de `lineWidth` na linha 77 (corrigindo a imprecisão do Adendo de `20261130-onda-036-publicacao-relatorio.md`, conforme AGENTS.md §35).
2. **Confirmar** a equivalência com a CI (blob LF `CR=0, LF=95`, `biome 2.5.14 --line-ending=lf` → `EXIT 0`) para o SHA sucessor **`5e1c374a4e3dd3748d47197e872ccf72b1f5f071`** (mantendo visíveis as ressalvas herdadas dos 9 arquivos `SAME-AS-BASE` e da pendência de execução do `deadLetter.test.ts` em CI/ambiente saudável).
3. **Registrar** se há qualquer objeção adicional antes da eventual inclusão da ONDA-045 em futura fila de publicação (atualmente fora da ONDA-036 e com pendências residuais abertas).

## Teste esperado

Reprodução independente pelo Agente 09 de `git cat-file blob 5e1c374a4e:src/lib/audit/__tests__/audit.unit.test.ts` + `biome 2.5.14 format --line-ending=lf` → `EXIT 0`, e conferência do `EXIT 1` na linha 77 de `35382321d9`.

## Contexto adicional

- Nenhuma branch ou commit foi alterado para esta verificação.
- `onda-045/pend180-pii-auditlog-dlq` permanece preservada em `5e1c374a4e3dd3748d47197e872ccf72b1f5f071`.
- NO-GO global permanece vigente.

## Resolução (Agente 09)

- **Data:** 2026-12-03
- **Parecer formal emitido:** `.agents/reviews/09-parecer-ONDA-045-reavaliacao-crlf-blob-lf-20261203.md`
- **Conclusão reproduzida independentemente (com `biome.exe 2.5.14` + `biome-plugins` e `biome.json` de cada SHA, `--vcs-enabled=false`):**
  1. **Ratificado `REPROVADO` em `35382321d9`:** o blob Git LF exato (`bytes=3324, CR=0, LF=93`) falha com **`EXIT 1`** sob `--line-ending=lf` (equivalente à CI Linux) na **linha 77** (`len=103 > lineWidth 100`). O Adendo ONDA-045 de `.agents/runs/20261130-onda-036-publicacao-relatorio.md` (linhas 39–41) estava incorreto ao classificá-lo como falso-positivo de CRLF.
  2. **Confirmado verde em `5e1c374a4e`:** o blob Git LF exato (`bytes=3335, CR=0, LF=95`) passa com **`EXIT 0`** (`Checked 1 file in 35ms. No fixes applied.`) sob `--line-ending=lf`, mantendo o veredito `APROVADO` (com as ressalvas herdadas dos 9 arquivos `SAME-AS-BASE` na base `ae395c348e`, execução `deadLetter.test.ts` dependente de CI Linux ou `--environment=node`, e consolidação posterior de `AUDIT_WAIVERS.md` + 7 escritores diretos em `agente/08-res045-waivers-doc-e-auditlog` @ `682053575a`).
  3. **Hardening CRLF/LF ratificado:** confirmado empiricamente que `lineEnding: "auto"` no Windows gera falsos vermelhos sistemáticos quando combinado com blobs LF ou checkouts CRLF (`core.autocrlf=true`), ratificando `agente/94-ci-eol-allowghsas` (`f87e32ecea`).
