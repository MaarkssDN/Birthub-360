# Dedup CRM — medição R1 e prova R2 (Jade 48, 13/12/2026)

Base: `38b7b1cc` (branch `agente/48-dedup-r1-medicao`). Somente dado
sintético rotulado, R$ 0, produção NO-GO, merge de dado real segue
NO-GO até G4 do Silas neste SHA e decisão do Marcelo. Nenhum limiar
foi promovido.

## R1 — precisão/recall por tier

Fixture em
`src/features/crm/deduplication/__tests__/dedupMeasurement.synthetic.test.ts`:
256 contatos, 85 pares duplicados verdadeiros (30 e-mail, 20
documento, 20 telefone, 10 só nome, 5 sem nenhuma chave em comum) e
negativos difíceis sobrerrepresentados de propósito (10 telefone
compartilhado, 5 e-mail genérico, 3 CNPJ de matriz, 10 homônimos,
5 cross-tenant, 20 únicos). É medição de estresse, **não** estimativa
da precisão na base real.

| Recorte | TP | FP | FN | Precisão | Recall |
|---|---:|---:|---:|---:|---:|
| Tier A isolado | 50 | 8 | 35 | 86,21% | 58,82% |
| Tier A- isolado | 20 | 10 | 65 | 66,67% | 23,53% |
| Tier C isolado | 9 | 10 | 76 | 47,37% | 10,59% |
| Acumulado A+A- (pré-selecionável) | 70 | 18 | 15 | 79,55% | 82,35% |
| Todos os tiers | 79 | 28 | 6 | 73,83% | 92,94% |

FP do tier A: 5 e-mails genéricos (`contato@empresa`) + 3 CNPJ de
matriz compartilhado. FP do A-: telefone compartilhado. FP do C:
homônimos. FN: 5 pares sem chave em comum + `Katia/Catia` (grafia
K/C não normalizada e iniciais diferentes fora do bucket fuzzy).
Cross-tenant: 0 matches.

**Conclusão R1:** nenhum acumulado atinge os 99% de precisão exigidos
para merge automático nesta base adversarial. Pré-seleção A/A-
continua exigindo revisão humana; automático segue proibido.

## R2 — reversão de vínculos ida-e-volta

Prova em `contactDedupExecutor.test.ts` (fake em memória sintético):
os 7 tipos de `CONTACT_RELATIONS` (lead, note, attachment,
crmCommercialDocument, whatsAppMessage, copilotoConversation,
decisionMaker) são movidos ao sobrevivente com journal e devolvidos
ao duplicado na reversão, com `revertedAt` em todas as linhas.
Vínculos criados no sobrevivente depois do merge não voltam.

Deal, atividade, timeline e dono **não são FK de Contact** neste
schema: deal é o Lead (`bitrixDealId`), `Activity.leadId` e
`TimelineEvent.leadId` acompanham o lead, e dono é `Lead.owner`.
A prova fixa que merge e reversão não alteram `owner`,
`bitrixDealId`, `activity.leadId` nem `timelineEvent.leadId` — nada
se perde nem troca de dono no ida-e-volta.

Limite declarado: prova unitária com fake; integração sob RLS real
segue para CI/PG descartável (Nilo), como já registrado na fatia 1b.
