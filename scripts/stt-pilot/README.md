# Piloto STT local — faster-whisper (Agente 63 Lira)

Mede qualidade pt-BR, latência, RTF e memória do faster-whisper em CPU com
fixtures sintéticas (Piper TTS local, sem dado real). Resultados e
recomendação em `RESULTADOS.md`; preparação em
`blueprint-45-repos/preparacao/63-faster-whisper-piloto-preparacao.md`.

Não adiciona dependência ao repo: rode com venv fora da árvore.

```bash
python3 -m venv /tmp/venv-stt
/tmp/venv-stt/bin/pip install faster-whisper==1.2.1 piper-tts 'av==14.2.0'
/tmp/venv-stt/bin/python scripts/stt-pilot/run_pilot.py \
  --workdir /tmp/stt-pilot --models base small --threads 2 --beam 5 --vad
```

`--vad` (vad_filter Silero) é obrigatório na prática: sem ele, 10 s de
silêncio custaram 118,7 s no modelo base (ver RESULTADOS.md).

Testes (sem modelo, sem rede) e WER normalizado — ver `RESULTADOS.md`:

```bash
cd scripts/stt-pilot && python3 -m unittest -v test_normalize
python3 recompute_normalized.py   # grava results-*-normalizado.json (originais intactos)
```
