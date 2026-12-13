"""Recalcula WER/CER normalizados (numérico) a partir de results-*.json já salvos.

Não precisa do modelo nem de rede. NÃO altera os arquivos originais: grava
results-*-normalizado.json ao lado, com os campos originais + wer_norm/cer_norm,
e imprime WER bruto vs normalizado (médias simples por modelo).

Uso: python recompute_normalized.py [results-sem-vad.json results-com-vad.json]
"""
import json
import statistics
import sys
from pathlib import Path

from run_pilot import cer_norm, wer_norm

HERE = Path(__file__).parent
CLEAN = {"curta-comando", "comercial", "acentos", "longa"}  # mesma definição do RESULTADOS.md


def main(files: list[str]) -> int:
    fixtures = json.loads((HERE / "fixtures.json").read_text(encoding="utf-8"))["fixtures"]
    ref = {f["id"]: f["text"] for f in fixtures}
    ref["comercial-ruido"] = ref["comercial-8khz"] = ref["comercial"]
    for name in files:
        src = HERE / name
        rows = json.loads(src.read_text(encoding="utf-8"))
        out = []
        for r in rows:
            if "fixture" in r:
                r = {**r, "wer_norm": round(wer_norm(ref[r["fixture"]], r["hypothesis"]), 4),
                     "cer_norm": round(cer_norm(ref[r["fixture"]], r["hypothesis"]), 4)}
            out.append(r)
        dst = src.with_name(src.stem + "-normalizado.json")
        dst.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"\n{name} -> {dst.name}")
        print(f"{'modelo':8} {'subconj':8} {'WER bruto':>9} {'WER norm':>9}")
        for model in sorted({r["model"] for r in out if "fixture" in r}):
            for label, keep in (("limpas", lambda r: r["fixture"] in CLEAN),
                                ("todas", lambda r: True)):
                sel = [r for r in out if r.get("model") == model and "fixture" in r and keep(r)]
                print(f"{model:8} {label:8} {statistics.mean(r['wer'] for r in sel):9.3f} "
                      f"{statistics.mean(r['wer_norm'] for r in sel):9.3f}")
        for r in out:
            if r.get("fixture") == "numeros":
                print(f"  numeros {r['model']}: bruto {r['wer']} -> norm {r['wer_norm']} "
                      f"| {r['hypothesis']}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:] or ["results-sem-vad.json", "results-com-vad.json"]))
