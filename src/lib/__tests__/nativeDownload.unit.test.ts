import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  isNativePlatform: vi.fn(() => false),
  isPluginAvailable: vi.fn(() => true),
  writeFile: vi.fn(async () => ({ uri: 'file:///cache/Cache/exports/out.csv' })),
  readdir: vi.fn(async () => ({ files: [] as Array<{ name: string; type: string }> })),
  deleteFile: vi.fn(async () => {}),
  share: vi.fn(async () => ({})),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => mocks.isNativePlatform(),
    isPluginAvailable: () => mocks.isPluginAvailable(),
  },
}));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Filesystem: { writeFile: mocks.writeFile, readdir: mocks.readdir, deleteFile: mocks.deleteFile },
}));
vi.mock('@capacitor/share', () => ({
  Share: { share: mocks.share },
}));

import { downloadBlob } from '../nativeDownload.js';

describe('downloadBlob', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isNativePlatform.mockReturnValue(false);
    mocks.isPluginAvailable.mockReturnValue(true);
    mocks.writeFile.mockResolvedValue({ uri: 'file:///cache/Cache/exports/out.csv' });
    mocks.readdir.mockResolvedValue({ files: [] });
    // jsdom não implementa createObjectURL/revokeObjectURL
    window.URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    window.URL.revokeObjectURL = vi.fn();
  });

  it('na web dispara download via Blob URL + <a download>', async () => {
    const blob = new Blob(['a,b\n1,2'], { type: 'text/csv' });
    await downloadBlob(blob, 'leads.csv');

    expect(window.URL.createObjectURL).toHaveBeenCalledWith(blob);
    expect(mocks.writeFile).not.toHaveBeenCalled();
    expect(mocks.share).not.toHaveBeenCalled();
    expect(window.URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });

  it('no app nativo grava no cache e abre a folha de compartilhamento', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    const blob = new Blob(['conteudo'], { type: 'text/plain' });
    await downloadBlob(blob, 'script.py');

    expect(mocks.writeFile).toHaveBeenCalledTimes(1);
    const writeArgs = mocks.writeFile.mock.calls[0]?.[0] as {
      path: string;
      data: string;
      directory: string;
    };
    expect(writeArgs.path).toMatch(/^exports\/.+-script\.py$/);
    expect(writeArgs.directory).toBe('CACHE');
    // payload é base64 do conteúdo ('conteudo' -> 'Y29udGV1ZG8=')
    expect(writeArgs.data).toBe('Y29udGV1ZG8=');
    expect(mocks.share).toHaveBeenCalledWith({
      title: 'script.py',
      files: ['file:///cache/Cache/exports/out.csv'],
    });
    expect(window.URL.createObjectURL).not.toHaveBeenCalled();
  });

  it('sanitiza o nome do arquivo no caminho nativo', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    await downloadBlob(new Blob(['x']), '../tmp/relatorio final (v2).csv');
    const writeArgs = mocks.writeFile.mock.calls[0]?.[0] as { path: string };
    expect(writeArgs.path.startsWith('exports/')).toBe(true);
    expect(writeArgs.path).not.toContain('..');
    expect(writeArgs.path.endsWith('.csv')).toBe(true);
  });

  it('propaga erro quando a entrega nativa falha', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.writeFile.mockRejectedValueOnce(new Error('sem espaço'));
    await expect(downloadBlob(new Blob(['x']), 'a.csv')).rejects.toThrow('sem espaço');
  });

  it('remove exports anteriores antes de gravar o novo (cache não acumula PII)', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.readdir.mockResolvedValue({
      files: [
        { name: 'antigo.csv', type: 'file' },
        { name: 'subpasta', type: 'directory' },
      ],
    });
    await downloadBlob(new Blob(['x']), 'novo.csv');
    expect(mocks.deleteFile).toHaveBeenCalledTimes(1);
    expect(mocks.deleteFile).toHaveBeenCalledWith({
      path: 'exports/antigo.csv',
      directory: 'CACHE',
    });
  });

  it('recusa arquivo acima do teto sem gravar nem compartilhar', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    const big = new Blob([new Uint8Array(50 * 1024 * 1024 + 1)]);
    await expect(downloadBlob(big, 'grande.csv')).rejects.toThrow(/grande demais/);
    expect(mocks.writeFile).not.toHaveBeenCalled();
    expect(mocks.share).not.toHaveBeenCalled();
  });

  it('plugin ausente na bridge falha com causa clara sem gravar', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.isPluginAvailable.mockReturnValue(false);
    await expect(downloadBlob(new Blob(['x']), 'a.csv')).rejects.toThrow(/indisponíveis/);
    expect(mocks.writeFile).not.toHaveBeenCalled();
  });

  it('erro no share remove o export temporário do cache', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.share.mockRejectedValueOnce(new Error('cancelado'));
    await expect(downloadBlob(new Blob(['x']), 'a.csv')).rejects.toThrow('cancelado');
    expect(mocks.deleteFile).toHaveBeenCalledWith(
      expect.objectContaining({ directory: 'CACHE' }),
    );
    const deleteArgs = mocks.deleteFile.mock.calls.at(-1)?.[0] as { path: string };
    expect(deleteArgs.path).toMatch(/^exports\/.+-a\.csv$/);
  });

  it('downloads nativos concorrentes são serializados (cleanup não apaga share aberto)', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    let releaseFirstShare: () => void = () => undefined;
    mocks.share
      .mockImplementationOnce(
        () => new Promise<void>((resolve) => { releaseFirstShare = resolve; }),
      )
      .mockResolvedValue(undefined);
    const first = downloadBlob(new Blob(['1']), 'um.csv');
    const second = downloadBlob(new Blob(['2']), 'dois.csv');
    await vi.waitFor(() => expect(mocks.share).toHaveBeenCalledTimes(1));
    // Segundo download ainda não gravou nada enquanto o primeiro compartilha.
    expect(mocks.writeFile).toHaveBeenCalledTimes(1);
    releaseFirstShare();
    await Promise.all([first, second]);
    expect(mocks.writeFile).toHaveBeenCalledTimes(2);
    expect(mocks.share).toHaveBeenCalledTimes(2);
  });

  it('nome gigante é truncado a 120 chars preservando extensão', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    await downloadBlob(new Blob(['x']), `${'relatorio-'.repeat(30)}.xlsx`);
    const writeArgs = mocks.writeFile.mock.calls.at(-1)?.[0] as { path: string };
    const uniqueName = writeArgs.path.replace('exports/', '');
    // prefixo único (timestamp-random-) + nome sanitizado truncado
    expect(uniqueName.endsWith('.xlsx')).toBe(true);
    expect(uniqueName.length).toBeLessThanOrEqual(120 + 24);
    expect(uniqueName).toContain('relatorio-');
  });
});
