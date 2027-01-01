#!/usr/bin/env python3
"""Confere cobertura do README do chart x arquivos de templates/.

FIX-KUBERNETES-18: sem isto, template novo nasce sem linha no mapa do
README e o operador volta a abrir arquivo por arquivo para saber o que
renderiza e sob qual condição. Só stdlib: templates são os arquivos de
templates/ e linhas do mapa são `| `arquivo` | ...` do README.

FIX-KUBERNETES-38: além de citado, o recurso descrito na linha do mapa
é conferido contra o template: os `kind:` de topo do arquivo têm de ser
exatamente os kinds citados na célula Recurso (``Nenhum`` = nenhum kind)
e toda apiVersion citada tem de existir no arquivo. Trocar o kind de um
template sem atualizar o mapa passa a reprovar aqui, não no operador.

FIX-KUBERNETES-40: a condição de render descrita também é conferida:
todo caminho `.Values.*` da guarda de topo do template (primeiro
`{{- if ...}}`) tem de ser citado na célula Condição, e template sem
guarda (ou sem kind: helpers/NOTES/validations, sempre avaliados) tem
de declarar ``Sempre``. Trocar a guarda sem atualizar o mapa reprova.
Semântica da guarda (and/or/not, defaults) e condições internas
secundárias seguem sem validação (lacuna declarada).

FIX-KUBERNETES-44: a condição conferida passa a ser a de todas as
guardas de documento do template (todo `{{- if ...}}` em coluna 0,
não só o primeiro — ex.: a segunda guarda do `pdb.yaml`, que exige
também `worker.enabled` para o PDB do worker). Trocar qualquer guarda
de documento sem atualizar o mapa reprova. Semântica da guarda
(and/or/not, defaults) e condições internas secundárias dentro do
documento seguem sem validação (lacuna declarada).

FIX-KUBERNETES-45: as condições internas secundárias também são
conferidas: todo caminho `.Values.*` de guarda indentada (`{{- if ...}}`
dentro do documento, ex.: métricas do HPA, checksum de config/secret,
classe/TLS do Ingress) tem de ser citado na célula Condição do mapa.
Trocar uma guarda interna sem atualizar o mapa reprova. Semântica da
guarda (and/or/not, defaults) segue sem validação (lacuna declarada);
templates sem kind (helpers/NOTES/validations) seguem fora, sempre
avaliados.

FIX-KUBERNETES-46: a semântica das guardas de documento também é
conferida: caminho positivo tem de ser citado como ``caminho=true`` na
célula Condição, caminho sob ``not`` como ``caminho=false`` ou
``caminho`` vazio, e guarda com ``and``/``or`` exige o marcador
``**e**``/``**ou**`` na célula. Inverter a polaridade ou trocar
``and`` por ``or`` sem atualizar o mapa reprova. Semântica das guardas
internas e defaults citados seguem sem validação (lacuna declarada).

FIX-KUBERNETES-47: a semântica das guardas internas (indentadas)
também é conferida, nas mesmas convenções da FIX-KUBERNETES-46 —
positivo como ``caminho=true`` ou ``caminho`` preenchido, negado como
``caminho=false`` ou ``caminho`` vazio, operador ``and``/``or`` com
marcador ``**e**``/``**ou**``. Inverter a polaridade de uma guarda
interna (ex.: réplicas omitidas com HPA, checksum conforme externos)
ou trocar ``or`` por ``and`` sem atualizar o mapa reprova.

FIX-KUBERNETES-48: os defaults citados na célula Condição também são
conferidos contra o ``values.yaml``: ``caminho=valor`` (default) exige
default igual a ``valor``, ``caminho=valor`` (default ``outro``) exige
default igual a ``outro`` e ``caminho`` vazio (default) exige default
vazio. Trocar um default (ex.: ligar um opt-in) sem atualizar o mapa
reprova nomeando o template e o caminho. Pesos de hook e prosa citados
seguem sem validação (lacuna declarada).

FIX-KUBERNETES-49: tipo e pesos de hook citados na célula Recurso
também são conferidos contra as annotations ``helm.sh/hook`` e
``helm.sh/hook-weight`` do template: conjunto de tipos citados igual
ao do arquivo e conjunto de pesos citados (``peso `-10```, ``pesos
`-10` e `0```) igual ao dos pesos do arquivo; template sem hook não
pode citar hook nem peso. Trocar peso/tipo (ex.: Job de migração
rodando antes do ConfigMap) ou apagar a citação sem atualizar o mapa
reprova nomeando o template. Delete-policy e prosa citados seguem sem
validação (lacuna declarada).

FIX-KUBERNETES-50: a delete-policy de hook citada na célula Recurso
também é conferida contra as annotations
``helm.sh/hook-delete-policy`` do template: conjunto de políticas
citadas (``delete-policy `before-hook-creation```, ``delete-policies
`before-hook-creation` e `before-hook-creation,hook-succeeded```)
igual ao do arquivo; template sem hook não pode citar delete-policy.
Trocar a política (ex.: Job de migração sem ``hook-succeeded``, preso
após sucesso, ou ConfigMap apagado no sucesso e recriado fora de
ordem) ou apagar a citação sem atualizar o mapa reprova nomeando o
template. Prosa citada segue sem validação (lacuna declarada).

FIX-KUBERNETES-51: o marcador de prosa ``**Opt-in:**`` da célula
Condição também é conferido: ele tem de estar presente exatamente nos
templates cuja guarda de documento exige caminho positivo com default
``false`` no ``values.yaml`` (rollout/service-preview, worker-hpa,
ingress, networkpolicy). Ligar um opt-in por padrão mantendo o
marcador, marcar como opt-in recurso ligado por padrão ou esquecer o
marcador de recurso desligado por padrão reprova nomeando o template.
O restante da prosa citada segue sem validação (lacuna declarada).

FIX-KUBERNETES-53: a multiplicidade de documentos por kind também é
conferida: a célula Recurso cita cada documento (``2×
`PodDisruptionBudget```, ``ServiceAccount` + `Role` + ...``) e a
contagem por kind tem de igualar os ``kind:`` de topo do template.
Adicionar/remover um documento do mesmo kind (ex.: um terceiro PDB ou
um segundo Deployment no mesmo arquivo) sem atualizar o mapa reprova
nomeando o template — o conjunto de kinds sozinho não via isso. O
restante da prosa citada segue sem validação (lacuna declarada).

FIX-KUBERNETES-54: a prosa citada fora das tabelas também é
conferida onde tem forma verificável: default citado em prosa
(``caminho=valor`` (default), ex.: ``worker.enabled=true`` nos
Pré-requisitos) contra o ``values.yaml`` e os metadados citados na
abertura (nome, versão do chart, ``appVersion`` e Kubernetes
mínimo) contra o ``Chart.yaml``. Desligar o worker por padrão ou
subir a versão do chart sem atualizar a abertura reprova nomeando
a prosa. O restante da prosa citada segue sem validação (lacuna
declarada).

FIX-KUBERNETES-60: o resumo de fail-fast em prosa (seção "Fail-fast de
render (resumo)") também é conferido contra o
``templates/validations.yaml``: o assunto de cada ``fail`` (primeiro
caminho da mensagem, ex.: ``secrets.REDIS_URL``,
``worker.autoscaling.minReplicas``) tem de ser citado no resumo, e
caminho citado no resumo sem ``fail`` correspondente reprova.
Adicionar/remover uma validação de render sem atualizar o resumo
passava despercebido — o operador lia um resumo que não batia com o
que o chart rejeita. O restante da prosa citada segue sem validação
(lacuna declarada).

FIX-KUBERNETES-61: as versões de ferramenta citadas em prosa
(Pré-requisitos e seção CI: ``Helm vX.Y.Z`` e
``helm-unittest vX.Y.Z``) também são conferidas contra as versões
pinadas no workflow ``.github/workflows/helm-ci.yml`` (tarball do
Helm e ``--version`` do plugin). Subir o pin no CI sem atualizar o
README — ou citar versão que o CI não usa — reprova nomeando a
ferramenta; sem isto o operador instalava localmente versão
diferente da que valida o chart. O workflow é só lido (pipelines
são do Agente 08). O restante da prosa citada segue sem validação
(lacuna declarada).

FIX-KUBERNETES-62: as alegações da prosa de CI (parágrafo ``CI:`` da
seção "Como validar localmente") também são conferidas contra o
``helm-ci.yml``: paths de ``pull_request`` citados (``charts/**`` e o
próprio workflow), ``workflow_dispatch``, ``permissions: contents:
read`` exato, comandos de validação (lint, template default parseado,
``helm unittest``), os três scripts ``check-readme-*.py`` do passo de
cobertura e as ausências declaradas (sem cluster, sem credencial, sem
push de chart). Mudar trigger/permissão/passo do workflow — ou a
prosa — sem atualizar o outro lado passava despercebido e o operador
lia um CI que não é o que roda. O workflow é só lido (pipelines são
do Agente 08). O restante da prosa citada segue sem validação
(lacuna declarada).

FIX-KUBERNETES-63: os comandos do bloco "Como validar localmente"
também são conferidos: cada comando citado (lint, template,
unittest e os três scripts de cobertura) tem de existir no
``helm-ci.yml`` com a mesma assinatura (subcomando, release e
caminho do chart/script), e comando de validação do workflow sem
citação no bloco também reprova; a chave do ``--set`` do template
local tem de ser chave top-level do ``values.yaml`` e o redirect
do render tem de ser o mesmo do workflow. Renomear o chart, mover
um script ou trocar o passo do CI sem atualizar o bloco passava
despercebido e o operador copiava comando que não roda — ou que
não é o que o CI valida. O workflow é só lido (pipelines são do
Agente 08). O restante da prosa citada segue sem validação
(lacuna declarada).

FIX-KUBERNETES-64: os links relativos citados no README também
são conferidos: cada alvo ``](caminho)`` (arquivo ou diretório,
inclusive fora do chart, como ``../README.md`` e o
``helm-ci.yml``) tem de existir a partir da pasta do chart.
Mover/renomear um alvo sem atualizar o link passava
despercebido e o operador seguia um link quebrado para a fonte
de verdade. Links externos (http/https/mailto) e âncoras puras
ficam fora. O restante da prosa citada segue sem validação
(lacuna declarada).

FIX-KUBERNETES-67: as contagens citadas na introdução do mapa de
templates também são conferidas: a quantidade de arquivos
(``Os N arquivos de templates/``), cada fração de cobertura
citada na introdução (templates citados, defaults na condição,
hooks, marcador Opt-in, multiplicidade, defaults em prosa,
metadados, assuntos de fail-fast, versões de ferramenta,
alegações de CI, comandos de validação local, links relativos e
as próprias contagens da introdução) e a quantidade de
documentos têm de ser iguais às contagens reais que este script
computa, e fração citada a mais na introdução também reprova.
Sem isto, adicionar guarda/template/documento mudava a contagem
real e a introdução seguia citando a fração antiga sem nada
reprovar — o operador lia uma cobertura que não batia com a
conferida. O restante da prosa citada segue sem validação
(lacuna declarada).

FIX-KUBERNETES-70: as alegações da abertura, dos Pré-requisitos e
do Resíduo conhecido também são conferidas onde têm forma
verificável: apiVersions citadas na abertura (``policy/v1``,
``autoscaling/v2``, ``networking.k8s.io/v1``) existentes nos
templates, ``additionalProperties: false`` no topo igual ao
``values.schema.json``, opt-ins citados nos Pré-requisitos iguais
às chaves top-level com ``enabled: false`` direto no
``values.yaml`` (com o pré-requisito Argo Rollouts presente no
template do Rollout e o host ``*.local`` rejeitado no
``validations.yaml``) e o Resíduo conhecido (sem
``AnalysisTemplate`` nos templates, promoção manual com
autopromoção desligada e NetworkPolicy opt-in desligada) igual
aos templates e ao ``values.yaml``. Trocar apiVersion de um
template, ligar um opt-in/autopromoção por padrão ou adicionar
AnalysisTemplate sem atualizar a prosa passava despercebido — o
operador lia pré-requisito e resíduo que não batem com o chart.
O restante da prosa citada segue sem validação (lacuna
declarada).

FIX-KUBERNETES-71: o restante dos Pré-requisitos também é
conferido onde tem forma verificável: imagem (``image.tag``
vazio cai no ``appVersion``, ``latest`` rejeitado e
``--set image.tag=<sha>``), segredos (``existingSecret`` fora
do chart sem criação/plaintext/remoção pelo chart, conteúdo
não validável no render, ``DATABASE_URL``/``REDIS_URL``
obrigatórios sem ele e Secret gerenciado a partir de
``values``) e ``existingConfigMap`` (chart não lê o recurso;
``env.PORT``/``env.WORKER_HEALTH_PORT`` são a fonte única das
portas) contra templates e ``values.yaml``. Remover a guarda
do Secret/ConfigMap externo, afrouxar o fail-fast de segredos
ou trocar a fonte das portas sem atualizar a prosa passava
despercebido — o operador seguia pré-requisito que o chart não
cumpre mais. O restante da prosa citada segue sem validação
(lacuna declarada).
"""
import json
import re
from collections import Counter
import sys
from pathlib import Path

CHART = Path(__file__).resolve().parent.parent


def template_files() -> list[str]:
    return sorted(p.name for p in (CHART / "templates").iterdir() if p.is_file())


def readme_rows() -> dict[str, tuple[str, str]]:
    """Mapa template -> (célula Recurso, célula Condição) do README."""
    rows = {}
    for line in (CHART / "README.md").read_text(encoding="utf-8").splitlines():
        match = re.match(
            r"^\| `([^`]+\.(?:yaml|tpl|txt))` \| ([^|]+) \| ([^|]+) \|", line
        )
        # FIX-KUBERNETES-19: linhas *_test.yaml são do mapa de testes,
        # não do mapa de templates.
        if match and not match.group(1).endswith("_test.yaml"):
            rows.setdefault(
                match.group(1), (match.group(2).strip(), match.group(3).strip())
            )
    return rows


def readme_templates() -> list[str]:
    names = []
    for line in (CHART / "README.md").read_text(encoding="utf-8").splitlines():
        match = re.match(r"^\| `([^`]+\.(?:yaml|tpl|txt))` \|", line)
        if match and not match.group(1).endswith("_test.yaml"):
            names.append(match.group(1))
    return names


def template_kinds(name: str) -> set[str]:
    text = (CHART / "templates" / name).read_text(encoding="utf-8")
    return set(re.findall(r"^kind: ([A-Za-z]+)$", text, re.MULTILINE))


def template_api_versions(name: str) -> set[str]:
    text = (CHART / "templates" / name).read_text(encoding="utf-8")
    return set(re.findall(r"^apiVersion: (\S+)$", text, re.MULTILINE))


def cited_kinds(cell: str) -> set[str]:
    # Kinds citados são tokens em crase capitalizados sem barra nem ponto
    # (apiVersions têm barra; `pre-install,pre-upgrade` tem vírgula/hífen).
    return {
        token
        for token in re.findall(r"`([^`]+)`", cell)
        if re.fullmatch(r"[A-Z][A-Za-z]+", token)
    }


def template_kind_counts(name: str) -> Counter:
    text = (CHART / "templates" / name).read_text(encoding="utf-8")
    return Counter(re.findall(r"^kind: ([A-Za-z]+)$", text, re.MULTILINE))


def cited_kind_counts(cell: str) -> Counter:
    """Documentos citados por kind na célula Recurso.

    Convenção: ``2× `PodDisruptionBudget``` cita dois documentos do
    kind; ``ServiceAccount` + `Role``` cita um de cada; kind citado sem
    multiplicador cita um documento.
    """
    counts = Counter()
    for multiplier, kind in re.findall(
        r"(?:(\d+)×\s*)?`([A-Z][A-Za-z]+)`", cell
    ):
        counts[kind] += int(multiplier) if multiplier else 1
    return counts


def cited_api_versions(cell: str) -> set[str]:
    return {
        token
        for token in re.findall(r"`([^`]+)`", cell)
        if re.fullmatch(r"(?:[a-z0-9.-]+/)?v[0-9]+(?:alpha[0-9]+|beta[0-9]+)?", token)
    }


def document_guards(name: str) -> tuple[int, set[str]]:
    """Guardas de documento: todo `{{- if ...}}` em coluna 0 do template.

    Devolve (quantidade de guardas, caminhos .Values.* citados nelas).
    Guarda indentada é condição interna do documento, não de render
    do documento (FIX-KUBERNETES-45 confere as internas à parte).
    """
    text = (CHART / "templates" / name).read_text(encoding="utf-8")
    guards = re.findall(r"^\{\{-?\s*if\s+(.+?)-?\}\}", text, re.MULTILINE)
    paths = {
        p.rstrip(".")
        for guard in guards
        for p in re.findall(r"\.Values\.([A-Za-z][\w.]*)", guard)
    }
    return len(guards), paths


def guard_semantics(
    name: str, indented: bool
) -> list[tuple[set[str], set[str], set[str]]]:
    """Semântica por guarda: (operadores, positivos, negados).

    ``indented=False`` lê as guardas de documento (coluna 0);
    ``indented=True``, as internas (indentadas). Operadores são os
    tokens ``and``/``or`` da guarda; caminho precedido de ``not``
    (inclusive ``(not .Values.x)``) é negado, os demais caminhos
    ``.Values.*`` são positivos.
    """
    text = (CHART / "templates" / name).read_text(encoding="utf-8")
    prefix = r"[ \t]+" if indented else ""
    semantics = []
    for guard in re.findall(
        r"^" + prefix + r"\{\{-?\s*if\s+(.+?)-?\}\}", text, re.MULTILINE
    ):
        operators = set(re.findall(r"\b(and|or)\b", guard))
        positive, negated = set(), set()
        for not_token, path in re.findall(
            r"(not\s+)?\.Values\.([A-Za-z][\w.]*)", guard
        ):
            (negated if not_token else positive).add(path.rstrip("."))
        semantics.append((operators, positive, negated))
    return semantics


def internal_guards(name: str) -> tuple[int, set[str]]:
    """Guardas internas: todo `{{- if ...}}` indentado do template.

    Devolve (quantidade de guardas, caminhos .Values.* citados nelas).
    """
    text = (CHART / "templates" / name).read_text(encoding="utf-8")
    guards = re.findall(r"^[ \t]+\{\{-?\s*if\s+(.+?)-?\}\}", text, re.MULTILINE)
    paths = {
        p.rstrip(".")
        for guard in guards
        for p in re.findall(r"\.Values\.([A-Za-z][\w.]*)", guard)
    }
    return len(guards), paths


def values_defaults() -> dict[str, str]:
    """Defaults escalares em mapa do values.yaml: caminho -> literal.

    Pilha por indentação, fora de listas (item de lista não é caminho
    citável na célula Condição). Literal normalizado sem aspas e sem
    comentário de fim de linha.
    """
    defaults = {}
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
                continue  # dentro de lista: não é caminho de mapa
            list_indent = None
        while stack and stack[-1][0] >= indent:
            stack.pop()
        if literal and not literal.startswith("#"):
            literal = re.sub(r"[ \t]+#.*$", "", literal).strip()
            path = ".".join([k for _, k in stack] + [key])
            defaults[path] = literal.strip("'\"")
        stack.append((indent, key))
    return defaults


def cited_defaults(condition: str) -> list[tuple[str, str]]:
    """Defaults citados na célula Condição: (caminho, valor alegado).

    ``caminho=valor`` (default) alega ``valor``; ``caminho=valor``
    (default ``outro``) alega ``outro``; ``caminho`` vazio (default)
    alega vazio (``''``).
    """
    cited = []
    for path, value, other in re.findall(
        r"`([a-z][A-Za-z]*(?:\.[a-z][A-Za-z]*)*)=([^`]+)`"
        r" \(default(?: `([^`]+)`)?\)",
        condition,
    ):
        cited.append((path, (other or value).strip("'\"")))
    for path in re.findall(
        r"`([a-z][A-Za-z]*(?:\.[a-z][A-Za-z]*)*)` vazi[oa] \(default\)", condition
    ):
        cited.append((path, ""))
    return cited


def template_hooks(name: str) -> tuple[set[str], set[str], set[str]]:
    """Annotations de hook do template: (tipos, pesos, delete-policies)."""
    text = (CHART / "templates" / name).read_text(encoding="utf-8")
    types = set(re.findall(r'"helm\.sh/hook":\s*(\S+)', text))
    weights = set(re.findall(r'"helm\.sh/hook-weight":\s*"(-?\d+)"', text))
    policies = set(re.findall(r'"helm\.sh/hook-delete-policy":\s*(\S+)', text))
    return types, weights, policies


def cited_hooks(cell: str) -> tuple[set[str], set[str], set[str]]:
    """Hook citado na célula Recurso: (tipos, pesos, delete-policies).

    Convenção: ``hook `pre-install,pre-upgrade` peso `-10`
    delete-policy `before-hook-creation``` ou ``hook `post-delete`
    pesos `-10` e `0` delete-policies `before-hook-creation` e
    `before-hook-creation,hook-succeeded```.
    """
    types = set(re.findall(r"hook `([^`]+)`", cell))
    weights = set()
    for group in re.findall(r"pesos? ((?:`-?\d+`(?:/| e |, )?)+)", cell):
        weights |= set(re.findall(r"`(-?\d+)`", group))
    policies = set()
    for group in re.findall(
        r"delete-polic(?:y|ies) ((?:`[a-z][a-z,-]*`(?:/| e |, )?)+)", cell
    ):
        policies |= set(re.findall(r"`([a-z][a-z,-]*)`", group))
    return types, weights, policies


def readme_prose() -> str:
    """Prosa do README fora das tabelas e dos blocos de código."""
    lines, in_fence = [], False
    for line in (CHART / "README.md").read_text(encoding="utf-8").splitlines():
        if line.startswith("```"):
            in_fence = not in_fence
        elif not in_fence and not line.startswith("|"):
            lines.append(line)
    return "\n".join(lines)


def chart_metadata() -> dict[str, str]:
    """Metadados escalares do Chart.yaml: nome/versão/appVersion/kube."""
    text = (CHART / "Chart.yaml").read_text(encoding="utf-8")
    return {
        key: value.strip("'\"")
        for key, value in re.findall(
            r"^(name|version|appVersion|kubeVersion):[ \t]+(\S+)[ \t]*$",
            text,
            re.MULTILINE,
        )
    }


def cited_metadata(prose: str) -> dict[str, str]:
    """Metadados citados na abertura do README, na forma conferível."""
    cited = {}
    patterns = {
        "name": r"# Chart Helm `([^`]+)`",
        "version": r"Versão do chart: `([^`]+)`",
        "appVersion": r"`appVersion: ([^`]+)`",
        "kubeVersion": r"Kubernetes `([^`]+)`",
    }
    for key, pattern in patterns.items():
        match = re.search(pattern, prose)
        if match:
            cited[key] = match.group(1)
    return cited


def fail_subjects() -> set[str]:
    """Assuntos dos fail de validations.yaml: 1º caminho da mensagem."""
    text = (CHART / "templates" / "validations.yaml").read_text(
        encoding="utf-8"
    )
    subjects = set()
    for message in re.findall(r'fail (?:\(printf )?"([^"]+)"', text):
        match = re.match(r"([a-z][A-Za-z]*(?:\.[A-Za-z][A-Za-z_]*)+)", message)
        if match:
            subjects.add(match.group(1))
    return subjects


def failfast_summary() -> str:
    """Seção 'Fail-fast de render (resumo)' do README (prosa)."""
    text = (CHART / "README.md").read_text(encoding="utf-8")
    match = re.search(
        r"### Fail-fast de render \(resumo\)\n(.*?)(?=\n## )", text, re.S
    )
    return match.group(1) if match else ""


def workflow_text() -> str:
    """Texto do helm-ci.yml (só leitura; pipelines são do Agente 08)."""
    for parent in CHART.parents:
        candidate = parent / ".github" / "workflows" / "helm-ci.yml"
        if candidate.is_file():
            return candidate.read_text(encoding="utf-8")
    return ""


def ci_prose() -> str:
    """Parágrafo 'CI:' do README, espaços normalizados."""
    text = (CHART / "README.md").read_text(encoding="utf-8")
    match = re.search(
        r"\nCI: \[(.*?)(?=\nRessalva de governança registrada no workflow)",
        text,
        re.S,
    )
    return " ".join(match.group(1).split()) if match else ""


def pinned_tool_versions() -> dict[str, str]:
    """Versões pinadas no helm-ci.yml: Helm (tarball) e helm-unittest."""
    text = workflow_text()
    if not text:
        return {}
    pinned = {}
    helm = re.search(r"helm-v(\d+\.\d+\.\d+)-", text)
    if helm:
        pinned["Helm"] = helm.group(1)
    unittest = re.search(
        r"helm-unittest[^\n]*--version v(\d+\.\d+\.\d+)", text
    )
    if unittest:
        pinned["helm-unittest"] = unittest.group(1)
    return pinned


def local_validation_commands() -> list[str]:
    """Comandos do bloco bash 'Como validar localmente' do README."""
    text = (CHART / "README.md").read_text(encoding="utf-8")
    match = re.search(
        r"## Como validar localmente \(sem cluster\)\n\n```bash\n(.*?)```",
        text,
        re.S,
    )
    if not match:
        return []
    joined = match.group(1).replace("\\\n", " ")
    return [
        " ".join(line.split())
        for line in joined.splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    ]


def workflow_validation_commands() -> list[str]:
    """Comandos de validação do helm-ci.yml (só leitura)."""
    commands = []
    for line in workflow_text().splitlines():
        stripped = " ".join(
            line.strip().removeprefix("run:").strip().removesuffix("\\").split()
        )
        if re.match(
            r"(?:helm (?:lint|template|unittest) |"
            r"python3 charts/\S+/tests/check-readme-[a-z]+\.py$)",
            stripped,
        ):
            commands.append(stripped)
    return commands


def command_signature(command: str) -> str:
    """Assinatura conferível: subcomando, release e caminho alvo.

    Flags (``--set ...``) e redirect ficam fora: o ``--set`` local
    usa ``existingSecret`` dummy e o do CI usa segredos dummy —
    a chave e o redirect são conferidos à parte.
    """
    tokens = command.split()
    if tokens[:2] == ["helm", "template"] and len(tokens) >= 4:
        return " ".join(tokens[:4])
    if tokens[:1] in (["helm"], ["python3"]) and len(tokens) >= 3:
        return " ".join(tokens[:3]) if tokens[0] == "helm" else " ".join(tokens[:2])
    return command


def cited_paths(cell: str) -> set[str]:
    paths = set(re.findall(r"[a-z][A-Za-z]*(?:\.[a-z][A-Za-z]*)+", cell))
    paths |= {
        token
        for token in re.findall(r"`([^`]+)`", cell)
        if re.fullmatch(r"[a-z][A-Za-z]*", token)
    }
    return paths


def readme_links() -> list[str]:
    """Alvos distintos dos links relativos do README (sem âncora)."""
    text = (CHART / "README.md").read_text(encoding="utf-8")
    targets = []
    for target in re.findall(r"\]\(([^)\s]+)\)", text):
        if target.startswith(("http://", "https://", "mailto:", "#")):
            continue
        target = target.split("#", 1)[0]
        if target and target not in targets:
            targets.append(target)
    return targets


def templates_map_intro() -> str:
    """Introdução do mapa de templates, espaços normalizados."""
    text = (CHART / "README.md").read_text(encoding="utf-8")
    match = re.search(
        r"## Mapa de templates\n(.*?)\n\| Template \|", text, re.DOTALL
    )
    return " ".join(match.group(1).split()) if match else ""


def readme_section(start: str, end: str | None) -> str:
    """Trecho do README entre dois títulos, espaços normalizados."""
    text = (CHART / "README.md").read_text(encoding="utf-8")
    match = re.search(
        re.escape(start) + r"(.*?)" + (re.escape(end) if end else r"\Z"),
        text,
        re.S,
    )
    return " ".join(match.group(1).split()) if match else ""


def main() -> int:
    templates, readme = template_files(), readme_templates()
    missing = [t for t in templates if t not in readme]
    orphan = [t for t in readme if t not in templates]
    duplicated = sorted({t for t in readme if readme.count(t) > 1})
    covered = len(templates) - len(missing)
    print(f"README x templates/: {covered}/{len(templates)} templates citados")
    if missing:
        print(f"FALTAM no README: {', '.join(missing)}")
    if orphan:
        print(f"ORFOS no README (nao existem em templates/): {', '.join(orphan)}")
    if duplicated:
        print(f"DUPLICADOS no README: {', '.join(duplicated)}")

    divergences = []
    guards_total = guards_checked = 0
    semantics_total = semantics_checked = 0
    internal_total = internal_checked = 0
    internal_semantics_total = internal_semantics_checked = 0
    defaults_total = defaults_checked = 0
    hooks_total = hooks_checked = 0
    policies_total = policies_checked = 0
    optin_total = optin_checked = 0
    multiplicity_total = multiplicity_checked = 0
    prose_defaults_total = prose_defaults_checked = 0
    metadata_total = metadata_checked = 0
    failfast_total = failfast_checked = 0
    tool_versions_total = tool_versions_checked = 0
    ci_total = ci_checked = 0
    local_commands_total = local_commands_checked = 0
    links_total = links_checked = 0
    opening_total = opening_checked = 0
    prereq_total = prereq_checked = 0
    state_total = state_checked = 0
    closing_total = closing_checked = 0
    defaults = values_defaults()
    for name, (cell, condition) in sorted(readme_rows().items()):
        if name not in templates:
            continue
        kinds, cited = template_kinds(name), cited_kinds(cell)
        if kinds != cited:
            divergences.append(
                f"{name}: README cita kind(s) {sorted(cited) or 'nenhum'}, "
                f"template tem {sorted(kinds) or 'nenhum'}"
            )
        # FIX-KUBERNETES-53: multiplicidade de documentos por kind
        # citada na célula Recurso x kind: de topo do template.
        kind_counts, cited_counts = template_kind_counts(name), cited_kind_counts(cell)
        if kind_counts or cited_counts:
            multiplicity_total += 1
            if kind_counts == cited_counts:
                multiplicity_checked += 1
            else:
                divergences.append(
                    f"{name}: README cita documento(s) "
                    f"{dict(sorted(cited_counts.items())) or 'nenhum'}, "
                    f"template tem {dict(sorted(kind_counts.items())) or 'nenhum'}"
                )
        versions, cited_versions = template_api_versions(name), cited_api_versions(cell)
        if not cited_versions <= versions:
            divergences.append(
                f"{name}: README cita apiVersion(s) {sorted(cited_versions)}, "
                f"template tem {sorted(versions) or 'nenhuma'}"
            )
        # FIX-KUBERNETES-40/44: condição de render x guardas de
        # documento (coluna 0). Sem kind (helpers/NOTES/validations)
        # é sempre avaliado.
        guard_count, guard = document_guards(name) if kinds else (0, set())
        guards_total += guard_count
        if not guard:
            if not condition.startswith("Sempre"):
                divergences.append(
                    f"{name}: sem guarda de documento, condição deveria "
                    f"declarar 'Sempre', README diz '{condition}'"
                )
        elif not guard <= cited_paths(condition):
            divergences.append(
                f"{name}: guardas de documento usam {sorted(guard)}, "
                f"condição do README cita "
                f"{sorted(cited_paths(condition)) or 'nenhum caminho'}"
            )
        else:
            guards_checked += guard_count
        # FIX-KUBERNETES-46/47: semântica das guardas de documento e
        # internas — polaridade de cada caminho e marcador **e**/**ou**
        # do operador and/or citados na célula Condição.
        for label, indented in (("documento", False), ("interna", True)):
            for operators, positive, negated in (
                guard_semantics(name, indented) if kinds else []
            ):
                if indented:
                    internal_semantics_total += 1
                else:
                    semantics_total += 1
                problems = []
                for path in sorted(positive):
                    if f"{path}=true" not in condition and not re.search(
                        rf"`{re.escape(path)}` preenchid[oa]s?\b", condition
                    ):
                        problems.append(
                            f"positivo {path} sem '{path}=true' "
                            f"nem '`{path}` preenchido'"
                        )
                for path in sorted(negated):
                    if f"{path}=false" not in condition and not re.search(
                        rf"`{re.escape(path)}` vazi[oa]s?\b", condition
                    ):
                        problems.append(
                            f"negado {path} sem '{path}=false' "
                            f"nem '`{path}` vazio'"
                        )
                for operator, marker in (("and", "**e**"), ("or", "**ou**")):
                    if operator in operators and marker not in condition:
                        problems.append(
                            f"operador {operator} sem marcador {marker}"
                        )
                if problems:
                    divergences.append(
                        f"{name}: semântica da guarda {label} diverge: "
                        + "; ".join(problems)
                    )
                elif indented:
                    internal_semantics_checked += 1
                else:
                    semantics_checked += 1
        # FIX-KUBERNETES-45: condições internas (guardas indentadas)
        # citadas na célula Condição. Sem kind segue fora.
        internal_count, internal = internal_guards(name) if kinds else (0, set())
        internal_total += internal_count
        if internal and not internal <= cited_paths(condition):
            divergences.append(
                f"{name}: guardas internas usam {sorted(internal)}, "
                f"condição do README cita "
                f"{sorted(cited_paths(condition)) or 'nenhum caminho'}"
            )
        else:
            internal_checked += internal_count
        # FIX-KUBERNETES-48: defaults citados na célula Condição
        # conferidos contra o values.yaml.
        for path, claimed in cited_defaults(condition):
            defaults_total += 1
            actual = defaults.get(path)
            if actual is None:
                divergences.append(
                    f"{name}: README cita default de {path}, "
                    "caminho sem default escalar no values.yaml"
                )
            elif claimed == "" and actual in ("", "{}", "[]", "null", "~"):
                defaults_checked += 1
            elif claimed == actual:
                defaults_checked += 1
            else:
                divergences.append(
                    f"{name}: README cita default {path}={claimed or 'vazio'}, "
                    f"values.yaml tem {actual or 'vazio'}"
                )
        # FIX-KUBERNETES-51: marcador **Opt-in:** da célula Condição
        # presente exatamente quando a guarda de documento exige
        # caminho positivo com default false no values.yaml.
        positive_document = set()
        for _, positive, _ in guard_semantics(name, False) if kinds else []:
            positive_document |= positive
        default_off = sorted(
            path for path in positive_document if defaults.get(path) == "false"
        )
        cited_optin = "**Opt-in:**" in condition
        if default_off or cited_optin:
            optin_total += 1
            if bool(default_off) == cited_optin:
                optin_checked += 1
            else:
                divergences.append(
                    f"{name}: README {'cita' if cited_optin else 'não cita'} "
                    f"marcador **Opt-in:**, guarda de documento exige "
                    f"{', '.join(default_off) or 'nenhum caminho'} "
                    "com default false"
                )
        # FIX-KUBERNETES-49: tipo e pesos de hook citados na célula
        # Recurso conferidos contra as annotations do template.
        hook_types, hook_weights, hook_policies = template_hooks(name)
        cited_types, cited_weights, cited_policies = cited_hooks(cell)
        if hook_types or cited_types or cited_weights:
            hooks_total += 1
            if hook_types == cited_types and hook_weights == cited_weights:
                hooks_checked += 1
            else:
                divergences.append(
                    f"{name}: README cita hook(s) {sorted(cited_types) or 'nenhum'} "
                    f"peso(s) {sorted(cited_weights) or 'nenhum'}, template tem "
                    f"{sorted(hook_types) or 'nenhum'} "
                    f"peso(s) {sorted(hook_weights) or 'nenhum'}"
                )
        # FIX-KUBERNETES-50: delete-policy de hook citada na célula
        # Recurso conferida contra as annotations do template.
        if hook_policies or cited_policies:
            policies_total += 1
            if hook_policies == cited_policies:
                policies_checked += 1
            else:
                divergences.append(
                    f"{name}: README cita delete-policy(s) "
                    f"{sorted(cited_policies) or 'nenhuma'}, template tem "
                    f"{sorted(hook_policies) or 'nenhuma'}"
                )
    # FIX-KUBERNETES-54: prosa citada fora das tabelas — defaults
    # citados em prosa contra o values.yaml e metadados citados na
    # abertura contra o Chart.yaml.
    prose = readme_prose()
    for path, claimed in cited_defaults(prose):
        prose_defaults_total += 1
        actual = defaults.get(path)
        if actual is None:
            divergences.append(
                f"prosa: README cita default de {path}, "
                "caminho sem default escalar no values.yaml"
            )
        elif claimed == "" and actual in ("", "{}", "[]", "null", "~"):
            prose_defaults_checked += 1
        elif claimed == actual:
            prose_defaults_checked += 1
        else:
            divergences.append(
                f"prosa: README cita default {path}={claimed or 'vazio'}, "
                f"values.yaml tem {actual or 'vazio'}"
            )
    metadata, cited_meta = chart_metadata(), cited_metadata(prose)
    for key in ("name", "version", "appVersion", "kubeVersion"):
        metadata_total += 1
        if cited_meta.get(key) == metadata.get(key):
            metadata_checked += 1
        else:
            divergences.append(
                f"prosa: README cita {key}={cited_meta.get(key) or 'ausente'}, "
                f"Chart.yaml tem {metadata.get(key) or 'ausente'}"
            )
    # FIX-KUBERNETES-60: resumo de fail-fast em prosa x assuntos dos
    # fail de validations.yaml (citado exatamente, sem órfão).
    subjects, summary = fail_subjects(), failfast_summary()
    cited_subjects = {
        token.split("=")[0]
        for token in re.findall(r"`([^`]+)`", summary)
        if re.fullmatch(
            r"[a-z][A-Za-z]*(?:\.[A-Za-z][A-Za-z_]*)+(?:=\S+)?", token
        )
    }
    for subject in sorted(subjects | cited_subjects):
        failfast_total += 1
        if subject in subjects and f"`{subject}" in summary:
            failfast_checked += 1
        elif subject in subjects:
            divergences.append(
                f"prosa: resumo de fail-fast não cita {subject}, "
                "validations.yaml tem fail desse assunto"
            )
        else:
            divergences.append(
                f"prosa: resumo de fail-fast cita {subject}, "
                "validations.yaml não tem fail desse assunto"
            )
    # FIX-KUBERNETES-61: versões de ferramenta citadas em prosa x
    # pinadas no helm-ci.yml (cada citação igual ao pin; pin sem
    # citação também reprova).
    pinned = pinned_tool_versions()
    for tool in ("Helm", "helm-unittest"):
        cited_versions = re.findall(
            rf"{re.escape(tool)} v(\d+\.\d+\.\d+)", prose
        )
        tool_versions_total += max(len(cited_versions), 1)
        if tool not in pinned:
            divergences.append(
                f"prosa: versão pinada de {tool} não encontrada "
                "no helm-ci.yml"
            )
        elif not cited_versions:
            divergences.append(
                f"prosa: README não cita versão de {tool}, "
                f"helm-ci.yml pina v{pinned[tool]}"
            )
        else:
            for cited_version in cited_versions:
                if cited_version == pinned[tool]:
                    tool_versions_checked += 1
                else:
                    divergences.append(
                        f"prosa: README cita {tool} v{cited_version}, "
                        f"helm-ci.yml pina v{pinned[tool]}"
                    )
    # FIX-KUBERNETES-62: alegações da prosa de CI x helm-ci.yml
    # (triggers, permissions, comandos de validação, scripts de
    # cobertura e ausências declaradas; workflow só lido).
    workflow, ci = workflow_text(), ci_prose()
    readme_text = (CHART / "README.md").read_text(encoding="utf-8")
    paths_match = re.search(
        r"pull_request:\s*\n\s+paths:\s*\n((?:\s+- .+\n)+)", workflow
    )
    trigger_paths = (
        [
            item.strip().strip("'\"")
            for item in re.findall(r"-\s+(.+)", paths_match.group(1))
        ]
        if paths_match
        else []
    )
    path_citations = {"charts/**": "`charts/**`", ".github/workflows/helm-ci.yml": "próprio workflow"}
    for path in sorted(set(trigger_paths) | {"charts/**"}):
        ci_total += 1
        citation = path_citations.get(path)
        if path in trigger_paths and citation and citation in ci:
            ci_checked += 1
        elif path not in trigger_paths:
            divergences.append(
                f"prosa: CI cita path {path}, helm-ci.yml não dispara nele"
            )
        else:
            divergences.append(
                f"prosa: helm-ci.yml dispara em {path}, "
                "parágrafo de CI não cita esse path"
            )
    ci_total += 1
    if "workflow_dispatch:" in workflow and "`workflow_dispatch`" in ci:
        ci_checked += 1
    else:
        divergences.append(
            "prosa: workflow_dispatch divergente entre parágrafo de CI "
            "e helm-ci.yml"
        )
    permissions_match = re.search(
        r"^permissions:\n((?:  \S+:.*\n)+)", workflow, re.MULTILINE
    )
    permissions = (
        dict(
            re.findall(
                r"^  (\S+):[ \t]*(\S+)[ \t]*$",
                permissions_match.group(1),
                re.MULTILINE,
            )
        )
        if permissions_match
        else {}
    )
    ci_total += 1
    if permissions == {"contents": "read"} and (
        "`permissions: contents: read`" in ci
    ):
        ci_checked += 1
    else:
        divergences.append(
            f"prosa: CI cita permissions contents: read, helm-ci.yml "
            f"tem {permissions or 'nenhuma'}"
        )
    for command, citation in (
        ("helm lint charts/birthhub-360", "lint"),
        (
            "helm template birthhub-360 charts/birthhub-360",
            "template default parseado",
        ),
        ("helm unittest charts/birthhub-360", "`helm unittest`"),
    ):
        ci_total += 1
        if command in workflow and citation in ci:
            ci_checked += 1
        else:
            divergences.append(
                f"prosa: comando de CI '{command}' divergente entre "
                "parágrafo de CI e helm-ci.yml"
            )
    coverage_scripts = sorted(set(re.findall(r"check-readme-[a-z]+\.py", workflow)))
    ci_total += 1
    if len(coverage_scripts) == 3 and "três scripts" in ci:
        ci_checked += 1
    else:
        divergences.append(
            f"prosa: CI cita três scripts de cobertura, helm-ci.yml "
            f"roda {len(coverage_scripts)}: {coverage_scripts}"
        )
    for script in coverage_scripts:
        ci_total += 1
        if script in readme_text:
            ci_checked += 1
        else:
            divergences.append(
                f"prosa: helm-ci.yml roda {script}, README não cita"
            )
    for token, citation in (
        ("kubectl", "sem cluster"),
        ("${{ secrets", "sem credencial"),
        ("helm push", "sem push de chart"),
    ):
        ci_total += 1
        if token not in workflow and citation in ci.lower():
            ci_checked += 1
        elif token in workflow:
            divergences.append(
                f"prosa: CI declara '{citation}', helm-ci.yml usa {token}"
            )
        else:
            divergences.append(
                f"prosa: parágrafo de CI não declara '{citation}'"
            )
    # FIX-KUBERNETES-63: comandos do bloco "Como validar
    # localmente" x comandos de validação do helm-ci.yml (mesma
    # assinatura nos dois lados, sem órfão), chave do --set local
    # como chave top-level do values.yaml e redirect do render
    # igual ao do workflow; workflow só lido.
    local_commands = local_validation_commands()
    workflow_commands = workflow_validation_commands()
    local_signatures = [command_signature(c) for c in local_commands]
    workflow_signatures = [command_signature(c) for c in workflow_commands]
    for signature in sorted(set(local_signatures) | set(workflow_signatures)):
        local_commands_total += 1
        if signature in local_signatures and signature in workflow_signatures:
            local_commands_checked += 1
        elif signature in local_signatures:
            divergences.append(
                f"prosa: comando local '{signature}' não existe "
                "no helm-ci.yml"
            )
        else:
            divergences.append(
                f"prosa: helm-ci.yml roda '{signature}', bloco de "
                "validação local não cita esse comando"
            )
    local_template = next(
        (c for c in local_commands if c.startswith("helm template ")), ""
    )
    # O redirect do template do CI está na linha de continuação
    # do workflow, fora do comando extraído acima.
    workflow_redirect = re.search(r">\s*(/tmp/\S+)", workflow)
    local_redirect = re.search(r">\s*(\S+)", local_template)
    local_commands_total += 1
    if (
        local_redirect
        and workflow_redirect
        and local_redirect.group(1) == workflow_redirect.group(1)
    ):
        local_commands_checked += 1
    else:
        divergences.append(
            "prosa: redirect do render local "
            f"{local_redirect.group(1) if local_redirect else 'ausente'} "
            "diverge do helm-ci.yml "
            f"{workflow_redirect.group(1) if workflow_redirect else 'ausente'}"
        )
    top_level_keys = set(
        re.findall(
            r"^([A-Za-z][A-Za-z0-9]*):",
            (CHART / "values.yaml").read_text(encoding="utf-8"),
            re.MULTILINE,
        )
    )
    for key in re.findall(r"--set ([A-Za-z][A-Za-z0-9]*)[.=]", local_template):
        local_commands_total += 1
        if key in top_level_keys:
            local_commands_checked += 1
        else:
            divergences.append(
                f"prosa: comando local usa --set {key}, chave "
                "top-level inexistente no values.yaml"
            )
    if not local_template:
        local_commands_total += 1
        divergences.append(
            "prosa: bloco de validação local sem comando helm template"
        )
    # FIX-KUBERNETES-64: links relativos do README x existência
    # do alvo a partir da pasta do chart (arquivo ou diretório,
    # inclusive ../README.md e o helm-ci.yml fora do chart).
    for target in readme_links():
        links_total += 1
        if (CHART / target).exists():
            links_checked += 1
        else:
            divergences.append(
                f"prosa: link relativo '{target}' do README não "
                "existe a partir da pasta do chart"
            )
    if not links_total:
        links_total += 1
        divergences.append("prosa: README sem nenhum link relativo")
    # FIX-KUBERNETES-70: alegações da abertura, dos Pré-requisitos
    # e do Resíduo conhecido x templates/schema/values.yaml.
    opening = readme_section("", "## Pré-requisitos")
    template_versions = set()
    template_all_kinds = set()
    for name in templates:
        template_versions |= template_api_versions(name)
        template_all_kinds |= template_kinds(name)
    cited_opening_versions = sorted({
        token
        for token in re.findall(r"`([^`]+)`", opening)
        if re.fullmatch(
            r"[a-z0-9.-]+/v[0-9]+(?:alpha[0-9]+|beta[0-9]+)?", token
        )
    })
    for version in cited_opening_versions or [None]:
        opening_total += 1
        if version in template_versions:
            opening_checked += 1
        else:
            divergences.append(
                "prosa: abertura cita apiVersion "
                f"{version or 'nenhuma'}, templates têm "
                f"{sorted(template_versions) or 'nenhuma'}"
            )
    schema = json.loads(
        (CHART / "values.schema.json").read_text(encoding="utf-8")
    )
    opening_total += 1
    if (
        "`additionalProperties: false` no topo" in opening
        and schema.get("additionalProperties") is False
    ):
        opening_checked += 1
    else:
        divergences.append(
            "prosa: abertura cita `additionalProperties: false` no "
            "topo, values.schema.json tem "
            f"{schema.get('additionalProperties')!r}"
        )
    prerequisites = readme_section("## Pré-requisitos", "## Values")
    optin_bullet = prerequisites.split(
        "Opt-ins desligados por padrão", 1
    )[-1]
    cited_optins = {
        token
        for token in re.findall(r"`([^`]+)`", optin_bullet)
        if token in top_level_keys
    }
    expected_optins = {
        path.split(".")[0]
        for path, value in defaults.items()
        if re.fullmatch(r"[A-Za-z]+\.enabled", path) and value == "false"
    }
    for key in sorted(cited_optins | expected_optins):
        opening_total += 1
        if key in cited_optins and key in expected_optins:
            opening_checked += 1
        elif key in expected_optins:
            divergences.append(
                f"prosa: Pré-requisitos não citam o opt-in {key}, "
                "values.yaml tem enabled: false direto"
            )
        else:
            divergences.append(
                f"prosa: Pré-requisitos citam o opt-in {key}, "
                "values.yaml não tem enabled: false direto"
            )
    validations_text = (
        CHART / "templates" / "validations.yaml"
    ).read_text(encoding="utf-8")
    for label, cited, actual in (
        (
            "pré-requisito Argo Rollouts do blueGreen",
            "Argo Rollouts" in optin_bullet,
            any(
                version.startswith("argoproj.io/")
                for version in template_versions
            ),
        ),
        (
            "host `*.local` rejeitado do ingress",
            "`*.local` é rejeitado" in optin_bullet,
            ".local" in validations_text,
        ),
    ):
        opening_total += 1
        if cited and actual:
            opening_checked += 1
        else:
            divergences.append(
                f"prosa: {label} divergente entre Pré-requisitos "
                "e templates"
            )
    residue = readme_section("## Resíduo conhecido", None)
    for label, cited, actual in (
        (
            "blue-green sem AnalysisTemplate",
            "sem AnalysisTemplate" in residue,
            "AnalysisTemplate" not in template_all_kinds,
        ),
        (
            "promoção manual do blue-green",
            "promoção manual" in residue,
            defaults.get("blueGreen.autoPromotionEnabled") == "false",
        ),
        (
            "NetworkPolicy opt-in desligada",
            "NetworkPolicy opt-in desligada" in residue,
            defaults.get("networkPolicy.enabled") == "false",
        ),
    ):
        opening_total += 1
        if cited and actual:
            opening_checked += 1
        else:
            divergences.append(
                f"prosa: Resíduo conhecido cita '{label}', "
                "templates/values.yaml divergem"
            )
    # FIX-KUBERNETES-71: restante dos Pré-requisitos (imagem,
    # segredos e existingConfigMap) x templates/values.yaml.
    def template_text(name: str) -> str:
        return (CHART / "templates" / name).read_text(encoding="utf-8")

    secret_text = template_text("secret.yaml")
    configmap_text = template_text("configmap.yaml")
    cleanup_text = template_text("cleanup-hook.yaml")
    helpers_text = template_text("_helpers.tpl")
    all_templates_text = "\n".join(template_text(name) for name in templates)
    workload_texts = [
        template_text(name)
        for name in ("deployment.yaml", "rollout.yaml", "worker-deployment.yaml")
    ]
    prereq_claims = (
        (
            "image.tag vazio cai no appVersion",
            "`image.tag` vazio cai no `appVersion`" in prerequisites,
            all(
                ".Values.image.tag | default .Chart.AppVersion" in text
                for text in workload_texts
            ),
        ),
        (
            "image.tag=latest rejeitado no render",
            "`latest` é **rejeitado no render**" in prerequisites,
            'eq .Values.image.tag "latest"' in validations_text
            and "fail \"image.tag='latest' proibido" in validations_text,
        ),
        (
            "--set image.tag=<sha> citado",
            "`--set image.tag=<sha>`" in prerequisites,
            "--set image.tag=<sha>" in validations_text,
        ),
        (
            "existingSecret criado fora do chart",
            "`existingSecret` (Secret criado fora do chart" in prerequisites,
            secret_text.startswith("{{- if not .Values.existingSecret }}")
            and "if .Values.existingSecret }}{{ .Values.existingSecret }}"
            in helpers_text,
        ),
        (
            "chart não cria/grava plaintext/não apaga existingSecret",
            "O chart não cria, não grava plaintext e não apaga esse recurso"
            in prerequisites,
            secret_text.startswith("{{- if not .Values.existingSecret }}")
            and cleanup_text.count("{{- if not .Values.existingSecret }}") >= 2,
        ),
        (
            "conteúdo do existingSecret não validável no render",
            "o conteúdo é responsabilidade do operador e não é validável "
            "no render" in prerequisites,
            "if not .Values.existingSecret" in validations_text
            and validations_text.index("if not .Values.existingSecret")
            < validations_text.index("secrets.DATABASE_URL"),
        ),
        (
            "DATABASE_URL obrigatório sem existingSecret",
            "Sem `existingSecret`: `secrets.DATABASE_URL` é obrigatório"
            in prerequisites,
            'index $secrets "DATABASE_URL"' in validations_text
            and "secrets.DATABASE_URL obrigatório" in validations_text,
        ),
        (
            "REDIS_URL obrigatório com worker ligado (default)",
            "com `worker.enabled=true` (default), `secrets.REDIS_URL` também"
            in prerequisites,
            defaults.get("worker.enabled") == "true"
            and "and .Values.worker.enabled" in validations_text
            and 'index $secrets "REDIS_URL"' in validations_text,
        ),
        (
            "Secret gerenciado a partir de values",
            "o chart gerencia o Secret a partir de `values`" in prerequisites,
            "range $key, $value := .Values.secrets" in secret_text
            and "b64enc" in secret_text,
        ),
        (
            "chart não lê o existingConfigMap do operador",
            "o chart não lê o ConfigMap do operador" in prerequisites,
            configmap_text.startswith(
                "{{- if not .Values.existingConfigMap }}"
            )
            and "if .Values.existingConfigMap }}{{ .Values.existingConfigMap }}"
            in helpers_text
            and "lookup " not in all_templates_text,
        ),
        (
            "env.PORT/WORKER_HEALTH_PORT fonte única das portas",
            "`env.PORT`/`env.WORKER_HEALTH_PORT` em values precisam refletir "
            "o que está lá (são a fonte única das portas" in prerequisites,
            'index .Values.env "PORT"' in helpers_text
            and 'index .Values.env "WORKER_HEALTH_PORT"' in helpers_text,
        ),
    )
    for label, cited, actual in prereq_claims:
        prereq_total += 1
        if cited and actual:
            prereq_checked += 1
        else:
            divergences.append(
                f"prosa: Pré-requisitos citam '{label}', "
                "templates/values.yaml divergem"
            )

    # FIX-KUBERNETES-72: estado real, fontes de verdade e
    # governança citados na prosa x ../README.md, arquivos do
    # chart, AGENTS.md e helm-ci.yml.
    readme_full = " ".join(
        (CHART / "README.md").read_text(encoding="utf-8").split()
    )
    parent_readme = " ".join(
        (CHART.parent / "README.md").read_text(encoding="utf-8").split()
    )
    helm_ci_text = (
        CHART.parent.parent / ".github" / "workflows" / "helm-ci.yml"
    ).read_text(encoding="utf-8")
    github_agents = (
        CHART.parent.parent / ".github" / "AGENTS.md"
    ).read_text(encoding="utf-8")
    charts_agents = (CHART.parent / "AGENTS.md").read_text(encoding="utf-8")
    sources = ("`values.yaml`", "`values.schema.json`",
               "`templates/validations.yaml`")
    source_positions = [readme_full.find(f"Fontes de verdade") ]
    cited_positions = [readme_full.find(src, source_positions[0])
                       for src in sources]
    state_claims = (
        ("chart não é o caminho de deploy ativo",
         "este chart **não é o caminho de deploy ativo**" in readme_full,
         "são **aspiracionais/legados**, não são o caminho de deploy ativo"
         in parent_readme),
        ("nenhum cluster consumindo em produção",
         "nenhum cluster consumindo em produção hoje" in readme_full,
         "nenhum cluster Kubernetes real está atualmente consumindo isso "
         "em produção" in parent_readme),
        ("migrar deploy é decisão de negócio/arquitetura",
         "migrar o deploy ativo para Kubernetes é decisão" in readme_full
         and "de negócio/arquitetura" in readme_full,
         "migrar o deploy ativo para Kubernetes é decisão de "
         "negócio/arquitetura" in parent_readme),
        ("fontes de verdade nesta ordem",
         "Fontes de verdade, nesta ordem:" in readme_full
         and cited_positions == sorted(cited_positions)
         and all(pos > source_positions[0] for pos in cited_positions),
         (CHART / "values.yaml").exists()
         and (CHART / "values.schema.json").exists()
         and (CHART / "templates" / "validations.yaml").exists()),
        ("se README divergir, fontes vencem",
         "Se este README divergir deles, eles vencem" in readme_full,
         "única fonte de verdade" in parent_readme
         or "fonte de verdade can" in parent_readme),
        ("pipelines são do Agente 08",
         "pipelines são do Agente 08" in readme_full,
         "Agente 08" in github_agents
         and "atribui pipelines ao Agente 08" in helm_ci_text),
        ("workflow entrou na FIX-KUBERNETES-12 por critério expresso",
         "o workflow entrou por critério expresso da frente "
         "FIX-KUBERNETES-12" in readme_full,
         "FIX-KUBERNETES-12" in helm_ci_text
         and "critério expresso da frente" in helm_ci_text),
        ("charts/ atribuído ao Agente 10",
         "`charts/AGENTS.md` atribui ao Agente 10" in readme_full,
         "Agente 10" in charts_agents),
        ("sem prova em cluster/kind, fica para G4/NYX",
         "Sem prova em cluster/kind" in readme_full
         and "prova em kind fica para G4/NYX" in readme_full,
         "Sem cluster" in helm_ci_text
         and "kind" not in helm_ci_text),
        ("existingSecret dummy só para fail-fast, CI equivalente",
         "existingSecret dummy só para o fail-fast" in readme_full
         and "o CI usa secrets dummy equivalentes" in readme_full,
         "Segredos dummy só para o fail-fast de render" in helm_ci_text
         and "nenhum valor real no CI" in helm_ci_text),
    )
    for label, cited, actual in state_claims:
        state_total += 1
        if cited and actual:
            state_checked += 1
        else:
            divergences.append(
                f"prosa: estado/fontes/governança citam '{label}', "
                "fontes divergem"
            )

    # FIX-KUBERNETES-73: fechamento do mapa de templates e
    # comentários do bloco de validação local x templates,
    # suítes, scripts e helm-ci.yml.
    intro = templates_map_intro()
    local_block = readme_section("## Como validar localmente", "CI:")
    suite_stems = {
        path.name.removesuffix("_test.yaml")
        for path in (CHART / "tests").glob("*_test.yaml")
    }
    suite_comment = re.search(
        r"# Suíte helm-unittest \(([^)]+)\)", local_block
    )
    cited_suites = {
        {"validações": "validations", "portas": "ports"}.get(name, name)
        for name in (
            part.strip()
            for part in (suite_comment.group(1).split(",")
                         if suite_comment else [])
        )
    }
    hook_weights = {}
    for hook_name in ("configmap.yaml", "secret.yaml", "migration-job.yaml"):
        hook_text = template_text(hook_name)
        weight = re.search(r'"helm\.sh/hook-weight": "(-?\d+)"', hook_text)
        hook_weights[hook_name] = (
            '"helm.sh/hook": pre-install,pre-upgrade' in hook_text,
            int(weight.group(1)) if weight else None,
        )
    closing_claims = (
        ("opt-in desligado não renderiza nada",
         "Opt-in desligado não renderiza nada" in intro,
         optin_total > 0 and optin_checked == optin_total),
        ("ligar opt-in exige pré-requisito da seção Pré-requisitos",
         "ligar exige o pré-requisito da seção Pré-requisitos" in intro,
         "Opt-ins desligados por padrão exigem pré-requisito próprio"
         in prerequisites),
        ("hooks pre-install,pre-upgrade antes, na ordem do peso",
         "Hooks `pre-install,pre-upgrade` executam antes dos recursos "
         "comuns, na ordem do peso" in intro,
         hook_weights == {"configmap.yaml": (True, -10),
                          "secret.yaml": (True, -10),
                          "migration-job.yaml": (True, -5)}),
        ("recurso de hook não removido por helm uninstall",
         "recurso de hook **não** é removido por `helm uninstall` "
         "(ver `cleanup-hook.yaml`)" in intro,
         '"helm.sh/hook": post-delete' in cleanup_text
         and 'verbs: ["delete"]' in cleanup_text),
        ("suítes citadas no comentário do bloco local",
         bool(suite_comment),
         cited_suites == suite_stems),
        ("comentário de cobertura values x script",
         "# Cobertura deste README × chaves top-level de values.yaml"
         in local_block,
         "check-readme-values.py" in local_block
         and (CHART / "tests" / "check-readme-values.py").exists()),
        ("comentário de cobertura templates x script",
         "# Cobertura deste README × arquivos de templates/"
         in local_block,
         "check-readme-templates.py" in local_block
         and (CHART / "tests" / "check-readme-templates.py").exists()),
        ("comentário de cobertura tests x script",
         "# Cobertura deste README × arquivos de tests/" in local_block,
         "check-readme-tests.py" in local_block
         and (CHART / "tests" / "check-readme-tests.py").exists()),
        ("render default parseável x passo do CI",
         "# Render default parseável" in local_block,
         "Helm template (default parseável)" in helm_ci_text
         and "recursos parseados" in helm_ci_text),
        ("lint citado x passo do CI",
         "# Lint" in local_block and "helm lint charts/birthhub-360"
         in local_block,
         "- name: Helm lint" in helm_ci_text
         and "helm lint charts/birthhub-360" in helm_ci_text),
    )
    for label, cited, actual in closing_claims:
        closing_total += 1
        if cited and actual:
            closing_checked += 1
        else:
            divergences.append(
                f"prosa: fechamento/bloco local citam '{label}', "
                "templates/suítes/scripts/CI divergem"
            )

    # FIX-KUBERNETES-67: contagens citadas na introdução do mapa
    # de templates x contagens reais computadas acima (arquivos,
    # frações de cobertura e documentos; fração a mais reprova).
    intro = templates_map_intro()
    documents_total = sum(
        sum(template_kind_counts(name).values()) for name in templates
    )
    fraction_claims = [
        ("templates citados", r"\((\d+)/(\d+) templates citados",
         len(templates)),
        ("defaults citados na condição",
         r"defaults citados na condição \((\d+)/(\d+)\)", defaults_total),
        ("hooks citados no recurso",
         r"hook citados no recurso \((\d+)/(\d+)\)", hooks_total),
        ("marcador Opt-in",
         r"default desligado \((\d+)/(\d+)\)", optin_total),
        ("multiplicidade de documentos",
         r"\((\d+)/(\d+) templates com kind,", multiplicity_total),
        ("defaults citados em prosa",
         r"defaults citados em prosa fora das tabelas \((\d+)/(\d+)\)",
         prose_defaults_total),
        ("metadados citados na abertura",
         r"contra o `Chart\.yaml` \((\d+)/(\d+)\)", metadata_total),
        ("assuntos de fail-fast",
         r"`templates/validations\.yaml` \((\d+)/(\d+)\)", failfast_total),
        ("versões de ferramenta",
         r"iguais às pinadas no `helm-ci\.yml` \((\d+)/(\d+)\)",
         tool_versions_total),
        ("alegações de CI",
         r"iguais ao `helm-ci\.yml` \((\d+)/(\d+)\)", ci_total),
        ("comandos de validação local",
         r"comandos de validação do `helm-ci\.yml` \((\d+)/(\d+):",
         local_commands_total),
        ("links relativos",
         r"alvo existente a partir da pasta do chart \((\d+)/(\d+)\)",
         links_total),
        ("alegações da abertura/pré-requisitos/resíduo",
         r"Resíduo conhecido iguais aos templates, ao schema e ao "
         r"`values\.yaml` \((\d+)/(\d+)\)",
         opening_total),
        ("alegações de imagem/segredos/ConfigMap dos Pré-requisitos",
         r"ConfigMap dos Pré-requisitos iguais aos templates e ao "
         r"`values\.yaml` \((\d+)/(\d+)\)",
         prereq_total),
        ("alegações do fechamento do mapa e do bloco local",
         r"fechamento do mapa e comentários do bloco de validação "
         r"local iguais aos templates, às suítes, aos scripts e ao "
         r"`helm-ci\.yml` \((\d+)/(\d+)\)",
         closing_total),
        ("alegações de estado/fontes/governança",
         r"governança iguais ao `\.\./README\.md`, aos arquivos do "
         r"chart, aos `AGENTS\.md` e ao `helm-ci\.yml` \((\d+)/(\d+)\)",
         state_total),
    ]
    # Arquivos + frações (incl. a das próprias contagens) + documentos.
    intro_total = len(fraction_claims) + 3
    fraction_claims.append((
        "contagens da introdução",
        r"contagens citadas nesta introdução iguais às contagens "
        r"reais \((\d+)/(\d+):",
        intro_total,
    ))
    intro_checked = 0
    files_cited = re.search(r"Os (\d+) arquivos de", intro)
    if files_cited and int(files_cited.group(1)) == len(templates):
        intro_checked += 1
    else:
        divergences.append(
            "prosa: introdução do mapa cita "
            f"{files_cited.group(1) if files_cited else 'nenhum'} "
            f"arquivos de templates/, real é {len(templates)}"
        )
    for label, pattern, expected in fraction_claims:
        cited = re.search(pattern, intro)
        if cited and (int(cited.group(1)), int(cited.group(2))) == (
            expected, expected
        ):
            intro_checked += 1
        else:
            divergences.append(
                f"prosa: introdução do mapa cita {label} "
                f"{cited.group(1) + '/' + cited.group(2) if cited else 'ausente'}"
                f", real é {expected}/{expected}"
            )
    documents_cited = re.search(r"templates com kind, (\d+) documentos", intro)
    if documents_cited and int(documents_cited.group(1)) == documents_total:
        intro_checked += 1
    else:
        divergences.append(
            "prosa: introdução do mapa cita "
            f"{documents_cited.group(1) if documents_cited else 'nenhum'} "
            f"documentos, real é {documents_total}"
        )
    fractions_cited = re.findall(r"\b\d+/\d+\b", intro)
    if len(fractions_cited) > len(fraction_claims):
        intro_total += len(fractions_cited) - len(fraction_claims)
        divergences.append(
            "prosa: introdução do mapa cita "
            f"{len(fractions_cited)} frações, esperadas "
            f"{len(fraction_claims)} (fração a mais sem conferência)"
        )
    checked = len([t for t in templates if t in readme_rows()])
    divergent_templates = {
        d.split(":")[0] for d in divergences if d.split(":")[0] in templates
    }
    print(f"README x recurso: {checked - len(divergent_templates)}"
          f"/{checked} recursos conferidos (kind/apiVersion/condição)")
    print(f"Guardas de documento conferidas: {guards_checked}/{guards_total} "
          "citadas na condição do README")
    print(f"Guardas internas conferidas: {internal_checked}/{internal_total} "
          "citadas na condição do README")
    print(f"Semântica das guardas de documento conferida: "
          f"{semantics_checked}/{semantics_total} "
          "(polaridade e operador and/or)")
    print(f"Semântica das guardas internas conferida: "
          f"{internal_semantics_checked}/{internal_semantics_total} "
          "(polaridade e operador and/or)")
    print(f"Defaults citados conferidos: {defaults_checked}/{defaults_total} "
          "iguais ao values.yaml")
    print(f"Hooks citados conferidos: {hooks_checked}/{hooks_total} "
          "tipo e pesos iguais às annotations do template")
    print(f"Delete-policies citadas conferidas: "
          f"{policies_checked}/{policies_total} "
          "iguais às annotations do template")
    print(f"Marcadores Opt-in conferidos: {optin_checked}/{optin_total} "
          "iguais ao default desligado da guarda de documento")
    print(f"Multiplicidade de documentos por kind conferida: "
          f"{multiplicity_checked}/{multiplicity_total} "
          "templates iguais aos kind: do arquivo")
    print(f"Defaults citados em prosa conferidos: "
          f"{prose_defaults_checked}/{prose_defaults_total} "
          "iguais ao values.yaml")
    print(f"Metadados citados em prosa conferidos: "
          f"{metadata_checked}/{metadata_total} "
          "iguais ao Chart.yaml (nome/versão/appVersion/Kubernetes)")
    print(f"Assuntos de fail-fast citados no resumo conferidos: "
          f"{failfast_checked}/{failfast_total} "
          "iguais aos fail de validations.yaml")
    print(f"Versões de ferramenta citadas em prosa conferidas: "
          f"{tool_versions_checked}/{tool_versions_total} "
          "iguais às pinadas no helm-ci.yml (Helm/helm-unittest)")
    print(f"Alegações de CI citadas em prosa conferidas: "
          f"{ci_checked}/{ci_total} "
          "iguais ao helm-ci.yml (triggers/permissions/passos/ausências)")
    print(f"Comandos de validação local conferidos: "
          f"{local_commands_checked}/{local_commands_total} "
          "iguais ao helm-ci.yml (assinatura/redirect/--set)")
    print(f"Links relativos citados conferidos: "
          f"{links_checked}/{links_total} "
          "alvos existentes a partir da pasta do chart")
    print(f"Alegações da abertura/pré-requisitos/resíduo conferidas: "
          f"{opening_checked}/{opening_total} "
          "iguais aos templates/schema/values "
          "(apiVersions/opt-ins/resíduo)")
    print(f"Alegações de imagem/segredos/ConfigMap dos Pré-requisitos "
          f"conferidas: {prereq_checked}/{prereq_total} "
          "iguais aos templates/values "
          "(tag/segredos/existingConfigMap)")
    print(f"Alegações de estado/fontes/governança conferidas: "
          f"{state_checked}/{state_total} iguais ao ../README.md, "
          "arquivos do chart, AGENTS.md e helm-ci.yml")
    print(f"Alegações do fechamento do mapa e do bloco local "
          f"conferidas: {closing_checked}/{closing_total} iguais aos "
          "templates/suítes/scripts/CI (opt-in/hooks/comentários)")
    print(f"Contagens da introdução do mapa conferidas: "
          f"{intro_checked}/{intro_total} "
          "iguais às contagens reais (arquivos/frações/documentos)")
    for divergence in divergences:
        print(f"DIVERGE: {divergence}")
    return 1 if (missing or orphan or duplicated or divergences) else 0


if __name__ == "__main__":
    sys.exit(main())
