# 05 — GOVERNANÇA OPERACIONAL, HANDOFFS, RISCOS E HOMOLOGAÇÃO

**Missão 1 · Governança** · 2026-11-27 · NO-GO

---

## 1. Estrutura de responsabilidades

| Papel | Agente/Squad | Responsabilidade |
|---|---|---|
| Coordenação da operação | Designada pelo responsável humano (esta missão) | Priorização P0–P3, consolidação de handoffs, relatórios executivos |
| Governança global | Agente 00 — Astra | Autorização de isolamento, worktrees, merge |
| Design System / tokens | Agente 33 — Célia (+ 03 Nina testes) | Propriedade de `ui/`, tokens, componentes base |
| Produto/UX/Design | Squad 30 (Violeta coord.) | Shell, navegação, estados, a11y, motion, landing |
| Marca/documentação | Agente 39 — Tina | Brandbook, manuais, identidade |
| Acessibilidade | Agente 34 — Ari | WCAG 2.2 AA, axe, teclado, contraste |
| Motion | Agente 35 — Mia | Motion System, microinterações |
| Mobile | Squad 80 (Navi coord.) | Capacitor, Android, performance mobile |
| Feature flags/entitlements | Agente 27 — Vic | Flags de UI (não confundir com segurança) |
| CI/CD | Agente 94 — Tess | `verify:design-tokens`, pipelines |
| AppSec | Agente 99 — Vito | Secret scanning, SAST |
| Auditoria independente | Agente 09 — Silas (+ Squad 100/Catarina) | Parecer APROVADO — NO-GO até lá |
| Squad Git | Separado | Recebe candidatas com evidências e pareceres |

**Regra de propriedade**: escrita em código de produção exige missão
autorizada ou handoff formal do dono do domínio
(`.agents/MATRIZ_PROPRIEDADE.md`). Conflitos → Agente 00.

## 2. Protocolo de isolamento (antes de QUALQUER execução)

Confirmar antes de cada onda:
- [ ] Branch exclusiva + worktree exclusiva + SHA completo (40 hex)
- [ ] Ownership dos arquivos na MATRIZ_PROPRIEDADE
- [ ] Dependências mutáveis isoladas (node_modules, .env)
- [ ] Portas independentes; bancos de testes exclusivos
- [ ] Processos segregados; leases registrados em `.agents/runs/leases/`
- [ ] Ausência de conflitos com trabalhos existentes
- [ ] Trabalhos não commitados preservados (patches em
      `D:\PRESERVACAO\` ou commits de snapshot)

## 3. Handoffs previstos

| Handoff | De → Para | Conteúdo |
|---|---|---|
| Diagnóstico aprovado | Coordenação → Agente 00 | Este conjunto + decisões pendentes respondidas |
| Autorização de isolamento | Agente 00 → Coordenação | Worktree/branch/SHA autorizados |
| Tokens L1–L6 | Agente 33 → Coordenação | Implementação + evidências de contraste |
| DS unificado | Agente 33 → Agente 09 | Matriz de componentes + testes |
| Tela piloto | Coordenação → Humano | 4 comparações + evidências E1–E11 |
| Flags unificadas | Agente 27 → Coordenação | Matriz de flags + wiring |
| Candidata de integração | Coordenação → Squad Git | SHA + parecer Silas + evidências |
| Rejeição | Squad Git → Coordenação | Motivo + retorno p/ saneamento |

## 4. Matriz de evidências de homologação

Obrigatória para o GO final (amplia E1–E11 do plano v3.2):

| # | Evidência | Ferramenta | Critério |
|---|---|---|---|
| H1 | TypeScript | `npx tsc --noEmit` | exit 0 |
| H2 | Biome/lint | `npm run lint` | limpo |
| H3 | Build | `npm run build` | exit 0 |
| H4 | PWA precache | `verify:pwa-precache` | exit 0 |
| H5 | Testes unitários | vitest.unit | verde |
| H6 | Testes integração | vitest.integration | verde |
| H7 | E2E | Playwright | jornadas críticas verdes |
| H8 | Feature flags | harness opt-in | V1 e V2 cobertos |
| H9 | Componentes | suíte ui | verde |
| H10 | Regressão visual | Playwright snapshots | diffs explicados |
| H11 | axe-core | `@axe-core/playwright` | 0 serious/critical |
| H12 | Teclado | navegação manual/script | ordem lógica, foco visível |
| H13 | Leitores de tela | NVDA/VoiceOver | announces corretos |
| H14 | Contraste WCAG 2.2 AA | axe + manual neon-text | ≥4.5:1 texto, ≥3:1 UI |
| H15 | focus-visible | captura | outline+halo consistente |
| H16 | Redimensionamento | 390px→desktop | zero overflow |
| H17 | Responsividade | tablet/mobile | safe-area ok |
| H18 | prefers-reduced-motion | emulação | zero transform/tilt |
| H19 | Performance | Lighthouse + device | budgets ok (backdrop-filter) |
| H20 | Navegadores | Chrome/FF/Safari/Edge | paridade |
| H21 | Android/Capacitor | device/emulação | FPS estável, blur não trava |
| H22 | Jornadas autenticadas | fixtures seguras | happy+erro+reload |
| H23 | Dark + Light | screenshots | paridade, contraste |
| H24 | Integridade funcional | E2E módulos | zero regressão |

**Formato**: screenshots reais, comparações antes/depois, logs,
resultados de testes, SHAs auditados, evidências verificáveis —
NUNCA testes estáticos como substituto de homologação funcional/visual.

## 5. Matriz de riscos

| Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|
| Merge de V2 paralelo sem reconciliação | Alta | Alto | Regra "nunca dois DS"; matriz de componentes; gate Etapa 03 |
| Perda de trabalho não commitado | Média | Alto | Preservação já feita; patch/restore verificados; snapshot d3ccc717fc |
| Regressão visual em massa | Média | Alto | Tela piloto gate; flags opt-in; regressão visual CI |
| Regressão de acessibilidade | Média | Alto | axe-core CI; a11y do candidato c05b219bee preservada; Ari no loop |
| Performance backdrop-filter Android | Média | Médio | `data-perf="low"`, fallback @supports, budgets Etapa 08 |
| Flags inertes/duplicadas confundem rollout | Alta | Médio | Auditoria Etapa 05; wiring real ou descontinuação |
| Working tree suja mistura frentes | Alta | Médio | Isolamento obrigatório; patch cirúrgico Aurora (21 arquivos) |
| Decisão estética quebrar auth/segurança | Baixa | Crítico | Checkpoints específicos; proibição de tocar contratos |
| Divergência `agente/33-componentes-base` × untracked V2 | Média | Médio | Comparação por hash na Etapa 03 antes de merge |
| Build não homologar v3.1 | Confirmado | Médio | Rebuild obrigatório na worktree isolada |
| Drive inacessível | Confirmado | Baixo | Docs canônicos no repo; sync Drive pendente |
| ~120 worktrees abandonadas | Média | Baixo | Não tocar; consolidação futura decide merges já feitos |

## 6. Checklists por etapa

Cada etapa herda o checklist transversal (§2 isolamento) + os
checklists específicos dos docs 02/03/04. Critério global de pronto
(AGENTS.md §32): evidência executável para cada afirmação; handoff
registrado; propriedade respeitada; sem código morto introduzido;
gates de CI verdes.

## 7. Estratégia de rollback global

1. Flags `design.*` desligam qualquer experiência unificada por
   módulo/tenant/usuário — opt-out imediato sem deploy.
2. Candidata de integração rejeitada → permanece em worktree;
   nada entra na main.
3. Aurora Glass é camada aditiva — reverter = remover import +
   classes; primitivos V1 voltam ao estado anterior.
4. V2 preservada integralmente em `D:\PRESERVACAO\V2-OUTRA-FRENTE\` +
   branch `agente/33-componentes-base` — restauração garantida.
5. Nenhuma exclusão de branch/worktree/arquivo sem autorização.

## 8. Bloqueios ativos

| Bloqueio | Dono | Ação |
|---|---|---|
| Google Workspace MCP indisponível | Infra/sessão | Registrar continuidade no Drive quando acesso retornar; pasta `BIRTHUB 360 - IDENTIDADE UNIFICADA` a criar com 13 subpastas (00–12) |
| Autorização de isolamento/worktree | Agente 00/Astra + humano | Aguardando decisão |
| Fixtures de autenticação p/ QA visual | Squad 00/Squad 20 | Etapa 05 |
| Erro `classList null` | Coordenação | Investigação Etapa 05 com reprodução |
| Bloqueadores backend init / `tsx` module-init | Squad 20/90 | Handoff de diagnóstico |
