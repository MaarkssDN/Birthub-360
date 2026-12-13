# 99 Vito — Revisão de segurança Fides/DSR (somente leitura)

**Data:** 2026-12-12 · **Despacho:** Agente 00 via Dora (08)
**Lido:** `08-fides-fechamento-pendencias.md` §7–§8, `08-fides-avaliacao-readonly.md`,
`08-inventario-propagacao-externa.md` §1/§4. Nada instalado, nenhum clone, nenhuma
credencial lida, sem push/PR. Gates: **NÃO EXECUTADO** (revisão de preparação).

## Veredito: APROVADO COM RESSALVAS (como preparação)

O desenho da Dora está certo no essencial: ADIAR runtime, avaliação read-only
report-only, sem secrets/dado real, ROPA canônico. As ressalvas abaixo são
condições para a execução futura, não objeção à preparação.

## 1. Checklist de manifestos (§7): necessário, não suficiente

O repo é **público**: manifesto `.fides/` é declaração agregada e legível por
máquina de sistemas, fluxos e categorias — o código já revela quase tudo isso,
mas o manifesto entrega o mapa pronto, inclusive lacunas (ex.: "eliminação não
propaga para X" é convite a explorar retenção indevida). O checklist §7 cobre
PII/segredo/host, mas falta a lista fechada de campos proibidos e um controle
automático, porque revisão humana de diff não escala.

**Campos proibidos nos manifestos (allowlist, não blocklist):** só entram nome
lógico do sistema, categoria de dado/titular, finalidade, base legal e caminho
DSR genérico. Proibido: host/IP/URL interna ou de webhook, path de endpoint,
nome de variável de ambiente ou de secret, ID de tenant/cliente/conexão, nome
de cliente, versão exata de sistema externo, topologia (região, provedor de
infra, fila, bucket), prazo de retenção exato por sistema (fica no ROPA) e
qualquer exemplo com dado real ou sintético identificável.
**Controles exigidos na execução:** schema/allowlist validado em CI (campo fora
da lista avermelha), gitleaks já existente cobrindo o diretório, e revisão do
99 no primeiro PR de manifestos e em toda adição de sistema novo — não em todo
diff de categoria.

## 2. Pin sem provenance: aceitável para avaliação, veto para runtime

`ethyca-fides 2.86.2` sem attestation no PyPI **não é veto** para o piloto
desenhado, desde que cumulativo: pin exato + hash do wheel **e das dependências
transitivas** (`pip install --require-hashes`), job sem secrets e
`permissions: contents: read`, actions pinadas por SHA, timeout, nenhum dado
real/credencial no alcance, varredura de vulnerabilidades do pin registrada e
hash conferido contra o JSON oficial do PyPI no ato (não copiado de blog/cache).
O risco residual é supply-chain de código que roda só sobre manifestos e schema
sintético — impacto contido por isolamento. **Vira veto** se qualquer condição
cair, e é veto permanente para runtime/Privacy Center/conector com credencial
sem reavaliação própria (provenance, SBOM, egress e superfície de rede).

## 3. Fluxos que exigem revisão de segurança antes de contar como ativo

Capacidade no código não basta para estes — ativação no inventário vivo exige
revisão nomeada do 99 (+13/07 onde indicado) com evidência, não só contagem:

1. **WhatsApp/Baileys** — sessão não-oficial com auth state em Redis: onde a
   credencial de sessão mora, quem acessa, rotação/revogação, risco de ban e
   de sequestro de sessão por tenant. Sem isso, não contar como ativo.
2. **Voz/Bland.ai** — gravação+transcrição potencialmente sensíveis sem
   eliminação no destino: autenticação do webhook, retenção e país do provedor,
   quem ouve/baixa áudio. Revisão com 07 (LGPD) e 60 (voz).
3. **IA com transcrição/prompts** — egress de PII para 4 provedores: gate de
   consentimento por org evidenciado em execução (não só no código), retenção/
   treino no provedor, minimização antes do envio.
4. **Webhooks sem model de conexão** (Chatwoot, assinatura) — autenticação de
   origem evidenciada por fluxo; webhook sem HMAC/assinatura verificado não
   conta como ativo, conta como achado.
5. **Model `Integration` sem `organizationId` e SMTP global** — se guardam
   configuração ativa fora do tenant, é questão de isolamento (13) antes de
   ser item de inventário.

CRMs externos, Stripe, Omie, Google, Slack, PostHog e enriquecimento seguem o
rito normal do inventário (ativação + base legal + país + caminho DSR), sem
revisão prévia bloqueante — a lacuna de eliminação deles é risco LGPD já
registrado pela Dora, não achado novo de segurança.

## Pendências / decisão necessária
- Nenhuma decisão do Marcelo pedida por esta revisão. Execução da avaliação
  segue dependendo de gatilho numerado + autorização nomeando clone/instalação.
- Se o piloto for autorizado: incorporar §1 (allowlist+CI) e §2 (hashes
  transitivos) como pré-condições no despacho, e §3 como trava do inventário vivo.
