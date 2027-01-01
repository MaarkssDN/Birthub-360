De: 00 (Astra — Coordenador Global)
Para: 94 (Tess — CI/CD e Operações Git/Deploy), 93 (Max — Containers e Builds Docker)
Onda: onda-g4-pr828
Status: aberto
Prioridade: alto
Bloqueador-ref: B-04
Sprint destino: Estabilização G4 / CI Security

## Problema
O workflow agendado `Security - Trivy` (`.github/workflows/security-trivy.yml`, job `trivy-fs-scan`, run `49428764970` sobre `3177f9dcd7ffc611188fa82d6bdc0eae6f49ed90`) falhou antes mesmo de iniciar o container do Trivy. O comando `npm run security:trivy` invoca `docker compose -f docker-compose.yml -f docker-compose.postgres-local.yml -f docker-compose.opensource.yml --profile tools run --rm trivy`, que abortou na interpolação de variáveis fail-closed introduzidas na ONDA-033 (PEND-185):
`error while interpolating services.minio-init.entrypoint: required variable MINIO_ROOT_PASSWORD is missing a value: defina MINIO_ROOT_PASSWORD`

Adicionalmente, o step `Registrar resultado no Job Summary` imprime incondicionalmente `### Trivy encontrou vulnerabilidade(s) HIGH/CRITICAL` sempre que `steps.trivy.outcome != 'success'`, gerando falso diagnóstico de CVE quando a falha real foi de configuração do `docker compose`.

## Arquivo(s) envolvido(s)
- `.github/workflows/security-trivy.yml`
- `docker-compose.opensource.yml` (somente leitura ou coordenação com Agente 93 se optar por compose dedicado ao profile `tools`)

## Evidência
- GitHub Actions Run `49428764970` / Job `152148062782` (`Trivy — scan semanal de filesystem/dependências (HIGH/CRITICAL, bloqueante)`), `2026-12-15T00:24:37Z`.

## Alteração necessária
1. Agente 94 (`Tess`): no job `trivy-fs-scan` de `.github/workflows/security-trivy.yml`, executar `aquasecurity/trivy-action` diretamente (mesmo padrão já usado em `trivy-fs-pr-gate` no mesmo arquivo) OU injetar valores sintéticos efêmeros apenas para satisfazer a interpolação do parser do `docker compose` ao subir exclusivamente o serviço `trivy`, sem enfraquecer o fail-closed de `docker-compose.opensource.yml`.
2. Ajustar o step `Registrar resultado no Job Summary` para diferenciar erro de infraestrutura/execução do scanner vs. detecção real de vulnerabilidades `HIGH/CRITICAL`.

## Teste esperado
- Execução manual (`workflow_dispatch`) ou validação equivalente do job `trivy-fs-scan` concluindo a varredura Trivy do filesystem sem erro de interpolação de variáveis do `docker compose`.

## Contexto adicional
Descoberto pela auditoria independente do Agente 09 (Silas) na verificação pós-merge da PR #828 e separado do PR de `Dockerfile` em respeito à matriz de propriedade (`.github/workflows/**` pertence ao Agente 94).
