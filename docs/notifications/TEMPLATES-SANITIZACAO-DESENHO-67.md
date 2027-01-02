# Templates e sanitização de mensagens — desenho de adoção da passada final (Agente 67, Teca)

- Demanda: despacho via Astra 00 em 2026-12-13 (reserva desenhada 67 Teca
  templates/PII em `DEMANDAS-DESENHADAS.md`): desenho, branch
  `agente/67-templates-sanitizacao`, clone isolado, lock.
- Clone isolado: `birthub360-teca-templates-sanitizacao`, branch
  `agente/67-templates-sanitizacao`, lock: Teca 67 (único editor desta árvore;
  área `src/features/notifications/templates/**`, MATRIZ linha 99).
- Base conferida: `a3ae71310f151d315f12bf78cb2b85b02208706d` (merge PR #811).
- Fora de escopo (respeitado): código de produção, push/PR/merge/deploy,
  dado real, segredo. R$ 0, dados sintéticos.
- Prova sintética executada:
  `docs/notifications/provas/templates-sanitizacao-sintetica.mjs`
  (`node --experimental-transform-types --test`, **9/9** — §5). Importa os
  módulos reais da base; não é código de produção.
- Revisão/G4: Silas 09 no SHA exato se a fatia de implementação (§6) for
  autorizada (regra 007). Coordenação Squad 60: Aurora 60. LGPD: Íris 07.

## 1. Achado central: o sanitizador existe e é bom; falta a passada final no corpo

A entrega de 2026-11-24 (`.agents/handoffs/squad-60/67-para-00-*.md`) foi
parcialmente adotada: hoje as **variáveis** interpoladas na cadência passam
por `sanitizeFreeTextVariable`, mas o **corpo literal do template**
(`CadenceTouch.templateRef`, texto livre digitado pelo operador) nunca passa
pela varredura final. `sanitizeOutboundMessageBody()` e
`detectPiiCategories()` têm **zero callers de produção** na base — só uso
interno e testes. PII digitada direto no texto do template (CPF, e-mail,
telefone) sai no WhatsApp/e-mail e fica persistida em `Activity`,
`TimelineEvent` e no espelho Bitrix, em claro. Reproduzido na prova (§5,
caso 1) com os módulos reais.

Não é preciso motor novo: é **adoção** de função existente nos dois
dispatchers de cadência, com auditoria só por categorias. O desenho abaixo
fatia isso por dono, sem tocar código alheio nesta entrega.

## 2. Inventário do estado atual (arquivo:linha, base a3ae7131)

| Peça | Onde | Observação |
|---|---|---|
| Sanitizador canônico (67) | `src/features/notifications/templates/sanitizer.ts` (301 linhas) | Categorias: CPF, cartão (Luhn), token JWT/Bearer, dado clínico, e-mail, telefone BR (`:14-43`); normalização anti-fragmentação por tags/`{{ }}` (`:46-83`) |
| `detectPiiCategories` | `sanitizer.ts:167` | Auditoria LGPD-safe: retorna só categorias, nunca valores. **Sem caller de produção** |
| `sanitizeFreeTextVariable` | `sanitizer.ts:176` | Usada na cadência p/ variáveis (`CadenceDispatchers.ts:11,148-158`) |
| `sanitizeOutboundMessageBody` | `sanitizer.ts:209` | Passada final fail-closed, opção `stripHtml`. **Sem caller de produção** |
| `sanitizeWhatsAppTemplatePayload` | `sanitizer.ts:247` | Whitelist de variáveis + passada final; só testes (`tests/unit/features/voice-hub/onda3VoiceSquad60.test.ts`) |
| Renderizador de cadência | `src/services/cadence/templateRenderer.service.ts:20-75` | `{{var}}` + fallback `default:`, strict lança `TemplateRenderError`. Interpola `String(value)` cru — depende de quem chama sanitizar. `src/services/**` segue **fora da MATRIZ** (órfão de ownership desde 2026-11-24) |
| Dispatcher WhatsApp (44) | `CadenceDispatchers.ts:199-310` | Variáveis sanitizadas (`:148-158`); corpo = `rendered.content` + sufixo opt-out (`:231`) **sem passada final**; persiste corpo integral em Activity (`:262`), TimelineEvent (`:276`) e Bitrix (`:287-293`) |
| Dispatcher e-mail (44) | `CadenceDispatchers.ts:330-430` | Assunto = 1ª linha do render (`:313-325,366`), corpo + sufixo (`:370`); **assunto e corpo sem passada final**; persiste em Activity (`:382`) e Bitrix (`:407-413`) |
| Templates de jornada (44) | `src/features/cadence/domain/cadenceTemplates.ts` | Playbooks com `{{contact_name}}`/`{{company_name}}` — saudação legítima, não é PII a redigir |
| Renderizadores paralelos | `automation.engine.ts:71`, `telephonyService.ts:67`, `workflowRuntimeShared.ts:405` | Três `renderTemplate` crus (`String(value)`, sem sanitização); o de prompt LLM (`:420`) já trata variável como não confiável (wrap + guarda) — modelo a seguir, não duplicar |
| E-mail inbound (55) | `src/features/integrations/email/emailSanitizer.ts` | Sanitiza HTML de entrada (XSS/tracker); não é varredura de PII outbound — não confundir |
| Log de notificação (60) | `notification.service.ts:142` | Loga `input.title` em erro; título interpolado pode conter PII (achado de 2026-11-24, ainda aberto) |
| Testes existentes | `tests/unit/features/notifications/templates/sanitizer.test.ts` (19), `cadenceTemplateRendering.test.ts` (9), `templateRenderer-fallbacks.test.ts` (3) | Cobrem sanitizador e render; nenhum cobre PII literal no `templateRef` ponta a ponta |

## 3. Lacunas (confirmadas na base; prova em §5)

- **L1 — PII literal no `templateRef` vaza e persiste.** Variável é
  sanitizada, texto do operador não. Sai no canal e fica em Activity/
  Timeline/Bitrix em claro (réplica operacional sem minimização, B-13/§27).
- **L2 — Assunto de e-mail sem varredura.** É a 1ª linha do mesmo render;
  PII no assunto vaza igual e ainda vai para `TimelineEvent` (`:398`).
- **L3 — Auditoria cega.** Sem `detectPiiCategories` nos dispatchers, não há
  sinal de que um template carrega PII — nem contagem, nem alerta ao operador
  que escreveu o template. Logar o corpo para auditar seria o vazamento.
- **L4 — Renderizadores paralelos sem contrato.** Automações (76 Dex) e voz
  (`src/lib/voice-hub/**`, 60 Aurora) interpolam cru; cada um decide (ou
  não) sanitizar. Sem contrato
  único "quem renderiza para fora, passa pela passada final", a lacuna
  reaparece por canal novo.
- **L5 — Ownership órfão.** `src/services/cadence/**` fora da MATRIZ; quem
  pode alterar o renderizador (e responder por ele no G4) segue indefinido.

Fora de lacuna (não mexer): saudação com `contact_name`/`company_name` é
finalidade legítima do template; opt-out/consentimento já gateiam o envio
antes da renderização; e-mail inbound já tem sanitizador próprio.

## 4. Desenho proposto

### 4.1 Passada final nos dispatchers de cadência (fecha L1+L2+L3)

Em `renderCadenceTouchContent` (ou logo após, antes do sufixo de opt-out),
aplicar `sanitizeOutboundMessageBody(rendered.content)` e usar
`sanitizedBody` como conteúdo único para envio **e** persistência
(Activity/Timeline/Bitrix recebem o mesmo texto redigido que saiu — registro
honesto sem réplica em claro). Para e-mail, varrer assunto e corpo
separadamente após `splitSubjectAndBody` (assunto é texto puro; corpo
`stripHtml=false` só se um dia houver HTML de saída — hoje `sendEmail` é
texto, manter default fail-closed).

Se `redactedPiiCategories` não for vazio: `logger.warn` com
`{ organizationId, leadId, touchOrder, channel, redactedPiiCategories }` —
categorias, nunca valores nem corpo. O toque **não** é bloqueado (redigir e
enviar preserva a cadência; bloquear puniria o lead por erro do operador) —
decisão registrada para a Íris validar (§7).

### 4.2 Contrato único de renderização outbound (fecha L4)

Regra para a MATRIZ/contratos: todo caminho que compõe mensagem para fora
(cadência, automações, voz/TTS, WhatsApp direto) termina com
`sanitizeOutboundMessageBody` ou equivalente aprovado pelo 67, e loga só
categorias. Adoção por dono, em fatias separadas (§6) — sem big-bang:
automações e voz têm contextos próprios (TTS falado não persiste igual;
prompt LLM já tem guarda própria e fica fora).

### 4.3 Ownership do renderizador (fecha L5)

Formalizar `src/services/cadence/**` na MATRIZ sob 44 Lola (consumidor único
é a cadência) ou mover para `src/features/cadence/` em fatia própria.
Decisão da Astra/00 com a Lola; este desenho não move arquivo.

### 4.4 Log de título de notificação

`notification.service.ts:142`: logar `kind`/entidade em vez de `title`
(dono 60 Aurora). Fatia pequena, independente.

## 5. Prova sintética (executada, 9/9)

`docs/notifications/provas/templates-sanitizacao-sintetica.mjs` importa
`sanitizer.ts` e `templateRenderer.service.ts` reais da base e modela o
pipeline atual (variáveis sanitizadas + render strict, como
`CadenceDispatchers.ts:148-175`) × proposto (+ passada final):

1. **L1 reproduzida**: CPF/e-mail/telefone literais no template vazam no
   pipeline atual.
2. Proposto redige os três, preserva a saudação e reporta
   `['cpf','email','phone']` — só categorias.
3. PII dentro de variável já é redigida hoje (não regredir).
4. PII fragmentada por tags (`123.<b>456</b>.789-01`) é redigida.
5. Assunto de e-mail vaza hoje; passada final redige (L2).
6. Sem falso positivo: nº de pedido, período `2024-2025`, preço intactos.
7. URL de booking/reunião intacta.
8. `detectPiiCategories` não retorna valores (auditoria LGPD-safe).
9. Injeção de placeholder via variável neutralizada.

Limite declarado: a prova modela os dispatchers, não executa
`CadenceDispatchers.ts` (exige Prisma/fila). A fatia de implementação deve
adicionar teste no harness de cadência existente
(`cadenceTemplateRendering.test.ts`) com template contendo PII literal.

## 6. Fatias de implementação (por dono; nenhuma executada aqui)

| Fatia | Dono | Escopo | Aceite |
|---|---|---|---|
| F1 | 44 Lola (revisão 67) | Passada final WhatsApp+e-mail+assunto em `CadenceDispatchers.ts`, log só categorias | Teste novo: PII literal redigida no envio e na persistência; suíte cadência verde; G4 Silas |
| F2 | 00 Astra + 44 | Formalizar ownership `src/services/cadence/**` na MATRIZ | Linha na MATRIZ; sem mudança de código |
| F3 | 60 Aurora | Log sem `title` em `notification.service.ts:142` | Grep sem `title` no log de erro; teste se houver |
| F4 | donos de automações/voz (via Astra) | Avaliar passada final nos `renderTemplate` paralelos, canal a canal | Decisão registrada por canal; sem duplicar guarda de prompt LLM |

Ordem sugerida: F1 → F2 → F3 → F4. F1 é a única que fecha vazamento vivo.

## 7. Decisões que voltam (não decididas aqui)

- **Íris 07**: redigir-e-enviar × bloquear toque quando há PII literal;
  base legal da persistência do corpo redigido em Activity/Timeline/Bitrix;
  retenção dessa réplica (com Olavo 15).
- **Astra 00**: despacho de F1 à Lola e ownership F2; se F4 entra na fila
  agora ou fica como contrato registrado.
- **Marcelo**: nenhuma decisão nova pedida por este desenho; implementação
  segue regra 007 (G4 Silas + CI verde no head exato) quando despachada.

## 8. Gates desta entrega

- Prova sintética: **executada, 9/9** (§5).
- `tsc`/lint/`test:unit`: **NÃO EXECUTADOS** — clone sem `node_modules`,
  entrega é só desenho + prova `.mjs` fora de `src/`; nenhum código de
  produção alterado. Prova completa é o CI na fatia F1.
- Diff desta branch: este documento + prova sintética. Sem push/PR/merge.
