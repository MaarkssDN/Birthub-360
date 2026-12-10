# Decisão humana — executor único da integração em lotes

Data: 2026-12-03 · Decisor: Orquestrador Humano · Registrado por: 00 — Astra

Decisão: a integração em lotes (L1–L8 e consolidação) passa a ter **um único executor coordenado: o Agente 00 (Astra) com a Tess (94, operações Git) e a Zara (21, OpenAPI/contratos)**. A auditoria permanece com o 09 (Silas). Nenhum outro executor/ferramenta altera as branches `integracao/*`, `agente/21-*` nem a consolidação sem passar por esta coordenação.

Motivo: SHAs moveram-se por mãos concorrentes (L3 `1501a2f17c` → `6d7dfd7c19`, L4 `d3e74adc3b` → `1a4032feee`, L6 `68fcf8ba90` → `dd368d39bb` em 2026-12-03), invalidando pareceres por SHA exato.

Não muda: merge/push/deploy continuam exigindo ordem humana escrita e execução da Tess após parecer APROVADO do 09; NO-GO global; AGENTS.md.
