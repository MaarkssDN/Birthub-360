#!/usr/bin/env python3
"""Biblioteca do benchmark dedicado faster-whisper (Lira 63).

Somente stdlib: corpus sintético determinístico, métricas e veredito
G1-G10. Sem PSTN, sem dado real. O veredito só existe em rodada
declarada dedicada; smoke/stub nunca gera GO/NO-GO de produção.
"""
import hashlib, json, math, random, re, statistics, struct, unicodedata, wave
from pathlib import Path

SEED = 6300
SAMPLE_RATE = 16000

UNITS = {"zero":0,"um":1,"uma":1,"dois":2,"duas":2,"três":3,"tres":3,"quatro":4,
         "cinco":5,"seis":6,"sete":7,"oito":8,"nove":9,"dez":10,"onze":11,
         "doze":12,"treze":13,"quatorze":14,"catorze":14,"quinze":15,
         "dezesseis":16,"dezessete":17,"dezoito":18,"dezenove":19}
TENS = {"vinte":20,"trinta":30,"quarenta":40,"cinquenta":50,"sessenta":60,
        "setenta":70,"oitenta":80,"noventa":90}
HUNDREDS = {"cem":100,"cento":100,"duzentos":200,"trezentos":300,
            "quatrocentos":400,"quinhentos":500,"seiscentos":600,
            "setecentos":700,"oitocentos":800,"novecentos":900}
SCALES = {"mil":1000,"milhão":1000000,"milhões":1000000}


def tokens(text):
    text = unicodedata.normalize("NFKD", (text or "").lower())
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.findall(r"[a-z0-9]+", text)


def _parse_number_run(words):
    """Converte sequência de palavras numéricas pt-BR em inteiro, ou None."""
    total, current, seen = 0, 0, False
    for w in words:
        if w == "e":
            continue
        if w in UNITS: current += UNITS[w]
        elif w in TENS: current += TENS[w]
        elif w in HUNDREDS: current += HUNDREDS[w]
        elif w in SCALES:
            current = (current or 1) * SCALES[w]
            total += current; current = 0
        else:
            return None
        seen = True
    return total + current if seen else None


def normalize_numeric(text):
    """Tokens com números por extenso/dígitos unificados (ex.: mil
    duzentos e cinquenta -> 1250; quatro dois um sete -> 4217 quando a
    sequência é só dígitos isolados)."""
    raw = re.findall(r"[a-zà-ÿ0-9]+", (text or "").lower())
    out, i = [], 0
    num_words = set(UNITS) | set(TENS) | set(HUNDREDS) | set(SCALES) | {"e"}
    while i < len(raw):
        if raw[i] in num_words and raw[i] != "e":
            j = i
            while j < len(raw) and raw[j] in num_words:
                j += 1
            run = raw[i:j]
            while run and run[-1] == "e":
                run.pop(); j -= 1
            digits = [UNITS[w] for w in run if w in UNITS and UNITS[w] < 10]
            if len(run) >= 3 and len(digits) == len(run):
                out.append("".join(str(d) for d in digits))  # código 4 2 1 7
            else:
                value = _parse_number_run(run)
                out.append(str(value) if value is not None else run[0])
                if value is None:
                    out.extend(run[1:])
            i = j
        else:
            out.extend(tokens(raw[i])); i += 1
    return out


def edit_distance(a, b):
    dp = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        prev, dp[0] = dp[0], i
        for j, y in enumerate(b, 1):
            prev, dp[j] = dp[j], min(dp[j] + 1, dp[j - 1] + 1, prev + (x != y))
    return dp[-1]


def wer(ref, hyp, normalized=False):
    fn = normalize_numeric if normalized else tokens
    r, h = fn(ref), fn(hyp)
    return edit_distance(r, h) / len(r) if r else (0.0 if not h else 1.0)


def median(values):
    return statistics.median(values) if values else None


def p95(values):
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(0, math.ceil(0.95 * len(ordered)) - 1)]


def shuffled(ids, seed, repetition):
    order = list(ids)
    random.Random(seed + repetition).shuffle(order)
    return order


# --- geração determinística de áudio não-fala (stdlib) ---

def write_wav(path, samples, rate=SAMPLE_RATE):
    frames = b"".join(struct.pack("<h", max(-32768, min(32767, int(s))))
                       for s in samples)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        w.writeframes(frames)
    return Path(path)


def silence_samples(duration_s, rate=SAMPLE_RATE):
    return [0] * int(duration_s * rate)


def office_noise_samples(duration_s, seed=6301, rate=SAMPLE_RATE):
    """Ruído de escritório sem fala: ruído filtrado (passa-baixas) de
    baixa amplitude + cliques esparsos, tudo com seed fixa."""
    rng = random.Random(seed)
    out, level = [], 0.0
    clicks = {rng.randrange(int(duration_s * rate)) for _ in range(12)}
    for i in range(int(duration_s * rate)):
        level = 0.92 * level + 0.08 * rng.uniform(-1, 1)
        sample = level * 2600 + (rng.uniform(-1, 1) * 500 if i in clicks else 0)
        out.append(sample)
    return out


def insert_pauses(segment_samples, pause_s, rate=SAMPLE_RATE):
    out = []
    for idx, seg in enumerate(segment_samples):
        if idx:
            out.extend(silence_samples(pause_s, rate))
        out.extend(seg)
    return out


def read_wav_samples(path):
    with wave.open(str(path), "rb") as w:
        rate, n = w.getframerate(), w.getnframes()
        raw = w.readframes(n)
    return list(struct.unpack(f"<{len(raw)//2}h", raw)), rate


def resample(samples, src_rate, dst_rate):
    if src_rate == dst_rate:
        return list(samples)
    ratio = dst_rate / src_rate
    return [samples[min(len(samples) - 1, int(i / ratio))]
            for i in range(int(len(samples) * ratio))]


def sha256_file(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def load_corpus(path=None):
    path = Path(path) if path else Path(__file__).parent / "fixtures.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    return data["fixtures"]


def evaluate_gates(rows, *, dedicated, load_ok, errors):
    """G1-G10 do protocolo. Sem rodada dedicada: sem veredito."""
    if not dedicated:
        return {"verdict": "SEM_VEREDITO",
                "reason": "rodada nao dedicada (smoke/VM compartilhada); "
                          "RTF de producao NAO VERIFICADO"}
    if not load_ok:
        return {"verdict": "DESCARTADA",
                "reason": "load average >= 0,5: rodada com carga externa"}
    cand = [r for r in rows if r.get("model") == "small"
            and r.get("threads") == 2 and r.get("concurrency", 1) == 1]
    speech = [r for r in cand if r.get("fixture")
              and r["category"] != "sem-fala"]
    clean = [r for r in speech if r["category"] in ("limpa", "comando-curto",
                                                     "nomes-cidades")]
    silent = [r for r in cand if r["category"] == "sem-fala"]
    short = [r for r in cand if r["fixture"] in
             ("curta-comando", "comercial")]
    conc2 = [r for r in rows if r.get("model") == "small"
             and r.get("concurrency") == 2]
    def med(rs, key): return median([r[key] for r in rs]) if rs else None
    checks = {
        "G1_rtf_mediano": (med(speech, "rtf"), lambda v: v is not None and v <= 0.5),
        "G2_rtf_p95": (p95([r["rtf"] for r in speech]),
                       lambda v: v is not None and v <= 0.8),
        "G3_latencia_curta_s": (med(short, "elapsed_s"),
                                lambda v: v is not None and v <= 3),
        "G4_wer_limpas_norm": (med(clean, "wer_normalized"),
                               lambda v: v is not None and v <= 0.12),
        "G5_wer_todas_norm": (med(speech, "wer_normalized"),
                              lambda v: v is not None and v <= 0.18),
        "G6_sem_fala": (max([r["rtf"] for r in silent], default=None),
                        lambda v: v is not None and v <= 0.2 and
                        all(not r["hypothesis"].strip() for r in silent)),
        "G7_rss_mb": (max([r["rss_peak_mb"] for r in cand], default=None),
                      lambda v: v is not None and v <= 1536),
        "G8_cold_load_s": (med([r for r in rows if r.get("cold_load_s")],
                               "cold_load_s"),
                           lambda v: v is not None and v <= 60),
        "G9_concorrencia2_rtf": (med(conc2, "rtf"),
                                 lambda v: v is not None and v <= 1.0),
        "G10_erros": (errors, lambda v: v == 0),
    }
    result = {k: {"value": v, "pass": bool(fn(v))} for k, (v, fn) in checks.items()}
    result["verdict"] = "GO" if all(c["pass"] for c in result.values()) else "NO-GO"
    return result
