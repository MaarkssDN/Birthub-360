Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 94 Tess — remoção de documento pessoal do repositório (LGPD, bloqueador B-13) — PR #727 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/94-remove-pdf-curriculo → main
Hash/Commit Auditado: bf09556190df0cd6bd64c4053fa0a0ae51275e37 (base main@3ca0d2eca; 1 commit; escopo: git diff 3ca0d2eca..bf095561)

## Arquivo auditado
Por regra deste parecer, **o conteúdo do documento não foi aberto nem reproduzido**; só metadados do git. Para não repetir o dado pessoal, o arquivo é identificado pelo diretório e pelo id do objeto:
- Removido: `.agents/skills/agente-analisador-de-curr…-e-preparador-de-entrevista/` + PDF de currículo de pessoa real (nome do titular no próprio nome do arquivo). Blob `413fd59679ea986d0a53f50a296728d88d357883`, 37 889 bytes.

## Verificações de Gate
- [x] P1-P4: mudança mínima, 1 arquivo.
- [x] Propriedade: `.agents/skills/**` não tem dono exclusivo na MATRIZ; a remoção é motivada por LGPD (B-13) e foi pedida pelo 00.
- [x] Segurança/LGPD (B-13): reduz a exposição atual de dado pessoal em repositório PÚBLICO (ver ressalva sobre o histórico).
- [x] Evidências: metadados do git e buscas de texto (abaixo); o PR não altera código.

## Evidências reproduzidas (auditor)
- `git diff --name-status 3ca0d2eca bf095561` → **1 linha: `D` (deleção) no PDF**; nada mais. `--numstat` → `- - ` (binário, 0 linhas de texto alteradas); `--stat` → `37889 -> 0 bytes`. Um único commit no PR (`chore(lgpd): remove PDF pessoal do skill agente-analisador-de-curriculo (B-13)`).
- O arquivo **não existe** na árvore do alvo; o diretório do skill mantém apenas o `SKILL.md`.
- **Sem referências:** `git grep -I` no alvo por qualquer parte do nome do arquivo → 0 arquivos (também 0 na base, antes da remoção); o `SKILL.md` remanescente não menciona `.pdf`, "C.V" nem anexos.
- **Sem cópias:** nenhum outro caminho da árvore alvo tem o mesmo blob (`git ls-tree -r | awk '$3==blob'` → vazio); na base era 1 ocorrência (o próprio arquivo). Nenhum outro PDF com nome de currículo/CV/resume na árvore.
- Verificação lateral do repositório: `MaarkssDN/Birthub-360` é **público** (`private=false`, `visibility=public`), com 0 forks na consulta de hoje.
- CI do SHA: 20 checks, 15 success, 3 skipped, **2 em andamento no momento da consulta, 0 falhas**. A conclusão dos 2 pendentes não foi observada por mim.
- NÃO EXECUTADO: o PR não tem código; não há teste aplicável.

## Achados e Pendências
Nenhum achado OBRIGATÓRIO no escopo do PR (remover o arquivo, e só ele).

### Registro obrigatório — o arquivo continua no histórico (DECISÃO HUMANA do Marcelo)
Esta remoção **não apaga** o documento do repositório: ele foi adicionado em `3516394b1` (2026-11-28, "docs(gov): consolidar governanca documental…"), que **está na `main`** e é alcançável por **17 branches remotas**, além das refs de PR. Quem clonou, quem tem forks (0 hoje) e os caches do GitHub podem ainda tê-lo. Só uma reescrita de histórico (por exemplo `git filter-repo` + push forçado em todas as refs), a limpeza dos objetos no GitHub (suporte) e a rotação de qualquer clone eliminam a exposição; isso invalida SHAs e PRs abertos e exige decisão e autorização expressa do Marcelo. Este parecer não a recomenda nem a autoriza. Se o Marcelo for o titular do documento e tiver consentido na publicação, a decisão pode ser outra (ele é o único que pode dizer).

### OPCIONAL / INFO
- **O-1** `scripts/qa-sweep-mobile.ts:52` usa o nome completo do titular do documento como exemplo de placeholder do formulário (`getByPlaceholder('Ex: <nome do titular>')`). É texto de interface de um script de QA, não o documento, e está fora do escopo deste PR; só registro para a decisão do Marcelo.
- **O-2** Para evitar recorrência (B-13), considerar uma regra no `secret scan`/`validate-agent-rules` que barre PDFs e outros binários em `.agents/skills/**`.

## Decisão
**APROVADO** (commit bf09556190df0cd6bd64c4053fa0a0ae51275e37).

- Verificado: exatamente 1 arquivo removido, nada além disso, zero referências e zero cópias na árvore; o conteúdo do documento não foi aberto.
- A aprovação cobre apenas a remoção na árvore; **o documento continua no histórico** (decisão do Marcelo acima).
- Qualquer alteração depois deste SHA invalida a aprovação. Este parecer não autoriza merge: é decisão do Marcelo (ordem expressa).
