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
Uso: schemathesis-gate.py <relatorio.json> [<relatorio.json> ...]  (exit 1 se algo bloquear)
"""
import json
import sys

REPORT_ONLY = {"ST201", "ST202", "ST103"}


def main(paths):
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
            (reported if code in REPORT_ONLY else blocking).append(line)

    print("== Schemathesis gate ==")
    for line in reported:
        print(f"::warning::REPORTADO (não bloqueia, demanda DEM-20261209-SCHEMATHESIS-VALIDACAO): {line}")
    for line in blocking:
        print(f"::error::BLOQUEANTE: {line}")
    print(f"reportados={len(reported)} bloqueantes={len(blocking)}")
    return 1 if blocking else 0


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("uso: schemathesis-gate.py <relatorio.json>...", file=sys.stderr)
        sys.exit(2)
    sys.exit(main(sys.argv[1:]))
