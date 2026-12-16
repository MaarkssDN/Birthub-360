import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Agente 90 (Hélio) & Agente 91 (Terra) - Infra DR Runbook & Terraform State Lock', () => {
  it('backend.tf deve configurar backend S3 com encrypt = true e dynamodb_table para state lock', () => {
    const tfPath = path.resolve(process.cwd(), 'infrastructure/terraform/backend.tf');
    expect(fs.existsSync(tfPath)).toBe(true);
    const content = fs.readFileSync(tfPath, 'utf8');
    expect(content).toContain('backend "s3"');
    expect(content).toContain('encrypt        = true');
    expect(content).toContain('dynamodb_table = "birthhub360-terraform-locks"');
  });

  it('budgets.tf deve codificar alertas 10/50/90% de forma opt-in (sem inventar limite/e-mail)', () => {
    const tfPath = path.resolve(process.cwd(), 'infrastructure/terraform/budgets.tf');
    expect(fs.existsSync(tfPath)).toBe(true);
    const content = fs.readFileSync(tfPath, 'utf8');
    expect(content).toContain('resource "aws_budgets_budget" "monthly"');
    expect(content).toContain('budget_enabled = var.budget_limit_amount != "" && var.alarm_email != ""');
    for (const threshold of [10, 50, 90]) {
      expect(content).toContain(`threshold                  = ${threshold}`);
    }
    expect(content).toContain('subscriber_email_addresses = [var.alarm_email]');
  });

  it('variables.tf deve rejeitar SSH público e validar e-mail/retenções', () => {
    const tfPath = path.resolve(process.cwd(), 'infrastructure/terraform/variables.tf');
    const content = fs.readFileSync(tfPath, 'utf8');
    expect(content).toContain('var.allowed_ssh_cidr != "0.0.0.0/0"');
    expect(content).toContain('variable "budget_limit_amount"');
    expect(content).toContain('alarm_email deve ser vazio ou um e-mail válido.');
  });

  it('README deve declarar a divergência DEC-004 us-east-2 × IaC sa-east-1 não aplicado', () => {
    const readmePath = path.resolve(process.cwd(), 'infrastructure/terraform/README.md');
    const content = fs.readFileSync(readmePath, 'utf8');
    expect(content).toContain('Verdade de estado — DEC-004');
    expect(content).toContain('us-east-2, plano gratuito/créditos');
    expect(content).toContain('não** descreve, importa nem substitui');
  });

  it('network.tf deve ter VPC Flow Logs opt-in (sem custo por default)', () => {
    const net = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/network.tf'), 'utf8');
    const vars = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/variables.tf'), 'utf8');
    expect(net).toContain('resource "aws_flow_log" "main"');
    expect(net).toContain('count = var.vpc_flow_logs_enabled ? 1 : 0');
    expect(net).toContain('traffic_type         = "ALL"');
    expect(vars).toContain('variable "vpc_flow_logs_enabled"');
  });

  it('app-metrics.tf deve restringir prometheus.yaml (token) a root', () => {
    const content = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/app-metrics.tf'), 'utf8');
    expect(content).toContain('chmod 600 "$AGENT_ETC/prometheus.yaml"');
    expect(content).toContain('unset TOKEN');
  });

  it('RUNBOOK_RDS_FAILOVER.md deve existir com procedimento de simulação de failover RDS', () => {
    const runbookPath = path.resolve(process.cwd(), 'docs/ops/RUNBOOK_RDS_FAILOVER.md');
    expect(fs.existsSync(runbookPath)).toBe(true);
    const content = fs.readFileSync(runbookPath, 'utf8');
    expect(content).toContain('reboot-db-instance');
    expect(content).toContain('--force-failover');
  });
});
