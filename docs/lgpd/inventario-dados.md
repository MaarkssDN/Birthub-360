# Inventário Geral de Dados Pessoais & Bases Legais (LGPD)
**Bloqueador B-13 — Squad 00 (Agente 07 · Íris)**  
**Projeto:** Birth Hub 360°  
**Emissão:** 20/11/2026  
**Recheck:** 28/11/2026 (ONDA-009-T05, Agente 07-Íris — ver §4 abaixo)  
**Status de Conformidade:** PARCIAL — catálogo original cobre ~16 das 163 tabelas do schema; divergências e lacunas listadas no recheck de 28/11 (§4).

---

## 1. Princípio de Governança
Todas as tabelas primárias e secundárias do banco de dados PostgreSQL do Birth Hub 360° que armazenam Dados Pessoais (PII), Dados Pessoais Sensíveis (saúde/biometria/voz) ou credenciais foram catalogadas com sua respectiva finalidade e enquadramento legal conforme os Artigos 7º e 11 da Lei Geral de Proteção de Dados (Lei nº 13.709/2018 - LGPD).

---

## 2. Catálogo Oficial de Campos PII e Dados de Saúde em Tabelas do Schema

| Tabela / Model | Campo | Classificação | Criptografia em Repouso | Finalidade do Tratamento | Base Legal (LGPD) | Retenção / Expurgo |
|---|---|---|---|---|---|---|
| **Contact** | `email` | PII Direta | Sim (AES-256-GCM) | Comunicação operacional, envio de propostas e cadência | Art. 7º, IX (Legítimo Interesse) / Art. 7º, V (Contrato) | Expurgo via DSR / Opt-Out |
| **Contact** | `phone` | PII Direta | Sim (AES-256-GCM) | Contato telefônico para qualificação comercial | Art. 7º, IX (Legítimo Interesse) | Expurgo via DSR / Opt-Out |
| **Contact** | `whatsapp` | PII Direta | Sim (AES-256-GCM) | Mensageria instantânea e alertas autorizados | Art. 7º, IX (Legítimo Interesse) / Consentimento | Expurgo imediato em STOP/SAIR |
| **Contact** | `emailIndex` / `phoneLast9Index` | Pseudônimo / Blind Index | Não (HMAC unidirecional) | Busca e deduplicação sem expor valor em texto claro | Art. 7º, IX (Segurança e Integridade) | Eliminado com exclusão do contato |
| **VoiceCallLog** | `recordingUrl` | PII Sensível (Voz) | Sim (S3 SSE-KMS + AES-256) | Auditoria de atendimento e comprovação de contratação | Art. 7º, V (Execução de Contrato) / Art. 11, II, "a" | 7 anos para compliance telecom |
| **VoiceCallLog** | `transcript` | PII Sensível | Sim (AES-256-GCM) | Transcrição de áudio para copiloto e resumo CRM | Art. 7º, IX (Legítimo Interesse) | Anonimização/mascaramento de PII |
| **VoiceCallLog** | `summary` | PII Indireta | Sim (AES-256-GCM) | Resumo de chamadas gerado por IA para CRM | Art. 7º, IX (Legítimo Interesse) | Minimizado sem termos clínicos |
| **CopilotoTranscriptSegment** | `text` | PII Direta / Voz | Sim (AES-256-GCM) | Transcrição realtime de turnos de diálogo do vendedor | Art. 7º, IX (Apoio Comercial) | Expurgo programado pós-chamada |
| **Lead** | `notes` / `observations` | PII Indireta | Sim (Campos Livres) | Registro de contexto de prospecção | Art. 7º, IX (Legítimo Interesse B2B) | Expurgo em 90 dias se desqualificado |
| **DataSubjectRequest** | `emailEncrypted` | PII Direta | Sim (AES-256-GCM) | Autenticação e canal de envio de dados do titular | Art. 7º, II (Cumprimento de Obrigação Legal - Art. 18) | Retido durante tramitação do protocolo |
| **DataSubjectRequest** | `detailsEncrypted` | PII Livre | Sim (AES-256-GCM) | Detalhamento do pedido de exclusão/portabilidade | Art. 7º, II (Obrigação Legal Art. 18 LGPD) | Expurgo pós-conclusão do pedido |
| **ConsentAuditRecord** | `subjectRef` | Pseudônimo | Não (HMAC-SHA256) | Comprovação probatória de consentimento perante ANPD | Art. 8º, §2º (Ônus da prova) / Art. 16, I | Crypto-shredding via ConsentSubjectKey |
| **PublicLeadConsent** | `termsText` | Evidência Legal | Não (Texto imutável) | Versão dos termos aceitos pelo prospect no formulário | Art. 8º (Evidência probatória de consentimento) | 5 anos pós-revogação |
| **User** | `email` | PII Cadastral | Não (Índice de Login) | Autenticação e governança de acesso | Art. 7º, V (Contrato de Trabalho/Prestação) | Duração do vínculo corporativo |
| **User** | `passwordHash` | Credencial Segura | Sim (Argon2id / Bcrypt) | Autenticação segura na plataforma | Art. 7º, V (Segurança de Acesso) | Invalidação imediata no desligamento |
| **Account** | `refreshToken` / `accessToken` | Credencial Cifrada | Sim (AES-256-GCM) | Conexão OAuth com provedores terceiros | Art. 7º, V (Execução de Serviço) | Rotação automática / Revogação no logout |

---

## 3. Diretrizes de Proteção a Dados de Saúde e Voz (Art. 11 LGPD)
1. **Zero Inferência Médica:** É expressamente proibido pela Constituição de IA do Birth Hub 360° deduzir hipóteses diagnósticas, diagnósticos médicos ou patologias a partir das chamadas telefônicas ou mensagens.
2. **Minimização Obrigatória em LLMs:** O serviço `guardrails.service.ts` remove nomes, CPFs e dados de saúde de prompts antes de qualquer envio a provedores externos de IA.
3. **Criptografia Mandatória:** Gravações de voz são armazenadas em buckets S3 com criptografia SSE-KMS forçada (`src/features/voice-hub/recording/storage.ts`), rejeitando qualquer upload desprotegido.
4. **Isolamento Multi-Tenant:** Toda consulta de dados pessoais em tabelas secundárias exige o predicado `organizationId` e passa pelo contexto RLS do PostgreSQL (`src/lib/tenant-prisma.ts`).

---

## 4. Recheck ONDA-009-T05 — Revalidação contra `prisma/schema.prisma` (28/11/2026)

Revalidação do catálogo da §2 contra o schema atual (`prisma/schema.prisma`, 163 models) e a fonte única de cifra em repouso (`src/lib/crypto/encryptedModelFields.ts` — `ENCRYPTED_MODEL_FIELDS`). **O catálogo original permanece como registro da emissão de 20/11; as divergências abaixo são o estado real verificado em 28/11.**

### 4.1 Divergências factuais no catálogo da §2

| # | Item do catálogo | Estado real verificado | Severidade |
|---|---|---|---|
| D-01 | Linha "Lead \| `notes` / `observations`" | O model `Lead` **não possui** campos `notes`/`observations`. Notas de CRM vivem em `Note.content` (texto puro, sem cifra) e `Lead.customFields`/`qualification` (JSON). | Média — linha incorreta; PII real em `Note.content` não catalogada. |
| D-02 | `Contact` \| `emailIndex` / `phoneLast9Index` | O schema tem **8 índices cegos**: `emailIndex`, `emailDomainIndex`, `phoneIndex`, `phoneLast8Index`, `phoneLast9Index`, `whatsappIndex`, `whatsappLast8Index`, `whatsappLast9Index` (HMAC-SHA256 via `piiIndex.ts`). `phoneHash`/`whatsappHash`/`emailHash` (DEC-01) foram **removidos** e substituídos. `Contact.name`/`linkedin`/`observations`/`role`/`department`/`birthDate`/`customFields` permanecem **em texto puro** (gap documentado em `piiFields.ts` — busca por substring). | Baixa (catálogo incompleto) / Média (campos texto puro não listados). |
| D-03 | `CopilotoTranscriptSegment.text` "AES-256-GCM" | **Confirmado** — cifra aplicada em camada de aplicação via `ENCRYPTED_MODEL_FIELDS` (o schema não marca; a coluna é `String @db.Text` simples). Backfill dedicado: `scripts/security/backfill-voice-transcript-pii.ts`. | OK — mantido. |
| D-04 | `VoiceCallLog` `transcript`/`summary`/`recordingUrl` "Sim (AES-256-GCM)" | **Confirmado** via `ENCRYPTED_MODEL_FIELDS` (`VoiceCallLog: ['transcript','summary','recordingUrl']`). `recordingUrl` é URL; o áudio em si fica no storage S3-compatível (`CopilotoConversation.audioObjectKey` / voice-hub recording storage), cuja cifragem server-side não é verificável pelo schema. | OK com ressalva. |
| D-05 | Retenção "7 anos telecom" (VoiceCallLog), "5 anos pós-revogação" (PublicLeadConsent), "90 dias" (Lead) | **Não verificável pelo schema** — prazos vivem em serviços/purge jobs fora do escopo read-only desta tarefa. `ConsentAuditRecord.retentionUntil` está DEPRECATED (retenção real em `ConsentEventDetail.retentionUntil`, com `ConsentPurgeTask`). | Pendente de verificação em código (fora do escopo autorizado). |

### 4.2 Tabelas com PII ausentes do catálogo (lacuna material)

O schema atual tem **163 models**; o catálogo cobre 16. As tabelas abaixo armazenam dados pessoais (ou dados que identificam pessoas) e **não constam** na §2 — exigem classificação de base legal, retenção e política de cifra:

| Model | Campos com PII | Cifra em repouso? |
|---|---|---|
| `WhatsAppMessage` | `phoneE164`, `body` (texto da conversa) | **NÃO** — texto puro (não está em `ENCRYPTED_MODEL_FIELDS`) |
| `OptOutRecord` | `email`, `phoneE164`, `evidence`, `requestedBy` | **NÃO** — texto puro |
| `EmailMessage` | `fromEmail`, `toEmail`, `subject`, `body` | **SIM** (ONDA-022/P1-02; backfill `backfill-emailmessage-pii.ts`) — mas ausente do catálogo |
| `ConversationSignal` | `summary`, `nextStep`, `objections[]`, `rawModelOutput` (derivados de conversa real) | **NÃO** |
| `CopilotoConversation` | `title`, `audioObjectKey`, `transcriptionError` + vínculo a lead/contact | áudio no storage; metadados texto puro |
| `CopilotoInsight` | `valueJson` (insights de IA sobre conversa — pode conter PII) | **NÃO** — exclusão explícita do mapa de cifra (decisão documentada em `encryptedModelFields.ts` L49-56) |
| `CopilotoConsentRecord` | `actorId`, `method`, `textVersion` | N/A (prova de consentimento) |
| `Note` | `content`, `author` | **NÃO** |
| `Activity` | `observations`, `owner` | **NÃO** |
| `TimelineEvent` | `description` | **NÃO** |
| `Attachment` | `fileName`, `uploadedBy` + binário no storage | metadado texto puro |
| `AuditLog` | `ipAddress`, `details` (pode conter PII), `actorId` | **NÃO** |
| `BugReport` | `userEmail`, `description`, `context` (Json) | **NÃO** |
| `Prospect` | `cnpj`, `companyName`, `enrichedData`/`intelligence` (Json — pode conter contatos) | **NÃO** |
| `Company` | `phones[]`, `emails[]`, `address`, QSA (`qsa` Json — sócios = pessoas físicas) | **NÃO** — B2B, mas `qsa`/`emails` podem ser PII de pessoas físicas |
| `PublicBookingLink` / `CrmDocumentSignatureRequest` / `DealClosureEvent` | dados de signatários/convidados | a verificar campo a campo |
| `CallLog` / `CallAttempt` / `CallSuppression` / `DncList` | telefone e metadados de chamada | a verificar campo a campo |
| `FlywheelFewShotExample` / `FlywheelApproachRecord` | `approachText` (abordagem real a lead — pode conter PII), `humanFeedbackNotes` | **NÃO** |
| `ProspectingSearchExecution` | `criteria` (Json — nomes/CNPJ buscados) | **NÃO** |
| `AccessRequest` / `ApprovalDecision` | `requesterId`, `reason`, `notes` | identificadores + texto livre |
| `AssistantMessage` / `Notification` / `SavedView` | conteúdo de chat/notificações do usuário | a verificar |
| `OrganizationAiConsent` | consentimento de IA por tenant | N/A |
| `LeadTouchpoint`, `LeadStageHistory`, `LeadFieldChange`, `CadenceTouchAttempt`, `MultichannelCadenceEnrollment`, `ThreeCXCallEvent` | referências a lead + metadados de interação | a verificar (maioria pseudonimizada por leadId) |

### 4.3 Pendência PEND-036 — "50 segregados com PII aguardam destino" (D-K)

**Ainda verdade em 28/11/2026.** Confirmado no working tree (branch `feat/squad-100-criacao-20261125`):

- 4 PDFs não rastreados (`??`): `C.V Marcelo Nascimento.pdf` e `Manual de Operações GTM (Base de Conhecimento).pdf`, duplicados em `.agents/skills/` e `.claude/skills/` — contêm PII pessoal (currículo) e documento comercial.
- `_aoc_import/` — 21 arquivos (payloads `.jsonl` de conversas de agentes com dados de sessão).
- `.agents/runs/leases/` — 25 arquivos `.lease`.
- Total: **50 arquivos segregados**, todos untracked, fora de qualquer commit/bundle, aguardando decisão humana (D-K em `PENDENCIAS_DELIBERACAO_20261128.md`). Não commitar até deliberação.

### 4.4 Conclusão do recheck

- O bloqueador B-13 permanece **parcialmente mitigado**: a camada de cifra em repouso existe e é auditável (`encryptedModelFields.ts`), mas o **inventário de dados pessoais está materialmente incompleto** (~16/163 tabelas; WhatsAppMessage/OptOutRecord/ConversationSignal/Note/AuditLog/BugReport/Prospect/Company.qsa sem cifra e sem base legal declarada individualmente).
- Ação recomendada (handoff para ondas futuras, fora do escopo desta tarefa): expandir a §2 com os models da §4.2, priorizando `WhatsAppMessage`, `OptOutRecord`, `ConversationSignal`, `Note`, `AuditLog`, `BugReport` e `Company.qsa` — ou justificar formalmente a exclusão de cada um (ex.: pseudonimização suficiente, dado exclusivamente B2B).
- Decisão sobre os 50 segregados (D-K) permanece pendente do Orquestrador Humano.
