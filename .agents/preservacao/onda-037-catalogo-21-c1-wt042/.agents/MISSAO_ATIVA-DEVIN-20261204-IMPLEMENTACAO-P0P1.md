# MISSAO_ATIVA — NEXUS PRIME · CONSOLIDAÇÃO GLOBAL BIRTHUB 360

- MISSÃO_ID: **B360-MISSAO-NEXUS-PRIME-001** (NEXUS PRIME)
- NOME: NEXUS PRIME — consolidação técnica, funcional, operacional e arquitetural; saneamento de pendências, segurança, preservação, integração e homologação global do BIRTHUB 360.
- ORDEM: missão formal emitida pelo orquestrador humano em 2026-12-04 (texto integral com 12 determinações).
- DATA: 2026-12-04 · EXPIRAÇÃO: renovação por onda/missão
- MISSÃO ANTERIOR (mesma sessão, absorvida): B360-DEVIN-IMPLEMENTACAO-P0P1-20261204 — os 5 subagentes despachados continuam sob esta missão.
- PAPEL DESTA SESSÃO (Devin): coordenador de execução + executor em worktrees exclusivas. Agente 00 (Astra) permanece coordenador global de governança; Agente 94 (Tess) detém ownership Git/CI; Agente 09 (Silas) é auditor independente — nenhum trabalho será autocertificado.
- BASE DE REFERÊNCIA: `origin/main` = `1aaebb82bc86bbafe7c1104cb9ddc3c7b14da2b3` (a ser reconciliada por tarefa — ver §3 da ordem).
- REGIME: AUDITAR → CORRIGIR → IMPLEMENTAR → TESTAR → INTEGRAR → REAUDITAR → CONSOLIDAR.
- PROIBIÇÕES ABSOLUTAS (sem autorização expressa): push, merge na main, force-push, reset destrutivo, clean/gc/prune, exclusão de branches/worktrees/stashes, deploy, produção, rotação de credenciais, mudança de visibilidade do repo, aprovação de decisões estratégicas em nome do humano.
- NO-GO GLOBAL: vigente. Nada é homologado para produção por esta missão.
- ESCOPO: integral dos blocos A–J do `PROXIMOS-100-PLANOS-BIRTHUB360.md` + pendências adicionais encontradas na reconciliação.
- INTERSEÇÃO AURORA UNITY (B360-MISSAO-AURORA-001): Bloco J subordinado aos gates/ownership do Design System; nenhuma refatoração visual concorrente.
- ENTREGÁVEIS DESTA SESSÃO:
  1. `PROXIMOS-100-PLANOS-BIRTHUB360.md` → substituído por inventário reconciliado com IDs únicos e campos completos (quantidade real, sem forçar 100).
  2. `NEXUS-PRIME-DELIBERACOES.md` — consolidação de todas as decisões que exigem o humano (contexto, alternativas, riscos, recomendação, desbloqueios).
  3. `NEXUS-PRIME-ONDAS.md` — plano de ondas (até 8 subagentes/onda) com ownership, escopo, gates e rollback.
  4. `NEXUS-PRIME-RELATORIO-MESTRE.md` — relatório vivo da missão (progressão real por estágio, não só contagem).
- LEVAS EM CURSO: 5 subagentes P0/P1 (sanitizer-pii, stop-whatsapp, voz-b07, bitrix-sync-ttl, featureflag-p2021) — worktrees `C:\Users\Marcelo\birthub-wt\devin-*`, branches `devin/20261204-*`.
- STATUS: EM EXECUÇÃO

## Registro de sessão — 2026-12-04 (retomada Agente 00 / Devin Desktop)

- MISSÃO: B360-MISSAO-NEXUS-PRIME-001 — retomada do lock existente (mesma missão; nenhum lock concorrente criado).
- PACOTE: `C:\Users\Marcelo\Desktop\MISSÕES BIRTHUB 360\BIRTHUB360_NEXUS_PRIME_PROMPTS` — 108/108 arquivos TXT validados contra `99_MANIFESTO_SHA256.txt` (0 divergências, 0 extras).
- ONDAS: NP-O01..NP-O12 conforme `03_MATRIZ_DE_ONDAS_E_COBERTURA.txt`; IDs NP-Oxx são provisórios do pacote.
- BASE VERIFICADA: `origin/main` = `1aaebb82bc86bbafe7c1104cb9ddc3c7b14da2b3` (confirmado via `git rev-parse`; evidência histórica do pacote agora verificada).
- WORKTREES P0/P1 (estado real 2026-12-04): `devin-sanitizer-pii`, `devin-stop-whatsapp`, `devin-voz-b07`, `devin-featureflag-p2021` existem, limpas, HEAD = base, **zero trabalho commitado**; `devin-bitrix-sync-ttl` não existia → worktree/branch criados nesta sessão.
- RISCO PREFLIGHT: `devin-stop-whatsapp` e `devin-voz-b07` têm `node_modules` como **symlink para o node_modules do checkout principal** — proibido `npm install/ci` nessas worktrees; testes podem usar deps compartilhadas (mesmo SHA/lockfile). `devin-sanitizer-pii` tem node_modules real; `devin-featureflag-p2021` sem node_modules (instalação isolada necessária ou BLOQUEADA se exceder tempo).
- CHECKOUT PRINCIPAL `D:\Github\Birthub-360`: em branch `onda-037-catalogo-21-c1` com working tree sujo — **não tocar** (regra: nunca tocar checkout principal).
- ENTREGÁVEIS JÁ EXISTENTES (sessão anterior, verificados): `C:\Users\Marcelo\Desktop\NEXUS-PRIME-INVENTARIO-RECONCILIADO.md` (112 itens: 100 originais + NX-X01..X12), `NEXUS-PRIME-DELIBERACOES.md` (DEL-01..15), `PROXIMOS-100-PLANOS-BIRTHUB360.md` (fonte bruta, 100 itens).
- ENTREGÁVEIS PENDENTES: `NEXUS-PRIME-ONDAS.md`, `NEXUS-PRIME-RELATORIO-MESTRE.md`.
- GATES: NO-GO global vigente. Sem push, merge main, deploy, produção, rotação de credenciais, mensagens/chamadas reais, exclusões destrutivas. Git/CI via Agente 94 (Tess); auditoria via Agente 09 (Silas).
- ONDAS FUTURAS (NP-O03..O12): preparadas, NÃO executadas — dependem dos gates da matriz; exceções somente com prova de independência + lock/ownership.
- PRÓXIMO PASSO: executar NP-O02 (5 correções P0/P1) em worktrees isoladas; depois NP-O03 (leitura) e consolidação.

## Registro de sessão — 2026-12-04 (consolidação NP-O02+NP-O03)

- NP-O02 (EXEC): 5/5 executores CONCLUÍDOS — diffs NÃO commitados nas worktrees devin/20261204-* (handoffs em .agents/handoffs/ de cada worktree). Principais resultados: sanitizer-pii corrigiu regressão real de PII (204/204 testes); stop-whatsapp dedupe OptOutRecord (bug principal já estava na base 8bc86d507d); voz-b07 restaurou fail-closed TRANSFER_CALL (41/41); bitrix-sync-ttl TTL+drift portados de PEND-171 (204 testes); featureflag-p2021 fail-closed + diagnóstico P2021 (causa=drift de ambiente, não repo).
- NP-O03 (LEITURA): 3/3 analistas CONCLUÍDOS — handoffs em .agents/handoffs/00-para-*. Achados-chave: PR #567 = candidata-mestra; enforce-governance.yml bloqueia TODAS PRs fora do padrão agente/NN (bloqueio sistêmico); 72 alertas Dependabot; branches local-only em risco (onda-035 ×14, RES-045, integracao/onda-8); gaps de preservação G1–G5; ONDA-004 nunca executada.
- AMBIENTE: node_modules do checkout principal QUEBRADO (stripped) — 4 worktrees reapontaram para consol-prep\node_modules; auditoria formal de equivalência em andamento (agente a2fcdf88). Ação pendente p/ Tess: `npm ci` no principal.
- VERIFICAÇÃO: 6 subagentes de consolidação/análise despachados (verificação de diffs c7175970; overlap sanitizer×STOP 895dbeac; node_modules a2fcdf88; Tess governança/PRs 1ec6cc37; Dependabot 557c84d6; contenção 2375+R1R8 e38877c4).
- PRÓXIMO: após evidências → Tess (commits candidatos, SEM push) → Silas (auditoria por SHA). NP-O04 permanece bloqueada até pareceres + decisões humanas.
- PROIBIÇÕES MANTIDAS: NO-GO global; sem push/merge/deploy/exclusões/rotação; checkout principal intocado.

## Auditoria node_modules — achado crítico (agente a2fcdf88)
- Principal QUEBRADO confirmado (825 dirs, 0 package.json). Alvo canônico funcional = valida-lote-3\node_modules (real, íntegro) @ detached 1501a2f1; consol-prep→symlink p/ ele.
- DIVERGÊNCIA: lock instalado ≠ lock de 1aaebb82bc em 138 versões → todos os testes NP-O02 com deps divergentes; carimbo obrigatório; revalidação pós `npm ci` por worktree (autorização pendente).
- devin-stop-whatsapp aponta p/ node_modules quebrado do principal — repoint necessário antes de qualquer re-teste.

## Auditoria node_modules — achado crítico (agente a2fcdf88)
- Principal QUEBRADO confirmado (825 dirs, 0 package.json). Alvo canônico funcional = valida-lote-3\node_modules (real, integro) @ detached 1501a2f1; consol-prep -> symlink p/ ele.
- DIVERGENCIA: lock instalado != lock de 1aaebb82bc em 138 versoes -> todos os testes NP-O02 com deps divergentes; carimbo obrigatorio; revalidacao pos npm ci por worktree (autorizacao pendente).
- devin-stop-whatsapp aponta p/ node_modules quebrado do principal — repoint necessario antes de re-teste.
