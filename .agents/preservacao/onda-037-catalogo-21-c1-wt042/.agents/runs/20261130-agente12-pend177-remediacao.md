# RUN — AGENTE 12 (VERA) · PEND-177 REMEDIAÇÃO DOS 143 ARQUIVOS ZERADOS

- **Data:** 2026-11-30
- **Missão:** B360-AGENTE12-PEND177-REMEDIACAO-20261130
- **Base:** parecer `.agents/reviews/09-parecer-PEND-177-2f7feeaa-20261130.md` (Silas, APROVADO_COM_RESSALVAS)
- **Fonte dos blobs:** `2f7feeaa2c^` = `3516394b12d5d94a12a3114dedbe8bde6f715260`
- **Acervo canônico:** `C:\Birthub-360-PRESERVACAO-20261128\01-ACERVO`

## Resultado

| Item | Valor |
|---|---:|
| Arquivos zerados na lista `D:\tmp_zeroed.txt` | 143 |
| Restaurados com sucesso | **143** |
| Falhas / sem blob / não-zerados | 0 / 0 / 0 |
| Verificação independente pós-restauração (SHA-256 arquivo == SHA-256 blob, tamanho igual) | **143/143 OK** |
| Cópias ainda zeradas no acervo (categoria + quarentena) | 0 |
| Backups dos zerados em `_zerados-substituidos\` | 286 arquivos físicos (143 lógicos × 2 localizações: `<categoria>\` e `_quarentena\`) |

## Método

1. Lista dos 143 caminhos: `D:\tmp_zeroed.txt` (143 linhas; `wc -l` reporta 142 por ausência de newline final).
2. Para cada caminho, consulta a `06_MANIFESTO_SHA256.csv` (UTF-8 BOM) → `categoria`, `bytes`, `sha256`.
3. Validação pré-escrita em **todas** as cópias físicas existentes (`<categoria>\<rel>` e `_quarentena\DEVIN-EXEC-20261127\<rel>`): tamanho == `bytes` do manifesto, 100% bytes `0x00`, SHA-256 == hash do manifesto. Confirmado: o hash do manifesto é o SHA-256 de N bytes zerados (ex.: `agent-00-report.md` → `176bf46e…` = sha256 de 3.173 × `0x00`).
4. Backup: `shutil.move` dos zerados para `01-ACERVO\_zerados-substituidos\<categoria>\<rel>` (e `_zerados-substituidos\_quarentena\<rel>`).
5. Extração byte-exata: `git cat-file blob 3516394b12…:<path>` → escrita `wb` (sem qualquer conversão de EOL).
6. Verificação: SHA-256 do arquivo gravado == SHA-256 do blob e tamanho == tamanho do blob, por arquivo e por localização.

## Regra de EOL adotada (documentação exigida)

- O conteúdo restaurado é **byte-exato do blob Git** (`cat-file`, sem smudge/filtros). Para os 26 relatórios `.md`, o blob está em **LF puro** (ex.: `agent-00-report.md` = 3.049 bytes, 124 LF, 0 CRLF — confere com o tamanho citado no parecer).
- O manifesto **não é** referência de conteúdo para esses 143: ele registrou o SHA-256 do arquivo já corrompido (zerado). Portanto os 143 arquivos restaurados **divergem intencionalmente** do `sha256` do manifesto — essa divergência é a correção pretendida, não um erro. O manifesto foi mantido inalterado (trilha de auditoria histórica).
- Consequência operacional: `14_RESTAURAR_ACERVO.ps1` reportará "HASH DIVERGENTE" nesses 143 caminhos ao restaurar para o repo — comportamento esperado; o comentário no script documenta o caso.

## Script de restauração atualizado

- `14_RESTAURAR_ACERVO.ps1` (não versionado no repo) — `AcervoRoot` alterado de `D:\Birthub-360-ARQUIVO` para `C:\Birthub-360-PRESERVACAO-20261128\01-ACERVO` + comentário PEND-177, em **ambas** as cópias:
  - `C:\…\01-ACERVO\21-Manifestos-de-Arquivamento\DEVIN-EXEC-20261127\14_RESTAURAR_ACERVO.ps1` (canônica)
  - `D:\Birthub-360-ARQUIVO\21-Manifestos-de-Arquivamento\DEVIN-EXEC-20261127\14_RESTAURAR_ACERVO.ps1` (espelho parcial)
- Sem commit: o script não está em `git ls-files`.

## Composição restaurada (igual ao parecer)

- `01 - Auditorias` — 26 relatórios `docs/audits/technical-debt/v2/agent-*-report.md`
- `06 - Evidências visuais` — 45 PNGs `docs/design/screenshots/redesign-*/**`
- `09 - Protótipos descontinuados` — 72 PNGs `docs/landing-v2/evidence/**`

## Evidências

- Lista de hashes pós-restauração (caminho, bytes, sha256 do blob): `.agents/runs/20261130-agente12-pend177-hashes.csv` (143 linhas)
- Backups dos arquivos zerados: `C:\Birthub-360-PRESERVACAO-20261128\01-ACERVO\_zerados-substituidos\`
- Script de remediação (one-off, fora do repo): `D:\tmp_pend177_restore.py`; resultado bruto: `D:\tmp_pend177_result.txt`

## Pendências

1. Silas (09) pode re-auditar: recomputar SHA-256 dos 143 no acervo e comparar com `20261130-agente12-pend177-hashes.csv` (fonte = blob `2f7feeaa2c^`).
2. Decisão de governança (fora do escopo): manter `_zerados-substituidos\` como evidência ou expurgar após aceite.
3. D-P177-02 residual: `D:\Birthub-360-ARQUIVO` permanece parcial (840 migrados); cópias de quarentena em D: dos 143 **não** foram tocadas (o acervo canônico é C:).
4. `14_RESTAURAR_ACERVO.ps1` falhará no hash dos 143 até que se decida atualizar o manifesto ou tratar exceção — documentado no próprio script.
