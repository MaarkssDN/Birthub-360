#!/usr/bin/env python3
"""Confere cobertura do README do chart x chaves top-level de values.yaml.

FIX-KUBERNETES-16: sem isto, chave nova em values.yaml nasce sem linha na
tabela do README e o operador volta a ler o YAML inteiro. Só stdlib:
chaves top-level são as linhas sem indentação `chave:` de values.yaml e
linhas da tabela são `| `chave` | ...` do README.

FIX-KUBERNETES-39: também valida o default escalar top-level. Chave com
valor inline em values.yaml (`chave: 2`, `chave: []`, `chave: ''`) precisa
citar exatamente esse literal na célula Default do README; trocar o
default sem atualizar o mapa reprova nomeando a chave.

FIX-KUBERNETES-41: também valida o default escalar aninhado direto
(filho imediato, indentação de 2 espaços, de uma chave composta). A
célula Default da chave-mãe precisa citar `filho: literal` (aspas do
YAML opcionais) ou o literal entre crases; trocar esse default sem
atualizar o mapa reprova nomeando `mae.filho`.

FIX-KUBERNETES-42: também valida o default escalar aninhado profundo
em mapa (indentação de 4+ espaços, fora de listas — ex.:
`ingress.annotations.*`, `worker.autoscaling.*`,
`strategy.rollingUpdate.*`), com a mesma regra de citação na célula
Default da chave top-level; divergência reprova nomeando o caminho
completo. O restante do default composto descrito em prosa e a
descrição seguem não validados aqui.

FIX-KUBERNETES-43: também valida o default escalar dentro de lista
(item escalar ou chave de objeto em lista — ex.:
`securityContext.capabilities.drop`, `ingress.hosts[].paths[]`,
`ingress.tls[]`, `topologySpreadConstraints[]`), com a mesma regra de
citação na célula Default da chave top-level; divergência reprova
nomeando o caminho. O restante do default composto descrito em prosa
e a descrição seguem não validados aqui.

FIX-KUBERNETES-52: também valida o marcador de opt-in da descrição.
Chave top-level com filho direto `enabled: false` precisa abrir a
célula Descrição com `**Opt-in desligado.**` (ou `desligada`), e
nenhuma outra chave pode abrir assim; ligar um opt-in por padrão
mantendo o marcador, ou esquecer o marcador de recurso desligado por
padrão, reprova nomeando a chave. O restante do default composto
descrito em prosa e o restante da descrição seguem não validados.

FIX-KUBERNETES-55: também valida os enums do values.schema.json. Todo
valor de enum (ex.: `image.pullPolicy`, `ingress.hosts[].paths[].pathType`,
`service.type`, `strategy.type`) precisa estar citado entre crases na
linha da chave top-level no README; adicionar/remover valor aceito no
schema sem atualizar a tabela reprova nomeando o caminho. Sem isto, o
operador não sabia pela tabela que `pullPolicy` aceita Always/Never nem
que `pathType` aceita Exact/Prefix. O restante do default composto
descrito em prosa e o restante da descrição seguem não validados.

FIX-KUBERNETES-56: também valida as faixas numéricas do
values.schema.json (`minimum`/`maximum`, inclusive via `$ref` para
`definitions` e dentro de `anyOf`). Cada faixa precisa estar citada na
linha da chave top-level no README como `folha ≥mínimo` ou
`folha mínimo–máximo`; apertar/alargar uma faixa no schema sem
atualizar a tabela reprova nomeando o caminho. Sem isto, o operador
não sabia pela tabela, p.ex., que `replicaCount` exige ≥1, que os
targets de autoscaling aceitam 0–100 nem que `service.port` e
`egressPorts` aceitam 1–65535. O restante do default composto
descrito em prosa e o restante da descrição seguem não validados.

FIX-KUBERNETES-57: também valida as restrições textuais do
values.schema.json (`minLength`, `pattern` e `required`, inclusive
dentro de `anyOf` e de `items`). Cada restrição precisa estar citada
na linha da chave top-level no README na convenção deste script
(`folha` não vazio / `folha` obrigatório / rótulo do padrão conhecido);
apertar uma restrição no schema sem atualizar a tabela reprova
nomeando o caminho. Sem isto, o operador não sabia pela tabela que
`image.repository`, `imagePullSecrets[].name` e o `host` do ingress
não podem ser vazios, que `name` é obrigatório em cada pull secret,
nem que `maxSurge`/`maxUnavailable` aceitam percentual e as portas
de `env` aceitam string numérica 1–65535. Padrão novo ou alterado
sem rótulo conhecido reprova até a tabela citar o padrão. O restante
do default composto descrito em prosa e o restante da descrição
seguem não validados.

FIX-KUBERNETES-58: também valida a classificação de objeto de cada
chave composta top-level do values.schema.json
(`additionalProperties` direto, via `$ref` para `definitions`, em
`items` de lista ou no ramo de mapa de `anyOf`): objeto fechado
(`false`, chave desconhecida falha no render), campo livre (`true`,
conteúdo interno só barrado pelo Kubernetes no apply) ou mapa tipado
(`additionalProperties` com tipo). A célula Descrição precisa citar
exatamente o marcador da classe (`objeto fechado` / `campo livre` /
`mapa tipado`) e nenhum outro; abrir/fechar um objeto no schema sem
atualizar a tabela reprova nomeando a chave. Sem isto, o operador
não sabia pela tabela onde chave desconhecida falha nem onde o
conteúdo é livre. A classificação dos objetos aninhados (ex.:
`ingress.hosts[]`, `migrations.image`, `worker.resources`), o
restante do default composto descrito em prosa e o restante da
descrição seguem não validados.

FIX-KUBERNETES-59: também valida a classificação de objeto dos
objetos aninhados do values.schema.json (ex.: `ingress.hosts[]`,
`ingress.annotations`, `migrations.image`, `migrations.resources`,
`strategy.rollingUpdate`, `worker.autoscaling`, `worker.resources`
e os `limits`/`requests` de resources), com a mesma classe da
FIX-KUBERNETES-58. Cada objeto aninhado precisa estar citado na
célula Descrição da chave top-level como `` `caminho` marcador ``
(`objeto fechado` / `campo livre` / `mapa tipado`), e citação com
marcador errado ou caminho inexistente reprova nomeando o caminho;
abrir/fechar um objeto aninhado no schema sem atualizar a tabela
reprova. Sem isto, o operador não sabia pela tabela, p.ex., que
chave desconhecida em `ingress.hosts[].paths[]` falha no render,
que `worker.resources` é campo livre nem que
`resources.limits`/`requests` são mapas tipados. As citações
aninhadas não contam para o marcador top-level da
FIX-KUBERNETES-58. O restante do default composto descrito em
prosa e o restante da descrição seguem não validados.

FIX-KUBERNETES-68: também valida as contagens citadas na
introdução da seção Values do README (frações de cobertura de
chaves/defaults/marcador/enums/faixas/restrições/classes, a
quantidade de enums e os detalhamentos por classe de objeto
top-level e aninhado, inclusive a fração das próprias contagens
da introdução) contra as contagens reais computadas acima;
adicionar chave/default/enum/faixa/restrição/classe sem atualizar
a introdução reprova nomeando a contagem, e fração citada a mais
na introdução também reprova. Sem isto, a introdução podia seguir
citando a fração antiga depois de a cobertura real mudar — o
operador lia uma cobertura que não batia com a conferida (mesmo
risco que a FIX-KUBERNETES-67 fechou na introdução do mapa de
templates). O restante do default composto descrito em prosa e o
restante da descrição seguem não validados.

FIX-KUBERNETES-74: também valida alegações semânticas das células
Descrição da tabela Values contra os templates e o values.yaml
(réplicas omitidas com HPA, automount desligado e fallback
`default` da ServiceAccount, checksum de config/secret nos pod
templates, escrita só em `/tmp` emptyDir, targetPort nomeado
`http` derivado de `env.PORT`, target 0/null desligando a
métrica do HPA, comando `prisma migrate deploy` do Job, PDB web
e worker com selector por componente, HPA do worker opt-in
desligado, web só publicando jobs, NetworkPolicy com ingress
nas portas web/worker e egress DNS/HTTPS/`egressPorts`, spread
soft `ScheduleAnyway`); trocar o comportamento no template sem
atualizar a descrição (ou o contrário) reprova nomeando a
alegação. Sem isto, a descrição podia prometer, p.ex., token não
montado ou escrita só em `/tmp` depois de o template mudar. O
restante do default composto descrito em prosa e o restante da
descrição seguem não validados.

FIX-KUBERNETES-75: também valida o restante das alegações
semânticas das células Descrição (histórico para rollback nos
três workloads, estratégia que sobe o novo antes de matar o
velho, imagePullSecrets nos pod specs, overrides de nome nos
helpers, blue-green trocando Deployment por Rollout com Service
preview, ExternalName não suportado, ingress com host `*.local`
ou TLS sem secretName falhando no render, falha do Job de
migração abortando o release, PDB bloqueando drain falhando no
render, portas inválidas/iguais falhando no render,
existingSecret/existingConfigMap vazios com o chart gerenciando
e segredos obrigatórios sem existingSecret); trocar o
comportamento no template/values sem atualizar a descrição (ou
o contrário) reprova nomeando a alegação. O restante do
default composto descrito em prosa e o restante da descrição
seguem não validados.

FIX-KUBERNETES-76: também valida a forma/exclusividade dos
defaults compostos citados na célula Default contra o
values.yaml (conjunto exato das variáveis de `env` e das
annotations do ingress, cardinalidade de hosts/paths/TLS e da
regra de spread, listas exatas `egressPorts` e drop de
capabilities, `secrets` sem nenhuma chave ativa e forma de
`strategy`, `resources` e security contexts). As conferências
anteriores só exigiam presença de cada escalar citado: variável
removida do values.yaml seguindo citada na tabela (ou chave a
mais no mapa, item a mais na lista) passava despercebida e o
operador lia um default composto que não é o renderizado.
Citação a mais ou a menos reprova nomeando a alegação. O
restante do default composto descrito em prosa e o restante da
descrição seguem não validados.
"""
import json
import re
import sys
from pathlib import Path

CHART = Path(__file__).resolve().parent.parent


def values_keys() -> list[str]:
    keys = []
    for line in (CHART / "values.yaml").read_text(encoding="utf-8").splitlines():
        match = re.match(r"^([A-Za-z][A-Za-z0-9]*):", line)
        if match:
            keys.append(match.group(1))
    return keys


def values_scalar_defaults() -> dict[str, str]:
    defaults = {}
    for line in (CHART / "values.yaml").read_text(encoding="utf-8").splitlines():
        match = re.match(r"^([A-Za-z][A-Za-z0-9]*):[ \t]+(\S.*?)[ \t]*$", line)
        if match and not match.group(2).startswith("#"):
            defaults[match.group(1)] = match.group(2)
    return defaults


def values_nested_scalar_defaults() -> list[tuple[str, str, str]]:
    nested = []
    parent = None
    for line in (CHART / "values.yaml").read_text(encoding="utf-8").splitlines():
        match = re.match(r"^([A-Za-z][A-Za-z0-9]*):", line)
        if match:
            parent = match.group(1)
            continue
        match = re.match(r"^  ([A-Za-z][A-Za-z0-9_]*):[ \t]+(\S.*?)[ \t]*$", line)
        if match and parent and not match.group(2).startswith("#"):
            nested.append((parent, match.group(1), match.group(2)))
    return nested


def values_deep_scalar_defaults() -> list[tuple[str, str, str, str]]:
    deep = []
    stack: list[tuple[int, str]] = []
    list_indent = None
    for line in (CHART / "values.yaml").read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        item = re.match(r"^( *)- ", line)
        if item:
            list_indent = len(item.group(1))
            continue
        match = re.match(
            r"^( *)([A-Za-z0-9][A-Za-z0-9_./-]*):(?:[ \t]+(\S.*?))?[ \t]*$", line
        )
        if not match:
            continue
        indent, key, literal = len(match.group(1)), match.group(2), match.group(3)
        if list_indent is not None:
            if indent > list_indent:
                continue  # dentro de lista de objetos: lacuna declarada
            list_indent = None
        while stack and stack[-1][0] >= indent:
            stack.pop()
        if indent >= 4 and literal and not literal.startswith("#"):
            path = ".".join([k for _, k in stack] + [key])
            deep.append((stack[0][1], path, key, literal))
        stack.append((indent, key))
    return deep


def values_list_scalar_defaults() -> list[tuple[str, str, str, str]]:
    """Escalares dentro de lista: item escalar ou chave de objeto em lista."""
    listed = []
    # Pilha de (indentação, chave ou None p/ marcador de lista).
    stack: list[tuple[int, str | None]] = []

    def record(key: str, literal: str) -> None:
        path = ".".join(
            [k for _, k in stack if k is not None] + ([key] if key else [])
        )
        top = next(k for _, k in stack if k is not None)
        listed.append((top, path, key, literal))

    for line in (CHART / "values.yaml").read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        item = re.match(r"^( *)- (\S.*?)[ \t]*$", line)
        if item:
            indent, rest = len(item.group(1)), item.group(2)
            while stack and stack[-1][0] >= indent:
                stack.pop()
            parent_key = next(
                (k for _, k in reversed(stack) if k is not None), ""
            )
            stack.append((indent, None))
            key_match = re.match(
                r"^([A-Za-z0-9][A-Za-z0-9_./-]*):(?:[ \t]+(\S.*?))?[ \t]*$",
                rest,
            )
            if key_match:
                key, literal = key_match.group(1), key_match.group(2)
                if literal and not literal.startswith("#"):
                    record(key, literal)
                stack.append((indent + 2, key))
            else:
                record(parent_key, rest)
            continue
        match = re.match(
            r"^( *)([A-Za-z0-9][A-Za-z0-9_./-]*):(?:[ \t]+(\S.*?))?[ \t]*$", line
        )
        if not match:
            continue
        indent, key, literal = len(match.group(1)), match.group(2), match.group(3)
        while stack and stack[-1][0] >= indent:
            stack.pop()
        in_list = any(k is None for _, k in stack)
        if in_list and literal and not literal.startswith("#"):
            record(key, literal)
        stack.append((indent, key))
    return listed


def readme_rows() -> dict[str, str]:
    rows = {}
    for line in (CHART / "README.md").read_text(encoding="utf-8").splitlines():
        match = re.match(r"^\| `([A-Za-z][A-Za-z0-9]*)` \| ([^|]*) \|", line)
        if match:
            rows[match.group(1)] = match.group(2).strip()
    return rows


def readme_descriptions() -> dict[str, str]:
    descriptions = {}
    for line in (CHART / "README.md").read_text(encoding="utf-8").splitlines():
        match = re.match(
            r"^\| `([A-Za-z][A-Za-z0-9]*)` \| [^|]* \| (.*) \|$", line
        )
        if match:
            descriptions[match.group(1)] = match.group(2).strip()
    return descriptions


def readme_keys() -> list[str]:
    keys = []
    for line in (CHART / "README.md").read_text(encoding="utf-8").splitlines():
        match = re.match(r"^\| `([A-Za-z][A-Za-z0-9]*)` \|", line)
        if match:
            keys.append(match.group(1))
    return keys


def schema_enums() -> list[tuple[str, str, list[str]]]:
    """Enums do values.schema.json: (chave top-level, caminho, valores)."""
    schema = json.loads(
        (CHART / "values.schema.json").read_text(encoding="utf-8")
    )
    enums = []

    def walk(node: object, path: list[str]) -> None:
        if not isinstance(node, dict):
            return
        values = node.get("enum")
        if isinstance(values, list) and path:
            enums.append(
                (path[0], ".".join(path), [str(v) for v in values])
            )
        for name, child in node.get("properties", {}).items():
            walk(child, path + [name])
        if "items" in node:
            walk(node["items"], path[:-1] + [path[-1] + "[]"] if path else [])

    walk(schema, [])
    return enums


def schema_bounds() -> list[tuple[str, str, str, object, object]]:
    """Faixas minimum/maximum do schema: (topo, caminho, folha, mín, máx)."""
    schema = json.loads(
        (CHART / "values.schema.json").read_text(encoding="utf-8")
    )
    definitions = schema.get("definitions", {})
    bounds = []

    def walk(node: object, path: list[str]) -> None:
        if not isinstance(node, dict):
            return
        if "$ref" in node:
            node = definitions.get(node["$ref"].rsplit("/", 1)[-1], {})
        if path and ("minimum" in node or "maximum" in node):
            bounds.append(
                (
                    path[0],
                    ".".join(path),
                    path[-1].removesuffix("[]"),
                    node.get("minimum"),
                    node.get("maximum"),
                )
            )
        for name, child in node.get("properties", {}).items():
            walk(child, path + [name])
        if "items" in node:
            walk(node["items"], path[:-1] + [path[-1] + "[]"] if path else [])
        for combinator in ("anyOf", "oneOf", "allOf"):
            for child in node.get(combinator, []):
                walk(child, path)

    walk(schema, [])
    return bounds


# Rótulo citado no README para cada pattern conhecido do schema. Pattern
# novo/alterado não tem rótulo: a citação esperada vira o padrão cru e a
# conferência reprova até a tabela ser atualizada (e o rótulo, criado).
PATTERN_LABELS = {
    "^[0-9]+%$": "percentual",
    "^([1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}"
    "|655[0-2][0-9]|6553[0-5])$": "string numérica 1–65535",
}


def schema_text_constraints() -> list[tuple[str, str, str, str]]:
    """Restrições minLength/pattern/required: (topo, caminho, tipo, citação)."""
    schema = json.loads(
        (CHART / "values.schema.json").read_text(encoding="utf-8")
    )
    definitions = schema.get("definitions", {})
    constraints = []

    def walk(node: object, path: list[str]) -> None:
        if not isinstance(node, dict):
            return
        if "$ref" in node:
            node = definitions.get(node["$ref"].rsplit("/", 1)[-1], {})
        if path:
            leaf = path[-1].removesuffix("[]")
            if "minLength" in node:
                length = node["minLength"]
                citation = (
                    f"`{leaf}` não vazio"
                    if length == 1
                    else f"`{leaf}` com pelo menos {length} caracteres"
                )
                constraints.append(
                    (path[0].removesuffix("[]"), ".".join(path), "minLength", citation)
                )
            if "pattern" in node:
                label = PATTERN_LABELS.get(node["pattern"])
                citation = (
                    f"`{leaf}` {label}"
                    if label
                    else f"`{leaf}` padrão `{node['pattern']}`"
                )
                constraints.append(
                    (path[0].removesuffix("[]"), ".".join(path), "pattern", citation)
                )
            for name in node.get("required", []):
                constraints.append(
                    (
                        path[0].removesuffix("[]"),
                        ".".join(path + [name]),
                        "required",
                        f"`{name}` obrigatório",
                    )
                )
        for name, child in node.get("properties", {}).items():
            walk(child, path + [name])
        if "items" in node:
            walk(node["items"], path[:-1] + [path[-1] + "[]"] if path else [])
        for combinator in ("anyOf", "oneOf", "allOf"):
            for child in node.get(combinator, []):
                walk(child, path)

    walk(schema, [])
    return constraints


# Marcador citado na célula Descrição para cada classe de objeto.
OBJECT_CLASS_MARKERS = {
    "fechado": "objeto fechado",
    "livre": "campo livre",
    "mapa": "mapa tipado",
}


def schema_object_classes() -> dict[str, str]:
    """Classe de objeto por chave composta top-level: fechado/livre/mapa."""
    schema = json.loads(
        (CHART / "values.schema.json").read_text(encoding="utf-8")
    )
    definitions = schema.get("definitions", {})

    def resolve(node: object) -> dict:
        if not isinstance(node, dict):
            return {}
        if "$ref" in node:
            return definitions.get(node["$ref"].rsplit("/", 1)[-1], {})
        for child in node.get("anyOf", []):
            resolved = resolve(child)
            if "additionalProperties" in resolved:
                return resolved
        return node

    def classify(node: dict) -> str | None:
        additional = node.get("additionalProperties")
        if additional is False:
            return "fechado"
        if additional is True:
            return "livre"
        if isinstance(additional, dict):
            return "mapa"
        items = node.get("items")
        if isinstance(items, dict):
            return classify(resolve(items))
        return None

    classes = {}
    for name, node in schema.get("properties", {}).items():
        object_class = classify(resolve(node))
        if object_class:
            classes[name] = object_class
    return classes


def schema_nested_object_classes() -> list[tuple[str, str, str]]:
    """Classe dos objetos aninhados: (chave top-level, caminho, classe).

    Aninhado é caminho com mais de um segmento (ex.:
    `ingress.hosts[].paths[]`); a classe do item de lista top-level
    (`imagePullSecrets[]`, `tolerations[]`) já é a da chave na
    FIX-KUBERNETES-58 e não entra aqui.
    """
    schema = json.loads(
        (CHART / "values.schema.json").read_text(encoding="utf-8")
    )
    definitions = schema.get("definitions", {})
    nested = []

    def walk(node: object, path: list[str]) -> None:
        if not isinstance(node, dict):
            return
        if "$ref" in node:
            node = definitions.get(node["$ref"].rsplit("/", 1)[-1], {})
        if len(path) > 1 and "additionalProperties" in node:
            additional = node["additionalProperties"]
            if additional is False:
                object_class = "fechado"
            elif additional is True:
                object_class = "livre"
            else:
                object_class = "mapa"
            nested.append(
                (path[0].removesuffix("[]"), ".".join(path), object_class)
            )
        for name, child in node.get("properties", {}).items():
            walk(child, path + [name])
        if "items" in node:
            walk(node["items"], path[:-1] + [path[-1] + "[]"] if path else [])
        for combinator in ("anyOf", "oneOf", "allOf"):
            for child in node.get(combinator, []):
                walk(child, path)

    walk(schema, [])
    return nested


def values_block(key: str) -> list[str]:
    """Linhas não-comentário do bloco top-level `key:` de values.yaml."""
    lines = (CHART / "values.yaml").read_text(encoding="utf-8").splitlines()
    block, inside = [], False
    for line in lines:
        if re.match(r"^[A-Za-z][A-Za-z0-9]*:", line):
            inside = line.startswith(f"{key}:")
            if inside:
                block.append(line)
            continue
        if inside and line.strip() and not line.lstrip().startswith("#"):
            block.append(line)
    return block


def block_child_keys(block: list[str], indent: int) -> list[str]:
    """Chaves `chave:` exatamente na indentação dada dentro do bloco."""
    keys = []
    for line in block:
        match = re.match(rf"^ {{{indent}}}([A-Za-z0-9_./-]+):", line)
        if match:
            keys.append(match.group(1))
    return keys


def values_intro() -> str:
    """Introdução da seção Values, espaços normalizados."""
    text = (CHART / "README.md").read_text(encoding="utf-8")
    match = re.search(r"## Values\n(.*?)\n\| Chave \|", text, re.DOTALL)
    return " ".join(match.group(1).split()) if match else ""


def main() -> int:
    values, readme = values_keys(), readme_keys()
    missing = [k for k in values if k not in readme]
    orphan = [k for k in readme if k not in values]
    duplicated = sorted({k for k in readme if readme.count(k) > 1})
    covered = len(values) - len(missing)
    print(f"README x values.yaml: {covered}/{len(values)} chaves top-level cobertas")
    if missing:
        print(f"FALTAM no README: {', '.join(missing)}")
    if orphan:
        print(f"ORFAS no README (nao existem em values.yaml): {', '.join(orphan)}")
    if duplicated:
        print(f"DUPLICADAS no README: {', '.join(duplicated)}")

    scalars, rows = values_scalar_defaults(), readme_rows()
    diverged = []
    for key, literal in scalars.items():
        cell = rows.get(key)
        if cell is None:
            continue  # já reportada como faltante acima
        if cell != f"`{literal}`":
            diverged.append(f"{key} (README {cell!r} x values.yaml {literal!r})")
    checked = len(scalars) - len(diverged)
    print(
        f"Defaults escalares top-level conferidos: {checked}/{len(scalars)} "
        "iguais ao values.yaml"
    )
    if diverged:
        print(f"DEFAULT DIVERGE no README: {', '.join(diverged)}")

    nested = values_nested_scalar_defaults()
    nested_diverged = []
    for parent, key, literal in nested:
        cell = rows.get(parent)
        if cell is None:
            continue  # já reportada como faltante acima
        unquoted = (
            literal[1:-1]
            if len(literal) >= 2 and literal[0] == literal[-1] and literal[0] in "'\""
            else literal
        )
        cited = (
            f"{key}: {literal}" in cell
            or f"{key}: {unquoted}" in cell
            or f"`{literal}`" in cell
            or f"`{unquoted}`" in cell
        )
        if not cited:
            nested_diverged.append(f"{parent}.{key} (values.yaml {literal!r})")
    nested_checked = len(nested) - len(nested_diverged)
    print(
        f"Defaults escalares aninhados diretos conferidos: "
        f"{nested_checked}/{len(nested)} citados no README"
    )
    if nested_diverged:
        print(f"DEFAULT ANINHADO NAO CITADO no README: {', '.join(nested_diverged)}")

    deep = values_deep_scalar_defaults()
    deep_diverged = []
    for parent, path, key, literal in deep:
        cell = rows.get(parent)
        if cell is None:
            continue  # já reportada como faltante acima
        unquoted = (
            literal[1:-1]
            if len(literal) >= 2 and literal[0] == literal[-1] and literal[0] in "'\""
            else literal
        )
        cited = (
            f"{key}: {literal}" in cell
            or f"{key}: {unquoted}" in cell
            or f"`{literal}`" in cell
            or f"`{unquoted}`" in cell
        )
        if not cited:
            deep_diverged.append(f"{path} (values.yaml {literal!r})")
    deep_checked = len(deep) - len(deep_diverged)
    print(
        f"Defaults escalares aninhados profundos conferidos: "
        f"{deep_checked}/{len(deep)} citados no README"
    )
    if deep_diverged:
        print(f"DEFAULT PROFUNDO NAO CITADO no README: {', '.join(deep_diverged)}")

    listed = values_list_scalar_defaults()
    listed_diverged = []
    for parent, path, key, literal in listed:
        cell = rows.get(parent)
        if cell is None:
            continue  # já reportada como faltante acima
        unquoted = (
            literal[1:-1]
            if len(literal) >= 2 and literal[0] == literal[-1] and literal[0] in "'\""
            else literal
        )
        cited = (
            f"{key}: {literal}" in cell
            or f"{key}: {unquoted}" in cell
            or f"`{literal}`" in cell
            or f"`{unquoted}`" in cell
        )
        if not cited:
            listed_diverged.append(f"{path} (values.yaml {literal!r})")
    listed_checked = len(listed) - len(listed_diverged)
    print(
        f"Defaults escalares em lista conferidos: "
        f"{listed_checked}/{len(listed)} citados no README"
    )
    if listed_diverged:
        print(f"DEFAULT EM LISTA NAO CITADO no README: {', '.join(listed_diverged)}")

    descriptions = readme_descriptions()
    opt_in_expected = {
        parent
        for parent, key, literal in nested
        if key == "enabled" and literal == "false"
    }
    marker = re.compile(r"^\*\*Opt-in desligad[oa]\.\*\*")
    opt_in_diverged = []
    for key in values:
        description = descriptions.get(key)
        if description is None:
            continue  # já reportada como faltante acima
        marked = bool(marker.match(description))
        if key in opt_in_expected and not marked:
            opt_in_diverged.append(f"{key} (sem marcador Opt-in desligado)")
        elif key not in opt_in_expected and marked:
            opt_in_diverged.append(f"{key} (marcador Opt-in indevido)")
    opt_in_indevidos = sum("indevido" in d for d in opt_in_diverged)
    opt_in_checked = len(opt_in_expected) - (
        len(opt_in_diverged) - opt_in_indevidos
    )
    opt_in_total = len(opt_in_expected) + opt_in_indevidos
    print(
        f"Marcadores Opt-in desligado na descricao conferidos: "
        f"{opt_in_checked}/{opt_in_total} iguais ao enabled: false direto"
    )
    if opt_in_diverged:
        print(f"OPT-IN DIVERGE no README: {', '.join(opt_in_diverged)}")

    enums = schema_enums()
    enum_diverged = []
    enum_total = 0
    for top, path, enum_values in enums:
        row = f"{rows.get(top, '')} {descriptions.get(top, '')}"
        if top not in rows:
            continue  # já reportada como faltante acima
        for value in enum_values:
            enum_total += 1
            if f"`{value}`" not in row:
                enum_diverged.append(f"{path}={value} (nao citado)")
    print(
        f"Enums do schema conferidos: {enum_total - len(enum_diverged)}/"
        f"{enum_total} valores citados no README ({len(enums)} enums)"
    )
    if enum_diverged:
        print(f"ENUM NAO CITADO no README: {', '.join(enum_diverged)}")

    bounds = schema_bounds()
    bound_diverged = []
    for top, path, leaf, minimum, maximum in bounds:
        row = f"{rows.get(top, '')} {descriptions.get(top, '')}"
        if top not in rows:
            continue  # já reportada como faltante acima
        if minimum is not None and maximum is not None:
            citation = f"{leaf} {minimum}–{maximum}"
        elif minimum is not None:
            citation = f"{leaf} ≥{minimum}"
        else:
            citation = f"{leaf} ≤{maximum}"
        if citation not in row:
            bound_diverged.append(f"{path} ({citation!r} nao citado)")
    print(
        f"Faixas do schema conferidas: {len(bounds) - len(bound_diverged)}/"
        f"{len(bounds)} minimum/maximum citados no README"
    )
    if bound_diverged:
        print(f"FAIXA NAO CITADA no README: {', '.join(bound_diverged)}")

    constraints = schema_text_constraints()
    constraint_diverged = []
    for top, path, kind, citation in constraints:
        row = f"{rows.get(top, '')} {descriptions.get(top, '')}"
        if top not in rows:
            continue  # já reportada como faltante acima
        if citation not in row:
            constraint_diverged.append(
                (kind, f"{path} {kind} ({citation!r} nao citado)")
            )
    for kind in ("minLength", "pattern", "required"):
        total = sum(1 for c in constraints if c[2] == kind)
        diverged_kind = sum(1 for k, _ in constraint_diverged if k == kind)
        print(
            f"Restricoes {kind} do schema conferidas: "
            f"{total - diverged_kind}/{total} citadas no README"
        )
    if constraint_diverged:
        print(
            "RESTRICAO TEXTUAL NAO CITADA no README: "
            f"{', '.join(message for _, message in constraint_diverged)}"
        )

    object_classes = schema_object_classes()
    class_diverged = []
    for key in values:
        description = descriptions.get(key)
        if description is None:
            continue  # já reportada como faltante acima
        # Citação aninhada (`caminho` marcador, FIX-KUBERNETES-59) não
        # conta para o marcador top-level desta chave.
        top_description = re.sub(
            r"`[^`]+` (?:objeto fechado|campo livre|mapa tipado)",
            "",
            description.lower(),
        )
        found = {
            marker
            for marker in OBJECT_CLASS_MARKERS.values()
            if marker in top_description
        }
        expected = OBJECT_CLASS_MARKERS.get(object_classes.get(key, ""))
        if expected and found != {expected}:
            class_diverged.append(
                f"{key} (esperado {expected!r}, citado "
                f"{', '.join(sorted(found)) or 'nenhum'})"
            )
        elif not expected and found:
            class_diverged.append(
                f"{key} (marcador de classe indevido: "
                f"{', '.join(sorted(found))})"
            )
    class_indevidos = sum("indevido" in d for d in class_diverged)
    class_checked = len(object_classes) - (len(class_diverged) - class_indevidos)
    class_total = len(object_classes) + class_indevidos
    print(
        f"Classes de objeto do schema conferidas: "
        f"{class_checked}/{class_total} marcadores iguais ao "
        "additionalProperties top-level"
    )
    if class_diverged:
        print(f"CLASSE DE OBJETO DIVERGE no README: {', '.join(class_diverged)}")

    nested_classes = schema_nested_object_classes()
    nested_expected = {path: cls for _, path, cls in nested_classes}
    nested_class_diverged = []
    for top, path, object_class in nested_classes:
        description = descriptions.get(top)
        if description is None:
            continue  # já reportada como faltante acima
        citation = f"`{path}` {OBJECT_CLASS_MARKERS[object_class]}"
        if citation not in description:
            nested_class_diverged.append(
                f"{path} ({citation!r} nao citado)"
            )
    citation_pattern = re.compile(
        r"`([A-Za-z][^`]*)` (objeto fechado|campo livre|mapa tipado)"
    )
    nested_indevidas = []
    for key in values:
        description = descriptions.get(key)
        if description is None:
            continue  # já reportada como faltante acima
        for path, marker in citation_pattern.findall(description):
            expected = OBJECT_CLASS_MARKERS.get(nested_expected.get(path, ""))
            if expected != marker:
                nested_indevidas.append(
                    f"{path} (citacao aninhada indevida: {marker!r})"
                )
    nested_class_checked = len(nested_classes) - len(nested_class_diverged)
    nested_class_total = len(nested_classes) + len(nested_indevidas)
    print(
        f"Classes de objeto aninhado do schema conferidas: "
        f"{nested_class_checked}/{nested_class_total} citacoes iguais ao "
        "additionalProperties aninhado"
    )
    if nested_class_diverged or nested_indevidas:
        print(
            "CLASSE DE OBJETO ANINHADO DIVERGE no README: "
            f"{', '.join(nested_class_diverged + nested_indevidas)}"
        )

    # FIX-KUBERNETES-74: alegações semânticas das células Descrição
    # x templates e values.yaml (comportamento prometido na tabela).
    def template_text(name: str) -> str:
        return (CHART / "templates" / name).read_text(encoding="utf-8")

    values_text = (CHART / "values.yaml").read_text(encoding="utf-8")
    worker_values = values_text.split("\nworker:\n", 1)[1]
    workloads = [
        template_text(name)
        for name in (
            "deployment.yaml", "rollout.yaml", "worker-deployment.yaml"
        )
    ]
    description_claims = (
        ("replicaCount só sem HPA, replicas omitido com HPA",
         "só com `autoscaling.enabled=false`**; com HPA ligado o "
         "campo `replicas` é omitido"
         in descriptions.get("replicaCount", ""),
         all(
             "{{- if not .Values.autoscaling.enabled }}" in text
             and "replicas: {{ .Values.replicaCount }}" in text
             for text in workloads[:2]
         )),
        ("ServiceAccount sem automount, create=false usa default",
         "`automountServiceAccountToken: false`; `create: false` "
         "usa a `default`" in descriptions.get("serviceAccount", ""),
         "automountServiceAccountToken: false"
         in template_text("serviceaccount.yaml")
         and 'default "default" .Values.serviceAccount.name'
         in template_text("_helpers.tpl")),
        ("checksum de config/secret nos pod templates",
         "Checksum de config/secret já é adicionado pelos templates"
         in descriptions.get("podAnnotations", ""),
         all(
             "checksum/config:" in text and "checksum/secret:" in text
             for text in workloads
         )),
        ("escrita só em /tmp emptyDir nos pods e nos Jobs de hook",
         "escrita só em `/tmp` (emptyDir) nos pods e nos Jobs de "
         "hook (migração e limpeza)"
         in descriptions.get("securityContext", ""),
         all(
             "mountPath: /tmp" in text and "emptyDir:" in text
             for text in workloads + [
                 template_text("migration-job.yaml"),
                 template_text("cleanup-hook.yaml"),
             ]
         )),
        ("targetPort http derivado de env.PORT",
         "targetPort = porta nomeada `http` ← `env.PORT`"
         in descriptions.get("service", ""),
         "targetPort: http" in template_text("service.yaml")
         and "- name: http" in workloads[0]
         and 'containerPort: {{ include "birthhub-360.webPort" . }}'
         in workloads[0]
         and 'int (index .Values.env "PORT")'
         in template_text("_helpers.tpl")),
        ("target 0/null desliga a métrica do HPA",
         "Target `0`/null desliga a métrica"
         in descriptions.get("autoscaling", ""),
         "{{- if .Values.autoscaling.targetCPUUtilizationPercentage }}"
         in template_text("hpa.yaml")
         and "{{- if .Values.autoscaling."
         "targetMemoryUtilizationPercentage }}"
         in template_text("hpa.yaml")),
        ("Job de migração roda prisma migrate deploy",
         "com `prisma migrate deploy`"
         in descriptions.get("migrations", ""),
         'command: ["npx", "prisma", "migrate", "deploy"]'
         in template_text("migration-job.yaml")),
        ("PDB web e worker por componente",
         "PDB web e worker."
         in descriptions.get("podDisruptionBudget", ""),
         "app.kubernetes.io/component: web"
         in template_text("pdb.yaml")
         and "app.kubernetes.io/component: worker"
         in template_text("pdb.yaml")
         and ".Values.podDisruptionBudget.workerMinAvailable"
         in template_text("pdb.yaml")),
        ("HPA do worker opt-in desligado, replicaCount só sem ele",
         "HPA do worker é **opt-in desligado**"
         in descriptions.get("worker", "")
         and "`worker.replicaCount` só vale com o HPA do worker "
         "desligado" in descriptions.get("worker", ""),
         "  autoscaling:\n    enabled: false" in worker_values
         and "{{- if not .Values.worker.autoscaling.enabled }}"
         in workloads[2]
         and "replicas: {{ .Values.worker.replicaCount }}"
         in workloads[2]),
        ("web só publica jobs, processadores só no worker",
         "Web só publica jobs; processadores só no worker"
         in descriptions.get("env", ""),
         "ENABLE_QUEUES: 'true'" in values_text
         and "ENABLE_EMBEDDED_WORKERS: 'false'" in values_text),
        ("NetworkPolicy ingress web/worker, egress DNS/HTTPS/ports",
         "restringe ingress às portas web/worker e egress a DNS "
         "(53), HTTPS (443) + `egressPorts`"
         in descriptions.get("networkPolicy", ""),
         'port: {{ include "birthhub-360.webPort" . }}'
         in template_text("networkpolicy.yaml")
         and 'port: {{ include "birthhub-360.workerPort" . }}'
         in template_text("networkpolicy.yaml")
         and "{protocol: UDP, port: 53}"
         in template_text("networkpolicy.yaml")
         and "{protocol: TCP, port: 443}"
         in template_text("networkpolicy.yaml")
         and "range .Values.networkPolicy.egressPorts"
         in template_text("networkpolicy.yaml")),
        ("spread soft ScheduleAnyway sem bloquear 1 nó",
         "Espalha réplicas entre nós sem bloquear cluster de 1 nó"
         in descriptions.get("topologySpreadConstraints", ""),
         "whenUnsatisfiable: ScheduleAnyway" in values_text
         and "maxSkew: 1" in values_text
         and "topologyKey: kubernetes.io/hostname" in values_text),
        # FIX-KUBERNETES-75: restante das descrições.
        ("revisionHistoryLimit para rollback nos três workloads",
         "Histórico de ReplicaSets/Rollouts para rollback"
         in descriptions.get("revisionHistoryLimit", ""),
         all(
             "revisionHistoryLimit: {{ .Values.revisionHistoryLimit }}"
             in text for text in workloads
         )),
        ("strategy sobe o novo antes de matar o velho",
         "Sobe o novo antes de matar o velho, sem derrubar "
         "capacidade no upgrade"
         in descriptions.get("strategy", ""),
         "maxUnavailable: 0" in values_text
         and "maxSurge: 1" in values_text
         and all(
             'eq .Values.strategy.type "RollingUpdate"' in text
             and "toYaml .Values.strategy.rollingUpdate" in text
             for text in (workloads[0], workloads[2])
         )),
        ("imagePullSecrets para registro privado nos pod specs",
         "Lista de `{name}` para registro privado"
         in descriptions.get("imagePullSecrets", ""),
         all(
             "with .Values.imagePullSecrets" in text
             for text in workloads
         )
         and "with .Values.imagePullSecrets"
         in template_text("migration-job.yaml")),
        ("overrides de nome curto e completo nos helpers",
         "Sobrescreve o nome curto do chart nos recursos"
         in descriptions.get("nameOverride", "")
         and "Sobrescreve o nome completo (release + chart)"
         in descriptions.get("fullnameOverride", ""),
         "default .Chart.Name .Values.nameOverride"
         in template_text("_helpers.tpl")
         and "if .Values.fullnameOverride"
         in template_text("_helpers.tpl")),
        ("blue-green troca Deployment por Rollout com preview",
         "Ligado troca o Deployment por Rollout (exige Argo "
         "Rollouts) e renderiza o Service preview"
         in descriptions.get("blueGreen", ""),
         "if not .Values.blueGreen.enabled" in workloads[0]
         and "if .Values.blueGreen.enabled" in workloads[1]
         and "kind: Rollout" in workloads[1]
         and "previewService:" in workloads[1]
         and "if .Values.blueGreen.enabled"
         in template_text("service-preview.yaml")),
        ("service ExternalName não suportado, rejeitado no render",
         "`ExternalName` **não suportado** (rejeitado no render)"
         in descriptions.get("service", ""),
         'eq .Values.service.type "ExternalName"'
         in template_text("validations.yaml")
         and "não suportado" in template_text("validations.yaml")),
        ("ingress host .local ou TLS sem secretName falha",
         "host `*.local` ou TLS sem `secretName` falha no render"
         in descriptions.get("ingress", ""),
         'hasSuffix ".local" .host'
         in template_text("validations.yaml")
         and "if not .secretName"
         in template_text("validations.yaml")),
        ("falha do Job de migração aborta o release",
         "se falhar, o release inteiro é abortado (de propósito)"
         in descriptions.get("migrations", ""),
         '"helm.sh/hook": pre-install,pre-upgrade'
         in template_text("migration-job.yaml")
         and "backoffLimit: {{ .Values.migrations.backoffLimit }}"
         in template_text("migration-job.yaml")
         and "backoffLimit: 0" in values_text),
        ("PDB bloqueando drain falha no render",
         "`minAvailable >= réplicas efetivas` (com HPA, "
         "`minReplicas`) falha no render: bloquearia drain "
         "para sempre" in descriptions.get("podDisruptionBudget", ""),
         "ge (int .Values.podDisruptionBudget.minAvailable)"
         in template_text("validations.yaml")
         and "ge (int .Values.podDisruptionBudget."
         "workerMinAvailable)"
         in template_text("validations.yaml")),
        ("portas env inválidas, fora da faixa ou iguais falham",
         "fora da faixa (`PORT 1–65535`, "
         "`WORKER_HEALTH_PORT 1–65535`"
         in descriptions.get("env", "")
         and "ou iguais falha no render"
         in descriptions.get("env", ""),
         "eq $webPort $workerPort"
         in template_text("validations.yaml")
         and "lt $webPort 1" in template_text("validations.yaml")
         and "gt $workerPort 65535"
         in template_text("validations.yaml")),
        ("existing vazio, chart gerencia Secret e ConfigMap",
         "Vazio = chart gerencia via `secrets`"
         in descriptions.get("existingSecret", "")
         and "Vazio = chart gerencia via `env`"
         in descriptions.get("existingConfigMap", ""),
         "if not .Values.existingSecret"
         in template_text("secret.yaml")
         and "if not .Values.existingConfigMap"
         in template_text("configmap.yaml")
         and "if .Values.existingSecret"
         in template_text("_helpers.tpl")
         and "if .Values.existingConfigMap"
         in template_text("_helpers.tpl")),
        ("segredos obrigatórios sem existingSecret",
         "Sem `existingSecret`, `DATABASE_URL` é obrigatório e "
         "`REDIS_URL` também com worker ligado"
         in descriptions.get("secrets", ""),
         "if not .Values.existingSecret"
         in template_text("validations.yaml")
         and 'index $secrets "DATABASE_URL"'
         in template_text("validations.yaml")
         and 'index $secrets "REDIS_URL"'
         in template_text("validations.yaml")),
    )
    description_total = len(description_claims)
    description_checked = 0
    description_diverged = []
    for label, cited, actual in description_claims:
        if cited and actual:
            description_checked += 1
        else:
            description_diverged.append(label)
    print(
        f"Alegacoes das descricoes conferidas: "
        f"{description_checked}/{description_total} iguais aos "
        "templates/values (comportamento prometido na tabela)"
    )
    if description_diverged:
        print(
            "ALEGACAO DA DESCRICAO DIVERGE no README: "
            f"{', '.join(description_diverged)}"
        )

    # FIX-KUBERNETES-76: forma/exclusividade dos defaults compostos
    # citados na célula Default x values.yaml (conjunto/cardinalidade
    # exatos; citação a mais ou a menos reprova).
    env_block = values_block("env")
    env_cited = set(re.findall(r"`([A-Z][A-Z0-9_]*):", rows.get("env", "")))
    ingress_block = values_block("ingress")
    annotations_at = next(
        (i for i, line in enumerate(ingress_block)
         if line.strip() == "annotations:"),
        None,
    )
    annotation_keys = []
    if annotations_at is not None:
        for line in ingress_block[annotations_at + 1:]:
            if re.match(r"^ {2}\S", line):
                break  # próximo filho direto: fim do mapa annotations
            match = re.match(r"^ {4}([A-Za-z0-9_./-]+):", line)
            if match:
                annotation_keys.append(match.group(1))
    annotations_cited = set(re.findall(
        r"annotations `([^`]+)`, `([^`]+)`, `([^`]+)`, `([^`]+)`",
        rows.get("ingress", ""),
    )[0]) if "annotations `" in rows.get("ingress", "") else set()
    annotations_cited = {
        cited.split(":")[0].strip() for cited in annotations_cited
    }
    topology_block = values_block("topologySpreadConstraints")
    network_block = values_block("networkPolicy")
    egress_match = re.search(
        r"egressPorts: \[([0-9, ]+)\]", "\n".join(network_block)
    )
    egress_actual = (
        [int(port) for port in egress_match.group(1).split(",")]
        if egress_match else []
    )
    security_block = values_block("securityContext")
    drop_at = next(
        (i for i, line in enumerate(security_block)
         if line.strip() == "drop:"),
        None,
    )
    drop_items = (
        [line.strip()[2:].strip()
         for line in security_block[drop_at + 1:]
         if re.match(r"^ {6}- ", line)]
        if drop_at is not None else []
    )
    strategy_block = values_block("strategy")
    def nested_resources(parent: str) -> list[str]:
        block = values_block(parent)
        start = next(
            (i for i, line in enumerate(block)
             if line == "  resources:"),
            None,
        )
        if start is None:
            return []
        return [line[2:] for line in block[start:]]

    resources_blocks = [
        values_block("resources"),
        nested_resources("worker"),
        nested_resources("migrations"),
    ]
    pod_security_block = values_block("podSecurityContext")
    shape_claims = (
        ("conjunto exato das variáveis de env",
         len(env_cited) == 8
         and env_cited == set(block_child_keys(env_block, 2))),
        ("conjunto exato das annotations do ingress",
         len(annotation_keys) == 4
         and annotations_cited == set(annotation_keys)),
        ("cardinalidade hosts/paths/TLS do ingress 1/1/1",
         "host `birthhub-360.local` com `path: /`, "
         "`pathType: ImplementationSpecific`, TLS `birthhub-360-tls`"
         in rows.get("ingress", "")
         and sum(1 for line in ingress_block
                 if re.match(r"^ {4}- host:", line)) == 1
         and sum(1 for line in ingress_block
                 if re.match(r"^ {8}- path:", line)) == 1
         and sum(1 for line in ingress_block
                 if re.match(r"^ {4}- secretName:", line)) == 1
         and sum(1 for line in ingress_block
                 if re.match(r"^ {8}- birthhub", line)) == 1),
        ("uma única regra de spread com os campos citados",
         "1 regra soft: `maxSkew: 1`, "
         "`topologyKey: kubernetes.io/hostname`, `ScheduleAnyway`, "
         "componente `web`" in rows.get("topologySpreadConstraints", "")
         and sum(1 for line in topology_block
                 if re.match(r"^ {2}- ", line)) == 1
         and set(block_child_keys(topology_block, 4)) == {
             "topologyKey", "whenUnsatisfiable", "labelSelector"}
         and block_child_keys(topology_block, 6) == ["matchLabels"]),
        ("lista exata egressPorts [5432, 6379]",
         "`egressPorts: [5432, 6379]`" in rows.get("networkPolicy", "")
         and egress_actual == [5432, 6379]),
        ("drop de capabilities exatamente [ALL]",
         "drop `ALL`" in rows.get("securityContext", "")
         and drop_items == ["ALL"]
         and block_child_keys(security_block, 4) == ["drop"]),
        ("secrets sem nenhuma chave ativa",
         "vazio (bloco comentado/`null`)" in rows.get("secrets", "")
         and values_block("secrets") == ["secrets:"]),
        ("forma de strategy type + rollingUpdate",
         "`RollingUpdate`, `maxUnavailable: 0`, `maxSurge: 1`"
         in rows.get("strategy", "")
         and block_child_keys(strategy_block, 2)
         == ["type", "rollingUpdate"]
         and block_child_keys(strategy_block, 4)
         == ["maxUnavailable", "maxSurge"]),
        ("resources limits/requests só cpu/memory",
         all(
             block_child_keys(block, 2) == ["limits", "requests"]
             and block_child_keys(block, 4)
             == ["cpu", "memory", "cpu", "memory"]
             for block in resources_blocks
         )),
        ("forma dos security contexts do pod e do container",
         "`fsGroup: 1000`, `seccompProfile.type: RuntimeDefault`"
         in rows.get("podSecurityContext", "")
         and block_child_keys(pod_security_block, 2)
         == ["fsGroup", "seccompProfile"]
         and block_child_keys(pod_security_block, 4) == ["type"]
         and block_child_keys(security_block, 2) == [
             "capabilities", "readOnlyRootFilesystem", "runAsNonRoot",
             "runAsUser", "allowPrivilegeEscalation"]),
    )
    shape_total = len(shape_claims)
    shape_checked = sum(1 for _, ok in shape_claims if ok)
    shape_diverged = [label for label, ok in shape_claims if not ok]
    print(
        f"Forma/exclusividade dos defaults compostos conferidas: "
        f"{shape_checked}/{shape_total} iguais ao values.yaml "
        "(conjunto/cardinalidade exatos)"
    )
    if shape_diverged:
        print(
            "FORMA DO DEFAULT COMPOSTO DIVERGE no README: "
            f"{', '.join(shape_diverged)}"
        )

    # FIX-KUBERNETES-77: propagação das chaves de pod spec aos
    # workloads x templates (chave documentada que não chega ao pod
    # template de algum workload reprova; o worker incluía
    # podAnnotations na condição das annotations mas nunca as
    # renderizava).
    # FIX-KUBERNETES-78: nodeSelector/tolerations/affinity também
    # nos Jobs de hook (migração e limpeza) — sem isto, nó dedicado/
    # com taint agendava os workloads mas o hook bloqueante de
    # migração (e o cleanup do teardown) ficava Pending.
    # FIX-KUBERNETES-79: podAnnotations nos Jobs de hook e
    # imagePullSecrets também no cleanup (único pod spec sem o
    # bloco) — annotation extra do operador sumia nos hooks e, em
    # cluster com mirror privado autenticado, o cleanup ficava
    # ImagePullBackOff e o Secret gerenciado órfão no teardown.
    # FIX-KUBERNETES-80: security contexts também no cleanup e
    # /tmp emptyDir em todos os pod specs — o cleanup herdava
    # readOnlyRootFilesystem mas era o único sem volume /tmp, logo
    # nem a escrita prometida em /tmp era possível no teardown.
    migration_text = template_text("migration-job.yaml")
    cleanup_text = template_text("cleanup-hook.yaml")
    propagation_claims = (
        ("podAnnotations extras nos workloads e nos Jobs de hook",
         "Annotations extras nos pods e nos Jobs de hook (migração "
         "e limpeza)" in descriptions.get("podAnnotations", ""),
         all(
             "with .Values.podAnnotations" in text
             for text in workloads + [migration_text, cleanup_text]
         )),
        ("imagePullSecrets nos workloads e nos Jobs de hook",
         "para registro privado dos pods e dos Jobs de hook "
         "(migração e limpeza)"
         in descriptions.get("imagePullSecrets", ""),
         all(
             "with .Values.imagePullSecrets" in text
             for text in workloads + [migration_text, cleanup_text]
         )),
        ("nodeSelector nos três workloads e nos Jobs de hook",
         "Seletor de nó dos pods e dos Jobs de hook (migração e "
         "limpeza)" in descriptions.get("nodeSelector", ""),
         all(
             "with .Values.nodeSelector" in text
             for text in workloads + [migration_text, cleanup_text]
         )),
        ("tolerations nos três workloads e nos Jobs de hook",
         "Tolerations dos pods e dos Jobs de hook (migração e "
         "limpeza)" in descriptions.get("tolerations", ""),
         all(
             "with .Values.tolerations" in text
             for text in workloads + [migration_text, cleanup_text]
         )),
        ("affinity nos três workloads e nos Jobs de hook",
         "Affinity dos pods e dos Jobs de hook (migração e "
         "limpeza)" in descriptions.get("affinity", ""),
         all(
             "with .Values.affinity" in text
             for text in workloads + [migration_text, cleanup_text]
         )),
        ("topologySpread de values na web, regra própria no worker",
         "Espalha réplicas entre nós"
         in descriptions.get("topologySpreadConstraints", ""),
         all(
             "with .Values.topologySpreadConstraints" in text
             for text in workloads[:2]
         )
         and "topologySpreadConstraints:\n        - maxSkew: 1"
         in workloads[2]),
        ("serviceAccountName nos três workloads e na migração",
         "ServiceAccount dos pods"
         in descriptions.get("serviceAccount", ""),
         all(
             'serviceAccountName: {{ include '
             '"birthhub-360.serviceAccountName" . }}' in text
             for text in workloads + [migration_text]
         )),
        ("security contexts do pod e do container propagados",
         "Security context do pod"
         in descriptions.get("podSecurityContext", "")
         and "Security context do container"
         in descriptions.get("securityContext", ""),
         all(
             "toYaml .Values.podSecurityContext" in text
             and "toYaml .Values.securityContext" in text
             for text in workloads + [migration_text, cleanup_text]
         )),
        ("resources de cada workload da sua chave",
         "Recursos do container web"
         in descriptions.get("resources", ""),
         all(
             "toYaml .Values.resources" in text
             for text in workloads[:2]
         )
         and "toYaml .Values.worker.resources" in workloads[2]
         and "toYaml .Values.migrations.resources" in migration_text),
        ("imagem repository/tag/pullPolicy e fallback da migração",
         "Tag vazia = `appVersion`" in descriptions.get("image", "")
         and "`migrations.image` só para imagem migrator separada"
         in descriptions.get("migrations", ""),
         all(
             '"{{ .Values.image.repository }}:'
             '{{ .Values.image.tag | default .Chart.AppVersion }}"'
             in text
             and "imagePullPolicy: {{ .Values.image.pullPolicy }}"
             in text
             for text in workloads
         )
         and ".Values.migrations.image.repository | default "
         ".Values.image.repository" in migration_text
         and ".Values.migrations.image.tag | default "
         ".Values.image.tag | default .Chart.AppVersion"
         in migration_text),
        ("envFrom de ConfigMap/Secret nos três e na migração",
         "Variáveis não-secretas (ConfigMap gerenciado ou "
         "`existingConfigMap`)" in descriptions.get("env", ""),
         all(
             'name: {{ include "birthhub-360.configName" . }}' in text
             and 'name: {{ include "birthhub-360.secretName" . }}'
             in text
             for text in workloads + [migration_text]
         )),
    )
    propagation_total = len(propagation_claims)
    propagation_checked = 0
    propagation_diverged = []
    for label, cited, actual in propagation_claims:
        if cited and actual:
            propagation_checked += 1
        else:
            propagation_diverged.append(label)
    print(
        f"Propagacao das chaves de pod spec conferidas: "
        f"{propagation_checked}/{propagation_total} iguais aos "
        "templates (workloads, migracao e limpeza)"
    )
    if propagation_diverged:
        print(
            "PROPAGACAO DE POD SPEC DIVERGE no README: "
            f"{', '.join(propagation_diverged)}"
        )

    # FIX-KUBERNETES-68: contagens citadas na introdução da seção
    # Values x contagens reais computadas acima (frações, enums e
    # detalhamentos por classe; fração a mais reprova).
    intro = values_intro()
    constraint_totals = {
        kind: sum(1 for c in constraints if c[2] == kind)
        for kind in ("minLength", "pattern", "required")
    }
    fraction_claims = [
        ("chaves top-level", r"\((\d+)/(\d+) chaves top-level",
         len(values)),
        ("defaults escalares top-level",
         r"(\d+)/(\d+) defaults escalares top-level", len(scalars)),
        ("defaults escalares aninhados diretos",
         r"(\d+)/(\d+) defaults escalares aninhados diretos",
         len(nested)),
        ("defaults escalares aninhados profundos",
         r"(\d+)/(\d+) aninhados profundos em mapa", len(deep)),
        ("defaults escalares em lista",
         r"(\d+)/(\d+) escalares em lista citados", len(listed)),
        ("marcador Opt-in desligado",
         r"com `enabled: false` direto \((\d+)/(\d+)\)",
         len(opt_in_expected)),
        ("valores de enum",
         r"citados na linha da chave \((\d+)/(\d+),", enum_total),
        ("faixas do schema",
         r"citadas na linha da chave \((\d+)/(\d+)\)", len(bounds)),
        ("restrições minLength",
         r"`minLength` (\d+)/(\d+)", constraint_totals["minLength"]),
        ("restrições pattern",
         r"`pattern` (\d+)/(\d+)", constraint_totals["pattern"]),
        ("restrições required",
         r"`required` (\d+)/(\d+)\)", constraint_totals["required"]),
        ("classes de objeto",
         r"cada chave composta \((\d+)/(\d+):", len(object_classes)),
        ("classes de objeto aninhado",
         r"chave top-level \((\d+)/(\d+):", len(nested_classes)),
        ("alegações das descrições",
         r"alegações semânticas das descrições iguais aos templates "
         r"e ao `values\.yaml` \((\d+)/(\d+)\)", description_total),
        ("forma/exclusividade dos defaults compostos",
         r"forma/exclusividade dos defaults compostos iguais ao "
         r"`values\.yaml` \((\d+)/(\d+)\)", shape_total),
        ("propagação das chaves de pod spec",
         r"propagação das chaves de pod spec aos workloads igual "
         r"aos templates \((\d+)/(\d+)\)", propagation_total),
    ]
    # Frações (incl. a das próprias contagens) + enums + detalhamentos.
    intro_total = len(fraction_claims) + 1 + 1 + 3 + 3
    fraction_claims.append((
        "contagens da introdução",
        r"contagens citadas nesta introdução iguais às contagens "
        r"reais \((\d+)/(\d+):",
        intro_total,
    ))
    intro_checked = 0
    intro_diverged = []
    for label, pattern, expected in fraction_claims:
        cited = re.search(pattern, intro)
        if cited and (int(cited.group(1)), int(cited.group(2))) == (
            expected, expected
        ):
            intro_checked += 1
        else:
            intro_diverged.append(
                f"{label} citado "
                f"{cited.group(1) + '/' + cited.group(2) if cited else 'ausente'}"
                f", real é {expected}/{expected}"
            )
    enums_cited = re.search(r"\((?:\d+)/(\d+), (\d+) enums\)", intro)
    if enums_cited and int(enums_cited.group(2)) == len(enums):
        intro_checked += 1
    else:
        intro_diverged.append(
            "quantidade de enums citada "
            f"{enums_cited.group(2) if enums_cited else 'ausente'}"
            f", real é {len(enums)}"
        )
    breakdown_claims = [
        ("classe de objeto", r"cada chave composta \(\d+/\d+: "
         r"(\d+) objeto fechado, (\d+) campo livre, (\d+) mapa tipado\)",
         [list(object_classes.values()).count(cls)
          for cls in ("fechado", "livre", "mapa")]),
        ("classe de objeto aninhado", r"chave top-level \(\d+/\d+: "
         r"(\d+) objeto fechado, (\d+) campo livre, (\d+) mapa tipado\)",
         [[cls for _, _, cls in nested_classes].count(cls)
          for cls in ("fechado", "livre", "mapa")]),
    ]
    for label, pattern, expected in breakdown_claims:
        cited = re.search(pattern, intro)
        cited_counts = (
            [int(cited.group(i)) for i in (1, 2, 3)] if cited else None
        )
        for marker, cited_count, expected_count in zip(
            ("objeto fechado", "campo livre", "mapa tipado"),
            cited_counts or [None, None, None],
            expected,
        ):
            if cited_count == expected_count:
                intro_checked += 1
            else:
                intro_diverged.append(
                    f"detalhamento {label} {marker} citado "
                    f"{cited_count if cited_count is not None else 'ausente'}"
                    f", real é {expected_count}"
                )
    fractions_cited = re.findall(r"\b\d+/\d+\b", intro)
    if len(fractions_cited) > len(fraction_claims):
        intro_total += len(fractions_cited) - len(fraction_claims)
        intro_diverged.append(
            f"introdução cita {len(fractions_cited)} frações, "
            f"esperadas {len(fraction_claims)} "
            "(fração a mais sem conferência)"
        )
    print(
        f"Contagens da introducao de Values conferidas: "
        f"{intro_checked}/{intro_total} iguais as contagens reais "
        "(fracoes/enums/detalhamentos)"
    )
    if intro_diverged:
        print(
            "CONTAGEM DA INTRODUCAO DIVERGE no README: "
            f"{', '.join(intro_diverged)}"
        )
    return (
        1
        if (
            missing
            or orphan
            or duplicated
            or diverged
            or nested_diverged
            or deep_diverged
            or listed_diverged
            or opt_in_diverged
            or enum_diverged
            or bound_diverged
            or constraint_diverged
            or class_diverged
            or nested_class_diverged
            or nested_indevidas
            or description_diverged
            or shape_diverged
            or propagation_diverged
            or intro_diverged
        )
        else 0
    )


if __name__ == "__main__":
    sys.exit(main())
