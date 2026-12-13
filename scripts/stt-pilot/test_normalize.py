"""Testes unitários da normalização numérica (sem modelo, sem rede).

Rodar:  cd scripts/stt-pilot && python -m unittest -v test_normalize
"""
import unittest

from normalize import normalize_tokens
from run_pilot import cer_norm, wer, wer_norm


class NormalizeTokens(unittest.TestCase):
    def check(self, a: str, b: str):
        self.assertEqual(normalize_tokens(a), normalize_tokens(b), (a, b))

    def test_cardinais_simples(self):
        self.assertEqual(normalize_tokens("doze"), ["12"])
        self.assertEqual(normalize_tokens("vinte e três"), ["23"])
        self.assertEqual(normalize_tokens("cento e vinte"), ["120"])
        self.assertEqual(normalize_tokens("dezessete"), ["17"])

    def test_milhares_e_conector(self):
        self.assertEqual(normalize_tokens("mil"), ["1000"])
        self.assertEqual(normalize_tokens("mil duzentos e cinquenta"), ["1250"])
        self.assertEqual(normalize_tokens("quatro mil duzentos e dezessete"), ["4217"])
        self.assertEqual(normalize_tokens("dois milhões e quinhentos mil"), ["2500000"])
        self.assertEqual(normalize_tokens("mil e um"), ["1001"])

    def test_formatos_equivalentes(self):
        self.check("1.000", "mil")
        self.check("12", "doze")
        self.check("1.250", "mil duzentos e cinquenta")
        self.check("4.217", "quatro mil duzentos e dezessete")
        self.check("23 de dezembro", "vinte e três de dezembro")

    def test_percentual_e_moeda(self):
        self.check("10%", "dez por cento")
        self.check("R$ 5", "cinco reais")
        self.check("R$ 1.250", "mil duzentos e cinquenta reais")
        self.assertEqual(normalize_tokens("cem por cento"), ["100", "por", "cento"])

    def test_por_cento_nao_vira_cem(self):
        self.assertEqual(normalize_tokens("dez por cento"), ["10", "por", "cento"])

    def test_nao_funde_numeros_separados(self):
        self.assertEqual(normalize_tokens("dois e três"), ["2", "e", "3"])
        self.assertEqual(normalize_tokens("nove e meia"), ["9", "e", "meia"])
        self.assertEqual(normalize_tokens("nove trinta"), ["9", "30"])

    def test_um_uma_artigo_preservado(self):
        self.assertEqual(normalize_tokens("um preto"), ["um", "preto"])
        self.assertEqual(normalize_tokens("uma proposta"), ["uma", "proposta"])

    def test_texto_sem_numero_inalterado(self):
        self.assertEqual(normalize_tokens("Ribeirão Preto, João!"),
                         ["ribeirao", "preto", "joao"])


class WerNormalizado(unittest.TestCase):
    REF = "O pedido vence em vinte e três de dezembro, no valor de mil duzentos e cinquenta reais."
    HYP = "O pedido vence em 23 de dezembro, no valor de R$ 1.250."

    def test_bruto_penaliza_formato(self):
        self.assertGreater(wer(self.REF, self.HYP), 0.3)

    def test_normalizado_zera_erro_de_formato(self):
        self.assertEqual(wer_norm(self.REF, self.HYP), 0.0)
        self.assertEqual(cer_norm(self.REF, self.HYP), 0.0)

    def test_erro_real_de_conteudo_continua_contando(self):
        hyp = "O pedido vence em 24 de dezembro, no valor de R$ 1.250."
        self.assertGreater(wer_norm(self.REF, hyp), 0.0)
        hyp2 = "O pedido número 4.200 e 17"
        self.assertGreater(wer_norm("O pedido número quatro mil duzentos e dezessete", hyp2), 0.0)

    def test_wer_bruto_inalterado(self):
        # contrato: wer() segue sendo o bruto, sem normalização numérica
        self.assertEqual(wer("dez por cento", "10%"), 1.0)


if __name__ == "__main__":
    unittest.main()
