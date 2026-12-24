# ADR (proposta) — Gatilho de reabertura Kubernetes + CloudNativePG

Agente 92 Kora · 2026-12-11 · Ação 2 do plano, somente leitura · Complementa `preparacao/92-caddy-k8s-inventario.md`

## Status

**Proposta para registro.** Decisão vigente que este ADR não muda: **não adotar Kubernetes nem CloudNativePG nesta arquitetura** (consolidado Fase 0, item 43 DESCARTAR/adiar estratégico; ADR-011 arquivou `k8s/` e `argocd/`, manteve `charts/` como IaC inativo). Este documento define **quando** a decisão deve ser reaberta, com gatilhos mensuráveis, para a reabertura ser por evidência e não por moda ou por incidente isolado.

Base de leitura: `repo-fase0 @ 1370a4e9`, `fase0/10-mara.md` §43, `fase0/90-helio.md` §37, `preparacao/78-orcamento-r0.md`, inventário da ação 1. **Gates NÃO EXECUTADOS**: nenhum Helm/Caddy/Nginx/cluster foi executado, nenhum repo editado, nenhum clone novo. Os limiares numéricos abaixo são **PROPOSTA** para o Marcelo aprovar ou ajustar — não são medições nem fatos.

## Contexto (estado provado na leitura)

- Produção documentada: EC2 com app + worker em container (worker dedicado confirmado pelo Marcelo), borda Nginx, Postgres gerenciado no Supabase (pooler Session, teto `pool_size: 15`; pool do processo `max: 10`). HA, backup e pooling do banco do produto hoje são do provedor.
- `charts/birthhub-360/` sobe só app/worker (2 + 2 réplicas desenhadas, HPA, PDB, migration-job) e espera `DATABASE_URL` externo; sem StatefulSet, operador, backup ou cluster versionado. Não há `helm lint/template` no CI; o chart nunca foi provado contra cluster real.
- CloudNativePG está ausente (zero ocorrências) e sem pré-requisito: pressupõe cluster próprio **e** migrar o Postgres para dentro dele, assumindo backup/PITR, failover, upgrades e imagem com extensão `vector` + RLS. Licença Apache-2.0 não é o problema; operação e custo são.
- Restrições vigentes: R$ 0 (sem contratação nova), produção NO-GO sem ordem separada, uma frente de edição por árvore, G4 independente, merge só com ordem expressa.
- Lacuna que condiciona tudo: tamanho e folga reais da EC2 não constam das fontes (`78-orcamento-r0.md` §1). Sem a medição somente leitura do host, nenhum gatilho de escala pode ser avaliado — ela é pré-condição deste ADR, não detalhe.

## Decisão proposta

1. **Manter EC2 + Docker Compose como plataforma** e evoluir dentro dela (Caddy na Onda 3 com paridade, backup/restore provado, observabilidade, escala vertical quando couber no R$ 0 ou em orçamento aprovado).
2. **Kubernetes só reabre se pelo menos um gatilho da seção seguinte disparar com evidência registrada** e o Marcelo aprovar a mudança de plataforma como decisão estratégica separada (não como item de onda).
3. **CloudNativePG só entra depois da decisão de Kubernetes** e de uma decisão separada de sair do Supabase. Nunca como primeiro passo: banco é a peça de rollback mais caro.
4. Enquanto isso, `charts/` permanece rotulado como IaC inativo (sem fingir caminho de deploy), e nenhum esforço de manutenção contínua é gasto nele além de não deixar o rótulo mentir.

## Gatilhos mensuráveis de reabertura (PROPOSTA de limiares)

Cada gatilho exige fonte de medição nomeada e janela mínima, para não reabrir por pico de um dia. Disparar um gatilho obriga **reavaliar e apresentar** ao Marcelo — não autoriza migrar.

| #   | Gatilho                                                  | Limiar proposto                                                                                                                                                                            | Fonte/janela                                                                                                            |
| --- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| G1  | Host único saturado de forma sustentada                  | CPU ou RAM p95 > 70% da EC2 por 4 semanas seguidas, **depois** de otimizações e de adiar serviços não essenciais, com folga medida conhecida                                               | Medição EC2 (Oz/Íon), janela móvel de 28 dias                                                                           |
| G2  | Escala horizontal vira necessidade, não desejo           | Precisar de ≥ 3 réplicas de app ou worker por carga provada (fila BullMQ com backlog crescente e latência p95 fora do alvo mesmo com worker dedicado), e a EC2 não comportar               | Métricas de fila/latência (Íon/Pina), 4 semanas                                                                         |
| G3  | Teto do pool do banco atingido                           | `réplicas × DB_POOL_MAX` encostando no teto de 15 sessões do pooler com espera mensurável em `pg_pool_*`, sem folga para reduzir pool por processo                                         | Métricas `pg_pool_*` (Mara), 2 semanas — este gatilho reabre primeiro PgBouncer/saída do Supabase, K8s só se vier junto |
| G4  | Disponibilidade exigida acima do host único              | Contrato/SLA assinado ou exigência escrita de cliente com RTO/RPO ou uptime que um host único comprovadamente não entrega (ex.: manutenção do host = indisponibilidade inaceitável)        | Documento comercial/jurídico, não opinião                                                                               |
| G5  | Incidentes de plataforma repetidos                       | ≥ 2 incidentes em 90 dias cuja causa raiz seja o host único (queda, disco cheio, deploy que derruba tudo) e cuja mitigação em compose já tenha sido tentada e registrada                   | Post-mortems com causa raiz                                                                                             |
| G6  | Exigência externa de plataforma                          | Cliente enterprise, edital ou regulação exigindo Kubernetes, self-hosted/on-premise ou residência de dados incompatível com EC2 + Supabase atuais                                          | Documento do cliente/regulador                                                                                          |
| G7  | Número de serviços permanentes estoura a operação manual | Serviços permanentes novos das Ondas 1–3 acima do que compose + runbook operam com segurança, medido por tempo de deploy/rollback e erros de operação registrados (não por contagem bruta) | Registro operacional (Max/Hélio/Tess), revisão por onda                                                                 |
| G8  | Orçamento deixa de ser R$ 0 para plataforma              | Marcelo aprovar teto mensal explícito para nós/volumes/backup/suporte, com TCO comparado (seção Custos)                                                                                    | Decisão registrada do Marcelo                                                                                           |

Anti-gatilhos (não reabrem sozinhos): vontade de aprender K8s, um pico isolado, um fornecedor oferecendo crédito temporário, o chart já existir, ou um item do Blueprint "pedir" K8s (foi assim que o CNPG entrou — e saiu).

## Alternativas consideradas

| Alternativa                             | O que é                                                                                                | Prós                                                                               | Contras / custo                                                                                                                         | Veredito                                                    |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| **A. EC2 + Compose (atual) + Caddy**    | Host único, serviços em compose/overlays, borda Caddy com paridade (ação 1), backup e restore provados | R$ 0 de licença, operação conhecida, rollback simples, cabe nas Ondas 0–3 fatiadas | Host único é ponto único de falha; escala é vertical; folga real ainda não medida                                                       | **Manter** — é a decisão vigente                            |
| B. EC2 maior / segundo host simples     | Escala vertical ou separar worker/serviços auxiliares em outro host sem orquestrador                   | Resolve G1/G2 por um tempo sem trocar de plataforma                                | Segundo host já é custo novo (fere R$ 0); operação manual dobra                                                                         | Primeira resposta a G1/G2 antes de K8s, se houver orçamento |
| C. Kubernetes gerenciado (ex.: EKS/GKE) | Control plane do provedor, nós pagos                                                                   | HA real do control plane, ecossistema, CNPG viável                                 | Custo mensal permanente (nós, LB, volumes, tráfego) incompatível com R$ 0; curva de operação continua nossa                             | Só com G4/G6 + G8                                           |
| D. Kubernetes self-hosted (k3s/kubeadm) | Cluster nosso em VMs/EC2                                                                               | Licença R$ 0; controle total                                                       | HA de verdade exige ≥ 3 nós (custo), upgrade/backup/on-call são nossos; cluster de 1 nó é compose com mais peças e falsa sensação de HA | Só com G6 (on-premise) + dono operacional nomeado           |
| E. Outro orquestrador (Swarm/Nomad)     | Orquestração mais simples que K8s                                                                      | Menos complexidade que K8s                                                         | Troca de plataforma igual, ecossistema menor, CNPG não se aplica, ninguém pediu                                                         | Não abrir frente paralela                                   |
| F. CNPG sem K8s                         | —                                                                                                      | —                                                                                  | Não existe: CNPG é operador Kubernetes                                                                                                  | Descartado por definição                                    |

## Custos sob a regra R$ 0

- Licença: K8s e CNPG são open-source (CNPG Apache-2.0); licença não é o custo.
- Custo real e permanente: nós (HA exige vários), volumes persistentes, load balancer, object storage para backup/PITR do CNPG, registro de imagens, observabilidade do cluster, tráfego, e o mais caro — **tempo de operação** (upgrade de cluster e de Postgres, failover testado, plantão). Nada disso cabe em R$ 0 na topologia atual; crédito promocional não é orçamento.
- Custo de migração: sair do Supabase (dados, RLS, `vector`, pooler, backup) com janela e reconciliação; rollback é migração de volta. É a maior mudança de infra possível e colide com Mapa/CI/freeze se tentada no meio das ondas.
- Portanto, sem G8 (teto aprovado), qualquer desenho K8s/CNPG é exercício de papel e deve ser rotulado assim.

## Se um gatilho disparar: sequência obrigatória

1. Registrar a evidência do gatilho (medição/documento) e apresentar ao Marcelo via Agente 00, com TCO das alternativas B/C/D.
2. Decisão estratégica separada do Marcelo: plataforma, orçamento, dono operacional/on-call, RTO/RPO alvo.
3. Prova em cluster descartável com dados sintéticos: deploy do chart, migration-job, HPA/PDB reais, ingress com a paridade da ação 1 (inclusive zona auth e XFF), observabilidade e rollback de release.
4. Só então decidir o banco: permanecer no Supabase (K8s sem CNPG é válido) ou migrar para CNPG com prova de backup/PITR, restore testado, failover, `vector`/RLS e PgBouncer redesenhado na frente (pooling atual não se copia).
5. Gates de cada lote: `helm lint/template` + validação de manifests no CI, testes do escopo, G4 do Silas no SHA exato, publicação/merge/produção por ordens expressas separadas.
6. Critério de abandono: se a prova descartável não atingir RTO/RPO e custo aprovados, volta-se para a alternativa A/B sem insistir por custo afundado.

## Consequências de manter a decisão atual

- Positivas: foco nas Ondas 0–3, R$ 0 preservado, operação simples, banco gerenciado continua problema do provedor.
- Negativas assumidas: host único segue ponto único de falha (mitigar com backup/restore provado, disco monitorado e runbook — não com K8s de fachada); `charts/` pode defasar (mitigar com rótulo honesto e revisão deste ADR, não com manutenção contínua); teto de 15 sessões do pooler limita réplicas (vigiar G3).
- Revisão deste ADR: ao fechar a Onda 3, quando qualquer gatilho disparar, ou se a medição da EC2 mostrar folga incompatível com as ondas — o que vier primeiro. Donos da revisão: 92 Kora + 90 Hélio, com Mara (banco/pool), Íon (medição), Oz (custo).

## Decisões que ficam para o Marcelo na Onda 3 (via Agente 00)

1. Aprovar, ajustar ou rejeitar os limiares G1–G8 (são proposta, não medição).
2. Alvo de disponibilidade: existe RTO/RPO ou SLA que ele queira prometer a cliente? Sem isso, G4 não tem régua.
3. Orçamento de plataforma continua R$ 0 também na Onda 3, ou há teto para discutir alternativa B/C/D?
4. Sair do Supabase é desejo, indiferença ou proibição? Isso decide se CNPG um dia entra na conversa.
5. Destino de `charts/`: manter rotulado inativo (proposta), arquivar junto com `k8s/`/`argocd/`, ou investir em `helm lint/template` no CI para reduzir defasagem.
6. Se K8s voltar um dia: Caddy como ingress controller ou proxy no host (nunca três bordas vivas) — conecta com a matriz da ação 1.
7. Quem seria o dono operacional/on-call de um cluster, se ele existisse. Sem nome, G6/G4 não viram projeto.

## Evidência

- Arquivo: `preparacao/92-k8s-cnpg-adr.md` (este), a partir de `preparacao/92-caddy-k8s-inventario.md`.
- Gates: **NÃO EXECUTADOS** (sem Helm/Caddy/Nginx/cluster). Nenhum repo editado, clone novo, instalação, push ou PR.
- Pendência que não é minha: medição somente leitura da EC2 (pré-condição de G1/G2 e das Ondas 1–3), donos a nomear pelo Agente 00.

## Revalidação MEFESTO 18/12/2026 (main viva `6bac264e…`)

Proposta conferida contra a main viva: K8s segue arquivado/fora do caminho canônico e nenhum gatilho foi declarado disparado nesta revalidação. **Dedup:** o ADR-016 do #896 registra as divergências atuais (D3 pendente de operador/G7); esta proposta de gatilho de reabertura é o conteúdo único daqui e não decide reabertura.
