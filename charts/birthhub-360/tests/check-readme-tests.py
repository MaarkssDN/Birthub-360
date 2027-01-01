#!/usr/bin/env python3
"""Confere cobertura do README do chart x arquivos de tests/.

FIX-KUBERNETES-19: sem isto, suíte ou script novo nasce sem linha no mapa
de testes do README e ninguém sabe o que cada arquivo cobre nem onde está
a lacuna. Só stdlib: arquivos são os de tests/ (inclusive este script) e
linhas do mapa são `| `arquivo_test.yaml` | ...` ou
`| `check-*.py` | ...` do README.

FIX-KUBERNETES-37: também valida a contagem de testes citada no README —
por suíte (`| `arquivo_test.yaml` | N testes`) e o total/suítes do
cabeçalho do mapa (`7 suítes helm-unittest (**192 testes**)`) — contra os
`  - it:` reais de cada arquivo. Sem isto, adicionar/remover teste sem
atualizar o mapa passava despercebido.

FIX-KUBERNETES-65: as alegações da prosa do mapa de testes (intro e
parágrafo pós-tabela) também são conferidas: quantidade de scripts de
cobertura e fração de arquivos citados, ``stdlib``/``sem cluster`` dos
scripts (imports só da stdlib, sem subprocess), suíte própria de
``NOTES.txt``/``_helpers.tpl`` em ``helpers_test.yaml``, ``__snapshot__/``
vazio e nenhum snapshot em uso nas suítes, e o passo de cobertura do
``helm-ci.yml`` (nome citado, roda os três scripts) junto dos passos de
lint/template/``helm unittest``. Renomear o passo do CI, passar a usar
snapshot, importar dependência externa ou remover a suíte de helpers
sem atualizar a prosa passava despercebido e o operador lia um mapa de
testes que não é o que roda. O workflow é só lido (pipelines são do
Agente 08). Cobertura e lacuna descritas nas linhas do mapa seguem sem
validação (lacuna declarada).

FIX-KUBERNETES-66: as referências e lacunas das linhas do mapa também
são conferidas: todo arquivo citado entre crases nas células Cobertura/
Lacuna existe (na raiz do chart, em ``templates/``, em ``tests/`` ou no
workflow), delegação a outra suíte/script citada na célula aponta para
linha existente do mapa e não para a própria linha, toda linha tem
célula de cobertura e de lacuna preenchidas, "Sem lacuna declarada
nesta suíte" só aparece em suíte e sem contradição na mesma célula, e
cada script de cobertura declara a própria limitação ("não valida")
na célula de lacuna. Renomear o arquivo delegado, esvaziar a lacuna
ou um script passar a se declarar sem lacuna sem atualizar o mapa
passava despercebido. O restante da cobertura/lacuna descritas nas
linhas segue sem validação (lacuna declarada).

FIX-KUBERNETES-69: as contagens citadas na introdução do mapa de
testes também são conferidas contra as contagens reais computadas
acima: suítes/testes/scripts citados, frações de arquivos citados,
de alegações da prosa e de referências/lacunas das linhas, e a
fração das próprias contagens da introdução; fração a mais na
introdução também reprova. Adicionar alegação/referência conferida
sem atualizar as frações citadas (13/13, 35/35) passava despercebido
e o operador lia uma cobertura que não batia com a conferida, mesmo
risco que a FIX-KUBERNETES-67 fechou na introdução do mapa de
templates e a 68 na introdução da seção Values.
"""
import re
import sys
from pathlib import Path

CHART = Path(__file__).resolve().parent.parent


def test_files() -> list[str]:
    return sorted(p.name for p in (CHART / "tests").iterdir() if p.is_file())


def readme_rows() -> dict[str, int | None]:
    rows: dict[str, int | None] = {}
    for line in (CHART / "README.md").read_text(encoding="utf-8").splitlines():
        match = re.match(r"^\| `([^`]+_test\.yaml|check-[^`]+\.py)` \| (\d+) testes", line)
        if match:
            rows[match.group(1)] = int(match.group(2))
            continue
        match = re.match(r"^\| `([^`]+_test\.yaml|check-[^`]+\.py)` \|", line)
        if match:
            rows.setdefault(match.group(1), None)
    return rows


def readme_header() -> tuple[int, int] | None:
    text = (CHART / "README.md").read_text(encoding="utf-8")
    match = re.search(r"(\d+) suítes helm-unittest \(\*\*(\d+) testes\*\*\)", text)
    return (int(match.group(1)), int(match.group(2))) if match else None


def workflow_text() -> str:
    """Texto do helm-ci.yml (só leitura; pipelines são do Agente 08)."""
    for parent in CHART.parents:
        candidate = parent / ".github" / "workflows" / "helm-ci.yml"
        if candidate.is_file():
            return candidate.read_text(encoding="utf-8")
    return ""


def prose_claims(tests: list[str], covered: int) -> list[tuple[bool, str]]:
    """Alegações da prosa do mapa de testes: (confere, divergência)."""
    readme = (CHART / "README.md").read_text(encoding="utf-8")
    prose = " ".join(readme.split())
    scripts = sorted(t for t in tests if t.startswith("check-"))
    claims: list[tuple[bool, str]] = []

    cited_scripts = re.search(r"(\d+) scripts de cobertura", prose)
    claims.append((
        bool(cited_scripts) and int(cited_scripts.group(1)) == len(scripts),
        f"prosa: mapa cita "
        f"{cited_scripts.group(1) if cited_scripts else 'nenhum'} "
        f"scripts de cobertura, tests/ tem {len(scripts)}",
    ))
    cited_fraction = re.search(r"\((\d+)/(\d+) arquivos citados\)", prose)
    claims.append((
        bool(cited_fraction)
        and (int(cited_fraction.group(1)), int(cited_fraction.group(2)))
        == (covered, len(tests)),
        f"prosa: mapa cita "
        f"{cited_fraction.group(0) if cited_fraction else 'nenhuma fração'}"
        f", real {covered}/{len(tests)} arquivos citados",
    ))
    imports = set()
    script_texts = {}
    for name in scripts:
        script_texts[name] = (CHART / "tests" / name).read_text(
            encoding="utf-8"
        )
        imports |= set(
            re.findall(
                r"^(?:import|from) ([a-z_][a-z0-9_]*)",
                script_texts[name],
                re.MULTILINE,
            )
        )
    external = sorted(imports - sys.stdlib_module_names)
    claims.append((
        "(stdlib, sem cluster)" in prose and not external,
        f"prosa: mapa declara scripts stdlib, imports fora da stdlib: "
        f"{external or 'nenhum'}",
    ))
    # Import de subprocess/os é o canal para chamar cluster/helm;
    # a palavra solta em comentário/regex não conta.
    subprocess_use = sorted(
        name
        for name, text in script_texts.items()
        if re.search(
            r"^(?:import|from) (?:subprocess|os)\b", text, re.MULTILINE
        )
    )
    claims.append((
        "(stdlib, sem cluster)" in prose and not subprocess_use,
        f"prosa: mapa declara scripts sem cluster, uso de subprocess "
        f"em {subprocess_use or 'nenhum'}",
    ))
    helpers_path = CHART / "tests" / "helpers_test.yaml"
    helpers = (
        helpers_path.read_text(encoding="utf-8")
        if helpers_path.is_file()
        else ""
    )
    claims.append((
        "`NOTES.txt`" in prose and "  - NOTES.txt" in helpers,
        "prosa: mapa cita suíte própria de NOTES.txt, "
        "helpers_test.yaml não lista NOTES.txt nos templates",
    ))
    claims.append((
        "`_helpers.tpl`" in prose and "_helpers.tpl" in helpers,
        "prosa: mapa cita suíte própria de _helpers.tpl, "
        "helpers_test.yaml não menciona _helpers.tpl",
    ))
    snapshot_dir = CHART / "tests" / "__snapshot__"
    claims.append((
        "`__snapshot__/` está vazio" in prose
        and snapshot_dir.is_dir()
        and not any(snapshot_dir.iterdir()),
        "prosa: mapa declara __snapshot__/ vazio, diretório ausente "
        "ou com conteúdo",
    ))
    snapshot_use = sorted(
        path.name
        for path in (CHART / "tests").glob("*_test.yaml")
        if re.search(
            r"^\s+- snapshot:", path.read_text(encoding="utf-8"),
            re.MULTILINE,
        )
    )
    claims.append((
        "(nenhum snapshot em uso)" in prose and not snapshot_use,
        f"prosa: mapa declara nenhum snapshot em uso, uso em "
        f"{snapshot_use or 'nenhuma suíte'}",
    ))
    workflow = workflow_text()
    step = re.search(
        r'- name: (Cobertura do README do chart)\n(.*?)(?=\n      - name: |\Z)',
        workflow,
        re.S,
    )
    claims.append((
        bool(step) and '"Cobertura do README do chart"' in prose,
        "prosa: mapa cita passo 'Cobertura do README do chart', "
        "helm-ci.yml não tem esse passo",
    ))
    claims.append((
        bool(step) and all(name in step.group(2) for name in scripts),
        "prosa: passo de cobertura do helm-ci.yml não roda os "
        f"{len(scripts)} scripts de cobertura",
    ))
    for step_name, citation in (
        ("Helm lint", "junto de lint, template"),
        ("Helm template", "junto de lint, template"),
        ("Helm unittest", "`helm unittest`"),
    ):
        claims.append((
            f"- name: {step_name}" in workflow and citation in prose,
            f"prosa: mapa cita CI junto de lint/template/helm "
            f"unittest, helm-ci.yml não tem passo '{step_name}'",
        ))
    return claims


def row_cells() -> dict[str, tuple[str, str]]:
    cells: dict[str, tuple[str, str]] = {}
    for line in (CHART / "README.md").read_text(encoding="utf-8").splitlines():
        match = re.match(
            r"^\| `([^`]+_test\.yaml|check-[^`]+\.py)` \| (.*) \| (.*) \|$",
            line,
        )
        if match:
            cells[match.group(1)] = (match.group(2), match.group(3))
    return cells


def cited_file_exists(ref: str) -> bool:
    candidates = [CHART / ref, CHART / "templates" / ref, CHART / "tests" / ref]
    candidates += [
        parent / ".github" / "workflows" / ref for parent in CHART.parents
    ]
    return any(candidate.is_file() for candidate in candidates)


def row_claims() -> list[tuple[bool, str]]:
    """Referências e lacunas das linhas do mapa: (confere, divergência)."""
    cells = row_cells()
    claims: list[tuple[bool, str]] = []

    cited = sorted({
        ref
        for cobertura, lacuna in cells.values()
        for ref in re.findall(
            r"`([\w./-]+\.(?:yaml|py|tpl|txt|json|yml|md))`",
            f"{cobertura} {lacuna}",
        )
    })
    for ref in cited:
        claims.append((
            cited_file_exists(ref),
            f"linhas do mapa citam `{ref}`, arquivo inexistente a partir "
            "do chart (raiz/templates/tests/workflow)",
        ))

    for name, (cobertura, lacuna) in sorted(cells.items()):
        for target in sorted(set(re.findall(
            r"`([a-z0-9_-]+_test\.yaml|check-[a-z0-9_-]+\.py)`",
            f"{cobertura} {lacuna}",
        ))):
            claims.append((
                target in cells and target != name,
                f"linha de {name} delega para `{target}`, sem linha "
                "própria no mapa ou delegação para si mesma",
            ))

    for name, (cobertura, lacuna) in sorted(cells.items()):
        claims.append((
            bool(cobertura.strip()) and bool(lacuna.strip()),
            f"linha de {name} com célula de cobertura ou de lacuna vazia",
        ))

    for name, (_, lacuna) in sorted(cells.items()):
        if lacuna.startswith("Sem lacuna declarada nesta suíte"):
            claims.append((
                name.endswith("_test.yaml")
                and "não valida" not in lacuna.lower(),
                f"linha de {name} declara sem lacuna fora de suíte ou "
                "contradiz a declaração na mesma célula",
            ))
        if name.startswith("check-"):
            claims.append((
                "não valida" in lacuna.lower(),
                f"linha de {name} não declara a limitação do script "
                "na célula de lacuna",
            ))
    return claims


def intro_claims(
    tests: list[str],
    covered: int,
    suites: int,
    total_tests: int,
    prose_total: int,
    rows_total: int,
) -> tuple[int, int, list[str]]:
    """Contagens citadas na introdução do mapa x contagens reais."""
    readme = (CHART / "README.md").read_text(encoding="utf-8")
    match = re.search(
        r"## Mapa de testes\n(.*?)\n\| Arquivo \|", readme, re.S
    )
    intro = " ".join(match.group(1).split()) if match else ""
    scripts = [t for t in tests if t.startswith("check-")]
    # Números + frações (incl. a das próprias contagens).
    intro_total = 7
    number_claims = [
        ("suítes", r"(\d+) suítes helm-unittest", suites),
        ("testes", r"\(\*\*(\d+) testes\*\*\)", total_tests),
        ("scripts de cobertura", r"(\d+) scripts de cobertura",
         len(scripts)),
    ]
    fraction_claims = [
        ("arquivos citados", r"\((\d+)/(\d+) arquivos citados\)",
         (covered, len(tests))),
        ("alegações da prosa do mapa",
         r"alegações da prosa deste mapa conferidas pelo mesmo "
         r"script \((\d+)/(\d+):", (prose_total, prose_total)),
        ("referências e lacunas das linhas do mapa",
         r"referências e lacunas das linhas do mapa conferidas "
         r"pelo mesmo script \((\d+)/(\d+):", (rows_total, rows_total)),
        ("contagens da introdução",
         r"contagens citadas nesta introdução iguais às contagens "
         r"reais \((\d+)/(\d+):", (intro_total, intro_total)),
    ]
    checked = 0
    divergences: list[str] = []
    for label, pattern, expected in number_claims:
        cited = re.search(pattern, intro)
        if cited and int(cited.group(1)) == expected:
            checked += 1
        else:
            divergences.append(
                f"prosa: introdução do mapa de testes cita {label} "
                f"{cited.group(1) if cited else 'ausente'}, "
                f"real é {expected}"
            )
    for label, pattern, expected in fraction_claims:
        cited = re.search(pattern, intro)
        if cited and (int(cited.group(1)), int(cited.group(2))) == expected:
            checked += 1
        else:
            divergences.append(
                f"prosa: introdução do mapa de testes cita {label} "
                f"{cited.group(1) + '/' + cited.group(2) if cited else 'ausente'}"
                f", real é {expected[0]}/{expected[1]}"
            )
    fractions_cited = re.findall(r"\b\d+/\d+\b", intro)
    if len(fractions_cited) > len(fraction_claims):
        intro_total += len(fractions_cited) - len(fraction_claims)
        divergences.append(
            "prosa: introdução do mapa de testes cita "
            f"{len(fractions_cited)} frações, esperadas "
            f"{len(fraction_claims)} (fração a mais sem conferência)"
        )
    return checked, intro_total, divergences


def suite_counts() -> dict[str, int]:
    counts = {}
    for path in sorted((CHART / "tests").glob("*_test.yaml")):
        counts[path.name] = sum(
            1 for line in path.read_text(encoding="utf-8").splitlines()
            if line.startswith("  - it:")
        )
    return counts


def main() -> int:
    tests, rows = test_files(), readme_rows()
    readme = list(rows)
    missing = [t for t in tests if t not in readme]
    orphan = [t for t in readme if t not in tests]
    duplicated = sorted({t for t in readme if readme.count(t) > 1})
    covered = len(tests) - len(missing)
    print(f"README x tests/: {covered}/{len(tests)} arquivos citados")
    if missing:
        print(f"FALTAM no README: {', '.join(missing)}")
    if orphan:
        print(f"ORFOS no README (nao existem em tests/): {', '.join(orphan)}")
    if duplicated:
        print(f"DUPLICADOS no README: {', '.join(duplicated)}")

    counts = suite_counts()
    divergentes = []
    for name, real in counts.items():
        citado = rows.get(name)
        if citado is None:
            divergentes.append(f"{name}: sem contagem citada (real {real})")
        elif citado != real:
            divergentes.append(f"{name}: README {citado} x real {real}")
    total = sum(counts.values())
    header = readme_header()
    if header is None:
        divergentes.append("cabecalho do mapa sem 'N suites helm-unittest (**M testes**)'")
    elif header != (len(counts), total):
        divergentes.append(
            f"cabecalho: README {header[0]} suites/{header[1]} testes "
            f"x real {len(counts)} suites/{total} testes"
        )
    print(f"README x contagem: {len(counts)} suites, {total} testes")
    if divergentes:
        print(f"CONTAGENS DIVERGENTES: {'; '.join(divergentes)}")
    # FIX-KUBERNETES-65: alegações da prosa do mapa de testes
    # (intro e parágrafo pós-tabela) conferidas contra tests/,
    # __snapshot__/ e o helm-ci.yml (só lido).
    claims = prose_claims(tests, covered)
    checked = sum(1 for ok, _ in claims if ok)
    print(f"Alegações da prosa do mapa de testes conferidas: "
          f"{checked}/{len(claims)} "
          "(scripts/stdlib/sem cluster/helpers/snapshot/passo de CI)")
    for ok, divergence in claims:
        if not ok:
            print(f"DIVERGE: {divergence}")
    # FIX-KUBERNETES-66: referências e lacunas das linhas do mapa
    # conferidas contra o chart e o próprio mapa.
    rows_claims = row_claims()
    rows_checked = sum(1 for ok, _ in rows_claims if ok)
    print(f"Referências e lacunas das linhas do mapa conferidas: "
          f"{rows_checked}/{len(rows_claims)} "
          "(arquivos citados/delegações/células/sem lacuna/limitação)")
    for ok, divergence in rows_claims:
        if not ok:
            print(f"DIVERGE: {divergence}")
    # FIX-KUBERNETES-69: contagens citadas na introdução do mapa
    # de testes x contagens reais computadas acima (suítes/testes/
    # scripts e frações; fração a mais reprova).
    intro_checked, intro_total, intro_divergences = intro_claims(
        tests, covered, len(counts), total, len(claims), len(rows_claims)
    )
    print(f"Contagens da introdução do mapa de testes conferidas: "
          f"{intro_checked}/{intro_total} "
          "iguais às contagens reais (suítes/testes/scripts/frações)")
    for divergence in intro_divergences:
        print(f"DIVERGE: {divergence}")
    return 1 if (
        missing or orphan or duplicated or divergentes
        or checked < len(claims) or rows_checked < len(rows_claims)
        or intro_checked < intro_total
    ) else 0


if __name__ == "__main__":
    sys.exit(main())
