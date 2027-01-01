# Sol 62 — desenho de consentimento/aviso de gravação (B2-19)

Linhagem: base despachada `24211e4a` (storage por tenant, G4 Silas APROVADO COM
RESSALVAS, R2 = consentimento/aviso é pré-condição de captura real) →
`fea4be83b` (gate fail-closed no storage) → este lote (desenho + travas
sintéticas). **Sem captura real, sem PSTN, produção NO-GO, R$ 0.**

## Princípios

1. **Aviso antes de gravar, opt-in explícito, desligado por padrão.** Silêncio,
   ausência de recusa ou detecção pós-hoc (`detectRecordingConsent`) **não**
   são consentimento — corrigem a inferência apontada na revisão Aurora 60.
2. **Recusa não encerra a conversa**: segue sem gravação.
3. **Dois eixos separados**: consentimento do interlocutor (este desenho) ×
   base legal da organização para provedor externo
   (`assertPiiExternalConsent`, fail-closed). Ambos precisam passar antes do
   primeiro upload; um não substitui o outro.
4. **Fail-closed em toda borda**: estado desconhecido, evento fora de ordem,
   timestamp regressivo/inválido ou evidência incompleta bloqueiam.

## Máquina de estados (implementada, pura, sem I/O)

`src/features/voice-hub/recording/consentNotice.ts`:

```
idle ──present_notice──▶ notice_presented ──opt_in──▶ granted ──revoke──▶ revoked
                              │  ├─opt_out──────▶ denied   (terminal na sessão)
                              │  └─notice_timeout▶ expired  (silêncio ≠ consentimento)
                              └─ opt_in sem aviso: recusado
```

- `canRecord(state)` só é verdadeiro em `granted` com `noticeVersion`,
  `grantedAt` e `evidenceId` presentes.
- Efeitos declarados para o chamador executar (a máquina não executa nada):
  `capture_allowed`, `capture_blocked`, `stop_capture`, `purge_recording`,
  `log_evidence`.
- `toRecordingConsentEvidence(state)` produz a evidência consumida por
  `assertRecordingConsent` no storage; qualquer estado ≠ `granted` é recusado
  pelo gate existente — integração provada em teste sintético.

## Aviso ao interlocutor (conteúdo mínimo, texto final é jurídico)

Antes de qualquer captura, apresentar de forma clara e registrável:
que a conversa será gravada; finalidade; quem acessa; prazo de retenção
vigente da organização (sem prazo hardcoded — decisão jurídica pendente);
como recusar sem prejuízo e como revogar depois. A versão do texto
(`noticeVersion`) entra na evidência para auditoria. Canal do aviso (áudio,
tela, mensagem) depende do canal da conversa e fica para o lote de ligação
com 61/65; nenhum canal real é ativado aqui.

## Evidência e revogação

- Evidência mínima sem PII bruta: `evidenceId`, `noticeVersion`,
  `noticePresentedAt`, `grantedAt`, tenant/sessão pelo chamador.
- Revogação a qualquer momento após a concessão: efeito `stop_capture` +
  `purge_recording`. O expurgo executável (versões em bucket versionado,
  trilha) é Fatia B/C já registrada; este lote declara o efeito e o testa,
  não finge o mecanismo.
- Retenção, suboperadores nomeados e transferência internacional seguem
  decisão Marcelo/jurídico (Íris 07), fora deste lote.

## Travas sintéticas entregues

`tests/unit/features/voice-hub/recordingConsentNotice.test.ts` (7 testes):
caminho feliz aviso→opt-in→evidência aceita pelo storage; opt-in sem aviso
recusado; recusa terminal; timeout bloqueia; revogação para e exige expurgo;
timestamp regressivo/inválido e token inválido recusados sem mudar estado;
aviso duplicado e revogação sem concessão recusados.

## Fora de escopo / travas restantes

Captura real e qualquer ativação (decisão Marcelo, R1 do G4: KMS/bucket são
custo/infra); texto jurídico final do aviso; expurgo executável e retenção
validada; acoplamento do chamador real + `assertPiiExternalConsent` no mesmo
lote de ligação; G4 delta do Silas neste SHA; publicação Tess regra 007.
