# BIRTH FORGE — Registro de sessão e preflight (Agente 00)

Data: 2026-12-04 · Sessão: Devin Desktop (`C:\Users\Marcelo\birthub-wt`) · Repo: `D:\Github\Birthub-360`

## Pacote e integridade
- Pacote: `C:\Users\Marcelo\Desktop\MISSÕES BIRTHUB 360\BIRTHUB360_BIRTH_FORGE_PROMPTS` (8 TXT raiz + 11 pastas de onda, 120 arquivos no manifesto).
- Manifesto SHA-256: **120 OK / 0 divergentes / 0 ausentes** (a única linha "ausente" é o cabeçalho do próprio manifesto).
- Fonte HTML `birthhub360-top100-opensource.html` (Desktop): presente, SHA-256 `ed17727a43d158730935e6dfee80b90a411e31fd863a2f6e0db61c51df4e3738` — confere com o declarado em `06_CATALOGO_100_FONTE.txt`.

## Base Git
- HEAD: `4a0c45071a92fa4abe3e960ae00a64c83369c59a` (branch principal do checkout).
- Working tree: 427 entradas modificadas/untracked **preexistentes** — não tocadas (regra: não limpar).
- Sem fetch/checkout/stash nesta missão (modo LEITURA).

## Locks e missões concorrentes
- `MISSAO_ATIVA-BIRTH-FORGE.md` criado por esta sessão (EM_EXECUCAO).
- `MISSAO_ATIVA-ONDA-044-RETOMADA.md`: EM_EXECUCAO (consolidação Git → candidata; domínio BIRTH ZERO/Tess).
- `MISSAO_ATIVA-ONDA-037.md`: EM_EXECUCAO retroativo.
- Demais locks ONDA-*/AGENTE-* revisados: ENCERRADA(s). Nenhum lock BIRTH FORGE preexistente — missão nova.

## Preflight de ambiente
- Windows; Windows Defender real-time ON, exclusões ativas: `D:\Github`, `D:\Github\Birthub-360\node_modules`.
- Docker Desktop: `birthhub_postgres`, `birthhub_redis`, `birthhub_meilisearch`, `birthhub_minio`, `birthhub_litellm`, `birthhub_ollama` — todos Up/healthy.
- Disco: C: 52 GB livres · D: 226 GB livres.
- Processos: ~18 processos node de outras sessões — concorrência de I/O moderada; sem jobs pesados paralelos nesta missão (somente leitura).
- Stack resumida do repo: `react-example@0.0.1`, 121 deps, scripts dev/build/test/security (zap, trivy, sbom, dependency-inventory), Prisma, BullMQ, voice-hub, openapi.

## Autorização vigente
- Escopo: inventário, pesquisa, comparação, classificação, riscos e planejamento (ondas BF-O01–BF-O07, modo LEITURA).
- Proibido: instalação, código, lockfiles, serviços, POC executável, merge/push/deploy, clone. NO-GO global. Gates F1–F5 pendentes de decisão humana.

## Ondas e status
| Onda | Escopo | Modo | Status |
|---|---|---|---|
| BF-O01 | Catálogo + inventário interno (5 slots) | LEITURA | EM_EXECUCAO |
| BF-O02 | Pesquisa IDs 01–20 | LEITURA | pendente (dep. O01) |
| BF-O03 | Pesquisa IDs 21–40 | LEITURA | pendente (dep. O01) |
| BF-O04 | Pesquisa IDs 41–60 | LEITURA | pendente (dep. O01) |
| BF-O05 | Pesquisa IDs 61–80 | LEITURA | pendente (dep. O01) |
| BF-O06 | Pesquisa IDs 81–100 | LEITURA | pendente (dep. O01) |
| BF-O07 | Síntese comparativa + homologação de candidatos | LEITURA | pendente (dep. O02–O06) |
| BF-O08–O11 | POC / plano / implementação / auditoria final | POC/EXEC/VALIDAÇÃO | NÃO AUTORIZADAS (gates F1–F5) |
