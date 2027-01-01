terraform {
  required_version = ">= 1.9.0" # >= 1.9: validation cruzada de portas (FIX-IAC-AWS-12); >= 1.7: bloco removed (FIX-IAC-AWS-11)

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}
