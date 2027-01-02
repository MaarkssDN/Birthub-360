#!/usr/bin/env node
/**
 * Envio do push sintético de homologação S1/S2 (spike, R$ 0).
 *
 * Uso (Paco, depois que o Marcelo devolve a assinatura do aparelho):
 *   VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:... \
 *     node sendTestPush.mjs --subscription /caminho/fora-do-repo/sub.json
 *   node sendTestPush.mjs --subscription sub.json --dry-run   # valida, não envia
 *   node sendTestPush.mjs --gen-keys /caminho/fora-do-repo/vapid-test.json
 *
 * Regras: payload genérico sem dado de cliente; endpoint nunca é impresso
 * inteiro (só hash curto); chave privada nunca entra no repo nem no log.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function montarPayload(agora = new Date()) {
  return {
    title: 'Birth Hub 360',
    body: 'Você tem uma nova notificação.',
    url: '/app',
    sentAt: agora.toISOString(),
  };
}

export function validarAssinatura(sub) {
  if (!sub || typeof sub.endpoint !== 'string' || !sub.endpoint.startsWith('https://')) {
    throw new Error('assinatura sem endpoint https');
  }
  if (!sub.keys || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string') {
    throw new Error('assinatura sem keys.p256dh/auth');
  }
  return sub;
}

export function hashEndpoint(endpoint) {
  return createHash('sha256').update(endpoint).digest('hex').slice(0, 12);
}

async function main(argv) {
  const arg = (nome) => {
    const i = argv.indexOf(nome);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const { createRequire } = await import('node:module');
  const webpush = createRequire(import.meta.url)('web-push');

  const destinoChaves = arg('--gen-keys');
  if (destinoChaves) {
    const destino = resolve(destinoChaves);
    if (destino.includes('blueprint-webpush-paco')) {
      throw new Error('chave privada de teste não pode ficar dentro do clone/repo');
    }
    const chaves = webpush.generateVAPIDKeys();
    writeFileSync(destino, JSON.stringify(chaves, null, 2), { mode: 0o600 });
    console.log(`chaves de teste gravadas fora do repo (0600). Pública p/ a página:\n${chaves.publicKey}`);
    return;
  }

  const caminhoSub = arg('--subscription');
  if (!caminhoSub) throw new Error('informe --subscription <arquivo.json> ou --gen-keys <arquivo>');
  const sub = validarAssinatura(JSON.parse(readFileSync(caminhoSub, 'utf8')));
  const payload = montarPayload();
  console.log(`endpoint hash=${hashEndpoint(sub.endpoint)} payload=${JSON.stringify(payload)}`);
  if (argv.includes('--dry-run')) {
    console.log('dry-run: nada enviado.');
    return;
  }
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) {
    throw new Error('defina VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e VAPID_SUBJECT (fora do repo)');
  }
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  const inicio = Date.now();
  const resposta = await webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 3600 });
  console.log(`enviado: status=${resposta.statusCode} em ${Date.now() - inicio}ms (aceite do push service; toque no aparelho é conferência do Marcelo)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((erro) => {
    console.error(`falhou: ${erro.message}`);
    process.exitCode = 1;
  });
}
