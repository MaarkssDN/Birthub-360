/**
 * Regras da homologação progressiva Web Push (deliberação Marcelo 2026-12-13):
 * S1 Chrome Desktop e S2 Chrome Android imediatos; S3 Safari macOS e S4 iOS
 * depois (iOS relevante). Aprovação independente por plataforma: aprovar uma
 * não aprova outra. Feature flag nasce desligada; demais canais preservados.
 */
export type Plataforma = 'S1' | 'S2' | 'S3' | 'S4';
export type Resultado = 'pendente' | 'passou' | 'falhou' | 'nao-executado';
export type Aprovacao = 'pendente' | 'aprovada' | 'reprovada';

export const PLATAFORMAS: Record<
  Plataforma,
  { rotulo: string; etapa: 'imediata' | 'posterior' }
> = {
  S1: { rotulo: 'Chrome Desktop', etapa: 'imediata' },
  S2: { rotulo: 'Chrome Android', etapa: 'imediata' },
  S3: { rotulo: 'Safari macOS', etapa: 'posterior' },
  S4: { rotulo: 'iOS PWA instalada', etapa: 'posterior' },
};

export interface RegistroPlataforma {
  resultado: Resultado;
  aprovacao: Aprovacao;
  latenciaMs: number | null;
  observacoes: string;
  registradoEm: string | null;
}

export type RegistroHomologacao = Record<Plataforma, RegistroPlataforma>;

export const registroVazio = (): RegistroHomologacao =>
  Object.fromEntries(
    (Object.keys(PLATAFORMAS) as Plataforma[]).map((p) => [
      p,
      { resultado: 'pendente', aprovacao: 'pendente', latenciaMs: null, observacoes: '', registradoEm: null },
    ]),
  ) as RegistroHomologacao;

/** Plataforma só pode ser aprovada com resultado "passou" registrado nela mesma. */
export function podeAprovar(registro: RegistroHomologacao, plataforma: Plataforma): boolean {
  return registro[plataforma].resultado === 'passou';
}

export function aprovar(
  registro: RegistroHomologacao,
  plataforma: Plataforma,
  aprovacao: Aprovacao,
): RegistroHomologacao {
  if (aprovacao === 'aprovada' && !podeAprovar(registro, plataforma)) {
    throw new Error(`${plataforma} só aprova com resultado "passou" na própria plataforma`);
  }
  return { ...registro, [plataforma]: { ...registro[plataforma], aprovacao } };
}

/** Resumo honesto: pendente/não-executado nunca conta como aprovado. */
export function resumo(registro: RegistroHomologacao): Record<Plataforma, string> {
  return Object.fromEntries(
    (Object.keys(PLATAFORMAS) as Plataforma[]).map((p) => [
      p,
      `${PLATAFORMAS[p].rotulo} (${PLATAFORMAS[p].etapa}): resultado=${registro[p].resultado}, aprovação=${registro[p].aprovacao}`,
    ]),
  ) as Record<Plataforma, string>;
}
