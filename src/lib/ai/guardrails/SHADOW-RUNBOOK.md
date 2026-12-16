# Runbook — shadow corrido de 7 dias e parecer do piloto

Sequência aprovada pelo Marcelo (2026-12-13): shadow diário satisfatório
por 7 dias corridos + CI verde no head exato, piloto isolado sintético,
parecer até 7 dias após os gates, produção só com decisão dele. R$ 0.

## Estado

- Livro: `SHADOW-LEDGER.json`, dia 1 registrado em 2026-12-13 (1/7).
- Código observado: SHA registrado no livro; não trocar no meio da
  sequência — troca reinicia a contagem (`appendShadowLedgerEntry`
  rejeita e `assessShadowLedger` quebra a sequência).
- Minuta: `PARECER-MINUTA.md`, regenerada a cada dia a partir do livro;
  teste de igualdade impede divergência silenciosa.

## Cada dia (2 a 7), um por dia corrido

1. Rodar o dia sintético com a seed da data (`runShadowDay(AAAAMMDD)`)
   no código do `codeSha` do livro.
2. Acrescentar a entrada com `appendShadowLedgerEntry` (data de hoje,
   mesmo SHA); duplicidade, ordem e troca de SHA são rejeitados.
3. Atualizar `assessment` com `assessShadowLedger` e regenerar
   `PARECER-MINUTA.md` com `renderParecerDraft`.
4. Rodar os testes do escopo (`pii-shadow-ledger`, `pii-parecer-draft`,
   `pii-shadow-daily`, `pii-enforce-pilot`) e registrar o resultado.
5. Commit local do dia, `markreadyforaudit` na missão 62 e recibo à
   Astra. Sem push por conta própria: publicação é via Tess (regra 007).
6. Dia não satisfatório não se apaga: fica no livro, quebra a sequência
   e a contagem recomeça no dia seguinte satisfatório.

## CI verde

Quando a Tess publicar e o CI ficar verde no head exato, registrar a
data em `ciGreenOn` no livro (só com o head conferido, skipped não é
verde). Sem essa data o prazo do parecer não começa.

## Fechamento

Com 7/7 dias e `ciGreenOn` registrado, a minuta vira PRONTO PARA
PARECER com prazo de 7 dias após o último gate. O parecer é do Silas
(G4) e a decisão de produção/enforce real é do Marcelo — a minuta não
aprova nada.

## Critério único

O dia satisfatório é definido por `meetsShadowCriteria`
(`pii-shadow-daily.ts`), usado pelo relatório do dia, pelo append e pela
avaliação do livro. Limiar não se duplica em outro módulo: mudar critério
exige nova decisão registrada, não edição silenciosa.

Os limiares estão cobertos em teste nos valores exatos e acima.

Dia 2 do shadow somente em 14/12/2026.

Sem dado real no shadow sintético.

Kill switch segue ligado.

G4 do Silas no SHA exato.

Parecer até 7 dias após os gates.

Divergência do dia soma os documentos.

Seed do dia registrada no livro.

Handoff: aguardar dia 2 em 14/12/2026.
