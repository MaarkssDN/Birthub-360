import type { CapacitorConfig } from '@capacitor/cli';

// server.url faz o WebView carregar a aplicação diretamente do backend (monólito
// Node/Express servindo API + frontend na mesma origem), em vez de servir só o
// bundle estático de `dist`. Assim as chamadas relativas (`fetch('/api/...')`)
// resolvem contra a própria origem carregada, sem CORS entre origens.
//
// FIX-CAPACITOR-20261215 (auditoria AUDIT-CAPACITOR-20261215, achados F1/F2):
// - NÃO existe mais URL padrão. O domínio canônico pretendido
//   (app.birthhub360.com.br) foi registrado como NXDOMAIN em 2026-11-30, e o
//   guard anterior só bloqueava com CI + NODE_ENV=production, então os
//   workflows mobile geravam artefatos apontando para origem inexistente.
//   Agora a configuração é fail-closed: sem CAPACITOR_SERVER_URL explícita e
//   válida, qualquer `cap sync`/build falha em vez de embutir uma origem
//   silenciosamente errada.
// - Fora de debug local, a URL precisa ser https. HTTP (cleartext) só é
//   aceito com CAPACITOR_LOCAL_DEBUG=1 e host local/privado (LAN de teste),
//   e mesmo assim o manifest de release continua sem usesCleartextTraffic.
// - allowNavigation fica restrito ao host da própria server.url: as bridges
//   nativas (filesystem/share/speech) não devem ficar expostas a conteúdo de
//   outro host carregado no WebView. Deep links birthhub360:// são resolvidos
//   nativamente (MainActivity.java / SceneDelegate.swift) recarregando uma URL
//   do próprio host, por isso o esquema custom não entra aqui.
// - errorPath aponta para a página offline empacotada (public/offline.html ->
//   dist/offline.html), exibida quando a origem remota está inacessível, em
//   vez de tela em branco do WebView.

const LOCAL_DEBUG = process.env.CAPACITOR_LOCAL_DEBUG === '1';
const RAW_SERVER_URL = process.env.CAPACITOR_SERVER_URL?.trim();

if (!RAW_SERVER_URL) {
  throw new Error(
    'CAPACITOR_SERVER_URL é obrigatória para sincronizar/buildar o app mobile. ' +
      'Defina a origem https real do backend (ex.: CAPACITOR_SERVER_URL=https://<host> npx cap sync android) ' +
      'ou, para teste local em LAN, CAPACITOR_LOCAL_DEBUG=1 CAPACITOR_SERVER_URL=http://<ip-local>:<porta>.',
  );
}

let serverUrl: URL;
try {
  serverUrl = new URL(RAW_SERVER_URL);
} catch {
  throw new Error(`CAPACITOR_SERVER_URL inválida: "${RAW_SERVER_URL}" não é uma URL válida.`);
}

function isLocalOrPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === 'localhost' || host === '::1' || host.endsWith('.local')) return true;
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) return false;
  const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
  return (
    a === 127 ||
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

const isHttps = serverUrl.protocol === 'https:';
const isLocalHttp =
  LOCAL_DEBUG && serverUrl.protocol === 'http:' && isLocalOrPrivateHost(serverUrl.hostname);

if (!isHttps && !isLocalHttp) {
  throw new Error(
    `CAPACITOR_SERVER_URL recusada: "${RAW_SERVER_URL}". ` +
      'Fora de debug local a origem precisa ser https; HTTP só é aceito com ' +
      'CAPACITOR_LOCAL_DEBUG=1 e host local/privado (localhost, *.local ou IP de LAN).',
  );
}

if (serverUrl.username || serverUrl.password) {
  throw new Error('CAPACITOR_SERVER_URL não pode conter credenciais embutidas (user:senha@host).');
}

// FIX-CAPACITOR-3-20261215: server.url é uma ORIGEM, não uma rota. Path/query/
// fragmento aqui quebram deep link nativo (que monta base + /app/<tab>) e
// allowNavigation; recusar na config em vez de falhar silencioso no aparelho.
if (serverUrl.pathname !== '/' || serverUrl.search || serverUrl.hash) {
  throw new Error(
    `CAPACITOR_SERVER_URL recusada: "${RAW_SERVER_URL}" deve ser só a origem ` +
      '(https://host[:porta]), sem path, query ou fragmento.',
  );
}

const config: CapacitorConfig = {
  appId: 'br.com.birthhub360.prospector',
  appName: 'Birth Hub 360',
  webDir: 'dist',
  server: {
    url: serverUrl.toString(),
    cleartext: isLocalHttp,
    allowNavigation: [serverUrl.hostname],
    androidScheme: 'https',
    errorPath: 'offline.html',
  },
  android: {
    // FIX-CAPACITOR-6-20261216: explícito em vez de default implícito —
    // sem conteúdo misto http dentro da origem https e sem debugging do
    // WebView em build sincronizado (debug local usa o próprio aparelho).
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
    // Servidor consegue distinguir WebView do app de navegador comum
    // (suporte/telemetria) sem depender de heurística de UA.
    appendUserAgent: 'BirthHub360App',
  },
  ios: {
    appendUserAgent: 'BirthHub360App',
    // Links externos fora do allowNavigation abrem no navegador do sistema
    // em vez de prender o usuário dentro do WebView do app.
    limitsNavigationsToAppBoundDomains: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 2000,
      launchAutoHide: true,
      // Obsidian: a marca é escura por padrão (identidade-visual/birthhub360). Splash
      // branco criava um flash claro antes do app pintar a própria superfície.
      backgroundColor: '#0B132B',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
    },
    StatusBar: {
      // "LIGHT" = conteúdo claro sobre barra escura (nomenclatura do Capacitor),
      // combinando com o Obsidian do splash e do tema escuro.
      style: 'LIGHT',
      overlaysWebView: false,
      backgroundColor: '#0B132B',
    },
  },
};

export default config;
