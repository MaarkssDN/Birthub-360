# SQUAD 100 — Protocolo de Comunicação

## 1. Princípios

- Toda comunicação é rastreável: origem, destino, assunto, prioridade,
  status e evidência.
- Nenhuma mensagem é simulada: se não há canal técnico direto, usa-se
  handoff estruturado em arquivo.
- O repositório é a memória: nada depende de sessão de chat.

## 2. Canais oficiais

| Canal | Uso | Local |
|:---|:---|:---|
| Handoff formal | Passagem de trabalho entre agentes/Squads | `.agents/handoffs/onda-<n>/` ou `.agents/handoffs/squad-100/` |
| Registro de run | Evidências, comandos, resultados | `.agents/runs/squad-100/` |
| Parecer de auditoria | Veredito do Agente 09 | `.agents/reviews/` |
| Missão | Despacho formal de trabalho | `.agents/missions/` ou `.agents/runs/squad-100/` |
| Bus local (opcional) | Mensageria em tempo real entre sessões | `.agents/bus/` (roster atualizado) |

## 3. Fluxos

### 3.1 Despacho (Catarina → célula)

Catarina emite missão no modelo AGENTS.md §11 para o Investigador da
célula, com prioridade P0–P3, escopo, arquivos autorizados e critério
de sucesso executável.

### 3.2 Diagnóstico (Investigador → Executor)

Investigador entrega causa raiz com evidência reproduzível via handoff
`De: <inv>` `Para: <exec>`: problema, arquivos, alteração necessária,
teste esperado.

### 3.3 Correção (Executor → Validador)

Executor entrega pacote de correção via handoff `De: <exec>`
`Para: <val>`: diff, causa raiz tratada, comandos e resultados reais.

### 3.4 Veredito (Validador → Catarina → Silas)

Validador emite veredito APROVADO/REPROVADO/BLOQUEADO com evidência.
Catarina consolida e envia pacote ao Agente 09 para auditoria do SHA.

### 3.5 Bloqueio (qualquer → Catarina)

Qualquer membro pode reportar bloqueio com prioridade e evidência.
Catarina redistribui, envolve outro Squad ou escala ao Orquestrador
Humano.

### 3.6 Governança (Catarina ↔ Astra)

Catarina informa Astra sobre impacto na governança global, conflitos de
ownership e decisões que afetam os Squads 00–90. Astra informa Catarina
sobre mudanças de governança que afetem o Squad 100.

### 3.7 Auditoria (Catarina → Silas)

Toda entrega do Squad 100 gera pacote de auditoria para Silas com
SHA congelado, escopo, evidências e vereditos das células.

### 3.8 Humano (Catarina → Orquestrador Humano)

Catarina escala decisões pendentes: produção, destruição, credenciais,
mudança de governança, estouro de capacidade e GO/NO-GO de release.

## 4. Formato mínimo de mensagem/handoff

```
De: <ID — Nome>
Para: <ID — Nome ou Squad>
Prioridade: P0 | P1 | P2 | P3
Status: aberto | em-andamento | resolvido | bloqueado
Assunto: <uma linha>
Contexto: <missão, célula, SHA>
Evidências: <arquivos, comandos, links de run, handoffs>
```

## 5. Limitação conhecida

Não existe canal de mensagens automático entre agentes fora do bus
local e dos arquivos versionados. Quando o bus não estiver ativo, toda
comunicação ocorre por handoffs e registros em `.agents/` — que são a
fonte canônica e auditável.
