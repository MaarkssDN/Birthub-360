# Relatório de Auditoria e Sanitização de Segredos — BirthHub 360

**Data:** 2026-10-01  
**Responsável:** Staff Engineer & Security Architect  
**Status:** CONCLUÍDO (P1 Remediado)

## 1. Verificação de Arquivos Sensíveis
- `.env.test`: Confirmado que `.env.test` não está rastreado no repositório Git. A regra `.env*` em `.gitignore` garante proteção ativa contra commits acidentais. O template oficial permanece em `.env.test.example`.
- `.npmrc`: Auditado no repositório. O arquivo contém exclusivamente `legacy-peer-deps=true` para resolver dependências estritas do pacote `mem0ai`. Não contém tokens de autenticação ou chaves de registro privadas.
- `.env.codespace`: Removido no commit `3362f8bf` e exceção retirada de `.gitignore`.

## 2. Segredos em Scripts Utilitários
- `scripts/create-user-marcelin.ts`: Atualizado para consumir `process.env.ADMIN_INITIAL_PASSWORD`, eliminando senhas hardcoded.
- `scripts/qa-sweep-mobile.ts`: Parametrizado para consumir `process.env.QA_TEST_PASSWORD`.
- `litellm-config.yaml`: Utiliza referências dinâmicas de variáveis de ambiente (`os.environ/OPENROUTER_API_KEY`), sem chaves expostas.

## 3. Gitleaks e CI Scanning
- O gate `Central Birth Hub 360 / secret scan` encontra-se com status **PASS** (100% verde) nas execuções de CI.
- As regras de detecção de segredos estão ativas em `.gitleaks.toml`.


## Atualizacao 2027-01-02 (Safira 98, card 9 specs segredos)

Somente presenca/validade por booleano; nenhum valor reproduzido.

- Card 1 mergeado: PR #1431, merge 4082c563 — placeholders
  OLLAMA_API_KEY/TYPESENSE_API_KEY normalizados para vazio e 5 nomes
  duplicados removidos do .env.example (220 nomes unicos).
- Card 2 mergeado: PR #1443, merge 44e068d7 — 19 nomes segredo-like
  do inventario catalogados no .env.example com valor vazio.
- Secret scan, Semgrep e trivy verdes nos heads finais dos dois
  veiculos; scanner intacto, sem waiver novo.
- Specs vigentes: SECRET_ROTATION_POLICY.md, ROTACAO_SEGREDOS.md,
  INVENTARIO_FONTES_SEGREDO.md, SECRETS_MANAGER_MIGRATION.md,
  INFISICAL_SECRET_ZERO_SPEC.md.
- Pendente G7 Marcelo: ativacao Infisical, migracao de segredo real,
  rotacao secret-zero, BYOK producao. Custodia: Marcelo + Safira 98.
- Cards restantes: 3 SONAR_HOST_URL, 4 custodia secret-zero,
  5 backup/restore sintetico, 6 projetos/identidade maquina,
  7 BYOK desenho, 8 rotacao dual-key sintetica, 10 gate inventario CI.
