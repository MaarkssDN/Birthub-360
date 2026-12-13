#!/usr/bin/env python3
"""Piloto isolado faster-whisper local (Agente 63 Lira).

Mede qualidade pt-BR (WER/CER), latência, RTF e RSS de pico com fixtures
sintéticas (TTS local Piper, sem dado real). Não altera dependências do repo:
rode com um venv fora da árvore (faster-whisper + piper-tts).

Uso:
  python run_pilot.py --workdir /tmp/stt-pilot --models tiny base \
      --threads 1 2 --beam 5
Saída: JSON em <workdir>/results.json e resumo no stdout.
"""
import argparse, json, os, re, resource, subprocess, sys, time, unicodedata, urllib.request, wave
from pathlib import Path

from normalize import normalize_tokens

VOICE = "pt_BR-faber-medium"
VOICE_BASE = ("https://huggingface.co/rhasspy/piper-voices/resolve/main/"
              "pt/pt_BR/faber/medium/")


def norm(text: str) -> list[str]:
    text = unicodedata.normalize("NFKD", text.lower())
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.findall(r"[a-z0-9]+", text)


def edit_distance(a: list, b: list) -> int:
    dp = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        prev, dp[0] = dp[0], i
        for j, y in enumerate(b, 1):
            prev, dp[j] = dp[j], min(dp[j] + 1, dp[j - 1] + 1, prev + (x != y))
    return dp[-1]


def wer(ref: str, hyp: str) -> float:
    r, h = norm(ref), norm(hyp)
    return edit_distance(r, h) / len(r) if r else (0.0 if not h else 1.0)


def cer(ref: str, hyp: str) -> float:
    r, h = " ".join(norm(ref)), " ".join(norm(hyp))
    return edit_distance(list(r), list(h)) / len(r) if r else (0.0 if not h else 1.0)


def wer_norm(ref: str, hyp: str) -> float:
    """WER com normalização numérica igual p/ referência e hipótese (complementa o bruto)."""
    r, h = normalize_tokens(ref), normalize_tokens(hyp)
    return edit_distance(r, h) / len(r) if r else (0.0 if not h else 1.0)


def cer_norm(ref: str, hyp: str) -> float:
    r, h = " ".join(normalize_tokens(ref)), " ".join(normalize_tokens(hyp))
    return edit_distance(list(r), list(h)) / len(r) if r else (0.0 if not h else 1.0)


def download_voice(workdir: Path) -> Path:
    onnx = workdir / f"{VOICE}.onnx"
    for suffix in (".onnx", ".onnx.json"):
        dest = workdir / f"{VOICE}{suffix}"
        if not dest.exists():
            urllib.request.urlretrieve(VOICE_BASE + VOICE + suffix, dest)
    return onnx


def synth_fixtures(fixtures: list, workdir: Path) -> dict:
    from piper import PiperVoice
    voice = PiperVoice.load(str(download_voice(workdir)))
    paths = {}
    for fx in fixtures:
        wav_path = workdir / f"{fx['id']}.wav"
        if fx["text"]:
            with wave.open(str(wav_path), "wb") as wav:
                voice.synthesize_wav(fx["text"], wav)
        else:  # silêncio 10 s, 16 kHz mono
            subprocess.run(["ffmpeg", "-y", "-f", "lavfi", "-i",
                            "anullsrc=r=16000:cl=mono", "-t", "10",
                            str(wav_path)], check=True, capture_output=True)
        paths[fx["id"]] = wav_path
    # variantes: ruído -20 dB e 8 kHz sobre a fixture comercial
    src = paths["comercial"]
    noisy = workdir / "comercial-ruido.wav"
    subprocess.run(["ffmpeg", "-y", "-i", str(src), "-f", "lavfi", "-i",
                    "anoisesrc=d=30:c=pink:a=0.1", "-filter_complex",
                    "[1]volume=-20dB[n];[0][n]amix=inputs=2:duration=first",
                    "-ar", "16000", str(noisy)], check=True, capture_output=True)
    paths["comercial-ruido"] = noisy
    tel = workdir / "comercial-8khz.wav"
    subprocess.run(["ffmpeg", "-y", "-i", str(src), "-ar", "8000",
                    str(tel)], check=True, capture_output=True)
    paths["comercial-8khz"] = tel
    return paths


def duration_s(path: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "quiet", "-show_entries",
                          "format=duration", "-of", "csv=p=0", str(path)],
                         capture_output=True, text=True, check=True)
    return float(out.stdout.strip())


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--workdir", required=True)
    ap.add_argument("--models", nargs="+", default=["tiny", "base"])
    ap.add_argument("--threads", nargs="+", type=int, default=[2])
    ap.add_argument("--beam", type=int, default=5)
    ap.add_argument("--vad", action="store_true",
                    help="vad_filter=True (Silero) — essencial p/ silêncio")
    args = ap.parse_args()
    workdir = Path(args.workdir); workdir.mkdir(parents=True, exist_ok=True)
    fixtures = json.loads((Path(__file__).parent / "fixtures.json")
                          .read_text(encoding="utf-8"))["fixtures"]
    ref = {f["id"]: f["text"] for f in fixtures}
    ref["comercial-ruido"] = ref["comercial-8khz"] = ref["comercial"]
    paths = synth_fixtures(fixtures, workdir)
    from faster_whisper import WhisperModel
    results = []
    for model_name in args.models:
        for threads in args.threads:
            t0 = time.perf_counter()
            model = WhisperModel(model_name, device="cpu", compute_type="int8",
                                 cpu_threads=threads)
            cold = time.perf_counter() - t0
            for fid, path in paths.items():
                dur = duration_s(path)
                t0 = time.perf_counter()
                segments, _info = model.transcribe(
                    str(path), language="pt", beam_size=args.beam,
                    vad_filter=args.vad)
                hyp = " ".join(s.text.strip() for s in segments).strip()
                elapsed = time.perf_counter() - t0
                row = {"model": model_name, "threads": threads,
                       "beam": args.beam, "vad": args.vad, "fixture": fid,
                       "audio_s": round(dur, 2), "elapsed_s": round(elapsed, 2),
                       "rtf": round(elapsed / dur, 3) if dur else None,
                       "wer": round(wer(ref[fid], hyp), 4),
                       "cer": round(cer(ref[fid], hyp), 4),
                       "wer_norm": round(wer_norm(ref[fid], hyp), 4),
                       "cer_norm": round(cer_norm(ref[fid], hyp), 4),
                       "hypothesis": hyp}
                results.append(row)
                print(json.dumps(row, ensure_ascii=False), flush=True)
            rss_mb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
            results.append({"model": model_name, "threads": threads,
                            "cold_load_s": round(cold, 2),
                            "rss_peak_mb_process": round(rss_mb, 1)})
            del model
    (workdir / "results.json").write_text(
        json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
