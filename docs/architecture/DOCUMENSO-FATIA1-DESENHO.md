# Documenso fatia 1 — desenho (Agente 42 Lívia)

2026-12-13. Despacho da Agente 00: fatia 1, branch `agente/42-documenso-fatia1`, clone
isolado, sem Papermark, R$ 0, dados sintéticos. Base documental: inventário
`42-documenso-papermark-inventario.md` (clone texto puro `1370a4e9`) e pré-condição
`40-documenso-precondicao.md` (decisão do Marcelo 2026-12-11 12:13: assinatura simples,
R$ 0, certificado autoassinado como selo + trilha + cláusula de admissão; ICP-Brasil/
Enterprise fora, caso a caso). Base: main `a3ae7131` no clone isolado
`birthub360-livia-documenso`, branch `agente/42-documenso-fatia1`. Inventário
reconfirmado nesse SHA em 2026-12-13: Documenso/Papermark ausentes de `src/`,
`package.json` e compose; mock da Trilha A em
`proposalAutomation.service.ts:190` (`simulated: true`); stub gov.br em
`GovBrSignatureProviderPort.ts:19`; `CrmDocumentSignatureRequest` em
`prisma/schema.prisma:3892`. O clone passou por verificação de risco do ambiente e o
processamento foi aprovado expressamente pelo Marcelo em 2026-12-13. Desenho apenas:
nenhum código alterado, nada instalado, gates de código NÃO EXECUTADOS, sem push/PR/merge
nesta entrega local.

## Objetivo da fatia 1

Trocar a borda stub da Trilha B (CRM360/cadence) por um adapter Documenso real, atrás de
flag desligada por padrão, provado só com dados sintéticos: proposta → envelope →
assinatura → webhook de status → fechamento do deal. Fora da fatia: Papermark, data
room, analytics por página, certificado ICP-Brasil, produção.

## O que já existe e será reaproveitado (inventário, base 1370a4e9)

- Domínio puro `src/shared/domain/signature.ts`: status
  `created/sent/viewed/signed/declined/expired/cancelled`, transições válidas, terminais
  irreversíveis, `provider` texto livre.
- `applySignatureStatusUpdate` idempotente e seguro fora de ordem; `signed` com lead
  fecha o negócio (`signature_completed`).
- Persistência `CrmDocumentSignatureRequest` + repositório Prisma com RLS por tenant,
  `evidenceRef` e `rawWebhookPayload`.
- Webhook interno `/api/webhooks/signature`: HMAC sobre corpo cru, fail-closed sem
  segredo, replay guard. A fatia traduz o webhook do Documenso para esse formato interno
  em vez de criar um segundo caminho de aplicação de status.
- UI honesta em `PropostaDetail.tsx` (aviso de provedor inativo) — o aviso muda conforme
  a flag, nunca promete envio que não aconteceu.

## Desenho

### 1. Serviço Documenso isolado

- Container próprio + banco próprio, imagem fixada por digest na tag escolhida; licença
  reconferida na tag exata (§15): AGPL sem `packages/ee`, nenhum código AGPL copiado para
  o repo Birthub — integração só via API/webhook.
- Certificado `.p12` autoassinado gerado fora do container, montado read-only, passphrase
  via segredo do ambiente (nunca no repo). Prova de prontidão: endpoint de status do
  certificado do próprio Documenso respondendo OK no ambiente sintético.
- SMTP: reusar `SMTP_*` já previstos; se não houver provedor configurado, bloqueio
  declarado ao 00 — sem contratar serviço (R$ 0).
- Rede: só o backend Birthub fala com a API; webhook de retorno entra pela rota interna
  existente. Sem exposição pública nova além da página de assinatura do próprio
  Documenso quando houver ambiente aprovado.

### 2. PDF real do documento (pré-requisito, hoje inexistente)

O port atual não carrega conteúdo e não há geração de PDF real no repo. Decisão de
desenho da fatia 1, a validar com a Elisa 58:

- Opção recomendada: gerar o PDF no Birthub a partir do `CrmCommercialDocument`
  (snapshot versionado já existe) com biblioteca já presente ou aprovada no §15, hash
  SHA-256 gravado junto à solicitação; o envelope recebe exatamente esse PDF.
- Alternativa: template no Documenso preenchido via API — acopla layout ao serviço e
  dificulta versionar o conteúdo assinado; só se a geração local se mostrar inviável.
- A Trilha A mock/órfã (`proposalAutomation.service.ts`, PDF mock) é aposentada no mesmo
  lote ou em lote imediatamente seguinte, com G4 — nunca dois caminhos de "assinatura".

### 3. Adapter e port estendido

- Novo adapter `DocumensoSignatureProviderPort` implementando um port estendido que
  recebe, além do draft atual: título, PDF (bytes ou referência ao storage), hash,
  destinatário (nome/e-mail), prazo de expiração e URL de retorno. Nomes exatos de
  endpoints/campos da API do Documenso: **NÃO VERIFICADOS** neste desenho — confirmar na
  documentação da tag fixada antes de codar, sem inventar contrato.
- Provider gravado como `'documenso'` no registro existente; `providerRequestId` é o id
  do envelope/documento no Documenso.
- Seleção de provedor por flag de ambiente, padrão desligado/stub atual; ligar a flag é
  decisão separada (kill switch nasce ligado). Destino do stub gov.br (aposentar × manter
  atrás de flag): decisão do 00/58, não presumida aqui.
- Erros do provedor: solicitação fica `created` com erro registrado e visível na UI;
  nunca marcar `sent` sem confirmação do Documenso. Retry manual, sem reenvio automático
  que duplique envelope (idempotência pela chave da solicitação).

### 4. Webhook e mapeamento de status

- Rota tradutora recebe o evento do Documenso, valida autenticidade pelo mecanismo da
  tag fixada (segredo/HMAC — confirmar na doc da tag), traduz para
  `{provider:'documenso', providerRequestId, status, evidenceRef}` e entrega ao fluxo
  interno existente (HMAC interno, replay guard, transições).
- Mapeamento alvo: enviado→`sent`, visualizado→`viewed`, assinado/concluído→`signed`,
  recusado→`declined`, expirado→`expired`, cancelado→`cancelled`. Nomes de eventos do
  Documenso a confirmar na tag; evento desconhecido é registrado e ignorado, nunca
  aplicado por aproximação.
- `evidenceRef`: referência à trilha/certificado devolvida pelo Documenso; payload bruto
  preservado em `rawWebhookPayload` como hoje.
- Página de verificação (hash + trilha) e cláusula de admissão nos modelos de
  proposta/contrato entram na fatia como mitigação do aviso do Adobe, aprovada junto à
  Opção A. Texto jurídico da cláusula: validar com o Marcelo/00, não inventar redação
  final aqui.

### 5. Tenancy, LGPD e dados sintéticos

- Toda solicitação nasce escopada por `organizationId`; webhook resolve o tenant pelo
  registro, nunca por valor solto do payload (padrão atual).
- Documentos com dados pessoais de signatários: retenção e acesso seguem a política do
  documento comercial; trilha de auditoria preservada. Revisão da Íris 07 antes de
  qualquer dado real.
- Fatia 1 só com dados sintéticos (empresa, contato e proposta fictícios), ambiente
  local/loopback, R$ 0.

## Fatias de implementação sugeridas

1. **1a — port + adapter + testes unitários** com provedor falso (sem serviço no ar):
   contrato, mapeamento de status, erros, idempotência.
2. **1b — PDF real + envio sintético** contra Documenso local isolado: envelope criado,
   assinatura concluída por signatário sintético, webhook traduzido, deal fechado.
3. **1c — UI/cláusula/verificação**: aviso por flag, status real na proposta, página de
   verificação, aposentadoria da Trilha A mock.

Cada fatia: uma frente por árvore, branch `agente/42-documenso-fatia1` (ou sub-branches
nomeadas pelo 00), typecheck/lint/build/testes afetados no SHA exato, G4 independente do
Silas; publicação em PR rascunho pela regra vigente (CI verde + G4), merge só com ordem
expressa do Marcelo. Produção NO-GO sem ordem expressa e G7.

## Critérios de aceite da fatia 1

- Envelope sintético criado e assinado de ponta a ponta no ambiente local, com status
  refletido no CRM e fechamento do deal apenas via webhook válido.
- Reentrega e evento fora de ordem não revertem estado terminal (teste).
- Flag desligada = comportamento atual intacto, UI sem promessa falsa.
- Nenhum segredo, certificado ou dado real no repo; nenhum código AGPL copiado.
- Gates verdes no SHA exato + G4 do Silas antes de qualquer publicação.

## Decisões e bloqueios

- Clone aprovado pelo Marcelo em 2026-12-13; desenho commitado localmente na branch
  `agente/42-documenso-fatia1` sobre `a3ae7131`, aguardando G4 do Silas e despacho da
  fatia 1a pela Agente 00. Publicação só pela regra vigente (CI verde + G4, via Tess).
- Com a Elisa 58: geração local de PDF (recomendada) × template no Documenso; destino do
  stub gov.br.
- Nenhuma decisão de gasto: R$ 0 mantido; certificado/Enterprise seguem fora.

## Fatia 1b + ressalvas R1/R2 (2026-12-13, Agente 42)

- **Transporte HTTP** (`HttpDocumensoTransport`): `POST /envelope/create` multipart +
  `POST /envelope/distribute`, `externalId` = `signatureRequestId`, header
  `Authorization: <token>` — conferidos na documentação oficial do Documenso
  (docs.documenso.com, Common Workflows/API v2, lidos em 2026-12-13). Webhook real
  `{event, payload:{id, externalId}}` com eventos `DOCUMENT_SENT/OPENED/SIGNED/
  COMPLETED/REJECTED` e `RECIPIENT_EXPIRED` mapeados; `DOCUMENT_CREATED` não mapeia.
  Paridade com a tag/imagem self-hosted fixada (§15) segue NÃO confirmada contra
  serviço real; flag nasce desligada.
- **R1 (validade jurídica)** virou trava de código: envelope exige `useCase` declarado
  e `legalReviewAcknowledged: true`. Isso não é parecer jurídico nem autoriza ofertar;
  a confirmação por caso de uso continua sendo decisão humana prévia.
- **R2 (retenção)** virou trava de código: envelope exige `retentionDays` inteiro
  positivo e explícito, sem padrão presumido. O prazo em si continua a definir com
  Dora/Íris; nenhum valor foi fixado nesta fatia.
- Sem Papermark, sem ICP-Brasil/Enterprise/TSP, R$ 0, dados sintéticos nos testes.
