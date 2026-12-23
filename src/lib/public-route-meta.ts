// Meta (title/description) por rota pública — gap id4358 (Tina 39, H30).
//
// Antes: o SPA tinha um único <title> e uma única meta description estáticos
// (index.html) para todas as rotas; só MainLayout (/app), Landing360 e
// Impeccable setavam document.title via JS, sem cleanup — sair da landing
// para /privacy mantinha o título da landing, /login recebia título de
// landing e nenhuma rota atualizava a description.
//
// Este módulo centraliza o mapa rota pública → title/description e aplica
// no <head> a cada troca de rota (ver App.tsx). Rotas privadas (/app/*,
// /hub, /setup, /design-lab/*, /social-selling) retornam null: o título
// segue com o MainLayout e só a description volta ao padrão, para não
// vazar a description de uma página pública anterior.
//
// Limite conhecido (ids4313/4337): isto é head via JS — crawler/social sem
// renderização continua vendo o index.html estático. A correção estrutural
// é prerender/head por rota no servidor; este mapa é a fonte única que ela
// deve reaproveitar. Nenhum dado oficial inventado: descrições descrevem só
// a função da página, sem domínio, preço ou dado de empresa.

export interface PublicRouteMeta {
  title: string;
  description: string;
}

export const DEFAULT_ROUTE_META: PublicRouteMeta = {
  // Espelha o index.html estático (home).
  title: 'Birth Hub 360° | Commercial Intelligence & Execution Platform',
  description:
    'Birth Hub 360° conecta dados, inteligência artificial, CRM, automação e execução comercial em um único centro de comando.',
};

const PUBLIC_ROUTE_META: Record<string, PublicRouteMeta> = {
  '/': DEFAULT_ROUTE_META,
  '/welcome': DEFAULT_ROUTE_META,
  '/landing-new': DEFAULT_ROUTE_META,
  '/privacy': {
    title: 'Política de Privacidade | Birth Hub 360°',
    description:
      'Como o Birth Hub 360° trata dados pessoais: finalidades, bases legais, compartilhamento e direitos do titular.',
  },
  '/terms': {
    title: 'Termos de Uso | Birth Hub 360°',
    description:
      'Termos e condições de uso da plataforma Birth Hub 360°: acesso, responsabilidades e regras do serviço.',
  },
  '/login': {
    title: 'Entrar | Birth Hub 360°',
    description: 'Acesse sua conta do Birth Hub 360° para continuar.',
  },
  '/reset-password': {
    title: 'Redefinir senha | Birth Hub 360°',
    description: 'Defina uma nova senha para a sua conta do Birth Hub 360°.',
  },
  '/privacidade/dsr/verificar': {
    title: 'Verificar solicitação de dados | Birth Hub 360°',
    description:
      'Confirme a verificação da sua solicitação sobre dados pessoais no Birth Hub 360°.',
  },
  '/privacidade/dsr/acompanhamento': {
    title: 'Acompanhar solicitação de dados | Birth Hub 360°',
    description: 'Acompanhe o andamento da sua solicitação sobre dados pessoais no Birth Hub 360°.',
  },
};

// /book/:slug — sem nome de anfitrião/serviço: o slug não é fonte confiável
// de nome e a página carrega os dados reais; meta genérica e honesta.
const BOOKING_ROUTE_META: PublicRouteMeta = {
  title: 'Agendar horário | Birth Hub 360°',
  description: 'Escolha um horário disponível e confirme o seu agendamento.',
};

function normalizePathname(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return pathname.replace(/\/+$/, '');
  }
  return pathname;
}

/** Meta da rota pública, ou null para rota privada/desconhecida. */
export function resolvePublicRouteMeta(pathname: string): PublicRouteMeta | null {
  const path = normalizePathname(pathname);
  const exact = PUBLIC_ROUTE_META[path];
  if (exact) return exact;
  if (/^\/book\/[^/]+$/.test(path)) return BOOKING_ROUTE_META;
  return null;
}

function setMetaContent(selector: string, create: () => HTMLMetaElement, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = create();
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

/**
 * Aplica title/description da rota no <head>. Rota privada (meta null) não
 * toca o título (MainLayout é o dono em /app) e restaura a description
 * padrão. og:/twitter: existentes acompanham; nenhum é criado aqui — a
 * presença deles é decisão do index.html/head estático.
 */
export function applyPublicRouteMeta(pathname: string): void {
  const meta = resolvePublicRouteMeta(pathname);
  if (meta) {
    document.title = meta.title;
  }
  const description = meta?.description ?? DEFAULT_ROUTE_META.description;
  setMetaContent(
    'meta[name="description"]',
    () => {
      const el = document.createElement('meta');
      el.setAttribute('name', 'description');
      return el;
    },
    description,
  );
  if (meta) {
    for (const property of ['og:title', 'twitter:title']) {
      const el = document.head.querySelector<HTMLMetaElement>(
        `meta[property="${property}"], meta[name="${property}"]`,
      );
      el?.setAttribute('content', meta.title);
    }
    for (const property of ['og:description', 'twitter:description']) {
      const el = document.head.querySelector<HTMLMetaElement>(
        `meta[property="${property}"], meta[name="${property}"]`,
      );
      el?.setAttribute('content', meta.description);
    }
  }
}
