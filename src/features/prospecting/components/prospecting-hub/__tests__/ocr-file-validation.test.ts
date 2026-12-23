import { describe, expect, it } from 'vitest';
import { OCR_MAX_IMAGE_BYTES, validateOcrImageFile } from '../OcrCapturePanel.js';

describe('validateOcrImageFile (id4321)', () => {
  it('aceita jpeg/png/webp dentro do limite', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
      expect(validateOcrImageFile({ name: 'foto', size: 1024, type })).toBeNull();
    }
    expect(
      validateOcrImageFile({ name: 'foto.jpg', size: OCR_MAX_IMAGE_BYTES, type: 'image/jpeg' }),
    ).toBeNull();
  });

  it('rejeita tipo fora do accept (drag-drop/paste contornam o accept)', () => {
    expect(validateOcrImageFile({ name: 'doc.pdf', size: 1024, type: 'application/pdf' })).toMatch(
      /JPEG, PNG ou WebP/,
    );
    expect(validateOcrImageFile({ name: 'anim.gif', size: 1024, type: 'image/gif' })).toMatch(
      /não suportado/,
    );
  });

  it('rejeita acima de 8 MB e arquivo vazio', () => {
    expect(
      validateOcrImageFile({ name: 'foto.png', size: OCR_MAX_IMAGE_BYTES + 1, type: 'image/png' }),
    ).toMatch(/limite é 8 MB/);
    expect(validateOcrImageFile({ name: 'foto.png', size: 0, type: 'image/png' })).toMatch(/vazio/);
  });

  it('sem MIME, aceita pela extensão conhecida e rejeita o resto', () => {
    expect(validateOcrImageFile({ name: 'FOTO.WEBP', size: 10, type: '' })).toBeNull();
    expect(validateOcrImageFile({ name: 'foto.bmp', size: 10, type: '' })).toMatch(/não suportado/);
  });
});
