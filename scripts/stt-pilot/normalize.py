"""Normalização numérica pt-BR para o WER do piloto STT (Agente 63 Lira).

Ressalva G4 (Silas): o WER bruto penaliza formato numérico — referência por
extenso ("dez por cento", "mil duzentos e cinquenta reais") contra hipótese em
dígitos ("10%", "R$ 1.250"). `normalize_tokens` leva as duas pontas ao mesmo
formato (dígitos); o WER bruto (`norm` em run_pilot.py) continua sendo
reportado e NÃO é substituído.

Cobertura: cardinais por extenso até bilhões, separador de milhar com ponto
("1.250"), "%" e "R$". Fora de escopo (continua contando como erro): decimais
com vírgula, ordinais, horas "9h30" e erro de reconhecimento do número em si
(ex.: "4.200 e 17" contra "4217" segue sendo erro de conteúdo, de propósito).
Sem dependências; roda sem o modelo.
"""
import re
import unicodedata

_UNITS = {"zero": 0, "um": 1, "uma": 1, "dois": 2, "duas": 2, "tres": 3,
          "quatro": 4, "cinco": 5, "seis": 6, "sete": 7, "oito": 8, "nove": 9}
_TEENS = {"dez": 10, "onze": 11, "doze": 12, "treze": 13, "catorze": 14,
          "quatorze": 14, "quinze": 15, "dezesseis": 16, "dezasseis": 16,
          "dezessete": 17, "dezassete": 17, "dezoito": 18, "dezenove": 19,
          "dezanove": 19}
_TENS = {"vinte": 20, "trinta": 30, "quarenta": 40, "cinquenta": 50,
         "sessenta": 60, "setenta": 70, "oitenta": 80, "noventa": 90}
_HUNDREDS = {"cem": 100, "cento": 100, "duzentos": 200, "duzentas": 200,
             "trezentos": 300, "trezentas": 300, "quatrocentos": 400,
             "quatrocentas": 400, "quinhentos": 500, "quinhentas": 500,
             "seiscentos": 600, "seiscentas": 600, "setecentos": 700,
             "setecentas": 700, "oitocentos": 800, "oitocentas": 800,
             "novecentos": 900, "novecentas": 900}
_SCALES = {"mil": 1_000, "milhao": 1_000_000, "milhoes": 1_000_000,
           "bilhao": 1_000_000_000, "bilhoes": 1_000_000_000}

# tipo de palavra: H centenas, T dezenas 20-90, N 10-19, U 0-9
_KIND = {}
for _d, _k in ((_HUNDREDS, "H"), (_TENS, "T"), (_TEENS, "N"), (_UNITS, "U")):
    for _w in _d:
        _KIND[_w] = _k
_VALUE = {**_UNITS, **_TEENS, **_TENS, **_HUNDREDS}
_ALLOWED_AFTER = {None: "HTNU", "H": "TNU", "T": "U", "N": "", "U": ""}


def _strip(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in text if not unicodedata.combining(c))


def _digits(text: str) -> str:
    """'R$ 1.250' -> '1250 reais'; '10%' -> '10 por cento'; '4.217' -> '4217'."""
    text = re.sub(r"(?<=\d)\.(?=\d{3}(?!\d))", "", text)
    text = re.sub(r"r\$\s*(\d+)", r"\1 reais", text)
    return re.sub(r"(\d+)\s*%", r"\1 por cento", text)


def _parse_run(tokens: list[str], i: int):
    """Tenta ler um número por extenso a partir de tokens[i].

    Retorna (valor, índice_seguinte, qtd_palavras_numéricas) ou None.
    """
    total = current = 0
    kind = None          # tipo da última palavra do grupo (<1000) atual
    last_scale = None    # escala mais recente (deve decrescer)
    j, words = i, 0
    while j < len(tokens):
        tok, nxt = tokens[j], j
        if tok == "e" and words and j + 1 < len(tokens):
            nxt = j + 1          # conector: só vale se o próximo continuar o número
            tok = tokens[nxt]
        if tok == "cento" and nxt > 0 and tokens[nxt - 1] == "por":
            break                # "por cento" não é 100
        if tok in _VALUE and _KIND[tok] in _ALLOWED_AFTER[kind]:
            current += _VALUE[tok]
            kind = _KIND[tok]
        elif tok in _SCALES and (current or total or not words) and \
                (last_scale is None or _SCALES[tok] < last_scale) and \
                (current or tok == "mil" or words):
            total += (current or 1) * _SCALES[tok]
            current, kind, last_scale = 0, None, _SCALES[tok]
        else:
            break
        words += 1
        j = nxt + 1
    if not words:
        return None
    return total + current, j, words


def normalize_tokens(text: str) -> list[str]:
    """Tokens (minúsculos, sem acento) com números em dígitos."""
    tokens = re.findall(r"[a-z0-9]+", _digits(_strip(text)))
    out, i = [], 0
    while i < len(tokens):
        parsed = _parse_run(tokens, i) if tokens[i] in _VALUE or tokens[i] in _SCALES else None
        if parsed is None or (parsed[2] == 1 and tokens[i] in ("um", "uma")):
            out.append(tokens[i])  # "um"/"uma" isolado é artigo, não número
            i += 1
        else:
            out.append(str(parsed[0]))
            i = parsed[1]
    return out
