# connection-health — N15 health check de conexão (59 Ruy)

Painel de saúde das integrações: derivação única e testável do estado de cada
conexão (frente 10-observabilidade §7.3). A UI (38 Nara / 32 Ema) só renderiza
`state`/`label`/`action` — a cor nunca é escolhida na tela.

Estados: `healthy` 🟢 (só com SUCCESS provado recente + credencial válida +
leitura fresca) · `degraded` 🟡 (atraso, parcial/incompleto, drift, credencial
expirando) · `action-required` 🔴 (credencial expirada/revogada, falha sem
sucesso provado, atraso crítico) · `empty` ⚪ (nunca rodou) · `stale` ⚪
(leitura do painel velha) · `unknown` ⚪ (sinal inválido/relógio — falha
fechado, nunca verde).

Uso: quem coleta os sinais (motor de sync 52 Lino, estado de credencial
51 Bela/98 Safira, drift) chama `deriveConnectionHealth(signals, now)` por
conexão e `summarizeTenantHealth(tenantId, signalsList, now)` para o painel
do tenant — sinal de outro tenant na lista é erro explícito (isolamento C8).
Saída é allowlist: nenhum campo de credencial/payload atravessa.

Limiares (`HealthThresholds`) são valores iniciais para calibração com dados
reais (frente 10 §3.4), não medições de produção.

Fora deste módulo (handoffs): coleta/emissão dos sinais, persistência,
componentes visuais, alertas e export no `src/index.ts` do pacote.
