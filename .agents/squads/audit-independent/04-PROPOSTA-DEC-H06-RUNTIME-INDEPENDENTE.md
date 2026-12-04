# PROPOSTA — Auditor Independente com Runtime Distinto (PEND-028 / C-02 / DEC-H06)

**Status:** PROPOSTA TÉCNICA — aguarda deliberação humana (DEC-H06 / decisão D-C02 da ONDA-009).
**Origem:** ONDA-009-T02 (Agente 09 — Silas), 2026-11-28/29.
**Escopo:** este documento é proposta de arquitetura de governança. **Não altera** `AGENTS.md`, `PROTOCOLO*.md` nem o papel do Agente 09 como gate final (§40 permanece válido).
**Pendência coberta:** PEND-028 — "Auditores usam mesmo runtime dos autores; demanda de auditor realmente independente" (inventário mestre, `.agents/ESTADO_ATUAL.md` §3.2 C-02).

---

## 1. Problema

Hoje a independência de auditoria é **formal, não estrutural**:

- O Agente 09 (Silas) e as células do Squad AUD executam no **mesmo runtime** dos autores (sessões de agente Devin/Cognition orquestradas pelo Agente 00), no mesmo host, com as mesmas credenciais GitHub/Windows e potencialmente contexto compartilhado via `.agents/bus`, handoffs e memória operacional.
- O parecer já é vinculado a SHA e segue template (`.agents/templates/PARECER_REVIEW.md`), e a regra "autor nunca aprova a própria entrega" (AGENTS.md §40) está documentada — mas nada impede que o auditor seja influenciado pelo mesmo pipeline de prompts, pelo mesmo orquestrador ou por contexto herdado da missão do autor.
- Não existe evidência verificável de que a verificação foi produzida por um runtime distinto.

DEC-H06 exige auditoria "realmente independente": runtime separado dos autores.

## 2. Definição proposta de "runtime distinto"

Para que a independência seja auditável (e não apenas declarada), o runtime do auditor deve satisfazer, no mínimo:

1. **Processo/plataforma distinta** — não basta nova sessão no mesmo runtime; deve ser outro harness de agente ou outro provedor.
2. **Sem escrita nas branches dos autores** — checkout efêmero/read-only no SHA candidato.
3. **Credenciais e contexto separados** — token GitHub read-only dedicado, sem acesso às sessões/bus internas dos autores; o auditor consome um **pacote de evidência** (diff, SHAs, logs, critérios), não a narrativa do executor.
4. **Identidade verificável** — o parecer identifica plataforma, modelo, data/hora e hash do pacote de evidência auditado.
5. **Reprodutibilidade** — comandos e exit codes reais; teste obrigatório não executado ⇒ `BLOQUEADO`, nunca aprovação implícita (regra já vigente no Squad AUD).

## 3. Opções avaliadas

### Opção A — Runtime externo via Jules (plataforma já prevista na governança)

- **Como:** AGENTS.md §12 já prevê execução no Jules (agente externo que clona o repo). Despachar missão de auditoria dedicada: pacote de evidência + prompt do Squad AUD → parecer em arquivo devolvido ao repositório.
- **Independência:** alta — provedor, modelo, conta e infraestrutura distintos dos autores.
- **Custo:** baixo (tier gratuito sujeito a limites; verificar cotas).
- **Implementação:** ~1–2 dias — template de missão de auditoria + credencial de repo (repo é público hoje; se PEND-029 tornar privado, Jules precisa de acesso concedido — dependência cruzada).
- **Limitações:** ambiente cloud do Jules pode não suportar gates pesados (`npm install`, Prisma, Playwright). Auditoria viável: análise de diff, contratos, segredos, governance docs; gates determinísticos ficam no CI (Opção C) e o parecer declara o que **não** executou.
- **Risco:** se o repo ficar privado (C-03/PEND-029) sem conceder acesso ao Jules, a opção fica indisponível.

### Opção B — Segunda CLI de agente local (ex.: Claude Code / Codex CLI) em worktree efêmera

- **Como:** instalar uma CLI de agente de outro fornecedor no host de auditoria; executar com permissões read-only, checkout limpo no SHA candidato, token GitHub read-only separado.
- **Independência:** média-alta — plataforma/modelo distintos; compartilha host e usuário Windows (mitigável com conta/usuário dedicado ou VM leve).
- **Custo:** assinatura/licença da segunda ferramenta; setup de sandbox.
- **Implementação:** 2–5 dias — playbook de invocação, wrapper de coleta de evidências, integração com `.agents/reviews/` (template existente).
- **Vantagem:** executa gates locais completos (npm/prisma) que o Jules não roda.

### Opção C — CI determinístico (GitHub Actions) como piso de reprodutibilidade

- **Como:** workflows já existentes (`ci.yml`, `security-trivy.yml`, `security-semgrep.yml`, `migration-safety.yml`, etc.) rodam no SHA do candidato; adicionar job de "pacote de evidência" que consolida exit codes/logs.
- **Independência:** runtime 100% distinto (runners GitHub), mas **não é agente auditor** — resolve reprodutibilidade, não independência cognitiva.
- **Custo:** minutos de Actions (repo público = grátis; privado = pago — depende de PEND-029).
- **Implementação:** propriedade de `.github/workflows/**` é do Agente 94 (Tess) — exige handoff formal; estimativa 1–3 dias.
- **Papel recomendado:** complemento obrigatório de qualquer auditoria (toda célula AUD deve citar o run de CI do SHA), não substituto do parecer.

### Opção D — Auditor humano externo

- **Como:** revisor humano (ou empresa de auditoria) executa checklist sobre o pacote de evidência.
- **Independência:** máxima. **Custo:** alto; não escala para cada candidato — reservar para release/onda.
- **Implementação:** processo, não software — definir periodicidade e formato de sign-off.

### Opção E — Container isolado no host de auditoria

- **Descartada no curto prazo:** host Docker bloqueado (Device Guard, C-01) e API remota 2375 sem TLS (C-04/PEND-027). Reavaliar após saneamento Docker.

## 4. Recomendação

**Modelo em camadas (DEC-H06):**

1. **Camada 1 — Auditoria primária em runtime externo (Opção A, Jules).** Para candidatos P0 e fechamento de onda/release, a verificação primária passa a ser executada por missão Jules dedicada consumindo o pacote de evidência do Squad AUD. O Agente 09 (Silas) **permanece gate final** (§40 inalterado), mas seu parecer passa a exigir e citar o parecer do runtime externo — Silas verifica independência, SHA e completude, não repete a análise do zero.
2. **Camada 2 — Segunda CLI de agente (Opção B)** como runtime de auditoria dedicado quando gates locais completos forem exigidos (testes de integração, build). Credencial read-only separada e usuário/ambiente isolado.
3. **Camada 3 — CI determinístico (Opção C)** como piso universal: nenhum parecer é emitido sem run de CI do SHA candidato.
4. **Camada 4 — Auditor humano (Opção D)** nos gates de release e em auditorias amostrais de preservação (já previsto no playbook PB-09).

**Ordem de implementação sugerida:** C (handoff à Tess) → A (template + primeira missão-piloto) → B (se A mostrar lacuna de gates) → D (já existente, formalizar sign-off).

## 5. Custos consolidados

| Camada | Custo direto | Esforço |
|---|---|---|
| A — Jules | ~0 (cotas gratuitas) | 1–2 dias |
| B — 2ª CLI | assinatura extra | 2–5 dias |
| C — CI evidence pack | minutos Actions | 1–3 dias (Tess) |
| D — Humano | tempo de revisor | processo |

## 6. O que esta proposta NÃO faz

- Não altera AGENTS.md §40 nem o papel do Agente 09.
- Não implementa nada — é insumo para deliberação D-C02/DEC-H06.
- Não resolve C-01/C-04 (Docker) nem C-03 (repo público) — registra dependências cruzadas.

## 7. Pontos para deliberação humana (DEC-H06)

1. Aceitar runtime externo (Jules ou outra plataforma) como **auditor primário** de candidatos, com Silas como gate final consumidor?
2. Autorizar credencial GitHub read-only dedicada para o runtime de auditoria?
3. Se repo virar privado (PEND-029), qual runtime externo terá acesso?
4. CI evidence pack entra como gate obrigatório de parecer (handoff à Agente 94)?
