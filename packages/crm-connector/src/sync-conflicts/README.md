# Resolução de conflitos de sync (N12)

Regra quando Birthub e CRM editam o mesmo registro: **merge de três vias por
campo** contra a última base comum (estado da última sincronização bem-sucedida).

| Situação no campo | Resultado |
|---|---|
| Ninguém mudou / os dois mudaram para o mesmo valor | sem conflito |
| Só um lado mudou (inclusive campos diferentes dos dois lados) | auto-merge do lado que mudou |
| Os dois mudaram para valores diferentes | conflito → política configurada |
| Campo protegido, exclusão × edição, sem base comum, edições simultâneas em `last-write-wins` | **quarentena: decisão humana sempre** |

Política padrão: `manual` (quarentena, base preservada, nenhum lado sobrescreve
o outro). O tenant pode configurar `crm-wins`, `birthub-wins` ou
`last-write-wins` (geral ou por campo via `fieldStrategies`), e marcar
`protectedFields` (ex.: etapa, valor) que nunca resolvem automaticamente.

Toda resolução devolve `audit` com chave de idempotência determinística, hashes
base/local/remote e nomes de campo — **sem valores** (sem PII na trilha).
`applyHumanDecision` exige escolha para todos os campos em quarentena e ator
identificado; decisão parcial falha fechado.

Fora deste módulo (handoffs): persistência da quarentena/base (schema 11/12,
RLS 13), tela de decisão, write-back para o CRM (desativado por padrão —
frente 07 §5.1), mapeamento de campos que alimenta os snapshots (54 Rita).
