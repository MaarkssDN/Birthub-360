# MISSAO_ATIVA — AGENTE 09 (Silas) · Auditoria Independente da Integração em Lotes

```
Agente: 09 — Silas (Auditor Independente e Gate Final, Squad 00)
Missão: INTEGRACAO-LOTES-20261202-AGENTE00 (lock do Coordenador:
        .agents/MISSAO_ATIVA-AGENTE-00-20261202-LOTES.md)
Escopo: auditoria dos LOTES 1–8 (etapa 04, pós-integração) e auditoria
        da ANÁLISE dos lotes quando despachada pelo Agente 00
        (ex.: LOTE 3 — .agents/runs/20261202-lote-3-analise.md).
Exclusão explícita: Lote 0 (ONDA-025, integracao/onda-025-main e
        agente/00-onda-025-fixes) — permanece com o Agente 09 da
        sessão Claude. Não emitir parecer sobre ca8662b68a como
        objeto de integração.
Início: 2026-12-02 ~12:45 (horário local)
Expira: 2026-12-03 20:45 (+8h). Nunca apagar — se expirar, o Agente 00
        decide renovação.
```

## Regras operacionais (conforme despacho do Orquestrador Humano)

- Único auditor da integração em lotes; pareceres anteriores em
  `.agents/reviews/` são referência válida — divergência exige
  justificativa com evidência.
- Auditoria em worktree própria e descartável:
  `D:\Github\Birthub-360-worktrees\audit-09-lote-N` (detached no SHA).
- Para tsc/vitest: cópia real de node_modules (nunca junction); fila
  `.agents/runs/VALIDACAO-NVME-FILA.md` (máx. 3 validações simultâneas).
  Variável de teste: `MEILI_MASTER_KEY=ci-test-meili-key`.
- Falha conhecida de ambiente Windows: `tests/unit/db/backup-encrypted-verify-crypto`
  (bash cai no WSL) → registrar como AMBIENTE, nunca como falha de código.
- Critérios mínimos: escopo = só branches liberadas; integridade do merge
  (refazer com `git merge-tree` e comparar); nada não conflitante perdido;
  nenhum teste do outro lado perdido; tsc 0; biome lint 0; format:check 0;
  testes das áreas do lote; gitleaks no range; PII; organizationId/tenancy;
  nenhum ID fabricado (P0-03); M-P0-07 e T2 preservados
  (`tests/unit/bootstrap/frontend.test.ts` 34/34,
  `src/lib/auth/cookie-security.ts` presente); propriedade de arquivos.
- Parecer por SHA exato em `.agents/reviews/09-parecer-LOTE-N-<sha7>-20261202.md`:
  APROVADO / APROVADO COM RESSALVAS / REPROVADO / BLOQUEADO.
  Atualizar somente o array `auditoria` em
  `C:\Users\Marcelo\Desktop\HOMOLOGACAO-BIRTHUB-360-20261130\status-data.js`.
- Proibido: corrigir código, commit em branches de lote, push, merge,
  deploy, reset, clean, prune, gc, force-push, remover locks ou
  worktrees alheias, imprimir segredos.
- Teste não executado = NÃO EXECUTADO. Ausência de evidência não é aprovação.

## Estado

- 2026-12-02 12:45 — Lock criado. Primeira missão recebida: auditoria da
  ANÁLISE do LOTE 3 (`.agents/handoffs/00-para-09-auditoria-analise-lote-3-20261202.md`).
  Aguardando demais `04-PROMPT-SILAS-AUDITORIA.txt` por lote.
