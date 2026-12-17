import { Pool } from 'pg';
// better-auth hasheia senhas com scrypt (via @better-auth/utils/password), não bcrypt — usar o
// hash da própria lib é obrigatório para que authClient.signIn.email() aceite a senha gerada aqui.
import { hashPassword } from 'better-auth/crypto';
import { v4 as uuidv4 } from 'uuid';
import crypto from 'node:crypto';
import * as dotenv from 'dotenv';
import { assertProductionGuard } from './scripts/lib/prodGuard.js';
dotenv.config();

// B-06: guarda unificada (NODE_ENV + host) ANTES de conectar/ligar bypass de RLS.
// Opt-in específico: ALLOW_PROD_SEED=seed-users (o genérico 'true' não vale mais).
assertProductionGuard('seed-users');

// Script de provisionamento manual de usuários. NUNCA hardcode senhas reais aqui —
// elas ficariam expostas em texto puro no histórico do Git permanentemente. Em vez
// disso, cada execução gera uma senha aleatória forte por usuário (ou usa a senha
// informada via variável de ambiente), que é impressa uma única vez no terminal
// para ser repassada ao usuário por um canal seguro (gerenciador de senhas, etc).
const pool = new Pool({
    connectionString: process.env.DATABASE_URL
});

// Script administrativo: roda fora do contexto de requisição HTTP, então não há
// tenant logado para o RLS comparar via app.current_tenant_id. Usa o mesmo bypass
// explícito que src/lib/prisma.ts usa para operações internas (ver set_config ali).
const client = await pool.connect();
await client.query("SELECT set_config('app.bypass_rls', 'on', FALSE);");

function generateRandomPassword(): string {
    return crypto.randomBytes(18).toString('base64url');
}

interface SeedUserDefinition {
    name: string;
    email: string;
    role: string;
    /** Nome da variável de ambiente que pode fornecer uma senha específica para este usuário. Opcional. */
    passwordEnvVar?: string;
    /**
     * E-mail de um usuário já existente cuja organização este usuário deve integrar, em vez de
     * fundar uma organização nova e ficar sozinho nela. Resolvido em runtime (nunca um id fixo
     * aqui) para o script continuar funcionando igual em qualquer banco (dev, staging, prod) desde
     * que o e-mail referenciado já exista lá.
     */
    joinOrganizationOfEmail?: string;
}

// `role` precisa bater exatamente com as chaves de ROLE_HIERARCHY (src/lib/auth/authorization.ts:
// 'ADMIN'|'GESTOR'|'VENDEDOR'|'VISUALIZADOR', tudo maiúsculo). `hasRequiredRole`/`isKnownRole`
// fazem lookup case-sensitive nesse objeto — um valor como 'admin' (minúsculo) é gravado no banco
// sem erro, mas nunca satisfaz nenhuma checagem de RBAC (cai no fallback `?? 0`, mais restrito que
// VISUALIZADOR). Bug real encontrado aqui: este script gravava 'admin' minúsculo.
const USERS: SeedUserDefinition[] = [
    { name: '[DEMO-SYNTHETIC] Admin Demo', email: 'admin@demo.birthub360.online', role: 'ADMIN', passwordEnvVar: 'SEED_PASSWORD_DEMO_ADMIN' },
    { name: '[DEMO-SYNTHETIC] Closer Demo', email: 'closer@demo.birthub360.online', role: 'VENDEDOR', passwordEnvVar: 'SEED_PASSWORD_DEMO_CLOSER', joinOrganizationOfEmail: 'admin@demo.birthub360.online' },
    { name: '[DEMO-SYNTHETIC] SDR Demo', email: 'sdr@demo.birthub360.online', role: 'VENDEDOR', passwordEnvVar: 'SEED_PASSWORD_DEMO_SDR', joinOrganizationOfEmail: 'admin@demo.birthub360.online' },
    { name: '[DEMO-SYNTHETIC] Gestor Demo', email: 'gestor@demo.birthub360.online', role: 'GESTOR', passwordEnvVar: 'SEED_PASSWORD_DEMO_GESTOR', joinOrganizationOfEmail: 'admin@demo.birthub360.online' },
];

async function seed() {
    // Guarda já aplicada no topo do módulo, antes da conexão (B-06).

    const generatedCredentials: Array<{ email: string; password: string }> = [];

    for (const u of USERS) {
        try {
            // B-06/idempotência: cada usuário em transação — falha parcial não deixa org/usuário órfãos.
            await client.query('BEGIN');
            const password = (u.passwordEnvVar && process.env[u.passwordEnvVar]) || generateRandomPassword();
            const orgId = uuidv4();
            const userId = uuidv4();
            const accountId = uuidv4();
            const hashedPassword = await hashPassword(password);

            // Check if user exists
            const res = await client.query('SELECT id FROM "user" WHERE email = $1', [u.email]);
            if (res.rows.length > 0) {
                // Só reseta a senha quando o operador forneceu uma explicitamente via
                // `passwordEnvVar` — nunca por padrão. Um usuário que já existe (ex.: alguém
                // promovendo o próprio papel para ADMIN) provavelmente não quer a senha que já usa
                // trocada por uma gerada aleatoriamente sem aviso.
                const explicitPassword = u.passwordEnvVar && process.env[u.passwordEnvVar];
                if (explicitPassword) {
                    // Só o NOME da env var é logado (ex.: "SEED_PASSWORD_DEMO_ADMIN"), nunca
                    // process.env[u.passwordEnvVar] — a checagem de taint do CodeQL segue
                    // `explicitPassword` (calculada a partir do valor sensível) até este
                    // console.log próximo, mas o valor em si não é interpolado aqui. O valor real
                    // só é impresso mais abaixo, no bloco de credenciais geradas — impressão
                    // intencional, é o mecanismo de entrega segura deste script (ver docstring no
                    // topo do arquivo). Achado do CodeQL tratado via paths-ignore em
                    // .github/codeql/codeql-config.yml (comentário de supressão por linha
                    // confirmado sem efeito neste repositório).
                    console.log(`User ${u.email} already exists — updating password (from ${u.passwordEnvVar}) and role...`);
                    await client.query('UPDATE account SET password = $1 WHERE "userId" = $2 AND "providerId" = $3', [hashedPassword, res.rows[0].id, 'credential']);
                    generatedCredentials.push({ email: u.email, password });
                } else {
                    console.log(`User ${u.email} already exists — updating role only (current password preserved).`);
                }
                await client.query('UPDATE "user" SET role = $1 WHERE id = $2', [u.role, res.rows[0].id]);
                await client.query('COMMIT');
                continue;
            }

            let targetOrgId = orgId;
            if (u.joinOrganizationOfEmail) {
                const orgRes = await client.query('SELECT "organizationId" FROM "user" WHERE email = $1', [u.joinOrganizationOfEmail]);
                if (orgRes.rows.length === 0 || !orgRes.rows[0].organizationId) {
                    console.error(`Não encontrei a organização de ${u.joinOrganizationOfEmail} (referenciada por ${u.email}). Rode o seed desse usuário primeiro. Pulando ${u.email}.`);
                    await client.query('ROLLBACK');
                    continue;
                }
                targetOrgId = orgRes.rows[0].organizationId;
            } else {
                // Create organization
                await client.query('INSERT INTO "Organization" (id, name, "updatedAt") VALUES ($1, $2, NOW())', [orgId, `${u.name}'s Organization`]);
            }

            // Create user
            await client.query('INSERT INTO "user" (id, name, email, role, "organizationId", "emailVerified", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, NOW())',
                [userId, u.name, u.email, u.role, targetOrgId, true]);

            // Create account
            // Bug real encontrado em sessão de debug (11/09/2026): better-auth exige accountId ===
            // userId para o provider "credential" (confirmado comparando com uma conta que já
            // logava de verdade) — accountId = e-mail parecia razoável mas faz sign-in/email falhar
            // sempre com "Invalid email or password", mesmo com hash de senha correto.
            await client.query('INSERT INTO account (id, "accountId", "providerId", "userId", password, "updatedAt") VALUES ($1, $2, $3, $4, $5, NOW())',
                [accountId, userId, 'credential', userId, hashedPassword]);

            await client.query('COMMIT');
            generatedCredentials.push({ email: u.email, password });
            console.log(`Created user: ${u.email}`);
        } catch (err) {
            await client.query('ROLLBACK').catch(() => undefined);
            console.error(`Failed to create user ${u.email}:`, err);
        }
    }

    // B-06: credenciais geradas só são impressas com opt-in explícito
    // SEED_PRINT_CREDENTIALS=true (terminal manual seguro). Sem isso, defina as
    // variáveis SEED_PASSWORD_DEMO_* no ambiente para conhecer as senhas.
    if (generatedCredentials.length > 0 && process.env.SEED_PRINT_CREDENTIALS !== 'true') {
        console.log(`\n${generatedCredentials.length} credencial(is) gerada(s) NÃO exibida(s). Defina SEED_PASSWORD_DEMO_* ou rode com SEED_PRINT_CREDENTIALS=true em terminal seguro.`);
    } else if (generatedCredentials.length > 0) {
        console.log('\n=== Credenciais geradas nesta execução (repasse por canal seguro; não ficam salvas em nenhum arquivo) ===');
        for (const { email, password } of generatedCredentials) {
            // Intencional, não um vazamento: este script existe justamente para imprimir a senha
            // gerada UMA vez no terminal, pra ser repassada ao titular por canal seguro
            // (gerenciador de senhas etc.) — ver docstring no topo do arquivo. Nunca grava em
            // arquivo/log persistente, só stdout desta execução manual. Achado do CodeQL tratado
            // via paths-ignore em .github/codeql/codeql-config.yml.
            console.log(`${email} -> ${password}`);
        }
        console.log('=== Fim da lista de credenciais ===\n');
    }
}

seed().finally(() => {
    client.release();
    return pool.end();
}).then(() => {
    console.log('Done');
    process.exit(0);
});
