De: 00 (Astra — Coordenador Global)
Para: 99 (Vito — AppSec, SAST e Secret Scanning), 00 (Astra — Propriedade de package.json / package-lock.json), 94 (Tess — CI/CD)
Onda: onda-g4-pr828
Status: aberto
Prioridade: bloqueador
Bloqueador-ref: B-03
Sprint destino: Estabilização G4 / Release GHCR

## Problema
Durante o scan `trivy image` (`HIGH,CRITICAL --ignore-unfixed --exit-code 1`) executado em `2026-12-24` sobre a imagem Linux LF construída a partir da base `3177f9dcd7ffc611188fa82d6bdc0eae6f49ed90` (`agente/93-dockerfile-chown-pid1-fix` @ `347f306e987382d94dab42aa2546af37c321e37e`), comprovou-se que:
- O SO Debian 12.15 (`--pkg-types os`, 152 pacotes) possui **0 CVEs HIGH/CRITICAL** (`trivy_os_exit=0`), e as mitigações do `Dockerfile` (`npm`/`tar` global e `vite/node_modules/esbuild`) permanecem com **0 CVEs**.
- Porém, o banco de advisories do Trivy atualizado em dez/2026 reporta CVEs em pacotes de `package-lock.json` (`node-pkg`):
  - `vite@6.4.5` (`CVE-2026-140097` CRITICAL) — **já atualizado para `6.4.6` em `origin/main`** pelo commit `0abb47b3`;
  - `mysql2@3.24.3` -> `3.25.0` (`CVE-2026-139877` HIGH) e `parse5@7.3.0` -> `8.1.1` (`CVE-2026-133245` HIGH) — em andamento na PR #1330 (`agente/94-fix-main-ci-20261224`);
  - `better-auth@1.7.14` -> `1.7.16` (`CVE-2026-141323` HIGH);
  - `es-toolkit@1.50.0` -> `1.53.1` (`CVE-2026-144776` HIGH);
  - `mammoth@1.12.0` -> `1.12.3` (`CVE-2026-105219` HIGH).

## Arquivo(s) envolvido(s)
- `package.json`
- `package-lock.json`

## Evidência
- Relatório de execução `93-max-r3` (mensagens `#8` e `#10` do swarm G4) sobre `birthub360:g4-lf-candidate` (`sha256:7968ad8e37a6d8adfd6da806c294ed363d0896bb525acde219fa51943f21fa6d`).

## Alteração necessária
- Consolidar na `main` (em coordenação com a PR #1330 e aprovação de `00 — Astra` + `99 — Vito`) o bump de `better-auth` (`>=1.7.16`), `es-toolkit` (`>=1.53.1`), `mammoth` (`>=1.12.3`), `mysql2` (`>=3.25.0`) e `parse5` (`>=8.1.1`) antes de disparar `docker-publish.yml` / `production.yaml` para publicação da imagem no GHCR.

## Teste esperado
- `trivy image --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 --ignorefile .trivyignore.yaml` com `exit 0` completo (`os` + `library`) sobre a imagem construída a partir da `main` consolidada (PR de `Dockerfile` + bumps de `package-lock.json`).

## Contexto adicional
Mantido fora da branch `agente/93-dockerfile-chown-pid1-fix` para preservar propriedade exclusiva (`package.json` pertence ao Agente 00, `Dockerfile` ao Agente 93) e evitar conflito de merge com a PR #1330.
