# PARECER 09 — PEND-177 · AUDITORIA RETROATIVA SHA-256 DO COMMIT `2f7feeaa2c`

**Data:** 2026-11-30
**Auditor:** Agente 09 — Silas (auditoria independente, somente leitura)
**Missão:** B360-AGENTE09-PEND177-20261130 · PEND-177 (inventário mestre, P1, ONDA-002/ONDA-009)
**Objeto:** commit `2f7feeaa2cbee6f9620b45c712e67995e76c3c1f` — "chore: remover documentos arquivados em D:\Birthub-360-ARQUIVO (decisao D-C)" (2026-11-28 23:12:58 -0300)
**Natureza:** verificação retroativa pós-commit. Não executa restauração, não altera repo nem acervo.

## Veredito

**APROVADO_COM_RESSALVAS**

A remoção é consistente com o manifesto de arquivamento: os **1.518 arquivos deletados no commit correspondem exatamente** aos 1.518 registros `status_git=tracked` de `06_MANIFESTO_SHA256.csv`, e **todos os 1.518 arquivos preservados no acervo conferem byte a byte com o SHA-256 do manifesto** (verificação integral, não amostral). Nenhuma perda de dados irreversível: todo o conteúdo permanece recuperável no histórico Git (blobs do commit pai `3516394b12`).

**Porém** a verificação cruzada Git × manifesto revelou que **143 arquivos (9,4%) estão gravados no acervo como conteúdo zerado (bytes `0x00`)** — o manifesto registrou o hash do arquivo já corrompido, portanto o hash "confere" mas o conteúdo real não está preservado no acervo. A corrupção é anterior ao commit (coerente com o incidente de I/O do SSD USB em 27/11 documentado nas Fases 02/03). **Ressalva bloqueante para a qualidade do acervo, não para a remoção em si.**

## Método

1. `git show --stat` / `diff-tree -r --name-only -z` no commit → conjunto de 1.518 deleções.
2. Parse de `D:\Birthub-360-ARQUIVO\21-Manifestos-de-Arquivamento\DEVIN-EXEC-20261127\06_MANIFESTO_SHA256.csv` (1.521 registros: 1.518 tracked + 3 untracked; todos `RETIRADO`).
3. Comparação exata de conjuntos de caminhos (case-insensitive, UTF-8): **diff = 0**.
4. `git ls-tree -r` + `git cat-file --batch` no pai `2f7feeaa2c^` → SHA-256 de cada blob (1.341 blobs únicos para 1.518 arquivos — dedup natural de binários repetidos).
5. SHA-256 recomputado de cada arquivo no acervo, em **duas vias**: `C:\Birthub-360-PRESERVACAO-20261128\01-ACERVO` (cópia P0 canônica atual) e `D:\Birthub-360-ARQUIVO` (onde presente).
6. Classificação de cada divergência blob × manifesto: EOL-only, conteúdo zerado, ou diferença real.

## Resultados

| Verificação | Resultado |
|---|---:|
| Deleções no commit | 1.518 |
| Registros tracked no manifesto | 1.518 |
| Divergência de caminhos commit × manifesto | **0** |
| Arquivos do acervo com SHA-256 == manifesto (via C:) | **1.518 / 1.518** |
| Arquivos ausentes no acervo C: | 0 |
| Tamanho divergente manifesto × disco | 0 |
| Blob Git == SHA-256 do manifesto | 1.058 |
| Divergência só de fim-de-linha (CRLF/misto; conteúdo idêntico em LF) | 317 (269 CRLF + 48 misto) |
| **Arquivo no acervo = conteúdo zerado (`0x00`)** | **143** |
| Diferença real de conteúdo (além de EOL/corrupção) | 0 |

### Composição dos 143 arquivos zerados

| Categoria do acervo | Qtde |
|---|---:|
| 09 - Protótipos descontinuados (PNGs `docs/landing-v2/evidence/**`) | 72 |
| 06 - Evidências visuais (PNGs `docs/design/screenshots/redesign-*/**`) | 45 |
| 01 - Auditorias (`docs/audits/technical-debt/v2/agent-*-report.md`, 26 relatórios) | 26 |

Exemplo verificado: `docs/audits/technical-debt/v2/agent-00-report.md` — manifesto e disco (D: e C:) = 3.173 bytes de `0x00`, SHA-256 `176bf46e…`; blob Git `2f7feeaa2c^:` contém o relatório real de 3.049 bytes. Idem para os PNGs (ex.: `docs/landing-v2/evidence/proto/desktop-light-hero.png`).

### Nota sobre a amostra anterior (90/90)

O parecer `09-onda002-amostra-acervo-birthub360-arquivo-20261128.md` (commit `3516394b12`, 23:10:42 — **anterior** ao commit de remoção, 23:12:58) verificou coerência **manifesto × disco**, não **Git × acervo**. Os arquivos zerados conferem com o manifesto (que já registrou o hash do conteúdo corrompido), portanto a amostra não podia detectá-los — e 72 dos 143 pertencem às categorias amostradas (09/06). A amostra precedeu o commit, mas sua cobertura não se estendia à fidelidade do conteúdo em relação ao Git.

### Nota operacional — estado atual do acervo

- `D:\Birthub-360-ARQUIVO` hoje contém apenas 1.426 arquivos; **840 foram migrados** para `C:\Birthub-360-PRESERVACAO-20261128\01-ACERVO` (3.099 arquivos, incluindo os binários). A via C: é a única íntegra e completa; a via D: está parcial.
- Os 3 registros `untracked` do manifesto (`dbg-eval.mjs`, `dbg-inspect.mjs`, `dist-server-dev.cjs`) não constam no commit (correto — não eram tracked) e estão ausentes do working tree atual; suas cópias constam no acervo.

## Divergências / achados

1. **D-P177-01 (alta, não bloqueia a remoção):** 143 arquivos com conteúdo zerado no acervo; hash do manifesto corresponde ao arquivo zerado. Conteúdo original recuperável exclusivamente dos blobs em `2f7feeaa2c^` (histórico Git). Recomendo restaurar cópias íntegras no acervo a partir dos blobs, ou registrar formalmente que esses 143 são "evidências visuais/relatórios de auditoria" de baixa criticidade cujo original vive no Git.
2. **D-P177-02 (média):** acervo D: parcial (840 arquivos migrados a C:). Tratar C: como fonte canônica; evitar restaurações a partir de D: sem verificar C: antes — o script `14_RESTAURAR_ACERVO.ps1` aponta para D: e falharia nesses 840 caminhos.
3. **D-PEND177-03 (baixa, já conhecida):** divergência de `status_git` no índice JSON (D-09-01 do parecer anterior) permanece.

## Ressalvas de escopo

- Não foi auditado o conteúdo semântico dos documentos (apenas integridade de bytes).
- Os 317 casos EOL-only presumem que a versão com LF do blob é equivalente; em texto Markdown/JSON é seguro, mas não revalidei renderização.
- Não verifiquei os 3 arquivos untracked contra o working tree histórico (não há blob Git de referência).

## Recomendação

Manter **APROVADO_COM_RESSALVAS** para o commit `2f7feeaa2c`: a remoção é fiel ao manifesto e reversível via Git. Condições de acompanhamento: (a) gerar lista canônica dos 143 zerados (disponível na execução desta auditoria — reproduzível pelo método acima) e decidir restaurar do blob ou aceitar perda documentada; (b) atualizar `14_RESTAURAR_ACERVO.ps1`/documentação para refletir que o acervo canônico migrou para `C:\Birthub-360-PRESERVACAO-20261128\01-ACERVO`.
