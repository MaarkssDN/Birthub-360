# PARECER 09-SILAS — ONDA-009 (Segurança e Compliance)

- **Data:** 2026-11-28 · **Auditor:** Agente 09 (Silas)
- **Objeto:** `RELATORIO-CONSOLIDADO-ONDA-009.md` — EXECUTADA_COM_RESSALVAS
- **Pendências:** PEND-036/037/038/039

## Veredito

**APROVADO_COM_RESSALVAS** — a onda executou ativação real via API (secret scanning,
push-protection, dependabot) e produziu inventário LGPD honesto. Os riscos residuais
são graves e confirmados.

## Verificação independente

- **Repo público confirmado**: `gh repo view --json visibility` → `PUBLIC` nesta sessão.
  Os 10 secret alerts `publicly_leaked` reportados são plausíveis e consistentes com o
  histórico; a recomendação de repo privado (checklist da ONDA-005) é pré-requisito real.
- Docker 2375: inacessível deste host em 28/11 (duas ondas convergem), mas rotação dos
  ~25 segredos dev **nunca executada** — exposição histórica não sanada.
- LGPD: catálogo cobre ~16/163 tabelas — inventário parcial declarado honestamente;
  `Company.qsa`, `WhatsAppMessage`, `OptOutRecord`, `AuditLog`, `BugReport` com PII
  confirmados fora do escopo do catálogo (consistente com meu parecer ONDA-012, R2).
- 6 vazamentos PII em logs/dumps (V-01..V-06, 2 ALTA em AuditLog/DLQ) — achado real,
  não corrigido (onda era de auditoria).
- RLS: estático+unitário ok (99/100); teste dinâmico bloqueado sem banco; `SwarmAuditLog`
  fora do scoping → teste vermelho com handoff Squad 10 — coerente.

## Ressalvas

- R1 (P0): repo público + segredos históricos + rotação pendente = tríade de risco
  ativa. Nenhuma homologação de segurança pode citar "scan limpo" enquanto o repo for
  público e a rotação não ocorrer.
- R2: 37 waivers trivy vencem 30/11 — mesma janela crítica das exceções de hotspot.
- R3: `tests/security/**` dormente + RLS dinâmico não executado = cobertura de
  segurança cross-tenant é estática apenas.

## Recomendação

Aceitar a onda. Manter NO-GO de segurança até: repo privado, rotação de credenciais,
execução real dos testes security/RLS (requer Docker/banco), e saneamento dos 6
vazamentos PII. A ativação de scanning/push-protection/dependabot é a primeira
melhoria real de postura — registrar como progresso, não como conformidade.
