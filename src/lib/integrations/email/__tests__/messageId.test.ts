import { describe, expect, it } from 'vitest';
import { normalizeMessageId } from '../messageId.js';

describe('normalizeMessageId (55 Ícaro — dedup/threading)', () => {
  it('colchetes do SMTP e forma do parser MIME caem na mesma chave', () => {
    expect(normalizeMessageId('<abc123@smtp.example.com>')).toBe('abc123@smtp.example.com');
    expect(normalizeMessageId('abc123@smtp.example.com')).toBe('abc123@smtp.example.com');
    expect(normalizeMessageId('  < abc123@smtp.example.com >  ')).toBe(
      'abc123@smtp.example.com',
    );
  });

  it('largura total e zero-width de cópia não criam identidade fantasma', () => {
    expect(normalizeMessageId('＜ａｂｃ１２３＠ｓｍｔｐ.example.com＞')).toBe(
      'abc123@smtp.example.com',
    );
    expect(normalizeMessageId('<abc\u200B123@smtp.example.com>')).toBe(
      'abc123@smtp.example.com',
    );
  });

  it('preserva caixa e chaves sintéticas de disparo', () => {
    expect(normalizeMessageId('<AbC@SMTP.example.com>')).toBe('AbC@SMTP.example.com');
    expect(normalizeMessageId('cadence:run-1:2')).toBe('cadence:run-1:2');
    expect(normalizeMessageId('imap:42:7')).toBe('imap:42:7');
    expect(normalizeMessageId('cold-email:campaign-1:lead@example.com')).toBe(
      'cold-email:campaign-1:lead@example.com',
    );
  });

  it('ausente ou só colchetes vira null', () => {
    expect(normalizeMessageId(null)).toBeNull();
    expect(normalizeMessageId(undefined)).toBeNull();
    expect(normalizeMessageId('   ')).toBeNull();
    expect(normalizeMessageId('<>')).toBeNull();
    expect(normalizeMessageId('< >')).toBeNull();
  });
});
