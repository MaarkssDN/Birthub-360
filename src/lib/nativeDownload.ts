import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { clientLogger } from './clientLogger.js';

/**
 * Entrega de arquivo gerado no cliente (CSV/XLSX/texto) de forma que funcione
 * tanto na web quanto dentro do app Capacitor (Android/iOS).
 *
 * Contexto (handoff 09→02, Onda 8): o padrão `URL.createObjectURL(blob)` +
 * `<a download>` não funciona no WebView empacotado — o bridge do Capacitor não
 * registra `WebView.setDownloadListener` e um `blob:` URL vive só na realm JS,
 * sem caminho nativo de interceptação. No app, gravamos o arquivo no diretório
 * de cache do app via `@capacitor/filesystem` e entregamos pela folha de
 * compartilhamento nativa (`@capacitor/share`), que inclui "salvar em
 * Arquivos"/"salvar no Drive". Na web, mantemos o download direto via Blob URL.
 */

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Falha ao ler Blob'));
        return;
      }
      const result = reader.result;
      // data:<mime>;base64,<payload> — o plugin espera apenas o payload base64
      const commaIndex = result.indexOf(',');
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Falha ao ler Blob'));
    reader.readAsDataURL(blob);
  });
}

function sanitizeFilename(filename: string): string {
  // Remove separadores de caminho e qualquer caractere fora de [A-Za-z0-9._-] —
  // o nome vira um arquivo dentro de Directory.Cache, nunca um caminho absoluto.
  const base = filename.split(/[\\/]/).pop() ?? 'download';
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '');
  const name = cleaned.trim() || 'download';
  // Lote 48: teto de comprimento preservando a extensão — nome gigante de
  // export (título concatenado) estourava limite do filesystem/share nativo.
  if (name.length <= 120) return name;
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot) : '';
  return name.slice(0, 120 - ext.length) + ext;
}

// Teto para a conversão Blob -> base64 em memória (FIX-CAPACITOR-20261215, F7):
// sem limite, um export gigante trava/derruba o WebView em vez de falhar com
// erro tratável pelo chamador.
const MAX_NATIVE_DOWNLOAD_BYTES = 50 * 1024 * 1024;
const EXPORTS_DIR = 'exports';

async function cleanupPreviousExports(): Promise<void> {
  // Remove exports anteriores (best effort): o arquivo compartilhado precisa
  // continuar existindo enquanto o app destino lê a URI concedida, então a
  // limpeza acontece no próximo download, não logo após o share. Isso limita
  // a persistência de exports sensíveis no cache ao último arquivo gerado.
  try {
    const { files } = await Filesystem.readdir({
      path: EXPORTS_DIR,
      directory: Directory.Cache,
    });
    await Promise.all(
      files
        .filter((file) => file.type === 'file')
        .map((file) =>
          Filesystem.deleteFile({
            path: `${EXPORTS_DIR}/${file.name}`,
            directory: Directory.Cache,
          }).catch(() => undefined),
        ),
    );
  } catch {
    // Diretório ainda não existe no primeiro download — nada a limpar.
  }
}

async function downloadNative(blob: Blob, filename: string): Promise<void> {
  // FIX-CAPACITOR-3-20261215: plugin ausente na bridge (build sem sync, por
  // exemplo) deve falhar com causa clara, não com erro genérico do bridge.
  if (!Capacitor.isPluginAvailable('Filesystem') || !Capacitor.isPluginAvailable('Share')) {
    throw new Error('Plugins nativos de arquivo/compartilhamento indisponíveis neste build.');
  }
  if (blob.size > MAX_NATIVE_DOWNLOAD_BYTES) {
    throw new Error(
      `Arquivo grande demais para compartilhar pelo app (${Math.ceil(blob.size / 1024 / 1024)} MB; limite de 50 MB).`,
    );
  }
  const safeName = sanitizeFilename(filename);
  await cleanupPreviousExports();
  const data = await blobToBase64(blob);
  // Nome único dentro de exports/ (escopo do FileProvider Android): não
  // sobrescreve um export anterior ainda em leitura pelo app destino.
  const uniqueName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${safeName}`;
  const written = await Filesystem.writeFile({
    path: `${EXPORTS_DIR}/${uniqueName}`,
    data,
    directory: Directory.Cache,
    recursive: true,
  });
  try {
    await Share.share({
      title: safeName,
      files: [written.uri],
    });
  } catch (err) {
    // Share falhou/cancelado com erro: não deixar export sensível órfão no
    // cache até o próximo download.
    await Filesystem.deleteFile({
      path: `${EXPORTS_DIR}/${uniqueName}`,
      directory: Directory.Cache,
    }).catch(() => undefined);
    throw err;
  }
}

function downloadWeb(blob: Blob, filename: string): void {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  link.parentNode?.removeChild(link);
  window.URL.revokeObjectURL(url);
}

/**
 * Baixa/salva um Blob com o nome informado. No app nativo abre a folha de
 * compartilhamento do sistema; na web dispara o download do navegador.
 * Lança erro em falha — o chamador decide como exibir (toast etc.).
 */
// Lote 41: downloads nativos serializados. Sem fila, um segundo download
// rodando em paralelo apagava (cleanupPreviousExports) o arquivo do primeiro
// ainda aberto na folha de compartilhamento/app destino.
let nativeDownloadQueue: Promise<void> = Promise.resolve();

export async function downloadBlob(blob: Blob, filename: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const run = nativeDownloadQueue.then(async () => {
      try {
        await downloadNative(blob, filename);
      } catch (err) {
        clientLogger.error({ err }, 'Falha ao entregar arquivo via share nativo');
        throw err;
      }
    });
    // A fila segue mesmo se este download falhar.
    nativeDownloadQueue = run.catch(() => undefined);
    await run;
    return;
  }
  downloadWeb(blob, filename);
}
