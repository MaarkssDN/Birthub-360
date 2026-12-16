/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_API_TIMEOUT_MS?: string;
  /** 'true' mostra o Laboratório Visual da home para ADMIN num build de produção. */
  readonly VITE_ENABLE_VISUAL_LAB?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  /** Vendor prefix do Safari/iOS para a Web Audio API — não faz parte da lib "DOM" padrão. */
  webkitAudioContext?: typeof AudioContext;
}
