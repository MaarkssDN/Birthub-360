# Spec de consolidação Infisical — secret-zero

> Item 10/15 da fila de 15 itens · MSG-20261214-0010 · Agente 98 SAFIRA
> Base: `main` @ `604368e5cab577d5831b2ed565a35be1f0af9072` · Data: 14/12/2026
> Custódia: Marcelo + Safira 98. Custo: R$ 0,00 — desenho apenas, nenhum recurso
> real, nenhuma conta criada, nenhuma chamada a serviço pago.
>
> Complementa `SECRETS_MANAGER_MIGRATION.md` (sync Infisical → Render), que não
> cobre secret-zero, backup/restore, custódia nem break-glass. Inventário de nomes
> em `INVENTARIO_FONTES_SEGREDO.md`; backup/restore sintético em
> `runbooks/INFISICAL_BACKUP_RESTORE_SINTETICO.md`.

## 1. Fonte única

- **Infisical self-hosted** (o serviço já existe em `docker-compose.services.yml`
  e `docker-compose.postgres-local.yml`) é a fonte única de segredos da plataforma.
- `.env` local vira **artefato gerado** a partir do Infisical, nunca editado à mão.
  O `.env.example` continua sendo só o catálogo de nomes (sem valores).
- GitHub Actions recebe apenas o mínimo necessário, via sync a partir da fonte,
  sem duplicar custódia em dois lugares. A duplicidade atual de `SONAR_HOST_URL`
  (secret e var) deve ser saneada nessa consolidação.
- Nenhum segredo vive em repositório, chat ou documento — só nomes e metadados.

## 2. Secret-zero (bootstrap)

O problema: o Infisical precisa de segredos próprios para subir
(`INFISICAL_ENCRYPTION_KEY` e `INFISICAL_AUTH_SECRET`, nomes já presentes no
`.env.example`). Esses dois são o **secret-zero**: quem os tem, abre o cofre.

Regras:

1. O secret-zero **nunca** vive em repositório, chat, documento ou `.env.example`
   com valor. Nos arquivos versionados, só os nomes, com placeholder vazio.
2. **Custódia dividida Marcelo + Safira:** o valor fica no cofre pessoal do
   Marcelo; a Safira mantém apenas o registro de custódia (nomes, data de criação,
   data da última rotação, quem acessou) — sem valores.
3. **Injeção manual na subida** do serviço Infisical pelo operador (Marcelo ou
   pessoa autorizada por ele), fora de qualquer automação que grave o valor em
   disco versionado ou log.
4. **Rotação do secret-zero** é operação **G7** do Marcelo, com janela planejada,
   backup sintético validado antes (ver runbook) e rollback definido. Nunca é
   tarefa automática nem de agente sem decisão expressa.
5. Perda do secret-zero = perda do cofre. Por isso o backup/restore precisa ser
   ensaiado com dados sintéticos antes de qualquer uso real.

## 3. Ambientes e projetos

- **Um projeto por ambiente:** desenvolvimento sintético, CI e produção-futura
  são projetos separados, sem reaproveitar segredo entre ambientes.
- **Pastas por serviço** dentro de cada projeto (por exemplo: api, workers, voz,
  integrações), espelhando os donos de cada nome do inventário.
- **Identidade de máquina por serviço**, com escopo mínimo (só a pasta do serviço,
  só leitura quando possível) e expiração definida. Token de máquina é segredo
  como outro qualquer: nome inventariado, valor fora do repositório, rotação na
  política vigente (`SECRET_ROTATION_POLICY.md`).
- Ambiente de desenvolvimento usa **somente valores sintéticos**. Valor real só
  existe no projeto de produção-futura, quando e se o Marcelo decidir ativar (G7).

## 4. BYOK de cliente

Segredo de cliente (BYOK — o cliente cadastra as próprias chaves de API) **não**
entra no Infisical da plataforma:

- A custódia é do cliente; a plataforma guarda apenas referência cifrada no banco
  de dados, conforme o desenho de credenciais já existente.
- Hoje o BYOK não está documentado como fonte de segredo neste repositório
  (lacuna do inventário). Documentar esse fluxo é pré-requisito antes de qualquer
  migração — sem misturar segredo de cliente com segredo da plataforma.

## 5. Runbook operacional (resumo)

Procedimentos detalhados de rotação por segredo já existem em `runbooks/`
(`ROTATE_BETTER_AUTH_SECRET.md`, `ROTATE_CREDENTIALS_ENCRYPTION_KEY.md` etc.) e
continuam valendo. Esta spec adiciona o nível da fonte única:

- **Provisionar nome novo:** criar no projeto/pasta do ambiente, registrar o nome
  no inventário e no `.env.example` (sem valor), conceder acesso só à identidade
  de máquina do serviço dono.
- **Rotacionar:** seguir o runbook do segredo; atualizar a fonte, reiniciar ou
  reconectar os consumidores, validar, e só então revogar o valor antigo.
- **Revogar:** remover o acesso da identidade de máquina e apagar o nome do
  projeto; registrar data e motivo no registro de custódia (sem valores).
- **Incidente/vazamento:** revogar → rotacionar → auditar acessos → registrar o
  incidente. Se o vazamento envolver o secret-zero, tratar como comprometimento
  do cofre inteiro e escalar ao Marcelo imediatamente (G7).
- **Break-glass:** acesso emergencial do Marcelo ao cofre, com registro posterior
  obrigatório (data, hora, motivo, o que foi acessado — só nomes). Break-glass não
  é rotina: uso repetido indica falha de processo a corrigir.

## 6. Decisões G7 do Marcelo (fora desta missão)

Nada abaixo foi executado ou autorizado por esta spec:

- Ativar o Infisical de verdade como fonte única em qualquer ambiente.
- Migrar qualquer segredo real para dentro dele.
- Confirmar se os nomes com valor presente nos arquivos `.example` são sintéticos
  e rotacionar os que não forem (achado 1 do inventário).
- Restore real de backup, rotação do secret-zero, qualquer custo acima de R$ 0,00.

## 7. Critérios de aceite desta spec

- Inventário de nomes publicado e coerente com a varredura (contagens conferidas).
- Nenhum valor de segredo em nenhum documento desta entrega.
- Secret-zero, custódia, ambientes, BYOK, runbook e break-glass descritos sem
  prometer capacidade que ainda não existe: isto é desenho, não ativação.

## Revalidação MEFESTO 18/12/2026 (main viva `6bac264e…`)

Spec conferida contra a main viva: Infisical segue presente só como
serviço/nomes, sem ativação; `SECRETS_MANAGER_MIGRATION.md` segue com
103 linhas e sem cobrir secret-zero/backup/custódia. Ativação, migração
e rotação reais continuam decisão G7 de Marcelo. A classificação por
tiers de custódia (Tier 0–3) e a decisão de Marcelo de 12/12/2026 sobre
custódia Tier 0 e poda Tier 3 vivem no #917
(`98-infisical-inventario-spec.md`, conteúdo único preservado lá) e
complementam esta spec sem duplicá-la.
