import { MarketIntelligenceIcpTier } from '@prisma/client';

// Snapshot de amostra da Receita Federal (Dados Abertos CNPJ) usado como fallback quando o
// banco de MarketIntelligenceCompany/Dataset está vazio ou indisponível — extraído de
// marketIntelligenceCompany.service.ts para manter o serviço abaixo do limite de hotspot.

export const SAMPLE_DATASET = {
  id: 'ds-sample-receita-federal-2026',
  competencia: '2026-10',
  source: 'Receita Federal do Brasil (Dados Abertos CNPJ)',
  sourceVersion: '2.0.2',
  sourceUrl: 'https://dados.gov.br/dados/conjuntos-dados/cadastro-nacional-da-pessoa-juridica-cnpj',
  recordsImported: BigInt(20),
  recordsActive: BigInt(20),
  hash: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
  pipelineVersion: 'v2.1',
  activatedAt: new Date('2026-10-01T00:00:00.000Z'),
};

const CNAE_TRANSPORTE_RODOVIARIO_CARGA = '4930202';
const CNAE_TRANSPORTE_RODOVIARIO_DESC =
  'Transporte rodoviário de carga, exceto perigosa, intermunicipal, interestadual e internacional';
const CNAE_AUX_TRANSPORTES = '5229099';
const CNAE_AUX_TRANSPORTES_DESC =
  'Outras atividades auxiliares dos transportes terrestres não especificadas anteriormente';
const CNAE_TRANSPORTE_MUNICIPAL = '4930201';
const CNAE_TRANSPORTE_MUNICIPAL_DESC = 'Transporte rodoviário de carga, exceto perigosa, municipal';

interface SampleCompanySpec {
  id: string;
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string;
  capitalSocial: string;
  municipioIbge: string;
  municipioNome: string;
  uf: string;
  cnaePrincipal: string;
  cnaePrincipalDescricao: string;
  porte: string;
  icpTier: MarketIntelligenceIcpTier;
  icpScore: number;
}

// Todos os registros da amostra compartilham os mesmos campos observados da Receita Federal
// (matriz, situação cadastral ativa, optantes Simples/MEI, RNTRC ativo etc.) — apenas os dados
// cadastrais/ICP variam por empresa. A fábrica materializa o objeto completo uma única vez.
function sampleCompany(spec: SampleCompanySpec) {
  return {
    id: spec.id,
    datasetId: SAMPLE_DATASET.id,
    cnpj: spec.cnpj,
    cnpjBasico: spec.cnpj.slice(0, 8),
    cnpjOrdem: spec.cnpj.slice(8, 12),
    cnpjDv: spec.cnpj.slice(12, 14),
    razaoSocial: spec.razaoSocial,
    razaoSocialSearch: spec.razaoSocial,
    nomeFantasia: spec.nomeFantasia,
    nomeFantasiaSearch: spec.nomeFantasia,
    matrizFilial: 'MATRIZ',
    situacaoCadastralCodigo: '02',
    situacaoCadastral: 'ATIVA',
    cnaePrincipal: spec.cnaePrincipal,
    cnaePrincipalDescricao: spec.cnaePrincipalDescricao,
    porte: spec.porte,
    capitalSocial: spec.capitalSocial as any,
    municipioIbge: spec.municipioIbge,
    municipioNome: spec.municipioNome,
    uf: spec.uf,
    opcaoSimples: 'NAO',
    opcaoMei: 'NAO',
    icpTier: spec.icpTier,
    icpScore: spec.icpScore,
    hasRntrc: true,
    rntrcStatus: 'ATIVO',
    rntrcType: 'ETC',
    dataOrigin: 'OBSERVED',
    competencia: '2026-10',
  };
}

const RODOVIARIO = {
  cnaePrincipal: CNAE_TRANSPORTE_RODOVIARIO_CARGA,
  cnaePrincipalDescricao: CNAE_TRANSPORTE_RODOVIARIO_DESC,
} as const;

export const SAMPLE_COMPANIES = [
  sampleCompany({
    id: 'mic-20147617000141',
    cnpj: '20147617000141',
    razaoSocial: 'JAMEF TRANSPORTES LTDA',
    nomeFantasia: 'JAMEF TRANSPORTES',
    capitalSocial: '15000000.00',
    municipioIbge: '3106200',
    municipioNome: 'Belo Horizonte',
    uf: 'MG',
    ...RODOVIARIO,
    porte: 'DEMAIS',
    icpTier: MarketIntelligenceIcpTier.MUITO_ALTO,
    icpScore: 95,
  }),
  sampleCompany({
    id: 'mic-48740351000165',
    cnpj: '48740351000165',
    razaoSocial: 'BRASPRESS TRANSPORTES URGENTES LTDA',
    nomeFantasia: 'BRASPRESS',
    capitalSocial: '42000000.00',
    municipioIbge: '3518800',
    municipioNome: 'Guarulhos',
    uf: 'SP',
    ...RODOVIARIO,
    porte: 'DEMAIS',
    icpTier: MarketIntelligenceIcpTier.MUITO_ALTO,
    icpScore: 94,
  }),
  sampleCompany({
    id: 'mic-44914992000138',
    cnpj: '44914992000138',
    razaoSocial: 'RTE RODONAVES TRANSPORTES E ENCOMENDAS LTDA',
    nomeFantasia: 'RODONAVES',
    capitalSocial: '18500000.00',
    municipioIbge: '3543402',
    municipioNome: 'Ribeirão Preto',
    uf: 'SP',
    ...RODOVIARIO,
    porte: 'DEMAIS',
    icpTier: MarketIntelligenceIcpTier.MUITO_ALTO,
    icpScore: 93,
  }),
  sampleCompany({
    id: 'mic-17220095000113',
    cnpj: '17220095000113',
    razaoSocial: 'PATRUS TRANSPORTES URGENTES LTDA',
    nomeFantasia: 'PATRUS TRANSPORTES',
    capitalSocial: '12000000.00',
    municipioIbge: '3118601',
    municipioNome: 'Contagem',
    uf: 'MG',
    ...RODOVIARIO,
    porte: 'DEMAIS',
    icpTier: MarketIntelligenceIcpTier.MUITO_ALTO,
    icpScore: 91,
  }),
  sampleCompany({
    id: 'mic-04884082000135',
    cnpj: '04884082000135',
    razaoSocial: 'JADLOG LOGISTICA S/A',
    nomeFantasia: 'JADLOG',
    capitalSocial: '25000000.00',
    municipioIbge: '3550308',
    municipioNome: 'São Paulo',
    uf: 'SP',
    cnaePrincipal: CNAE_AUX_TRANSPORTES,
    cnaePrincipalDescricao: CNAE_AUX_TRANSPORTES_DESC,
    porte: 'DEMAIS',
    icpTier: MarketIntelligenceIcpTier.MUITO_ALTO,
    icpScore: 90,
  }),
  sampleCompany({
    id: 'mic-00412803000185',
    cnpj: '00412803000185',
    razaoSocial: 'EXPRESSO SAO MIGUEL S/A',
    nomeFantasia: 'EXPRESSO SAO MIGUEL',
    capitalSocial: '8500000.00',
    municipioIbge: '4204202',
    municipioNome: 'Chapecó',
    uf: 'SC',
    ...RODOVIARIO,
    porte: 'DEMAIS',
    icpTier: MarketIntelligenceIcpTier.ALTO,
    icpScore: 86,
  }),
  sampleCompany({
    id: 'mic-60527371000192',
    cnpj: '60527371000192',
    razaoSocial: 'EXPRESSO MIRASSOL LTDA',
    nomeFantasia: 'EXPRESSO MIRASSOL',
    capitalSocial: '9800000.00',
    municipioIbge: '3518800',
    municipioNome: 'Guarulhos',
    uf: 'SP',
    ...RODOVIARIO,
    porte: 'DEMAIS',
    icpTier: MarketIntelligenceIcpTier.ALTO,
    icpScore: 85,
  }),
  sampleCompany({
    id: 'mic-43310085000104',
    cnpj: '43310085000104',
    razaoSocial: 'TRANSPORTADORA AMERICANA LTDA',
    nomeFantasia: 'TA TRANSPORTADORA AMERICANA',
    capitalSocial: '11000000.00',
    municipioIbge: '3501608',
    municipioNome: 'Americana',
    uf: 'SP',
    ...RODOVIARIO,
    porte: 'DEMAIS',
    icpTier: MarketIntelligenceIcpTier.MUITO_ALTO,
    icpScore: 89,
  }),
  sampleCompany({
    id: 'mic-07358214000100',
    cnpj: '07358214000100',
    razaoSocial: 'TRANSVALE TRANSPORTES LTDA',
    nomeFantasia: 'TRANSVALE LOGISTICA',
    capitalSocial: '5200000.00',
    municipioIbge: '4314902',
    municipioNome: 'Portão',
    uf: 'RS',
    ...RODOVIARIO,
    porte: 'DEMAIS',
    icpTier: MarketIntelligenceIcpTier.ALTO,
    icpScore: 82,
  }),
  sampleCompany({
    id: 'mic-05820468000171',
    cnpj: '05820468000171',
    razaoSocial: 'TRANSLAG TRANSPORTES E LOGISTICA LTDA',
    nomeFantasia: 'TRANSLAG',
    capitalSocial: '4500000.00',
    municipioIbge: '5208707',
    municipioNome: 'Goiânia',
    uf: 'GO',
    ...RODOVIARIO,
    porte: 'DEMAIS',
    icpTier: MarketIntelligenceIcpTier.ALTO,
    icpScore: 80,
  }),
  sampleCompany({
    id: 'mic-50401801000109',
    cnpj: '50401801000109',
    razaoSocial: 'RAPIDO COMETA TRANSPORTES LTDA',
    nomeFantasia: 'RAPIDO COMETA',
    capitalSocial: '1200000.00',
    municipioIbge: '3550308',
    municipioNome: 'São Paulo',
    uf: 'SP',
    cnaePrincipal: CNAE_TRANSPORTE_MUNICIPAL,
    cnaePrincipalDescricao: CNAE_TRANSPORTE_MUNICIPAL_DESC,
    porte: 'MEDIO',
    icpTier: MarketIntelligenceIcpTier.MEDIO,
    icpScore: 73,
  }),
  sampleCompany({
    id: 'mic-03140523000199',
    cnpj: '03140523000199',
    razaoSocial: 'TRANSNACIONAL TRANSPORTES E CARGAS LTDA',
    nomeFantasia: 'TRANSNACIONAL',
    capitalSocial: '2100000.00',
    municipioIbge: '4106902',
    municipioNome: 'Curitiba',
    uf: 'PR',
    ...RODOVIARIO,
    porte: 'MEDIO',
    icpTier: MarketIntelligenceIcpTier.MEDIO,
    icpScore: 75,
  }),
];
