# 06 — DECISÕES QUE EXIGEM APROVAÇÃO HUMANA

**Missão 1 · Saída para decisão** · 2026-11-27
**ATUALIZAÇÃO 2026-11-28**: as 8 decisões foram RESPONDIDAS pelo
responsável humano (Marcelo). Resumo das deliberações:

| ID | Decisão tomada |
|---|---|
| D-01 | ✅ Worktree nova + branch exclusiva a partir de `8b4d92729e`; patch Aurora via `RESTORE.md` |
| D-02 | ✅ Regra da coordenação: `ui/v2` aposenta após prova de equivalência; `states/v2`, `charts/v2`, `onboarding/v2` migram p/ tokens Aurora; `motion-v2` funde no Motion System |
| D-03 | ✅ Novo namespace unificado de flags sobre a versão endurecida de `integracao/onda-8` |
| D-04 | ✅ Comparar por hash/conteúdo `agente/33-componentes-base` × V2 untracked na Etapa 03 |
| D-05 | ✅ Confirmado: checkpoints visuais em Landing/Login/Auth/Onboarding; contratos auth intocáveis |
| D-06 | ✅ Pasta `BIRTHUB 360 - IDENTIDADE UNIFICADA` criada no Google Drive via pasta local sincronizada (12 subpastas + LEIA-ANTES + relatório + histórico) |
| D-07 | ✅ Coordenação unificada; Squad 100/Silas = auditor independente |
| D-08 | ✅ Auditoria das ~120 worktrees = demanda separada ao Squad Git |

As perguntas originais ficam abaixo para rastreabilidade.

---

Somente o que NÃO pode ser decidido pela coordenação. Decisões já
confirmadas (C01–C10, paleta Neon, Icon3D CSS puro, vidro em níveis,
dois níveis de movimento, não-redesenho de logo/personagens) **não**
estão listadas — não reabrir.

## D-01 · Autorização de isolamento e branch da missão unificada
- **Pergunta**: autorizar worktree exclusiva + branch para a operação
  unificada (ex.: `integracao/identidade-unificada` a partir de
  `8b4d92729e` ou base reconciliada)?
- **Contexto**: worktree principal está suja com frentes misturadas;
  patch Aurora está pronto para `git apply` em worktree limpa
  (`RESTORE.md`).
- **Impacto**: desbloqueia Etapas 02–04.
- **Alternativas**: (a) worktree nova a partir do commit-base;
  (b) continuar na principal sob freeze formal; (c) aguardar
  consolidação global de branches.

## D-02 · Destino do sistema V2 (componentes duplicados)
- **Pergunta**: para cada família V2 (`ui/v2` primitivos, `states/v2`,
  `charts/v2`, `onboarding/v2`, `layout/v2`, `landing/v2`,
  `design-v2.css`, `motion-v2.*`), confirmar a regra: **migrar para
  tokens Aurora** ou **aposentar**?
- **Recomendação da coordenação**: primitivos `ui/v2` (Card/Button/
  Dialog/Input/Badge) → **aposentar** após provar equivalência com V1+
  Aurora; `states/v2`, `charts/v2`, `onboarding/v2` → **migrar**
  (valor funcional real); `motion-v2` → **fundir** no Motion System.
- **Impacto**: elimina o maior risco de duplicidade do projeto.

## D-03 · feature flags `design.*` — novo namespace
- **Pergunta**: substituir as 10 flags `design.v2*` por um novo
  namespace da identidade unificada (ex.: `design.aurora`,
  `design.typeTokens`, `design.icon3d`, `design.motionUnified`) com
  gerenciamento centralizado, ou manter as atuais?
- **Contexto**: flags atuais são majoritariamente inertes; versão
  endurecida existe em `integracao/onda-8`.
- **Impacto**: define o mecanismo de rollout das Etapas 04–08.

## D-04 · Reconciliação `agente/33-componentes-base` × V2 untracked
- **Pergunta**: a branch `agente/33-componentes-base` (`64c0a17477` +
  Lote 01 `23f61c3f6b`) diverge dos 23 arquivos V2 untracked
  preservados? Qual versão é a referência para a reconciliação?
- **Ação necessária**: diff por hash/conteúdo na Etapa 03 antes de
  qualquer merge — pendente de autorização para executar a comparação.

## D-05 · Checkpoints de superfície comercial
- **Pergunta**: confirmar que Landing Page, Login/Auth e Onboarding
  exigem aprovação visual humana **antes** de qualquer merge
  (Etapa 07), e que nenhum contrato auth/RBAC será tocado por motivo
  estético.
- **Recomendação**: sim — já é regra da missão; confirmar formalmente.

## D-06 · Persistência do conhecimento no Google Drive
- **Pergunta**: o MCP `google-workspace` está indisponível nesta
  sessão. Autoriza sincronizar a pasta `BIRTHUB 360 - IDENTIDADE
  UNIFICADA` (13 subpastas) quando o acesso retornar, ou prefere
  registro manual?
- **Impacto**: rastreabilidade externa da operação.

## D-07 · Squad 100 × esta operação
- **Pergunta**: a operação unificada de identidade fica sob comando
  direto do responsável humano + coordenação designada, ou deve ser
  formalmente absorvida pelo Squad 100 (Catarina) por ser operação de
  consolcução/recuperação?
- **Contexto**: AGENTS.md define Squad 100 para "Production Recovery &
  Quality Engineering"; esta operação é de identidade de produto —
  domínio do Squad 30. Recomendo coordenação unificada com auditoria
  do Squad 100/Silas, sem absorção formal.

## D-08 · Destino das ~120 worktrees de squads
- **Pergunta**: agenda para auditoria de worktrees órfãs/mergeadas
  (fora do escopo imediato, mas afeta a consolidação global de branches
  referenciada na missão §15)?
- **Recomendação**: incluir como Etapa 05b ou demanda separada ao
  Squad Git.
