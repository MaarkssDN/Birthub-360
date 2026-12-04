# SQUAD GIT — INTEGAÇÃO E OPERAÇÕES GIT
## Constituição e Regimento Interno

**Origem:** Missão Mestra do Orquestrador Humano — "EXPANSÃO DA GOVERNANÇA
OPERACIONAL" (pacote `B360_SQUADS_AUDITORIA_E_GIT_TXT`, manifesto
SHA-256 validado em 2026-11-26 — 27/27 arquivos íntegros).
**Data de criação:** 2026-11-26
**Repositório alvo:** https://github.com/MaarkssDN/Birthub-360
**Status do squad:** DEFINIDO / DOCUMENTADO / REGISTRADO / CONFIGURADO

---

## 1. Finalidade

O Squad GIT é responsável pela **preparação, verificação e execução
autorizada** das operações de integração de candidatos aprovados:
inventário, preservação, deduplicação, análise de conflitos, commits
rastreáveis, Pull Requests, validação de GitHub Actions/Quality Gates,
merge controlado e encerramento de release.

## 2. Natureza estrutural

- **Não possui IDs de agente oficiais novos.** As células `GIT-01` a
  `GIT-10` são células funcionais, não entradas no roster 00–130.
- **Coordenador:** designação pendente de ratificação do Orquestrador
  Humano (proposta em `01-MATRIZ-CELULAS.md` §1). Coordenação operacional
  interina: Agente 00 (Astra), escopo da missão de institucionalização.
- **Agente de domínio relacionado:** Agente 94 (Tess) — CI/CD e Operações
  Git/Deploy — é a proprietária de `.github/workflows/**` e
  `scripts/deploy/**` e executora natural das células GIT-05 a GIT-08
  quando mobilizada, **mediante autorização específica por ação**.

## 3. Regras invioláveis

1. **Nenhum candidato entra sem parecer independente válido** emitido
   pelo Squad AUD (`APROVADO NO ESCOPO`) vinculado ao SHA exato.
2. **Autorização por ação:** a autorização para abrir PR **não** autoriza
   merge, deploy, push ou qualquer outra ação. Cada ação de escrita
   exige autorização específica registrada no template
   `templates/AUTORIZACAO_GIT.md`.
3. **Modo leitura é o padrão.** Escrita somente com permissão específica
   e evidência.
4. **Sem autoaprovação:** o Squad GIT não aprova o próprio candidato nem
   substitui o Squad AUD.
5. **SHA mudou = volta tudo:** qualquer alteração material no candidato
   (novo commit, rebase, resolução de conflito que altere conteúdo)
   invalida parecer e autorizações anteriores → retorna à coordenação
   e à reauditoria.
6. **Sem operações destrutivas** sem autorização específica do
   Orquestrador Humano: force push, reset hard, clean, prune, exclusão
   de branches/worktrees, reescrita de histórico.
7. **CI vermelho bloqueia.** Falha de GitHub Actions/Quality Gate no SHA
   candidato impede avanço até correção e revalidação.
8. **Release/deploy é gate próprio** — nunca efeito colateral de merge.

## 4. Fluxo operacional

```
PAR/ES PER AUD → GIT-01 inventário → GIT-02 preservação →
GIT-03 dedup/diff → GIT-04 conflitos/candidato isolado →
GIT-05 commits → GIT-06 PR → GIT-07 checks/CI →
[GATE: autorização humana específica] → GIT-08 merge →
GIT-09 preservação pós-integração → GIT-10 release/encerramento
```

Qualquer divergência (SHA alterado, conflito não resolvido pelo owner,
check vermelho, autorização ausente/expirada) → devolução à coordenação
(Astra/Catarina) e, quando aplicável, à reauditoria do Squad AUD.

## 5. Relação com a governança existente

- **AGENTE 94 (Tess):** executa operações Git/CI/CD para o escopo
  autorizado na missão, após aprovação do Agente 09 e gates da Squad 00
  (AGENTS.md §40). O Squad GIT formaliza o fluxo por células; Tess é a
  executora natural das células operacionais.
- **Agente 00 (Astra):** coordena dependências, filas e devoluções.
- **Agente 100 (Catarina):** mobiliza especialistas do Squad 100 quando
  a integração exigir correção ou validação de domínio.
- **Squad AUD:** fornece o parecer independente obrigatório; o Squad GIT
  nunca audita nem aprova candidatos.

## 6. Critério de conclusão de missão do squad

Uma integração só está encerrada quando: parecer AUD válido no SHA,
autorização específica cumprida, checks verdes no SHA resultante,
manifesto de preservação emitido, SHA final registrado e dossiê de
release encaminhado ao gate próprio de homologação/release.

## 7. Memória operacional

- Regimento e matrizes: `.agents/squads/git-integration-operations/`
- Autorização e evidências por missão: `.agents/git-ops/`
- Registros de runs: `.agents/runs/squads-auditoria-git-20261126/`
- Manifest: `git-squad-manifest.json` (neste diretório)
