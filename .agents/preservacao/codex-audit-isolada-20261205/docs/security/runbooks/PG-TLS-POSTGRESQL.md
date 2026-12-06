# Runbook — PostgreSQL TLS e `PGSSLROOTCERT`

**Escopo:** DEM-20261123-001 / P0-02. Documenta o comportamento implementado no candidato `c286185c`.

## Modelo implementado

- Host vazio em `DATABASE_URL`/`DIRECT_URL` conta como **remoto** para fins de TLS (host omitido não pode ser tratado como localhost implícito).
- Campos `sslcert`/`sslkey` são preservados; `PGSSLROOTCERT` tem **precedência** sobre o certificado embutido na connection string.
- Decisão de TLS usa o parser do `pg` (sem instanciar `pg.Client` desnecessariamente); atributos `on*` só contam como nome de atributo, não como host.

## Variáveis relevantes

| Variável | Função |
|---|---|
| `DATABASE_URL` / `DIRECT_URL` | URL de conexão; `sslmode`, `sslrootcert` suportados |
| `PGSSLROOTCERT` | Caminho do CA bundle (PEM) — **sobrepõe** `sslrootcert` da URL |
| `PGSSLMODE` | `verify-ca` / `verify-full` recomendados em produção |
| `PGSSLKEY` / `PGSSLCERT` | Certificado de cliente, quando exigido pelo servidor |

## CA privada

Para CA privada (não pública): exportar a cadeia da CA em PEM único e apontar `PGSSLROOTCERT` para ela. O `pg` valida hostname conforme `sslmode`:

- `verify-ca`: valida cadeia, **não** valida hostname.
- `verify-full`: valida cadeia **e** hostname — usar quando o certificado do servidor cobre o nome de conexão.

## Validação executada (evidência)

- `gate-linux-pg-tls.log`: TLS real com `pg`/PostgreSQL — EXIT 0.
- `gate-linux-live-nginx-final.log`: borda nginx + Better Auth + PG sintético — EXIT 0.

## Teste de validação de hostname (reproduzível)

```bash
# 1. Gerar CA + cert de servidor para CN=meu-host (SAN correspondente)
openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.crt -days 365 -subj "/CN=Test CA"
openssl req -newkey rsa:2048 -nodes -keyout srv.key -out srv.csr -subj "/CN=meu-host"
openssl x509 -req -in srv.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out srv.crt -days 365 \
  -extfile <(printf "subjectAltName=DNS:meu-host")

# 2. Apontar PGSSLROOTCERT e conectar com sslmode=verify-full
PGSSLROOTCERT=$PWD/ca.crt \
DATABASE_URL='postgresql://user:pass@meu-host:5432/db?sslmode=verify-full' \
node -e "const {Client}=require('pg');const c=new Client({connectionString:process.env.DATABASE_URL});c.connect().then(()=>c.query('select 1')).then(()=>{console.log('TLS verify-full OK');process.exit(0)}).catch(e=>{console.error('FALHOU:',e.message);process.exit(1)})"

# 3. Negativo: sslmode=verify-full com hostname divergente deve falhar
#    (trocar meu-host por outro nome no CN/SAN e repetir — esperado: certificate hostname mismatch)
```

## Pendências

- Execução formal do runbook em staging com CA privada real (não só fixtures).
- Documentar rotação do CA bundle (`PGSSLROOTCERT`) junto ao plano de rotação de segredos.
