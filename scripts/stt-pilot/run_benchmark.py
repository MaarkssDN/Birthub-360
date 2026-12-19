#!/usr/bin/env python3
"""Runner do protocolo de benchmark dedicado (Lira 63, Aurora 60).

Protocolo (60-lira-benchmark-dedicado-criterios.md): aquecimento
descartado, 5 repetições com ordem embaralhada por seed, mediana/p95,
concorrência 1/2/4, cold load à parte, JSON bruto, VAD fail-closed
(vad_filter=True fixo, sem opção de desligar nem fallback).

Veredito G1-G10 só com --dedicated E load < 0,5. Sem isso o JSON sai
rotulado SEM_VEREDITO: número de VM compartilhada/smoke não vira RTF
de produção. --backend stub valida só a mecânica do runner.
"""
import argparse, concurrent.futures, json, os, platform, resource, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import bench_lib as lib


class StubBackend:
    """Mecânica apenas: hipótese vazia, sem modelo. Nunca é benchmark."""
    name = "stub"
    def load(self, model, threads): return 0.0
    def transcribe(self, path, beam):
        assert beam == 5
        return ""


class WhisperBackend:
    name = "faster-whisper"
    def load(self, model, threads):
        from faster_whisper import WhisperModel
        t0 = time.perf_counter()
        self.model = WhisperModel(model, device="cpu", compute_type="int8",
                                  cpu_threads=threads)
        return time.perf_counter() - t0
    def transcribe(self, path, beam):
        # VAD fail-closed: sempre ligado; erro propaga, sem fallback.
        segments, _ = self.model.transcribe(
            str(path), language="pt", beam_size=beam, vad_filter=True)
        return " ".join(s.text.strip() for s in segments).strip()


def machine_info():
    info = {"platform": platform.platform(), "cpu_count": os.cpu_count(),
            "python": platform.python_version(),
            "load_avg_1m": os.getloadavg()[0] if hasattr(os, "getloadavg") else None}
    try:
        import faster_whisper, ctranslate2
        info["faster_whisper"] = getattr(faster_whisper, "__version__", "?")
        info["ctranslate2"] = getattr(ctranslate2, "__version__", "?")
    except Exception:
        info["faster_whisper"] = None
    return info


def run_one(backend, fx, workdir, model, threads, beam, rep, concurrency):
    path = workdir / f"{fx['id']}.wav"
    t0 = time.perf_counter()
    hyp = backend.transcribe(path, beam)
    elapsed = time.perf_counter() - t0
    dur = fx["duration_s"]
    return {"model": model, "threads": threads, "beam": beam, "vad": True,
            "fixture": fx["id"], "category": fx["category"],
            "repetition": rep, "concurrency": concurrency,
            "audio_s": dur, "elapsed_s": round(elapsed, 3),
            "rtf": round(elapsed / dur, 4) if dur else None,
            "wer": round(lib.wer(fx["text"], hyp), 4),
            "wer_normalized": round(lib.wer(fx["text"], hyp, True), 4),
            "hypothesis": hyp,
            "rss_peak_mb": round(
                resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024, 1)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workdir", required=True)
    ap.add_argument("--models", nargs="+", default=["small", "base"])
    ap.add_argument("--threads", nargs="+", type=int, default=[2, 4])
    ap.add_argument("--beam", type=int, default=5)
    ap.add_argument("--repetitions", type=int, default=5)
    ap.add_argument("--backend", choices=["faster-whisper", "stub"],
                    default="faster-whisper")
    ap.add_argument("--dedicated", action="store_true",
                    help="declara janela exclusiva; exige load < 0,5")
    ap.add_argument("--smoke", action="store_true",
                    help="1 repetição, rotulado smoke, sem veredito")
    args = ap.parse_args()
    if args.smoke:
        args.repetitions, args.dedicated = 1, False
    workdir = Path(args.workdir)
    manifest = json.loads((workdir / "corpus-manifest.json")
                          .read_text(encoding="utf-8"))["fixtures"]
    by_id = {f["id"]: f for f in manifest}
    load_start = os.getloadavg()[0]
    rows, errors = [], 0
    for model in args.models:
        for threads in args.threads:
            backend = StubBackend() if args.backend == "stub" else WhisperBackend()
            for cold_rep in range(3):  # cold load à parte, sem download
                cold = backend.load(model, threads)
                rows.append({"model": model, "threads": threads,
                             "cold_load_s": round(cold, 3), "repetition": cold_rep,
                             "fixture": None, "category": "cold-load",
                             "concurrency": 1, "rtf": None,
                             "wer_normalized": None, "hypothesis": "",
                             "elapsed_s": round(cold, 3), "rss_peak_mb": 0})
            try:  # aquecimento descartado
                backend.transcribe(workdir / f"{manifest[0]['id']}.wav", args.beam)
                for rep in range(args.repetitions):
                    for fid in lib.shuffled([f["id"] for f in manifest],
                                            lib.SEED, rep):
                        rows.append(run_one(backend, by_id[fid], workdir,
                                            model, threads, args.beam, rep, 1))
                if model == "small" and threads == 2:  # concorrência candidata
                    for conc in (2, 4):
                        jobs = [by_id["longa"], by_id["comercial"]] * (conc // 2)
                        with concurrent.futures.ThreadPoolExecutor(conc) as pool:
                            futs = [pool.submit(run_one, backend, fx, workdir,
                                                model, threads, args.beam, 0, conc)
                                    for fx in jobs]
                            rows.extend(f.result() for f in futs)
            except Exception as exc:  # fail-closed: registra, não mascara
                errors += 1
                rows.append({"model": model, "threads": threads,
                             "error": f"{type(exc).__name__}: {exc}",
                             "fixture": None, "category": "erro",
                             "concurrency": 1, "rtf": None,
                             "wer_normalized": None, "hypothesis": "",
                             "elapsed_s": 0, "rss_peak_mb": 0})
    measured = [r for r in rows if r.get("fixture")]
    summary = {}
    for model in args.models:
        for threads in args.threads:
            sel = [r for r in measured if r["model"] == model
                   and r["threads"] == threads and r["concurrency"] == 1
                   and r["category"] != "sem-fala"]
            if sel:
                summary[f"{model}/t{threads}"] = {
                    "rtf_median": lib.median([r["rtf"] for r in sel]),
                    "rtf_p95": lib.p95([r["rtf"] for r in sel]),
                    "wer_normalized_median": lib.median(
                        [r["wer_normalized"] for r in sel])}
    verdict = lib.evaluate_gates(
        rows, dedicated=args.dedicated and args.backend == "faster-whisper",
        load_ok=load_start < 0.5, errors=errors)
    out = {"kind": "smoke" if args.smoke else
           ("dedicada" if args.dedicated else "nao-dedicada"),
           "backend": args.backend, "machine": machine_info(),
           "load_avg_start": load_start, "command": " ".join(sys.argv),
           "corpus_sha256": {f["id"]: f["sha256"] for f in manifest},
           "summary": summary, "gates": verdict, "rows": rows}
    dest = workdir / ("results-smoke.json" if args.smoke else "results-benchmark.json")
    dest.write_text(json.dumps(out, ensure_ascii=False, indent=2),
                    encoding="utf-8")
    print(json.dumps({"kind": out["kind"], "summary": summary,
                      "gates": verdict, "errors": errors,
                      "results": str(dest)}, ensure_ascii=False, indent=2))
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
