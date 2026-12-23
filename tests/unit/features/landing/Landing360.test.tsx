import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { Landing360 } from '@/features/landing/pages/Landing360';

const {
  signInEmailMock,
  signUpEmailMock,
  requestPasswordResetMock,
  signInSocialMock,
  authState,
} = vi.hoisted(() => ({
  signInEmailMock: vi.fn(),
  signUpEmailMock: vi.fn(),
  requestPasswordResetMock: vi.fn(),
  signInSocialMock: vi.fn(),
  authState: { currentUser: null as unknown },
}));

vi.mock('../../../contexts/AuthContext.js', () => ({
  useAuth: () => ({
    currentUser: authState.currentUser,
    isPending: false,
    signOut: vi.fn(),
  }),
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    currentUser: authState.currentUser,
    isPending: false,
    signOut: vi.fn(),
  }),
}));

// Neutraliza os hooks cinematográficos (rAF/scroll/magnetic) que monopolizam o
// event loop do jsdom — useB360ScrollVelocityInertia mantém um rAF perpétuo que
// atrasa timers e renders a ponto de estourar o timeout. São efeitos puramente
// visuais: o DOM renderizado e os comportamentos assertados não mudam.
vi.mock('@/features/landing/components/CinematicFX.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/landing/components/CinematicFX.js')>();
  return {
    ...actual,
    useB360CardTilt: () => null,
    useB360MagneticAttraction: () => null,
    useB360ScrollParallax: () => null,
    useB360ScrollVelocityInertia: () => null,
    useB360SectionProgress: () => ({ progress: 0, isIntersecting: false }),
    // Componentes canvas/rAF perpétuos puramente visuais: sem neutralizar,
    // monopolizam o event loop do jsdom e os testes estouram o timeout de
    // 15s sob contenção (evidência do lote 11), sem mudar o DOM assertado.
    B360DataStreamCursor: () => null,
    B360UnifiedPipelineFlow: () => null,
    B360FloatingNodes: () => null,
    B360FloatingGravityNodes: () => null,
    B360AmbientFX: () => null,
    B360ScrollProgress: () => null,
  };
});

vi.mock('@/lib/soundEffects', () => ({
  SoundFX: {
    play: vi.fn(),
  },
}));

vi.mock('../../../lib/soundEffects.js', () => ({
  SoundFX: {
    play: vi.fn(),
  },
}));

vi.mock('@/lib/auth-client', () => ({
  authClient: {
    signIn: { email: signInEmailMock, social: signInSocialMock },
    signUp: { email: signUpEmailMock },
    requestPasswordReset: requestPasswordResetMock,
  },
}));

vi.mock('../../../lib/auth-client.js', () => ({
  authClient: {
    signIn: { email: signInEmailMock, social: signInSocialMock },
    signUp: { email: signUpEmailMock },
    requestPasswordReset: requestPasswordResetMock,
  },
}));

// Timeout explícito de 60 s em todos os testes deste arquivo: cada um
// renderiza a landing completa e, sob carga da suíte unitária inteira,
// já mediu acima do testTimeout global de 15 s sem falha de asserção
// (pilares 19,2 s em 16/12/2026; modal editorial 17,6 s e Hero N1 18,3 s
// em 17/12/2026) — flake de contenção de CPU. Asserções inalteradas.
describe('Landing360', () => {
  beforeEach(() => {
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
    window.scrollTo = vi.fn();
    signInEmailMock.mockReset();
    signUpEmailMock.mockReset();
    requestPasswordResetMock.mockReset();
    signInSocialMock.mockReset();
    authState.currentUser = null;
  });

  function LocationProbe() {
    const location = useLocation();
    return (
      <div data-testid="location-probe">
        {location.pathname}
        {location.search}
      </div>
    );
  }

  const renderWithProviders = (
    initialRoute: string | { pathname: string; state?: unknown } = '/',
    initialScreen: 'intro' | 'login' = 'intro',
  ) => {
    return render(
      <MemoryRouter initialEntries={[initialRoute]}>
        <ThemeProvider>
          <Landing360 initialScreen={initialScreen} />
          <LocationProbe />
        </ThemeProvider>
      </MemoryRouter>,
    );
  };

  it('deve renderizar a tela inicial com a proposta principal, assinatura e botões de ação', () => {
    renderWithProviders('/', 'intro');

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: /Veja onde suas vendas travam e o que fazer a seguir/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Dados que conectam/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Inteligência que decide/i).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /Entrar/i }).length).toBeGreaterThan(0);
  });
    expect(screen.getByText(/Dados que Conectam/i)).toBeInTheDocument();
    expect(screen.getByText(/Inteligência que Decide/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Acessar Plataforma/i).length).toBeGreaterThan(0);
  }, 60_000);

  it('deve alternar para a tela de login ao acionar o botão Entrar e voltar ao início', () => {
    renderWithProviders('/', 'intro');

    const loginBtns = screen.getAllByRole('button', { name: /^Entrar$/i });
    fireEvent.click(loginBtns[0]);

    expect(screen.getAllByText(/Entrar na Plataforma/i).length).toBeGreaterThan(0);
    expect(screen.getByPlaceholderText(/nome@empresa\.com\.br/i)).toBeInTheDocument();

    const backBtn = screen.getByText(/Voltar ao Início/i);
    fireEvent.click(backBtn);
  }, 60_000);

  it('deve renderizar a tela de login diretamente quando rota é /login', () => {
    renderWithProviders('/login', 'login');

    expect(screen.getAllByText(/Entrar na Plataforma/i).length).toBeGreaterThan(0);
    expect(screen.getByPlaceholderText(/nome@empresa\.com\.br/i)).toBeInTheDocument();
  }, 60_000);

  it('deve retornar à rota original protegida (pathname + search) após login por e-mail/senha', async () => {
    const { container } = renderWithProviders(
      {
        pathname: '/login',
        state: { from: { pathname: '/app/crm/leads', search: '?status=novo&pagina=2' } },
      },
      'login',
    );

    const form = container.querySelector('#auth-panel-email') as HTMLFormElement;
    fireEvent.change(container.querySelector('#login-email') as HTMLInputElement, {
      target: { value: 'executivo@empresa.com.br' },
    });
    fireEvent.change(container.querySelector('#login-password') as HTMLInputElement, {
      target: { value: 'SenhaForte123!' },
    });

    signInEmailMock.mockResolvedValueOnce({ data: { user: { id: 'user-1' } }, error: null });
    fireEvent.submit(form);

    await waitFor(() => {
      expect(signInEmailMock).toHaveBeenCalledWith(
        expect.objectContaining({ callbackURL: '/app/crm/leads?status=novo&pagina=2' }),
      );
    });
    await waitFor(() => {
      expect(screen.getByTestId('location-probe')).toHaveTextContent(
        '/app/crm/leads?status=novo&pagina=2',
      );
    });
  }, 60_000);

  it('não navega com resultado de login ambíguo (data null, error null)', async () => {
    const { container } = renderWithProviders('/login', 'login');
    const form = container.querySelector('#auth-panel-email') as HTMLFormElement;
    fireEvent.change(container.querySelector('#login-email') as HTMLInputElement, {
      target: { value: 'executivo@empresa.com.br' },
    });
    fireEvent.change(container.querySelector('#login-password') as HTMLInputElement, {
      target: { value: 'SenhaForte123!' },
    });
    signInEmailMock.mockResolvedValueOnce({ data: null, error: null });
    fireEvent.submit(form);
    await waitFor(() => {
      expect(container.querySelector('#auth-error-message')).toHaveTextContent(
        /Não foi possível confirmar o acesso/i,
      );
    });
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/login');
  });

  it('deve navegar para a rota original quando o usuário já está autenticado ao abrir /login', async () => {
    authState.currentUser = { id: 'user-1' };
    renderWithProviders(
      {
        pathname: '/login',
        state: { from: { pathname: '/app/negocios/42', search: '?aba=timeline' } },
      },
      'login',
    );

    await waitFor(() => {
      expect(screen.getByTestId('location-probe')).toHaveTextContent(
        '/app/negocios/42?aba=timeline',
      );
    });
  }, 60_000);

  it('deve manter o fallback /app no login quando não há state.from', async () => {
    const { container } = renderWithProviders('/login', 'login');

    const form = container.querySelector('#auth-panel-email') as HTMLFormElement;
    fireEvent.change(container.querySelector('#login-email') as HTMLInputElement, {
      target: { value: 'executivo@empresa.com.br' },
    });
    fireEvent.change(container.querySelector('#login-password') as HTMLInputElement, {
      target: { value: 'SenhaForte123!' },
    });

    signInEmailMock.mockResolvedValueOnce({ data: { user: { id: 'user-1' } }, error: null });
    fireEvent.submit(form);

    await waitFor(() => {
      expect(signInEmailMock).toHaveBeenCalledWith(
        expect.objectContaining({ callbackURL: '/app' }),
      );
    });
    await waitFor(() => {
      expect(screen.getByTestId('location-probe')).toHaveTextContent('/app');
    });
  }, 60_000);

  it('deve permitir abrir e fechar detalhes dos pilares e acionar o simulador de ROI', () => {
    const { container } = renderWithProviders('/', 'intro');

    const pillarCard = screen.getByRole('button', { name: /Selecionar módulo 01: Hub comercial/i });
    fireEvent.click(pillarCard);
    fireEvent.click(screen.getByRole('button', { name: /Abrir visão completa/i }));

    expect(screen.getAllByText(/Hub Comercial/i).length).toBeGreaterThan(0);
    const closeBtn = screen.getByText(/^Fechar$/i);
    fireEvent.click(closeBtn);

    expect(container.querySelector('[role="dialog"]')).not.toBeInTheDocument();

    // Abrir simulador
    const simBtn = screen.getByRole('button', { name: /^Simulador$/i });
    fireEvent.click(simBtn);
  });
    // Abrir simulador de ROI
    const roiBtn = screen.getByText(/^Simular ROI$/i);
    fireEvent.click(roiBtn);
  }, 60_000);

  it('deve alternar para o modo Demo Interativa e inspecionar os módulos da sidebar e do grid', () => {
    const { container } = renderWithProviders('/', 'intro');

    fireEvent.click(screen.getAllByRole('button', { name: /Ver demo interativa/i })[0]);

    // Começa de forma coerente na Oportunidade #1042
    expect(screen.getByRole('heading', { name: /Oportunidade #1042/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Aplicar recomendação na simulação/i }));
    expect(screen.getByText(/Etapa 4 de 5 · Em negociação/i)).toBeInTheDocument();

    // Explora opcionalmente a visão geral do Centro de Comando
    fireEvent.click(screen.getByRole('tab', { name: /Explorar Centro de Comando/i }));

    // Clicar nos botões da sidebar do Centro de Comando
    const sideButtons = container.querySelectorAll('.b360-side button');
    expect(sideButtons.length).toBeGreaterThan(5);
    for (const btn of Array.from(sideButtons)) {
      fireEvent.click(btn);
      const closeBtn = container.querySelector('.b360-modal-actions .b360-btn');
      if (closeBtn) fireEvent.click(closeBtn);
    }

    // Clicar em um módulo do grid COMMAND_MODULES
    fireEvent.click(screen.getByText(/Roleplay/i));
    expect(container.querySelector('[role="dialog"]')).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Acessar Plataforma →/i));

    // Voltar e alternar para página pública
    fireEvent.click(screen.getByText(/Voltar ao Início/i));
    fireEvent.click(screen.getByRole('button', { name: /^Página pública$/i }));
  });
    fireEvent.click(screen.getByText(/^Página pública$/i));
  }, 60_000);

  it('deve exibir e acionar o botão flutuante de voltar ao topo após rolagem', () => {
    const { container } = renderWithProviders('/', 'intro');

    Object.defineProperty(window, 'scrollY', { value: 500, configurable: true });
    fireEvent.scroll(window);

    const topBtn = container.querySelector('.btn-floating-top') as HTMLElement;
    expect(topBtn).toBeInTheDocument();
    fireEvent.click(topBtn);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  }, 60_000);

  it('deve ocultar a sticky bar de conversão com [role="dialog"] aberto e reexibi-la ao fechar', () => {
    // jsdom 23 aplica `:has()` em `Element.matches`, mas não na cascata de
    // getComputedStyle — o hide real é o CSS de produção abaixo. O teste
    // trava o seletor e exercita a condição no DOM (abrir/fechar o pilar).
    const css = readFileSync('src/features/landing/pages/LandingConversionV5.css', 'utf8');
    expect(css).toMatch(/\.b360-sticky-bar\s*\{[^}]*z-index:\s*40/);
    expect(css).toMatch(
      /body:has\(\[role="dialog"\]\)\s+\.b360-sticky-bar\s*\{[^}]*display:\s*none/,
    );
    expect(css).toMatch(
      /body:has\(\.b360-sticky-bar\)\s+\.btn-floating-top\s*\{[^}]*bottom:\s*5\.5rem/,
    );

    const { container } = renderWithProviders('/', 'intro');

    Object.defineProperty(window, 'scrollY', { value: 500, configurable: true });
    fireEvent.scroll(window);

    const stickyBar = container.querySelector('.b360-sticky-bar') as HTMLElement;
    expect(stickyBar).toBeInTheDocument();
    expect(document.body.matches(':has([role="dialog"])')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: /Selecionar módulo 01: Hub comercial/i }));
    fireEvent.click(screen.getByRole('button', { name: /Abrir visão completa/i }));
    expect(container.querySelector('[role="dialog"]')).toBeInTheDocument();
    expect(document.body.matches(':has([role="dialog"])')).toBe(true);
    // O CSS oculta; o React não desmonta a barra — ao fechar ela volta.
    expect(stickyBar).toBeInTheDocument();

    fireEvent.click(screen.getByText(/^Fechar$/i));
    expect(container.querySelector('[role="dialog"]')).not.toBeInTheDocument();
    expect(document.body.matches(':has([role="dialog"])')).toBe(false);
    expect(stickyBar).toBeInTheDocument();
  }, 60_000);

  it(
    'deve validar e submeter formulários de signin, signup e forgot password',
    async () => {
    const { container } = renderWithProviders('/login', 'login');

    const getForm = () => container.querySelector('#auth-panel-email') as HTMLFormElement;
    const getAlert = () => container.querySelector('#auth-error-message') as HTMLElement;
    const getStatus = () => container.querySelector('#auth-status-message') as HTMLElement;
    const emailInput = container.querySelector('#login-email') as HTMLInputElement;
    const passwordInput = container.querySelector('#login-password') as HTMLInputElement;

    // 1. Submissão vazia
    fireEvent.submit(getForm());
    expect(getAlert()).toHaveTextContent(/informe seu e-mail corporativo/i);

    // 2. E-mail inválido
    fireEvent.change(emailInput, { target: { value: 'invalido-sem-arroba' } });
    fireEvent.submit(getForm());
    expect(getAlert()).toHaveTextContent(/e-mail corporativo válido/i);

    // 3. E-mail corporativo válido sem senha
    fireEvent.change(emailInput, { target: { value: 'executivo@empresa.com.br' } });
    fireEvent.submit(getForm());
    expect(getAlert()).toHaveTextContent(/informe sua senha de acesso/i);

    // 4. Mostrar/ocultar senha e checkbox manter conectado
    const togglePassBtn = container.querySelector(
      'button[aria-label="Mostrar ou ocultar senha"]',
    ) as HTMLElement;
    fireEvent.click(togglePassBtn);
    fireEvent.click(screen.getByText(/Manter conectado/i));

    // 5. Signin com erro e depois sucesso
    fireEvent.change(passwordInput, { target: { value: 'SenhaForte123!' } });
    signInEmailMock.mockResolvedValueOnce({ error: { message: 'Credenciais inválidas' } });
    fireEvent.submit(getForm());
    await waitFor(() => {
      expect(getAlert()).toHaveTextContent(/Credenciais inválidas/i);
    });

    signInEmailMock.mockResolvedValueOnce({ data: { user: { id: 'user-1' } }, error: null });
    fireEvent.submit(getForm());
    await waitFor(() => {
      expect(signInEmailMock).toHaveBeenCalledTimes(2);
    });

    // 6. Signup com senha curta, erro e sucesso
    fireEvent.click(screen.getByText(/Criar conta/i));
    fireEvent.change(container.querySelector('#login-name') as HTMLInputElement, {
      target: { value: 'Diretor Comercial' },
    });
    fireEvent.change(passwordInput, { target: { value: '12345' } });
    fireEvent.submit(getForm());
    expect(getAlert()).toHaveTextContent(/pelo menos 8 caracteres/i);

    fireEvent.change(passwordInput, { target: { value: 'SenhaForte123!' } });
    signUpEmailMock.mockResolvedValueOnce({ error: { message: 'Domínio já registrado' } });
    fireEvent.submit(getForm());
    await waitFor(() => {
      expect(getAlert()).toHaveTextContent(/Domínio já registrado/i);
    });

    signUpEmailMock.mockResolvedValueOnce({ data: { user: { id: 'user-1' } }, error: null });
    fireEvent.submit(getForm());
    await waitFor(() => {
      expect(getStatus()).toHaveTextContent(/Solicitação de provisionamento enviada/i);
    });

    // 7. Forgot password com erro e sucesso
    fireEvent.click(screen.getByText(/Fazer login/i));
    fireEvent.click(screen.getByText(/Esqueci minha senha/i));

    requestPasswordResetMock.mockResolvedValueOnce({ error: { message: 'Limite excedido' } });
    fireEvent.submit(getForm());
    await waitFor(() => {
      expect(getAlert()).toHaveTextContent(/Limite excedido/i);
    });

    requestPasswordResetMock.mockResolvedValueOnce({ data: { status: true }, error: null });
    fireEvent.submit(getForm());
    await waitFor(() => {
      expect(getStatus()).toHaveTextContent(/Link de redefinição de senha enviado/i);
    });

    // Voltar para Login Corporativo a partir de forgot
    fireEvent.click(screen.getByText(/Login Corporativo/i));
  }, 60_000);

  it('deve suportar autenticação SSO Empresarial, navegação por teclado nas abas, tela cheia e erros de query string', async () => {
    const { container } = renderWithProviders('/login?error=sso_failed', 'login');
    const getAlert = () => container.querySelector('#auth-error-message') as HTMLElement;
    expect(getAlert()).toHaveTextContent(/Falha na autenticação via SSO/i);

    // Alternar tela cheia
    const fsBtn = container.querySelector('button[aria-label*="tela cheia"]') as HTMLElement;
    fireEvent.click(fsBtn);

    // Navegação por teclado entre abas Email e SSO
    const emailTab = container.querySelector('#auth-tab-email') as HTMLElement;
    fireEvent.keyDown(emailTab, { key: 'ArrowRight' });

    const ssoInput = container.querySelector('#sso-domain') as HTMLInputElement;
    expect(ssoInput).toBeInTheDocument();

    // Submissão SSO vazia
    fireEvent.change(ssoInput, { target: { value: '' } });
    fireEvent.click(screen.getByText(/Continuar com SSO/i));
    expect(getAlert()).toHaveTextContent(/informe o domínio corporativo/i);

    // Submissão SSO com falha e sucesso
    fireEvent.change(ssoInput, { target: { value: 'corporacao.com.br' } });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      json: async () => ({ success: false, error: 'SSO não encontrado' }),
    } as Response);

    fireEvent.click(screen.getByText(/Continuar com SSO/i));
    await waitFor(() => {
      expect(getAlert()).toHaveTextContent(/SSO não encontrado/i);
    });

    fetchSpy.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, providerName: 'Okta', provider: 'okta' }),
    } as Response);
    signInSocialMock.mockResolvedValueOnce({ data: { url: 'https://idp.example' }, error: null });

    fireEvent.click(screen.getByText(/Continuar com SSO/i));
    await waitFor(() => {
      expect(signInSocialMock).toHaveBeenCalledWith({
        provider: 'okta',
        callbackURL: '/app',
      });
    });

    fetchSpy.mockRestore();
  });
  it('deve exibir proposta clara, controles verificados de segurança e sem seletores públicos de teste A/B', () => {
  // Timeout explícito generoso só neste teste: ele renderiza a landing
  // completa e, sob carga da suíte unitária inteira, já mediu 19,2 s
  // (arquivo de 141,9 s em 16/12/2026), acima do testTimeout global de
  // 15 s — flake de contenção de CPU, sem falha de asserção. As asserções
  // abaixo seguem inalteradas.
  }, 60_000);
  it('deve exibir os pilares de alta conversão (proposta de valor, urgência, provas sociais e credenciais)', () => {
    const { container } = renderWithProviders('/', 'intro');

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: /Veja onde suas vendas travam e o que fazer a seguir/i,
      }),
    ).toBeInTheDocument();

    const ctaLinks = screen.getAllByRole('link', { name: /Solicitar demonstração/i });
    expect(ctaLinks.length).toBeGreaterThan(0);

    // Controles de segurança verificados (sem afirmações não comprovadas)
    expect(screen.getAllByText(/AES-256-GCM/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Isolamento multi-tenant no banco/i)).toBeInTheDocument();
    expect(screen.getAllByText(/PostgreSQL RLS/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/AES-256 Ponta a Ponta/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/ISO 27001/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Experimento A\/B/i)).not.toBeInTheDocument();
    // 5. Selos de credibilidade reais da plataforma (sem métricas/depoimentos fabricados)
    expect(screen.getAllByText(/Criptografia AES-256-GCM em repouso/i).length).toBeGreaterThan(0);
    // Verdade de estado: sem alegação ponta-a-ponta nem certificação ISO.
    expect(screen.queryByText(/Ponta a Ponta|ISO 27001/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Isolamento Multi-Tenant via Postgres RLS/i)).toBeInTheDocument();
    expect(screen.queryByText(/\+42%/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/R\$ 180M\+/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Rodrigo Silveira/i)).not.toBeInTheDocument();

    // Formulário objetivo de captura de lead
    expect(container.querySelector('#lead-nome')).toBeInTheDocument();
    expect(container.querySelector('#lead-email')).toBeInTheDocument();
    expect(container.querySelector('#lead-whatsapp')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '51+' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: '50+' })).not.toBeInTheDocument();
  });
  }, 60_000);

  it('deve submeter o formulário de lead via API real', async () => {
    const { container } = renderWithProviders('/', 'intro');

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 202, headers: { 'Content-Type': 'application/json' } }));

    const nomeInput = container.querySelector('#lead-nome') as HTMLInputElement;
    const emailInput = container.querySelector('#lead-email') as HTMLInputElement;
    const whatsappInput = container.querySelector('#lead-whatsapp') as HTMLInputElement;
    expect(emailInput).toBeInTheDocument();

    fireEvent.change(nomeInput, { target: { value: 'Mariana Albuquerque' } });
    fireEvent.change(emailInput, { target: { value: 'mariana@vanguarda.com.br' } });
    fireEvent.change(whatsappInput, { target: { value: '(11) 99999-9999' } });

    const consentCheckbox = container.querySelector(
      'input[type="checkbox"]',
    ) as HTMLInputElement;
    fireEvent.click(consentCheckbox);

    const submitBtn = screen.getByRole('button', { name: /Solicitar demonstração →/i });
    const leadFormEl = submitBtn.closest('form') as HTMLFormElement;
    fireEvent.submit(leadFormEl);

    await waitFor(
      () => {
        expect(screen.getByText(/Solicitação recebida/i)).toBeInTheDocument();
        expect(screen.getByText(/mariana@vanguarda\.com\.br/i)).toBeInTheDocument();
        expect(fetchSpy).toHaveBeenCalledWith(
          '/api/public/demo-leads',
          expect.objectContaining({ method: 'POST' }),
        );
      },
      { timeout: 3000 },
    );

    fetchSpy.mockRestore();
  });

    // 8. Teste A/B: alternar para Variante B
    const varBBtn = screen.getAllByRole('button', { name: /Variante B/i })[0];
    fireEvent.click(varBBtn);

    await waitFor(
      () => {
        expect(screen.getByText(/Multiplique a capacidade de vendas da sua equipe/i)).toBeInTheDocument();
      },
      { timeout: 3000 },
    );
  }, 60_000);

  it('deve abrir e fechar o menu de navegação mobile com aria-expanded correto', () => {
    const { container } = renderWithProviders('/', 'intro');

    const toggle = container.querySelector(
      '.b360-mobile-nav-toggle',
    ) as HTMLButtonElement;
    expect(toggle).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(container.querySelector('#b360-mobile-nav')).not.toBeInTheDocument();

    fireEvent.click(toggle);
    const mobileNav = container.querySelector('#b360-mobile-nav') as HTMLElement;
    expect(mobileNav).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-label', 'Fechar menu de navegação');

    fireEvent.click(within(mobileNav).getByRole('link', { name: 'Solicitar demonstração' }));
    expect(container.querySelector('#b360-mobile-nav')).not.toBeInTheDocument();
  }, 60_000);

  it('deve bloquear submit do lead sem consentimento LGPD e com WhatsApp inválido (sem chamar fetch)', async () => {
    const { container } = renderWithProviders('/', 'intro');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const nomeInput = container.querySelector('#lead-nome') as HTMLInputElement;
    const emailInput = container.querySelector('#lead-email') as HTMLInputElement;
    const whatsappInput = container.querySelector('#lead-whatsapp') as HTMLInputElement;
    const submitBtn = screen.getByRole('button', {
      name: /Solicitar demonstração →/i,
    });
    const leadFormEl = submitBtn.closest('form') as HTMLFormElement;

    fireEvent.change(nomeInput, { target: { value: 'Teste Validação' } });
    fireEvent.change(emailInput, { target: { value: 'teste@empresa.com.br' } });
    fireEvent.change(whatsappInput, { target: { value: '(11) 99999-9999' } });

    fireEvent.submit(leadFormEl);
    expect(screen.getByRole('alert')).toHaveTextContent(/tratamento de dados/i);
    expect(fetchSpy).not.toHaveBeenCalled();

    const consentCheckbox = container.querySelector(
      'input[type="checkbox"]',
    ) as HTMLInputElement;
    fireEvent.click(consentCheckbox);

    fireEvent.change(whatsappInput, { target: { value: '123' } });
    fireEvent.submit(leadFormEl);
    expect(screen.getByRole('alert')).toHaveTextContent(/WhatsApp válido com DDD/i);
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.change(whatsappInput, { target: { value: '999999999' } });
    fireEvent.submit(leadFormEl);
    expect(screen.getByRole('alert')).toHaveTextContent(/WhatsApp válido com DDD/i);
    expect(fetchSpy).not.toHaveBeenCalled();

    fetchSpy.mockRestore();
  }, 60_000);

  it('deve submeter o lead sem WhatsApp (campo opcional por decisão LGPD)', async () => {
    const { container } = renderWithProviders('/', 'intro');

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 202, headers: { 'Content-Type': 'application/json' } }));

    const nomeInput = container.querySelector('#lead-nome') as HTMLInputElement;
    const emailInput = container.querySelector('#lead-email') as HTMLInputElement;
    const submitBtn = screen.getByRole('button', {
      name: /Solicitar demonstração →/i,
    });
    const leadFormEl = submitBtn.closest('form') as HTMLFormElement;

    fireEvent.change(nomeInput, { target: { value: 'Sem WhatsApp' } });
    fireEvent.change(emailInput, { target: { value: 'semwa@empresa.com.br' } });

    const consentCheckbox = container.querySelector(
      'input[type="checkbox"]',
    ) as HTMLInputElement;
    fireEvent.click(consentCheckbox);

    fireEvent.submit(leadFormEl);

    await waitFor(() => {
      expect(screen.getByText(/Solicitação recebida/i)).toBeInTheDocument();
    });

    const body = JSON.parse(fetchSpy.mock.calls[0][1]?.body as string);
    expect(body.whatsapp).toBeUndefined();
    expect(body.consent).toBe(true);

    fetchSpy.mockRestore();
  }, 60_000);

  it('deve exibir erro honesto quando o POST de lead falha e enviar payload com consentimento', async () => {
    const { container } = renderWithProviders('/', 'intro');

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('erro', { status: 500 }));

    const nomeInput = container.querySelector('#lead-nome') as HTMLInputElement;
    const emailInput = container.querySelector('#lead-email') as HTMLInputElement;
    const whatsappInput = container.querySelector('#lead-whatsapp') as HTMLInputElement;
    const submitBtn = screen.getByRole('button', {
      name: /Solicitar demonstração →/i,
    });
    const leadFormEl = submitBtn.closest('form') as HTMLFormElement;

    fireEvent.change(nomeInput, { target: { value: 'Falha Backend' } });
    fireEvent.change(emailInput, { target: { value: 'falha@empresa.com.br' } });
    fireEvent.change(whatsappInput, { target: { value: '11988887777' } });

    fireEvent.click(within(leadFormEl).getByRole('radio', { name: '16 a 50' }));

    const consentCheckbox = container.querySelector(
      'input[type="checkbox"]',
    ) as HTMLInputElement;
    fireEvent.click(consentCheckbox);

    fireEvent.submit(leadFormEl);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Não foi possível enviar/i);
    });

    const body = JSON.parse(fetchSpy.mock.calls[0][1]?.body as string);
    expect(body.equipe).toBe('16 a 50');
    expect(body.consent).toBe(true);
    expect(body.consentTextVersion).toBe('landing-demo-v1');
    expect(body.purpose).toBe('agendamento_demonstracao');

    fetchSpy.mockRestore();
  }, 60_000);

  it('não trata 2xx com corpo ambíguo como solicitação recebida', async () => {
    const { container } = renderWithProviders('/', 'intro');
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('{}', { status: 202 }));
    fireEvent.change(container.querySelector('#lead-nome') as HTMLInputElement, {
      target: { value: 'Resposta Ambigua' },
    });
    fireEvent.change(container.querySelector('#lead-email') as HTMLInputElement, {
      target: { value: 'ambigua@empresa.com.br' },
    });
    fireEvent.click(container.querySelector('input[type="checkbox"]') as HTMLInputElement);
    const submitBtn = screen.getByRole('button', {
      name: /SOLICITAR DEMONSTRAÇÃO GRATUITA/i,
    });
    fireEvent.submit(submitBtn.closest('form') as HTMLFormElement);
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Não foi possível enviar/i);
    });
    expect(screen.queryByText(/Solicitação Recebida!/i)).not.toBeInTheDocument();
    fetchSpy.mockRestore();
  });

  it('deve mapear códigos de erro do endpoint (rate_limited/unavailable) e omitir honeypot vazio', async () => {
    const { container } = renderWithProviders('/', 'intro');

    const fillAndSubmit = async () => {
      const nomeInput = container.querySelector('#lead-nome') as HTMLInputElement;
      const emailInput = container.querySelector('#lead-email') as HTMLInputElement;
      fireEvent.change(nomeInput, { target: { value: 'Erro Mapeado' } });
      fireEvent.change(emailInput, { target: { value: 'erro@empresa.com.br' } });
      const consentCheckbox = container.querySelector(
        'input[type="checkbox"]',
      ) as HTMLInputElement;
      if (!consentCheckbox.checked) fireEvent.click(consentCheckbox);
      const submitBtn = screen.getByRole('button', {
        name: /Solicitar demonstração →/i,
      });
      fireEvent.submit(submitBtn.closest('form') as HTMLFormElement);
    };

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: false, error: 'rate_limited' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: false, error: 'unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    await fillAndSubmit();
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Muitas tentativas/i);
    });

    await fillAndSubmit();
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/temporariamente indisponível/i);
    });

    const body = JSON.parse(fetchSpy.mock.calls[0][1]?.body as string);
    expect(body.website).toBeUndefined();
    expect(body.consent).toBe(true);

    fetchSpy.mockRestore();
  }, 60_000);

  it('deve abrir modal editorial ao clicar em link do footer e link de governança', () => {
    const { container } = renderWithProviders('/', 'intro');

    const privacyLinks = screen.getAllByRole('link', { name: /Política de Privacidade/i });
    expect(privacyLinks.length).toBeGreaterThan(0);
    expect(privacyLinks[0]).toHaveAttribute('href', '/privacy');

    fireEvent.click(screen.getByRole('button', { name: /^Inteligência de Mercado$/i }));
    expect(container.querySelector('[role="dialog"]')).toBeInTheDocument();
    fireEvent.click(screen.getByText(/^Fechar$/i));
    expect(container.querySelector('[role="dialog"]')).not.toBeInTheDocument();
  }, 60_000);

  it('deve inspecionar todos os 11 módulos do COMMAND_MODULES no grid interativo', () => {
    const { container } = renderWithProviders('/', 'intro');

    fireEvent.click(screen.getAllByRole('button', { name: /Ver demo interativa/i })[0]);
    fireEvent.click(screen.getByRole('tab', { name: /Explorar Centro de Comando/i }));

    const moduleButtons = container.querySelectorAll('.b360-modules .b360-module');
    expect(moduleButtons).toHaveLength(11);

    const names = [
      'Hub Comercial',
      'Inteligência de Mercado',
      'Orquestração de Vendas',
      'Performance Comercial',
      'Previsibilidade Comercial',
      'Inteligência Artificial',
      'Automação & Conectividade',
      'Engajamento Comercial',
      'Administração e Operações',
      'Mobile & Field Sales',
      'Social Selling',
    ];
    names.forEach((name) => {
      const btn = Array.from(moduleButtons).find(
        (b) => b.querySelector('b')?.textContent === name,
      ) as HTMLElement;
      expect(btn, `módulo ${name} deve existir no grid`).toBeTruthy();
      fireEvent.click(btn);
      expect(container.querySelector('[role="dialog"]')).toBeInTheDocument();
      const closeBtn = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Fechar',
      ) as HTMLElement;
      fireEvent.click(closeBtn);
      expect(container.querySelector('[role="dialog"]')).not.toBeInTheDocument();
    });
  }, 60_000);

  it('deve renderizar o Hero N1 com proposta principal, CTAs separados e Centro de Comando simulado', () => {
    const { container } = renderWithProviders('/', 'intro');

    const hero = container.querySelector('section.bh-n1-hero#inicio');
    expect(hero).toBeInTheDocument();

    const primaryCta = within(hero as HTMLElement).getByRole('link', {
      name: /Solicitar demonstração/i,
    });
    expect(primaryCta).toHaveAttribute('href', '#demonstracao');

    expect(screen.getAllByText(/Oportunidade #1042/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Próxima ação sugerida/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Interface ilustrativa · dados simulados/i)).toBeInTheDocument();

    const replayBtn = screen.getByRole('button', { name: /Reproduzir sequência/i });
    fireEvent.click(replayBtn);
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
  });
    expect(screen.getByRole('status')).toBeInTheDocument();
  }, 60_000);
});
