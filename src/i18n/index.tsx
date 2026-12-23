import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

export type Locale = 'pt-BR' | 'en-US';
export type TranslationVars = Record<string, string | number>;

const ptBR: Record<string, string> = {
  'common.back': 'Voltar',
  'common.continue': 'Continuar',
  'common.dismiss': 'Dispensar',
  'common.open': 'Abrir',
  'common.retry': 'Tentar novamente',
  'common.saveAndOpenDashboard': 'Salvar e ir para o Dashboard',
  'common.saving': 'Salvando...',
  'common.tryAgain': 'Tentar salvar novamente',
  'setup.welcomeTitle': 'Bem-vindo(a) ao Birth Hub 360',
  'setup.welcomeSubtitle': 'Configure os módulos que sua organização vai utilizar.',
  'setup.loadingModules': 'Carregando módulos da organização...',
  'setup.loadErrorTitle': 'Não foi possível carregar os módulos',
  'setup.confirmTitle': 'Confirmar configuração',
  'setup.confirmDescription':
    'Você selecionou {{count}} módulo(s). A configuração só é gravada quando você confirmar abaixo; depois, poderá alterá-la na aba de Administração.',
  'setup.requiredModule': 'Módulo Base Obrigatório',
  'setup.comingSoonModule': 'Em Breve',
  'setup.saveErrorTitle': 'Configuração não foi salva',
  'setup.stepOf': 'Passo {{step}} de {{total}}',
  'setup.selectedModulesSummary': 'Módulos selecionados',
  'setup.selectedCount': '{{count}} módulo(s) selecionado(s)',
  'setup.lastStep': 'Último passo',
  'setup.oneRemaining': 'Falta só 1 passo',
  'setup.firstStep': 'Vamos começar',
  'setup.welcome': 'Que bom ver você',
  'setup.finalStretch': 'Reta final',
  'setup.congrats': 'Parabéns, você chegou ao fim',
  'setup.thanks': 'Obrigado por acompanhar',
  'setup.goodJob': 'Bom trabalho',
  'setup.youDidIt': 'Você conseguiu',
  'setup.readyToExplore': 'Pronto para explorar',
  'setup.allSet': 'Tudo pronto por aqui',
  'setup.goodJourney': 'Boa jornada',
  'setup.goodLuck': 'Muito sucesso',
  'setup.achievement': 'Boa conquista',
  'setup.together': 'Seguimos juntos',
  'setup.countOnUs': 'Conte conosco',
  'setup.seeYouSoon': 'Até logo',
  'setup.comeBack': 'Volte sempre',
  'tour.step1':
    'Olá! Bem-vindo à nossa plataforma B2B. Eu sou a Inteligência Artificial do sistema. Estou aqui para ajudar você a dominar a prospecção.',
  'tour.step2':
    'Aqui na página inicial, você deve escolher em qual operação deseja trabalhar: Birth Hub 360. Cada uma tem ferramentas e identidades próprias.',
  'tour.step3':
    "Na parte inferior, você sempre terá acesso ao 'Dock de Inteligências'. Lá estão nossas ferramentas avançadas, como o Copilot e o simulador de Roleplay.",
  'tour.step4':
    'Tudo pronto! Se precisar de mim, estarei sempre no canto inferior. Vamos começar a vender!',
  'tour.skip': 'Pular Tour',
  'tour.next': 'Avançar',
  'tour.back': 'Anterior',
  'tour.start': 'Começar',
  'tour.localStateNote': 'Este tour é lembrado só neste navegador e dispositivo.',
  'tour.dialogLabel': 'Tour de boas-vindas',
  'tour.stepOf': 'Passo {{step}} de {{total}}',
  'tour.remaining': 'Faltam {{count}} passo(s)',
  'tour.lastStep': 'Último passo',
  'tour.oneRemaining': 'Falta só 1 passo',
  'tour.halfway': 'Você já passou da metade',
  'tour.firstStep': 'Vamos começar',
  'tour.welcome': 'Que bom ver você',
  'tour.almostThere': 'Quase lá',
  'tour.finalStretch': 'Reta final',
  'tour.congrats': 'Parabéns, você chegou ao fim',
  'tour.thanks': 'Obrigado por acompanhar',
  'tour.goodJob': 'Bom trabalho',
  'tour.youDidIt': 'Você conseguiu',
  'tour.readyToExplore': 'Pronto para explorar',
  'tour.allSet': 'Tudo pronto por aqui',
  'tour.goodJourney': 'Boa jornada',
  'tour.goodLuck': 'Muito sucesso',
  'tour.achievement': 'Boa conquista',
  'tour.together': 'Seguimos juntos',
  'tour.countOnUs': 'Conte conosco',
  'tour.seeYouSoon': 'Até logo',
  'tour.comeBack': 'Volte sempre',
  'firstSteps.title': 'Primeiros passos',
  'firstSteps.subtitle':
    'Conclua as ações essenciais para o seu papel e deixe a plataforma pronta para o dia a dia.',
  'firstSteps.progress': '{{completed}} de {{total}} concluídos ({{percent}}%)',
  'firstSteps.localStateNote':
    'Progresso salvo só neste navegador e dispositivo; ele não acompanha você em outro aparelho.',
  'firstSteps.dismiss': 'Dispensar checklist',
  'firstSteps.allDone': 'Tudo pronto! Você concluiu os primeiros passos.',
  'firstSteps.congrats': 'Parabéns, você chegou ao fim',
  'firstSteps.thanks': 'Obrigado por acompanhar',
  'firstSteps.goodJob': 'Bom trabalho',
  'firstSteps.youDidIt': 'Você conseguiu',
  'firstSteps.readyToExplore': 'Pronto para explorar',
  'firstSteps.allSet': 'Tudo pronto por aqui',
  'firstSteps.goodJourney': 'Boa jornada',
  'firstSteps.goodLuck': 'Muito sucesso',
  'firstSteps.achievement': 'Boa conquista',
  'firstSteps.together': 'Seguimos juntos',
  'firstSteps.countOnUs': 'Conte conosco',
  'firstSteps.seeYouSoon': 'Até logo',
  'firstSteps.next': 'Próximo passo',
  'firstSteps.remaining': 'Faltam {{count}} passo(s)',
  'firstSteps.lastRemaining': 'Falta só 1 passo',
  'firstSteps.halfway': 'Você já passou da metade',
  'firstSteps.firstStep': 'Comece pelo próximo passo abaixo',
  'firstSteps.welcome': 'Que bom ver você',
  'firstSteps.almostThere': 'Quase lá',
  'firstSteps.goodStart': 'Bom começo',
  'firstSteps.keepGoing': 'Continue assim',
  'firstSteps.greatPace': 'Ótimo ritmo',
  'firstSteps.finalStretch': 'Reta final',
  'firstSteps.complete': 'Marcar como concluído',
  'firstSteps.completed': 'Concluído',
  'firstSteps.step.workspace.title': 'Conheça seu workspace',
  'firstSteps.step.workspace.description': 'Veja os módulos e atalhos liberados para o seu papel.',
  'firstSteps.step.crm.title': 'Abra o pipeline comercial',
  'firstSteps.step.crm.description':
    'Revise o funil, os negócios ativos e o próximo passo de cada oportunidade.',
  'firstSteps.step.settings.title': 'Revise preferências',
  'firstSteps.step.settings.description':
    'Ajuste tema, integrações e preferências que afetam sua rotina.',
  'firstSteps.step.forecast.title': 'Confira a previsibilidade',
  'firstSteps.step.forecast.description':
    'Valide metas, forecast e leitura de receita com o time de gestão.',
  'firstSteps.step.team.title': 'Ajuste a equipe',
  'firstSteps.step.team.description':
    'Convide usuários e confirme os papéis antes de liberar o acesso.',
  'firstSteps.step.moduleAccess.title': 'Libere módulos por pessoa',
  'firstSteps.step.moduleAccess.description':
    'Defina quais módulos cada usuário pode acessar na organização.',
  'firstSteps.step.prospect.title': 'Encontre uma conta para trabalhar',
  'firstSteps.step.prospect.description':
    'Use a prospecção para montar a próxima lista de contas e decisores.',
  'firstSteps.step.activities.title': 'Registre a primeira atividade',
  'firstSteps.step.activities.description':
    'Crie uma tarefa ou registre um contato para manter o histórico real.',
  'firstSteps.step.mesa.title': 'Abra a mesa de tratamento',
  'firstSteps.step.mesa.description':
    'Trabalhe a fila de leads e priorize o próximo atendimento comercial.',
  'firstSteps.step.dashboard.title': 'Acompanhe o dashboard',
  'firstSteps.step.dashboard.description':
    'Use os indicadores para acompanhar a operação sem alterar dados.',
  'firstSteps.step.reports.title': 'Explore relatórios',
  'firstSteps.step.reports.description':
    'Consulte os relatórios disponíveis para leitura e acompanhamento.',
};

const enUS: Record<string, string> = {
  'common.back': 'Back',
  'common.continue': 'Continue',
  'common.dismiss': 'Dismiss',
  'common.open': 'Open',
  'common.retry': 'Try again',
  'common.saveAndOpenDashboard': 'Save and go to Dashboard',
  'common.saving': 'Saving...',
  'common.tryAgain': 'Try saving again',
  'setup.welcomeTitle': 'Welcome to Birth Hub 360',
  'setup.welcomeSubtitle': 'Configure the modules your organization will use.',
  'setup.loadingModules': 'Loading organization modules...',
  'setup.loadErrorTitle': 'We could not load the modules',
  'setup.confirmTitle': 'Confirm configuration',
  'setup.confirmDescription':
    'You selected {{count}} module(s). The configuration is only saved when you confirm below; afterwards, you can change it in Administration.',
  'setup.requiredModule': 'Required base module',
  'setup.comingSoonModule': 'Coming Soon',
  'setup.saveErrorTitle': 'Configuration was not saved',
  'setup.stepOf': 'Step {{step}} of {{total}}',
  'setup.selectedModulesSummary': 'Selected modules',
  'setup.selectedCount': '{{count}} module(s) selected',
  'setup.lastStep': 'Last step',
  'setup.oneRemaining': 'Only 1 step remaining',
  'setup.firstStep': "Let's get started",
  'setup.welcome': 'Great to see you',
  'setup.finalStretch': 'Final stretch',
  'setup.congrats': 'Congrats, you reached the end',
  'setup.thanks': 'Thanks for following along',
  'setup.goodJob': 'Good job',
  'setup.youDidIt': 'You did it',
  'setup.readyToExplore': 'Ready to explore',
  'setup.allSet': 'All set here',
  'setup.goodJourney': 'Happy journey',
  'setup.goodLuck': 'Great success',
  'setup.achievement': 'Nice achievement',
  'setup.together': 'We go together',
  'setup.countOnUs': 'Count on us',
  'setup.seeYouSoon': 'See you soon',
  'setup.comeBack': 'Come back anytime',
  'tour.step1':
    "Hi! Welcome to our B2B platform. I am the system's Artificial Intelligence. I am here to help you master prospecting.",
  'tour.step2':
    'Here on the home page, choose which operation you want to work in: Birth Hub 360. Each one has its own tools and identity.',
  'tour.step3':
    "At the bottom, you will always have access to the 'Intelligence Dock'. That is where our advanced tools live, such as Copilot and the Roleplay simulator.",
  'tour.step4': "All set! If you need me, I will always be in the bottom corner. Let's start selling!",
  'tour.skip': 'Skip Tour',
  'tour.next': 'Next',
  'tour.back': 'Back',
  'tour.start': 'Get started',
  'tour.localStateNote': 'This tour is remembered only in this browser and device.',
  'tour.dialogLabel': 'Welcome tour',
  'tour.stepOf': 'Step {{step}} of {{total}}',
  'tour.remaining': '{{count}} step(s) remaining',
  'tour.lastStep': 'Last step',
  'tour.oneRemaining': 'Only 1 step remaining',
  'tour.halfway': 'You are past halfway',
  'tour.firstStep': "Let's get started",
  'tour.welcome': 'Great to see you',
  'tour.almostThere': 'Almost there',
  'tour.finalStretch': 'Final stretch',
  'tour.congrats': 'Congrats, you reached the end',
  'tour.thanks': 'Thanks for following along',
  'tour.goodJob': 'Good job',
  'tour.youDidIt': 'You did it',
  'tour.readyToExplore': 'Ready to explore',
  'tour.allSet': 'All set here',
  'tour.goodJourney': 'Happy journey',
  'tour.goodLuck': 'Great success',
  'tour.achievement': 'Nice achievement',
  'tour.together': 'We go together',
  'tour.countOnUs': 'Count on us',
  'tour.seeYouSoon': 'See you soon',
  'tour.comeBack': 'Come back anytime',
  'firstSteps.title': 'First steps',
  'firstSteps.subtitle':
    'Complete the essential actions for your role and get the platform ready for daily work.',
  'firstSteps.progress': '{{completed}} of {{total}} completed ({{percent}}%)',
  'firstSteps.localStateNote':
    'Progress is saved only in this browser and device; it does not follow you to another device.',
  'firstSteps.dismiss': 'Dismiss checklist',
  'firstSteps.allDone': 'All set! You completed the first steps.',
  'firstSteps.congrats': 'Congrats, you reached the end',
  'firstSteps.thanks': 'Thanks for following along',
  'firstSteps.goodJob': 'Good job',
  'firstSteps.youDidIt': 'You did it',
  'firstSteps.readyToExplore': 'Ready to explore',
  'firstSteps.allSet': 'All set here',
  'firstSteps.goodJourney': 'Happy journey',
  'firstSteps.goodLuck': 'Great success',
  'firstSteps.achievement': 'Nice achievement',
  'firstSteps.together': 'We go together',
  'firstSteps.countOnUs': 'Count on us',
  'firstSteps.seeYouSoon': 'See you soon',
  'firstSteps.next': 'Next step',
  'firstSteps.remaining': '{{count}} step(s) remaining',
  'firstSteps.lastRemaining': 'Only 1 step remaining',
  'firstSteps.halfway': 'You are past halfway',
  'firstSteps.firstStep': 'Start with the next step below',
  'firstSteps.welcome': 'Great to see you',
  'firstSteps.almostThere': 'Almost there',
  'firstSteps.goodStart': 'Good start',
  'firstSteps.keepGoing': 'Keep going',
  'firstSteps.greatPace': 'Great pace',
  'firstSteps.finalStretch': 'Final stretch',
  'firstSteps.complete': 'Mark as completed',
  'firstSteps.completed': 'Completed',
  'firstSteps.step.workspace.title': 'Meet your workspace',
  'firstSteps.step.workspace.description': 'See the modules and shortcuts enabled for your role.',
  'firstSteps.step.crm.title': 'Open the sales pipeline',
  'firstSteps.step.crm.description':
    'Review the funnel, active deals, and the next step for each opportunity.',
  'firstSteps.step.settings.title': 'Review preferences',
  'firstSteps.step.settings.description':
    'Adjust theme, integrations, and preferences that affect your routine.',
  'firstSteps.step.forecast.title': 'Check predictability',
  'firstSteps.step.forecast.description':
    'Validate goals, forecast, and revenue reading with the management team.',
  'firstSteps.step.team.title': 'Set up the team',
  'firstSteps.step.team.description': 'Invite users and confirm roles before enabling access.',
  'firstSteps.step.moduleAccess.title': 'Enable modules per person',
  'firstSteps.step.moduleAccess.description':
    'Define which modules each user can access in the organization.',
  'firstSteps.step.prospect.title': 'Find an account to work on',
  'firstSteps.step.prospect.description':
    'Use prospecting to build the next list of accounts and decision makers.',
  'firstSteps.step.activities.title': 'Register the first activity',
  'firstSteps.step.activities.description':
    'Create a task or log a contact to keep the real history.',
  'firstSteps.step.mesa.title': 'Open the treatment desk',
  'firstSteps.step.mesa.description':
    'Work the lead queue and prioritize the next commercial touch.',
  'firstSteps.step.dashboard.title': 'Follow the dashboard',
  'firstSteps.step.dashboard.description':
    'Use the indicators to follow operations without changing data.',
  'firstSteps.step.reports.title': 'Explore reports',
  'firstSteps.step.reports.description': 'Check the available reports for reading and follow-up.',
};

const MESSAGES: Record<Locale, Record<string, string>> = {
  'pt-BR': ptBR,
  'en-US': enUS,
};

const LOCALE_STORAGE_KEY = '@birthhub360:locale';

function isLocale(value: string | null): value is Locale {
  return value === 'pt-BR' || value === 'en-US';
}

function readStoredLocale(): Locale {
  if (typeof window === 'undefined') return 'pt-BR';
  const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
  return isLocale(stored) ? stored : 'pt-BR';
}

export function translate(locale: Locale, key: string, vars?: TranslationVars): string {
  const template = MESSAGES[locale][key] ?? MESSAGES['pt-BR'][key] ?? key;
  if (!vars) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
    const value = vars[name];
    return value === undefined ? `{{${name}}}` : String(value);
  });
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, vars?: TranslationVars) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readStoredLocale);

  useEffect(() => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  }, [locale]);

  const setLocale = useCallback((next: Locale) => setLocaleState(next), []);
  const t = useCallback(
    (key: string, vars?: TranslationVars) => translate(locale, key, vars),
    [locale],
  );
  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

// Fallback pt-BR para renders isolados (testes de unidade, storybook-like) que montam
// componentes consumidores sem o provider — evita crash e mantém copy padrão.
const FALLBACK_I18N: I18nContextValue = {
  locale: 'pt-BR',
  setLocale: () => undefined,
  t: (key, vars) => translate('pt-BR', key, vars),
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext) ?? FALLBACK_I18N;
}
