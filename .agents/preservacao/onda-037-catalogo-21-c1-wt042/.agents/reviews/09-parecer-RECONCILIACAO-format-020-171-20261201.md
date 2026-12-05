# PARECER 09-SILAS — RECONCILIAÇÃO da divergência de `format:check` (ONDA-020 `523799c55d` e PEND-171 `054003993a`)

Auditor (Agente 09): Silas — sessão Claude Code (desktop).
Outro auditor envolvido: Agente 09 em sessão **Devin** (pareceres `09-parecer-REAUDITORIA-ONDA-020-523799c-20261130.md` e `09-parecer-REAUDITORIA-PEND-171-0540039-20261130.md`, 30/11 18:50; segundo auditor legítimo em outro runtime, confirmado pelo humano via 00 em 01/12).
Data: 2026-12-01 · Missão: AGENTE-09-20261130-REAUDITORIA-022 (escopo ampliado em 01/12).
Pergunta do 00: qual medição está certa (versão do biome do lockfile, autocrlf/CRLF do checkout, árvore inteira × delta)?

## As duas posições
| SHA | Sessão Claude (este auditor) | Sessão Devin |
|---|---|---|
| ONDA-020 `523799c55d` | APROVADO — `format:check` vermelho por 27 arquivos classificados **PRÉ-EXISTENTES** (fora do delta) | REPROVADO — `format:check` vermelho, "20 arquivos, herdados do conteúdo da branch" (range `95db5dbd59..523799c55d`) |
| PEND-171 `054003993a` | APROVADO COM RESSALVAS — 9 arquivos vermelhos, **PRÉ-EXISTENTES** na base `ae395c348e` | REPROVADO — árvore vermelha |

## Medição de referência (equivalente à CI)
Método: `git -c core.autocrlf=false -c core.eol=lf archive <SHA> src biome.json biome-plugins .gitignore` (blobs exatos, LF — conferido 0 byte CR em amostra), extraído num diretório isolado com `git init` (o `biome.json` tem `vcs.useIgnoreFile`), e `biome format src --line-ending=lf` (o que `lineEnding: "auto"` resolve no Linux) com **a versão do biome fixada no lockfile de cada SHA**.

| SHA | biome (lockfile) | Resultado |
|---|---|---|
| `origin/main` = `9dbb4445c9` | 2.6.8 | **exit 1 — 27 arquivos** |
| ONDA-020 `523799c55d` | 2.6.8 | **exit 1 — os mesmos 27 arquivos** |
| ONDA-020 `b7d5984d69` (correção) | 2.6.8 | **exit 0 — 0 arquivos** |
| base PEND-171 `ae395c348e` (candidata consolidada) | 2.5.14 | **exit 1 — 9 arquivos** |
| PEND-171 `054003993a` | 2.5.14 | **exit 1 — os mesmos 9 arquivos** |
| PEND-171 `2d3d3e5651` (correção) | 2.5.14 | **exit 0** |
| PEND-171 `4726419b89` (ponta, só docs) | 2.5.14 | **exit 0** |

## Conclusões
1. **Não há erro de medição de nenhum dos dois lados quanto ao fato principal:** as duas árvores estavam de fato vermelhas na CI. Versão do biome e CRLF não explicam a divergência:
   - o biome usado é o do lockfile em ambos;
   - nos blobs (LF), o resultado é o mesmo da medição Windows com `autocrlf=true`.
   Nota de método: no Windows, `git archive` sem `-c core.autocrlf=false` entrega CRLF; e `lineEnding: "auto"` vira CRLF. Um checkout LF medido no Windows sem `--line-ending=lf` dá falso vermelho na árvore toda.
2. **Contagem:** o número exato na 020 é **27**, não 20. A lista Devin cita só as famílias (`App.tsx`, `components/*/v2`, `Reveal.tsx`) e omite `feature-flags.ts`, `Landing360V2.tsx`, `use-ui-state.ts`, `cookie-security.ts`, `motion-v2.ts`, `design-v2.css` e `PrismaCrm360Repository.stageTransitions.test.ts`.
3. **Atribuição (ONDA-020):** a premissa Devin de que os arquivos "entraram pelo conteúdo mergeado da branch" está **incorreta**. O merge-base de `523799c55d` com `origin/main` é o próprio `origin/main` (`9dbb4445c9`); a branch é `origin/main` + 2 commits (`213562c95b`, `523799c55d`), que não tocam `src/`. Os 27 arquivos estão sem formato **na main**. O range `95db5dbd59..` usado pelo Devin não é a base desta ref.
4. **Atribuição (PEND-171):** os 9 arquivos vêm de `ae395c348e` (`integracao/candidata-consolidada-20261129`, **não** contida em `origin/main`). Não foram introduzidos pelo entregável do 59-Ruy.
5. **A divergência real é de critério**, não de fato:
   - **Claude:** o parecer avalia o delta da entrega; falha pré-existente na base é identificada e **não** reprova o autor. Os pareceres registraram explicitamente que o step continuaria vermelho (020: R1; PEND-171: A4), sem anunciá-lo como verde (AGENTS.md §40).
   - **Devin:** o parecer avalia a árvore publicável; qualquer gate vermelho no SHA reprova.
   Os dois critérios são defensáveis. Para **publicação** (ONDA-036), o critério da árvore é o operacionalmente correto: publicar `523799c55d` ou `054003993a` deixaria a CI vermelha. Logo, **os APROVADOs da sessão Claude sobre esses dois SHAs valem para o conteúdo do delta e não os tornam publicáveis.** Fica corrigido aqui o efeito prático desses pareceres; os arquivos originais não foram editados.
6. **A divergência ficou sem efeito prático:** as correções `b7d5984d69` (020) e `2d3d3e5651` (PEND-171) deixam as árvores verdes na medição equivalente à CI. Ver pareceres próprios.

## Recomendação de governança (DECISÃO HUMANA)
Fixar um critério único para os dois runtimes do 09. Proposta: **parecer = árvore do SHA (critério de publicação)**, com a classificação de origem (delta / branch / base / main) obrigatória em cada falha. Assim o autor não é responsabilizado pelo que herdou e nenhum SHA com gate vermelho sai como "publicável". Junto: `lineEnding: "lf"` no `biome.json` e `* text=auto eol=lf` no `.gitattributes` (dono 94-Tess/33-Célia), para o `format:check` local não depender do `autocrlf` de cada máquina.

## Decisão
**RECONCILIADO**:
- **fatos:** convergem;
- **atribuição na 020:** a da sessão Devin está incorreta;
- **critério:** fica para o humano. Até a decisão, este auditor adota o critério da árvore para qualquer SHA indicado como publicável.

`523799c55d` e `054003993a` **não são publicáveis** (árvore vermelha). Os SHAs publicáveis recomendados constam do resumo `.agents/runs/20261201-agente09-reauditoria-022-020-171.md`.
