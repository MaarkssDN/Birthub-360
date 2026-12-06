# DEM-20261123-001 — Relatório executivo de continuidade

## A. Estado real do projeto

**Release NO-GO.** A fotografia original precedeu qualquer escrita no repositório de origem. O checkout principal estava em `a60a76b5e284834a80cdb779d4a7576d60e67dcc`. As refs locais `main` e `origin/main` apontavam para `0d790443d10fed5c9da20394b29e43188a07b467`. A ref remota aqui é o último valor armazenado localmente. A auditoria não fez fetch.

A fotografia registrou 73 branches locais, 676 refs de rastreamento remoto, 47 worktrees e um stash em `e7032218efd6916cb3042dd1d96cc788669b7051`. O inventário encontrou 15 commits alcançáveis pelas branches locais e ausentes das refs de rastreamento remoto. O snapshot histórico `5cddf447e` existe e é alcançável pela tag anotada `backup/genesis-20261121-wt-handoff-00-snapshot`. O status de todos os 47 worktrees retornou 0. O checkout principal tinha 2 modificações e 109 arquivos não rastreados. O worktree `handoff-devin-consolidacao` tinha 6 modificações e 1 adição no índice. O worktree de P0-06 estava marcado como bloqueado pelo runtime anterior. O inventário de refs, commits alcançáveis apenas por branches locais e status por worktree está em `fotografia-git.txt`, ao lado de `audit-isolada`.

| Missão | Commit confirmado | Branch original |
|---|---|---|
| P0-01 | `03c38acb6baa8f564e75a7b44d8f553730eabdf9` | `agente/94-p0-01-format-depcruise` |
| P0-02 | `eb8e945fce77d8340fcaa6480385552ca42304eb` | `agente/99-p0-02-semgrep-sync` |
| P0-06 | `79c97218906397db9207e6e347ab98bd90fcaabd` | `agente/03-p0-06-falhas-unitarias` |
| P0-07 | `2963a0d909740b1144c6115efd7b4cbab9a6ee9c` | `agente/99-p0-07-bypass-estaticos` |

`git fsck --connectivity-only --no-dangling` com os quatro SHAs e a referência saiu 0 e sinalizou whitespace em `worktrees/onda1-bloqueadores-p0/HEAD`. `git --no-lazy-fetch rev-list --objects --missing=print --no-object-names 867533ffb eb8e945fc` não listou objetos faltantes. Isso comprova conectividade e disponibilidade do conjunto alcançável auditado. A restauração dos backups e a integridade global de todo o histórico ficam fora dessa evidência.

O checkout destacado `audit-isolada` usa o armazenamento original por alternate Git. Integrei P0-02 com `git merge --no-ff --no-edit eb8e945fc` sobre `867533ffb`, que já continha as outras três missões. Resultado `32c02d41a3bfc3539dea06b7544bb083e973d4f9`, árvore `92bc00f97c6dc8aaa93820687dafeb28644743a0`. O merge aplicou os seis arquivos de P0-02 sem conflito. A restauração local dos arquivos Postman, após habilitar `core.longpaths` no clone, deixou zero entradas no status antes da instalação dependente dos gates. Branches originais, produção e remoto permaneceram preservados.

## B. Divergências encontradas

- A fotografia anterior declara 43 worktrees antes da execução dos agentes. A contagem desta rodada foi 47. As sete alterações de `handoff-devin-consolidacao` aparecem explicitamente como seis modificações e uma adição no índice.
- `867533ffb` acrescenta a ficha de demanda ao merge local `b363f33c6`. A alegação histórica de 356 testes aprovados diz respeito a três missões. A trilha de P0-02 inclui a cadeia de correções posterior a `924017f50`.
- O protocolo complementar ainda cita o Agente 24 para revisão. O §40 do `AGENTS.md` torna o papel 09 (Silas) a autoridade. O subagente 09 revisou tecnicamente P0-01 e P0-06. O parecer formal, a independência exigida em DEC-H06 e a revisão da versão final continuam pendentes.
- O comando padrão de arquitetura verificou ownership de zero arquivos, pois a cópia isolada não possui `origin/main`. A repetição com os 20 caminhos do diff explícito `0d790443d..32c02d41` passou.
- `playwright test --list` descobriu as suítes, mas o reporter também reescreveu arquivos rastreados de `visual-regression-report/` na cópia isolada. Esses arquivos gerados ficam fora do patch de documentação.

## C. Parecer individual

### P0-02 — Em validação

A configuração de rotação do banco usa o parser associado ao `pg`. Exige verificação TLS para host remoto por padrão, trata host vazio como remoto e permite CA privada por `PGSSLROOTCERT`, que tem precedência sobre a CA lida da URL. O caminho local preserva a configuração da URL. A exceção explícita de verificação em host remoto é acompanhada de aviso. Um handshake Node TLS em loopback aceitou o certificado privado configurado e rejeitou CA incorreta e hostname divergente. Falta validar a negociação pelo cliente pg contra PostgreSQL real de teste.

O download Bitrix mantém o parâmetro de organização e envia attachment por API do Express com MIME fixo de conteúdo binário. A mudança do controlador tem revisão estática. O teste de serviço cobre tenant, estado e formatos com mocks e arquivos locais, e a bateria Bitrix passou com 70 testes. Faltam evidências HTTP dos novos cabeçalhos e do escopo tenant a tenant de ponta a ponta. O sanitizador inclui múltiplas passagens limitadas e degrada para texto escapado quando a saída não estabiliza. A lógica trabalha com reconhecimento textual de tags e atributos. O aceite de HTML requer revisão com parser e verificação de como o conteúdo persistido é consumido, especialmente para atributos com valores normalizados pelo navegador. O diff remove a dependência de supressão na alteração de download. O Semgrep 1.186.0 resolveu os perfis do workflow no Windows, mas o processo semgrep-core falhou antes de enumerar os arquivos. A repetição fora do sandbox devolveu o mesmo exit 2. O gate permanece bloqueado e deve ser repetido no runner Linux.

### P0-06 — Em validação

A correção restaura a proteção de mensagens 5xx com `env.NODE_ENV` validado e leitura defensiva de Accept. Os testes exercitam formato RFC 7807, mascaramento, contagem de erasure e contrato HTTP com 404 indistinguível. O teste de contrato HTTP usa erro injetado e a suíte de serviço verifica os filtros via mock. Isolamento real exige banco de testes. O uso de `originalUrl` em `instance`, inclusive com query, é pré-existente e tem handoff para revisão de minimização. A medição V8 direcionada de `errorHandler.ts` registrou 93,33% de statements, 85,39% de branches, 100% de funções e 95,52% de linhas. Os pisos unitários V8 globais são 28% statements, 25% branches, 23% functions e 29% lines, com pisos adicionais por domínio. Ausência de regressão depende do resultado integral e da comparação com a base.

### P0-07 — Bloqueado na borda

O Express aplica a guarda antes do estático e monta autenticação nos prefixos protegidos. A suíte existente passou no Windows/NTFS e verifica comportamento HTTP, rotas públicas da SPA e assets públicos. Os testes de casos Windows com fixtures não substituem prova sobre os atributos efetivos do volume NTFS. A configuração versionada do nginx, em `nginx/birthhub360.conf`, aponta o root para `dist` e usa `try_files` no fallback. O build contém `dist/tools` e `dist/design-lab`. A configuração versionada não encaminha esses caminhos pelo controle de acesso do Express. `vercel.json` também usa `dist` como saída, com deploy Git desativado. A topologia ativa não foi inspecionada. O aceite exige evidência defensiva com o proxy e sistema de arquivos reais usados no release, mantendo SPA, APIs e assets legitimamente públicos.

### P0-01 — Compatibilidade estática verificada

A reexportação do resolvedor Bitrix pelo barrel preserva a implementação única da allowlist e remove o import direto em `LeadUseCases`. P0-02 muda `bitrix.routes.ts`, sem sobreposição com esse trecho. Formatação, lint, build, TypeScript e dependency-cruiser passaram no candidato. O debt DEBT-0006 ainda precisa de prova de regressão do fallback do backend para allowlist vazia, tenant negado e tenant permitido. A suíte integral é necessária para conclusão sobre regressões.

## D. Riscos e decisões humanas

- **Docker TCP 2375 — exposição LAN crítica contida no teste independente.** A ficha anterior registrou acesso sem TLS. Em 23/11, o operador informou a remoção do portproxy e da regra permissiva, o bloqueio explícito no firewall, a escuta remanescente em loopback e 24 containers em operação. A primeira prova TCP apresentada saiu do próprio host Samsung. A verificação independente a partir da máquina MARKS confirmou o bloqueio na LAN. A rotação e a validação do cliente Docker via SSH continuam pendentes.
- O npm audit com rede retornou 2 entradas moderadas da mesma cadeia OpenTelemetry, sem entradas altas ou críticas nessa execução. O lockfile é idêntico ao da base. O achado envolve exposição de dados sensíveis via instrumentação HTTP e precisa de análise do uso efetivo e da política de waivers.
- Permanecem para decisão do orquestrador as questões históricas de auditor independente, política para repositório público e secret scanning, governança dos waivers, `SwarmAuditLog` no #487, possível redundância do #511, encaminhamento de Genesis e autorização futura de promoção. A sessão não consultou o estado atual dos PRs nem alterou a infraestrutura.
- O harness de integração e E2E pode provisionar serviços via Docker e migrar banco. O daemon local e os serviços isolados não estavam disponíveis. Um sufixo `_test` não comprova isolamento do servidor.

## E. Plano de continuidade e condições para GO

1. Preservar as provas de contenção do TCP 2375, validar Docker via SSH para os clientes legítimos e definir rotação com o responsável. Confirmar a topologia real de entrega e fechar a lacuna da borda.
2. Executar, na revisão candidata, suíte unitária completa e cobertura, handshake TLS com CA privada, gate Semgrep, varredura forte de segredos e validação defensiva em Windows/NTFS e Linux. Classificar falhas persistentes comparando com `0d790443d`.
3. Provisionar PostgreSQL, Redis, browser e demais dependências estritamente em ambiente efêmero separado. Rodar integração, E2E e regressão visual com os baselines existentes. A listagem Playwright descobriu 165 E2E e 88 visuais, sem executar os testes.
4. Obter parecer formal independente do Agente 09 sobre o SHA exato, com todos os gates obrigatórios resolvidos e evidência dos critérios dos handoffs. A partir daí o orquestrador decide eventual promoção.

[Handoff com responsáveis e critérios](../../.agents/handoffs/00-para-squads-continuidade-p0-20261123.md)

## Registro de comandos e resultados

As verificações abaixo usam a árvore `32c02d41`, salvo indicação. Logs individuais estão no diretório pai da cópia de auditoria. Node 22.23.5 e npm 10.9.9. O lockfile foi instalado com scripts de instalação desativados. Depois foi gerado o cliente Prisma na própria cópia, utilizando o binário local já existente. A inspeção defensiva usou os testes existentes e leitura dos diffs.

| Comando | Evidência |
|---|---|
| `git --no-optional-locks status --porcelain=v1 -uall` por worktree, `git worktree list --porcelain`, `git for-each-ref`, `git log --branches --not --remotes`, `git reflog show refs/stash` | `fotografia-git.txt`, origem somente leitura |
| `git show`, `git diff`, `git ls-tree` e `git grep` sobre a referência e as quatro missões | Revisão de ancestralidade, governança e caminhos nas seções A–C |
| `git -c fetch.recurseSubmodules=false --no-lazy-fetch fsck --connectivity-only --no-dangling 867533ffb 03c38acb6 eb8e945fc 79c972189 2963a0d90` | Exit 0, aviso de whitespace em HEAD de outro worktree |
| `npm.cmd ci --offline --ignore-scripts --no-audit --no-fund` | Exit 1, esbuild ausente no cache |
| `npm.cmd ci --ignore-scripts --no-audit --no-fund` | 2.308 pacotes instalados |
| `node_modules/.bin/prisma.cmd generate` | Primeiras tentativas bloqueadas por acesso ao cache e DNS. Exit 0 com `PRISMA_SCHEMA_ENGINE_BINARY` apontando para o engine local. |
| `git diff --check 0d790443d HEAD` | Exit 0 |
| `npm.cmd run format:check` e `npm.cmd run lint` | Exit 0 nos dois. Lint emitiu avisos. |
| `node_modules/.bin/tsc.cmd --noEmit` | Exit 0 |
| `npm.cmd run test:architecture` | Exit 0. Depcruise analisou 2.021 módulos e 6.638 dependências. Avisos sobre baseline e limitação inicial de ownership. |
| `npm.cmd run verify:ownership -- --files "$files"` com a lista CSV do diff base–candidato | Exit 0, 20 caminhos |
| `npm.cmd run build` | Exit 0, 296 entradas no precache PWA |
| `npm.cmd audit --json` | Primeira tentativa com rede bloqueada. Repetição conectada saiu 1 com dois registros moderados. |
| `bash.exe scripts/security/secret-scan-diff.sh 0d790443d` | Git Bash não inicializou. Os quatro padrões foram reaplicados ao mesmo diff via PowerShell, 0 categorias com correspondências. Gitleaks não disponível. |
| `node_modules/.bin/playwright.cmd test --list` e `node_modules/.bin/playwright.cmd test -c playwright.visual.config.ts --list` | Exit 0, descoberta apenas |
| `docker.exe -H npipe:////./pipe/docker_engine version` e `wsl.exe --list --quiet` | Pipe ausente, WSL com acesso negado. Sem chamada ao Docker remoto. |

### Evidências direcionadas

- `node_modules/.bin/vitest.cmd run -c vitest.unit.config.ts --no-file-parallelism emailSanitizer emailReply.webhook credentialScriptGuards frontend.staticBypass errorHandler dataSubjectErasure accountIntelligence.routes.contract round-robin nextBestAction` no candidato. Primeira execução, antes de Prisma gerado e sem acesso efetivo ao loopback, terminou com 136 falhas e 96 testes aprovados. A repetição com `NODE_ENV=test` e `CI=true`, Prisma gerado e loopback disponível, terminou com **314/314 testes e 15/15 arquivos**, exit 0. O filtro e o ambiente desta rodada têm escopo próprio.
- `git cat-file commit` e recomputação do SHA-1 com o cabeçalho Git `commit <comprimento>\0` verificaram os quatro commits, a ficha `867533ffb` e o candidato `32c02d41`. Exit 0.
- `git diff --exit-code 0d790443d 32c02d41 -- package-lock.json` saiu 0. O volume Windows usado no reteste reportou NTFS via `System.IO.DriveInfo.DriveFormat`. A consulta de informações avançadas com `fsutil` foi negada. A configuração 8.3 e o comportamento equivalente em Linux continuam sem prova.
- `npm.cmd run test:integration`, `npm.cmd run test:e2e` e `npm.cmd run test:visual` ficaram bloqueados pela falta de infraestrutura isolada confirmada. Os scripts de migração, as rotinas de rotação de credenciais e as atualizações de baselines não foram disparados.
- Comparação `node_modules/.bin/vitest.cmd run -c vitest.unit.config.ts --no-file-parallelism backup-encrypted-verify-crypto dsrRequest.service`, com `NODE_ENV=test` e `CI=true`, em `0d790443d` e `32c02d41`. Em ambos, 6 aprovações e 4 falhas, exit 1. As quatro falhas iguais estão em `backup-encrypted-verify-crypto.test.ts`, onde a invocação de Bash não forneceu stdout/stderr esperados. O script e a suíte estão idênticos no diff. `dsrRequest.service` passou nas duas árvores.
- `node --experimental-strip-types .audit-cache/tls/handshake.mts`, após gerar certificados descartáveis com `CertificateRequest` no checkout isolado. O teste usa o SSL retornado por `resolveDbSsl` em TLS real no loopback. CA correta autorizada, CA incorreta e hostname divergente rejeitados, exit 0. A fixture não inclui SQL, pg wire protocol ou acesso a banco.

### Suíte integral, cobertura e SAST

| Comando no candidato | Situação |
|---|---|
| `npm.cmd run test:unit`, com `NODE_ENV=test` e `CI=true` | `gate-unit.log` registrou execução parcial e falhas de backup. O processo não devolveu resumo final nesta sessão. |
| `node_modules/.bin/vitest.cmd run -c vitest.unit.config.ts --maxWorkers=4 --reporter=dot`, com `NODE_ENV=test` e `CI=true` | Segunda execução integral. Saída contínua em `gate-unit-rerun.log`. |
| `npm.cmd run coverage:unit -- --no-file-parallelism`, com `NODE_ENV=test` e `CI=true` | V8 iniciou. A execução registrou falhas em `Landing360.test.tsx`. O relatório de cobertura e a atribuição dessas falhas à base ou candidato dependem de resultado integral e comparação em ambiente estável. Saída em `gate-coverage.log`. |
| `python -m pip install --target .audit-cache/semgrep semgrep` | Instalação concluída com Semgrep 1.186.0 para Windows. |
| `python -m pip install --target .audit-cache/semgrep-pinned semgrep==1.186.0 opentelemetry-instrumentation-requests==0.58b0 opentelemetry-instrumentation-threading==0.58b0` | Tentativa isolada com versões compatíveis para reduzir o backtracking do pip. |

- `node_modules/.bin/vitest.cmd run -c vitest.unit.config.ts --no-file-parallelism src/features/integrations/bitrix/service/__tests__/extraction.test.ts src/features/integrations/bitrix/__tests__/bitrix.api.unit.test.ts src/features/integrations/bitrix/__tests__/bitrix.webhook.test.ts`, com `NODE_ENV=test` e `CI=true`, passou com **70/70 em 3 arquivos**, exit 0.
- `git bundle create ../candidato-p0.bundle HEAD ^0d790443d` e `git bundle verify ../candidato-p0.bundle` produziram e validaram a entrega incremental. Os dois pré-requisitos estão disponíveis pela base `0d790443d`.
- `node_modules/.bin/vitest.cmd run -c vitest.unit.config.ts --no-file-parallelism --coverage --coverage.include=src/shared/middlewares/errorHandler.ts --coverage.reporter=text --coverage.reportsDirectory=.audit-cache/coverage-p0-06 errorHandler`, com `NODE_ENV=test` e `CI=true`. Exit 0. Escopo de cobertura limitado ao middleware, com saída em `gate-coverage-p006.log`.
- Semgrep 1.186.0 via `python -c`, carregando a instalação local com `site.addsitedir` e apontando logs/configuração para `.audit-cache`. Argumentos `scan --config p/typescript --config p/nodejs --config p/secrets --error --metrics=off --exclude node_modules --exclude dist --exclude tests src server.ts worker.ts scripts`. Lançamentos iniciais encontraram problemas de PATH e acesso ao diretório de perfil. Após corrigir o ambiente, o engine falhou antes da seleção dos alvos. O mesmo resultado ocorreu na repetição autorizada fora do sandbox, exit 2. Evidências `gate-semgrep-result.log` e `gate-semgrep-retry.log`.

### Verificação independente do Docker TCP 2375

Em 23/11/2026 às 11:21:13 -03, esta sessão executou
`Test-NetConnection -ComputerName 192.168.0.116 -Port 2375 -InformationLevel Detailed`
e repetiu o comando com `-Port 22`. A origem foi MARKS, Ethernet,
`192.168.0.169`. O destino foi Samsung, identificado como DESKTOP-DL9URO6.
O ping respondeu, 2375 retornou `TcpTestSucceeded: False` e 22 retornou
`TcpTestSucceeded: True`. A combinação corrobora o bloqueio desde outra máquina
da LAN e a disponibilidade TCP do SSH. Evidência em `gate-docker-lan-independente.log`.

O relato do operador informa escuta 2375 residual em `127.0.0.1` e `::1` e
estima exposição entre 02/11 e 23/11. O handoff histórico localizado no checkout
original estava marcado como resolvido e descrevia verificação anterior a 23/11.
O arquivo de run de 23/11 citado pelo operador não apareceu no checkout principal
inspecionado. O teste desta sessão complementa o relato contemporâneo com prova
direta e uma origem identificada. A infraestrutura ficou intacta durante o teste.
A prova tem escopo de LAN a partir de MARKS. A saúde dos workloads consta do
relato do operador. Uso autenticado da API Docker via SSH, investigação da janela
anterior e rotação credencial ainda pedem evidência própria.

## A–E. Continuidade após o aceite da contenção

### A. Estado

Docker TCP 2375 pela LAN **CONTIDA**. Comprometimento anterior **NÃO DESCARTADO**. Rotação **PENDENTE**. Docker via SSH **NÃO VALIDADO**. Produto **NO-GO**. O teste de MARKS comprova bloqueio pela LAN naquele ponto e momento. O orquestrador aceitou esse resultado. O relato do operador descreve escuta residual em loopback e saúde dos containers. A investigação histórica tem escopo próprio. A tentativa SSH nova, com host key registrada, modo batch e autenticação por chave, devolveu exit 255. Nenhuma alteração no Samsung foi executada nesta auditoria.

### B. Borda nginx e diferença entre as revisões

Em `32c02d41`, `nginx/birthhub360.conf` define `root` para `dist` e usa `try_files $uri $uri/ /index.html` no fallback. O include de site lê também `conf.d` na instalação Linux. A configuração versionada examinada usa um `root` próprio somente para ACME e não declara alias para os dois diretórios protegidos. O build original materializa ambos em `dist`. Portanto, nessa configuração versionada, o nginx pode entregar o arquivo diretamente, fora do Express. A configuração realmente instalada em produção permanece pendente de coleta autorizada.

A revisão local isolada `b96f3fd5d6eaa8e09bd08b0607b5c4a531e92de1` mantém os diretórios protegidos fora de `dist` e os copia separadamente na imagem do servidor. O nginx encaminha os namespaces protegidos ao Express. O Vite mantém os outros assets. O service worker exclui a navegação protegida do fallback e dá precedência a rede nesses namespaces. A entrega estática sem Node não contém os arquivos protegidos. Antes de promover, revisar os artefatos antigos, a limpeza do diretório publicado, caches legados e a topologia de cada borda. Confirmar segregação de quaisquer artefatos de servidor emitidos no mesmo `dist`.

O nginx 1.30.7 para Windows e o nginx Debian no WSL executaram a configuração do candidato, com somente portas, raiz e upstream adaptados ao fixture em loopback. Cinco pedidos protegidos receberam 401 do upstream sintético, incluindo variações de capitalização, nome codificado e separador repetido. Duas chamadas com credencial sintética receberam os bytes do fixture. Asset público, SPA, rota pública `/app/tools` e API de saúde responderam 200. `gate-nginx-edge-retry.log` e `gate-linux-nginx.log` saíram 0. As três suítes do Express no checkout de borda passaram 194/194 em `gate-edge-vitest-retry.log`. O build Windows do SHA de borda saiu 0 e a inspeção confirmou ausência dos dois diretórios em `dist`, presença das fontes protegidas fora dele e presença do index, favicon e service worker. O precache contém 247 entradas. A prova posterior inclui autenticação real em laboratório. A implantação efetiva permanece fora do aceite.

### C. Pareceres

| P0 | SHA examinado | Parecer atual |
|---|---|---|
| P0-01 | `03c38acb6` e `32c02d41` | Compatibilidade estática e evidência direcionada. Falta aceite de regressão integral. |
| P0-02 | `eb8e945fc` e `32c02d41` | Agente 09, **APROVADO no escopo técnico**. TLS via pg/PostgreSQL, Semgrep, Bitrix 70/70 e provas adicionais do contrato HTTP e da Timeline React. |
| P0-06 | `79c972189` e `32c02d41` | Agente 09, **BLOQUEADO** no aceite global. Seleção 314/314, cobertura de linhas do errorHandler 95,52%. Quatro falhas de backup ocorreram na base e no candidato no Windows. |
| P0-07 | `2963a0d90`, `32c02d41`, `b96f3fd5` e `c286185c` | Agente 09, **BLOQUEADO no aceite integrado**. Defesa validada em fixture e build. Autenticação real pelo nginx passou em laboratório. Pendem imagem final, topologia efetiva e transição de caches. |

### D. Riscos e decisões humanas

O [registro de riscos](../../.agents/runs/2026-11-23-riscos-continuacao-p0.md) separa o encerramento da contenção das decisões de recuperação. O [plano de rotação](../security/runbooks/P0-2375-PLANO-DE-ROTACAO-20261123.md) lista impacto, consumidores, troca e recuperação. Mudanças criptográficas exigem verificação de migração e ensaio de restauração antes de trocar chaves. O endpoint TCP 2375 permanece bloqueado.

### E. Entrega e condição para GO

1. Confirmar a topologia efetiva e revisar a correção de borda. Tratar arquivos estáticos de releases anteriores e caches legados dentro da janela autorizada.
2. Comparar resultados no Linux entre `0d790443d`, `32c02d41` e a revisão de borda conforme o gate. Obter unitários globais, integração, E2E e Semgrep com logs e SHAs. Reabrir os pareceres do Agente 09 se surgirem novas evidências.
3. Preservar o original em `audit-isolada`. A correção de borda está em `audit-edge`. `correcao-borda-p0.bundle` e `correcao-borda-p0.patch` dependem de `32c02d41`. `documentacao-p0.patch` é independente do patch de implementação. Nenhuma dessas entregas promove a revisão.

### Evidência Linux e revisão após os testes iniciais

- O WSL 2 `BirthubP0Audit` usa Debian Bookworm exclusivo do workspace, Node 22.23.5, PostgreSQL 15 com pgvector, Redis e Meilisearch 1.12. Os checkouts de teste foram materializados a partir dos bundles. O lockfile idêntico permitiu reutilizar as dependências Linux na comparação. O primeiro `npm ci` saiu 1 por `ECONNRESET`. A repetição com `--prefer-offline --maxsockets=5` saiu 0 e gerou Prisma Cliente 7.10.0.
- Semgrep 1.186.0 no Linux, com os perfis `p/typescript`, `p/nodejs` e `p/secrets`, `--error` e concorrência limitada a 2. Base `0d790443d` saiu 1 com dois alertas, sobre política TLS e escrita direta na resposta Bitrix. `32c02d41` e `b96f3fd5` saíram 0 com zero alertas. Houve avisos de parsing parcial. Logs `gate-linux-semgrep-{base,candidate,edge}.log`.
- `gate-linux-pg-tls.log` saiu 0 no candidato `32c02d41`. Cliente `pg` confirmou TLS no PostgreSQL isolado, aceitou a CA de teste correta e rejeitou CA e nome incorretos.
- A revisão independente de `b96f3fd5` identificou que o service worker avalia pathname e query juntos na denylist. A raiz protegida com query poderia receber o shell SPA antes do upstream. A revisão sucessora `c286185c13bca42ff70c5c95bd15495ec44e794a` cobre esse caso, delimita a regra de rede à origem e ao namespace correto e aplica `Cache-Control: private, no-store` aos arquivos autenticados. A configuração nginx permaneceu idêntica. A regressão do Express no novo SHA saiu 0, 194/194, em `gate-edge-final-vitest.log`.
- `correcao-borda-final-p0.bundle` e `correcao-borda-final-p0.patch` contêm a entrega acumulada `32c02d41..c286185c`. Os artefatos intermediários de `b96f3fd5` e suas evidências ficam preservados.
- O contrato direcionado P0-02 em `32c02d41` passou 5/5. Usou o router e RBAC Express reais com serviço Bitrix, identidade e auditoria sintéticos. Validou CSV/XLSX/JSON como download binário, nome UTF-8 via `Content-Disposition`, rejeição sem autenticação ou de formato inválido e escopo de organização na chamada de serviço. A Timeline real renderizou como texto o HTML benigno vindo do sanitizador. A primeira fixture comparava o nome literal de fallback. A repetição decodificou o cabeçalho conforme o formato e saiu 0. Logs `gate-p002-contract.log` e `gate-p002-contract-retry.log`. O [parecer P0-02](../../.agents/reviews/09-dem-20261123-001-p0-02.md) aprova o escopo técnico.
- Em `c286185c` passaram os builds Windows e Linux, o teste do service worker gerado nas duas plataformas e nova matriz nginx com seis pedidos protegidos anônimos, dois autenticados com fixture e quatro públicos. A validação do service worker executou o código gerado com instrumentação de Workbox e conferiu precache, denylist e a política de rede. Semgrep no SHA final saiu 0 com zero alertas. O [parecer P0-07](../../.agents/reviews/09-dem-20261123-001-p0-07.md) registra as condições de aceite integrado.
- A comparação focal Linux executou backup criptográfico e DSR com `vitest run -c vitest.unit.config.ts --no-file-parallelism backup-encrypted-verify-crypto dsrRequest.service`. Base `0d790443d` e candidato `32c02d41` passaram 10/10 em dois arquivos cada. Os quatro resultados Windows anteriores se repetiram entre os SHAs e passaram na comparação Linux. Não há evidência de regressão nesses casos.
- TypeScript `--noEmit` no SHA final `c286185c` saiu 0 em `gate-edge-final-types.log`.
- Teste integrado de borda no SHA `c286185c`, com nginx 1.22.1 Debian, mounts reais do Express, Better Auth com cadastro/login local e segundo PostgreSQL sintético `prospectoredge_test`. A SPA e favicon ficaram públicos. Os dois arquivos protegidos responderam 401 sem sessão e 200 com sessão. Os bytes conferiram com a fonte e o cabeçalho foi `private, no-store`. A primeira execução comprovou os asserts e saiu 124 no encerramento do fixture. A repetição com política de proxy de loopback e encerramento explícito saiu 0 em `gate-linux-live-nginx-final.log`. A imagem Docker e a topologia instalada ainda exigem validação.
- Suíte unitária Linux integral de `32c02d41`, executada via `vitest run -c vitest.unit.config.ts --reporter=dot --coverage`, com `VITEST_MAX_WORKERS=4`. Total 8.111 em 988 arquivos. Passaram 8.104, falharam 6 e 1 ficou ignorado, exit 1. As falhas ocorreram em `ModuleAgentWidget.stream` (asserção), `Landing360` (quatro timeouts) e `Landing360Impeccable` (um timeout). A cobertura global foi 55,98% statements, 48,10% branches, 49,90% funções e 56,93% linhas. A cobertura de `errorHandler.ts` manteve 95,52% de linhas e 85,39% de branches. O diff dos arquivos dessas três suítes e das implementações diretas examinadas ficou vazio. Isso deixa a atribuição dependente de reprodução, além da comparação focal de backup/DSR já concluída.
- Reexecução focal Linux sem cobertura concorrente dessas três suítes, com `--no-file-parallelism`, em `0d790443d` e `32c02d41`. Saíram 1 nas duas revisões, com 38/41 aprovados e os mesmos três timeouts de `Landing360` nos pilares, modal e hero. São falhas reproduzidas na base. As outras três falhas da rodada global não se repetiram nesse recorte e permanecem inconclusivas para atribuição. Evidências `gate-linux-unit-failures-{base,candidate}.log`.
