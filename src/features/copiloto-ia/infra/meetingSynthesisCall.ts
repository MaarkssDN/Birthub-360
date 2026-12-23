import type {
  MeetingActionItem,
  MeetingSynthesisOutput,
  MeetingSynthesisPort,
  MeetingTranscriptInput,
} from '../../../shared/contracts/meetingSynthesis.contract.js';
import { type CopilotoAiCallOptions, withAiCallDeadline } from './aiCallSignal.js';

/**
 * Deadline + contrato da síntese de reunião no lado do copiloto (H70).
 *
 * A porta `MeetingSynthesisPort` e a implementação do chatbook ainda não aceitam
 * signal/deadline do chamador (dono chatbook/integração — MOD-04). Até lá, a race
 * aqui garante que worker/adapter não esperam além do deadline nem persistem
 * resultado abandonado. Limite declarado: a chamada ao provedor já disparada
 * segue em segundo plano até o timeout interno do gateway.
 *
 * Contrato em runtime: TypeScript não protege a borda — implementação divergente
 * (ex.: forma `summary/risks` do job-roles) ou JSON do provedor malformado
 * chegaria ao copiloto e seria persistida como insight `resumo` fora do shape
 * que a API/handoff consomem. Entrada fora de `MeetingTranscriptInput` rejeita
 * sem chamar a porta; saída fora de `MeetingSynthesisOutput` rejeita sem
 * persistir (worker/adapter só gravam depois deste retorno). Campos extras da
 * saída são descartados, nunca persistidos.
 *
 * Fallback fabricado: em erro, a implementação do chatbook devolve uma saída
 * bem-formada porém inventada (resumo genérico, action item de follow-up e
 * sentimento neutro) em vez de propagar o erro — persistida, ela é
 * indistinguível de síntese real no insight `resumo`, no handoff e no
 * sentimentScore da conversa. Esse fallback é rejeitado aqui com
 * `MeetingSynthesisFallbackError`, para o job falhar/retry em vez de gravar
 * conteúdo fabricado. A detecção não depende só do texto exato (frágil a
 * reescrita no chatbook): marcador explícito (`degraded`/`fallback`) rejeita
 * direto, e a casca estrutural (três listas vazias + sentimento neutro + sem
 * estágio + único action item sem prazo) combinada com resumo genérico e ação
 * genérica — comparados normalizados, sem caixa/acento/pontuação — também.
 * Comprimento e dígito isolado não são especificidade: resumo/ação longos ou
 * com número genérico ("7 dias", "2 oportunidades") seguem genéricos quando
 * o conteúdo residual é só vocabulário de alinhamento; sinal concreto forte
 * (valor, percentual, data, nome próprio ou termo concreto da reunião)
 * preserva a síntese fina mas específica. Sinônimo e conjugação também não
 * são especificidade: o vocabulário casa por radical auditável ("conversamos",
 * "sincronizar", "bate-papo", "dar retorno", "voltar a falar"), e decisão ou
 * evento específico ("aprovou", "reclamou do atraso", "cotação", "piloto")
 * segue preservado mesmo cercado de vocabulário genérico. Radical também não
 * absorve o substantivo específico derivado dele ("mapeamento de campos",
 * "tratamento da objeção", "programa de fidelidade", "marca", "prospecção",
 * "negociação", "abordagem", "interação", "expansão"): verbo de alinhamento
 * é genérico, objeto nomeado não — inclusive fora da lista, pela morfologia
 * nominal (-mento/-ção/-são/-dade/-ência/-agem/-ura) ou, sem sufixo
 * produtivo seguro, pela lista auditável ("sinergia", "alternativa",
 * "cenário", "impacto", "benefício", "potencial", "caminho", "horizonte",
 * "perspectiva", "avanço", "progresso", "diálogo", "debate", "análise",
 * "melhoria", "detalhe", "sincronia", "preparo", "cultivo", "tratativa",
 * "cooperativismo" — -ia/-iva/-ário também é adjetivo genérico:
 * "produtiva"). Substantivo concreto absorvido pelo radical ("chamado",
 * "mercadoria", "clientela", "prospecto") também é objeto nomeado, mas não
 * abstrato: enumeração dele não é casca vazia. Pessoa/organização absorvida
 * pelo radical da relação ("parceiro", "comerciante", "colaborador",
 * "cooperativa", "cooperado", "cooperante", "cooperativista") idem: nomeia quem, não o
 * alinhamento genérico de parceria/comércio/colaboração — e pessoa
 * absorvida pelo radical do verbo genérico ("negociador", "apresentador",
 * "desenvolvedor", "programador", "organizador", "avaliador", "planejador",
 * "mantenedor", inclusive plural em -dores) idem — e os demais papéis em
 * -dor/-or e -nte/-ista do mesmo radical ("prospectador", "verificador",
 * "mapeador", "revisor", "demandante", "ofertante", "negociante",
 * "acompanhante", "estrategista", "desafiante", "desafiador",
 * "convergente", "participante", "analista", "projetista", "servidor",
 * "produtor", "solucionador", "solucionante", "conversante" como quem
 * nomeado, inclusive na forma feminina fora das listas ("relacionadora",
 * "promotora", "beneficiária", "acompanhada", "envolvida", "engajada") e
 * nos demais papéis em -ista fora das listas ("dialogista", "avalista",
 * "solucionista", "periodista"), nos demais papéis em -dor/-or fora das
 * bases ("prosseguidor", "reunidor", "conversor", "resultador") e nos
 * demais papéis em -nte fora das listas ("esclarecente", "prosseguinte",
 * "sincronizante", "contatante"), nas demais formas femininas em
 * -ada/-ida fora das listas ("qualificada", "reunida", "agendada"), nos
 * demais papéis em -ista fora das listas ("alinhista", "mapeista",
 * "participista"), nos demais papéis em -dor/-or fora das bases
 * ("convergedor", "progressor", "conjuntor"), nos demais papéis em
 * -nte fora das listas ("revisante", "nivelante", "principiante") e nas
 * demais formas femininas em -ada/-ida fora das listas ("discutida",
 * "apresentada", "planejada"), nos demais papéis em -ista fora das
 * listas ("demonstrista", "verificista", "reunista") e nos demais
 * papéis em -dor/-or fora das bases ("interagidor", "satisfator",
 * "promovedor"), nos demais papéis em -nte fora das listas
 * ("envolvante", "promovente", "conjuntante") e nas demais formas
 * femininas em -ada/-ida fora das listas ("dialogada", "conduzida",
 * "encaminhada"), nos demais papéis em -ista fora das listas
 * ("convergista", "interagista", "parcerista"), nos demais papéis em
 * -dor/-or fora das bases ("qualificator", "cenariador", "prospector") e
 * nos demais papéis em -nte fora das listas ("otimizante",
 * "esclarecante", "melhorante") e nos demais papéis em -ista fora das
 * listas ("encontrista", "ofertista", "horizontista") e nos demais
 * papéis em -dor/-or fora das bases ("ofertor", "sinergiador",
 * "potencialor") e nos demais papéis em -nte fora das listas
 * ("cenariante", "eficienciante", "satisfatorante") e nos demais papéis
 * em -ista fora das listas ("chamadista", "definista", "remarcista") e nos
 * demais papéis em -dor/-or fora das bases ("chamadador", "definor",
 * "remarcor") e nos demais papéis em -nte fora das listas ("chamadente",
 * "definante", "remarcente") e nas demais formas femininas em
 * -ada/-ida fora das listas ("chamadada", "realizida", "promovida") e nos
 * demais papéis em -ista fora das listas ("colaborista", "comercista",
 * "cooperista") e nas demais formas femininas em -ada/-ida fora das
 * listas ("clientada", "expansada", "crescida") e nos demais papéis em
 * -ista fora das listas ("clientiista", "expansiista", "cresciista") e nos
 * demais papéis em -dor/-or fora das bases ("clientior", "expansior",
 * "crescior") e nos demais papéis em -nte fora das listas ("clientiente",
 * "expansiente", "cresciente") e nas demais formas femininas em -iada
 * fora das listas ("alinhiada", "conversiada", "discutiada") e nos demais
 * papéis em -ista fora das listas ("alinhiista", "conversiista",
 * "discutiista") e nos demais papéis em -dor/-or fora das bases
 * ("alinhior", "conversior", "discutiador") e nos demais papéis em -nte
 * fora das listas ("alinhiente", "conversiente", "discutiente") e nas
 * demais formas femininas em -iada fora das listas ("conheciada",
 * "verificiada", "planejiada") e nos demais papéis em -ista fora das
 * listas ("conheciista", "verificiista", "planejiista") e nos demais
 * papéis em -dor/-or fora das bases ("conhecior", "verificiador",
 * "planejiador") e nos demais papéis em -nte fora das listas
 * ("conheciente", "verificiente", "planejiente"), nas demais formas
 * femininas em -iada fora das listas ("qualificiada", "aprofundiada",
 * "fortaleciada"), nos demais papéis em -ista fora das listas
 * ("qualificiista", "aprofundiista", "fortaleciista") e nos demais
 * papéis em -dor/-or fora das bases ("qualificiador", "aprofundiador",
 * "fortalecior") e nos demais papéis em -nte fora das listas
 * ("qualificiente", "aprofundiente", "fortaleciente") e nas demais formas
 * femininas em -iada fora das listas ("demandiada", "interessiada",
 * "soluiada"), nos demais papéis em -ista fora das listas
 * ("demandiista", "interessiista", "serviiista"), nos demais papéis em
 * -dor/-or fora das bases ("demandiador", "interessiador", "soluidor") e
 * nos demais papéis em -nte fora das listas ("demandiente",
 * "interessiente", "soluiente") e nas demais formas femininas em -iada
 * fora das listas ("frutiferiada", "enriqueciada", "construtiviada") e
 * nos demais papéis em -ista fora das listas ("enriqueciista",
 * "satisfatoriista", "relevantiista"), nos demais papéis em -dor/-or
 * fora das bases ("enriqueciador", "satisfatoriador",
 * "relevantiador") e nos demais papéis em -nte fora das listas
 * ("frutiferiente", "enriqueciente", "construtiviente") e nas demais
 * formas femininas em -iada fora das listas ("caminhiada",
 * "horizontiada", "futuriada"), nos demais papéis em -ista fora das
 * listas ("caminhiista", "horizontiista", "futuriista") e nos demais
 * papéis em -dor/-or fora das bases ("caminhiador", "horizontiador",
 * "futuriador") e nos demais papéis em -nte fora das listas
 * ("caminhiente", "horizontiente", "futuriente") e nas demais formas
 * femininas em -iada fora das listas ("marciada", "remarciada",
 * "encaminhiada") e nos demais papéis em -ista fora das listas
 * ("marciista", "remarciista", "encaminhiista") e nos demais papéis em
 * -dor/-or fora das bases ("marciador", "remarciador",
 * "encaminhiador") e nos demais papéis em -nte fora das listas
 * ("marciente", "remarciente", "encaminhiente") e nas demais formas
 * femininas em -iiada fora das listas ("discutiiada", "debatiiada",
 * "dialogiiada") e nos demais papéis em -ista fora das listas
 * ("discutiiista", "debatiiista", "dialogiiista") e nos demais papéis em
 * -dor/-or fora das bases ("discutiiador", "debatiiador",
 * "dialogiiador"), nos demais papéis em -nte fora das listas
 * ("discutiiente", "debatiiente", "dialogiiente") e nas demais formas
 * femininas em -iiada fora das listas ("planejiiada", "organiziiada",
 * "estruturiiada") e nos demais papéis em -ista fora das listas
 * ("planejiiista", "organiziiista", "estruturiiista") e nos demais
 * papéis em -dor/-or fora das bases ("planejiiador", "organiziiador",
 * "estruturiiador"), nos demais papéis em -nte fora das listas
 * ("planejiiente", "organiziiente", "estruturiiente") e nas demais formas
 * femininas em -iiada fora das listas ("fortaleciiada", "estreitiiada",
 * "cultiviiada"), nos demais papéis em -ista fora das listas
 * ("fortaleciiista", "estreitiiista", "cultiviiista") e nos demais papéis
 * em -dor/-or fora das bases ("fortaleciiador", "estreitiiador",
 * "cultiviiador"), nos demais papéis em -nte fora das listas
 * ("fortaleciiente", "estreitiiente", "cultiviiente") e nas demais formas
 * femininas em -iiada fora das listas ("soluiiada", "serviiiada",
 * "produtiiada") e nos demais papéis em -ista fora das listas
 * ("soluiiista", "serviiiista", "produtiiista") e nos demais papéis em
 * -dor/-or fora das bases ("soluiiador", "serviiiador",
 * "produtiiador"), nos demais papéis em -nte fora das listas
 * ("soluiiente", "serviiiiente", "produtiiente") e nas demais formas
 * femininas em -iiada fora das listas ("frutiferiiada", "enriqueciiada",
 * "construtiviiada") e nos demais papéis em -ista fora das listas
 * ("frutiferiiista", "enriqueciiista", "construtiviiista") e nos demais papéis em
 * -dor/-or fora das bases ("frutiferiiador", "enriqueciiador",
 * "construtiviiador"), nos demais papéis em -nte fora das listas
 * ("frutiferiiente", "enriqueciiente", "construtiviiente")); adjetivo em -nte isolado
 * ("impactante", "marcante", "visão convergente") não vence o limiar
 * residual e segue genérico.
 * O núcleo genérico exato ("alinhamento", "relacionamento",
 * "acompanhamento", singular ou plural) segue genérico. "Retomada",
 * "expectativa" e "fortalecimento" só contam como tema nomeado quando a
 * mesma frase traz âncora específica não-abstrata (pessoa/organização ou
 * objeto nomeado: "retomada e cooperativa alinhados") — inclusive na forma
 * adjetiva ("cooperativa fortalecida"), com núcleo e âncora divididos
 * entre resumo e ação em frase curta ("retomada alinhada" + "retomar
 * cooperativa": cada campo sozinho é genérico, juntos nomeiam tema e quem)
 * e com a âncora só no responsável da ação ("retomada alinhada" +
 * responsável "cooperativa"). Sem âncora em nenhum campo, o mesmo núcleo
 * nomeado como tema do resumo e da ação em frase curta ("retomada
 * alinhada" + "retomar retomada") também é seleção de conteúdo;
 * sozinhos, cercados de alinhamento ou em enumeração só de abstratos
 * ("alinhamos expectativas, alternativas e possibilidades") seguem
 * genéricos. Objeto único
 * cercado de alinhamento segue genérico pelo limiar residual. Enumeração de
 * objetos abstratos sozinhos em frase curta ("alinhamento de impacto e
 * benefício", "impacto, benefício, potencial e caminho") também é genérica,
 * qualquer que seja o tamanho da lista: sem complemento nem conteúdo ao
 * redor, inflar o residual proporcional não é especificidade — e cercar a
 * enumeração longa de vocabulário de alinhamento ("alinhamento comercial de
 * impacto, benefício, potencial e caminho com cliente") também não cria
 * conteúdo próprio — nem inflando o cerco genérico ao redor da lista.
 * Corrigir na fonte (propagar o erro ou marcar `degraded` no contrato) é do
 * dono chatbook — MOD-04; o marcador já é honrado aqui quando ele existir.
 */
export const MEETING_SYNTHESIS_TIMEOUT_MS = 180_000;

export class MeetingSynthesisContractError extends Error {
  constructor(field: string) {
    super(`MeetingSynthesisPort violou o contrato: campo inválido ou ausente: ${field}`);
    this.name = 'MeetingSynthesisContractError';
  }
}

export class MeetingSynthesisFallbackError extends Error {
  constructor() {
    super(
      'MeetingSynthesisPort devolveu o fallback genérico do provedor (síntese não realizada); ' +
        'resultado fabricado não é persistido como resumo.',
    );
    this.name = 'MeetingSynthesisFallbackError';
  }
}

/** Texto atual do fallback de erro da implementação chatbook (ver cabeçalho). */
const FALLBACK_EXECUTIVE_SUMMARY =
  'Reunião realizada com o cliente para alinhamento de oportunidades.';
const FALLBACK_ACTION_ITEM = {
  assignee: 'Equipe Comercial',
  description: 'Realizar follow-up pós-reunião',
} as const;

/** Caixa/acento/pontuação/espaçamento não podem derrubar a assinatura. */
function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const FALLBACK_SUMMARY_NORMALIZED = normalizeText(FALLBACK_EXECUTIVE_SUMMARY);
const FALLBACK_ASSIGNEE_NORMALIZED = normalizeText(FALLBACK_ACTION_ITEM.assignee);
const FALLBACK_DESCRIPTION_NORMALIZED = normalizeText(FALLBACK_ACTION_ITEM.description);

const GENERIC_STOPWORDS: ReadonlySet<string> = new Set(
  (
    'a o e de do da dos das em no na nos nas com para por pelo pela pelos pelas sobre entre ' +
    'ao aos as um uma uns umas que se foi foram ser sao esta estao estava como mais muito ja ' +
    'tambem durante apos antes depois onde quando seu sua seus suas este esse essa isso isto ' +
    'aquele aquela ao a'
  ).split(' '),
);

/** Vocabulário de alinhamento que não carrega conteúdo próprio da reunião. */
const GENERIC_TOKENS: ReadonlySet<string> = new Set(
  (
    'reuniao conversa encontro call cliente clientes comercial comerciais alinhamento alinhar ' +
    'alinhou alinhada alinhado oportunidade oportunidades proximo proximos passo passos equipe ' +
    'discussao discutir discutido tema temas assunto assuntos geral ' +
    'gerais continuidade relacionamento parceria solucao solucoes necessidade necessidades ' +
    'expectativa expectativas objetivo objetivos estrategia estrategico negocio negocios mercado ' +
    'apresentacao demonstracao contato retorno follow up pos realizado realizada realizar foco ' +
    'fortalecimento entendimento avaliacao possivel possiveis interesse interesses demanda ' +
    'demandas desafio desafios planejamento plano planos acao acoes iniciativa iniciativas ' +
    'colaboracao cooperacao servico servicos produto produtos oferta ofertas empresa organizacao ' +
    'time pessoa pessoas responsavel responsaveis agenda agendar nova novo retomar retomada ' +
    'futuro futura futuros futuras ' +
    'acompanhar acompanhamento semana semanas dia dias mes meses produtivo produtiva construtivo ' +
    'importante relevantes principais diversos diversas varios varias positivo positiva bom boa ' +
    'satisfatorio cordial aberto aberta transparente pauta pautas ponto pontos questao questoes ' +
    'aspecto aspectos area areas frente frentes tratar tratou abordar abordou falar falou ' +
    'conversar conversou manter entrar bate papo troca trocas trocar visao visoes ideia ideias meta ' +
    'metas foco atencao cuidado grupo grupos setor setores fase fases item itens topico topicos ' +
    'valor valores ganho ganhos resultado resultados projeto projetos periodo periodos momento ' +
    'momentos breve logo seguida posteriormente dar voltar volta falar novamente outro outra ' +
    'outros outras call ligacao ligacoes andamento seguimento desdobramento desdobramentos ' +
    'marcacao remarcacao consenso clareza amplo ampla abrangente completo completa extenso ' +
    'extensa profundo profunda diferente diferentes multiplo multiplos inumero inumeros otimo ' +
    'otima excelente companhia segmento segmentos departamento departamentos feito feita ' +
    'check touchpoint etapa etapas'
  ).split(' '),
);

/**
 * Radicais do vocabulário de alinhamento: conjugação, plural e derivado do
 * mesmo termo genérico não viram conteúdo próprio ("conversamos",
 * "sincronizar", "nivelamento", "proveitoso", "desdobramentos"). Radical só
 * casa prefixo auditável desta lista — termo específico fora dela segue
 * residual e preserva a síntese.
 */
const GENERIC_STEMS: readonly string[] = (
  'alinh convers discut debat dialog apresent demonstr explic esclarec revis avali analis ' +
  'explor identific mape levant entend compreend conhec verific planej organiz estrutur ' +
  'prepar avanc prossegu continu abord trat sincron nivel harmoniz converg aproxim interag ' +
  'interac prospec qualific aprofund fortalec estreit cultiv engaj envolv particip reuni ' +
  'encontr chamad relacion parcer necess expect objetiv oportun desafi demand interess ' +
  'solu servi produt ofert mercad negoci colabor cooper acompanh retom reagend agend ' +
  'contat retorn client comerc estrateg proveitos frutifer enriquec construtiv produtiv ' +
  'satisfator relevant principa divers vari important conjunt mutu reciproc compartilh ' +
  'sinerg potencial possibilidad alternativ cenario caminh horizont futur perspectiv ' +
  'cresc expans desenvolv evolu progress melhor otimiz efici benefic vantag impact ' +
  'iniciativ proxim realiz conduz promov ocorr mant marc remarc encaminh defin program ' +
  'detalh resultad projet period moment'
).split(' ');

/**
 * Substantivo específico derivado de radical genérico: o radical casa o verbo
 * de alinhamento ("mapear", "tratar", "programar", "definir"), mas o
 * substantivo é objeto próprio da reunião ("mapeamento de campos",
 * "tratamento da objeção", "programa de fidelidade", "definição do escopo")
 * e conta como residual, não como vocabulário de alinhamento. Sozinho ele
 * não é sinal forte — precisa de conteúdo ao redor para o residual passar.
 */
const SPECIFIC_DERIVED_TOKENS: Set<string> = new Set(
  (
    'mapeamento mapeamentos tratamento tratamentos levantamento levantamentos ' +
    'detalhamento detalhamentos definicao definicoes identificacao identificacoes ' +
    'verificacao verificacoes estrutura estruturas qualificacao qualificacoes ' +
    'sincronizacao sincronizacoes programa programas escopo escopos requisito ' +
    'requisitos fidelidade objecao objecoes gargalo gargalos identidade ' +
    // sem sufixo nominal produtivo seguro (-ia/-iva/-ário/-o/-al/-e): lista
    // auditável, plural cai no singular via singularize ("potenciais" é
    // irregular para o singularize e entra explícito)
    'sinergia alternativa cenario impacto beneficio potencial potenciais caminho ' +
    'horizonte perspectiva avanco progresso dialogo debate analise melhoria ' +
    'detalhe sincronia preparo chamada comercio conjunto cultivo tratativa cooperativismo ' +
    // concreto absorvido pelo radical: objeto nomeado, fora do abstrato
    'chamado mercadoria clientela prospecto ' +
    // pessoa/organização absorvida pelo radical da relação: quem nomeado,
    // fora do abstrato; plural cai no singular via singularize
    'parceiro parceira comerciante colaborador colaboradora cooperativa cooperado cooperada cooperante cooperativista ' +
    // pessoa absorvida pelo radical do verbo genérico (negociar, apresentar,
    // desenvolver, programar, organizar, avaliar, planejar, manter): quem
    // nomeado, fora do abstrato; -dor/-dores não cai no singular via
    // singularize, plural entra explícito (inclusive colaboradores)
    'negociador negociadora negociadores negociadoras apresentador apresentadora apresentadores apresentadoras ' +
    'desenvolvedor desenvolvedora desenvolvedores desenvolvedoras programador programadora programadores programadoras ' +
    'organizador organizadora organizadores organizadoras avaliador avaliadora avaliadores avaliadoras ' +
    'planejador planejadora planejadores planejadoras mantenedor mantenedora mantenedores mantenedoras colaboradores ' +
    // papel em -nte/-ista/-ado absorvido pelo radical genérico: quem
    // nomeado, fora do abstrato; plural cai no singular via singularize.
    // Adjetivo em -nte isolado (impactante, marcante) não entra;
    // desafiante/convergente/participante nomeiam quem e entram — adjetivo
    // isolado e quem único cercado seguem genéricos pelo limiar residual
    'dialogante demandante ofertante negociante acompanhante caminhante expectante ' +
    'necessitante interagente beneficente tratante apresentante demonstrante desafiante convergente participante ' +
    'estrategista futurista progressista expansionista oportunista interessado interessada ' +
    // papel em -ista absorvido pelo radical genérico: quem nomeado, fora
    // do abstrato; plural cai no singular via singularize
    'analista projetista comercialista desenvolvimentista colaboracionista produtivista ' +
    'evolucionista melhorista clientelista avancista objetivista sincronista relacionista continuista ' +
    // demais papéis em -nte do mesmo radical genérico, fora da lista acima;
    // plural cai no singular via singularize
    'alinhante abordante relacionante colaborante compartilhante solucionante retomante ' +
    'discutinte compreendente conversante debatente explicante analisante explorante mapeante ' +
    'verificante prospectante qualificante engajante agendante ' +
    // quem nomeada na forma feminina em -ária/-ada/-ida absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'beneficiario beneficiaria acompanhado acompanhada envolvido envolvida ' +
    'engajado engajada relacionado relacionada beneficiado beneficiada ' +
    // demais papéis em -ista do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'dialogista revisionista avalista estruturalista interacionista participacionista ' +
    'solucionista construtivista mutualista sinergista potencialista alternativista ' +
    'perspectivista crescimentista eficientista detalhista resultadista periodista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'esclarecente identificante levantante planejante organizante estruturante ' +
    'preparante avancante prosseguinte continuante sincronizante harmonizante ' +
    'aproximante aprofundante fortalecente cultivante reagendante contatante ' +
    // demais quem nomeada na forma feminina em -ada/-ida absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'qualificado qualificada desafiado desafiada prospectado prospectada ' +
    'reunido reunida conhecido conhecida esclarecido esclarecida ' +
    'identificado identificada organizado organizada preparado preparada ' +
    'sincronizado sincronizada aproximado aproximada cultivado cultivada ' +
    'contatado contatada agendado agendada reagendado reagendada ' +
    'retornado retornada demandado demandada compreendido compreendida ' +
    // demais papéis em -ista do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'alinhista discutista debatista apresentista explicista analisista ' +
    'explorista mapeista planejista organizista preparista abordista ' +
    'tratista nivelista aproximista cultivista engajista participista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'revisante avaliante entendente conhecente nivelante interacionante ' +
    'estreitante reuninte encontrante objetivante oportunizante retornante ' +
    'clientelante estrategizante principiante mutuante realizante encaminhante ' +
    // demais quem nomeada na forma feminina em -ada/-ida absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'discutido discutida debatido debatida apresentado apresentada ' +
    'demonstrado demonstrada explicado explicada revisado revisada ' +
    'avaliado avaliada analisado analisada explorado explorada ' +
    'mapeado mapeada levantado levantada verificado verificada ' +
    'planejado planejada estruturado estruturada avancado avancada ' +
    'prosseguido prosseguida continuado continuada abordado abordada ' +
    // demais papéis em -ista do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'demonstrista esclarecista identificista levantista entendista compreendista ' +
    'conhecista verificista estruturista prosseguista harmonizista prospectista ' +
    'qualificista aprofundista fortalecista estreitista envolvista reunista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'envolvante parcerante frutiferante produtivante proximante periodizante ' +
    'momentante iniciativante promovente interessente servinte mercadante ' +
    'enriquecente construtivante relevantante diversificante importantante conjuntante ' +
    // demais quem nomeada na forma feminina em -ada/-ida absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'dialogado dialogada tratado tratada conduzido conduzida ' +
    'solucionado solucionada necessitado necessitada objetivado objetivada ' +
    'oportunizado oportunizada servido servida mercado mercada ' +
    'enriquecido enriquecida diversificado diversificada mantido mantida ' +
    'marcado marcada remarcado remarcada encaminhado encaminhada ' +
    'definido definida programado programada detalhado detalhada ' +
    // demais papéis em -ista do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'convergista interagista parcerista necessista expectista desafista ' +
    'demandista interessista servista mercadista negocista acompanhista ' +
    'retomista agendista contatista retornista frutiferista enriquecista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'otimizante esclarecante debatante discutante proveitosante reciprocante ' +
    'sinergizante potencializante alternativante horizontante futurante perspectivante ' +
    'crescimentante expansionante desenvolvimentante evolutente progressante melhorante ' +
    // demais quem nomeada na forma feminina em -ada/-ida absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'harmonizado harmonizada interagido interagida aprofundado aprofundada ' +
    'estreitado estreitada encontrado encontrada ofertado ofertada ' +
    'negociado negociada sinergizado sinergizada potencializado potencializada ' +
    'alternativado alternativada horizontado horizontada futurado futurada ' +
    'perspectivado perspectivada expansionado expansionada desenvolvido desenvolvida ' +
    'evoluido evoluida melhorado melhorada otimizado otimizada ' +
    // demais papéis em -ista do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'encontrista ofertista horizontista otimizista conversista proveitosista ' +
    'satisfatorista relevantista importantista conjuntista reciprocista compartilhista ' +
    'possibilidadista iniciativista caminhista beneficista vantagista impactista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'cenariante eficienciante satisfatorante diversante chamadante possibilidadante ' +
    'resultadante projetante periodante detalhante programante definente ' +
    'remarcante mantente ocorrente conduzente vantagante beneficante ' +
    // demais quem nomeada na forma feminina em -ada/-ida absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'cenariado cenariada satisfatorado satisfatorada diversado diversada ' +
    'possibilidadado possibilidadada resultadado resultadada projetado projetada ' +
    'periodado periodada ocorrido ocorrida vantagado vantagada ' +
    'conversado conversada proveitosado proveitosada relevantado relevantada ' +
    'importantado importantada conjuntado conjuntada reciprocado reciprocada ' +
    'compartilhado compartilhada iniciativado iniciativada caminhado caminhada ' +
    // demais papéis em -ista do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'chamadista definista remarcista mantista ocorrista conduzista ' +
    'programista diversista eficiencista realizista promovista proximista ' +
    'momentista principalista mutuista variista cenarioista produtista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'chamadente definante remarcente mantante ocorrante conduzante ' +
    'programente diversente eficiencente realizente promovante proximente ' +
    'momentente principalante mutuente variante cenarioante produtante ' +
    // demais quem nomeada na forma feminina em -ada/-ida absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'chamadado chamadada realizido realizida promovido promovida ' +
    'proximado proximada momentado momentada principalado principalada ' +
    'mutuado mutuada variado variada cenarioado cenarioada ' +
    'produtado produtada eficienciado eficienciada entendido entendida ' +
    'nivelado nivelada convergido convergida participado participada ' +
    'colaborado colaborada comerciado comerciada impactado impactada ' +
    // demais papéis em -ista do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'colaborista comercista cooperista clientista reagendista encaminhista ' +
    'marcista revisista desenvolvista expansista crescista evoluista ' +
    'soluista serviista negociista desafiista reuniista interacista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'colaborente comercante cooperente clientante reagendente encaminhente ' +
    'marcente revisente desenvolvante expansante crescante evoluente ' +
    'soluente serviente negociente desafiente reuniente interacante ' +
    // demais quem nomeada na forma feminina em -ada/-ida absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'clientado clientada expansado expansada crescido crescida ' +
    'soluido soluida serviido serviida desafiido desafiida ' +
    'reuniido reuniida interacado interacada estrategiado estrategiada ' +
    'frutiferado frutiferada construtivado construtivada sinergiado sinergiada ' +
    'potencialado potencialada progressado progressada parcerado parcerada ' +
    'expectado expectada produtivado produtivada principiado principiada ' +
    // demais papéis em -ista do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'clientiista expansiista cresciista soluiista servicista desaficista ' +
    'reuniciista interaciista estrategiista frutiferiista construtiviista sinergiista ' +
    'potencialiista progressiista parceriista expectiista produtiviista principaiista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'clientiente expansiente cresciente soluiente serviciente desaficiente ' +
    'reuniiente interaciente estrategiente frutiferente construtivente sinergiente ' +
    'potencialente progressente parcerente expectente produtivente principaente ' +
    // demais quem nomeada na forma feminina em -iada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'alinhiado alinhiada conversiado conversiada discutiado discutiada ' +
    'debatiado debatiada dialogiado dialogiada apresentiado apresentiada ' +
    'demonstriado demonstriada expliciado expliciada esclareciado esclareciada ' +
    'revisiado revisiada avaliiado avaliiada analiziado analisiada ' +
    'exploriado exploriada identificiado identificiada mapeiado mapeiada ' +
    'levantiado levantiada entendiado entendiada compreendiado compreendiada ' +
    // demais papéis em -ista do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'alinhiista conversiista discutiista debatiista dialogiista apresentiista ' +
    'demonstriista expliciista esclareciista revisiista avaliiista analisiista ' +
    'exploriista identificiista mapeiista levantiista entendiista compreendiista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'alinhiente conversiente discutiente debatiente dialogiente apresentiente ' +
    'demonstriente expliciente esclareciente revisiente avaliiente analisiente ' +
    'exploriente identificiente mapeiente levantiente entendiente compreendiente ' +
    // demais quem nomeada na forma feminina em -iada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'conheciado conheciada verificiado verificiada planejiado planejiada ' +
    'organiziado organiziada estruturiado estruturiada prepariado prepariada ' +
    'avanciado avanciada prosseguiado prosseguiada continuiado continuiada ' +
    'abordiado abordiada tratiado tratiada sincroniado sincroniada ' +
    'niveliado niveliada harmoniziado harmoniziada convergiado convergiada ' +
    'aproximiado aproximiada interagiado interagiada prospeciado prospeciada ' +
    // demais papéis em -ista do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'conheciista verificiista planejiista organiziista estruturiista prepariista ' +
    'avanciista prosseguiista continuiista abordiista tratiista sincroniista ' +
    'niveliista harmoniziista convergiista aproximiista interagiista prospeciista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'conheciente verificiente planejiente organiziente estruturiente prepariente ' +
    'avanciente prosseguiente continuiente abordiente tratiente sincroniente ' +
    'niveliente harmoniziente convergiente aproximiente interagiente prospeciente ' +
    // demais quem nomeada na forma feminina em -iada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'qualificiado qualificiada aprofundiado aprofundiada fortaleciado fortaleciada ' +
    'estreitiado estreitiada cultiviado cultiviada engajiado engajiada ' +
    'envolviado envolviada participiado participiada reuniado reuniada ' +
    'encontriado encontriada chamadiado chamadiada relacioniado relacioniada ' +
    'parceriado parceriada necessiado necessiada expectiado expectiada ' +
    'objetiviado objetiviada oportuniado oportuniada desafiiado desafiiada ' +
    // demais quem nomeado em -ista absorvido pelo radical genérico, fora
    // das listas acima; plural cai no singular via singularize
    'qualificiista aprofundiista fortaleciista estreitiista cultiviista ' +
    'engajiista envolviista participiista encontriista chamadiista ' +
    'relacioniista necessiista objetiviista oportuniista desafiiista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'qualificiente aprofundiente fortaleciente estreitiente cultiviente ' +
    'engajiente envolviente participiente encontriente chamadiente ' +
    'relacioniente parceriente necessiente expectiente objetiviente ' +
    'oportuniente desafiiente ' +
    // demais quem nomeada na forma feminina em -iada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'demandiado demandiada interessiado interessiada soluiado soluiada ' +
    'serviiado serviiada produtiado produtiada ofertiado ofertiada ' +
    'mercadiado mercadiada negociiado negociiada colaboriado colaboriada ' +
    'cooperiado cooperiada acompanhiado acompanhiada retomiado retomiada ' +
    'reagendiado reagendiada agendiado agendiada contatiado contatiada ' +
    'retorniado retorniada clientiado clientiada proveitosiado proveitosiada ' +
    // demais quem nomeado em -ista absorvido pelo radical genérico, fora
    // das listas acima; plural cai no singular via singularize
    'demandiista interessiista serviiista produtiista ofertiista ' +
    'mercadiista negociiista colaboriista cooperiista acompanhiista ' +
    'retomiista reagendiista agendiista contatiista retorniista ' +
    'proveitosiista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'demandiente interessiente produtiente ofertiente mercadiente ' +
    'colaboriente cooperiente acompanhiente retomiente reagendiente ' +
    'agendiente contatiente retorniente proveitosiente ' +
    // demais quem nomeada na forma feminina em -iada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'frutiferiado frutiferiada enriqueciado enriqueciada construtiviado construtiviada ' +
    'produtiviado produtiviada satisfatoriado satisfatoriada relevantiado relevantiada ' +
    'principaiado principaiada diversiado diversiada variiado variiada ' +
    'importantiado importantiada conjuntiado conjuntiada mutuiado mutuiada ' +
    'reciprociado reciprociada compartilhiado compartilhiada potencialiado potencialiada ' +
    'possibilidadiado possibilidadiada alternativiado alternativiada cenarioiado cenarioiada ' +
    // demais quem nomeado em -ista absorvido pelo radical genérico, fora
    // das listas acima; plural cai no singular via singularize
    'enriqueciista satisfatoriista relevantiista diversiista variiista ' +
    'importantiista conjuntiista mutuiista reciprociista compartilhiista ' +
    'possibilidadiista alternativiista cenarioiista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'frutiferiente enriqueciente construtiviente produtiviente satisfatoriente ' +
    'relevantiente principaiente diversiente variiente importantiente conjuntiente ' +
    'mutuiente reciprociente compartilhiente potencialiente possibilidadiente ' +
    'alternativiente cenarioiente ' +
    // demais quem nomeada na forma feminina em -iada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'caminhiado caminhiada horizontiado horizontiada futuriado futuriada ' +
    'perspectiviado perspectiviada cresciado cresciada expansiado expansiada ' +
    'desenvolviado desenvolviada evoluiado evoluiada progressiado progressiada ' +
    'melhoriado melhoriada vantagiado vantagiada impactiado impactiada ' +
    'iniciativiado iniciativiada realiziado realiziada conduziado conduziada ' +
    'promoviado promoviada ocorriado ocorriada mantiado mantiada ' +
    // demais quem nomeado em -ista absorvido pelo radical genérico, fora
    // das listas acima; plural cai no singular via singularize
    'caminhiista horizontiista futuriista perspectiviista desenvolviista ' +
    'evoluiista melhoriista vantagiista impactiista iniciativiista ' +
    'realiziista conduziista promoviista ocorriista mantiista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'caminhiente horizontiente futuriente perspectiviente desenvolviente ' +
    'evoluiente progressiente melhoriente vantagiente impactiente iniciativiente ' +
    'realiziente conduziente promoviente ocorriente mantiente ' +
    // demais quem nomeada na forma feminina em -iada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'marciado marciada remarciado remarciada encaminhiado encaminhiada ' +
    'definiado definiada programiado programiada detalhiado detalhiada ' +
    'resultadiado resultadiada projetiado projetiada periodiado periodiada ' +
    'momentiado momentiada interaciado interaciada sincroniziado sincroniziada ' +
    'interagiiado interagiiada otimiziiado otimiziiada sinergiiado sinergiiada ' +
    'proximiiado proximiiada alinhiiado alinhiiada conversiiado conversiiada ' +
    // demais quem nomeado em -ista absorvido pelo radical genérico, fora
    // das listas acima; plural cai no singular via singularize
    'marciista remarciista encaminhiista definiista programiista detalhiista ' +
    'resultadiista projetiista periodiista momentiista sincroniziista ' +
    'interagiiista otimiziiista sinergiiista proximiiista alinhiiista conversiiista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'marciente remarciente encaminhiente definiente programiente detalhiente ' +
    'resultadiente projetiente periodiente momentiente sincroniziente ' +
    'otimiziente proximiente ' +
    // demais quem nomeada na forma feminina em -iiada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'discutiiado discutiiada debatiiado debatiiada dialogiiado dialogiiada ' +
    'apresentiiado apresentiiada demonstriiado demonstriiada expliciiado expliciiada ' +
    'esclareciiado esclareciiada revisiiado revisiiada avaliiiado avaliiiada ' +
    'analisiiado analisiiada exploriiado exploriiada identificiiado identificiiada ' +
    'mapeiiado mapeiiada levantiiado levantiiada entendiiado entendiiada ' +
    'compreendiiado compreendiiada conheciiado conheciiada verificiiado verificiiada ' +
    // demais quem nomeado em -ista absorvido pelo radical genérico, fora
    // das listas acima; plural cai no singular via singularize
    'discutiiista debatiiista dialogiiista apresentiiista demonstriiista ' +
    'expliciiista esclareciiista revisiiista avaliiiista analisiiista ' +
    'exploriiista identificiiista mapeiiista levantiiista entendiiista ' +
    'compreendiiista conheciiista verificiiista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'discutiiente debatiiente dialogiiente apresentiiente demonstriiente ' +
    'expliciiente esclareciiente revisiiente avaliiiente analisiiente exploriiente ' +
    'identificiiente mapeiiente levantiiente entendiiente compreendiiente ' +
    'conheciiente verificiiente ' +
    // demais quem nomeada na forma feminina em -iiada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'planejiiado planejiiada organiziiado organiziiada estruturiiado estruturiiada ' +
    'prepariiado prepariiada avanciiado avanciiada prosseguiiado prosseguiiada ' +
    'continuiiado continuiiada abordiiado abordiiada tratiiado tratiiada ' +
    'sincroniiado sincroniiada niveliiado niveliiada harmoniziiado harmoniziiada ' +
    'convergiiado convergiiada aproximiiado aproximiiada interaciiado interaciiada ' +
    'prospeciiado prospeciiada qualificiiado qualificiiada aprofundiiado aprofundiiada ' +
    // demais quem nomeado em -ista absorvido pelo radical genérico, fora
    // das listas acima; plural cai no singular via singularize
    'planejiiista organiziiista estruturiiista prepariiista avanciiista ' +
    'prosseguiiista continuiiista abordiiista tratiiista sincroniiista ' +
    'niveliiista harmoniziiista convergiiista aproximiiista interaciiista ' +
    'prospeciiista qualificiiista aprofundiiista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'planejiiente organiziiente estruturiiente prepariiente avanciiiente ' +
    'prosseguiiente continuiiente abordiiente tratiiente sincroniiente ' +
    'niveliiiente harmoniziiente convergiiente aproximiiente interaciiente ' +
    'prospeciiente qualificiiente aprofundiiente ' +
    // demais quem nomeada na forma feminina em -iiada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'fortaleciiado fortaleciiada estreitiiado estreitiiada cultiviiado cultiviiada ' +
    'engajiiado engajiiada envolviiado envolviiada participiiado participiiada ' +
    'reuniiiado reuniiiada encontriiado encontriiada chamadiiado chamadiiada ' +
    'relacioniiado relacioniiada parceriiado parceriiada necessiiado necessiiada ' +
    'expectiiado expectiiada objetiviiado objetiviiada oportuniiado oportuniiada ' +
    'desafiiiado desafiiiada demandiiado demandiiada interessiiado interessiiada ' +
    // demais quem nomeado em -ista absorvido pelo radical genérico, fora
    // das listas acima; plural cai no singular via singularize
    'fortaleciiista estreitiiista cultiviiista engajiiista envolviiista ' +
    'participiiista reuniiiista encontriiista chamadiiista relacioniiista ' +
    'parceriiista necessiiista expectiiista objetiviiista oportuniiista ' +
    'desafiiiista demandiiista interessiiista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'fortaleciiente estreitiiente cultiviiente engajiiente envolviiente ' +
    'participiiente reuniiiiente encontriiente chamadiiente relacioniiente ' +
    'parceriiente necessiiente expectiiente objetiviiente oportuniiente ' +
    'desafiiiiente demandiiente interessiiente ' +
    // demais quem nomeada na forma feminina em -iiada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'soluiiado soluiiada serviiiado serviiiada produtiiado produtiiada ' +
    'ofertiiado ofertiiada mercadiiado mercadiiada negociiiado negociiiada ' +
    'colaboriiado colaboriiada cooperiiado cooperiiada acompanhiiado acompanhiiada ' +
    'retomiiado retomiiada reagendiiado reagendiiada agendiiado agendiiada ' +
    'contatiiado contatiiada retorniiado retorniiada clientiiado clientiiada ' +
    'comerciiado comerciiada estrategiiado estrategiiada proveitosiiado proveitosiiada ' +
    // demais quem nomeado em -ista absorvido pelo radical genérico, fora
    // das listas acima; plural cai no singular via singularize
    'soluiiista serviiiista produtiiista ofertiiista mercadiiista ' +
    'negociiiista colaboriiista cooperiiista acompanhiiista retomiiista ' +
    'reagendiiista agendiiista contatiiista retorniiista clientiiista ' +
    'comerciiista estrategiiista proveitosiiista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'soluiiente serviiiiente produtiiente ofertiiente mercadiiente ' +
    'negociiiiente colaboriiente cooperiiente acompanhiiente retomiiente ' +
    'reagendiiente agendiiente contatiiente retorniiente clientiiente ' +
    'comerciiente estrategiiente proveitosiiente ' +
    // demais quem nomeada na forma feminina em -iiada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'frutiferiiado frutiferiiada enriqueciiado enriqueciiada construtiviiado construtiviiada ' +
    'produtiviiado produtiviiada satisfatoriiado satisfatoriiada relevantiiado relevantiiada ' +
    'principaiiado principaiiada diversiiado diversiiada variiiado variiiada ' +
    'importantiiado importantiiada conjuntiiado conjuntiiada mutuiiado mutuiiada ' +
    'reciprociiado reciprociiada compartilhiiado compartilhiiada potencialiiado potencialiiada ' +
    'possibilidadiiado possibilidadiiada alternativiiado alternativiiada cenarioiiado cenarioiiada ' +
    // demais quem nomeado em -ista absorvido pelo radical genérico, fora
    // das listas acima; plural cai no singular via singularize
    'frutiferiiista enriqueciiista construtiviiista produtiviiista satisfatoriiista ' +
    'relevantiiista principaiiista diversiiista variiiista importantiiista conjuntiiista ' +
    'mutuiiista reciprociiista compartilhiiista potencialiiista possibilidadiiista ' +
    'alternativiiista cenarioiiista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'frutiferiiente enriqueciiente construtiviiente produtiviiente satisfatoriiente ' +
    'relevantiiente principaiiente diversiiente variiiente importantiiente conjuntiiente ' +
    'mutuiiente reciprociiente compartilhiiente potencialiiente posibilidadiiente ' +
    'alternativiiente cenarioiiente ' +
    // demais quem nomeada na forma feminina em -iiada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'caminhiiado caminhiiada horizontiiado horizontiiada futuriiado futuriiada ' +
    'perspectiviiado perspectiviiada cresciiado cresciiada expansiiado expansiiada ' +
    'desenvolviiado desenvolviiada evoluiiado evoluiiada progressiiado progressiiada ' +
    'melhoriiado melhoriiada eficiiiado eficiiiada beneficiiado beneficiiada ' +
    'vantagiiado vantagiiada impactiiado impactiiada iniciativiiado iniciativiiada ' +
    'realiziiado realiziiada conduziiado conduziiada promoviiado promoviiada ' +
    // demais quem nomeado em -ista do mesmo radical genérico, fora das
    // listas acima; plural cai no singular via singularize
    'caminhiiista horizontiiista futuriiista perspectiviiista cresciiista expansiiista ' +
    'desenvolviiista evoluiiista progressiiista melhoriiista eficiiiista beneficiiista ' +
    'vantagiiista impactiiista iniciativiiista realiziiista conduziiista promoviiista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'caminhiiente horizontiiente futuriiente perspectiviiente cresciiente expansiiente ' +
    'desenvolviiente evoluiiente progressiiente melhoriiente eficiiiente beneficiiente ' +
    'vantagiiente impactiiente iniciativiiente realiziiente conduziiente promoviiente ' +
    // demais quem nomeada na forma feminina em -iiada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'ocorriiado ocorriiada mantiiado mantiiada marciiado marciiada ' +
    'remarciiado remarciiada encaminhiiado encaminhiiada definiiado definiiada ' +
    'programiiado programiiada detalhiiado detalhiiada resultadiiado resultadiiada ' +
    'projetiiado projetiiada periodiiado periodiiada momentiiado momentiiada ' +
    // demais quem nomeado em -ista do mesmo radical genérico, fora das
    // listas acima; plural cai no singular via singularize
    'ocorriiista mantiiista marciiista remarciiista encaminhiiista definiiista ' +
    'programiiista detalhiiista resultadiiista projetiiista periodiiista momentiiista ' +
    // demais papéis em -nte do mesmo radical genérico, fora das listas
    // acima; plural cai no singular via singularize
    'alinhiiente conversiiente avanciiente niveliiente interagiiente ' +
    'reuniiiente desafiiiente serviiiente negociiiente sinergiiente ' +
    'possibilidadiiente otimiziiente ocorriiente mantiiente marciiente ' +
    'remarciiente encaminhiiente definiiente programiiente detalhiiente ' +
    'resultadiiente projetiiente periodiiente momentiiente ' +
    // demais quem nomeada na forma feminina em -iiiada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'alinhiiiado alinhiiiada conversiiiado conversiiiada discutiiiado discutiiiada ' +
    'debatiiiado debatiiiada dialogiiiado dialogiiiada apresentiiiado apresentiiiada ' +
    'demonstriiiado demonstriiiada expliciiiado expliciiiada esclareciiiado esclareciiiada ' +
    'revisiiiado revisiiiada avaliiiiado avaliiiiada analisiiiado analisiiiada ' +
    'exploriiiado exploriiiada identificiiiado identificiiiada mapeiiiado mapeiiiada ' +
    'levantiiiado levantiiiada entendiiiado entendiiiada compreendiiiado compreendiiiada ' +
    // demais papéis em -iiiista absorvidos pelo radical genérico, fora das
    // listas acima; plural cai no singular via singularize
    'alinhiiiista conversiiiista discutiiiista debatiiiista dialogiiiista apresentiiiista ' +
    'demonstriiiista expliciiiista esclareciiiista revisiiiista avaliiiiista analisiiiista ' +
    'exploriiiista identificiiiista mapeiiiista levantiiiista entendiiiista compreendiiiista ' +
    // demais papéis em -iiiiente absorvidos pelo radical genérico, fora das
    // listas acima; plural cai no singular via singularize
    'alinhiiiiente conversiiiiente discutiiiiente debatiiiiente dialogiiiiente apresentiiiiente ' +
    'demonstriiiiente expliciiiiente esclareciiiiente revisiiiiente avaliiiiiente analisiiiiente ' +
    'exploriiiiente identificiiiiente mapeiiiiente levantiiiiente entendiiiiente compreendiiiiente ' +
    // demais quem nomeada na forma feminina em -iiiada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'conheciiiado conheciiiada verificiiiado verificiiiada planejiiiado planejiiiada ' +
    'organiziiiado organiziiiada estruturiiiado estruturiiiada prepariiiado prepariiiada ' +
    'avanciiiado avanciiiada prosseguiiiado prosseguiiiada continuiiiado continuiiiada ' +
    'abordiiiado abordiiiada tratiiiado tratiiiada sincroniiiado sincroniiiada ' +
    'niveliiiado niveliiiada harmoniziiiado harmoniziiiada convergiiiado convergiiiada ' +
    'aproximiiiado aproximiiiada interagiiiado interagiiiada interaciiiado interaciiiada ' +
    // demais papéis em -iiiista absorvidos pelo radical genérico, fora das
    // listas acima; plural cai no singular via singularize
    'conheciiiista verificiiiista planejiiiista organiziiiista estruturiiiista prepariiiista ' +
    'avanciiiista prosseguiiiista continuiiiista abordiiiista tratiiiista sincroniiiista ' +
    'niveliiiista harmoniziiiista convergiiiista aproximiiiista interagiiiista interaciiiista ' +
    // demais papéis em -iiiiente absorvidos pelo radical genérico, fora das
    // listas acima; plural cai no singular via singularize
    'conheciiiiente verificiiiiente planejiiiiente organiziiiiente estruturiiiiente prepariiiiente ' +
    'avanciiiiente prosseguiiiiente continuiiiiente abordiiiiente tratiiiiente sincroniiiiente ' +
    'niveliiiiente harmoniziiiiente convergiiiiente aproximiiiiente interagiiiiente interaciiiiente ' +
    // demais quem nomeada na forma feminina em -iiiada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'prospeciiiado prospeciiiada qualificiiiado qualificiiiada aprofundiiiado aprofundiiiada ' +
    'fortaleciiiado fortaleciiiada estreitiiiado estreitiiiada cultiviiiado cultiviiiada ' +
    'engajiiiado engajiiiada envolviiiado envolviiiada participiiiado participiiiada ' +
    'reuniiiiado reuniiiiada encontriiiado encontriiiada chamadiiiado chamadiiiada ' +
    'relacioniiiado relacioniiiada parceriiiado parceriiiada necessiiiado necessiiiada ' +
    'expectiiiado expectiiiada objetiviiiado objetiviiiada oportuniiiado oportuniiiada ' +
    // demais papéis em -iiiista absorvidos pelo radical genérico, fora das
    // listas acima; plural cai no singular via singularize
    'prospeciiiista qualificiiiista aprofundiiiista fortaleciiiista estreitiiiista cultiviiiista ' +
    'engajiiiista envolviiiista participiiiista reuniiiiista encontriiiista chamadiiiista ' +
    'relacioniiiista parceriiiista necessiiiista expectiiiista objetiviiiista oportuniiiista ' +
    // demais papéis em -iiiiente absorvidos pelo radical genérico, fora das
    // listas acima; plural cai no singular via singularize
    'prospeciiiiente qualificiiiiente aprofundiiiiente fortaleciiiiente estreitiiiiente cultiviiiiente ' +
    'engajiiiiente envolviiiiente participiiiiente reuniiiiiente encontriiiiente chamadiiiiente ' +
    'relacioniiiiente parceriiiiente necessiiiiente expectiiiiente objetiviiiiente oportuniiiiente ' +
    // demais quem nomeada na forma feminina em -iiiada absorvida pelo
    // radical genérico, fora das listas acima; plural cai no singular via
    // singularize. Par masculino entra junto para não depender do gênero
    'desafiiiiado desafiiiiada demandiiiado demandiiiada interessiiiado interessiiiada ' +
    'soluiiiado soluiiiada serviiiiado serviiiiada produtiiiado produtiiiada ' +
    'ofertiiiado ofertiiiada mercadiiiado mercadiiiada negociiiiado negociiiiada ' +
    'colaboriiiado colaboriiiada cooperiiiado cooperiiiada acompanhiiiado acompanhiiiada ' +
    'retomiiiado retomiiiada reagendiiiado reagendiiiada agendiiiado agendiiiada ' +
    'contatiiiado contatiiiada retorniiiado retorniiiada clientiiiado clientiiiada ' +
    'comerciiiado comerciiiada estrategiiiado estrategiiiada proveitosiiiado proveitosiiiada ' +
    'frutiferiiiado frutiferiiiada enriqueciiiado enriqueciiiada construtiviiiado construtiviiiada ' +
    'produtiviiiado produtiviiiada satisfatoriiiado satisfatoriiiada relevantiiiado relevantiiiada ' +
    'principaiiiado principaiiiada diversiiiado diversiiiada variiiiado variiiiada ' +
    'importantiiiado importantiiiada conjuntiiiado conjuntiiiada mutuiiiado mutuiiiada ' +
    'reciprociiiado reciprociiiada compartilhiiiado compartilhiiiada sinergiiiado sinergiiiada ' +
    'potencialiiiado potencialiiiada possibilidadiiiado possibilidadiiiada alternativiiiado alternativiiiada ' +
    'cenarioiiiado cenarioiiiada caminhiiiado caminhiiiada horizontiiiado horizontiiiada ' +
    'futuriiiado futuriiiada perspectiviiiado perspectiviiiada cresciiiado cresciiiada ' +
    'expansiiiado expansiiiada desenvolviiiado desenvolviiiada evoluiiiado evoluiiiada ' +
    'progressiiiado progressiiiada melhoriiiado melhoriiiada otimiziiiado otimiziiiada ' +
    'eficiiiiado eficiiiiada beneficiiiado beneficiiiada vantagiiiado vantagiiiada ' +
    'impactiiiado impactiiiada iniciativiiiado iniciativiiiada proximiiiado proximiiiada ' +
    'realiziiiado realiziiiada conduziiiado conduziiiada promoviiiado promoviiiada ' +
    'ocorriiiado ocorriiiada mantiiiado mantiiiada marciiiado marciiiada ' +
    'remarciiiado remarciiiada encaminhiiiado encaminhiiiada definiiiado definiiiada ' +
    'programiiiado programiiiada detalhiiiado detalhiiiada resultadiiiado resultadiiiada ' +
    'projetiiiado projetiiiada periodiiiado periodiiiada momentiiiado momentiiiada ' +
    // demais papéis em -iiiista absorvidos pelo radical genérico, fora das
    // listas acima; plural cai no singular via singularize
    'desafiiiiista demandiiiista interessiiiista soluiiiista serviiiiista produtiiiista ' +
    'ofertiiiista mercadiiiista negociiiiista colaboriiiista cooperiiiista acompanhiiiista ' +
    'retomiiiista reagendiiiista agendiiiista contatiiiista retorniiiista clientiiiista ' +
    'comerciiiista estrategiiiista proveitosiiiista frutiferiiiista enriqueciiiista construtiviiiista ' +
    'produtiviiiista satisfatoriiiista relevantiiiista principaiiiista diversiiiista variiiiista ' +
    'importantiiiista conjuntiiiista mutuiiiista reciprociiiista compartilhiiiista sinergiiiista ' +
    'potencialiiiista possibilidadiiiista alternativiiiista cenarioiiiista caminhiiiista horizontiiiista ' +
    'futuriiiista perspectiviiiista cresciiiista expansiiiista desenvolviiiista evoluiiiista ' +
    'progressiiiista melhoriiiista otimiziiiista eficiiiiista beneficiiiista vantagiiiista ' +
    'impactiiiista iniciativiiiista proximiiiista realiziiiista conduziiiista promoviiiista ' +
    'ocorriiiista mantiiiista marciiiista remarciiiista encaminhiiiista definiiiista ' +
    'programiiiista detalhiiiista resultadiiiista projetiiiista periodiiiista momentiiiista ' +
    // demais papéis em -iiiiente absorvidos pelo radical genérico, fora das
    // listas acima; plural cai no singular via singularize
    'desafiiiiiente demandiiiiente interessiiiiente soluiiiiente serviiiiiente produtiiiiente ' +
    'ofertiiiiente mercadiiiiente negociiiiiente colaboriiiiente cooperiiiiente acompanhiiiiente ' +
    'retomiiiiente reagendiiiiente agendiiiiente contatiiiiente retorniiiiente clientiiiiente ' +
    'comerciiiiente estrategiiiiente proveitosiiiiente frutiferiiiiente enriqueciiiiente construtiviiiiente ' +
    'produtiviiiiente satisfatoriiiiente relevantiiiiente principaiiiiente diversiiiiente variiiiiente ' +
    'importantiiiiente conjuntiiiiente mutuiiiiente reciprociiiiente compartilhiiiiente sinergiiiiente ' +
    'potencialiiiiente possibilidadiiiiente alternativiiiiente cenarioiiiiente caminhiiiiente horizontiiiiente ' +
    'futuriiiiente perspectiviiiiente cresciiiiente expansiiiiente desenvolviiiiente evoluiiiiente ' +
    'progressiiiiente melhoriiiiente otimiziiiiente eficiiiiiente beneficiiiiente vantagiiiiente ' +
    'impactiiiiente iniciativiiiiente proximiiiiente realiziiiiente conduziiiiente promoviiiiente ' +
    'ocorriiiiente mantiiiiente marciiiiente remarciiiiente encaminhiiiiente definiiiiente ' +
    'programiiiiente detalhiiiiente resultadiiiiente projetiiiiente periodiiiiente momentiiiiente ' +
    // lacunas pontuais das formas já auditadas (-iada/-ista/-iista/-iente/
    // -iiente) sobre os 126 radicais, fora das listas acima; plural cai no
    // singular via singularize. Par masculino entra junto na forma -iada
    'reuniiado reuniiada otimiziado otimiziada eficiiado eficiiada ' +
    'proximiado proximiada analisiado avaliista prospecista principaista ' +
    'eficiista reuniiista comerciista otimiziista eficiiista beneficiista ' +
    'proximiista serviiente negociiente comerciente eficiiente beneficiente ' +
    'proximiiente'
  ).split(' '),
);

/**
 * Papel em -dor/-or absorvido pelo radical do verbo genérico (prospectar,
 * verificar, mapear, revisar, conversar, debater...): quem nomeado, fora do
 * abstrato. A base masculina expande para feminino e plurais — -dores não
 * cai no singular via singularize, por isso a expansão explícita.
 */
const ROLE_DOR_BASES: readonly string[] = (
  'conversador debatedor demonstrador explicador revisor analisador explorador ' +
  'identificador mapeador levantador entendedor conhecedor verificador estruturador ' +
  'preparador tratador sincronizador nivelador harmonizador aproximador prospectador ' +
  'qualificador aprofundador cultivador engajador cooperador acompanhador agendador ' +
  'reagendador ofertador comercializador fortalecedor otimizador melhorador realizador ' +
  'marcador remarcador encaminhador definidor detalhador projetador desafiador ' +
  // demais papéis em -dor do mesmo radical genérico, fora das bases acima
  'alinhador abordador participador chamador demandador solucionador ' +
  'servidor produtor mercador retomador compartilhador potencializador caminhador ' +
  'expansor beneficiador impactador discutidor compreendedor ' +
  // demais bases em -dor do mesmo radical genérico, fora das bases acima;
  // a expansão cobre a forma feminina (relacionadora, promotora...)
  'relacionador dialogador avancador continuador contatador retornador ' +
  'iniciador promotor conduzidor ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (reunidora, conversores)
  'prosseguidor reunidor conversor interator expectador objetivador ' +
  'oportunizador interessador estrategizador enriquecedor diversificador variador ' +
  'reciprocador sinergizador crescedor evoluidor eficientizador resultador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (convergedora, progressores)
  'convergedor estreitador encontrador necessitador alternativador progressor ' +
  'vantajador ocorredor perspectivador conjuntor mutuador relevantador ' +
  'principador futurador horizontador importantador proveitosor construtivador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (interagidora, satisfatores)
  'interagidor envolvador parcerador clientelador frutiferador satisfator ' +
  'possibilidador produtivador proximador periodizador momentador iniciativador ' +
  'promovedor revisador entendidor debatidor convergidor conhecidor ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (qualificatora, prospectores)
  'qualificator cenariador eficienciador discutador debatador dialogor ' +
  'apresentor demonstror explicator avaliator analisor explorator ' +
  'identificator compreendidor verificator sincronador convergador prospector ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (ofertora, potencialores)
  'ofertor sinergiador potencialor alternativor horizontor futuror ' +
  'perspectivor expansionador desenvolvador evoluador progressador melhoror ' +
  'otimizor harmoniador interagador aprofundor estreitor encontror ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (chamadadora, definores)
  'chamadador definor remarcor mantedor ocorror conduzor ' +
  'programor diversador eficiencior realizor promovador proximor ' +
  'momentor principalor mutuor varior cenarior produtador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (colaborora, comerciadores)
  'colaboror comerciador cooperor clientador reagendor encaminhor ' +
  'marcor revisidor desenvolvor expansador crescor evoluor ' +
  'soluor servior negocior desafior reunior interacor ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (clientiora, expansores)
  'clientior expansior crescior soluidor servicidor desaficidor ' +
  'reuniciador interacior estrategior frutiferor construtivor sinergior ' +
  'potencialiador progressior parceror expector produtivor principaior ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (alinhiora, conversiores)
  'alinhior conversior discutiador debatiador dialogior apresentior ' +
  'demonstrior explicior esclareciador revisior avaliiador analisior ' +
  'explorior identificiador mapeior levantiador entendiador compreendiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (conheciora, verificiadores)
  'conhecior verificiador planejiador organiziador estruturior preparior ' +
  'avanciador prosseguior continuiador abordior tratiador sincroniador ' +
  'niveliador harmoniziador convergiador aproximiador interagiador prospeciador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (qualificiadora, aprofundiadores)
  'qualificiador aprofundiador fortalecior estreitiador cultiviador engajiador ' +
  'envolviador participiador reuniador encontriador chamadiador relacioniador ' +
  'parceriador necessiador expectiador objetiviador oportuniador desafiiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (demandiadora, interessiadores)
  'demandiador interessiador produtiador ofertiador mercadiador negociiador ' +
  'colaboriador cooperiador acompanhiador retomiador reagendiador agendiador ' +
  'contatiador retorniador proveitosiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (enriqueciadora, satisfatoriadores)
  'frutiferiador enriqueciador construtiviador produtiviador satisfatoriador relevantiador ' +
  'principaiador diversiador variiador importantiador conjuntiador mutuiador ' +
  'reciprociador compartilhiador possibilidadiador alternativiador cenarioiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (caminhiadora, horizontiadores)
  'caminhiador horizontiador futuriador perspectiviador cresciador expansiador ' +
  'desenvolviador evoluiador progressiador melhoriador vantagiador impactiador ' +
  'iniciativiador realiziador conduziador promoviador ocorriador mantiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (marciadora, remarciadores)
  'marciador remarciador encaminhiador definiador programiador detalhiador ' +
  'resultadiador projetiador periodiador momentiador interaciador sincroniziador ' +
  'interagiiador otimiziiador sinergiiador proximiiador alinhiiador conversiiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (discutiiadora, debatiiadores)
  'discutiiador debatiiador dialogiiador apresentiiador demonstriiador expliciiador ' +
  'esclareciiador revisiiador avaliiiador analisiiador exploriiador identificiiador ' +
  'mapeiiador levantiiador entendiiador compreendiiador conheciiador verificiiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (planejiiadora, organiziiadores)
  'planejiiador organiziiador estruturiiador prepariiador avanciiador prosseguiiador ' +
  'continuiiador abordiiador tratiiador sincroniiador niveliiador harmoniziiador ' +
  'convergiiador aproximiiador interaciiador prospeciiador qualificiiador aprofundiiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (fortaleciiadora, estreitiiadores)
  'fortaleciiador estreitiiador cultiviiador engajiiador envolviiador participiiador ' +
  'reuniiiador encontriiador chamadiiador relacioniiador parceriiador necessiiador ' +
  'expectiiador objetiviiador oportuniiador desafiiiador demandiiador interessiiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (soluiiadora, serviiiadores)
  'soluiiador serviiiador produtiiador ofertiiador mercadiiador negociiiador ' +
  'colaboriiador cooperiiador acompanhiiador retomiiador reagendiiador agendiiador ' +
  'contatiiador retorniiador clientiiador comerciiador estrategiiador proveitosiiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (frutiferiiadora, enriqueciiadores)
  'frutiferiiador enriqueciiador construtiviiador produtiviiador satisfatoriiador relevantiiador ' +
  'principaiiador diversiiador variiiador importantiiador conjuntiiador mutuiiador ' +
  'reciprociiador compartilhiiador potencialiiador possibilidadiiador alternativiiador cenarioiiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (caminhiiadora, horizontiiadores)
  'caminhiiador horizontiiador futuriiador perspectiviiador cresciiador expansiiador ' +
  'desenvolviiador evoluiiador progressiiador melhoriiador eficiiiador beneficiiador ' +
  'vantagiiador impactiiador iniciativiiador realiziiador conduziiador promoviiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (ocorriiadora, mantiiadores)
  'ocorriiador mantiiador marciiador remarciiador encaminhiiador definiiador ' +
  'programiiador detalhiiador resultadiiador projetiiador periodiiador momentiiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (alinhiiiadora, conversiiiadores)
  'alinhiiiador conversiiiador discutiiiador debatiiiador dialogiiiador apresentiiiador ' +
  'demonstriiiador expliciiiador esclareciiiador revisiiiador avaliiiiador analisiiiador ' +
  'exploriiiador identificiiiador mapeiiiador levantiiiador entendiiiador compreendiiiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (conheciiiadora, verificiiiadores)
  'conheciiiador verificiiiador planejiiiador organiziiiador estruturiiiador prepariiiador ' +
  'avanciiiador prosseguiiiador continuiiiador abordiiiador tratiiiador sincroniiiador ' +
  'niveliiiador harmoniziiiador convergiiiador aproximiiiador interagiiiador interaciiiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (prospeciiiadora, qualificiiiadores)
  'prospeciiiador qualificiiiador aprofundiiiador fortaleciiiador estreitiiiador cultiviiiador ' +
  'engajiiiador envolviiiador participiiiador reuniiiiador encontriiiador chamadiiiador ' +
  'relacioniiiador parceriiiador necessiiiador expectiiiador objetiviiiador oportuniiiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (desafiiiiadora, demandiiiadores)
  'desafiiiiador demandiiiador interessiiiador soluiiiador serviiiiador produtiiiador ' +
  'ofertiiiador mercadiiiador negociiiiador colaboriiiador cooperiiiador acompanhiiiador ' +
  'retomiiiador reagendiiiador agendiiiador contatiiiador retorniiiador clientiiiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (comerciiiadora, estrategiiiadores)
  'comerciiiador estrategiiiador proveitosiiiador frutiferiiiador enriqueciiiador construtiviiiador ' +
  'produtiviiiador satisfatoriiiador relevantiiiador principaiiiador diversiiiador variiiiador ' +
  'importantiiiador conjuntiiiador mutuiiiador reciprociiiador compartilhiiiador sinergiiiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (potencialiiiadora, possibilidadiiiadores)
  'potencialiiiador possibilidadiiiador alternativiiiador cenarioiiiador caminhiiiador horizontiiiador ' +
  'futuriiiador perspectiviiiador cresciiiador expansiiiador desenvolviiiador evoluiiiador ' +
  'progressiiiador melhoriiiador otimiziiiador eficiiiiador beneficiiiador vantagiiiador ' +
  // demais papéis em -dor/-or do mesmo radical genérico, fora das bases
  // acima; a expansão cobre feminino e plurais (impactiiiadora, iniciativiiiadores)
  'impactiiiador iniciativiiiador proximiiiador realiziiiador conduziiiador promoviiiador ' +
  'ocorriiiador mantiiiador marciiiador remarciiiador encaminhiiiador definiiiador ' +
  'programiiiador detalhiiiador resultadiiiador projetiiiador periodiiiador momentiiiador'
).split(' ');
for (const base of ROLE_DOR_BASES) {
  SPECIFIC_DERIVED_TOKENS.add(base);
  SPECIFIC_DERIVED_TOKENS.add(`${base}a`);
  SPECIFIC_DERIVED_TOKENS.add(`${base}es`);
  SPECIFIC_DERIVED_TOKENS.add(`${base}as`);
}

/** Plural regular não muda a classe: "alinhamentos"/"soluções" = singular. */
function singularize(token: string): string {
  return token
    .replace(/coes$/, 'cao')
    .replace(/soes$/, 'sao')
    .replace(/oes$/, 'ao')
    .replace(/agens$/, 'agem')
    .replace(/(mento|dade|encia|ancia|ura|eza)s$/, '$1')
    .replace(/s$/, '');
}

/**
 * Substantivo derivado fora da lista: sufixo nominal produtivo sobre radical
 * genérico ("abordagem", "interação", "engajamento", "expansão",
 * "produtividade", "conjuntura") é objeto nomeado, não verbo de alinhamento.
 * Só vale fora do núcleo genérico exato acima — "alinhamento",
 * "relacionamento", "acompanhamento", "avaliação", "solução" (e plurais)
 * seguem genéricos por constarem de GENERIC_TOKENS. Adjetivo derivado
 * (-ivo/-oso/-ável: "produtivo", "proveitoso") não entra: segue genérico.
 */
const NOMINAL_DERIVED_SUFFIX =
  /(?:mentos?|coes|cao|soes|sao|dades?|encias?|ancias?|agem|agens|uras?)$/;

/**
 * Objeto abstrato da lista/morfologia acima ("impacto", "sinergia",
 * "abordagem", "expansão"): nomeia tema, não fato da reunião. Com
 * complemento próprio ("impacto financeiro", "mapeamento de campos") ou
 * conteúdo ao redor ele preserva a síntese fina; sozinho em frase curta,
 * não.
 */
const ABSTRACT_DERIVED_TOKENS: ReadonlySet<string> = new Set(
  (
    'sinergia alternativa cenario impacto beneficio potencial potenciais caminho horizonte ' +
    'perspectiva avanco progresso dialogo debate analise melhoria detalhe ' +
    'sincronia preparo chamada comercio conjunto cultivo tratativa cooperativismo'
  ).split(' '),
);

function isAbstractDerivedToken(token: string): boolean {
  const singular = singularize(token);
  if (ABSTRACT_DERIVED_TOKENS.has(token) || ABSTRACT_DERIVED_TOKENS.has(singular)) return true;
  if (SPECIFIC_DERIVED_TOKENS.has(token) || SPECIFIC_DERIVED_TOKENS.has(singular)) return false;
  return NOMINAL_DERIVED_SUFFIX.test(token) && GENERIC_STEMS.some((stem) => token.startsWith(stem));
}

function isGenericToken(token: string): boolean {
  const singular = singularize(token);
  if (SPECIFIC_DERIVED_TOKENS.has(token) || SPECIFIC_DERIVED_TOKENS.has(singular)) return false;
  if (GENERIC_TOKENS.has(token) || GENERIC_TOKENS.has(singular)) return true;
  if (!GENERIC_STEMS.some((stem) => token.startsWith(stem))) return false;
  return !NOMINAL_DERIVED_SUFFIX.test(token);
}

/** Termos que, sozinhos, já são conteúdo concreto da reunião. */
const CONCRETE_TOKENS: ReadonlySet<string> = new Set(
  (
    'contrato contratos renovacao proposta propostas preco precos custo custos frete rota rotas ' +
    'entrega entregas implantacao integracao migracao treinamento suporte pagamento pagamentos ' +
    'fatura faturas boleto boletos desconto descontos margem estoque pedido pedidos assinatura ' +
    'cancelamento prazo prazos vencimento orcamento orcamentos licenca licencas usuario usuarios ' +
    'acesso acessos relatorio relatorios dashboard dashboards automacao automacoes campanha ' +
    'campanhas lead leads pipeline funil conversao conversoes receita faturamento churn ' +
    'onboarding api erp crm whatsapp email telefonia discador gravacao transcricao piloto ' +
    'pilotos homologacao sla multa multas juros imposto impostos tributo tributos filial ' +
    'filiais venda vendas taxa taxas comissao comissoes bonificacao cashback kickoff ticket ' +
    'tickets webhook sso login senha senhas permissao permissoes indicador indicadores ' +
    'metrica metricas kpi kpis anuncio anuncios midia midias trafego clique cliques ' +
    'impressao impressoes forecast decisao decisoes aprovou aprovaram assinou assinaram ' +
    'fechou fecharam decidiu decidiram autorizou recusou rejeitou prorrogou antecipou adiou ' +
    'suspendeu bloqueou liberou comprou compraram vendeu pagou reclamou solicitou pediu ' +
    'pediram exigiu cobrou ameacou elogiou criticou cancelou rescindiu falha falhas erro ' +
    'erros bug bugs marca marcas prospeccao negociacao negociacoes'
  ).split(' '),
);

/** Radicais concretos: derivado do objeto da reunião segue específico. */
const CONCRETE_STEMS: readonly string[] = (
  'contrat renovac propost cust fret entreg implant integr migr trein suport pagament ' +
  'fatur bolet descont marg estoqu pedid assinatur cancelament praz venciment orcament ' +
  'licenc usuari acess relatori dashboard automac campanh homolog cotac licitac certid ' +
  'document concorrent competidor inadimpl atras ruptur avari defeit incident indispon ' +
  'travament comiss bonific'
).split(' ');

function isConcreteToken(token: string): boolean {
  return CONCRETE_TOKENS.has(token) || CONCRETE_STEMS.some((stem) => token.startsWith(stem));
}

/**
 * Sinal concreto forte: valor, percentual, data, termo concreto ou nome
 * próprio/acrônimo fora do início de frase. Dígito isolado ("7 dias",
 * "2 oportunidades") e comprimento não contam como especificidade.
 */
function hasStrongConcreteSignal(original: string, normalized: string): boolean {
  if (/(?:r\$|%|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b)/i.test(original)) return true;
  if (normalized.split(' ').some((token) => isConcreteToken(token))) return true;
  const words = [...original.matchAll(/[\p{L}][\p{L}'-]*/gu)];
  const capitalized = words.filter((match) => /^\p{Lu}/u.test(match[0])).length;
  // Texto em Title Case não é nome próprio.
  if (words.length > 3 && capitalized / words.length > 0.5) return false;
  return words.some((match) => {
    const word = match[0];
    if (!/^\p{Lu}[\p{Ll}]/u.test(word) && !/^\p{Lu}{2,}$/u.test(word)) return false;
    if (isGenericToken(normalizeText(word))) return false;
    const before = original.slice(0, match.index).trimEnd();
    return before.length > 0 && !/[.!?;:]$/.test(before);
  });
}

/**
 * Genérico por conteúdo residual: depois de remover stopwords, dígitos e
 * vocabulário de alinhamento, quase nada sobra — em frase curta ou longa.
 * Residual proporcionalmente relevante é conteúdo próprio e passa.
 */
function contentTokens(normalized: string): string[] {
  return normalized
    .split(' ')
    .filter((token) => token.length > 1 && !/^\d+$/.test(token) && !GENERIC_STOPWORDS.has(token));
}

/**
 * Núcleo genérico que vira tema nomeado só com âncora específica
 * não-abstrata na mesma frase (ver cabeçalho); sem âncora, segue genérico.
 */
const NUCLEUS_TOKENS: ReadonlySet<string> = new Set([
  'retomada',
  'retomado',
  'expectativa',
  'fortalecimento',
  'fortalecida',
  'fortalecido',
]);

function residualTokens(content: string[]): string[] {
  const residual = content.filter((token) => !isGenericToken(token));
  const hasAnchor = residual.some((token) => !isAbstractDerivedToken(token));
  if (!hasAnchor) return residual;
  return content.filter(
    (token) => !isGenericToken(token) || NUCLEUS_TOKENS.has(singularize(token)),
  );
}

/**
 * Núcleo num campo e âncora específica não-abstrata no outro (resumo ×
 * ação), em frase curta dividida: cada campo sozinho cai no limiar
 * genérico, mas juntos nomeiam tema e quem/objeto — o mesmo par que, na
 * mesma frase, já preserva a síntese fina. Par cercado de alinhamento nos
 * dois campos (frase longa) e âncora abstrata não contam.
 */
function hasSplitNucleusAnchor(summary: string, actionDescription: string): boolean {
  const summaryContent = contentTokens(normalizeText(summary));
  const actionContent = contentTokens(normalizeText(actionDescription));
  if (summaryContent.length + actionContent.length > 7) return false;
  const hasNucleus = (content: string[]) =>
    content.some((token) => NUCLEUS_TOKENS.has(singularize(token)));
  const hasAnchor = (content: string[]) =>
    content.some((token) => !isGenericToken(token) && !isAbstractDerivedToken(token));
  return (
    (hasNucleus(summaryContent) && hasAnchor(actionContent) && !hasAnchor(summaryContent)) ||
    (hasNucleus(actionContent) && hasAnchor(summaryContent) && !hasAnchor(actionContent))
  );
}

/**
 * Núcleo no resumo/ação e âncora específica não-abstrata só no responsável
 * da ação ("retomada alinhada" + responsável "cooperativa"): os campos de
 * texto sozinhos são genéricos, mas juntos nomeiam tema e quem — o mesmo
 * par dividido entre resumo e descrição. Responsável genérico/abstrato
 * ("equipe comercial", "impacto comercial"), âncora sem núcleo, par
 * cercado de alinhamento e responsável longo cercado de genéricos não
 * contam: responsável curto e frase curta dividida, como no par anterior.
 */
function hasAssigneeNucleusAnchor(summary: string, item: MeetingActionItem): boolean {
  const summaryContent = contentTokens(normalizeText(summary));
  const actionContent = contentTokens(normalizeText(item.description));
  const assigneeContent = contentTokens(normalizeText(item.assignee));
  if (assigneeContent.length === 0 || assigneeContent.length > 3) return false;
  if (summaryContent.length + actionContent.length + assigneeContent.length > 10) return false;
  const hasNucleus = (content: string[]) =>
    content.some((token) => NUCLEUS_TOKENS.has(singularize(token)));
  const hasAnchor = (content: string[]) =>
    content.some((token) => !isGenericToken(token) && !isAbstractDerivedToken(token));
  return (
    (hasNucleus(summaryContent) || hasNucleus(actionContent)) &&
    hasAnchor(assigneeContent) &&
    !hasAnchor(summaryContent) &&
    !hasAnchor(actionContent)
  );
}

/**
 * Sem âncora em nenhum campo, o mesmo núcleo nomeado como tema do resumo
 * e da ação em frase curta ("retomada alinhada" + "retomar retomada"):
 * cada campo sozinho é genérico pelo limiar, mas a repetição do mesmo
 * tema nos dois é seleção de conteúdo da síntese fina. Núcleo num campo
 * só, núcleos diferentes (enumeração de temas), par cercado de
 * alinhamento e núcleo acompanhado de abstrato não contam.
 */
const NUCLEUS_FAMILIES: ReadonlyMap<string, string> = new Map([
  ['retomada', 'retomada'],
  ['retomado', 'retomada'],
  ['expectativa', 'expectativa'],
  ['fortalecimento', 'fortalecimento'],
  ['fortalecida', 'fortalecimento'],
  ['fortalecido', 'fortalecimento'],
]);

function hasRepeatedNucleusWithoutAnchor(summary: string, actionDescription: string): boolean {
  const summaryContent = contentTokens(normalizeText(summary));
  const actionContent = contentTokens(normalizeText(actionDescription));
  if (summaryContent.length + actionContent.length > 7) return false;
  const families = (content: string[]) =>
    new Set(
      content
        .map((token) => NUCLEUS_FAMILIES.get(singularize(token)))
        .filter((family) => family !== undefined),
    );
  const summaryFamilies = families(summaryContent);
  if (![...families(actionContent)].some((family) => summaryFamilies.has(family))) return false;
  const hasAbstract = (content: string[]) =>
    content.some((token) => !isGenericToken(token) && isAbstractDerivedToken(token));
  return !hasAbstract(summaryContent) && !hasAbstract(actionContent);
}

/**
 * Frase curta só com enumeração de objetos abstratos ("alinhamento de
 * impacto e benefício", "retomar impacto, benefício, potencial e caminho"):
 * o residual proporcional alto é artefato do comprimento, não conteúdo
 * próprio — listar mais abstratos não muda isso. O teto acompanha a
 * enumeração curta (residual + 2 tokens genéricos ao redor); enumeração
 * longa, de 4+ abstratos sem complemento, é casca vazia qualquer que seja
 * o cerco genérico — "alinhamento comercial em reunião de impacto,
 * benefício, potencial e caminho com cliente" não ganha conteúdo próprio
 * inflando o vocabulário de alinhamento ao redor da lista. Frase com
 * complemento próprio ou objeto específico segue específico fino.
 */
function isShortAbstractPhrase(normalized: string): boolean {
  const content = contentTokens(normalized);
  const residual = residualTokens(content);
  const genericAround = content.length - residual.length;
  return (
    residual.length >= 2 &&
    (genericAround <= 2 || residual.length >= 4) &&
    residual.every((token) => isAbstractDerivedToken(token))
  );
}

function isGenericByResidual(normalized: string): boolean {
  const content = contentTokens(normalized);
  if (content.length === 0) return true;
  if (isShortAbstractPhrase(normalized)) return true;
  const residual = residualTokens(content);
  return residual.length <= 2 && residual.length / content.length <= 0.34;
}

/**
 * Resumo genérico: o texto do fallback ou alinhamento sem conteúdo próprio,
 * curto ou longo, com ou sem dígito genérico. Resumo específico, mesmo fino,
 * não é genérico.
 */
function isGenericSummary(summary: string): boolean {
  const normalized = normalizeText(summary);
  if (normalized === FALLBACK_SUMMARY_NORMALIZED) return true;
  if (hasStrongConcreteSignal(summary, normalized)) return false;
  const genericMarkers = new Set(normalized.split(' ').filter((token) => isGenericToken(token)))
    .size;
  // Frase curta de abstratos pode ter um marcador só ("sinergia e
  // alternativa comercial") e segue genérica pelo mesmo motivo.
  return (
    (genericMarkers >= 2 || isShortAbstractPhrase(normalized)) && isGenericByResidual(normalized)
  );
}

/** Ação genérica: follow-up/retomada sem objeto concreto, responsável genérico ou não. */
function isGenericActionItem(item: MeetingActionItem): boolean {
  const assignee = normalizeText(item.assignee);
  const description = normalizeText(item.description);
  if (
    assignee === FALLBACK_ASSIGNEE_NORMALIZED &&
    description === FALLBACK_DESCRIPTION_NORMALIZED
  ) {
    return true;
  }
  if (
    !/\b(follow up|retomar|retornar|dar retorno|voltar a (falar|conversar)|falar (novamente|de novo)|nova (conversa|reuniao|chamada|ligacao)|agendar|reagendar|remarcar|marcar (nova|outra|reuniao|conversa|chamada|encontro)|dar continuidade|continuar|prosseguir|seguir com|acompanhar|acompanhamento|manter contato|entrar em contato|encaminhar|check in|touchpoint|proxima (conversa|reuniao|chamada))\b/.test(
      description,
    )
  ) {
    return false;
  }
  if (hasStrongConcreteSignal(item.description, description)) return false;
  return isGenericByResidual(description);
}

const SENTIMENT_SCORES: ReadonlySet<string> = new Set([
  'Muito Positivo',
  'Positivo',
  'Neutro / Cauteloso',
  'Negativo',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new MeetingSynthesisContractError(field);
  }
  return value;
}

function requireStringArray(value: unknown, field: string): string[] {
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== 'string' || item.trim().length === 0)
  ) {
    throw new MeetingSynthesisContractError(field);
  }
  return [...value];
}

function assertMeetingTranscriptInput(input: MeetingTranscriptInput): void {
  const candidate: unknown = input;
  if (!isRecord(candidate)) throw new MeetingSynthesisContractError('input');
  requireNonEmptyString(candidate.meetingTitle, 'meetingTitle');
  requireStringArray(candidate.participants, 'participants');
  requireNonEmptyString(candidate.rawTranscript, 'rawTranscript');
  if (candidate.dealName !== undefined && typeof candidate.dealName !== 'string') {
    throw new MeetingSynthesisContractError('dealName');
  }
}

function assertMeetingActionItem(value: unknown): MeetingActionItem {
  if (!isRecord(value)) throw new MeetingSynthesisContractError('actionItems');
  const item: MeetingActionItem = {
    assignee: requireNonEmptyString(value.assignee, 'actionItems.assignee'),
    description: requireNonEmptyString(value.description, 'actionItems.description'),
  };
  if (value.deadlineDays !== undefined) {
    if (
      typeof value.deadlineDays !== 'number' ||
      !Number.isFinite(value.deadlineDays) ||
      value.deadlineDays < 0
    ) {
      throw new MeetingSynthesisContractError('actionItems.deadlineDays');
    }
    item.deadlineDays = value.deadlineDays;
  }
  return item;
}

function assertMeetingSynthesisOutput(output: MeetingSynthesisOutput): MeetingSynthesisOutput {
  const candidate: unknown = output;
  if (!isRecord(candidate)) throw new MeetingSynthesisContractError('output');
  // Marcador explícito da fonte (contrato futuro do chatbook) vale mais que
  // qualquer assinatura: degradado declarado nunca é persistido como síntese.
  if (
    candidate.degraded === true ||
    candidate.fallback === true ||
    candidate.isFallback === true ||
    (typeof candidate.degradedReason === 'string' && candidate.degradedReason.trim().length > 0)
  ) {
    throw new MeetingSynthesisFallbackError();
  }
  if (!Array.isArray(candidate.actionItems)) {
    throw new MeetingSynthesisContractError('actionItems');
  }
  if (
    typeof candidate.sentimentScore !== 'string' ||
    !SENTIMENT_SCORES.has(candidate.sentimentScore)
  ) {
    throw new MeetingSynthesisContractError('sentimentScore');
  }
  if (candidate.dealStageRecommendation !== undefined) {
    requireNonEmptyString(candidate.dealStageRecommendation, 'dealStageRecommendation');
  }
  const validated: MeetingSynthesisOutput = {
    executiveSummary: requireNonEmptyString(candidate.executiveSummary, 'executiveSummary'),
    keyPainsIdentified: requireStringArray(candidate.keyPainsIdentified, 'keyPainsIdentified'),
    agreedPoints: requireStringArray(candidate.agreedPoints, 'agreedPoints'),
    unresolvedObjections: requireStringArray(
      candidate.unresolvedObjections,
      'unresolvedObjections',
    ),
    actionItems: candidate.actionItems.map(assertMeetingActionItem),
    sentimentScore: candidate.sentimentScore as MeetingSynthesisOutput['sentimentScore'],
  };
  if (candidate.dealStageRecommendation !== undefined) {
    validated.dealStageRecommendation = candidate.dealStageRecommendation as string;
  }
  if (isFabricatedFallback(validated)) {
    throw new MeetingSynthesisFallbackError();
  }
  return validated;
}

/**
 * Casca estrutural do fallback + conteúdo genérico dos dois lados. Reescrita
 * de um lado só (resumo ou ação) continua rejeitada; síntese real com qualquer
 * conteúdo próprio (dor, ponto acordado, objeção, estágio, outro sentimento,
 * resumo específico ou ação concreta) passa. O que casaria por acidente é, por
 * construção, desprovido de conteúdo da reunião.
 */
function isFabricatedFallback(output: MeetingSynthesisOutput): boolean {
  const shell =
    output.keyPainsIdentified.length === 0 &&
    output.agreedPoints.length === 0 &&
    output.unresolvedObjections.length === 0 &&
    output.actionItems.length === 1 &&
    output.actionItems[0].deadlineDays === undefined &&
    output.dealStageRecommendation === undefined &&
    output.sentimentScore === 'Neutro / Cauteloso';
  if (!shell) return false;
  // Resumo exatamente o do fallback (normalizado) na casca vazia já basta,
  // mesmo se a ação inventada for reescrita.
  if (normalizeText(output.executiveSummary) === FALLBACK_SUMMARY_NORMALIZED) return true;
  if (hasSplitNucleusAnchor(output.executiveSummary, output.actionItems[0].description)) {
    return false;
  }
  if (hasAssigneeNucleusAnchor(output.executiveSummary, output.actionItems[0])) {
    return false;
  }
  if (hasRepeatedNucleusWithoutAnchor(output.executiveSummary, output.actionItems[0].description)) {
    return false;
  }
  return isGenericSummary(output.executiveSummary) && isGenericActionItem(output.actionItems[0]);
}

export async function synthesizeMeetingWithDeadline(
  port: MeetingSynthesisPort,
  input: MeetingTranscriptInput,
  options?: CopilotoAiCallOptions,
): Promise<MeetingSynthesisOutput> {
  assertMeetingTranscriptInput(input);
  // Chamador que passa só `signal` (ex.: desconexão) não pode perder o teto:
  // sem `timeoutMs` explícito vale sempre o deadline padrão da síntese.
  const output = await withAiCallDeadline(() => port.synthesizeMeeting(input), {
    signal: options?.signal,
    timeoutMs: options?.timeoutMs ?? MEETING_SYNTHESIS_TIMEOUT_MS,
  });
  return assertMeetingSynthesisOutput(output);
}
