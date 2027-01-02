-- Item 34b PR1/M1 (Pietro 11 schema, Vera 12 migrations, Nera 96 auth) — índice cego de
-- sessão, fase 1 de 2. Desenho: ITEM34B-PIETRO-DESENHO.md §5.
--
-- ADITIVA e DDL PURO: só ADD COLUMN nullable + CREATE UNIQUE INDEX. Sem DML, sem backfill,
-- sem guard BYPASSRLS (guard é só onde há DML/preflight — M2). Código antigo nem percebe a
-- coluna; código novo (Deploy A, mesmo PR) escreve tokenHash + token cifrado e lê com
-- fallback legado contado durante a janela de backfill (≤7 dias, sessões preservadas).
--
-- M2 (PR/deploy SEPARADO, após janela cumprida — inegociável, Vera): preflight guardado
-- (BYPASSRLS, NULL vivos×expirados, token fora de enc:v1:% aborta) + SET NOT NULL +
-- drop do unique de token, atômicos. Nunca aplicar M1+M2 juntas: fecharia a janela antes
-- do backfill.
--
-- Índice comum (não CONCURRENTLY): tabela session é limitada por sessões vivas; limiar do
-- desenho é ~1M linhas/~500MB medidos antes do deploy — acima disso, runbook de índice
-- concorrente manual fora do migrate deploy. Produção segue NO-GO nesta etapa.
--
-- ROLLBACK (manual, aditivo): DROP INDEX IF EXISTS "session_tokenHash_key";
-- ALTER TABLE "session" DROP COLUMN IF EXISTS "tokenHash"; e remover tokenHash do schema.
-- Nenhum dado é perdido; sessões criadas no formato novo caem se o código voltar junto
-- (declarado no desenho §5).

ALTER TABLE "session" ADD COLUMN "tokenHash" TEXT;

CREATE UNIQUE INDEX "session_tokenHash_key" ON "session"("tokenHash");
