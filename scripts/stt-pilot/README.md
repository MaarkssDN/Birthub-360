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

## Benchmark dedicado — corpus ampliado + runner (Lira 63)

Protocolo e limiares G1–G10: `blueprint-45-repos/preparacao/60-lira-benchmark-dedicado-criterios.md`.
Corpus: 15 fixtures em `fixtures.json` (comandos curtos ×3, nomes/cidades,
números extenso+dígitos, pausas longas, ruído de escritório sem fala com
seed, par 16 kHz/8 kHz em arquivo) + variantes ruído/8 kHz da comercial.

```bash
/tmp/venv-stt/bin/python scripts/stt-pilot/generate_corpus.py --workdir /tmp/stt-bench
/tmp/venv-stt/bin/python scripts/stt-pilot/run_benchmark.py \
  --workdir /tmp/stt-bench --models small base --threads 2 4 --dedicated
python3 -m unittest discover -s scripts/stt-pilot -p 'test_*.py'
```

Runner: aquecimento descartado, 5 repetições embaralhadas por seed,
mediana/p95, concorrência 1/2/4, cold load à parte, JSON bruto com
hashes/máquina/load, WER bruto e normalizado, VAD fail-closed
(`vad_filter=True` fixo, sem fallback). Veredito só com `--dedicated`
e load < 0,5; `--smoke`/`--backend stub` validam a mecânica e saem
`SEM_VEREDITO` — RTF de produção continua NÃO VERIFICADO até a janela
dedicada. Sem PSTN, sem dado real, sem dependência nova no repo.
