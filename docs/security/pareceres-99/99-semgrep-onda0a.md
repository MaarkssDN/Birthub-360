# Onda 0A — Semgrep: especificação executável das correções (Agente 99 Vito)

- Origem: `fase0/99-vito.md` §2 + `CONSOLIDADO-FASE0.md` item 2 (MANTER CE + correções, Onda 0A, dono 99 Vito + 13 Nilo; workflows do 94 Tess) + ressalvas R4/R5 do G4 do Silas (`fase0/09-silas-g4.md`: dono único por arquivo, teto de paralelismo, uma frente de edição por árvore).
- Natureza: **preparação somente leitura**. Nenhum clone criado, nada executado, nenhum arquivo do repo editado, sem push/PR. Os padrões de regra abaixo são **candidatos a validar contra o código real** no clone autorizado — não são afirmações de que casam hoje.
- Base: Fase 0 leu a main `1370a4e9`; a main já andou depois disso (merge do #751). **Pré-condição de despacho: o executor reconfere o head vivo da main e relê `.github/workflows/security-semgrep.yml` nela antes de editar.** Se o arquivo mudou, esta especificação volta ao 00 para reconciliação.

## Estado que a correção ataca (fase0/99-vito.md §2)

1. Imagem `semgrep/semgrep:latest` sem pin; rulesets `p/typescript|nodejs|secrets` buscados do Registry em runtime — o gate pode mudar sem commit nosso.
2. Sem `.semgrep.yml` próprio (arquivo do 99 na MATRIZ, inexistente); nenhuma regra de tenancy/RLS.
3. "Semgrep SAST" como required check: **NÃO VERIFICADO** (o workflow comenta que exige ação humana na branch protection; o agregador `build` do `ci.yml` não o inclui — workflow separado não entra em `needs`).
4. BOM UTF-8 no início do workflow.

## Coordenação obrigatória antes de despachar (evitar duplicidade)

- **O pin já existe em outra frente:** a Tess (94) aplicou `semgrep/semgrep:1.189.0` no clone local da frente CI todo verde (branch remota `agente/94-ci-onda1-workflows`, ainda sem PR na última leitura; tag `1.189.0` **não verificada no Docker Hub** — se a tag não existir, o run falha fechado, o que é a prova). Decisão do 00, uma das duas, nunca as duas:
  - **(a) preferencial:** pin entra pela frente da Tess; esta frente começa no PR-B (regras) sobre a main já pinada; ou
  - **(b)** pin entra aqui (PR-A) e a Tess retira o item da frente dela.
- Uma única frente de edição por árvore; clone nomeado autorizado via 00; publicação (branch/PR rascunho) pela Tess sob ordem expressa por SHA; G4 do Silas no SHA exato de cada PR; merge só com APROVADO limpo + ordem expressa do Marcelo.
- Licença: engine CE LGPL-2.1; regras do Registry sob Semgrep Rules License v1.0 (uso interno ok). **Não vendorizar/copiar regras `p/*` para dentro do repo** (redistribuição não permitida) — a deriva do Registry é aceita e registrada (ver Decisões), ou os `p/*` saem no futuro em favor de regras próprias. Plataforma AppSec fora (grátis só até 10 contribuidores/10 repos; R$ 0).

## Sequência: 3 PRs pequenos, um por vez

### PR-A — Pin + higiene do workflow (sem mudança de comportamento) — só se decisão (b)
Arquivos exatos:
- `.github/workflows/security-semgrep.yml` (dono 94 Tess; conteúdo revisado pelo 99)

Diff pretendido:
```diff
-﻿name: Security - Semgrep
+name: Security - Semgrep
 ...
     container:
-      image: semgrep/semgrep:latest
+      # Pin intencional (Onda 0A): atualização de versão é PR revisado;
+      # regra/imagem nova upstream não avermelha o gate sem mudança neste repo.
+      image: semgrep/semgrep:1.189.0
```
- Confirmar a tag no Docker Hub antes do commit; se `1.189.0` não existir, usar a última tag estável existente e registrar qual. Pin por digest (`@sha256:…`) é o ideal; se o digest não for confirmável na fonte, pin de versão + registro da limitação (não inventar digest).
- Nada mais muda: mesmos rulesets, mesmo escopo, `--error`, `--metrics=off`, SARIF.
- Mensagem sugerida: `ci(semgrep): pina imagem (sai o :latest) e remove BOM`

### PR-B — Regras próprias de tenancy em modo relatório (não bloqueante, com prazo)
Arquivos exatos:
- `.semgrep.yml` (novo, raiz; dono 99 Vito, revisão obrigatória do 🔐 13 Nilo)
- `tests/semgrep/<rule-id>.ts` (novos, fixtures de teste das regras; co-propriedade 03 — executor confirma antes do commit que tsc/vitest não coletam esses fixtures; se coletarem, mover para `.semgrep-tests/` e ajustar o comando de teste, registrando a troca)
- `.github/workflows/security-semgrep.yml` (dono 94): adiciona step de relatório das regras próprias, sem tocar o step bloqueante atual

Diff pretendido no workflow (step novo, após o scan bloqueante):
```yaml
      - name: Semgrep regras próprias Birthub (relatório, promoção no PR-C)
        id: semgrep_custom
        continue-on-error: true # TEMPORÁRIO e nomeado: calibração das regras de tenancy; remover no PR-C
        run: semgrep scan --config .semgrep.yml --metrics=off --sarif-output=semgrep-custom.sarif --exclude node_modules --exclude dist --exclude tests src server.ts worker.ts scripts
```
+ upload do SARIF custom como artefato e linha no resumo de evidência com a contagem de achados. O `continue-on-error` aqui **não é mascaramento**: é modo relatório declarado, com dono (99), motivo (calibração) e remoção prevista (PR-C); o Silas confere os três no G4.

Regras candidatas v1 (só tenancy; validar padrão a padrão com o 13 contra `src/lib/tenant-prisma.ts`, `src/lib/prisma-interceptors.ts` e `requireTenant`/`getTenantPrisma`, que são o caminho canônico — `90-helio.md`):
1. `birthub.no-raw-prisma-outside-tenant-layer` — import/uso de cliente Prisma cru fora da camada de tenant. Padrões candidatos: `new PrismaClient(...)`, import de `prisma` de módulo genérico. `paths.exclude`: `src/lib/tenant-prisma.ts`, `src/lib/prisma-interceptors.ts`, seeds/scripts governados (lista fechada pelo 13, cada exclusão com motivo no YAML). Severidade inicial WARNING.
2. `birthub.no-bypass-rls-outside-allowlist` — qualquer referência a `app.bypass_rls`/`bypassRls` fora dos arquivos donos do mecanismo (lista do 13). Severidade ERROR desde o início (superfície pequena e crítica).
3. `birthub.no-organization-id-from-request-body` — `organizationId` lido de `req.body`/`request.body` (tenant tem de vir da sessão/`requireTenant`, nunca do payload). Padrões candidatos com `pattern-either`. Severidade WARNING.
4. `birthub.no-raw-unsafe-query` — `$queryRawUnsafe`/`$executeRawUnsafe` (SQL cru sem parametrização contorna RLS e abre injeção). Severidade ERROR; exclusões só com motivo + dono.

Cada regra: `languages: [typescript]`, mensagem em pt-BR dizendo o caminho canônico e o handoff (13 Nilo), `metadata: { owner: "99-vito", reviewer: "13-nilo", category: security }`. Fixture por regra com casos `// ruleid: <id>` (deve casar) e `// ok: <id>` (não deve casar), incluindo o uso canônico via `getTenantPrisma`/`requireTenant` como caso `ok`.

Critério de saída do PR-B: regras validadas e testadas (gates abaixo), contagem de achados no repo real registrada no PR, cada achado classificado (verdadeiro/falso-positivo) com dono — falso-positivo se resolve ajustando a regra ou exclusão governada com motivo, nunca supressão genérica.

### PR-C — Promoção a bloqueante + required check
Arquivos exatos:
- `.github/workflows/security-semgrep.yml` (94): remove `continue-on-error` do step custom, adiciona `--error` a ele (ou funde `--config .semgrep.yml` no step bloqueante, mantendo SARIF único — executor escolhe a forma menor e registra); atualiza o comentário de cabeçalho (some a nota "adicionar na branch protection" se já feito).
- `.semgrep.yml` (99): severidades WARNING restantes sobem para ERROR **somente** para regras com zero falso-positivo na calibração; regra que ainda gera ruído fica em relatório com justificativa e novo prazo — não bloqueia no escuro.
- **Ação humana (via 00 → Marcelo):** confirmar nas settings se o contexto `Semgrep SAST` já é required check na branch protection da main; se não for, adicionar. Sem isso, o gate continua contornável pelo merge mesmo verde/vermelho corretamente. Evidência: leitura das settings registrada no PR (quem confirmou, quando, contexto exato). Alternativa descartada: enfiar no agregador `build` — workflows separados não se ligam por `needs`.

Pré-condição do PR-C: achados verdadeiros do PR-B corrigidos ou com handoff aceito pelo dono do código; nenhum achado aberto sem classificação.

## Decisões que o 00 precisa fechar no despacho
1. Pin pela Tess (a) ou por esta frente (b) — recomendação: (a).
2. Deriva dos rulesets `p/*` do Registry: aceitar registrada (recomendado nesta onda, com revisão mensal do 99) — vendorizar é vedado pela licença das regras.
3. Destino do `p/secrets` (duplica o Gitleaks, que já é gate bloqueante com histórico): manter nesta onda (não enfraquecer gate no mesmo PR que endurece) e decidir a remoção em lote separado — recomendação.
4. Exclusão de `tests` do escopo: manter nesta onda; regras próprias também fora de `tests` (fixtures são testados via `semgrep --test`, não pelo scan).
5. Required check: confirmar/adicionar já no PR-A ou só no PR-C — recomendação: confirmar já (leitura), adicionar no PR-C junto da promoção, para não travar PRs alheios durante a calibração.

## Gates de cada PR (executor; nenhum executado nesta preparação)
- PR-A: parse YAML do workflow; run do PR com Semgrep verde na imagem pinada (prova da tag); diff de 1 arquivo.
- PR-B: `semgrep --validate --config .semgrep.yml`; `semgrep --test --config .semgrep.yml tests/semgrep/` (ou caminho ajustado); scan de relatório com contagem e classificação dos achados anexadas ao PR; step bloqueante atual continua verde (sem regressão); tsc/lint do repo sem coletar fixtures (prova no run).
- PR-C: scan custom bloqueante verde no SHA do PR; prova negativa controlada (fixture temporário violando regra ERROR avermelha o job — feito e revertido antes do merge, registrado); evidência do required check nas settings; CodeQL/secret-scan/Trivy do PR sem regressão.
- Todos: G4 do Silas no SHA exato (APROVADO limpo para merge), PR rascunho, merge só com ordem expressa do Marcelo por SHA. Gate não executado = NÃO EXECUTADO, nunca verde presumido.

## Rollback
- PR-A: reverter o commit restaura `:latest` (volta a deriva; sem impacto em código).
- PR-B: remover step de relatório + `.semgrep.yml` + fixtures; o gate bloqueante atual nunca foi tocado.
- PR-C: reverter o commit volta ao modo relatório; remover o contexto das required checks é ação humana nas settings (registrar quem/quando). Nenhum rollback toca código de produto, banco ou produção.

## Fora de escopo
- Plataforma Semgrep (login/pago), regras de LGPD/PII e auth (lote seguinte, após tenancy calibrada), remoção do `p/secrets`, vendorização de regras, qualquer mudança em `src/**` para corrigir achado (handoff ao dono do código), deploy/produção (NO-GO).

## Pendências / decisão necessária (ao Agente 00)
- Fechar as 5 decisões acima no despacho, nomear clone autorizado e dono único por arquivo (94 workflow, 99 regras, 13 revisão tenancy, 03 fixtures), respeitar teto 8–10 agentes e uma frente por árvore (R5 do G4).
- Evidência desta preparação: este arquivo; base `fase0/99-vito.md` §2 + consolidado item 2; gates NÃO EXECUTADOS (somente leitura).
