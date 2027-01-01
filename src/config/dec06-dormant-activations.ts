/**
 * DEC-06 — verdade de estado das ativações dormentes (HYPERION/MSG-20261215-0330).
 *
 * Regra vigente (Marcelo, 15/12/2026): manter desligado tudo que toca
 * produção ou credencial; aceites visuais separados; cada ativação é
 * individual, com ID, dono, fonte e pré-condições comprovadas; nada em bloco.
 *
 * Este registro NÃO ativa nada e não é ligado a nenhuma jornada: ele apenas
 * torna o estado dormente verificável em código/teste, para que nenhuma
 * frente ligue um item por engano ou declare estado sem evidência.
 * A completude da lista depende da matriz nominal HYPERION/Astra; os itens
 * abaixo são os 25 consolidados por Violeta 30 + Navi 80 em 15/12/2026.
 */

export type Dec06ItemKind = 'aceite-visual' | 'ativacao' | 'mobile';
export type Dec06ItemState = 'dormente' | 'bloqueado' | 'aguardando-aceite';

export interface Dec06DormantItem {
  id: string;
  kind: Dec06ItemKind;
  title: string;
  owner: string;
  state: Dec06ItemState;
  /** Pré-condições que precisam estar comprovadas antes de qualquer ativação. */
  preconditions: string;
}

const item = (
  id: string,
  kind: Dec06ItemKind,
  title: string,
  owner: string,
  state: Dec06ItemState,
  preconditions: string,
): Dec06DormantItem => ({ id, kind, title, owner, state, preconditions });

export const DEC06_DORMANT_ITEMS: readonly Dec06DormantItem[] = [
  // Aceites visuais (separados, um a um)
  item(
    'DEC06-AV-01',
    'aceite-visual',
    'Landing e divulgação',
    'Violeta 30/Léo 36',
    'bloqueado',
    'L1–L3, versão final, aceite visual/comercial de Marcelo e divulgação separada',
  ),
  item(
    'DEC06-AV-02',
    'aceite-visual',
    'Prévia Jade dedup com nome parcialmente mascarado',
    'Jade/Cora 16',
    'aguardando-aceite',
    'Prévia mascarada e aceite visual de Marcelo',
  ),
  item(
    'DEC06-AV-03',
    'aceite-visual',
    'Tema claro Growth e contraste',
    'Violeta 30/Célia 33/Ari 34',
    'aguardando-aceite',
    'Claro padrão #F4F7FB, 23 pares AA e evidências antes/depois; somente local/piloto',
  ),
  item(
    'DEC06-AV-04',
    'aceite-visual',
    '#914/RES-112, divulgação',
    'Violeta 30/Léo 36, auditor Silas 09',
    'bloqueado',
    'CI verde no head exato, G4 delta e decisão DEC-06 específica',
  ),
  // Ativações dormentes/condicionadas
  item(
    'DEC06-AT-01',
    'ativacao',
    'Eli/Evolution',
    'Eli 69/Luna 56/Atlas 50',
    'dormente',
    'Opt-in absoluto, R1b, evidências e decisão específica; flag desligada',
  ),
  item(
    'DEC06-AT-02',
    'ativacao',
    'Svix',
    'Atlas 50/Safira 98',
    'dormente',
    'Expurgo validado e custódia Safira',
  ),
  item(
    'DEC06-AT-03',
    'ativacao',
    'Middleware apiKeyAuth',
    'Nera 96/Ciro 20',
    'dormente',
    'Inventário/migração com evidências',
  ),
  item(
    'DEC06-AT-04',
    'ativacao',
    'SMTP de alertas com credencial real',
    'a confirmar',
    'dormente',
    'Somente antes do primeiro envio real e com autorização específica; hoje só simulação',
  ),
  item(
    'DEC06-AT-05',
    'ativacao',
    'Rotação Bitrix24',
    'a confirmar/Safira 98',
    'dormente',
    'Procedimento e rollback documentados',
  ),
  item(
    'DEC06-AT-06',
    'ativacao',
    'AUTH_TOKEN_INDEX_KEY definitiva',
    'Marcelo/Safira 98',
    'dormente',
    'Preparação de produção e custódia aprovada; hoje somente sintética',
  ),
  item(
    'DEC06-AT-07',
    'ativacao',
    'IMAP real',
    'Ícaro 55/a confirmar',
    'dormente',
    'Desenho aprovado, custódia centralizada e autorização; sem caixa/credencial real',
  ),
  item(
    'DEC06-AT-08',
    'ativacao',
    'Telefonia SIP/PSTN',
    'Nando 61/a confirmar',
    'dormente',
    'Demanda concreta, custo e decisão de Marcelo; hoje somente voz no navegador',
  ),
  item(
    'DEC06-AT-09',
    'ativacao',
    'Deploy AWS/Postgres de produção',
    'Terra 91/Hélio 90',
    'bloqueado',
    'Desenho nos créditos, aprovação de Marcelo e G7',
  ),
  item(
    'DEC06-AT-10',
    'ativacao',
    'Enforce Presidio/Gaia',
    'Gaia 77/a confirmar',
    'dormente',
    'Shadow/piloto nos critérios e produção só com autorização',
  ),
  // Mobile (inventário Navi 80, HYPERION/MSG-20261215-0188)
  item(
    'DEC06-MOB-01',
    'mobile',
    'Endpoint de produção mobile',
    'Navi 80',
    'bloqueado',
    'Decisão específica de produção; desligado',
  ),
  item(
    'DEC06-MOB-02',
    'mobile',
    'Assinatura Android/Play Store',
    'Navi 80/Davi 82',
    'dormente',
    'Custódia de credencial aprovada e decisão específica',
  ),
  item(
    'DEC06-MOB-03',
    'mobile',
    'Assinatura iOS/TestFlight/App Store',
    'Navi 80/Ceci 83',
    'dormente',
    'Custódia de credencial, custo aprovado e decisão específica',
  ),
  item(
    'DEC06-MOB-04',
    'mobile',
    'Push nativo FCM/APNs',
    'Navi 80/Pia 84',
    'dormente',
    'Credenciais FCM/APNs sob custódia e decisão específica',
  ),
  item(
    'DEC06-MOB-05',
    'mobile',
    'App Links/Universal Links',
    'Navi 80/Pia 84',
    'dormente',
    'Verificação em domínio real; hoje declarado, não verificado',
  ),
  item(
    'DEC06-MOB-06',
    'mobile',
    'Wiring TS de deep links',
    'Navi 80/Pia 84',
    'dormente',
    'Código dormente; ativação individual com evidência',
  ),
  item(
    'DEC06-MOB-07',
    'mobile',
    'Secure storage nativo + biometria',
    'Navi 80/Sasha 88',
    'dormente',
    'Implementação e testes nativos; hoje previsto, não implementado',
  ),
  item(
    'DEC06-MOB-08',
    'mobile',
    'Offline sync/storage real',
    'Navi 80/Bóris 85',
    'dormente',
    'Ativação comprovada com testes; hoje não comprovada',
  ),
  item(
    'DEC06-MOB-09',
    'mobile',
    'Speech recognition iOS',
    'Navi 80/Tomás 87',
    'dormente',
    'iOS desligado; decisão específica e evidência em dispositivo',
  ),
  item(
    'DEC06-MOB-10',
    'mobile',
    'Web Push PWA',
    'Navi 80/Pia 84',
    'dormente',
    'Chaves VAPID sob custódia e decisão específica',
  ),
  item(
    'DEC06-MOB-11',
    'mobile',
    'Telemetria/crash mobile',
    'Navi 80/Zico 89',
    'dormente',
    'Toca produção/credencial se ligar; decisão específica',
  ),
];

/**
 * Nenhum item DEC-06 pode ser ativado por código: a ativação exige decisão
 * específica de Marcelo para aquele ID, com pré-condições comprovadas pelo
 * dono e G4/NYX — gate humano fora deste registro. Retorna sempre `false`
 * para deixar essa verdade executável e testável.
 */
export function isDec06ActivationAllowed(_id: string): false {
  return false;
}

export function getDec06Item(id: string): Dec06DormantItem | undefined {
  return DEC06_DORMANT_ITEMS.find((entry) => entry.id === id);
}
