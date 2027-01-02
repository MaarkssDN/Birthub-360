# Delta pós-G4/LGPD — templates/sanitização (Agente 67, Teca)

- Base: desenho `2539abdf2` (branch `agente/67-templates-sanitizacao`, clone
  `birthub360-teca-templates-sanitizacao`, lock Teca 67), G4 Silas APROVADO
  COM RESSALVAS (`09-silas-g4-teca-templates.md`) e revisão LGPD Dora 08
  APROVADO COM RESSALVAS (`08-revisao-lgpd-jade-teca.md` §2).
- Este delta incorpora as ressalvas à spec da fatia F1 (Lola 44) sem
  implementar código de outro dono. Sintético, R$ 0, sem push/PR/merge.
- Prova estendida: casos 10–13 em
  `provas/templates-sanitizacao-sintetica.mjs` (13/13).

## 1. Silas R1 — fail-closed em variável desconhecida

Estado conferido por renderizador (base `a3ae7131`):

| Caminho | Variável desconhecida hoje | Veredito |
|---|---|---|
| Cadência (`templateRenderer.service.ts:20-75`, strict) | Lança `TemplateRenderError`; dispatcher traduz p/ toque `failed`, nada sai | ✅ já fail-closed |
| WhatsApp payload (`sanitizer.ts:247`) | Variável fora da whitelist lança erro | ✅ já fail-closed |
| Automações (`automation.engine.ts:71`, 76 Dex) | Remove placeholder silenciosamente (`''`) | ⚠️ não vaza literal, mas sem sinal/auditoria |
| Voz (`telephonyService.ts:67`, `workflowRuntimeShared.ts:405`, 60 Aurora) | Idem, remoção silenciosa | ⚠️ idem |

Spec F1/F4: nenhum caminho pode enviar `{{variavel}}` literal ao cliente
(prova caso 10). Onde hoje há remoção silenciosa, a adoção do contrato
único (§4.2 do desenho) exige **bloquear o envio ou registrar evento de
auditoria** `unknown_variable` (nome da variável, nunca valor) — escolha do
dono do canal, registrada; silêncio não é opção. Na cadência, manter strict.

## 2. Dora — redigir-e-enviar com exceção de bloqueio

Decisão incorporada: PII comum detectada na passada final → redigir, enviar,
logar só categorias. **Exceção: bloquear e escalar ao operador** quando a
categoria for dado sensível (LGPD art. 5º, II) ou de criança/adolescente.

Limite honesto do detector atual: das categorias existentes
(`cpf|credit_card|token|clinical_data|email|phone`, `sanitizer.ts:14`), só
`clinical_data` aproxima dado sensível — e só quando rotulado
(`prontuario:`/`cid:`/`diagnostico:`). Não há detector de dado de
criança/adolescente nem de outras categorias sensíveis (saúde sem rótulo,
religião, biometria etc.). Spec F1, portanto, em duas camadas:

1. `clinical_data` na passada final → **bloqueia o toque** (`failed` com
   código próprio, ex. `[PII_SENSIVEL_BLOQUEADO]`, log só categoria) em vez
   de redigir-e-enviar. Prova caso 11.
2. Demais categorias sensíveis/criança: **depende da Íris 07** definir o que
   é detectável e com que precisão antes de virar regra de bloqueio —
   bloquear por heurística fraca gera falso positivo em cadência legítima.
   Até lá, registrar como limitação conhecida, não como cobertura.

## 3. Dora R1 — passivo histórico (remediação retroativa)

A F1 corrige daqui para frente; PII literal já persistida em
`Activity.observations`, `TimelineEvent.description` e espelho Bitrix segue
em claro. Desenho da varredura (execução é fatia própria, donos 44/41/53 +
Olavo 15; nenhum dado real tocado aqui):

1. **Detecção somente leitura primeiro**: job em lote por organização
   varrendo os três destinos com `detectPiiCategories` (só categorias no
   relatório: contagem por categoria/organização/período, zero valores).
2. **Redação retroativa** com `sanitizeOutboundMessageBody` sobre o campo,
   em lote pequeno com dry-run e relatório antes/depois por contagem;
   Bitrix via API do espelho (dono 53 Vega), sem apagar o registro comercial.
3. **Critério de aceite**: revarredura pós-lote com zero categorias nos
   campos tratados, exceto saudação legítima; relatório arquivado sem PII.
4. Pré-condição: F1 no ar antes (senão o passivo volta a crescer).

## 4. Dora R2/R3 — alerta ao operador e DSR

- **R2**: redação repetida no mesmo template (ex.: ≥3 toques) gera aviso ao
  dono do template para corrigir a origem — contador por
  `templateRef`/organização a partir do log de categorias da F1, sem novo
  armazenamento de corpo.
- **R3**: DSR de eliminação alcança a réplica redigida e o espelho Bitrix;
  hoje sem propagação automatizada — limitação conhecida registrada para
  Dora 08/Olavo 15, não resolvida neste delta.

## 5. Silas R2 — corpus antes de produção

Antes de ligar a passada final em produção: rodar o sanitizador sobre
corpus de templates reais **anonimizados** (sem PII, revisão Íris 07) e
medir falso positivo (saudação, URL, preço, pedido — casos 6–7 da prova) e
falso negativo por categoria. Gate de aceite da F1, não deste desenho;
nenhum template real foi acessado aqui.

## 6. Fatias atualizadas

| Fatia | Dono | Mudança deste delta |
|---|---|---|
| F1 | 44 Lola (revisão 67) | + bloqueio `clinical_data` (§2.1), + corpus anonimizado como gate (§5), + contador p/ alerta R2 (§4) |
| F1b | 44/41/53 + 15 Olavo | Varredura de remediação histórica (§3), após F1 |
| F4 | 76 Dex / 60 Aurora | Variável desconhecida: bloquear ou auditar, nunca silêncio (§1) |
| — | 07 Íris | Definir detectabilidade sensível/criança (§2.2) e validar exceção de bloqueio |

Gates deste delta: prova sintética 13/13 executada; tsc/lint/unit NÃO
EXECUTADOS (desenho + prova `.mjs`, clone sem `node_modules`). G4 delta do
Silas neste SHA; sem autoaprovação.
