import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// FIX-IAC-AWS-27: extrai o bloco de um recurso contando chaves, para o
// contract afirmar ausência de sub-bloco (ingress/egress/route) dentro
// dele — conferir só a existência do recurso deixava regra/rota nova
// passar despercebida. Strings com ${...} têm chaves balanceadas.
function resourceBlock(content: string, type: string, name: string): string {
  const start = content.indexOf(`resource "${type}" "${name}" {`);
  expect(start).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = content.indexOf('{', start); i < content.length; i += 1) {
    if (content[i] === '{') depth += 1;
    if (content[i] === '}') {
      depth -= 1;
      if (depth === 0) return content.slice(start, i + 1);
    }
  }
  throw new Error(`bloco ${type}.${name} sem fechamento`);
}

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

  it('app-metrics.tf deve manter o token fora do state (FIX-IAC-AWS-11)', () => {
    const appMetrics = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/app-metrics.tf'), 'utf8');
    const vars = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/variables.tf'), 'utf8');
    const backend = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/backend.tf'), 'utf8');
    const versions = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/versions.tf'), 'utf8');
    // Nenhum valor de token por variável, recurso ou data source.
    expect(vars).not.toContain('variable "app_metrics_operator_token"');
    expect(appMetrics).not.toContain('resource "aws_ssm_parameter"');
    expect(appMetrics).not.toContain('data "aws_ssm_parameter"');
    expect(appMetrics).toContain('metrics_enabled          = var.app_metrics_enabled');
    // Parâmetro pré-existente referenciado só por nome/ARN construído.
    expect(appMetrics).toContain('metrics_token_param_name = "${local.name}/app-metrics/operator-token"');
    expect(appMetrics).toContain(':parameter/${local.metrics_token_param_name}');
    expect(appMetrics).toContain('resources = [local.metrics_token_param_arn]');
    // Migração de state sem destruir o parâmetro existente.
    expect(appMetrics).toContain('removed {');
    expect(appMetrics).toContain('from = aws_ssm_parameter.app_metrics_token');
    expect(appMetrics).toContain('destroy = false');
    expect(backend).toContain('required_version = ">= 1.9.0"');
    expect(versions).toContain('required_version = ">= 1.9.0"');
  });

  it('compute/network/observability devem codificar proteções opt-in e SG default restrito', () => {
    const compute = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/compute.tf'), 'utf8');
    const network = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/network.tf'), 'utf8');
    const obs = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/observability.tf'), 'utf8');
    expect(compute).toContain('disable_api_termination = var.ec2_termination_protection');
    expect(compute).toContain('monitoring              = var.ec2_detailed_monitoring');
    expect(network).toContain('resource "aws_default_security_group" "default"');
    // FIX-IAC-AWS-27: SG default restrito de verdade — bloco sem nenhuma
    // regra inline (ingress/egress Optional+Computed não é assertável
    // em plano mock; aqui a ausência é conferida no bloco do recurso).
    const defaultSg = resourceBlock(network, 'aws_default_security_group', 'default');
    expect(defaultSg).toContain('vpc_id = aws_vpc.main.id');
    expect(defaultSg).not.toMatch(/^\s*(ingress|egress)\s*\{/m);
    // FIX-IAC-AWS-64: route table privada sem rota alguma — route e
    // Optional+Computed e sem rota no config o conjunto e desconhecido
    // em plano mock; ausencia conferida no bloco (padrao FIX-IAC-AWS-27).
    // Rota para NAT (custo) ou peering e decisao separada.
    const privateRt = resourceBlock(network, 'aws_route_table', 'private');
    expect(privateRt).toContain('propagating_vgws = []');
    expect(privateRt).not.toMatch(/^\s*route\s*\{/m);
    expect(obs).toContain('kms_master_key_id = "alias/aws/sns"');
    // FIX-IAC-AWS-65: atributos Optional+Computed e blocos timeouts nao
    // sao assertaveis como null em plano mock (FIX-IAC-AWS-63/64); a
    // ausencia no config e conferida aqui em todos os .tf dos dois
    // modulos. name_prefix mudaria a identidade/nome dos recursos,
    // placement_group/host_id/host_resource_group_arn colocariam a EC2
    // em grupo/host dedicado (custo), acceleration_status/request_payer
    // mudariam transferencia/cobranca dos buckets, read/write_capacity
    // tiraria a tabela de locks do on-demand e timeouts customizado
    // mudaria o comportamento operacional de apply/destroy — tudo
    // decisao separada. Comentarios nao contam: so atribuicao/bloco.
    const tfDir = path.resolve(process.cwd(), 'infrastructure/terraform');
    const tfFiles = [
      ...fs.readdirSync(tfDir).filter((f) => f.endsWith('.tf')).map((f) => path.join(tfDir, f)),
      path.join(tfDir, 'bootstrap/main.tf'),
    ];
    expect(tfFiles.length).toBeGreaterThan(10);
    for (const file of tfFiles) {
      const content = fs.readFileSync(file, 'utf8');
      for (const attr of [
        'name_prefix',
        'placement_group',
        'placement_partition_number',
        'host_id',
        'host_resource_group_arn',
        'acceleration_status',
        'request_payer',
        'read_capacity',
        'write_capacity',
      ]) {
        expect(content, `${path.basename(file)}: ${attr}`).not.toMatch(
          new RegExp(`^\\s*${attr}\\s*=`, 'm'),
        );
      }
      expect(content, `${path.basename(file)}: timeouts`).not.toMatch(/^\s*timeouts\s*\{/m);
    }
    // FIX-IAC-AWS-66: autenticacao/redirecionamento do provider e do
    // backend nao eram travados — credencial em codigo
    // (access_key/secret_key/token/profile/shared_*), assume_role ou
    // endpoints apontando para outra conta/servico, skip_* desligando
    // validacao, alias de segundo provider, role_arn/endpoint no
    // backend redirecionando o state e workspace_key_prefix/use_lockfile
    // mudando chave/mecanismo de lock passariam despercebidos. Conta e
    // autenticacao sao do ambiente do operador (DEC-004). Escopo: os
    // arquivos com bloco provider/backend dos dois modulos.
    for (const rel of ['providers.tf', 'backend.tf', 'bootstrap/main.tf']) {
      const content = fs.readFileSync(path.join(tfDir, rel), 'utf8');
      for (const attr of [
        'access_key',
        'secret_key',
        'token',
        'profile',
        'shared_config_files',
        'shared_credentials_file',
        'shared_credentials_files',
        'skip_credentials_validation',
        'skip_metadata_api_check',
        'skip_region_validation',
        'skip_requesting_account_id',
        's3_use_path_style',
        'max_retries',
        'retry_mode',
        'allowed_account_ids',
        'forbidden_account_ids',
        'alias',
        'role_arn',
        'external_id',
        'session_name',
        'sts_region',
        'workspace_key_prefix',
        'use_lockfile',
        'acl',
      ]) {
        expect(content, `${rel}: ${attr}`).not.toMatch(new RegExp(`^\\s*${attr}\\s*=`, 'm'));
      }
      for (const block of ['assume_role', 'assume_role_with_web_identity', 'endpoints', 'ignore_tags', 'cloud']) {
        expect(content, `${rel}: ${block}`).not.toMatch(new RegExp(`^\\s*${block}\\s*\\{`, 'm'));
      }
    }
    // FIX-IAC-AWS-67: inventario exato de blocos resource/data dos dois
    // modulos. As frentes anteriores travaram defaults/ausencias dos
    // recursos existentes, mas um recurso NOVO (NAT gateway, RDS,
    // Lambda, IAM user/access_key, EIP extra — custo ou credencial)
    // ou um data source novo (external/http/local_file executando ou
    // lendo fora da AWS) passaria sem nenhum teste reprovar: so
    // apareceria num plan, que ninguem roda (NO-GO/DEC-004). Idem
    // module (fonte externa), provisioner/connection (codigo no
    // apply) e import/moved/check (mexem no state). O unico removed
    // e o do token de app-metrics (FIX-IAC-AWS-11). Recurso novo e
    // decisao separada: entra aqui junto, de proposito.
    const inventory = (files: string[]) =>
      files
        .flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/^(resource|data) "([^"]+)" "([^"]+)"/gm)])
        .map((m) => `${m[1]}.${m[2]}.${m[3]}`)
        .sort();
    const mainTf = tfFiles.filter((f) => !f.includes('bootstrap'));
    expect(inventory(mainTf)).toEqual([
      'data.aws_ami.al2023',
      'data.aws_availability_zones.available',
      'data.aws_caller_identity.current',
      'data.aws_iam_policy_document.app_metrics_token_read',
      'data.aws_iam_policy_document.ec2_assume',
      'data.aws_iam_policy_document.vpc_flow_logs_assume',
      'data.aws_iam_policy_document.vpc_flow_logs_write',
      'data.aws_kms_alias.ssm',
      'data.aws_partition.current',
      'resource.aws_backup_plan.daily',
      'resource.aws_backup_selection.ec2',
      'resource.aws_backup_vault.main',
      'resource.aws_budgets_budget.monthly',
      'resource.aws_cloudwatch_log_group.vpc_flow_logs',
      'resource.aws_cloudwatch_metric_alarm.app_db_pool_saturated',
      'resource.aws_cloudwatch_metric_alarm.app_redis_down',
      'resource.aws_cloudwatch_metric_alarm.app_worker_down',
      'resource.aws_cloudwatch_metric_alarm.cpu_high',
      'resource.aws_cloudwatch_metric_alarm.instance_status',
      'resource.aws_default_security_group.default',
      'resource.aws_eip.app',
      'resource.aws_eip_association.app',
      'resource.aws_flow_log.main',
      'resource.aws_iam_instance_profile.app',
      'resource.aws_iam_role.app',
      'resource.aws_iam_role.backup',
      'resource.aws_iam_role.vpc_flow_logs',
      'resource.aws_iam_role_policy.app_metrics_token_read',
      'resource.aws_iam_role_policy.vpc_flow_logs_write',
      'resource.aws_iam_role_policy_attachment.app_cw_agent',
      'resource.aws_iam_role_policy_attachment.app_ssm',
      'resource.aws_iam_role_policy_attachment.backup',
      'resource.aws_iam_role_policy_attachment.backup_restores',
      'resource.aws_instance.app',
      'resource.aws_internet_gateway.main',
      'resource.aws_route_table.private',
      'resource.aws_route_table.public',
      'resource.aws_route_table_association.private',
      'resource.aws_route_table_association.public',
      'resource.aws_s3_bucket.backups',
      'resource.aws_s3_bucket_lifecycle_configuration.backups',
      'resource.aws_s3_bucket_public_access_block.backups',
      'resource.aws_s3_bucket_server_side_encryption_configuration.backups',
      'resource.aws_s3_bucket_versioning.backups',
      'resource.aws_security_group.app',
      'resource.aws_sns_topic.alarms',
      'resource.aws_sns_topic_subscription.email',
      'resource.aws_ssm_association.app_metrics_agent',
      'resource.aws_ssm_document.app_metrics_agent',
      'resource.aws_subnet.private',
      'resource.aws_subnet.public',
      'resource.aws_vpc.main',
    ]);
    expect(inventory([path.join(tfDir, 'bootstrap/main.tf')])).toEqual([
      'resource.aws_dynamodb_table.locks',
      'resource.aws_s3_bucket.state',
      'resource.aws_s3_bucket_public_access_block.state',
      'resource.aws_s3_bucket_server_side_encryption_configuration.state',
      'resource.aws_s3_bucket_versioning.state',
    ]);
    for (const file of tfFiles) {
      const content = fs.readFileSync(file, 'utf8');
      for (const block of ['module', 'import', 'moved', 'check', 'provisioner', 'connection']) {
        expect(content, `${path.basename(file)}: ${block}`).not.toMatch(
          new RegExp(`^\\s*${block}\\s+("([^"]+)"\\s+)?\\{`, 'm'),
        );
      }
    }
    const removedCount = tfFiles.reduce(
      (n, f) => n + (fs.readFileSync(f, 'utf8').match(/^removed\s*\{/gm)?.length ?? 0),
      0,
    );
    expect(removedCount).toBe(1);
    // FIX-IAC-AWS-68: o inventario da FIX-IAC-AWS-67 so le *.tf, mas o
    // Terraform tambem carrega config JSON (*.tf.json), arquivos de
    // override (override.tf/_override.tf[.json], que mesclam atributos
    // em recurso existente sem bloco novo) e valores auto-carregados
    // (terraform.tfvars[.json] e *.auto.tfvars[.json], que ligam
    // opt-in/mudam default sem tocar em .tf). O .gitignore cobre
    // override e *.tfvars, mas nao *.tf.json nem *.tfvars.json — um
    // arquivo desses versionado escaparia de todas as travas textuais
    // e so apareceria num plan que ninguem roda (NO-GO/DEC-004).
    // Inventario exato dos arquivos de config/valores dos dois
    // modulos: arquivo novo entra aqui junto, de proposito.
    const configFiles = (dir: string) =>
      fs
        .readdirSync(dir)
        .filter((f) => /\.(tf|tf\.json|tfvars|tfvars\.json)$/.test(f) || f === 'terraform.tfvars.example')
        .sort();
    expect(configFiles(tfDir)).toEqual([
      'app-metrics.tf',
      'backend.tf',
      'backup.tf',
      'budgets.tf',
      'compute.tf',
      'network.tf',
      'observability.tf',
      'outputs.tf',
      'providers.tf',
      'storage.tf',
      'terraform.tfvars.example',
      'variables.tf',
      'versions.tf',
    ]);
    expect(configFiles(path.join(tfDir, 'bootstrap'))).toEqual(['main.tf']);
    // FIX-IAC-AWS-69: fecha a lacuna declarada na FIX-IAC-AWS-68 — o
    // .gitignore nao cobria *.tf.json nem *.tfvars.json, entao um
    // arquivo desses criado localmente (config JSON ou valores com
    // segredo) podia ser versionado por engano e so apareceria num
    // plan que ninguem roda. Padroes travados aqui, com a negacao do
    // example preservada depois deles.
    const gitignoreLines = fs
      .readFileSync(path.resolve(process.cwd(), '.gitignore'), 'utf8')
      .split('\n')
      .map((l) => l.trim());
    for (const pattern of ['*.tfvars', '*.tfvars.json', '*.tf.json']) {
      expect(gitignoreLines).toContain(pattern);
    }
    expect(gitignoreLines.indexOf('!*.tfvars.example')).toBeGreaterThan(
      gitignoreLines.indexOf('*.tfvars.json'),
    );
    // FIX-IAC-AWS-70: os demais artefatos locais do Terraform nao
    // tinham trava nenhuma. O plano binario (*.tfplan) nem estava no
    // .gitignore: carrega valores sensiveis do plan e pode ser
    // aplicado depois, entao versionado por engano vazava e ainda
    // virava veiculo de apply fora do fluxo (NO-GO/DEC-004). State,
    // crash log, override e CLI config (.terraformrc/terraform.rc,
    // que pode carregar credentials e provider_installation
    // redirecionando o provider) estavam no .gitignore, mas remover
    // um padrao passava despercebido, e CLI config/plan presente no
    // checkout (force-add) nao reprovava em nada. Padroes travados
    // aqui e ausencia de CLI config/plan na raiz e nos dois modulos.
    // State local do bootstrap nao entra na ausencia: e o runbook
    // (state local), protegido pelo padrao travado acima.
    // FIX-IAC-AWS-71: fecha a lacuna declarada na FIX-IAC-AWS-70 —
    // plano salvo com nome convencional fora de *.tfplan (tfplan,
    // plan.out, os -out= mais comuns) nao era ignorado nem reprovava
    // presente no checkout: mesmo vazamento/veiculo de apply do
    // *.tfplan. Padroes exatos (sem *.out generico, que esconderia
    // artefato legitimo de outra ferramenta) travados aqui e na
    // ausencia abaixo.
    // FIX-IAC-AWS-72: a CLI config da FIX-IAC-AWS-70 travou
    // .terraformrc/terraform.rc, mas o diretorio de config do CLI
    // (.terraform.d/, onde o `terraform login` grava
    // credentials.tfrc.json com token de registry e onde fica o
    // plugin-cache) nao estava no .gitignore nem reprovava presente
    // no checkout: copiado/redirecionado para dentro do repo (HOME
    // ou TF_CLI_CONFIG_FILE apontando para ca), o token podia ser
    // versionado por engano. Padroes travados aqui e ausencia do
    // diretorio/arquivo de credencial na raiz e nos dois modulos.
    // FIX-IAC-AWS-73: config parcial de backend (-backend-config=
    // backend.hcl / *.backend.hcl, que carrega bucket/key/region/
    // role_arn e redireciona o state — DEC-004) e o JSON do plano
    // salvo (terraform show -json tfplan > tfplan.json, com os
    // mesmos valores sensiveis do plano binario) nao estavam no
    // .gitignore nem reprovavam presentes no checkout. Padroes
    // exatos travados aqui e ausencia na raiz e nos dois modulos.
    // FIX-IAC-AWS-74: as credenciais do operador AWS (DEC-004) nao
    // tinham trava nenhuma — o diretorio ~/.aws/ (credentials com
    // access key/secret/session token, config e cache SSO) nao
    // estava no .gitignore nem reprovava presente no checkout:
    // copiado/redirecionado para dentro do repo (HOME ou
    // AWS_SHARED_CREDENTIALS_FILE/AWS_CONFIG_FILE apontando para
    // ca), a chave da conta podia ser versionada por engano, mesmo
    // risco do credentials.tfrc.json da FIX-IAC-AWS-72. Padrao
    // travado aqui e ausencia do diretorio na raiz e nos dois
    // modulos.
    // FIX-IAC-AWS-75: o kubeconfig do operador tambem nao tinha
    // trava nenhuma — o diretorio ~/.kube/ (config com token e
    // certificado/chave de cliente do cluster, cache de discovery)
    // e os nomes convencionais kubeconfig/*.kubeconfig (KUBECONFIG
    // apontando para dentro do repo, ex.: exportado pelo provedor)
    // nao estavam no .gitignore nem reprovavam presentes no
    // checkout: copiado/redirecionado para ca, a credencial do
    // cluster podia ser versionada por engano, mesmo risco do
    // .aws/ da FIX-IAC-AWS-74. Padroes travados aqui e ausencia do
    // diretorio/arquivos na raiz e nos dois modulos.
    // FIX-IAC-AWS-76: a config do Docker do operador tambem nao
    // tinha trava nenhuma — o diretorio ~/.docker/ (config.json
    // com auth de registry, ex.: token ECR do `docker login`, e
    // credHelpers) nao estava no .gitignore nem reprovava presente
    // no checkout: copiado/redirecionado para dentro do repo (HOME
    // ou DOCKER_CONFIG apontando para ca), a credencial do
    // registry podia ser versionada por engano, mesmo risco do
    // .kube/ da FIX-IAC-AWS-75. Padrao travado aqui e ausencia do
    // diretorio na raiz e nos dois modulos. Dockerfile e
    // .dockerignore nao sao afetados (padrao e so o diretorio).
    // FIX-IAC-AWS-77: as chaves SSH do operador tambem nao tinham
    // trava nenhuma — o diretorio ~/.ssh/ (chave privada de acesso
    // a instancia EC2, DEC-004, e known_hosts/config) e os nomes
    // convencionais de chave privada (id_rsa/id_ed25519/id_ecdsa/
    // id_dsa, ex.: .pem baixado da AWS renomeado ou chave gerada
    // na pasta do modulo) nao estavam no .gitignore nem reprovavam
    // presentes no checkout: copiados/redirecionados para dentro do
    // repo (HOME apontando para ca), a chave privada podia ser
    // versionada por engano, mesmo risco do .docker/ da
    // FIX-IAC-AWS-76. Padroes exatos (sem *.pem/*.key genericos,
    // que esconderiam certificado/fixture legitimo) travados aqui
    // e ausencia do diretorio/arquivos na raiz e nos dois modulos.
    // FIX-IAC-AWS-78: as credenciais Git/GPG do operador tambem
    // nao tinham trava nenhuma — o diretorio ~/.gnupg/ (chave
    // privada de assinatura de commit/tag e trustdb), o ~/.netrc
    // (machine/login/password, ex.: token de registry Git/HTTPS)
    // e o ~/.git-credentials (credential store em texto claro com
    // token do remote) nao estavam no .gitignore nem reprovavam
    // presentes no checkout: copiados/redirecionados para dentro
    // do repo (HOME ou GNUPGHOME/NETRC apontando para ca), a
    // credencial podia ser versionada por engano, mesmo risco do
    // .ssh/ da FIX-IAC-AWS-77. Padroes exatos travados aqui e
    // ausencia do diretorio/arquivos na raiz e nos dois modulos.
    // .npmrc versionado de proposito nao entra (config do projeto,
    // sem token).
    // FIX-IAC-AWS-79: as credenciais de CLI forge/nuvem do
    // operador tambem nao tinham trava nenhuma — ~/.config/gh/
    // (hosts.yml com oauth_token do GitHub CLI),
    // ~/.config/gcloud/ (application_default_credentials.json e
    // access_tokens.db) e ~/.azure/ (accessTokens.json e perfil
    // do Azure CLI) nao estavam no .gitignore nem reprovavam
    // presentes no checkout: copiados/redirecionados para dentro
    // do repo (HOME ou GH_CONFIG_DIR/CLOUDSDK_CONFIG/
    // AZURE_CONFIG_DIR apontando para ca), o token podia ser
    // versionado por engano, mesmo risco das credenciais Git/GPG
    // da FIX-IAC-AWS-78. Padroes exatos travados aqui e ausencia
    // dos diretorios na raiz e nos dois modulos (.config/ em si
    // nao entra: pode guardar config legitima do projeto).
    // FIX-IAC-AWS-80: a config do Helm do operador tambem nao
    // tinha trava nenhuma — ~/.config/helm/ (registry/config.json
    // com auth do `helm registry login` e repositories.yaml, que
    // pode guardar username/password de repositorio privado) nao
    // estava no .gitignore nem reprovava presente no checkout:
    // copiada/redirecionada para dentro do repo (HOME ou
    // HELM_CONFIG_HOME apontando para ca), a credencial do
    // registry/chart podia ser versionada por engano, mesmo risco
    // das credenciais de CLI forge/nuvem da FIX-IAC-AWS-79 — e o
    // repo tem charts/ que o operador instala com esse Helm.
    // Padrao exato travado aqui e ausencia do diretorio aninhado
    // na raiz e nos dois modulos.
    // FIX-IAC-AWS-81: as credenciais de cofre do operador tambem
    // nao tinham trava nenhuma — o ~/.vault-token (token do
    // `vault login`), o ~/.doppler/ (.doppler.yaml com token do
    // Doppler CLI) e o ~/.infisical/ (config/token do Infisical
    // CLI, cofre do runbook de segredos) nao estavam no
    // .gitignore nem reprovavam presentes no checkout: copiados/
    // redirecionados para dentro do repo (HOME apontando para
    // ca), o token do cofre podia ser versionado por engano,
    // mesmo risco da config do Helm da FIX-IAC-AWS-80. Padroes
    // exatos travados aqui e ausencia do arquivo/diretorios na
    // raiz e nos dois modulos.
    // FIX-IAC-AWS-82: as credenciais do Pulumi do operador
    // tambem nao tinham trava nenhuma — o ~/.pulumi/
    // (credentials.json com access token do Pulumi Cloud/
    // backend e config do CLI) nao estava no .gitignore nem
    // reprovava presente no checkout: copiado/redirecionado
    // para dentro do repo (HOME ou PULUMI_HOME apontando para
    // ca), o token de IaC podia ser versionado por engano,
    // mesmo risco das credenciais de cofre da FIX-IAC-AWS-81.
    // Padrao exato travado aqui e ausencia do diretorio na
    // raiz e nos dois modulos.
    // FIX-IAC-AWS-83: a config do Argo CD do operador tambem nao
    // tinha trava nenhuma — ~/.config/argocd/ (config com o
    // auth-token do `argocd login`) nao estava no .gitignore nem
    // reprovava presente no checkout: copiada/redirecionada para
    // dentro do repo (HOME ou XDG_CONFIG_HOME apontando para
    // ca), o token de acesso ao Argo CD podia ser versionado por
    // engano, mesmo risco da config do Helm da FIX-IAC-AWS-80 —
    // e o ADR-011 mantem o Argo CD como caminho de deploy do
    // chart. Padrao exato travado aqui e ausencia do diretorio
    // aninhado na raiz e nos dois modulos.
    // FIX-IAC-AWS-84: a chave age do SOPS do operador tambem nao
    // tinha trava nenhuma — ~/.config/sops/ (age/keys.txt com a
    // chave privada que descriptografa os segredos SOPS) nao
    // estava no .gitignore nem reprovava presente no checkout:
    // copiada/redirecionada para dentro do repo (HOME,
    // XDG_CONFIG_HOME ou SOPS_AGE_KEY_FILE apontando para ca), a
    // chave privada podia ser versionada por engano, mesmo risco
    // das credenciais de cofre da FIX-IAC-AWS-81. Padrao exato
    // travado aqui e ausencia do diretorio aninhado na raiz e
    // nos dois modulos. .sops.yaml nao entra: e config do
    // projeto (regras/chaves publicas), versionada de proposito.
    // FIX-IAC-AWS-85: a config de containers do operador tambem
    // nao tinha trava nenhuma — ~/.config/containers/ (auth.json
    // com auth de registry/ECR do `podman login`/`buildah login`,
    // equivalente ao .docker/ da FIX-IAC-AWS-76) nao estava no
    // .gitignore nem reprovava presente no checkout:
    // copiada/redirecionada para dentro do repo (HOME,
    // XDG_CONFIG_HOME ou REGISTRY_AUTH_FILE apontando para ca), a
    // credencial de registry podia ser versionada por engano.
    // Padrao exato travado aqui e ausencia do diretorio aninhado
    // na raiz e nos dois modulos.
    // FIX-IAC-AWS-86: o configstore do operador tambem nao tinha
    // trava nenhuma — ~/.config/configstore/ (firebase-tools.json
    // com refresh token do `firebase login` e demais CLIs que
    // guardam credencial via configstore) nao estava no
    // .gitignore nem reprovava presente no checkout:
    // copiado/redirecionado para dentro do repo (HOME ou
    // XDG_CONFIG_HOME apontando para ca), o refresh token podia
    // ser versionado por engano. Padrao exato travado aqui e
    // ausencia do diretorio aninhado na raiz e nos dois modulos.
    // FIX-IAC-AWS-87: a credencial Git no local XDG do operador
    // tambem nao tinha trava nenhuma — ~/.config/git/credentials
    // (arquivo do credential helper `store` quando o HOME/XDG
    // aponta para ca, com token do remote em texto claro) nao
    // estava no .gitignore nem reprovava presente no checkout:
    // a FIX-IAC-AWS-78 cobriu ~/.git-credentials, nao este
    // caminho. Padrao exato travado aqui e ausencia do arquivo
    // aninhado na raiz e nos dois modulos. .config/git/config
    // nao entra: pode guardar config legitima do operador/projeto.
    // FIX-IAC-AWS-88: as credenciais OCI do operador tambem nao
    // tinham trava nenhuma — ~/.oci/ (config com tenancy/user/
    // fingerprint e a chave privada oci_api_key.pem da OCI CLI,
    // nuvem do deploy OCI do repo) nao estava no .gitignore nem
    // reprovava presente no checkout: copiado/redirecionado para
    // dentro do repo (HOME ou OCI_CLI_CONFIG_FILE apontando para
    // ca), a chave privada podia ser versionada por engano,
    // mesmo risco das credenciais de nuvem da FIX-IAC-AWS-79.
    // Padrao exato travado aqui e ausencia do diretorio na
    // raiz e nos dois modulos.
    // FIX-IAC-AWS-148: os dados do Typesense do operador
    // tambem nao tinham trava nenhuma — typesense-data/
    // (diretorio de dados convencional do Typesense, servico
    // opcional do .env.example TYPESENSE_HOST/PORT/API_KEY,
    // alternativa ao Meilisearch para multi-tenant: colecoes
    // com documentos dos tenants e estado Raft) nao estava
    // em nenhum .gitignore nem reprovava presente no
    // checkout — bind mount local dos dados dentro do repo
    // podia versionar o diretorio por engano. Padrao exato
    // travado aqui e ausencia na raiz e nos dois modulos.
    // FIX-IAC-AWS-147: os dados do Uptime Kuma do operador
    // tambem nao tinham trava nenhuma — uptime-kuma/data/
    // (diretorio de dados do Uptime Kuma, volume
    // birthhub_uptime_kuma_data em /app/data do
    // docker-compose.services.yml: kuma.db com usuarios/
    // hashes/segredos TOTP/credenciais de notificacao,
    // screenshots e uploads; a trava da FIX-IAC-AWS-116
    // cobria kuma.db, nao o diretorio de dados) nao estava
    // em nenhum .gitignore nem reprovava presente no
    // checkout — bind mount local dos dados dentro do repo
    // podia versionar o diretorio por engano. Padrao exato
    // travado aqui e ausencia aninhada na raiz e nos dois
    // modulos.
    // FIX-IAC-AWS-146: os dados do Open WebUI do operador
    // tambem nao tinham trava nenhuma — open-webui/data/
    // (diretorio de dados do Open WebUI, volume
    // birthhub_openwebui_data em /app/backend/data do
    // docker-compose.services.yml: webui.db com usuarios/
    // hashes/chats, uploads e base vetorial local; a trava
    // anterior cobria webui.db, nao o diretorio de dados)
    // nao estava em nenhum .gitignore nem reprovava presente
    // no checkout — bind mount local dos dados dentro do
    // repo podia versionar o diretorio por engano. Padrao
    // exato travado aqui e ausencia aninhada na raiz e nos
    // dois modulos.
    // FIX-IAC-AWS-145: os dados do Grafana do operador tambem
    // nao tinham trava nenhuma — grafana/data/ (diretorio de
    // dados do Grafana, volume grafana_data em /var/lib/grafana
    // do docker-compose.opensource.yml: grafana.db com
    // usuarios/hashes/API keys, plugins, alerting e
    // provisionamento local; a trava da FIX-IAC-AWS-117 cobria
    // grafana.db, nao o diretorio de dados) nao estava em
    // nenhum .gitignore nem reprovava presente no checkout —
    // bind mount local dos dados dentro do repo podia
    // versionar o diretorio por engano. Padrao exato travado
    // aqui e ausencia aninhada na raiz e nos dois modulos.
    // FIX-IAC-AWS-144: os logs do servidor ClickHouse do
    // operador tambem nao tinham trava nenhuma —
    // clickhouse/logs/ (diretorio de logs do servidor,
    // volume clickhouse_logs em /var/log/clickhouse-server
    // do docker-compose.opensource.yml: clickhouse-server.log
    // e .err.log com queries e erros das observacoes do
    // Langfuse, com prompt/resposta de tenant; a trava da
    // FIX-IAC-AWS-139 cobria clickhouse/data/, nao os logs)
    // nao estava em nenhum .gitignore nem reprovava presente
    // no checkout — bind mount local dos logs dentro do repo
    // podia versionar os logs por engano. Padrao exato
    // travado aqui e ausencia aninhada na raiz e nos dois
    // modulos.
    // FIX-IAC-AWS-143: o storage do Qdrant do operador tambem
    // nao tinha trava nenhuma — qdrant/storage/ (diretorio de
    // dados do Qdrant, volume birthhub_qdrant_data em
    // /qdrant/storage do docker-compose.qdrant.yml e do
    // docker-compose.services.yml: colecoes com vetores e
    // payloads dos tenants; a trava anterior cobria
    // qdrant_storage/, nao este caminho) nao estava em nenhum
    // .gitignore nem reprovava presente no checkout — bind
    // mount local do Qdrant dentro do repo podia versionar as
    // colecoes por engano. Padrao exato travado aqui e
    // ausencia aninhada na raiz e nos dois modulos.
    // FIX-IAC-AWS-142: o diretorio de dados do Meilisearch do
    // operador tambem nao tinha trava nenhuma — meili_data/
    // (volume birthhub_meilidata em /meili_data do
    // docker-compose.yml: data.ms/ com indices/documentos dos
    // tenants e dumps/snapshots; a trava da FIX-IAC-AWS-118
    // cobria data.ms/, nao o diretorio do volume) nao estava
    // em nenhum .gitignore nem reprovava presente no checkout
    // — bind mount local do Meilisearch dentro do repo podia
    // versionar indices/dumps por engano. Padrao exato travado
    // aqui e ausencia na raiz e nos dois modulos.
    // FIX-IAC-AWS-141: os objetos do MinIO do operador tambem
    // nao tinham trava nenhuma — minio/data/ (diretorio de
    // dados do langfuse-minio, volume langfuse_minio_data em
    // /data do docker-compose.opensource.yml: objetos do
    // Langfuse com prompt/resposta de tenant; a trava anterior
    // cobria .minio.sys/, nao os objetos) nao estava em nenhum
    // .gitignore nem reprovava presente no checkout — bind
    // mount local do MinIO dentro do repo podia versionar os
    // objetos por engano. Padrao exato travado aqui e ausencia
    // aninhada na raiz e nos dois modulos.
    // FIX-IAC-AWS-140: o superset_home do operador tambem nao
    // tinha trava nenhuma — superset_home/ (SUPERSET_HOME da
    // imagem apache/superset, volume birthhub_superset_data em
    // /app/superset_home do docker-compose.services.yml:
    // superset.db com usuarios/senhas hash e conexoes de banco
    // salvas, alem de uploads) nao estava em nenhum .gitignore
    // nem reprovava presente no checkout — bind mount local do
    // Superset dentro do repo podia versionar o metadata DB por
    // engano; a FIX anterior cobriu ~/.superset/, nao este
    // caminho. Padrao exato travado aqui e ausencia na raiz e
    // nos dois modulos.
    // FIX-IAC-AWS-139: os dados do ClickHouse do operador
    // tambem nao tinham trava nenhuma — clickhouse/data/
    // (parts MergeTree sob /var/lib/clickhouse, volume
    // clickhouse_data do docker-compose.opensource.yml:
    // traces/observacoes do Langfuse com prompt/resposta de
    // tenant) nao estava em nenhum .gitignore nem reprovava
    // presente no checkout — bind mount local do ClickHouse
    // dentro do repo podia versionar as parts por engano,
    // mesmo risco dos chunks do Loki da FIX-IAC-AWS-131.
    // Padrao exato travado aqui e ausencia aninhada na raiz
    // e nos dois modulos.
    // FIX-IAC-AWS-138: o PGDATA do PostgreSQL do operador
    // tambem nao tinha trava nenhuma — pgdata/ (diretorio de
    // dados padrao do initdb/pg_ctl local: base inteira com
    // dado de tenant, WAL e pg_hba.conf; PostgreSQL e o banco
    // central do repo via pg e DATABASE_URL, servico do
    // docker-compose.postgres-local.yml com pgvector) nao
    // estava em nenhum .gitignore nem reprovava presente no
    // checkout — rodando o PostgreSQL local com PGDATA
    // dentro do repo, a base podia ser versionada por
    // engano, mesmo risco do AOF do Redis da
    // FIX-IAC-AWS-119. Padrao exato travado aqui e ausencia
    // do diretorio na raiz e nos dois modulos.
    // FIX-IAC-AWS-137: o WAL do Tempo do operador tambem nao
    // tinha trava nenhuma — tempo/wal/ (write-ahead log do
    // ingester, ao lado dos traces em /var/tempo/traces que o
    // tempo.yml do repo define: traces recentes ainda nao
    // gravados no backend local, com dado de tenant e
    // possivel segredo em atributo de span; Tempo e servico
    // do docker-compose.opensource.yml, volume tempo_data)
    // nao estava em nenhum .gitignore nem reprovava presente
    // no checkout — rodando o Tempo local com o diretorio
    // dentro do repo, o WAL podia ser versionado por engano,
    // mesmo risco dos traces da FIX-IAC-AWS-132 e do WAL do
    // Loki da FIX-IAC-AWS-136. Padrao exato travado aqui e
    // ausencia do diretorio aninhado na raiz e nos dois
    // modulos.
    // FIX-IAC-AWS-136: o WAL do Loki do operador tambem nao
    // tinha trava nenhuma — loki/wal/ (write-ahead log que o
    // loki.yml do repo deriva do path_prefix /loki: logs
    // recentes ainda nao gravados nos chunks, com dado de
    // tenant e possivel segredo em log; Loki e servico do
    // docker-compose.opensource.yml, volume loki_data,
    // LOKI_HOST no .env.example) nao estava em nenhum
    // .gitignore nem reprovava presente no checkout —
    // rodando o Loki local com path_prefix dentro do repo,
    // o WAL podia ser versionado por engano, mesmo risco
    // dos chunks da FIX-IAC-AWS-131. Padrao exato travado
    // aqui e ausencia do diretorio aninhado na raiz e nos
    // dois modulos.
    // FIX-IAC-AWS-135: o storage do Chatwoot do operador
    // tambem nao tinha trava nenhuma — chatwoot/storage/
    // (diretorio de storage do Chatwoot: anexos e arquivos
    // das conversas de atendimento, com dado de cliente;
    // Chatwoot e servico do docker-compose.services.yml,
    // volume birthhub_chatwoot_data em /app/storage,
    // CHATWOOT_SECRET_KEY no .env.example) nao estava em
    // nenhum .gitignore nem reprovava presente no checkout
    // — rodando o Chatwoot local com storage dentro do
    // repo, anexos de conversa podiam ser versionados por
    // engano, mesmo risco dos dados do Alertmanager da
    // FIX-IAC-AWS-134. Padrao exato travado aqui e ausencia
    // do diretorio aninhado na raiz e nos dois modulos.
    // FIX-IAC-AWS-134: os dados do Alertmanager do operador
    // tambem nao tinham trava nenhuma — alertmanager/data/
    // (diretorio de dados do Alertmanager: silences e
    // notification log dos alertas da aplicacao, com labels
    // de tenant; Alertmanager e servico do
    // docker-compose.opensource.yml, prom/alertmanager) nao
    // estava em nenhum .gitignore nem reprovava presente no
    // checkout — rodando o Alertmanager local com diretorio
    // de dados dentro do repo, silences e nflog podiam ser
    // versionados por engano, mesmo risco dos dados do
    // Prometheus da FIX-IAC-AWS-133. Padrao exato travado
    // aqui e ausencia do diretorio aninhado na raiz e nos
    // dois modulos.
    // FIX-IAC-AWS-133: os dados do Prometheus do operador
    // tambem nao tinham trava nenhuma — prometheus/data/
    // (diretorio de dados TSDB do Prometheus: series de
    // metricas da aplicacao com labels de tenant; Prometheus
    // e servico do docker-compose.opensource.yml, volume
    // prometheus_data em /prometheus) nao estava em nenhum
    // .gitignore nem reprovava presente no checkout — rodando
    // o Prometheus local com diretorio de dados dentro do
    // repo, as series podiam ser versionadas por engano,
    // mesmo risco dos traces do Tempo da FIX-IAC-AWS-132.
    // Padrao exato travado aqui e ausencia do diretorio
    // aninhado na raiz e nos dois modulos.
    // FIX-IAC-AWS-132: os traces do Tempo do operador tambem
    // nao tinham trava nenhuma — tempo/traces/ (diretorio de
    // filesystem que o tempo.yml do repo define em
    // /var/tempo/traces: os traces distribuidos da aplicacao,
    // com dado de tenant e possivel segredo em atributo de
    // span; Tempo e servico do docker-compose.opensource.yml,
    // volume tempo_data) nao estava em nenhum .gitignore nem
    // reprovava presente no checkout — rodando o Tempo local
    // com diretorio de dados dentro do repo, os traces podiam
    // ser versionados por engano, mesmo risco dos chunks do
    // Loki da FIX-IAC-AWS-131. Padrao exato travado aqui e
    // ausencia do diretorio aninhado na raiz e nos dois
    // modulos.
    // FIX-IAC-AWS-131: os chunks do Loki do operador tambem
    // nao tinham trava nenhuma — loki/chunks/ (diretorio de
    // filesystem que o loki.yml do repo define em /loki/chunks:
    // os logs estruturados da aplicacao, com dado de tenant e
    // possivel segredo em log; Loki e servico do
    // docker-compose.opensource.yml, volume loki_data, com
    // LOKI_HOST no .env.example) nao estava em nenhum
    // .gitignore nem reprovava presente no checkout — rodando
    // o Loki local com diretorio de dados dentro do repo, os
    // chunks de log podiam ser versionados por engano, mesmo
    // risco dos dados do MinIO da FIX-IAC-AWS-125. Padrao
    // exato travado aqui e ausencia do diretorio aninhado na
    // raiz e nos dois modulos.
    // FIX-IAC-AWS-130: a config do k6 do operador tambem nao
    // tinha trava nenhuma — ~/.config/k6/ (config.json com o
    // token do k6 cloud do `k6 cloud login`; k6 e servico do
    // docker-compose.opensource.yml, grafana/k6) nao estava
    // em nenhum .gitignore nem reprovava presente no
    // checkout — rodando o k6 local com HOME/XDG dentro do
    // repo, o token podia ser versionado por engano, mesmo
    // risco da config do LiveKit CLI da FIX-IAC-AWS-129.
    // Padrao exato travado aqui e ausencia do diretorio
    // aninhado na raiz e nos dois modulos.
    // FIX-IAC-AWS-129: a config do LiveKit CLI do operador
    // tambem nao tinha trava nenhuma — ~/.livekit/
    // (cli-config.yaml com os projetos do operador, url,
    // api-key e api-secret do `lk` CLI; LiveKit e servico
    // do docker-compose.services.yml, com LIVEKIT_API_SECRET
    // no .env.example) nao estava em nenhum .gitignore nem
    // reprovava presente no checkout — rodando o LiveKit
    // CLI local com HOME dentro do repo, o api-secret podia
    // ser versionado por engano, mesmo risco da config do
    // Temporal CLI da FIX-IAC-AWS-128. Padrao exato travado
    // aqui e ausencia do diretorio na raiz e nos dois
    // modulos.
    // FIX-IAC-AWS-128: a config do Temporal CLI do operador
    // tambem nao tinha trava nenhuma — ~/.config/temporalio/
    // (temporal.yaml com os environments do operador, address/
    // namespace e api-key quando configurada; Temporal e
    // servico do docker-compose.services.yml e do
    // docker-compose.opensource.yml, com temporal-admin-tools)
    // nao estava em nenhum .gitignore nem reprovava presente
    // no checkout — rodando o Temporal CLI local com HOME/XDG
    // dentro do repo, a api-key podia ser versionada por
    // engano, mesmo risco das credenciais do Semgrep da
    // FIX-IAC-AWS-127. Padrao exato travado aqui e ausencia do
    // diretorio aninhado na raiz e nos dois modulos.
    // FIX-IAC-AWS-127: as credenciais do Semgrep do operador
    // tambem nao tinham trava nenhuma — ~/.semgrep/
    // (settings.yml com o api_token do `semgrep login`;
    // Semgrep e gate SAST bloqueante do repo em
    // .github/workflows/security-semgrep.yml) nao estava em
    // nenhum .gitignore nem reprovava presente no checkout —
    // rodando o Semgrep local com HOME dentro do repo, o
    // token podia ser versionado por engano, mesmo risco do
    // home do ZAP da FIX-IAC-AWS-126. `.semgrep.yml` e
    // `.semgrepignore` do projeto nao entram. Padrao exato
    // travado aqui e ausencia do diretorio na raiz e nos
    // dois modulos.
    // FIX-IAC-AWS-126: o home do ZAP do operador tambem nao
    // tinha trava nenhuma — ~/.ZAP/ (diretorio que o OWASP
    // ZAP cria no home: config com a API key, certificado CA
    // gerado, sessoes e historico dos scans; ZAP e servico
    // zap do docker-compose.opensource.yml, perfil tools,
    // scan da API local) nao estava em nenhum .gitignore nem
    // reprovava presente no checkout — rodando o ZAP local
    // com HOME dentro do repo, config/certificado/sessao
    // podiam ser versionados por engano, mesmo risco dos
    // dados do MinIO da FIX-IAC-AWS-125. Padrao exato
    // travado aqui e ausencia do diretorio na raiz e nos
    // dois modulos.
    // FIX-IAC-AWS-125: os dados do MinIO do operador tambem
    // nao tinham trava nenhuma — .minio.sys/ (diretorio de
    // sistema que o servidor MinIO cria dentro do diretorio
    // de dados: config, usuarios IAM, politicas e metadados
    // dos buckets/objetos dos tenants; MinIO e servico do
    // docker-compose.yml, volume birthhub_miniodata, com
    // MINIO_ROOT_PASSWORD no .env.example) nao estava em
    // nenhum .gitignore nem reprovava presente no checkout —
    // rodando o MinIO local com diretorio de dados dentro do
    // repo, a config IAM e os metadados podiam ser
    // versionados por engano, mesmo risco dos dados do
    // Qdrant da FIX-IAC-AWS-121. Padrao exato travado aqui e
    // ausencia do diretorio na raiz e nos dois modulos.
    // FIX-IAC-AWS-124: o banco DuckDB de CNPJ do operador tambem
    // nao tinha trava nenhuma — data/cnpj_dados_abertos.duckdb
    // (caminho padrao do duckdbCnpj.service.ts, DUCKDB_CNPJ_PATH
    // no .env.example: base de Dados Abertos da Receita Federal
    // com EMPRE/ESTABELE/SOCIOS, dado pessoal de socios) nao
    // estava em nenhum .gitignore nem reprovava presente no
    // checkout — a base inteira e o WAL podiam ser versionados
    // por engano, mesmo risco do banco do Casdoor da
    // FIX-IAC-AWS-122. Padroes exatos travados aqui e ausencia
    // na raiz, em data/ e nos dois modulos.
    // FIX-IAC-AWS-123: o diretorio do Ollama do operador tambem
    // nao tinha trava nenhuma — ~/.ollama/ (modelos baixados e
    // o par de chaves id_ed25519/id_ed25519.pub que o Ollama
    // gera para autenticacao; Ollama e servico do
    // docker-compose.yml, com OLLAMA_API_KEY no .env.example)
    // nao estava em nenhum .gitignore nem reprovava presente
    // no checkout — rodando o Ollama local com HOME dentro do
    // repo, a chave privada e os modelos podiam ser
    // versionados por engano, mesmo risco do banco do Casdoor
    // da FIX-IAC-AWS-122. Padrao exato travado aqui e ausencia
    // do diretorio na raiz e nos dois modulos.
    // FIX-IAC-AWS-122: o banco do Casdoor do operador tambem
    // nao tinha trava nenhuma — casdoor.db (SQLite padrao do
    // Casdoor rodando local fora do compose: usuarios, hashes
    // de senha e certificados com chave privada do IdP;
    // Casdoor e servico do docker-compose.services.yml, com
    // CASDOOR_CLIENT_SECRET no .env.example) nao estava em
    // nenhum .gitignore nem reprovava presente no checkout —
    // rodando o Casdoor local dentro do repo, as credenciais
    // e a chave privada podiam ser versionadas por engano,
    // mesmo risco dos dados do Qdrant da FIX-IAC-AWS-121.
    // Padrao exato travado aqui e ausencia do arquivo na raiz
    // e nos dois modulos.
    // FIX-IAC-AWS-121: os dados do Qdrant do operador tambem
    // nao tinham trava nenhuma — qdrant_storage/ (diretorio
    // de dados do quickstart oficial do Docker, montado em
    // /qdrant/storage: colecoes com vetores e payloads dos
    // tenants e snapshots; Qdrant e servico do
    // docker-compose.qdrant.yml, volume birthhub_qdrant_data,
    // com QDRANT_API_KEY no .env.example) nao estava em
    // nenhum .gitignore nem reprovava presente no checkout —
    // rodando o Qdrant local pelo quickstart dentro do repo,
    // as colecoes podiam ser versionadas por engano, mesmo
    // risco dos dados do Meilisearch da FIX-IAC-AWS-118.
    // Padrao exato travado aqui e ausencia do diretorio na
    // raiz e nos dois modulos.
    // FIX-IAC-AWS-120: o banco do Temporal do operador tambem
    // nao tinha trava nenhuma — temporal.db (SQLite padrao que
    // o `temporal server start-dev` cria no diretorio atual:
    // historicos de workflow com payloads dos tenants e estado
    // das filas de tarefas; Temporal e servico do
    // docker-compose.services.yml e do docker-compose.opensource.yml,
    // com TEMPORAL_ADDRESS no .env.example) nao estava em
    // nenhum .gitignore nem reprovava presente no checkout —
    // rodando o servidor de desenvolvimento local dentro do
    // repo, os historicos podiam ser versionados por engano,
    // mesmo risco do AOF do Redis da FIX-IAC-AWS-119. Padrao
    // exato travado aqui e ausencia do arquivo na raiz e nos
    // dois modulos.
    // FIX-IAC-AWS-119: o AOF do Redis do operador tambem nao
    // tinha trava nenhuma — appendonlydir/ (diretorio AOF
    // padrao do Redis 7: base .rdb + incrementais .aof com o
    // dataset inteiro, sessoes e filas; Redis e servico do
    // docker-compose.yml com requirepass) nao estava em
    // nenhum .gitignore nem reprovava presente no checkout:
    // o dump.rdb ja era ignorado, o diretorio AOF nao —
    // rodando o redis-server local com appendonly dentro do
    // repo, o dataset podia ser versionado por engano, mesmo
    // risco dos dados do Meilisearch da FIX-IAC-AWS-118.
    // Padrao exato travado aqui e ausencia do diretorio na
    // raiz e nos dois modulos.
    // FIX-IAC-AWS-118: os dados do Meilisearch do operador
    // tambem nao tinham trava nenhuma — data.ms/ (diretorio
    // de dados padrao do binario: indices com documentos dos
    // tenants e chaves de API derivadas; Meilisearch e
    // servico do docker-compose.yml, volume /meili_data,
    // com MEILI_MASTER_KEY no .env.example) nao estava em
    // nenhum .gitignore nem reprovava presente no checkout:
    // rodando o binario local dentro do repo, os indices
    // podiam ser versionados por engano, mesmo risco dos
    // dados do PocketBase da FIX-IAC-AWS-114.
    // Padrao exato travado aqui e ausencia do diretorio na
    // raiz e nos dois modulos.
    // FIX-IAC-AWS-117: o banco do Grafana do operador
    // tambem nao tinha trava nenhuma — grafana.db (SQLite
    // padrao do diretorio de dados: usuarios, hashes de
    // senha, API keys e credenciais de datasource; Grafana
    // e servico do docker-compose.opensource.yml, volume
    // /var/lib/grafana, com GF_SECURITY_ADMIN_PASSWORD no
    // .env.example) nao estava em nenhum .gitignore nem
    // reprovava presente no checkout: rodando local ou com
    // bind-mount do volume para dentro do repo
    // (data/grafana.db), as credenciais podiam ser
    // versionadas por engano, mesmo risco do banco do
    // Uptime Kuma da FIX-IAC-AWS-116. Sem `data/` generico,
    // que esconderia artefato legitimo.
    // Padrao exato travado aqui e ausencia do arquivo na
    // raiz, em data/ e nos dois modulos.
    // FIX-IAC-AWS-116: o banco do Uptime Kuma do operador
    // tambem nao tinha trava nenhuma — kuma.db (SQLite do
    // diretorio de dados: usuarios, hashes de senha, segredos
    // TOTP de 2FA e credenciais de notificacao; Uptime Kuma
    // e servico do docker-compose.services.yml, volume
    // /app/data) nao estava em nenhum .gitignore nem
    // reprovava presente no checkout: rodando local ou com
    // bind-mount do volume para dentro do repo (data/kuma.db),
    // as credenciais podiam ser versionadas por engano, mesmo
    // risco do banco do Open WebUI da FIX-IAC-AWS-115. Sem
    // `data/` generico, que esconderia artefato legitimo.
    // Padrao exato travado aqui e ausencia do arquivo na
    // raiz, em data/ e nos dois modulos.
    // FIX-IAC-AWS-115: o banco do Open WebUI do operador
    // tambem nao tinha trava nenhuma — webui.db (SQLite do
    // diretorio de dados: usuarios, hashes de senha e API
    // keys; Open WebUI e servico do
    // docker-compose.services.yml, volume /app/backend/data,
    // com WEBUI_SECRET_KEY/OPENWEBUI_SECRET no .env.example)
    // nao estava em nenhum .gitignore nem reprovava presente
    // no checkout: rodando local ou com bind-mount do volume
    // para dentro do repo (data/webui.db), as credenciais
    // podiam ser versionadas por engano, mesmo risco dos
    // dados do PocketBase da FIX-IAC-AWS-114. Sem `data/`
    // generico, que esconderia artefato legitimo. Padrao
    // exato travado aqui e ausencia do arquivo na raiz, em
    // data/ e nos dois modulos.
    // FIX-IAC-AWS-114: os dados do PocketBase do operador
    // tambem nao tinham trava nenhuma — pb_data/ (diretorio
    // de dados padrao do PocketBase: data.db com auth/
    // usuarios e storage de arquivos; PocketBase e servico
    // do docker-compose.services.yml, volume /pb_data,
    // perfil tools/test) nao estava em nenhum .gitignore
    // nem reprovava presente no checkout: rodando o binario
    // local dentro do repo, o data.db com as credenciais
    // podia ser versionado por engano, mesmo risco dos
    // dados do Superset da FIX-IAC-AWS-113. Padrao exato
    // travado aqui e ausencia do diretorio na raiz e nos
    // dois modulos.
    // FIX-IAC-AWS-113: os dados do Superset do operador tambem
    // nao tinham trava nenhuma — ~/.superset/
    // (superset_config.py com SECRET_KEY e URI do metadata DB
    // e superset.db com usuarios e conexoes; Superset e
    // servico do docker-compose.services.yml, volume
    // /app/superset_home, com SUPERSET_SECRET_KEY e senha de
    // admin no .env.example) nao estava em nenhum .gitignore
    // nem reprovava presente no checkout: com HOME ou
    // SUPERSET_HOME apontando para dentro do repo, a chave e
    // as conexoes podiam ser versionadas por engano, mesmo
    // risco dos dados do Flowise da FIX-IAC-AWS-112. Padrao
    // exato travado aqui e ausencia do diretorio na raiz e
    // nos dois modulos.
    // FIX-IAC-AWS-112: os dados do Flowise do operador tambem
    // nao tinham trava nenhuma — ~/.flowise/ (database.sqlite
    // com fluxos e credenciais criptografadas e o material
    // local da chave que as descriptografa; Flowise e servico
    // do docker-compose.services.yml, volume /root/.flowise,
    // com FLOWISE_PASSWORD/FLOWISE_SECRET_KEY no .env.example)
    // nao estava em nenhum .gitignore nem reprovava presente no
    // checkout: com HOME ou DATABASE_PATH apontando para dentro
    // do repo, as credenciais podiam ser versionadas por
    // engano, mesmo risco dos dados do n8n da FIX-IAC-AWS-110.
    // Padrao exato travado aqui e ausencia do diretorio na
    // raiz e nos dois modulos.
    // FIX-IAC-AWS-111: o cliente ClickHouse do operador tambem
    // nao tinha trava nenhuma — ~/.clickhouse-client-history
    // (historico interativo do clickhouse-client, onde uma
    // query com senha digitada fica persistida em texto claro)
    // e ~/.clickhouse-client/ (config.xml com user/password do
    // cliente; ClickHouse e servico do
    // docker-compose.opensource.yml, backend do Langfuse, com
    // CLICKHOUSE_PASSWORD no compose) nao estavam em nenhum
    // .gitignore nem reprovavam presentes no checkout: com HOME
    // apontando para dentro do repo, a senha podia ser
    // versionada por engano, mesmo risco do historico do
    // cliente MySQL da FIX-IAC-AWS-108. Padroes exatos travados
    // aqui e ausencia na raiz e nos dois modulos.
    // FIX-IAC-AWS-110: os dados do n8n do operador tambem nao
    // tinham trava nenhuma — ~/.n8n/ (config com a encryptionKey
    // que descriptografa as credenciais salvas e database.sqlite;
    // n8n e servico do docker-compose.services.yml, volume
    // /home/node/.n8n, com N8N_ENCRYPTION_KEY no .env.example) nao
    // estava em nenhum .gitignore nem reprovava presente no
    // checkout: com HOME ou N8N_USER_FOLDER apontando para dentro
    // do repo, a chave e as credenciais podiam ser versionadas
    // por engano, mesmo risco dos dados do Caddy da
    // FIX-IAC-AWS-109. Padrao exato travado aqui e ausencia do
    // diretorio na raiz e nos dois modulos.
    // FIX-IAC-AWS-109: os dados do Caddy do operador tambem nao
    // tinham trava nenhuma — ~/.local/share/caddy/ (certificados
    // ACME com a chave privada do dominio e conta ACME; o
    // Caddyfile.oci do repo e o reverse proxy com ACME_EMAIL do
    // deploy OCI) e ~/.config/caddy/ (autosave.json com a config
    // adaptada) nao estavam em nenhum .gitignore nem reprovavam
    // presentes no checkout: com HOME, XDG_DATA_HOME ou
    // XDG_CONFIG_HOME apontando para dentro do repo, a chave
    // privada do certificado podia ser versionada por engano,
    // mesmo risco das credenciais de nuvem da FIX-IAC-AWS-79.
    // Caddyfile.oci do projeto nao entra. Padroes exatos travados
    // aqui e ausencia dos diretorios aninhados na raiz e nos
    // dois modulos.
    // FIX-IAC-AWS-108: o historico do cliente MySQL do
    // operador tambem nao tinha trava nenhuma —
    // ~/.mysql_history (historico interativo do mysql, onde
    // um IDENTIFIED BY '<senha>' ou SET PASSWORD digitado fica
    // persistido em texto claro; MySQL e usado no repo via
    // mysql2 no package.json) nao estava em nenhum .gitignore
    // nem reprovava presente no checkout: com HOME ou
    // MYSQL_HISTFILE apontando para dentro do repo, a senha
    // do banco podia ser versionada por engano, mesmo risco
    // do historico do PostgreSQL da FIX-IAC-AWS-107.
    // Padrao exato travado aqui e ausencia do arquivo na
    // raiz e nos dois modulos.
    // FIX-IAC-AWS-107: o historico do cliente PostgreSQL do
    // operador tambem nao tinha trava nenhuma —
    // ~/.psql_history (historico interativo do psql, onde um
    // \connect postgresql://usuario:senha@host digitado fica
    // persistido em texto claro; PostgreSQL e o banco central
    // do repo, pg no package.json e DATABASE_URL) nao estava
    // em nenhum .gitignore nem reprovava presente no checkout:
    // com HOME ou PSQL_HISTORY apontando para dentro do repo,
    // a senha do banco podia ser versionada por engano, mesmo
    // risco do historico do Redis da FIX-IAC-AWS-106.
    // Padrao exato travado aqui e ausencia do arquivo na
    // raiz e nos dois modulos.
    // FIX-IAC-AWS-106: o historico do cliente Redis do
    // operador tambem nao tinha trava nenhuma —
    // ~/.rediscli_history (historico interativo do redis-cli,
    // onde um AUTH <senha> digitado fica persistido em texto
    // claro; Redis e servico central do repo, ioredis no
    // package.json e redis:7-alpine com requirepass no
    // docker-compose.yml) nao estava em nenhum .gitignore nem
    // reprovava presente no checkout: com HOME ou
    // REDISCLI_HISTFILE apontando para dentro do repo, a senha
    // do Redis podia ser versionada por engano, mesmo risco
    // do arquivo de senhas do PostgreSQL da FIX-IAC-AWS-103.
    // Padrao exato travado aqui e ausencia do arquivo na
    // raiz e nos dois modulos.
    // FIX-IAC-AWS-105: o arquivo de opcoes do cliente MySQL
    // do operador tambem nao tinha trava nenhuma — ~/.my.cnf
    // ([client] user/password em texto claro do mysql/
    // mysqldump) e ~/.mylogin.cnf (login path do
    // mysql_config_editor; MySQL e usado no repo, mysql2 no
    // package.json) nao estavam em nenhum .gitignore nem
    // reprovavam presentes no checkout: com HOME ou
    // MYSQL_HOME apontando para dentro do repo, a senha do
    // banco podia ser versionada por engano, mesmo risco do
    // arquivo de senhas do PostgreSQL da FIX-IAC-AWS-103.
    // Padroes exatos travados aqui e ausencia dos arquivos
    // na raiz e nos dois modulos.
    // FIX-IAC-AWS-104: o token do HuggingFace do operador
    // tambem nao tinha trava nenhuma — ~/.huggingface/token
    // (token do `huggingface-cli login`, caminho legado ainda
    // lido pelo huggingface_hub; HuggingFace e usado no repo
    // nos embeddings/TEI de docs/migration) nao estava em
    // nenhum .gitignore nem reprovava presente no checkout:
    // o caminho moderno ~/.cache/huggingface ja cai no
    // .cache/ generico, mas com HOME ou HF_HOME apontando
    // para dentro do repo o token legado podia ser
    // versionado por engano, mesmo risco do arquivo de
    // senhas do PostgreSQL da FIX-IAC-AWS-103. Padrao exato
    // travado aqui e ausencia do diretorio na raiz e nos
    // dois modulos.
    // FIX-IAC-AWS-103: o arquivo de senhas do PostgreSQL do
    // operador tambem nao tinha trava nenhuma — ~/.pgpass
    // (host:porta:banco:usuario:senha em texto claro do
    // libpq/psql; PostgreSQL e o banco central do repo,
    // DATABASE_URL no docker-compose e Prisma) nao estava
    // em nenhum .gitignore nem reprovava presente no
    // checkout: com HOME ou PGPASSFILE apontando para
    // dentro do repo, a senha do banco podia ser
    // versionada por engano, mesmo risco da config do
    // cliente MinIO da FIX-IAC-AWS-102. Padrao exato
    // travado aqui e ausencia do arquivo na raiz e nos
    // dois modulos.
    // FIX-IAC-AWS-102: a config do cliente MinIO (mc) do
    // operador tambem nao tinha trava nenhuma — ~/.mc/
    // (config.json com os aliases e accessKey/secretKey do
    // `mc alias set`; MinIO e o storage S3 local do repo,
    // servico minio do docker-compose.yml e mc no compose
    // opensource) nao estava em nenhum .gitignore nem
    // reprovava presente no checkout: com HOME apontando
    // para dentro do repo, a secret key podia ser versionada
    // por engano, mesmo risco das credenciais do Gemini CLI
    // da FIX-IAC-AWS-101. Padrao exato travado aqui e
    // ausencia do diretorio na raiz e nos dois modulos.
    // FIX-IAC-AWS-101: as credenciais do Gemini CLI do
    // operador tambem nao tinham trava nenhuma — ~/.gemini/
    // (oauth_creds.json do login Google e google_accounts.json;
    // Gemini e provedor do AI Gateway do repo, GEMINI_API_KEY
    // documentada em docs/migration) nao estava em nenhum
    // .gitignore nem reprovava presente no checkout: com HOME
    // apontando para dentro do repo, o token OAuth podia ser
    // versionado por engano, mesmo risco das credenciais do
    // Claude Code da FIX-IAC-AWS-100. Padrao exato travado
    // aqui e ausencia do diretorio na raiz e nos dois modulos.
    // FIX-IAC-AWS-100: as credenciais do Claude Code do
    // operador tambem nao tinham trava nenhuma —
    // ~/.claude/.credentials.json (token OAuth do login no
    // Linux) e ~/.claude.json (config do operador no HOME,
    // pode guardar token) nao estavam em nenhum .gitignore
    // (so .claude/worktrees/ estava) nem reprovavam presentes
    // no checkout: com HOME apontando para dentro do repo, o
    // token podia ser versionado por engano, mesmo risco das
    // credenciais de CLI das FIX-IAC-AWS-79 a 97. O repo usa
    // o harness do Claude Code (.claude/ versionado com
    // agents/skills), entao a trava e cirurgica nos dois
    // arquivos de credencial: .claude/ em si nao entra.
    // Padroes exatos travados aqui e ausencia dos arquivos
    // na raiz e nos dois modulos.
    // FIX-IAC-AWS-99: o material de assinatura iOS do
    // operador tambem nao tinha trava nenhuma — *.p12
    // (certificado de distribuicao com chave privada) e
    // *.mobileprovision (provisioning profile) que o
    // fastlane match de ios/fastlane/Fastfile sincroniza
    // nao estavam em nenhum .gitignore (o ios/.gitignore
    // so cobre build/Pods/DerivedData) nem reprovavam
    // presentes no checkout: baixados para dentro do
    // repo para assinar local, podiam ser versionados
    // por engano, mesmo risco do keystore Android da
    // FIX-IAC-AWS-98. Padroes exatos travados aqui e
    // ausencia de arquivo *.p12/*.mobileprovision na
    // raiz e nos dois modulos.
    // FIX-IAC-AWS-98: o keystore de assinatura Android do
    // operador tambem nao tinha trava nenhuma — *.jks/
    // *.keystore (chave privada que assina o release
    // Capacitor; android/app/build.gradle le o caminho so
    // de ANDROID_KEYSTORE_PATH, fora do repo, e o
    // android/AGENTS.md proibe versionar keystore, mas as
    // linhas do template em android/.gitignore estao
    // comentadas) nao estavam em nenhum .gitignore nem
    // reprovavam presentes no checkout: copiado para
    // dentro do repo para assinar local, o keystore podia
    // ser versionado por engano, mesmo risco das chaves
    // SSH da FIX-IAC-AWS-77. Padroes exatos travados aqui
    // e ausencia de arquivo *.jks/*.keystore na raiz e
    // nos dois modulos.
    // FIX-IAC-AWS-97: a config do Stripe CLI do operador
    // tambem nao tinha trava nenhuma — ~/.config/stripe/
    // (config.toml com as secret keys de teste/live do
    // `stripe login`; Stripe e o billing do repo) nao
    // estava no .gitignore nem reprovava presente no
    // checkout: copiada/redirecionada para dentro do repo
    // (HOME ou XDG_CONFIG_HOME apontando para ca), a
    // secret key podia ser versionada por engano, mesmo
    // risco da config do Twilio CLI da FIX-IAC-AWS-96.
    // Padrao exato travado aqui e ausencia do diretorio
    // aninhado na raiz e nos dois modulos.
    // FIX-IAC-AWS-96: a config do Twilio CLI do operador
    // tambem nao tinha trava nenhuma — ~/.twilio-cli/
    // (config.json com o authToken dos perfis do
    // `twilio profiles:create`; Twilio e provedor de
    // telefonia do repo, ADR-007 e @twilio/voice-sdk) nao
    // estava no .gitignore nem reprovava presente no
    // checkout: copiada/redirecionada para dentro do repo
    // (HOME apontando para ca), o auth token podia ser
    // versionado por engano, mesmo risco da config do
    // sentry-cli da FIX-IAC-AWS-95. Padrao exato travado
    // aqui e ausencia do diretorio na raiz e nos dois
    // modulos.
    // FIX-IAC-AWS-95: a config do sentry-cli do operador
    // tambem nao tinha trava nenhuma — ~/.sentryclirc
    // ([auth] token do `sentry-cli login`; Sentry e usado
    // no repo, @sentry/node e SENTRY_DSN documentado) nao
    // estava no .gitignore nem reprovava presente no
    // checkout: copiada/redirecionada para dentro do repo
    // (HOME apontando para ca), o token de auth podia ser
    // versionado por engano, mesmo risco da config do
    // ngrok da FIX-IAC-AWS-94. Padrao exato travado aqui e
    // ausencia do arquivo na raiz e nos dois modulos.
    // FIX-IAC-AWS-94: a config do ngrok do operador tambem
    // nao tinha trava nenhuma — ~/.config/ngrok/ (ngrok.yml
    // com o authtoken do `ngrok config add-authtoken`; tunel
    // de dev documentado do repo para webhooks de voz,
    // docs/migration/INTEGRACOES_E_VARIAVEIS.md) e o caminho
    // legado ~/.ngrok2/ nao estavam no .gitignore nem
    // reprovavam presentes no checkout: copiados/
    // redirecionados para dentro do repo (HOME ou
    // XDG_CONFIG_HOME apontando para ca), o authtoken podia
    // ser versionado por engano, mesmo risco da auth do
    // Railway CLI da FIX-IAC-AWS-93. Padroes exatos travados
    // aqui e ausencia dos diretorios na raiz e nos dois
    // modulos.
    // FIX-IAC-AWS-93: a auth do Railway CLI do operador
    // tambem nao tinha trava nenhuma — ~/.railway/
    // (config.json com o token do `railway login`; Railway e
    // deploy documentado do repo, docs/deploy e runbook de
    // failover) nao estava no .gitignore nem reprovava
    // presente no checkout: copiada/redirecionada para dentro
    // do repo (HOME apontando para ca), o token podia ser
    // versionado por engano, mesmo risco da auth do flyctl
    // da FIX-IAC-AWS-92. Padrao exato travado aqui e ausencia
    // do diretorio na raiz e nos dois modulos.
    // FIX-IAC-AWS-92: a auth do flyctl (Fly.io) do operador
    // tambem nao tinha trava nenhuma — ~/.fly/ (config.yml
    // com o access_token do `flyctl auth login`; Fly.io e
    // alvo de deploy do repo, fly.toml versionado) nao estava
    // no .gitignore nem reprovava presente no checkout:
    // copiada/redirecionada para dentro do repo (HOME ou
    // FLY_CONFIG_DIR apontando para ca), o access_token podia
    // ser versionado por engano, mesmo risco da auth do
    // Supabase CLI da FIX-IAC-AWS-91. Padrao exato travado
    // aqui e ausencia do diretorio na raiz e nos dois modulos.
    // FIX-IAC-AWS-91: a auth do Supabase CLI do operador
    // tambem nao tinha trava nenhuma — ~/.supabase/
    // (access-token do `supabase login`; Supabase e o banco
    // externo citado no repo, com script de backup proprio)
    // nao estava no .gitignore nem reprovava presente no
    // checkout: copiada/redirecionada para dentro do repo
    // (HOME apontando para ca), o access token podia ser
    // versionado por engano, mesmo risco da auth do Wrangler
    // da FIX-IAC-AWS-90. Padrao exato travado aqui e ausencia
    // do diretorio na raiz e nos dois modulos.
    // FIX-IAC-AWS-90: a auth do Wrangler (Cloudflare) do
    // operador tambem nao tinha trava nenhuma — ~/.wrangler/
    // e ~/.config/.wrangler/ (config/default.toml com o token
    // OAuth do `wrangler login`; Cloudflare e usado nos
    // workflows/env do repo) nao estavam no .gitignore nem
    // reprovavam presentes no checkout: copiados/redirecionados
    // para dentro do repo (HOME ou XDG_CONFIG_HOME apontando
    // para ca), o token podia ser versionado por engano, mesmo
    // risco da auth do Vercel CLI da FIX-IAC-AWS-89. Padroes
    // exatos travados aqui e ausencia dos diretorios na raiz e
    // nos dois modulos. wrangler.toml do projeto nao entra: e
    // config versionada de proposito.
    // FIX-IAC-AWS-89: a auth do Vercel CLI do operador tambem
    // nao tinha trava nenhuma — ~/.local/share/com.vercel.cli/
    // (auth.json com o token do `vercel login`, CLI de deploy
    // com skills proprias no repo) nao estava no .gitignore nem
    // reprovava presente no checkout: copiada/redirecionada
    // para dentro do repo (HOME ou XDG_DATA_HOME apontando para
    // ca), o token podia ser versionado por engano, mesmo risco
    // do configstore da FIX-IAC-AWS-86. Padrao exato travado
    // aqui e ausencia do diretorio aninhado na raiz e nos dois
    // modulos. .local/ em si nao entra: pode guardar dado
    // legitimo do projeto.
    for (const pattern of [
      '**/.aws/',
      '**/.kube/',
      'kubeconfig',
      '*.kubeconfig',
      '**/.docker/',
      '**/.ssh/',
      'id_rsa',
      'id_ed25519',
      'id_ecdsa',
      'id_dsa',
      '**/.gnupg/',
      '.netrc',
      '.git-credentials',
      '**/.config/gh/',
      '**/.config/gcloud/',
      '**/.config/helm/',
      '**/.config/argocd/',
      '**/.config/sops/',
      '**/.config/containers/',
      '**/.config/configstore/',
      '**/.config/git/credentials',
      '**/.local/share/com.vercel.cli/',
      '**/.wrangler/',
      '**/.config/.wrangler/',
      '**/.supabase/',
      '**/.fly/',
      '**/.railway/',
      '**/.config/ngrok/',
      '**/.ngrok2/',
      '.sentryclirc',
      '**/.twilio-cli/',
      '**/.config/stripe/',
      '*.jks',
      '*.keystore',
      '*.p12',
      '*.mobileprovision',
      '**/.claude/.credentials.json',
      '.claude.json',
      '**/.gemini/',
      '**/.mc/',
      '.pgpass',
      '**/.huggingface/',
      '.my.cnf',
      '.mylogin.cnf',
      '.rediscli_history',
      '.psql_history',
      '.mysql_history',
      '**/.local/share/caddy/',
      '**/.config/caddy/',
      '**/.n8n/',
      '.clickhouse-client-history',
      '**/.clickhouse-client/',
      '**/.flowise/',
      '**/.superset/',
      '**/pb_data/',
      '**/webui.db',
      '**/kuma.db',
      '**/grafana.db',
      '**/data.ms/',
      '**/appendonlydir/',
      '**/temporal.db',
      '**/qdrant_storage/',
      '**/casdoor.db',
      '**/.ollama/',
      '**/*.duckdb',
      '**/*.duckdb.wal',
      '**/.minio.sys/',
      '**/.ZAP/',
      '**/.semgrep/',
      '**/.config/temporalio/',
      '**/.livekit/',
      '**/.config/k6/',
      '**/loki/chunks/',
      '**/tempo/traces/',
      '**/prometheus/data/',
      '**/alertmanager/data/',
      '**/chatwoot/storage/',
      '**/loki/wal/',
      '**/tempo/wal/',
      '**/pgdata/',
      '**/clickhouse/data/',
      '**/superset_home/',
      '**/minio/data/',
      '**/meili_data/',
      '**/qdrant/storage/',
      '**/clickhouse/logs/',
      '**/grafana/data/',
      '**/open-webui/data/',
      '**/uptime-kuma/data/',
      '**/typesense-data/',
      '**/.azure/',
      '**/.oci/',
      '.vault-token',
      '**/.doppler/',
      '**/.infisical/',
      '**/.pulumi/',
      'backend.hcl',
      '*.backend.hcl',
      'tfplan.json',
      '**/.terraform/',
      '*.tfstate',
      '*.tfstate.*',
      '*.tfplan',
      'tfplan',
      'plan.out',
      'crash.log',
      'crash.*.log',
      'override.tf',
      'override.tf.json',
      '*_override.tf',
      '*_override.tf.json',
      '.terraformrc',
      'terraform.rc',
      '**/.terraform.d/',
      'credentials.tfrc.json',
    ]) {
      expect(gitignoreLines).toContain(pattern);
    }
    for (const dir of [process.cwd(), tfDir, path.join(tfDir, 'bootstrap')]) {
      const localArtifacts = fs
        .readdirSync(dir)
        .filter(
          (f) =>
            f === '.terraformrc' ||
            f === 'terraform.rc' ||
            f === '.terraform.d' ||
            f === '.aws' ||
            f === '.kube' ||
            f === 'kubeconfig' ||
            f.endsWith('.kubeconfig') ||
            f === '.docker' ||
            f === '.ssh' ||
            f === 'id_rsa' ||
            f === 'id_ed25519' ||
            f === 'id_ecdsa' ||
            f === 'id_dsa' ||
            f === '.gnupg' ||
            f === '.netrc' ||
            f === '.git-credentials' ||
            f === '.azure' ||
            f === '.oci' ||
            f === '.vault-token' ||
            f === '.doppler' ||
            f === '.infisical' ||
            f === '.pulumi' ||
            f === '.wrangler' ||
            f === '.supabase' ||
            f === '.fly' ||
            f === '.railway' ||
            f === '.ngrok2' ||
            f === '.sentryclirc' ||
            f === '.twilio-cli' ||
            f === 'credentials.tfrc.json' ||
            f === 'tfplan' ||
            f === 'plan.out' ||
            f === 'tfplan.json' ||
            f === 'backend.hcl' ||
            f.endsWith('.backend.hcl') ||
            f.endsWith('.jks') ||
            f.endsWith('.keystore') ||
            f.endsWith('.p12') ||
            f.endsWith('.mobileprovision') ||
            f === '.claude.json' ||
            f === '.gemini' ||
            f === '.mc' ||
            f === '.pgpass' ||
            f === '.huggingface' ||
            f === '.my.cnf' ||
            f === '.mylogin.cnf' ||
            f === '.rediscli_history' ||
            f === '.psql_history' ||
            f === '.mysql_history' ||
            f === '.n8n' ||
            f === '.clickhouse-client-history' ||
            f === '.clickhouse-client' ||
            f === '.flowise' ||
            f === '.superset' ||
            f === 'pb_data' ||
            f === 'webui.db' ||
            f === 'kuma.db' ||
            f === 'grafana.db' ||
            f === 'data.ms' ||
            f === 'appendonlydir' ||
            f === 'temporal.db' ||
            f === 'qdrant_storage' ||
            f === 'casdoor.db' ||
            f === '.ollama' ||
            f.endsWith('.duckdb') ||
            f.endsWith('.duckdb.wal') ||
            f === '.minio.sys' ||
            f === '.ZAP' ||
            f === '.semgrep' ||
            f === '.livekit' ||
            f === 'pgdata' ||
            f === 'superset_home' ||
            f.endsWith('.tfplan'),
        );
      expect(localArtifacts, dir).toEqual([]);
      // FIX-IAC-AWS-79/80/83/84/85/86/87/89/90: .config/gh, .config/gcloud,
      // .config/helm, .config/argocd, .config/sops, .config/containers, .config/configstore, .config/git/credentials, .local/share/com.vercel.cli e .config/.wrangler sao aninhados, nao aparecem no readdir do
      // nivel acima.
      for (const nested of [
        path.join('.config', 'gh'),
        path.join('.config', 'gcloud'),
        path.join('.config', 'helm'),
        path.join('.config', 'argocd'),
        path.join('.config', 'sops'),
        path.join('.config', 'containers'),
        path.join('.config', 'configstore'),
        path.join('.config', 'git', 'credentials'),
        path.join('.local', 'share', 'com.vercel.cli'),
        path.join('.config', '.wrangler'),
        path.join('.config', 'ngrok'),
        path.join('.config', 'stripe'),
        path.join('.claude', '.credentials.json'),
        path.join('.local', 'share', 'caddy'),
        path.join('.config', 'caddy'),
        path.join('.config', 'temporalio'),
        path.join('.config', 'k6'),
        path.join('loki', 'chunks'),
        path.join('tempo', 'traces'),
        path.join('prometheus', 'data'),
        path.join('alertmanager', 'data'),
        path.join('chatwoot', 'storage'),
        path.join('loki', 'wal'),
        path.join('tempo', 'wal'),
        path.join('clickhouse', 'data'),
        path.join('minio', 'data'),
        'meili_data',
        path.join('qdrant', 'storage'),
        path.join('clickhouse', 'logs'),
        path.join('grafana', 'data'),
        path.join('open-webui', 'data'),
        path.join('uptime-kuma', 'data'),
        'typesense-data',
        path.join('data', 'webui.db'),
        path.join('data', 'kuma.db'),
        path.join('data', 'grafana.db'),
        path.join('data', 'cnpj_dados_abertos.duckdb'),
      ]) {
        expect(fs.existsSync(path.join(dir, nested)), path.join(dir, nested)).toBe(false);
      }
    }
  });

  it('storage/backup devem ter KMS opt-in sem custo por default', () => {
    const storage = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/storage.tf'), 'utf8');
    const backup = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/backup.tf'), 'utf8');
    expect(storage).toContain('sse_algorithm     = var.s3_kms_enabled ? "aws:kms" : "AES256"');
    expect(storage).toContain('bucket_key_enabled = var.s3_kms_enabled');
    expect(backup).toContain('kms_key_arn   = var.backup_kms_key_arn != "" ? var.backup_kms_key_arn : null');
    expect(backup).toContain('force_destroy = false');
  });

  it('compute.tf deve ter egress restrito opt-in sem mudar o default', () => {
    const compute = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/compute.tf'), 'utf8');
    const vars = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/variables.tf'), 'utf8');
    expect(compute).toContain('for_each = var.restrict_egress ? [] : [1]');
    expect(compute).toContain('https   = { port = 443, protocol = "tcp"');
    expect(vars).toContain('variable "restrict_egress"');
  });

  it('bootstrap/ deve codificar bucket de state e tabela de lock com prevent_destroy', () => {
    const boot = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/bootstrap/main.tf'), 'utf8');
    expect(boot).toContain('resource "aws_s3_bucket" "state"');
    expect(boot).toContain('bucket        = "birthhub360-terraform-state"');
    expect(boot).toContain('resource "aws_dynamodb_table" "locks"');
    expect(boot).toContain('name         = "birthhub360-terraform-locks"');
    expect(boot.match(/prevent_destroy = true/g)).toHaveLength(2);
    // FIX-IAC-AWS-33: fiação dos sub-recursos do bucket de state
    // (versionamento/SSE/bloqueio público). Não assertável no tftest:
    // id computado desconhecido em plano no Terraform 1.9.8 e apply
    // mock reprova no teardown pelo prevent_destroy — mesmo padrão
    // do prevent_destroy acima. Trocar o alvo de qualquer um dos
    // três reprova aqui.
    expect(boot.match(/bucket = aws_s3_bucket\.state\.id/g)).toHaveLength(3);
    // FIX-IAC-AWS-14: required_version alinhado ao módulo principal.
    expect(boot).toContain('required_version = ">= 1.9.0"');
  });

  it('os dois módulos devem versionar .terraform.lock.hcl na mesma versão de provider (FIX-IAC-AWS-16)', () => {
    const mainLockPath = path.resolve(process.cwd(), 'infrastructure/terraform/.terraform.lock.hcl');
    const bootLockPath = path.resolve(process.cwd(), 'infrastructure/terraform/bootstrap/.terraform.lock.hcl');
    expect(fs.existsSync(mainLockPath)).toBe(true);
    expect(fs.existsSync(bootLockPath)).toBe(true);
    const mainLock = fs.readFileSync(mainLockPath, 'utf8');
    const bootLock = fs.readFileSync(bootLockPath, 'utf8');
    for (const lock of [mainLock, bootLock]) {
      expect(lock).toContain('provider "registry.terraform.io/hashicorp/aws"');
      expect(lock).toContain('constraints = "~> 5.0"');
      expect(lock).toMatch(/"h1:[A-Za-z0-9+/=]+"/);
    }
    // Mesma versão travada nos dois módulos: bootstrap reproduzível e
    // alinhado ao principal (constraint idêntico ~> 5.0).
    const versionOf = (lock: string) => lock.match(/version\s+= "([^"]+)"/)?.[1];
    expect(versionOf(bootLock)).toBe(versionOf(mainLock));
  });

  it('network.tf deve ter subnet privada opt-in sem rota para IGW', () => {
    const net = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/network.tf'), 'utf8');
    expect(net).toContain('resource "aws_subnet" "private"');
    expect(net).toContain('count = var.private_subnet_enabled ? 1 : 0');
    expect(net).toMatch(/map_public_ip_on_launch\s+= false/);
    expect(net).toContain('resource "aws_route_table" "private"');
    // FIX-IAC-AWS-27: privada sem rota alguma no bloco (route é
    // Optional+Computed e não é assertável em plano mock) — uma rota
    // default para o IGW adicionada aqui reprova o contract.
    const privateRt = resourceBlock(net, 'aws_route_table', 'private');
    expect(privateRt).toContain('vpc_id = aws_vpc.main.id');
    expect(privateRt).not.toMatch(/^\s*route\s*\{/m);
  });

  it('terraform-ci.yml deve rodar fmt/validate/test mock sem plan/apply', () => {
    const wf = fs.readFileSync(path.resolve(process.cwd(), '.github/workflows/terraform-ci.yml'), 'utf8');
    expect(wf).toContain('terraform fmt -check -recursive infrastructure/terraform');
    expect(wf).toContain('terraform init -backend=false -input=false');
    expect(wf).toContain('terraform validate');
    // FIX-IAC-AWS-13: testes nativos com mock_provider, sem credencial AWS.
    expect(wf).toContain('run: terraform test');
    const suite = fs.readFileSync(
      path.resolve(process.cwd(), 'infrastructure/terraform/tests/opt_ins.tftest.hcl'),
      'utf8',
    );
    expect(suite).toContain('mock_provider "aws"');
    expect(suite).toContain('expect_failures');
    // FIX-IAC-AWS-14: terraform test também no bootstrap (2 passos no CI).
    expect(wf.match(/run: terraform test/g)).toHaveLength(2);
    const bootSuite = fs.readFileSync(
      path.resolve(process.cwd(), 'infrastructure/terraform/bootstrap/tests/bootstrap.tftest.hcl'),
      'utf8',
    );
    expect(bootSuite).toContain('mock_provider "aws"');
    expect(bootSuite).toContain('command = plan');
    // FIX-IAC-AWS-22: contract checks como gate bloqueante deste
    // workflow (no CI geral o test:unit é continue-on-error).
    expect(wf).toContain(
      'npx vitest run -c vitest.unit.config.ts tests/unit/infra/terraformBackendLock.test.ts',
    );
    expect(wf).toContain('npm ci --ignore-scripts');
    expect(wf).not.toContain('continue-on-error');
    expect(wf).not.toContain('terraform plan');
    expect(wf).not.toContain('terraform apply');
    expect(wf).toContain('contents: read');
  });

  it('RUNBOOK_RDS_FAILOVER.md deve existir com procedimento de simulação de failover RDS', () => {
    const runbookPath = path.resolve(process.cwd(), 'docs/ops/RUNBOOK_RDS_FAILOVER.md');
    expect(fs.existsSync(runbookPath)).toBe(true);
    const content = fs.readFileSync(runbookPath, 'utf8');
    expect(content).toContain('reboot-db-instance');
    expect(content).toContain('--force-failover');
  });

  it('variables.tf deve validar formato/faixa de todas as variáveis (FIX-IAC-AWS-12)', () => {
    const vars = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/variables.tf'), 'utf8');
    // Região: só formato, sem restringir a escolha DEC-004.
    expect(vars).toContain('can(regex("^[a-z]{2}(-[a-z]+){1,2}-[0-9]$", var.aws_region))');
    expect(vars).toContain('can(regex("^[a-z][a-z0-9-]{0,19}$", var.environment))');
    expect(vars).toContain('can(regex("^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$", var.project_name))');
    expect(vars).toContain('var.instance_type))');
    expect(vars).toContain('instance_type deve ter formato familia.tamanho');
    expect(vars).toContain('key_name deve ser vazio (SSM)');
    // domain_name removida na FIX-IAC-AWS-15: variável morta, sem consumidor.
    expect(vars).not.toContain('variable "domain_name"');
    // Portas 1-65535 e distintas entre app e worker (validation cruzada TF >= 1.9).
    expect(vars).toContain('tonumber(var.app_metrics_app_port) <= 65535');
    expect(vars).toContain('tonumber(var.app_metrics_worker_port) <= 65535');
    expect(vars).toContain('var.app_metrics_worker_port != var.app_metrics_app_port');
    expect(vars).toContain('var.app_metrics_scrape_interval_seconds >= 60 && var.app_metrics_scrape_interval_seconds <= 300');
    // Toda variável não-bool tem validation: 17 blocos (18 da FIX-IAC-AWS-12 menos domain_name, FIX-IAC-AWS-15).
    expect(vars.match(/validation \{/g)).toHaveLength(17);
  });

  it('app-metrics.tf não deve duplicar data source nem quebrar interpolação (FIX-IAC-AWS-12)', () => {
    const appMetrics = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/app-metrics.tf'), 'utf8');
    const compute = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/compute.tf'), 'utf8');
    expect(appMetrics).not.toContain('data "aws_caller_identity"');
    expect(compute).toContain('data "aws_caller_identity" "current" {}');
    expect(appMetrics).toContain('data.aws_caller_identity.current.account_id');
    expect(appMetrics).not.toContain('current[0].account_id');
    // Literal do CW Agent escapado como $${...}, não \${...} (erro de parse).
    expect(appMetrics).toContain('$${aws:InstanceId}');
    expect(appMetrics).toContain('$${TOKEN}');
  });

  it('terraform.tfvars.example cobre todas as variáveis, opt-ins desligados, sem segredo (FIX-IAC-AWS-17)', () => {
    const vars = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/variables.tf'), 'utf8');
    const example = fs.readFileSync(
      path.resolve(process.cwd(), 'infrastructure/terraform/terraform.tfvars.example'),
      'utf8',
    );
    const declared = [...vars.matchAll(/variable "([a-z0-9_]+)"/g)].map((m) => m[1]).sort();
    const assigned = [...example.matchAll(/^([a-z0-9_]+)\s*=/gm)].map((m) => m[1]).sort();
    // Cobertura exata: nenhuma variável sem modelo, nenhuma atribuição órfã.
    expect(assigned).toEqual(declared);
    // Example não decide DEC-004 e não carrega segredo/valor real.
    expect(example).toContain('DEC-004');
    expect(example).not.toMatch(/AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY/);
    // Opt-ins nascem desligados/vazios, iguais aos defaults seguros.
    for (const optIn of [
      'app_metrics_enabled',
      'vpc_flow_logs_enabled',
      'ec2_termination_protection',
      'ec2_detailed_monitoring',
      's3_kms_enabled',
      'restrict_egress',
      'private_subnet_enabled',
    ]) {
      expect(example).toMatch(new RegExp(`^${optIn}\\s*= false$`, 'm'));
    }
    for (const empty of ['key_name', 'allowed_ssh_cidr', 'alarm_email', 'budget_limit_amount', 'backup_kms_key_arn']) {
      expect(example).toMatch(new RegExp(`^${empty}\\s*= ""$`, 'm'));
    }
  });

  it('bootstrap/README.md é runbook completo e fiel ao backend (FIX-IAC-AWS-18)', () => {
    const runbook = fs.readFileSync(
      path.resolve(process.cwd(), 'infrastructure/terraform/bootstrap/README.md'),
      'utf8',
    );
    const backend = fs.readFileSync(path.resolve(process.cwd(), 'infrastructure/terraform/backend.tf'), 'utf8');
    // Nomes do runbook conferem com o backend do módulo principal.
    for (const name of ['birthhub360-terraform-state', 'birthhub360-terraform-locks']) {
      expect(backend).toContain(name);
      expect(runbook).toContain(name);
    }
    // Import passo a passo dos dois recursos, outputs e state local.
    expect(runbook).toContain('terraform import aws_s3_bucket.state birthhub360-terraform-state');
    expect(runbook).toContain('terraform import aws_dynamodb_table.locks birthhub360-terraform-locks');
    expect(runbook).toContain('state_bucket');
    expect(runbook).toContain('lock_table');
    expect(runbook).toContain('prevent_destroy');
    expect(runbook).toContain('nunca commite');
    // Runbook não decide DEC-004 nem carrega segredo.
    expect(runbook).toContain('DEC-004 pendente');
    expect(runbook).not.toMatch(/AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY/);
  });

  it('README do Terraform mapeia todos os .tf e opt-ins, sem decidir DEC-004 (FIX-IAC-AWS-19)', () => {
    const dir = path.resolve(process.cwd(), 'infrastructure/terraform');
    const readme = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
    // Cobertura exata do mapa: todo .tf do módulo principal citado no README.
    const tfFiles = fs.readdirSync(dir).filter((f) => f.endsWith('.tf')).sort();
    expect(tfFiles.length).toBeGreaterThan(0);
    for (const file of tfFiles) {
      expect(readme).toContain(`\`${file}\``);
    }
    // Bootstrap, testes mock e modelo de variáveis também mapeados.
    for (const ref of ['bootstrap/README.md', 'tests/opt_ins.tftest.hcl', 'terraform.tfvars.example']) {
      expect(readme).toContain(ref);
    }
    // Todo opt-in booleano/vazio de variables.tf aparece no mapa.
    for (const optIn of [
      'app_metrics_enabled',
      'vpc_flow_logs_enabled',
      'ec2_termination_protection',
      'ec2_detailed_monitoring',
      's3_kms_enabled',
      'restrict_egress',
      'private_subnet_enabled',
      'key_name',
      'allowed_ssh_cidr',
      'alarm_email',
      'budget_limit_amount',
      'backup_kms_key_arn',
    ]) {
      expect(readme).toContain(optIn);
    }
    // Mapa não decide DEC-004 nem carrega segredo.
    expect(readme).toContain('DEC-004');
    expect(readme).not.toMatch(/AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY/);
    // FIX-IAC-AWS-35: default_tags do provider não são assertáveis no
    // mock (tags_all não as reflete); o bloco segue conferido aqui.
    const providers = fs.readFileSync(path.join(dir, 'providers.tf'), 'utf8');
    expect(providers).toContain('default_tags {');
    expect(providers).toContain('Project     = var.project_name');
    expect(providers).toContain('Environment = var.environment');
    expect(providers).toContain('ManagedBy   = "terraform"');
    expect(providers).toContain('PEND        = "PEND-184"');
  });

  it('todo output tem description fiel e sensitive explícito, sem segredo (FIX-IAC-AWS-20)', () => {
    const files = [
      'infrastructure/terraform/outputs.tf',
      'infrastructure/terraform/bootstrap/main.tf',
    ];
    const blocks: Array<{ name: string; body: string }> = [];
    for (const file of files) {
      const text = fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
      for (const m of text.matchAll(/output "([a-z0-9_]+)" \{([\s\S]*?)\n\}/g)) {
        blocks.push({ name: m[1], body: m[2] });
      }
      expect(text).not.toMatch(/AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY/);
    }
    // Cobertura exata: 5 do módulo principal + 2 do bootstrap.
    expect(blocks.map((b) => b.name).sort()).toEqual([
      'alarms_sns_topic_arn',
      'app_eip',
      'app_instance_id',
      'backup_vault_name',
      'backups_bucket',
      'lock_table',
      'state_bucket',
    ]);
    for (const { body } of blocks) {
      const description = body.match(/description\s*=\s*"([^"]+)"/)?.[1] ?? '';
      expect(description.length).toBeGreaterThan(30);
      // Nenhum output carrega segredo: sensitive=false explícito, nunca true
      // nem omitido (omissão foi o gap do bootstrap).
      expect(body).toMatch(/sensitive\s*=\s*false/);
      expect(body).not.toMatch(/sensitive\s*=\s*true/);
      // Valor é identificador de recurso, nunca variável/credencial.
      expect(body).toMatch(/value\s*=\s*aws_[a-z0-9_]+\.[a-z0-9_]+\.[a-z0-9_]+/);
    }
    // Descrições não prometem produção ativa (DEC-004 pendente, NO-GO).
    const outputs = fs.readFileSync(
      path.resolve(process.cwd(), 'infrastructure/terraform/outputs.tf'),
      'utf8',
    );
    expect(outputs).toContain('DEC-004');
    expect(outputs).not.toContain('EC2 de produção');
  });

  it('README mapeia os arquivos de teste com lacunas, sem promessa de apply (FIX-IAC-AWS-21)', () => {
    const readme = fs.readFileSync(
      path.resolve(process.cwd(), 'infrastructure/terraform/README.md'),
      'utf8',
    );
    // Cobertura exata dos arquivos de teste citados no mapa.
    for (const file of [
      'tests/opt_ins.tftest.hcl',
      'tests/defaults.tftest.hcl',
      'tests/validations.tftest.hcl',
      'bootstrap/tests/bootstrap.tftest.hcl',
      'tests/unit/infra/terraformBackendLock.test.ts',
    ]) {
      expect(readme).toContain(file);
    }
    // Contagens reais: 17 + 34 + 16 + 9 runs mock e 22 contract checks (este incluso).
    expect(readme).toContain('tests/opt_ins.tftest.hcl` — 17 runs');
    expect(readme).toContain('tests/defaults.tftest.hcl` — 35 runs');
    expect(readme).toContain('17 runs');
    expect(readme).toContain('9 runs');
    expect(readme).toContain('22 contract checks');
    // Lacunas e estado real declarados, sem decidir DEC-004 nem segredo.
    expect(readme).toContain('Lacuna declarada');
    expect(readme).toContain('mock_provider');
    expect(readme).toContain('DEC-004');
    expect(readme).not.toMatch(/AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY/);
  });
});
