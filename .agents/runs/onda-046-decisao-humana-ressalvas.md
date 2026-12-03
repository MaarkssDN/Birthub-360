# ONDA-046 — Decisão humana sobre as ressalvas das revisões 78/99/07

Data: 2026-12-03 · Decisor: Orquestrador Humano · Registrado por: 00 — Astra

Decisão: **ACEITAR as ressalvas como estão** (sem commit corretivo). Conteúdo auditado inalterado (`65ccf68006`, parecer 09 APROVADO em runtime Antigravity).

Ressalvas aceitas (permanecem como dívida conhecida, detalhadas em `.agents/runs/onda-046-revisoes-78-99-07.md`):
- Oz O1: o ganho de ~98% refere-se ao catálogo de descrições; o piso real é ~2,4k tokens (≈ 93%). Texto corrigido no relatório HTML.
- Oz O2: `check-skill-budget` não inclui `skill-triggers.json` no cálculo.
- Íris O2: hash SHA-256 de arquivo de currículo mantido no catálogo versionado (nome já neutro desde `6cfd6bc80b`).
- Vito: lacunas do detector Unicode e demais itens opcionais.

Nenhum merge, push ou deploy autorizado por esta decisão. NO-GO global mantido.

---
## Atualização — decisão SUPERSEDE a anterior
Data: 2026-12-03. O Orquestrador Humano decidiu **SIM, CORRIGIR** (a decisão de aceitar acima foi substituída; o histórico foi preservado). Correções aplicadas em commit próprio: Oz O1 (texto do relatório), Oz O2 (orçamento passa a incluir skill-triggers.json), Íris O2 (hashes de .pdf pessoais fora do Git; manifesto completo local fora do repositório), Vito (faixas Unicode ampliadas e allowlist por linha). O conteúdo mudou: **o parecer do 09 sobre 65ccf68006 não cobre este commit; nova auditoria independente é obrigatória.**
