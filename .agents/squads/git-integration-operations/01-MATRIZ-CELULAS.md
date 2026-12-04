# SQUAD GIT — Matriz das Dez Células de Integração

Cada célula `GIT-NN` é uma função especializada de operação Git. O código
da célula **não é um ID de agente oficial**: executores são agentes
existentes mobilizados pelo coordenador, sempre com autorização
específica por ação de escrita.

## 1. Coordenação

| Papel | Designação | Estado |
|:---|:---|:---:|
| Coordenador do Squad GIT | **PENDENTE DE RATIFICAÇÃO** — proposta: Agente 94 (Tess, CI/CD e Operações Git/Deploy) ou designação direta do Orquestrador Humano | PENDENTE |
| Coordenação operacional interina | Agente 00 (Astra) — apenas para a missão de institucionalização | ATIVO (escopo limitado) |
| Executor natural das células operacionais | Agente 94 (Tess) + especialistas do Squad 100 (célula 04 e demais por domínio) | MOBILIZÁVEL |

## 2. Matriz de células

| Célula | Nome | Escopo | Agentes habilitados | Especialistas mobilizáveis | Ownership de evidências |
|:---:|:---|:---|:---|:---|:---|
| GIT-01 | Inventário de branches e commits | Mapear origem, ancestralidade, commits órfãos e divergências (status/ref/heads/tags/log/merge-base em modo seguro) | 00 (Astra), 94 (Tess) | 110 Frederico, 128 Beatriz | `.agents/git-ops/GIT-01/` |
| GIT-02 | Worktrees e preservação | Inventariar árvores, paths reais, untracked, alterações; bundle/patch/tag quando autorizado; prova de recuperação em cópia | 00 (Astra), 94 (Tess), 02 (Bento) | 122 Daniel | `.agents/git-ops/GIT-02/` |
| GIT-03 | Diff e deduplicação | Comparar base/candidato/main; patch-id/diff sem depender só de SHA; classificar incorporado/corrigido/rejeitado/preservado/residual | 94 (Tess), 21 (Zara) | 101 Rafael, 128 Beatriz | `.agents/git-ops/GIT-03/` |
| GIT-04 | Conflitos e candidato isolado | Identificar conflitos e ownership; criar candidato isolado somente com autorização; solução pelo executor/owner — nunca mascarar conflito | 00 (Astra), 94 (Tess) | 103 Breno, 128 Beatriz | `.agents/git-ops/GIT-04/` |
| GIT-05 | Commits e rastreabilidade | Verificar staging/escopo/mensagem/origem/SHA/logs/ausência de segredos; commit apenas se autorizado, sem reescrever histórico | 94 (Tess) | 111 Valentina | `.agents/git-ops/GIT-05/` |
| GIT-06 | Pull Requests | Verificar branch canônica, base/head, duplicidade, draft/ready, título, descrição, risco, critérios e parecer; abrir/atualizar somente com autorização específica | 94 (Tess), 20 (Ciro) | 111 Valentina | `.agents/git-ops/GIT-06/` |
| GIT-07 | GitHub Actions e gates | Consultar runs/check suites/logs; comparar main/candidato; distinguir regressão, falha herdada, infra e workflow inválido; CI vermelho bloqueia | 94 (Tess), 95 (Íon), 99 (Vito) | 110–112 | `.agents/git-ops/GIT-07/` |
| GIT-08 | Merge controlado | Executar **somente** após autorização vinculada ao SHA: revalidar head/base, parecer, checks, proteção, conflito e autorização não expirada | 94 (Tess), 00 (Astra) | 112 Miguel, 129 Henrique | `.agents/git-ops/GIT-08/` |
| GIT-09 | Preservação e recuperação pós-integração | Validar tags/bundles/patches, registrar origem/resultado, inventariar alterações locais; limpeza somente após autorização e prova de recuperação | 94 (Tess), 19 (Bruno) | 122 Daniel, 130 Joana | `.agents/git-ops/GIT-09/` |
| GIT-10 | Release e encerramento | Consolidar integração: verificar main resultante, checks, versionamento, changelog, riscos, evidências e rollback; release/deploy exige autorização própria | 00 (Astra), 94 (Tess), 90 (Hélio) | 128–130 | `.agents/git-ops/GIT-10/` + dossiê de release |

## 3. Checklist comum a todas as células (do pacote institucionalizado)

- [ ] Identidade, independência e escopo confirmados.
- [ ] Parecer independente válido para o SHA (exceto células de
      inventário/preservação pré-candidato, que operam em modo leitura).
- [ ] Autorização específica para cada ação de escrita.
- [ ] Tabela ref/SHA/diff/comandos/checks/estado com evidência real.
- [ ] Qualquer alteração material invalida parecer e retorna ao
      coordenador para reauditoria.
- [ ] Nenhuma ação fora de escopo, destrutiva ou sem autorização.

## 4. Sequência e gates internos

| Etapa | Células | Gate de saída |
|:---|:---|:---|
| Inventário e preservação | GIT-01, GIT-02 | Manifesto de refs/SHAs e prova de recuperação |
| Dedup e conflitos | GIT-03, GIT-04 | Classificação sem duplicação; conflitos com owner |
| Preparação | GIT-05, GIT-06 | Commits rastreáveis; PR real com URL/SHA |
| Gates de CI | GIT-07 | Todos os checks obrigatórios verdes no SHA |
| Integração | GIT-08 | Autorização humana específica válida + SHA resultante |
| Pós-integração | GIT-09, GIT-10 | Preservação comprovada; dossiê para gate de release |

## 5. Escalonamento

- Falha de check/CI → GIT-07 → owner do workflow/código (handoff).
- Conflito não resolvido → GIT-04 → executor/owner; persistindo →
  coordenador do squad → Astra.
- Autorização ausente/expirada ou ação destrutiva → Orquestrador Humano.
- SHA alterado → bloqueio imediato + reauditoria Squad AUD.
