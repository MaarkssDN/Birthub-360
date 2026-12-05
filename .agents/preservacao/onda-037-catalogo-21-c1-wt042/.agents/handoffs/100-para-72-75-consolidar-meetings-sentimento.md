- De: 100-Catarina (sessão secundária ONDA-034)
- Para: 72-Ada (tools IA) / 75-Yara (resumo e sentimento)
- Onda: ONDA-034
- Status: aberto
- Prioridade: alto

## Problema

`universalMeetingsTool` (`src/features/intelligence/tools/universalMeetingsTool.ts`)
mantém caminho direto de criação de evento Google Calendar **duplicado** do serviço
canônico (ONDA-024 C-10; reverificado 2026-11-29 — POST direto em
`calendar/v3/.../events?conferenceDataVersion=1` com `accessToken` cru nas linhas
~217-258, sem refresh token, sem poll de Meet, sem `sendUpdates`). O caminho canônico
`GoogleCalendarService.createCalendarEvent` (`src/features/integrations/google/google.service.ts:332-472`)
já faz tudo isso corretamente (conferenceData + poll Meet). Risco: dois caminhos de
escrita em calendário com semânticas divergentes.

Adicionalmente (ONDA-014 T05): `MeetingSynthesisService.ts:76-88` fabrica resumo e
sentimento em erro de LLM (viola `src/lib/ai/AGENTS.md`), existem 3 classificadores de
sentimento divergentes, e `src/lib/ai/nlp/sentiment.ts` é código morto.

## Arquivo(s) envolvido(s)

- `src/features/intelligence/tools/universalMeetingsTool.ts` (dono: Squad 70)
- `src/features/integrations/google/google.service.ts` (canônico — Squad 50/57)
- `MeetingSynthesisService.ts` + classificadores de sentimento (Squad 70/75)
- `src/lib/ai/nlp/sentiment.ts` (morto)

## Alteração necessária

1. Substituir o POST direto em `universalMeetingsTool` por chamada a
   `GoogleCalendarService.createCalendarEvent` (via DI/container já existente em
   `shared/di/setup.ts:239`). Manter o contrato da tool.
2. MeetingSynthesisService: remover fallback fabricado — em erro de LLM, propagar erro
   ou marcar `synthesisStatus: 'failed'` explicitamente, nunca inventar resumo/sentimento.
3. Consolidar os 3 classificadores de sentimento em um só (decisão de design com 75-Yara)
   e classificar `nlp/sentiment.ts` (remover se de fato sem callers).

## Teste esperado

- Teste da tool: criação de evento via tool produz Meet link real via service canônico
  (mock do service, não do fetch HTTP direto).
- Teste MeetingSynthesis: erro de LLM → nenhum resumo fabricado persistido.

## Contexto adicional

- Mapas: `32-ONDAS-DE-EXECUCAO/ONDA-024/MAPA-COMPONENTES-ORFAOS.md` (C-10, C-11);
  `32-ONDAS-DE-EXECUCAO/ONDA-014/RELATORIOS/ONDA-014-T05-sentimento.md`.
- Classes no inventário ONDA-034: CONSOLIDAR (C-10) + CORRIGIR (síntese/sentimento).

## Resolução
(Preenchido pelo destinatário.)
