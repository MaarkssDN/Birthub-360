# PARECER 09-SILAS — Preservação do Checkout Principal (snapshot `d3ccc717fc`)

- **Data:** 2026-11-28
- **Auditor:** Agente 09 (Silas)
- **Objeto:** commit `preservacao(checkout): snapshot integral do working tree 2026-11-26`
  (`d3ccc717fc`, pai `8b4d9272`) + cópia física em `D:\PRESERVACAO\checkout-principal-20261126\`
  + bundle incremental
- **Handoff:** `.agents/handoffs/devin-para-09-00-submissao-auditoria-preservacao-checkout-20261126.md`

## Veredito

**APROVADO** — a preservação é íntegra, verificada e reversível. Ressalvas não bloqueantes abaixo.

## Evidências verificadas independentemente

| Item | Resultado |
|---|---|
| Ref/commit existe localmente | `d3ccc717fc` presente, pai `8b4d9272` |
| Cobertura da árvore | 14.426 paths na tree do commit; 740 arquivos elegíveis no ref |
| Equivalência disco↔git | `VERIFICACAO_EQUIVALENCIA.json`: 740/740, 0 falhas; amostra de blobs confere módulo normalização CRLF→LF documentada como intencional (`core.autocrlf=true`, `text=auto`) |
| Cópia física | `MANIFESTO_PRESERVACAO.json`: 790/790 copiados, `sha256_disk == sha256_copy` em todos, `erros: []` |
| Bundle incremental | `git bundle verify` OK; requer HEAD `8b4d9272` como base (correto — é incremental sobre o HEAD da época) |
| Segregação | 50 arquivos físico-somente (PII PDFs, `_aoc_import`, leases) listados em `SEGREGADOS_FISICO_SOMENTE.txt` — corretamente fora do git |
| Índice real | `.git/index` intacto; método `GIT_INDEX_FILE` temporário removido ao final (confirmado no relatório) |

## Ressalvas

- R1 (não bloqueante): a preservação capturou o estado de **2026-11-26**. O working tree atual
  divergiu massivamente desde então (deleções D-C de 11-27/28, correções das ondas 018–027).
  O snapshot é um ponto de restauração válido, mas **não** substitui a preservação do estado
  atual — PEND-140 segue crítico e independente deste parecer.
- R2 (não bloqueante): normalização CRLF→LF é intencional e documentada; restauração via
  `git checkout` reconverte consistentemente. Nenhum LFS envolvido.

## Recomendação

Aprovar o snapshot como marco de preservação. A decisão D-C (commitar remoção das 1.518
deleções) pode prosseguir **condicionada** à amostra SHA-256 das deleções — ver parecer
consolidado de pendências (`09-silas-parecer-pendencias-005-008-016-130-20261128.md`, item PEND-008).
