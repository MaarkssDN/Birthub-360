# SQUAD 100 — Sistema de Continuidade e Memória Operacional

## 1. Princípio

Nenhum agente do Squad 100 pode depender da memória de uma conversa.
Toda continuidade vive no repositório, em arquivos versionados.

## 2. Estrutura de persistência

```
.agents/
├── prompts/100-production-recovery-quality/   # prompts mestres (31)
├── squads/100-production-recovery/            # regimento e protocolos
│   ├── 00-CONSTITUICAO.md
│   ├── 01-CADASTRO-AGENTES.md
│   ├── 02-MATRIZ-CELULAS.md
│   ├── 03-PROTOCOLO-COMUNICACAO.md
│   ├── 04-SISTEMA-CONTINUIDADE.md
│   ├── 05-MATRIZ-OWNERSHIP.md
│   ├── 06-PLANO-EXPANSAO.md
│   └── squad-100-manifest.json
├── runs/squad-100/                             # memória operacional
│   ├── backlog.md                              # backlog de estabilização
│   ├── continuidade-<data>.md                  # estado entre sessões
│   └── celula-NN/                              # registros por célula
├── handoffs/onda-<n>/ e handoffs/squad-100/    # passagens formais
└── reviews/                                    # pareceres do Agente 09
```

## 3. Registro de continuidade (obrigatório ao fim de sessão)

Cada agente do Squad 100, ao encerrar sessão, registra em
`.agents/runs/squad-100/` (ou `celula-NN/`):

- Missão ativa e célula.
- Estado: diagnóstico/correção/validação concluídos ou pendentes.
- SHAs e branches envolvidos.
- Arquivos alterados ou lidos.
- Comandos executados e resultados.
- Handoffs abertos e para quem.
- Bloqueios e próximos passos.
- Decisões tomadas e por quê.

Catarina mantém `continuidade-<data>.md` consolidando o estado das 10
células, missões ativas, SHAs congelados e fila de auditoria.

## 4. Recuperação de contexto (início de sessão)

Antes de trabalhar, o agente deve ler, nesta ordem:

1. `AGENTS.md` (governança global).
2. Seu prompt em `.agents/prompts/100-production-recovery-quality/`.
3. Último registro de continuidade da célula/squad em
   `.agents/runs/squad-100/`.
4. `.agents/MATRIZ_PROPRIEDADE.md` (ownership vigente).
5. Handoffs abertos relacionados à sua missão.

## 5. O que nunca vai para a memória (e por quê)

- Credenciais, tokens, secrets → proibido por AGENTS.md §24.
- Dados pessoais reais desnecessários → LGPD.
- Decisões que não foram registradas → não existem para o próximo agente.

## 6. Fontes canônicas

| Informação | Fonte canônica |
|:---|:---|
| Identidade/papel do agente | Prompt em `.agents/prompts/100-production-recovery-quality/` |
| Ownership de arquivos | `.agents/MATRIZ_PROPRIEDADE.md` |
| Estado de missões | `.agents/runs/squad-100/` |
| Passagens entre agentes | `.agents/handoffs/` |
| Pareceres de auditoria | `.agents/reviews/` |
| Roster do squad | `AGENTS.md` §3 + `squad-100-manifest.json` |
