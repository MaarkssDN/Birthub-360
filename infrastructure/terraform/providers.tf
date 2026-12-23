# FIX-IAC-AWS-66: ausencia explicita — sem credencial em codigo
# (access_key/secret_key/token/profile/shared_*), sem assume_role/
# endpoints/alias e sem skip_* de validacao; autenticacao e conta sao
# do ambiente do operador, decisao DEC-004. Ausencia travada no contract.
provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project     = var.project_name
      Environment = var.environment
      ManagedBy   = "terraform"
      PEND        = "PEND-184"
    }
  }
}
