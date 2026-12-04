# SQUAD GIT — Protocolo de Integração e Operações Git

## 1. Pré-condições obrigatórias (todas, sem exceção)

Antes de qualquer célula GIT-05+ executar escrita, o coordenador comprova:

- [ ] Parecer independente `APROVADO NO ESCOPO` do Squad AUD válido para
      o **SHA exato** do candidato.
- [ ] Escopo confirmado e base de integração identificada (branch
      canônica + SHA base).
- [ ] Inventário de branches/commits e preservação (GIT-01/GIT-02)
      concluídos com manifesto e prova de recuperação.
- [ ] Deduplicação e análise de conflitos (GIT-03/GIT-04) sem pendência
      mascarada.
- [ ] Quality Gates obrigatórios identificados para o escopo.
- [ ] Autorização específica vigente para a ação pretendida
      (`templates/AUTORIZACAO_GIT.md`).

## 2. Modo leitura vs. modo escrita

- **Leitura (padrão):** GIT-01, GIT-02, GIT-03 e a fase de análise de
  GIT-04 operam sem autorização de escrita: `status`, `log`,
  `merge-base`, `diff`, `patch-id`, listagem de worktrees/refs.
- **Escrita:** commit, push, criação/atualização de PR, merge,
  criação de candidato isolado, marcação de release — cada uma exige
  autorização específica no template, com validade e escopo.

## 3. Execução por células

1. Coordenador recebe candidato aprovado pelo Squad AUD.
2. Executa GIT-01 → GIT-02 → GIT-03 → GIT-04 em modo leitura.
3. Conflitos → devolve ao owner/executor; nunca resolve mascarando.
4. Com tudo verde, solicita autorização humana para a próxima ação de
   escrita (commit/push/PR) e registra em `.agents/git-ops/`.
5. GIT-05/GIT-06 executam somente o autorizado; registram SHA real.
6. GIT-07 valida checks no SHA candidato; CI vermelho → devolução.
7. Gate humano: autorização específica para merge → GIT-08 revalida
   **tudo** (head/base, parecer, checks, proteção, conflito,
   autorização não expirada) antes de executar.
8. GIT-09 comprova preservação pós-integração; GIT-10 consolida e
   encaminha dossiê ao gate de homologação/release.

## 4. Revalidação obrigatória antes de merge (GIT-08)

- HEAD do candidato ainda é o SHA auditado?
- Base de integração não avançou de forma incompatível?
- Parecer AUD ainda válido (nenhuma alteração material)?
- Todos os checks obrigatórios verdes no SHA?
- Branch protection respeitada (sem bypass)?
- Autorização humana específica, vigente e não expirada?

Qualquer "não" → BLOQUEADO, devolução à coordenação e reauditoria se o
SHA mudou.

## 5. Preservação

- Antes de qualquer operação de risco: manifesto de refs, SHAs,
  worktrees e arquivos untracked (GIT-02/GIT-09).
- Bundle/tag/patch somente com autorização; prova de recuperação em
  cópia antes de qualquer limpeza.
- Nenhuma exclusão sem autorização específica + evidência de
  recuperabilidade.

## 6. Evidência e rastreabilidade

Cada célula registra em `.agents/git-ops/GIT-NN/`:
ref/SHA, diff, comandos exatos, exit codes, checks, autorização
utilizada e estado final. Commits devem ser coerentes e rastreáveis à
missão (referência a mission_id no corpo quando aplicável).

## 7. Templates

- Autorização por ação: `templates/AUTORIZACAO_GIT.md`
- Parecer de célula: `templates/RELATORIO_CELULA_GIT.md`
