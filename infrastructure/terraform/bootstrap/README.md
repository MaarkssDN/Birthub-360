# Bootstrap do backend Terraform — runbook

Módulo separado, com **state local**, que cria (ou importa) os dois recursos
que o backend do módulo principal (`../backend.tf`) consome:

| Recurso | Nome | Para quê |
|---|---|---|
| Bucket S3 | `birthhub360-terraform-state` | State remoto do módulo principal (`key = "prod/infrastructure.tfstate"`, `encrypt = true`) |
| Tabela DynamoDB | `birthhub360-terraform-locks` | State lock (`dynamodb_table` no backend; `hash_key = "LockID"`, `PAY_PER_REQUEST`) |

Bucket com versioning `Enabled`, criptografia padrão AES256, public access
block total (4 flags) e `force_destroy = false`. Tabela com
point-in-time recovery e criptografia habilitados. Ambos com
`lifecycle { prevent_destroy = true }`.

> **DEC-004 pendente — não aplicar sem decisão de Marcelo.** Região,
> topologia e orçamento ainda não foram decididos (conta real us-east-2
> gratuita/manual × este rascunho em `sa-east-1`). Este runbook não decide
> nada disso; ele só descreve a ordem segura **quando** a decisão existir.
> Sem a decisão, não rode `plan`/`apply` contra conta real nem confirme
> e-mail de alerta de orçamento.

## Pré-requisitos

- Terraform `>= 1.9.0` (o CI fixa 1.9.8; os testes nativos com
  `mock_provider` exigem `>= 1.7`).
- Provider AWS `~> 5.0`, travado no `.terraform.lock.hcl` versionado deste
  módulo (mesma versão do módulo principal — FIX-IAC-AWS-16).
- Credenciais AWS do operador, fora do repositório, **somente** na hora da
  execução decidida. Nada de credencial em arquivo versionado.
- A variável `aws_region` (default `sa-east-1`) **precisa casar** com o
  `region` de `../backend.tf`; divergência aqui cria o backend numa região
  e aponta o módulo principal para outra. Se a DEC-004 mudar a região,
  mudam os dois juntos.

## Ordem de execução (somente após a DEC-004)

1. **Conferir o que já existe.** Se bucket e/ou tabela já tiverem sido
   criados à mão, **importar em vez de recriar** — recriar falha (nome de
   bucket é global) ou, pior, diverge do state real:

   ```sh
   cd infrastructure/terraform/bootstrap
   terraform init
   terraform import aws_s3_bucket.state birthhub360-terraform-state
   terraform import aws_dynamodb_table.locks birthhub360-terraform-locks
   ```

   Importe só o que já existir; o que não existir, o `apply` cria. Os
   recursos filhos do bucket (versioning, criptografia, public access
   block) não têm import próprio neste passo: o primeiro `plan` mostra se
   já estão como o código espera ou se serão ajustados.

2. **Planejar e ler o diff inteiro.**

   ```sh
   terraform plan
   ```

   Esperado: diff zero (tudo importado e conforme) ou só criações/ajustes
   descritos acima. Qualquer `destroy`/`replace` de bucket ou tabela é
   sinal de parar — o `prevent_destroy` deve bloquear, mas não confie só
   nele: pare e investigue antes de qualquer `apply`.

3. **Aplicar uma única vez.**

   ```sh
   terraform apply
   ```

   Este módulo não é de uso recorrente: depois do backend criado, ele só
   volta a rodar se o próprio backend precisar mudar.

4. **Conferir os outputs contra o backend do módulo principal.**

   ```sh
   terraform output
   # state_bucket = "birthhub360-terraform-state"
   # lock_table   = "birthhub360-terraform-locks"
   ```

   `state_bucket` precisa ser igual ao `bucket` de `../backend.tf` e
   `lock_table` igual ao `dynamodb_table`. Divergiu, **não** inicialize o
   módulo principal: corrija a origem da divergência primeiro.

5. **Só então inicializar o módulo principal** (`terraform init` em
   `../`), que passa a usar o backend remoto com lock.

## State local deste módulo — cuidado permanente

- O state do bootstrap é **local** de propósito: este módulo cria o
  backend, então não pode depender dele. O `terraform.tfstate` gerado aqui
  é a única fonte que liga o código ao bucket/tabela reais.
- Guarde o `terraform.tfstate` (e o `.backup`) em local seguro, com cópia
  fora da máquina de execução, e **nunca commite** — o `.gitignore` já
  cobre, mas confira com `git status` antes de qualquer commit.
- Perder esse state não apaga bucket/tabela, mas obriga a reimportar
  (passo 1) e reconciliar o diff antes de qualquer mudança. Trate a perda
  como incidente operacional, não como rotina.
- Não edite o state à mão. Correção de divergência é via `import`,
  `plan` lido por inteiro e decisão registrada.

## Proteções e limites

- `prevent_destroy = true` no bucket e na tabela: `terraform destroy`
  deste módulo falha por desenho. Remover o backend de verdade exige
  decisão explícita, remoção manual da proteção e plano próprio — fora
  deste runbook.
- `force_destroy = false` no bucket: mesmo sem `prevent_destroy`, bucket
  com versões de state não é apagado por acidente.
- Este módulo não cria usuário, credencial, orçamento nem alerta: alertas
  10/50/90% são do módulo principal (`../budgets.tf`, opt-in) e a
  confirmação de e-mail é só de Marcelo (DEC-004).
- Testes sem conta real: `terraform test` aqui roda com `mock_provider`
  (`tests/bootstrap.tftest.hcl`, `command = plan`) e o CI
  (`terraform-ci.yml`) roda fmt/validate/test dos dois módulos sem
  credencial. Prova em conta real só existe após a DEC-004.
