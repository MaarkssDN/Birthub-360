# Piloto faster-whisper local — resultados (Agente 63 Lira, 2026-12-13)

Autorização: Marcelo confirmou prosseguir neste clone (editar/testar local,
sintético, R$ 0, sem push/PR/merge). Branch `agente/63-faster-whisper-piloto`
sobre `a3ae7131`. Lock: transcrição/STT. WhisperX segue adiado; transcrição
paga aguarda autorização financeira.

## Método
- Fixtures sintéticas pt-BR geradas localmente com Piper TTS
  (`pt_BR-faber-medium`), sem dado real: curta, comercial, números, acentos,
  longa (~28,5 s), silêncio 10 s, comercial com ruído rosa −20 dB e 8 kHz.
- Engine em venv fora da árvore (nenhuma dependência nova no repo):
  faster-whisper 1.2.1, ctranslate2 4.9.3, piper-tts 1.9.1, av 14.2.0
  (pin necessário: av 19.1.0 quebra `decode_audio` — `metadata_errors`).
- CPU int8, threads=2, beam=5, language=pt. Duas rodadas: sem VAD
  (tiny+base) e com `vad_filter=True` (base+small).
- VM compartilhada sob carga de agentes (4 vCPU, ~1,3–2,1 GB livres durante
  as rodadas): tempos/RTF são teto pessimista, não capacidade dedicada.
- WER bruto penaliza formato numérico: referência por extenso
  ("dez por cento", "trinta dias", "quatro mil…") vs hipótese em dígitos
  ("10%", "30 dias", "4.217") conta como erro mesmo com conteúdo certo.
  Ler WER junto das hipóteses em `results-*.json`.

## Resultados (médias simples por fixture)
| Rodada | Modelo | WER limpas* | WER todas | RTF mediana | RSS pico processo | Cold load |
|---|---|---|---|---|---|---|
| sem VAD | tiny | 0,283 | 0,272 | 0,42 | 348 MB | 2,8 s |
| sem VAD | base | 0,203 | 0,215 | 1,09 | 570 MB | 23,1 s |
| com VAD | base | 0,191 | 0,209 | 1,04 | 389 MB | 4,8 s |
| com VAD | small | 0,088 | 0,157 | 5,03 | 947 MB | 189 s (inclui download do modelo) |

\* limpas = curta, comercial, acentos, longa.

## Achados
1. **VAD é obrigatório.** Silêncio de 10 s sem VAD: base levou 118,7 s
   (RTF 11,9) e tiny 24,3 s, sem alucinar texto. Com VAD: base 1,0 s,
   small 1,5 s, hipótese vazia nos dois. Ligar o worker sem `vad_filter`
   é inviável.
2. **small é o único com qualidade pt-BR convincente** nas limpas
   (WER 0,088; acentos 0,000; longa 0,071; curta 0,100). base erra a curta
   ("A gente dá retorno para manhã…", WER 0,50) e tiny erra mais
   ("libera um preto" por Ribeirão Preto). O `small` já é o modelo
   declarado no compose (`Systran/faster-whisper-small`).
3. **Ruído −20 dB e 8 kHz não degradaram** base/small na fixture comercial
   (mesma hipótese da limpa) — sinal bom para telefonia, amostra pequena.
4. **Números saem em dígitos e corretos no conteúdo** (4.217, 23, 1.250)
   em base/small; o WER 0,54 da fixture é artefato de formato, não erro
   de conteúdo. Pós-processamento deve normalizar antes de comparar/medir.
5. **Latência nesta VM não prova viabilidade de produção**: RTF mediano
   small 5,0 sob carga compartilhada; mesmo base ~1,0. Em CPU dedicada
   tende a cair muito, mas isso é hipótese — NÃO VERIFICADO aqui.
   Critério proposto (RTF ≤ 0,5, ≤2 threads) **não atingido nesta VM**.
6. **Memória cabe**: RSS pico small 947 MB (processo inteiro, com Piper e
   fixtures no mesmo processo na rodada com VAD) < critério 1,5 GB; sem OOM.

## Recomendação para o item 2 da Onda 2 (ligação ao worker)
- Modelo `small` int8 + `vad_filter=True` sempre; `tiny` descartado por
  qualidade; `base` só como fallback de memória, ciente do erro em comandos
  curtos.
- Antes de ligar: benchmark em CPU dedicada (ou janela sem agentes) para
  RTF real; normalização numérica na comparação; manter contrato STT com
  tenancy, mascaramento PII e rollback por env (spec Aurora 60).
- Dependência no repo (se entrar) só com §15 do Agente 00; este piloto não
  alterou `package.json` nem código do worker.

## Gates
- Piloto executado: 32 transcrições (16 sem VAD + 16 com VAD), resultados
  brutos em `results-sem-vad.json` e `results-com-vad.json`.
- `python -m py_compile run_pilot.py`: ver commit/relatório.
- Typecheck/lint/build do repo: NÃO EXECUTADOS — nenhuma alteração em
  código TypeScript; só `scripts/stt-pilot/` (Python + JSON + Markdown).
- Sem autoaprovação: G4 do Silas pendente sobre este commit.
