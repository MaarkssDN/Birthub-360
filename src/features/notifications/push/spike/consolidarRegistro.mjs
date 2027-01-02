#!/usr/bin/env node
/**
 * Consolida o JSON exportado pela página de homologação (S1–S4).
 * Uso: node consolidarRegistro.mjs <registro-exportado.json>
 * Regras: aprovação independente por plataforma; "aprovada" sem resultado
 * "passou" é inconsistência; S3/S4 posteriores não bloqueiam S1/S2;
 * pendente/não-executado nunca conta como aprovado.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const PLATAFORMAS = {
  S1: { rotulo: 'Chrome Desktop', etapa: 'imediata' },
  S2: { rotulo: 'Chrome Android', etapa: 'imediata' },
  S3: { rotulo: 'Safari macOS', etapa: 'posterior' },
  S4: { rotulo: 'iOS PWA instalada', etapa: 'posterior' },
};

export function consolidar(exportado) {
  const registro = exportado?.registro;
  if (!registro || typeof registro !== 'object') throw new Error('JSON sem campo "registro"');
  const linhas = [];
  const inconsistencias = [];
  for (const [p, meta] of Object.entries(PLATAFORMAS)) {
    const r = registro[p];
    if (!r) { inconsistencias.push(`${p}: ausente no registro`); continue; }
    if (r.aprovacao === 'aprovada' && r.resultado !== 'passou') {
      inconsistencias.push(`${p}: aprovada sem resultado "passou" (${r.resultado})`);
    }
    linhas.push({
      plataforma: p, rotulo: meta.rotulo, etapa: meta.etapa,
      resultado: r.resultado, aprovacao: r.aprovacao,
      latenciaMs: r.latenciaMs ?? null, observacoes: r.observacoes ?? '',
    });
  }
  const imediatas = linhas.filter((l) => l.etapa === 'imediata');
  const prontasParaDecisao = imediatas.every((l) => ['passou', 'falhou'].includes(l.resultado));
  const canais = exportado.canaisPreservados ?? {};
  return {
    linhas,
    inconsistencias,
    canaisPreservados: { inAppSse: !!canais.inAppSse, emailWhatsapp: !!canais.emailWhatsapp },
    prontasParaDecisaoS1S2: prontasParaDecisao && inconsistencias.length === 0,
    pendencias: imediatas.filter((l) => !['passou', 'falhou'].includes(l.resultado)).map((l) => l.plataforma),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const caminho = process.argv[2];
    if (!caminho) throw new Error('informe o JSON exportado pela página');
    const resumo = consolidar(JSON.parse(readFileSync(caminho, 'utf8')));
    for (const l of resumo.linhas) {
      console.log(`${l.plataforma} ${l.rotulo} (${l.etapa}): resultado=${l.resultado} aprovação=${l.aprovacao} latência=${l.latenciaMs ?? '—'}ms`);
    }
    console.log(`canais preservados: in-app/SSE=${resumo.canaisPreservados.inAppSse} e-mail/WhatsApp=${resumo.canaisPreservados.emailWhatsapp}`);
    for (const i of resumo.inconsistencias) console.log(`INCONSISTÊNCIA: ${i}`);
    console.log(resumo.prontasParaDecisaoS1S2
      ? 'S1/S2 prontas p/ decisão de aprovação por plataforma.'
      : `S1/S2 ainda não decidíveis; pendências: ${resumo.pendencias.join(', ') || 'inconsistências acima'}.`);
    if (resumo.inconsistencias.length) process.exitCode = 1;
  } catch (erro) {
    console.error(`falhou: ${erro.message}`);
    process.exitCode = 1;
  }
}
