#!/usr/bin/env python3
"""Testes stdlib do corpus/runner (sem modelo, sem rede)."""
import hashlib, sys, tempfile, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import bench_lib as lib
from run_benchmark import StubBackend, WhisperBackend


class CorpusTest(unittest.TestCase):
    def test_ampliacoes_obrigatorias(self):
        fx = lib.load_corpus()
        cats = [f["category"] for f in fx]
        self.assertGreaterEqual(cats.count("comando-curto"), 4)  # 1 piloto + 3
        for cat in ("nomes-cidades", "numeros", "pausas", "sem-fala", "banda"):
            self.assertIn(cat, cats)
        banda = {f["id"]: f for f in fx}
        self.assertEqual(banda["banda-16khz"]["text"], banda["banda-8khz"]["text"])
        self.assertEqual(banda["banda-8khz"]["sample_rate"], 8000)

    def test_ruido_deterministico_com_seed(self):
        a = lib.office_noise_samples(1, seed=6301)
        b = lib.office_noise_samples(1, seed=6301)
        c = lib.office_noise_samples(1, seed=9999)
        self.assertEqual(a, b); self.assertNotEqual(a, c)
        self.assertTrue(any(a))  # ruído, não silêncio

    def test_pausas_e_resample(self):
        seg = [100] * 16000
        joined = lib.insert_pauses([seg, seg, seg], 2.5)
        self.assertEqual(len(joined), 3 * 16000 + 2 * 40000)
        self.assertEqual(len(lib.resample(seg, 16000, 8000)), 8000)


class MetricsTest(unittest.TestCase):
    def test_wer_normalizado_numeros(self):
        ref = "valor mil duzentos e cinquenta reais código quatro dois um sete"
        hyp = "valor 1250 reais código 4217"
        self.assertGreater(lib.wer(ref, hyp), 0.3)
        self.assertEqual(lib.wer(ref, hyp, normalized=True), 0.0)
        self.assertEqual(lib.normalize_numeric("vinte e três"), ["23"])

    def test_mediana_p95_shuffle(self):
        self.assertEqual(lib.median([1, 2, 3]), 2)
        self.assertEqual(lib.p95(list(range(1, 21))), 19)
        ids = list(range(15))
        self.assertEqual(lib.shuffled(ids, 6300, 0), lib.shuffled(ids, 6300, 0))
        self.assertNotEqual(lib.shuffled(ids, 6300, 0), lib.shuffled(ids, 6300, 1))


class GatesTest(unittest.TestCase):
    def _rows(self, rtf=0.4):
        base = {"model": "small", "threads": 2, "concurrency": 1,
                "elapsed_s": 1.0, "wer_normalized": 0.05, "rss_peak_mb": 900,
                "hypothesis": "texto"}
        rows = [dict(base, fixture=f, category="limpa", rtf=rtf)
                for f in ("curta-comando", "comercial", "longa")]
        rows.append(dict(base, fixture="silencio", category="sem-fala",
                         rtf=0.1, hypothesis=""))
        rows.append(dict(base, fixture=None, category="cold-load",
                         cold_load_s=10, rtf=None))
        rows.append(dict(base, fixture="longa", category="limpa",
                         concurrency=2, rtf=0.9))
        return rows

    def test_sem_dedicada_sem_veredito(self):
        v = lib.evaluate_gates(self._rows(), dedicated=False,
                               load_ok=True, errors=0)
        self.assertEqual(v["verdict"], "SEM_VEREDITO")

    def test_go_e_nogo(self):
        self.assertEqual(lib.evaluate_gates(
            self._rows(), dedicated=True, load_ok=True, errors=0)["verdict"], "GO")
        self.assertEqual(lib.evaluate_gates(
            self._rows(rtf=5.03), dedicated=True, load_ok=True,
            errors=0)["verdict"], "NO-GO")
        self.assertEqual(lib.evaluate_gates(
            self._rows(), dedicated=True, load_ok=False,
            errors=0)["verdict"], "DESCARTADA")

    def test_vad_fail_closed_no_codigo(self):
        src = Path(__file__).with_name("run_benchmark.py").read_text()
        self.assertIn("vad_filter=True", src)
        self.assertNotIn("vad_filter=False", src)
        self.assertNotIn("--no-vad", src)


if __name__ == "__main__":
    unittest.main()
