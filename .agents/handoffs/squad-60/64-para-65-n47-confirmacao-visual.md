De: 64 Tito
Para: 65 Lena
Onda: reposição 2027-01-02 (N47)
Status: aberto
Prioridade: alto
Bloqueador-ref: B-07
Sprint destino: próxima
Dono da resposta: 65 Lena
Dono do insumo: 64 Tito (entregue neste PR)
Base/HEAD e link de evidência: base main 784370d7de1bf0747b3c1feb7a0ad96d20a2bf3f; PR draft N47 (link no relatório §31 da missão)
Última ação comprovada: view-model + cartão + testes criados em commands/ (propriedade 64); harness local 20/20
Próximo passo e previsão: 65 montar o cartão nas páginas/ui do Voice Hub quando o call-site do router existir (wiring 60/22, handoff 64-para-60-voice-commands-wiring.md)

## Problema

N47: comando de voz só pode ser dado como feito com evidência na tela.
A decisão de estado e o cartão apresentacional estão prontos em
`src/features/voice-hub/commands/` (propriedade do 64), mas a montagem nas
superfícies visuais (`ui/`, `components/`, `pages/`, `store/`, `hooks/`) é
propriedade da 65 Lena — não editei fora do meu escopo (§15/§16).

## Arquivo(s) envolvido(s)

- `src/features/voice-hub/commands/confirmation-view.ts` (novo, 64)
- `src/features/voice-hub/commands/VoiceCommandConfirmationCard.tsx` (novo, 64)
- Superfície de montagem: a definir pela 65 (página/painel que recebe o
  resultado do router)

## Evidência

`deriveVoiceCommandConfirmationView(result)` só retorna `done`/`isDone`
com `execution.confirmed === true` E `execution.evidence.ref` exibível
(campo produzido pela correção C12 do processor, PR #1514). Sucesso sem
prova vira `unverified` (aviso); simulação e timeout têm estados próprios
rotulados. Testes em `commands/__tests__/confirmationView.test.ts` e
`VoiceCommandConfirmationCard.test.tsx`.

## Alteração necessária

Renderizar `<VoiceCommandConfirmationCard result={...} />` onde o resultado
do comando de voz for exibido, sem derivar sucesso de nenhum outro campo
(nunca ler só `status === 'executed'` ou `executed: true` — B-07).
Ajuste visual fino (tokens do design system, 33 Célia) é bem-vindo desde
que os estados/`data-state` e a linha de evidência sejam preservados.

## Teste esperado

Resultado com evidência mostra "Feito — execução comprovada" + prova;
resultado sem evidência/simulação/timeout nunca mostra check de sucesso.

## Contexto adicional

Dependência: `evidence` chega com o merge do PR #1514 (C12). Antes disso,
resultados reais caem honestamente em `unverified` — comportamento desejado,
não bug. Call-site de produção do router segue dependente de 60/22/CRM.
