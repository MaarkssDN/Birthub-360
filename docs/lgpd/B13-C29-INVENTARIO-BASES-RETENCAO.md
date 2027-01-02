# B-13 / C29 — Inventário, bases legais, retenção e expurgo (consolidação)

> **Agente:** 07 Íris (Privacidade e Governança LGPD) · **Apoio/handoff:** 08 Dora (direitos do titular)
> **Base auditada:** `main` `fa85e988db7702f329f3987a7a67deefcdea69fb` · **Data:** 02/01/2027
> ⚠️ **Não é parecer jurídico.** Itens ⚖️ são decisão do Marks/controlador com validação de
> advogado(a) de proteção de dados antes de cliente real. Nenhum prazo novo é criado aqui:
> prazos citados já existem no código/documentos ou estão marcados **A VALIDAR**.

## 1. Inventário — evidência do código (não só narrativa)

Fontes conferidas campo a campo nesta missão:

| Fonte | O que cobre | Limite comprovado |
|---|---|---|
| `docs/lgpd/INVENTARIO_CAMPOS_PII.md` (gerado por `scripts/lgpd/ropa-inventory.ts`) | 38 campos em 18 models (cifrados + anotados no schema) | **Incompleto**: só entra campo cifrado ou com marcador em comentário |
| `prisma/schema.prisma` (167 models) | Varredura C29 por nome de campo pessoal (email/phone/whatsapp/cpf/cnpj/name/birth/ip/userAgent/password/token/secret/address…) | 124 campos “PII-like”; só 19 estão no inventário gerado |
| `docs/lgpd/INVENTARIO_TRATAMENTO_ROPA.md` | 6 categorias de titular, finalidade, base, retenção | Declarado “HOMOLOGADO” sem evidência de validação jurídica ⚖️ |
| `docs/lgpd/inventario-dados.md` | 16 linhas campo a campo | Declara “100% CONFORME — zero campos sem base” — **contradito** pela varredura acima |
| `docs/lgpd-base-legal.md` | 4 categorias + consentimento + gate ROPA | Idem |
| `docs/lgpd/MATRIZ_RETENCAO.md` (08 Dora) | Retenção por tabela, com/sem rotina | Honesta: vários prazos **SEM PROPOSTA — decisão do controlador** |

### Campos pessoais reais fora do inventário gerado (amostra verificada no schema)

- **Titular comercial:** `Contact.name`, `Contact.birthDate`, blind indexes
  (`emailIndex`, `emailDomainIndex`, `phoneIndex`, `phoneLast8/9Index`,
  `whatsappIndex`, `whatsappLast8/9Index` — pseudônimos determinísticos, LGPD art. 12),
  `Company.phones/emails/address/cnpj`, `Prospect.cnpj`.
- **Mensagens:** `WhatsAppMessage.phoneE164` (texto claro), `EmailMessage.fromEmail/toEmail/subject/body`,
  `MultichannelCadenceEnrollment.contactEmail/contactPhone`, `Note.content`, `Lead.title/customFields/qualification/tags`.
- **Supressão/opt-out:** `OptOutRecord.email/phoneE164`, `DncList.phone`, `CallSuppression.phoneE164`
  (texto claro, sem prazo declarado — ver §3).
- **Usuário/operador:** `User.name/email/passwordHash/image`, `Session.token/ipAddress/userAgent`,
  `Account.password`, `AuditLog.ipAddress/details`, `SwarmAuditLog.ipAddress/userAgent/parameters`,
  `AutomationVersion.editedByEmail`, `BugReport.userEmail`, `PushDeviceToken.tokenEncrypted`.
- **Assinatura:** `CrmDocumentSignatureRequest.signerName/signerEmail/rawWebhookPayload`.
- **Texto livre/Json (risco de dado sensível acidental):** `Lead.customFields`,
  `Contact.customFields/observations`, `AILog` entrada/saída, payloads de sync
  (`BitrixSyncLog`, `ExternalCrmSyncLog`), `AgentMemory.messages`.

**Correção de governança:** a frase “100% conforme” de `inventario-dados.md` não se sustenta.
O inventário só fecha quando `ropa-inventory.ts` também detectar campo pessoal por nome/tipo
(allowlist revisada pela 07) ou o schema anotar todos os campos acima — handoff §5.

## 2. Bases legais e finalidades (proposta consolidada — ⚖️ validar)

| Categoria | Finalidade | Base proposta (LGPD) | Papel |
|---|---|---|---|
| Leads/contatos do cliente (CRM conectado) | Acompanhamento comercial do cliente | Base do **cliente-controlador**; tratamos sob instrução (DPA) | Operador |
| Prospecção B2B própria | Qualificação comercial | Legítimo interesse (art. 7º, IX) ⚖️ com teste de balanceamento e opt-out | Controlador |
| Landing/demo | Agendar demonstração pedida | Consentimento (art. 7º, I), prova versionada | Controlador |
| Usuários da plataforma | Conta, autenticação, RBAC | Execução de contrato (V); logs de segurança: obrigação legal/legítimo interesse ⚖️ | Controlador |
| Voz/transcrição | Coaching, registro, sumarização | Consentimento pré-chamada (I) ⚖️; dado de voz pode ser sensível (art. 11) ⚖️ | Controlador/operador conforme fluxo ⚖️ |
| Assinatura de propostas | Formalização contratual | Execução de contrato (V); guarda 5 anos ⚖️ | Controlador |
| DSR (direitos do titular) | Atender art. 18/19 | Obrigação legal (II); prova art. 8º §2º/art. 16, I | Controlador |
| Billing/fiscal | Cobrança e tributos | Contrato (V) + obrigação legal (II), prazo ⚖️ contador/advogado | Controlador |
| IA externa com PII | Copiloto/resumo | Só com autorização por organização (fail-closed, `guardrails.service.ts`) + minimização ⚖️ | — |

Proibições registradas: usar dado do cliente para treino de IA, benchmark, demo ou marketing
próprio sem base e contrato novos; demo só com dado sintético.

## 3. Retenção e expurgo — estado real

**Com rotina agendada (evidência em `src/bootstrap/workers.ts`):** lead desqualificado 90d →
anonimização; lead de landing 90d sem avanço → anonimização; `AgentMemory` 90d;
`BitrixExtractionRun` 45d; checkpoints 30d; `DomainEventOutbox` 30/90d; `CallLog` (scheduler voice-hub).

**Existe mas NÃO agendado:** `executeRetentionPurge` (`AILog` 90d, sync logs 60d) — só o próprio
arquivo e testes o referenciam; agendamento é do 23 Pina/`worker.ts` (handoff já aberto da 08).
Linhas `AILog` com `organizationId` nulo ficam fora do ciclo — decisão aberta ⚖️.

**Sem rotina/prazo (decisão do controlador ⚖️, detalhe na MATRIZ_RETENCAO §3–4):**
`AuditLog` (append-only; ROPA cita 6 meses Marco Civil, sem expurgo), `SwarmAuditLog`,
`Session`/`Verification` expiradas, `Contact` inativo (ROPA: ciclo + 12 meses, sem rotina),
corpo de `WhatsAppMessage`/`EmailMessage`, `ConversationSignal`/`TimelineEvent`,
`CopilotoTranscriptSegment`, `DataSubjectRequest` pós-prazo de prova, e
`OptOutRecord`/`DncList`/`CallSuppression` (supressão precisa durar, mas em texto claro e
sem prazo/hash é excesso — avaliar guardar só HMAC ⚖️).

**Conflito aberto ⚖️:** gravação de voz — ROPA 90 dias × `inventario-dados.md`/código 7 anos.
Nenhum agente escolhe; Marks/controlador decide e os três alinham.

## 4. Correção de código desta missão (expurgo do titular)

`eraseDataSubject()` (`src/shared/services/dataSubjectErasure.service.ts`) anonimizava o
contato mas **deixava os 8 blind indexes** e `role/department/source/seniority/emailStatus`,
só apagava `WhatsAppMessage.body` (mantinha `phoneE164` em texto claro e mensagens ligadas
só ao lead) e não tocava `EmailMessage`, `Note`, `Lead.title/customFields/qualification/tags`
nem `MultichannelCadenceEnrollment.contactEmail/contactPhone`. Ou seja: “anonimizado”
continuava religável ao titular. Correção aplicada neste PR, inclusive para titulares já
anonimizados (update sempre roda), com contadores `emailMessagesMasked`/`notesRedacted`
na auditoria sem PII. Testes unitários atualizados
(`dataSubjectErasureCascade.test.ts`, `erasure-transaction-rollback.test.ts`).

**Não corrigido aqui (handoff §5):** `Attachment` (arquivo do titular no storage),
`CallLog.contactName` (sem vínculo contactId/leadId — não dá para atribuir com segurança),
`CrmDocumentSignatureRequest` (guarda contratual ⚖️), filas/DLQ, backups e índices de
busca/vetores — expurgo precisa cobrir essas camadas com prova (08 Dora + 15 Olavo).

## 5. Handoffs e decisões

| Para | Pedido |
|---|---|
| 08 Dora | Revisar §4; cobrir Attachment/CallLog/filas/backup no expurgo; testar DSR ponta a ponta (prazo art. 19) |
| 23 Pina / 00 Astra | Agendar `executeRetentionPurge` (handoff existente da 08) |
| 07 Íris (próxima) | Estender `ropa-inventory.ts` p/ detectar campo pessoal fora de anotação/cifra e regenerar inventário |
| 13 Nilo | Evidência RLS/acesso cruzado (B-10) — sem isso, expurgo por tenant não é prova |
| 09 Silas | Gate §40 deste PR/HEAD exato |
| ⚖️ Marks | Validar bases/papéis/DPA/DPO/RIPD/transferência internacional; decidir prazos §3 e conflito de voz; nomear encarregado e canal público |

**Estado (§13): EM VALIDAÇÃO.** B-13 não fecha com este PR sozinho: fecha quando inventário
cobrir o schema, retenções sem prazo forem decididas ⚖️ e agendadas, expurgo cobrir todas as
camadas com teste, e o 09 Silas aprovar.
