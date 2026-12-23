import { describe, expect, it } from 'vitest';
import { CallRecordService } from '../callRecord.service.js';
import {
  InMemoryCallRecordRepository,
  PrismaCallRecordRepository,
} from '../../infra/PrismaCallRecordRepository.js';

describe('Trilha C.3 — CallRecordService: Sentimento, Diarização e Mascaramento PII', () => {
  it('classifica sentimento positivo e captura gatilhos comerciais', () => {
    const service = new CallRecordService();
    const transcript = 'Adorei a demonstração, achei excelente e vamos fechar o contrato hoje.';

    const result = service.analyzeSentiment(transcript);
    expect(result.sentiment).toBe('POSITIVO');
    expect(result.score).toBeGreaterThan(0.2);
    expect(result.keyPhrases).toContain('excelente');
    expect(result.keyPhrases).toContain('vamos fechar');
  });

  it('classifica sentimento negativo quando há objeções e reclamações', () => {
    const service = new CallRecordService();
    const transcript = 'Achei o valor muito caro e estou insatisfeito com o atendimento anterior.';

    const result = service.analyzeSentiment(transcript);
    expect(result.sentiment).toBe('NEGATIVO');
    expect(result.score).toBeLessThan(-0.2);
    expect(result.keyPhrases).toContain('muito caro');
    expect(result.keyPhrases).toContain('insatisfeito');
  });

  it('separa turnos de locutor (diarização) com redação de PII nos turnos', () => {
    const service = new CallRecordService();
    const rawTranscript = [
      'Vendedor: Olá João, meu CPF é 123.456.789-00, como posso ajudar?',
      'Cliente: Olá, meu telefone para contato é (11) 98765-4321 e gostei muito da proposta.',
    ].join('\n');

    const turns = service.parseDiarizedTurns(rawTranscript);

    expect(turns).toHaveLength(2);
    expect(turns[0].speaker).toBe('SELLER');
    expect(turns[0].text).toContain('[REDACTED_CPF]');
    expect(turns[0].text).not.toContain('123.456.789-00');

    expect(turns[1].speaker).toBe('CUSTOMER');
    expect(turns[1].text).toContain('[REDACTED_PHONE]');
    expect(turns[1].text).not.toContain('98765-4321');
  });

  it('persiste registro de chamada completo com telemetria, sentimento e diarização', async () => {
    const repo = new InMemoryCallRecordRepository();
    const service = new CallRecordService(repo);

    const record = await service.recordCallTelemetry({
      organizationId: 'org-voice-1',
      callId: 'call-100',
      sellerId: 'seller-42',
      customerRef: 'lead-99',
      durationMs: 180000,
      aiLatencyMs: 320,
      rawTranscript: 'Vendedor: Excelente conversa!\nCliente: Perfeito, vamos fechar!',
      talkRatioSeller: 0.45,
      talkRatioCustomer: 0.55,
    });

    expect(record.organizationId).toBe('org-voice-1');
    expect(record.callId).toBe('call-100');
    expect(record.sentiment).toBe('POSITIVO');
    expect(record.diarizedTurns).toHaveLength(2);
    expect(record.diarizedTurns?.[0].speaker).toBe('SELLER');
    expect(record.diarizedTurns?.[1].speaker).toBe('CUSTOMER');
  });

  it('PrismaCallRecordRepository é fail-closed, sem fingir persistência durável', async () => {
    const repo = new PrismaCallRecordRepository();
    expect(repo.persistence).toBe('not-implemented');
    await expect(repo.findByCallId('org-1', 'call-1')).rejects.toThrow(/não implementado/);
    await expect(repo.listByOrganization('org-1')).rejects.toThrow(/não implementado/);
  });

  it('repositório em memória se declara efêmero e respeita teto FIFO', async () => {
    const repo = new InMemoryCallRecordRepository({ maxRecords: 2 });
    expect(repo.persistence).toBe('in-memory-ephemeral');
    const service = new CallRecordService(repo);
    const base = {
      organizationId: 'org-voice-1',
      sellerId: 'seller-42',
      customerRef: 'lead-99',
      durationMs: 1000,
      aiLatencyMs: 10,
      rawTranscript: 'Cliente: Perfeito!',
      talkRatioSeller: 0.5,
      talkRatioCustomer: 0.5,
    };
    await service.recordCallTelemetry({ ...base, callId: 'call-a' });
    await service.recordCallTelemetry({ ...base, callId: 'call-b' });
    await service.recordCallTelemetry({ ...base, callId: 'call-c' });
    expect(await repo.findByCallId('org-voice-1', 'call-a')).toBeNull();
    expect(await repo.listByOrganization('org-voice-1')).toHaveLength(2);
  });

  it('redige PII também nos diarizedTurns fornecidos pelo caller', async () => {
    const repo = new InMemoryCallRecordRepository();
    const service = new CallRecordService(repo);
    const record = await service.recordCallTelemetry({
      organizationId: 'org-voice-1',
      callId: 'call-pii',
      sellerId: 'seller-42',
      customerRef: 'lead-99',
      durationMs: 1000,
      aiLatencyMs: 10,
      rawTranscript: 'Cliente: ok',
      talkRatioSeller: 0.5,
      talkRatioCustomer: 0.5,
      diarizedTurns: [{ speaker: 'CUSTOMER', text: 'Meu CPF é 123.456.789-00' }],
    });
    expect(record.diarizedTurns?.[0].text).toContain('[REDACTED_CPF]');
    expect(record.diarizedTurns?.[0].text).not.toContain('123.456.789-00');
  });

  it('negação antes do gatilho não pontua ("não foi excelente", "não é caro")', () => {
    const service = new CallRecordService();
    expect(service.analyzeSentiment('Não foi excelente o atendimento.').sentiment).not.toBe(
      'POSITIVO',
    );
    const ok = service.analyzeSentiment('Não é caro, gostei muito da proposta.');
    expect(ok.keyPhrases).not.toContain('caro');
    expect(ok.sentiment).toBe('POSITIVO');
    // Gatilho que já embute a negação continua valendo.
    expect(service.analyzeSentiment('Não quero continuar.').sentiment).toBe('NEGATIVO');
  });

  it('valida entrada e clampa sentimentScore do caller', async () => {
    const service = new CallRecordService(new InMemoryCallRecordRepository());
    const base = {
      organizationId: 'org-voice-1',
      callId: 'call-validacao',
      sellerId: 'seller-42',
      customerRef: 'lead-99',
      durationMs: 1000,
      aiLatencyMs: 10,
      rawTranscript: 'Cliente: Perfeito!',
      talkRatioSeller: 0.5,
      talkRatioCustomer: 0.5,
    };
    await expect(service.recordCallTelemetry({ ...base, sellerId: ' ' })).rejects.toThrow(
      /sellerId/,
    );
    await expect(
      service.recordCallTelemetry({ ...base, durationMs: Number.NaN }),
    ).rejects.toThrow(/durationMs/);
    const record = await service.recordCallTelemetry({ ...base, sentimentScore: 42 });
    expect(record.sentimentScore).toBe(1);
  });
});
