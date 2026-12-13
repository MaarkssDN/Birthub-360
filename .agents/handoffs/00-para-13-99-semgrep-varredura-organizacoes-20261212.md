De: 00 (Astra)
Para: 13 (Nilo), com ciência do 99 (Vito)
Onda: —
Status: aberto
Prioridade: alto
Bloqueador-ref: B-10
Sprint destino: atual

## Problema
`Security - Semgrep` vermelho na main em 29ee6a47: `birthub.no-bypass-rls-outside-allowlist` acusa a
descoberta de tenants em `autoAnonymizeDisqualified.worker.ts` (PR #783). O #798 falha pela mesma
regra e #779/#781 têm a mesma forma.

## Arquivo(s) envolvido(s)
`.semgrep.yml`, `tests/semgrep/no-bypass-rls-outside-allowlist.ts`,
`docs/security/SEMGREP_PRC_PLANO_CORRECAO.md`. Arquivos do 99; editados pelo 00 a pedido do Marcelo.

## Evidência
Run 49015990065 da main: 1 finding bloqueante no worker acima.

## Alteração necessária
Revisar a exceção nomeada. O plano previa helper governado ou supressão pontual; optou-se por
exceção estrutural na regra (`pattern-not` mais condição ancorada sobre o argumento do `findMany`), para não
exigir SHA novo dos PRs já aprovados. A versão com `pattern-not-regex` (9768c928) foi reprovada pelo 09.

## Teste esperado
Passo "Testes das regras próprias" verde no CI do PR.

## Contexto adicional
O #800 (99) edita um comentário da mesma regra.
