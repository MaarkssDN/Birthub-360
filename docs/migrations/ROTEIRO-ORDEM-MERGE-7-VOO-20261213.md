# Roteiro de ordem de merge — 7 migrations em voo (para Tess) — Vera 12, 2026-12-13

Base: main `a3ae71310`. Pré-condição de cada merge: G4 do Silas no head exato + CI verde no head exato (regra 007); check pulado não é verde. Sem banco de produção hoje; produção NO-GO.

## Ordem recomendada

1. **Lote drift bloqueante + higiene item 20** (`42aef7dc`, G4 aprovado com ressalvas) — primeiro, porque os gates novos protegem todos os merges seguintes: drift schema×migration e higiene de timestamp passam a reprovar no CI em vez de depender de revisão manual. Publicação via rota web (workflows). Ressalva do Silas: se o primeiro CI reprovar por drift pré-existente, corrigir o drift, não afrouxar o gate.
2. **Nera 96** (`20261212120000_team_invite`, `20261212130000_two_factor_mfa`) — auth é base das demais frentes de conta; allowlist BYPASS_RLS já corrigida.
3. **Pietro 11 M1 34b** (`20261212233000_session_token_hash`) — janela de fallback/backfill de até 7 dias começa a contar no deploy; quanto antes pousar, antes a M2 pode fechar. M2 é PR separado futuro, nunca junto.
4. **Kiko 66** (`20261213010000_notification_preferences`) — map:/parcial/FK user já corrigidos; tabela nova isolada.
5. **Jade 48 1b** (`20261213020000_dedup_journal_alias_ignore_e164`) — maior superfície (4 tabelas + Contact); entra depois dos gates e das frentes menores para o rebase de schema ser o último conflito a resolver.
6. **Lola 44** (`20261212210000_cadence_default_playbook_unique`) e **Cora 16** (`20261212220000_lead_scanner_indexes`) — índices sobre tabelas existentes, sem dependência; qualquer ordem entre si, por último porque lock SHARE em tabela quente é o risco que merece janela calma.

## Regras a cada merge

- Rebase sobre a main nova antes de publicar; conferir que o timestamp continua único na main resultante (se colidir, quem mergeia por último renumera a pasta — migration ainda não aplicada em banco nenhum).
- `prisma/schema.prisma` é o arquivo de conflito esperado entre frentes: resolver mantendo todos os modelos/índices, nunca descartar o do outro; depois do rebase, o passo de drift bloqueante no CI é a prova de que schema×migration casam.
- Não empilhar PR sobre branch não mergeada sem registrar a dependência; cada PR prova o próprio CI.
- Se o CI acusar drift/higiene, a correção é na frente dona (map:, rótulo físico de enum, timestamp), não no gate.
