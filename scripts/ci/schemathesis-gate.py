#!/usr/bin/env python3
"""Gate do Schemathesis (Agente 94, PR #567) — separa o que BLOQUEIA do que só REPORTA.

O fuzz roda com TODOS os checks (nenhum é desligado). Depois, este script lê o relatório JSON e:
  - REPORT_ONLY (ST201, ST202, ST103): validação frouxa/spec x código. Aparece no log, no step
    summary e no artefato, como ::warning::, mas NÃO derruba o job. Destino: demanda
    docs/orchestration/demands/DEM-20261209-SCHEMATHESIS-VALIDACAO.md (triagem Zara 21).
    Exceção deliberada: ST103 de status 5xx continua coberto pelo ST101 (bloqueante).
  - QUALQUER outro código (ST101, ST102, ST108, ST204, ST30x...) e qualquer erro de execução
    (`errors`, ex.: Network Error) BLOQUEIA.
  - Relatório ausente/ilegível, ou zero operações/casos testados, BLOQUEIA.
  - ST302 (Created resource not found) é BLOQUEANTE, exceto nas sequências que passam por
    `DELETE /api/companies/{id}` (soft delete em cascata de contatos/leads, DEBT-0019; decisão do
    dono do produto, handoff .agents/handoffs/onda-49/21-para-94-st302-company-delete-cascade.md):
    só essas viram REPORTADAS. Para saber a sequência o gate lê o JUnit (`--junit`), que traz os
    `curl` de cada caso; sem JUnit legível, ST302 BLOQUEIA (falha fechada). ST302 de qualquer
    outra sequência continua bloqueando.
Uso: schemathesis-gate.py [--junit <junit.xml>] <relatorio.json> [<relatorio.json> ...]
     (exit 1 se algo bloquear)
"""
import json
import re
import sys
import xml.etree.ElementTree as ET

REPORT_ONLY = {"ST201", "ST202", "ST103"}

# Sequência com exclusão de empresa: o `curl -X DELETE .../api/companies/<id>` aparece no
# "Reproduce with:" do caso.
COMPANY_DELETE_RE = re.compile(r"curl -X DELETE [^\n]*?/api/companies/[^\s'\"/]+(?:\s|'|\"|$)")
CASE_SPLIT_RE = re.compile(r"\n\s*\d+\. Test Case ID: ")


def st302_split(junit_path):
    """Devolve (casos ST302 com DELETE /companies/{id}, demais casos ST302) ou None se ilegível."""
    try:
        root = ET.parse(junit_path).getroot()
    except (OSError, ET.ParseError):
        return None
    company, other = 0, 0
    for failure in root.iter("failure"):
        text = "\n" + (failure.text or "")
        for case in CASE_SPLIT_RE.split(text)[1:]:
            if "- ST302" not in case:
                continue
            if COMPANY_DELETE_RE.search(case):
                company += 1
            else:
                other += 1
    return company, other


def main(paths, junit=None):
    blocking = []
    reported = []
    for path in paths:
        try:
            with open(path, encoding="utf-8") as f:
                report = json.load(f)
        except (OSError, ValueError) as exc:
            blocking.append(f"{path}: relatório ausente/ilegível ({exc})")
            continue
        ops = report.get("operations") or {}
        cases = report.get("test_cases") or {}
        if not ops.get("tested") or not cases.get("generated"):
            blocking.append(f"{path}: zero operações/casos testados")
        for err in report.get("errors") or []:
            blocking.append(f"{path}: erro de execução: {json.dumps(err, ensure_ascii=False)[:200]}")
        for failure in report.get("failures") or []:
            code = failure.get("code", "?")
            line = f"{code} {failure.get('title', '')}: {failure.get('count', 0)} caso(s) em {len(failure.get('operations') or [])} operação(ões) [{path}]"
            if code == "ST302":
                split = st302_split(junit) if junit else None
                if split is None:
                    blocking.append(f"{line} (JUnit ausente/ilegível: não dá para isolar a sequência DELETE /companies/{{id}})")
                elif split[1] == 0 and split[0] > 0:
                    reported.append(f"{line} — só sequências com DELETE /companies/{{id}} ({split[0]} caso(s), DEBT-0019)")
                else:
                    blocking.append(f"{line} — {split[1]} caso(s) ST302 fora da sequência DELETE /companies/{{id}} ({split[0]} dentro)")
                continue
            (reported if code in REPORT_ONLY else blocking).append(line)

    print("== Schemathesis gate ==")
    for line in reported:
        print(f"::warning::REPORTADO (não bloqueia, demanda DEM-20261209-SCHEMATHESIS-VALIDACAO): {line}")
    for line in blocking:
        print(f"::error::BLOQUEANTE: {line}")
    print(f"reportados={len(reported)} bloqueantes={len(blocking)}")
    return 1 if blocking else 0


if __name__ == "__main__":
    args = sys.argv[1:]
    junit = None
    if args[:1] == ["--junit"] and len(args) >= 2:
        junit, args = args[1], args[2:]
    if not args:
        print("uso: schemathesis-gate.py [--junit <junit.xml>] <relatorio.json>...", file=sys.stderr)
        sys.exit(2)
    sys.exit(main(args, junit))
