# Contrato F1 — wiring da passada final na cadência (67 Teca → 44 Lola)

- Pré-condições prontas: `prepareOutboundMessage()` em
  `src/features/notifications/templates/sanitizer.ts` (commit `8faa26360`,
  G4 Silas APROVADO COM RESSALVAS), desenho `2539abdf2`, delta `ed6ee2828`.
- Corpus de preparação: `provas/corpus-anonimizado-sintetico.mjs` — 25 casos
  rotulados (10 limpos, 13 com PII, 2 bloqueio placeholder + clínicos),
  **FP=0, FN=0** no sintético. Não substitui o corpus real anonimizado
  (gate Silas R2, revisão Íris 07) antes de produção.
- Escopo F1 (dono 44): só `CadenceDispatchers.ts` + testes de cadência.
  Sem schema, sem migration, sem tocar sanitizer (lock 67).

## 1. Onde chamar (arquivo:linha na base a3ae7131)

`src/features/cadence/infra/dispatchers/CadenceDispatchers.ts`:

1. WhatsApp: após `renderCadenceTouchContent` (`:225-228`) e **antes** de
   montar `messageBody` com o sufixo de opt-out (`:231`). Opt-out já foi
   consultado antes (`:207-223`) — manter essa ordem (ressalva Silas).
2. E-mail: após `splitSubjectAndBody` (`:366`), aplicar separadamente em
   `subject` e `renderedBody`, antes do sufixo (`:370`) e do `sendEmail`.
3. O corpo aprovado (`decision.body`) é o **único** texto para envio e
   persistência: `sendWhatsAppMessage`/`sendEmail`, `Activity.observations`
   (`:262`/`:382`), `TimelineEvent.description` (`:276`/`:398`) e
   `syncActivityToBitrix` (`:287`/`:407`) recebem o mesmo texto redigido.

## 2. Tratamento da decisão

```ts
import { prepareOutboundMessage } from '../../../notifications/templates/sanitizer.js';

const decision = prepareOutboundMessage(rendered.content);
if (decision.action === 'block') {
  logger.warn(
    { organizationId: run.organizationId, leadId: run.leadId, touchOrder: touch.order,
      channel: 'whatsapp', reason: decision.reason,
      redactedPiiCategories: decision.redactedPiiCategories },
    'Toque de cadência bloqueado pela sanitização de template.',
  );
  return { result: 'failed' as const,
           error: `[TEMPLATE_PII_BLOQUEADO] ${decision.reason}` };
}
if (decision.redactedPiiCategories.length > 0) {
  logger.warn(
    { organizationId: run.organizationId, leadId: run.leadId, touchOrder: touch.order,
      channel: 'whatsapp', redactedPiiCategories: decision.redactedPiiCategories },
    'PII literal redigida no template de cadência.',
  );
}
const messageBody = `${decision.body}${WHATSAPP_OPTOUT_SUFFIX}`;
```

Regras que não podem quebrar:
- Log **só categorias** — nunca corpo, nunca valor, nunca `templateRef`.
- Bloqueio não envia, não persiste corpo, não espelha no Bitrix.
- Sufixo de opt-out entra depois da decisão (não é varrido nem redigido).
- E-mail: se assunto **ou** corpo bloquear, o toque inteiro bloqueia.

## 3. Aceite da F1 (testes no harness de cadência)

Adicionar a `src/features/cadence/__tests__/cadenceTemplateRendering.test.ts`
(ou arquivo irmão do dispatcher):

1. Template com CPF literal → enviado redigido; Activity/Timeline/Bitrix
   recebem o mesmo texto redigido (mock das portas, assert no payload).
2. Template com `prontuario:` → toque `failed` `[TEMPLATE_PII_BLOQUEADO]`,
   nenhum envio, nenhuma persistência de corpo.
3. Assunto de e-mail com PII → assunto redigido; corpo limpo intacto.
4. Template limpo com `{{contact_name}}` → comportamento atual inalterado
   (saudação preservada, sufixo de opt-out presente).
5. Log de redação contém categorias e **não** contém o valor redigido.

Gates: suíte de cadência + `tsc` + lint no CI (head exato), G4 Silas no SHA
da F1, merge pela regra 007. Corpus real anonimizado (Íris 07) antes de
ligar em produção — o sintético deste pacote é só o molde (FP/FN por
categoria, mesmos rótulos).

## 4. Limitações conhecidas (não são cobertura da F1)

Provadas no corpus e registradas para a Íris 07 decidir se viram categoria:
**CNPJ** (`12.345.678/0001-90`), **CEP** e **saúde sem rótulo** não são
detectados hoje. CNPJ de empresa é frequentemente dado público/comercial —
redigir por padrão pode quebrar template legítimo de proposta; decisão de
produto/LGPD, não do sanitizer. Se aprovadas, entram como categorias novas
no lock 67 com corpus atualizado antes do wiring.
