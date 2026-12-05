# HANDOFF 00 → OWNER DA BRANCH feat/squad-100-criacao-20261125 — REMOVER DOC OBSOLETO

De: Agente 00 (Astra) · Para: owner/sessão da branch `feat/squad-100-criacao-20261125` (branch base do checkout principal) · Data: 2026-11-30
Natureza: solicitação de saneamento — o Agente 00 NÃO edita essa branch (regra de propriedade + freeze do checkout).

## Pedido

Remover o arquivo **`docs/operations/OMNIROUTE-INTEGRACAO-LOCAL.md`** — **OBSOLETO** pela diretriz humana de 30/11: *OmniRoute fora do Birthub 360; provedor de IA = OpenRouter com Kimi* (PEND-026 reclassificado OBSOLETO no inventário; PEND-190 registra a nova dependência `OPENROUTER_API_KEY`).

## Contexto/evidência
- O doc existe na branch `feat/squad-100-criacao-20261125`; no checkout atual (`onda-037-catalogo-21-c1`) não há código de produto referenciando OmniRoute — apenas registros históricos de governança que NÃO devem ser reescritos.
- Provider OpenRouter já existe no código (`src/lib/ai/gateway/providers/openrouter.provider.ts`, fail-closed; `OPENROUTER_API_KEY=` em `.env.example:407`; modelos no `litellm-config.yaml`).
- Nenhuma outra referência a OmniRoute deve ser criada; se houver outras menções vivas no código (fora de docs/reports históricos), abrir handoff ao owner do domínio em vez de editar.

## Condições
- Executar em worktree/branch própria do owner ou commit direto autorizado na `feat/squad-100-criacao-20261125` — decisão do owner/orquestrador.
- Sem segredos no commit; gitleaks limpo.
- Confirmar ao Agente 00 quando removido (atualizar PEND-026/estado global).
