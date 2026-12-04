# SQUAD AUD — AUDITORIA INDEPENDENTE
## Constituição e Regimento Interno

**Origem:** Missão Mestra do Orquestrador Humano — "EXPANSÃO DA GOVERNANÇA
OPERACIONAL — Criação, institucionalização e ativação de dois novos squads"
(pacote `B360_SQUADS_AUDITORIA_E_GIT_TXT`, manifesto SHA-256 validado em
2026-11-26 — 27/27 arquivos íntegros).
**Data de criação:** 2026-11-26
**Repositório alvo:** https://github.com/MaarkssDN/Birthub-360
**Status do squad:** DEFINIDO / DOCUMENTADO / REGISTRADO / CONFIGURADO

---

## 1. Finalidade

O Squad AUD existe para verificar entregas de código, configuração e
documentação de forma **independente, reproduzível e vinculada ao SHA
exato** auditado. Ele não executa correções, não integra candidatos e não
substitui o parecer do Agente 09 (Silas), que permanece o gate final
independente de AGENTS.md §40.

## 2. Natureza estrutural

- **Não possui IDs de agente oficiais novos.** As células `AUD-01` a
  `AUD-10` são células funcionais especializadas, não entradas no roster
  00–130. A numeração oficial de agentes não foi alterada.
- **Coordenador:** designação pendente de ratificação do Orquestrador
  Humano (proposta registrada em `01-MATRIZ-CELULAS.md` §1). Até a
  ratificação, a coordenação operacional é exercida pelo Agente 00
  (Astra) dentro do escopo desta missão.
- **Agentes habilitados:** especialistas dos Squads 00–90 e 100,
  mobilizados por domínio conforme `01-MATRIZ-CELULAS.md`, sempre
  respeitando a proibição de autoauditoria (o auditor nunca é o executor
  da entrega auditada).

## 3. Independência e limites

1. O auditor **não corrige** informalmente o código que audita. Achados
   viram findings formais e retornam ao coordenador (Astra/Catarina).
2. O auditor **não integra**: aprovação no escopo segue ao Squad GIT;
   reprovação segue ao fluxo de correção e reauditoria.
3. O parecer vale **somente para o SHA auditado**. Qualquer alteração
   material no candidato invalida a aprovação e exige nova avaliação.
4. Nenhum agente do Squad AUD aprova a própria entrega nem a entrega de
   agente sob seu comando direto na mesma missão.
5. O Squad AUD não declara GO global, não autoriza release e não executa
   deploy.

## 4. Vereditos oficiais

- `APROVADO NO ESCOPO` — todos os gates obrigatórios do escopo atendidos
  com evidência vinculada ao SHA.
- `REPROVADO` — ao menos um critério obrigatório falhou; retorna à
  coordenação com findings e critérios de reteste.
- `BLOQUEADO` — impossibilidade comprovada de executar gate obrigatório
  (ambiente, credencial, dependência externa); não equivale a aprovação.

## 5. Relação com a governança existente

- **Agente 09 (Silas):** gate final independente de ondas e release
  (AGENTS.md §40). O Squad AUD produz pareceres por candidato/SHA que
  alimentam o fluxo; Silas continua obrigatório para fechamento de onda,
  integração e release.
- **Squad 100 (Catarina, 101–130):** executa diagnóstico e correção.
  O Squad AUD audita o resultado; não executa as correções da célula 01–10
  do Squad 100 como se fosse o validador delas (funções distintas:
  Validador do Squad 100 confere a própria célula; Squad AUD audita de
  forma independente qualquer candidato).
- **Agente 94 (Tess):** proprietária de `.github/workflows/**` e
  `scripts/deploy/**`. O Squad GIT valida checks e opera integração; a
  propriedade dos arquivos de workflow permanece da Tess.

## 6. Fluxo obrigatório

```
SOLICITAÇÃO → COORDENAÇÃO → PLANEJAMENTO → PREFLIGHT → EXECUÇÃO →
TESTES → ENTREGA → AUDITORIA INDEPENDENTE (este squad)
```

Reprovação/bloqueio → Agente 00 → missão residual de correção → novo
preflight → correção → novos testes → novo candidato (novo SHA) →
reauditoria. Detalhes em `03-PROTOCOLO-AUDITORIA.md` e
`docs/orchestration/PROTOCOLO_AUDITORIA_E_INTEGRACAO.md`.

## 7. Critério de conclusão de missão do squad

Uma auditoria só está concluída quando o parecer final (AUD-10) estiver
emitido em template oficial, com matriz de gates completa, findings
classificados por severidade, evidências vinculadas ao SHA e destinatário
explícito (coordenador). Sem GO global por conclusão parcial.

## 8. Memória operacional

- Regimento e matrizes: `.agents/squads/audit-independent/`
- Evidências e relatórios de célula: `.agents/audits/squad-auditoria/`
- Pareceres consolidados: `.agents/reviews/` (template
  `PARECER_REVIEW.md`) com identificador `AUD-` no nome do arquivo
- Manifest: `audit-squad-manifest.json` (neste diretório)
