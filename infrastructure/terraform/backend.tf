# Agente 91 (Terra) — Backend Terraform S3 com State Lock via DynamoDB (Onda 2)
terraform {
  required_version = ">= 1.9.0" # >= 1.9: validation cruzada de portas (FIX-IAC-AWS-12); >= 1.7: bloco removed (FIX-IAC-AWS-11)

  # FIX-IAC-AWS-66: ausencia explicita — sem role_arn/assume_role/profile/
  # endpoint(s) redirecionando o state para outra conta/servico, sem
  # workspace_key_prefix/use_lockfile mudando chave/mecanismo de lock e
  # sem cloud block; ausencia travada no contract.
  backend "s3" {
    bucket         = "birthhub360-terraform-state"
    key            = "prod/infrastructure.tfstate"
    region         = "sa-east-1"
    encrypt        = true
    dynamodb_table = "birthhub360-terraform-locks"
  }
}
