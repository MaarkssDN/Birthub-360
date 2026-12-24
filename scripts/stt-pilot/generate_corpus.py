#!/usr/bin/env python3
"""Gera o corpus sintético ampliado do benchmark (Lira 63).

Fala: Piper local (venv fora da árvore, voz pt_BR-faber-medium).
Sem-fala/pausas/8kHz: geradores determinísticos com seed (bench_lib).
Saída: WAVs + corpus-manifest.json com SHA-256 de cada fixture.
Sem dado real, sem PSTN (8 kHz é só arquivo de banda estreita).
"""
import argparse, json, subprocess, sys, wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import bench_lib as lib
from run_pilot import download_voice


def synth_speech(text, path, voice):
    with wave.open(str(path), "wb") as wav:
        voice.synthesize_wav(text, wav)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workdir", required=True)
    ap.add_argument("--non-speech-only", action="store_true",
                    help="gera só silêncio/ruído (sem Piper); p/ smoke")
    args = ap.parse_args()
    workdir = Path(args.workdir); workdir.mkdir(parents=True, exist_ok=True)
    fixtures = lib.load_corpus()
    voice = None
    if not args.non_speech_only:
        from piper import PiperVoice
        voice = PiperVoice.load(str(download_voice(workdir)))
    manifest = []
    for fx in fixtures:
        path = workdir / f"{fx['id']}.wav"
        kind = fx.get("kind", "speech")
        if kind == "silence":
            lib.write_wav(path, lib.silence_samples(fx.get("duration_s", 10)))
        elif kind == "noise-office":
            lib.write_wav(path, lib.office_noise_samples(
                fx.get("duration_s", 10), seed=fx.get("seed", 6301)))
        elif args.non_speech_only:
            continue
        elif kind == "speech-pauses":
            parts = []
            for idx, seg in enumerate(fx["segments"]):
                tmp = workdir / f".{fx['id']}-{idx}.wav"
                synth_speech(seg, tmp, voice)
                samples, rate = lib.read_wav_samples(tmp)
                parts.append(lib.resample(samples, rate, lib.SAMPLE_RATE))
                tmp.unlink()
            lib.write_wav(path, lib.insert_pauses(parts, fx.get("pause_s", 2.5)))
        elif fx.get("derived_from"):
            src = workdir / f"{fx['derived_from']}.wav"
            subprocess.run(["ffmpeg", "-y", "-i", str(src), "-ar",
                            str(fx.get("sample_rate", 8000)), str(path)],
                           check=True, capture_output=True)
        else:
            synth_speech(fx["text"], path, voice)
        samples, rate = lib.read_wav_samples(path)
        manifest.append({"id": fx["id"], "category": fx["category"],
                         "kind": kind, "text": fx["text"],
                         "sample_rate": rate,
                         "duration_s": round(len(samples) / rate, 3),
                         "sha256": lib.sha256_file(path)})
        print(json.dumps(manifest[-1], ensure_ascii=False))
    # variantes herdadas do piloto sobre a comercial
    if not args.non_speech_only:
        src = workdir / "comercial.wav"
        ref = next(f["text"] for f in fixtures if f["id"] == "comercial")
        for fid, cmd in (
            ("comercial-ruido", ["ffmpeg", "-y", "-i", str(src), "-f", "lavfi",
                                 "-i", "anoisesrc=d=30:c=pink:a=0.1:seed=6302",
                                 "-filter_complex",
                                 "[1]volume=-20dB[n];[0][n]amix=inputs=2:duration=first",
                                 "-ar", "16000"]),
            ("comercial-8khz", ["ffmpeg", "-y", "-i", str(src), "-ar", "8000"]),
        ):
            path = workdir / f"{fid}.wav"
            subprocess.run(cmd + [str(path)], check=True, capture_output=True)
            samples, rate = lib.read_wav_samples(path)
            manifest.append({"id": fid, "category": "limpa", "kind": "variant",
                             "text": ref, "sample_rate": rate,
                             "duration_s": round(len(samples) / rate, 3),
                             "sha256": lib.sha256_file(path)})
    (workdir / "corpus-manifest.json").write_text(
        json.dumps({"seed": lib.SEED, "fixtures": manifest},
                   ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"manifest: {len(manifest)} fixtures em {workdir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
