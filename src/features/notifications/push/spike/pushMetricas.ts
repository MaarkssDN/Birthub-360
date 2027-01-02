/**
 * Métricas do Web Push sem PII (spike, sintético).
 * Contadores só por plataforma/severidade/desfecho — nunca endpoint,
 * usuário, organização ou payload. Aceite do push service não é toque
 * no aparelho: desfechos são nomeados sem inflar a evidência.
 */
export type Desfecho =
  | 'aceito-push-service' | 'revogada-morta' | 'falha-transitoria'
  | 'falha-definitiva' | 'suprimido-elegibilidade';

export interface EventoMetrica {
  plataforma: 'S1' | 'S2' | 'S3' | 'S4';
  severidade: 'P0' | 'P1' | 'P2' | 'P3';
  desfecho: Desfecho;
}

export class MetricasPush {
  private contadores = new Map<string, number>();

  registrar(evento: EventoMetrica): void {
    const chave = `${evento.plataforma}|${evento.severidade}|${evento.desfecho}`;
    this.contadores.set(chave, (this.contadores.get(chave) ?? 0) + 1);
  }

  snapshot(): Record<string, number> {
    return Object.fromEntries([...this.contadores.entries()].sort());
  }

  /** Taxa de aceite do push service sobre tentativas reais (sem suprimidos). */
  taxaAceite(): number | null {
    let aceitos = 0;
    let tentativas = 0;
    for (const [chave, n] of this.contadores) {
      const desfecho = chave.split('|')[2];
      if (desfecho === 'suprimido-elegibilidade') continue;
      tentativas += n;
      if (desfecho === 'aceito-push-service') aceitos += n;
    }
    return tentativas === 0 ? null : aceitos / tentativas;
  }
}
