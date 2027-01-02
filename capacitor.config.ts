import type { CapacitorConfig } from '@capacitor/cli';

// server.url faz o WebView carregar a aplicação diretamente do backend, em vez de servir só o
// bundle estático empacotado em `dist` (webDir). Isso é proposital, não um placeholder: a
// arquitetura de produção é um monólito único (Node/Express servindo API + frontend Vite no mesmo
// domínio/origem — ver docs/operations/DEPLOY_EC2.md). Com server.url apontando pra essa origem,
// as chamadas relativas de src/lib/api.ts (`fetch('/api/...')`) e src/lib/auth-client.ts
// (`window.location.origin`) resolvem contra a própria origem carregada — sem precisar embutir
// uma VITE_API_URL absoluta no build nem lidar com CORS entre origens diferentes.
//
// ACHADO (Onda 8, Agente 09): este bloco `server` existia antes e foi apagado por engano no commit
// 5b06b80d ("feat(09): configure capacitor for android and ios wrapper"), que deixou as constantes
// e os comentários acima intactos mas removeu o campo `server` do objeto de config — o app
// empacotado carregava só o HTML/JS estático de `dist` a partir de `https://localhost` (esquema
// padrão do Capacitor no Android), origem onde não existe nenhum backend rodando. Resultado: todo
// fetch relativo (`/api/...`) ia para `https://localhost/api/...` e falhava — o app abria, mas
// nenhuma tela que depende de dados (dashboard, CRM, prospecção, Hub de IA etc.) funcionava.
// Restaurado aqui, com o domínio de produção real confirmado nesta onda (ver comentário abaixo).
//
// NOTA DE MARCA (atualizado 2026-09-22, pedido explícito do usuário): appId, esquema de deep
// link e domínio foram renomeados para `br.com.birthhub360.prospector`/`birthhub360://`/
// `app.birthhub360.com.br` (identificadores da marca anterior removidos por completo) — o app
// nunca chegou a ser publicado nas lojas sob o nome anterior, então não há instalação real, link
// salvo ou configuração de DNS/Render em produção que essa troca invalide. `npx cap sync android`/
// `npx cap sync ios` precisam rodar de novo depois desta mudança para propagar o novo appId/scheme
// aos projetos nativos.
//
// `app.birthhub360.com.br` é o domínio canônico pretendido, mas ainda não resolve DNS (verificado
// em 2026-11-30: NXDOMAIN via 1.1.1.1). A produção atual é a EC2 manual descrita em
// docs/operations/DEPLOY_EC2.md e docs/security/AUDITORIA_SEGURANCA_PUBLICACAO_AWS_FASE04.md,
// hoje acessível por IP/HTTP na porta 3024 — não serve como server.url de release porque o
// AndroidManifest de release não permite cleartext. Enquanto DNS + HTTPS não existirem, builds
// mobile reais devem exportar CAPACITOR_SERVER_URL explicitamente; o guard de CI abaixo impede
// que um build de produção no CI use o default sem DNS por acidente.
//
// Para apontar para um backend de desenvolvimento local (mesma rede Wi-Fi/LAN) durante testes no
// celular, exporte CAPACITOR_SERVER_URL=http://<ip-da-sua-maquina>:3005 antes de `npx cap sync
// android`. cleartext HTTP só liga automaticamente quando a URL não é https (IS_LOCAL_TEST_URL) —
// e mesmo assim só afeta build de debug, já que o manifest de release não declara
// usesCleartextTraffic (ver android/app/src/main/AndroidManifest.xml e
// android/app/src/debug/AndroidManifest.xml).
const DEFAULT_APP_URL = 'https://app.birthhub360.com.br';

if (process.env.CI && process.env.NODE_ENV === 'production' && !process.env.CAPACITOR_SERVER_URL) {
  throw new Error(
    'CAPACITOR_SERVER_URL obrigatória em builds de produção no CI (o endpoint legado do Render está desativado).',
  );
}

const RAW_SERVER_URL = process.env.CAPACITOR_SERVER_URL;
if (!RAW_SERVER_URL) {
  throw new Error('CAPACITOR_SERVER_URL é obrigatória para builds mobile (fail-closed).');
}
let parsedServerUrl: URL;
try {
  parsedServerUrl = new URL(RAW_SERVER_URL);
} catch {
  throw new Error('CAPACITOR_SERVER_URL inválida.');
}
if (parsedServerUrl.username || parsedServerUrl.password) {
  throw new Error('CAPACITOR_SERVER_URL não pode conter credenciais embutidas.');
}
if (parsedServerUrl.pathname !== '/' || parsedServerUrl.search || parsedServerUrl.hash) {
  throw new Error('CAPACITOR_SERVER_URL deve ser só a origem, sem path/query.');
}
const isPrivateLanHost = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|localhost$)/.test(
  parsedServerUrl.hostname,
);
const IS_LOCAL_TEST_URL = parsedServerUrl.protocol === 'http:';
if (IS_LOCAL_TEST_URL && (!isPrivateLanHost || process.env.CAPACITOR_LOCAL_DEBUG !== '1')) {
  throw new Error('CAPACITOR_SERVER_URL http recusada fora de LAN com CAPACITOR_LOCAL_DEBUG=1.');
}
if (!IS_LOCAL_TEST_URL && parsedServerUrl.protocol !== 'https:') {
  throw new Error('CAPACITOR_SERVER_URL recusada: protocolo não suportado.');
}
const PRODUCTION_URL = parsedServerUrl.href;

const config: CapacitorConfig = {
  appId: 'br.com.birthhub360.prospector',
  appName: 'Birth Hub 360',
  webDir: 'dist',
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false, appendUserAgent: 'BirthHub360App' },
  ios: { appendUserAgent: 'BirthHub360App' },
  server: {
    url: PRODUCTION_URL,
    cleartext: IS_LOCAL_TEST_URL,
    allowNavigation: [parsedServerUrl.hostname],
    errorPath: 'offline.html',
    androidScheme: 'https',
    // Esquema custom de deep link (ver android/app/src/main/AndroidManifest.xml e
    // ios/App/App/Info.plist) — precisa estar em allowNavigation só se o link apontar pra um host
    // diferente do PRODUCTION_URL; como o deep link é resolvido nativamente (MainActivity.java /
    // SceneDelegate.swift) e só recarrega o WebView com uma URL do próprio PRODUCTION_URL, não é
    // necessário adicionar `birthhub360://` aqui.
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
