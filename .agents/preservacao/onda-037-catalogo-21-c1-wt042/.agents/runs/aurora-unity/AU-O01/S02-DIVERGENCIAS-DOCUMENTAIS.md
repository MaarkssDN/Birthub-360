# S02-DIVERGENCIAS-DOCUMENTAIS — Divergências entre documentos de design e proposta de marcação de superação

- **Missão:** B360-MISSAO-AURORA-UNITY-001 · AU-O01 · Slot AU-O01-S02 (T05 + T06)
- **Executor:** Agente 39 — Tina · **Data:** 2026-12-04 · **Modo:** DOC — nenhum arquivo existente foi editado.
- **Base:** `onda-037-catalogo-21-c1` @ `4a0c45071a92fa4abe3e960ae00a64c83369c59a`

---

## 1. Mapa de documentos reais localizados (FATO)

| Documento | Papel declarado | Relação com a autoridade vigente |
|---|---|---|
| `identidade-visual/v2/FONTE-DE-VERDADE.md` | Autoridade normativa (pinada 2026-11-13) | **Autoridade** |
| `identidade-visual/v2/03-design-system/README.md` | DS V2 (tokens, tipografia, componentes) | Convergente com FONTE |
| `identidade-visual/birthhub360/tokens/birthhub360.css` (+ `.ts`/`.json`) | Tokens canônicos consumidos por `official-identity.css` | Autoridade técnica upstream |
| `src/styles/globals.css` | Tokens `@theme` + policing de títulos | Autoridade técnica vigente (implementação) |
| `src/styles/official-identity.css` | Receita consumidora (adaptadores + overrides AA) | Consumidora canônica |
| `src/styles/luxury-tokens.css` | Tokens "luxury" Fase 0 | Consumidora com divergência pontual (JetBrains Mono) |
| `DESIGN.md` (raiz) | "Design.md" do produto `/app/*` | Parcialmente convergente; divergências de paleta light listadas abaixo |
| `docs/design/BIRTHHUB-360-DESIGN-LANGUAGE.md` | "Design Language v2.0" | **Divergente** (era pré-Neon) |
| `docs/design/BIRTHHUB-360-DESIGN-SYSTEM.md` | "Design System Specification v2.0" | **Divergente** (era Navy/Gold) |
| `docs/design/TOKEN-AUDIT.md` | Auditoria voice-hub × globals.css (2026-09-30) | Fotografia datada; achados podem estar parcialmente obsoletos |
| `documentacao-aplicacao/v2/DESIGN-PREMIUM-V2.md` | Citado em outras worktrees | **NÃO VERIFICADO** — não existe neste checkout |
| `docs/DESIGN_SYSTEM.md`, `docs/strategy/DESIGN-playbook.md`, `docs/design/MODERNIZACAO-UI-ONDA-A.md`, `docs/design/ONDA-04-MATRIZ-OPEN-SOURCE.md` | Docs de apoio | Não auditados em profundidade neste slot (fora do eixo tipografia/títulos ou de escopo de outros agentes) — **NÃO VERIFICADO** quanto a divergências |

## 2. Divergências encontradas (descrição — sem edição)

### D1 — Famílias tipográficas
| Fonte | Diz | Autoridade diz | Conflito |
|---|---|---|---|
| `BIRTHHUB-360-DESIGN-LANGUAGE.md:64-69` | Plus Jakarta Sans (primária) + Sora (display alt.) + JetBrains Mono (dados) | Sora/Inter/IBM Plex Mono | **Diverge** — famílias inexistentes no produto |
| `BIRTHHUB-360-DESIGN-LANGUAGE.md:79-83` | body/body-sm/label/data/mono em **IBM Plex Mono** | Inter = corpo/interface; Plex Mono só dados | **Diverge** — texto corrido em mono contraria stack |
| `BIRTHHUB-360-DESIGN-SYSTEM.md:53-71` | Sora + IBM Plex Mono; Playfair Display "momentos editoriais"; sem Inter | Trinca exige Inter como interface | **Diverge** |
| `DESIGN.md:39-43` | Sora/Inter/IBM Plex Mono com pesos e tracking | Idêntico à FONTE §4 | **Convergente** |
| `globals.css:373-385` + `birthhub360.css:18-27` | Inter/Sora/IBM Plex Mono self-hosted | Idêntico | **Convergente** |
| `luxury-tokens.css:51` | `"JetBrains Mono", "IBM Plex Mono"` | IBM Plex Mono | **Divergência menor** — 1ª escolha não self-hosted (fallback resolve) |
| `globals.css:1184-1189` (comentário) | "h4-h6 usam Inter" | código usa Sora p/ h1–h6 | **Divergência interna comentário×código** |

### D2 — Cor de títulos
| Fonte | Diz | Alvo do slot / FONTE | Conflito |
|---|---|---|---|
| `DESIGN-LANGUAGE.md:59-60` | "Regra Mandatória: h1–h6 devem usar neon ou gradientes, **nunca branco ou preto**" | Slot: H4–H6 ink; H2/H3 semânticos | **Diverge** — regra uniforme a todos os níveis |
| `globals.css:1866-1990` | Implementa a regra acima (policing de todos os headings) | idem | **Implementa doc divergente** |
| `official-identity.css:158-165` | `[data-page-accent]`/`.bh-platform-card` → headings em `var(--ink)` | converge com H2/H3/H4–H6 ink | Exceção parcial já existente |
| `birthhub360.css:252-258` | `data-accent` por card/kicker/heading | "acento validado" | **Convergente** (mecanismo a reutilizar) |

### D3 — Paleta light / superfícies
| Fonte | Diz | FONTE §3 | Conflito |
|---|---|---|---|
| `DESIGN.md:19-30` | light canvas `#F8FAFC`; heading light `#0284C7/#D91B7C/#D97706/#7C3AED` | Light canônico `#F4F7FB`; derivadas AA via `--color-heading-*` | **Diverge parcialmente** — `#F8FAFC` vs `#F4F7FB`; tons de heading divergem dos implementados (`#0369A1/#D91B7C/#B45309` em globals; `#0369A1-mix/#D91B7C/#D97706` em birthhub360) |
| `DESIGN-SYSTEM.md:24-49` | Navy `#0B132B`, Gold `#D4AF37`, `--bg #09090B` dark | Neon C02 `#0D0D0D/#14141A…` | **Diverge** — paleta de era anterior (pré-Neon) |
| `DESIGN-SYSTEM.md:44-48` | orbit nodes `#1677FF/#C53678/#D4AF37/#0F9D64` | Nós orbitais documentados em DESIGN-LANGUAGE §10 com orbit-blue/iris/gold/ok | **Diverge** dos hexes — reconciliar na fonte de motion/orbital (fora deste slot) |

### D4 — Escala tipográfica
- `DESIGN-LANGUAGE.md:72-83` e `DESIGN-SYSTEM.md:60-71` documentam a **mesma escala de clamps** de `globals.css:934-945` para h1–h6 — convergente na geometria, divergente nas famílias (ver D1).
- Ambos citam níveis (`display`, `body`, `body-sm`, `label`, `data`, `mono`) que **não existem como tokens `--text-*`** — lacuna de tokens a formalizar em AU-O06; não inventar aqui.

## 3. Proposta de marcação de referências históricas como SUPERADAS (T06)

**Sem apagar nada.** Texto sugerido para banner no topo de cada arquivo (edição pertence aos donos de `docs/` — Agente 08 conforme `docs/AGENTS.md`, e a `DESIGN.md` raiz — owner a confirmar; **proposta, não execução**):

```
> ⚠️ REFERÊNCIA HISTÓRICA — SUPERADA EM PARTE (2026-12-04, missão AURORA UNITY AU-O01-S02)
> Este documento registra decisões de uma era anterior da identidade. A autoridade
> normativa vigente é `identidade-visual/v2/FONTE-DE-VERDADE.md` (paleta Neon C02,
> tipografia Sora/Inter/IBM Plex Mono, Aurora Glass v3.1) e a autoridade técnica é
> `src/styles/globals.css` (@theme). Seções de paleta, tipografia e cor de títulos
> abaixo NÃO devem ser usadas como fonte de implementação. Permanecem válidas,
> no máximo, notas de espaçamento/raio/motion a reconfirmar contra os tokens atuais.
```

| Arquivo | Escopo da superação proposta | Justificativa |
|---|---|---|
| `docs/design/BIRTHHUB-360-DESIGN-LANGUAGE.md` | §2 Cor (`:41-60`), §3 Typography (`:62-90`), §11 AI Language (parcial — "nunca sparkle" segue válido) | Famílias Plus Jakarta Sans/JetBrains Mono e regra "h1–h6 neon nunca branco/preto" superadas pela FONTE + slot S02 |
| `docs/design/BIRTHHUB-360-DESIGN-SYSTEM.md` | §2 Paleta (`:22-51`), §3 Tipografia (`:53-72`), §15 Orbital hexes (`:214-224`), §13 Sidebar navy/gold (`:185-195`) | Paleta Navy/Gold `#0B132B/#D4AF37` superada por Neon C02; famílias sem Inter |
| `docs/design/TOKEN-AUDIT.md` | Documento inteiro como auditoria datada | Achados de 2026-09-30 (tokens.ts voice-hub, Montserrat, spring easing) precisam de revalidação antes de uso; marcar como fotografia, não estado atual |
| `DESIGN.md` (raiz) | Tabela light (`:19-30`) e tons de heading light | Resto do documento (trinca, gradientes, geometria, estados, catálogo) permanece convergente — superação **parcial e cirúrgica**, não integral |
| `documentacao-aplicacao/v2/DESIGN-PREMIUM-V2.md` | — | **NÃO VERIFICADO** (ausente no checkout); avaliar quando presente |

**Observação:** a marcação efetiva exige edição em arquivos fora da área autorizada deste slot (`docs/` → Agente 08; `DESIGN.md` raiz → owner a confirmar na matriz). Fica registrada como **proposta de handoff**, não como ação executada.

## 4. Itens 8–10, 18 e 30 do checklist de 100

- `06_RASTREABILIDADE_ITENS_AURORA.txt` (pacote da missão) marca esses IDs como "NÃO DETALHADOS, localizar fonte" e mapeia **36–40 → fontes/escala** (relevante a este slot), 89–95 → acessibilidade.
- **Atualização cruzada (fato):** o slot AU-O01-S04 (Ória) já produziu a reconciliação formal em `.agents/runs/aurora-unity/AU-O01/S04-matriz-100-itens.md` §4 — conclusão convergente: os itens 8–10, 18 e 30 **não têm slot atribuído em nenhuma onda**, a fonte enumerada do checklist **não foi localizada** (repo, pacote e Desktop verificados por S04) e a descrição individual permanece **NÃO VERIFICADA**; hipótese de adjacência numérica registrada sem evidência. Este slot adota a mesma conclusão — nenhum conteúdo foi inventado.
- Nota adicional de S04 relevante a este slot: os arquivos `design-v2.css`/`motion-v2.css` citados como autoridades a avaliar **não existem com esses nomes** no repo; equivalentes prováveis são `identidade-visual/v2/03-design-system/tokens/birthhub360-v2.css` e `public/design-lab/identidade-v2/04-motion-system/tokens/motion.css` — divergência de nomenclatura delegada a AU-O01-S01 (Célia). **NÃO VERIFICADO** por este slot além da confirmação de ausência dos nomes citados.

## 5. Limitações da auditoria documental

- Busca por "ADR"/trabalhos equivalentes de tipografia foi limitada; pode existir material em `.agents/runs/` de ondas anteriores não coberto — **NÃO VERIFICADO exaustivamente**.
- `docs/DESIGN_SYSTEM.md`, `docs/strategy/DESIGN-playbook.md`, `docs/design/MODERNIZACAO-UI-ONDA-A.md`, `docs/design/ONDA-04-MATRIZ-OPEN-SOURCE.md` não foram auditados linha a linha (eixo do slot é tipografia/títulos); divergências neles são **NÃO VERIFICADAS**.
- Worktrees `devin-*` do NEXUS PRIME contêm cópias desses docs em outros estados — não auditadas (escopo disjunto, checkout principal preservado).
