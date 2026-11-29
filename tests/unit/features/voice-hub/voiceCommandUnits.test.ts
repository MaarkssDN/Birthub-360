import { describe, expect, it } from 'vitest';
import { parseVoiceTranscript } from '@/features/voice-hub/commands/intent.parser';
import { authorizeVoiceCommand } from '@/features/voice-hub/commands/permission.guard';
import { VoiceCommandConfirmationManager } from '@/features/voice-hub/commands/confirmation.manager';
import type { VoiceCommandPayload } from '@/features/voice-hub/commands/command.processor';

// ONDA-023 / GAP-ONDA008-05 — pipeline de comandos de voz (B-07): intent.parser,
// permission.guard e confirmation.manager já eram exercidos indiretamente pelo
// router/contract tests, mas sem specs dedicadas das unidades. Estes testes
// cobrem os caminhos negativos e de borda de cada unidade isoladamente:
// comando vazio/não reconhecido/ambíguo/incompleto, matriz papel×comando e
// confirmação de uso único com TTL.

describe('parseVoiceTranscript — classificação honesta', () => {
  it('transcrição vazia ou só espaços → unrecognized (nunca chuta intenção)', () => {
    expect(parseVoiceTranscript('').status).toBe('unrecognized');
    expect(parseVoiceTranscript('   \n\t ').status).toBe('unrecognized');
  });

  it('fala sem ação executável → unrecognized com motivo legível', () => {
    const r = parseVoiceTranscript('como está o tempo hoje');
    expect(r.status).toBe('unrecognized');
    expect(r.reason).toContain('Não foi possível reconhecer');
  });

  it('dois intents no mesmo turno → ambiguous com candidatos, nunca escolha arbitrária', () => {
    const r = parseVoiceTranscript('criar um lead e agendar reunião amanhã');
    expect(r.status).toBe('ambiguous');
    expect(r.candidates).toEqual(expect.arrayContaining(['create_lead', 'schedule_meeting']));
    expect(r.intent).toBeUndefined();
  });

  it('create_lead sem nome → incomplete listando leadName ausente', () => {
    const r = parseVoiceTranscript('criar lead');
    expect(r.status).toBe('incomplete');
    expect(r.missingSlots).toContain('leadName');
  });

  it('update_deal_stage completo extrai dealId e stage', () => {
    const r = parseVoiceTranscript('mover o negócio id: DEAL-9 para Ganho');
    expect(r.status).toBe('parsed');
    expect(r.intent?.type).toBe('update_deal_stage');
    expect(r.intent?.parameters.dealId).toBe('DEAL-9');
    expect(r.intent?.parameters.stage).toBeTruthy();
  });

  it('schedule_meeting sem data → incomplete com dateTime ausente', () => {
    const r = parseVoiceTranscript('agendar reunião');
    expect(r.status).toBe('incomplete');
    expect(r.missingSlots).toContain('dateTime');
  });

  it('schedule_meeting com data relativa → parsed', () => {
    const r = parseVoiceTranscript('agendar reunião amanhã');
    expect(r.status).toBe('parsed');
    expect(r.intent?.type).toBe('schedule_meeting');
    expect(r.intent?.parameters.dateTime).toBe('amanhã');
  });

  it('log_activity com descrição → parsed; sem descrição → incomplete', () => {
    const ok = parseVoiceTranscript('registrar atividade descrição: liguei com o cliente');
    expect(ok.status).toBe('parsed');
    expect(ok.intent?.type).toBe('log_activity');

    const missing = parseVoiceTranscript('registrar atividade');
    expect(missing.status).toBe('incomplete');
    expect(missing.missingSlots).toContain('description');
  });

  it('case-insensitive e acentos: "AGENDA REUNIAO" em caixa alta funciona', () => {
    const r = parseVoiceTranscript('AGENDAR REUNIAO AMANHA');
    expect(['parsed', 'incomplete']).toContain(r.status); // nunca unrecognized por caixa/acento
    expect(r.intent?.type ?? r.candidates).toBeTruthy();
  });
});

describe('authorizeVoiceCommand — matriz papel × comando (negação explícita)', () => {
  const actor = (role: 'viewer' | 'agent' | 'manager' | 'admin') => ({
    userId: 'u1',
    organizationId: 'org-1',
    role,
  });

  it('viewer não executa NENHUM comando de voz', () => {
    for (const type of [
      'create_lead',
      'log_activity',
      'schedule_meeting',
      'update_deal_stage',
      'generic_action',
    ] as const) {
      const r = authorizeVoiceCommand(actor('viewer'), type);
      expect(r.allowed, type).toBe(false);
      expect(r.reason).toContain('Permissão negada');
    }
  });

  it('agent executa comandos operacionais mas NÃO update_deal_stage nem generic_action', () => {
    expect(authorizeVoiceCommand(actor('agent'), 'create_lead').allowed).toBe(true);
    expect(authorizeVoiceCommand(actor('agent'), 'log_activity').allowed).toBe(true);
    expect(authorizeVoiceCommand(actor('agent'), 'schedule_meeting').allowed).toBe(true);
    expect(authorizeVoiceCommand(actor('agent'), 'update_deal_stage').allowed).toBe(false);
    expect(authorizeVoiceCommand(actor('agent'), 'generic_action').allowed).toBe(false);
  });

  it('manager pode update_deal_stage mas não generic_action (exige admin)', () => {
    expect(authorizeVoiceCommand(actor('manager'), 'update_deal_stage').allowed).toBe(true);
    expect(authorizeVoiceCommand(actor('manager'), 'generic_action').allowed).toBe(false);
  });

  it('admin executa todos; papel desconhecido (runtime) é negado por rank 0', () => {
    expect(authorizeVoiceCommand(actor('admin'), 'generic_action').allowed).toBe(true);
    const bogus = authorizeVoiceCommand(
      { userId: 'u', organizationId: 'o', role: 'superuser' as never },
      'create_lead',
    );
    expect(bogus.allowed).toBe(false);
  });
});

describe('VoiceCommandConfirmationManager — uso único e TTL', () => {
  const payload = (commandId: string): VoiceCommandPayload => ({
    commandId,
    type: 'update_deal_stage',
    organizationId: 'org-1',
    userId: 'u1',
    parameters: { dealId: 'd1', stage: 'Ganho' },
  });

  function managerWithClock(start = 1_000_000) {
    let now = start;
    return {
      mgr: new VoiceCommandConfirmationManager({ ttlMs: 2_000, now: () => now }),
      advance: (ms: number) => {
        now += ms;
      },
    };
  }

  it('consume retorna found na primeira vez e not_found na segunda (uso único)', () => {
    const { mgr } = managerWithClock();
    const pending = mgr.create(payload('cmd-1'));
    const first = mgr.consume(pending.confirmationId);
    expect(first.status).toBe('found');
    expect(mgr.consume(pending.confirmationId).status).toBe('not_found');
  });

  it('confirmação expirada NUNCA executa — consume descarta e reporta expired', () => {
    const { mgr, advance } = managerWithClock();
    const pending = mgr.create(payload('cmd-2'));
    advance(2_001); // além do TTL de 2000ms
    const r = mgr.consume(pending.confirmationId);
    expect(r.status).toBe('expired');
    expect(mgr.size).toBe(0);
  });

  it('peek não consome; cancel descarta sem executar', () => {
    const { mgr } = managerWithClock();
    const p1 = mgr.create(payload('cmd-3'));
    const p2 = mgr.create(payload('cmd-4'));
    expect(mgr.peek(p1.confirmationId)?.command.commandId).toBe('cmd-3');
    expect(mgr.consume(p1.confirmationId).status).toBe('found'); // peek não consumiu
    expect(mgr.cancel(p2.confirmationId)).toBe(true);
    expect(mgr.consume(p2.confirmationId).status).toBe('not_found');
    expect(mgr.cancel('inexistente')).toBe(false);
  });

  it('peek de confirmação expirada remove e devolve undefined (higiene)', () => {
    const { mgr, advance } = managerWithClock();
    const pending = mgr.create(payload('cmd-5'));
    advance(5_000);
    expect(mgr.peek(pending.confirmationId)).toBeUndefined();
    expect(mgr.size).toBe(0);
  });
});
