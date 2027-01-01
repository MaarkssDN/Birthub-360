/**
 * FIX-AUTH-9-20261216 (Nera 96) — cooldown em memória por chave.
 *
 * Usado pelo e-mail de boas-vindas (auth-extra): qualquer usuário autenticado
 * podia chamar POST /welcome-email em loop e disparar e-mails sem limite
 * (custo SMTP/abuso). O cooldown é por processo — reinício zera, o que é
 * aceitável para um e-mail best-effort de boas-vindas; o objetivo é cortar
 * o loop, não garantir unicidade eterna.
 */
export class Cooldown {
  private readonly lastSeen = new Map<string, number>();
  private lastCleanupAt: number | null = null;
  // FIX-AUTH-67: teto de chaves distintas. A chave é controlada por quem
  // chama (e-mail no gate de verificação/reset): sem teto, inundar chaves
  // distintas dentro da janela fazia o mapa crescer sem limite e a limpeza
  // oportunista varrer o mapa inteiro a CADA aquisição acima de 10 mil
  // (todas vigentes, nada removido) — memória e CPU quadráticas sob ataque
  // distribuído, justamente no gate anti-abuso. No teto, chave NOVA é
  // negada sem registrar (fail-closed: não envia, não expulsa vigente —
  // expulsar vigente seria bypass, FIX-AUTH-53); chave já registrada
  // segue a janela normal e, expirada a massa, a limpeza libera espaço.
  private static readonly MAX_ENTRIES = 100_000;

  constructor(private readonly windowMs: number) {
    // FIX-AUTH-55: janela inválida desligava o cooldown em silêncio —
    // NaN/<=0 faz `now - last < windowMs` sempre falso (tudo passa, volta o
    // email-bombing) e Infinity barra a chave para sempre (verificação/reset
    // nunca reenviam). Falhar na construção, não na operação.
    if (!Number.isFinite(windowMs) || windowMs <= 0) {
      throw new Error('Cooldown: windowMs deve ser um número positivo.');
    }
  }

  /** true se a chave pode agir agora (e registra); false se ainda em cooldown. */
  tryAcquire(key: string, now: number = Date.now()): boolean {
    // FIX-AUTH-56: relógio inválido envenenava o mapa — now NaN gravava NaN
    // e toda comparação seguinte era falsa (cooldown desligado para sempre
    // naquela chave, volta o email-bombing); now Infinity gravava Infinity
    // e barrava a chave para sempre (verificação/reset nunca reenviam).
    // Fail-closed sem registrar: não passa, não grava, e o próximo now
    // válido volta a valer — sem lançar, para não derrubar o fluxo de auth
    // nem quebrar a resposta neutra anti-enumeração.
    if (!Number.isFinite(now)) return false;
    // FIX-AUTH-79: chave em branco/não-string furava a classe em si (o
    // welcome-email usa user.id direto; a FIX-AUTH-74 só validou o gate de
    // e-mail) — ''/'   ' virava chave compartilhada entre usuários distintos
    // e objeto/array novo a cada chamada era chave distinta por identidade
    // no Map, cooldown nunca barrando. Fail-closed sem registrar, sem
    // lançar, como o relógio inválido acima.
    if (typeof key !== 'string' || key.trim().length === 0) return false;
    const last = this.lastSeen.get(key);
    if (last !== undefined && now - last < this.windowMs) return false;
    // FIX-AUTH-67: no teto, só chave nova paga a limpeza (e é negada se
    // nada expirou); renovar chave existente não cresce o mapa.
    if (last === undefined && this.lastSeen.size >= Cooldown.MAX_ENTRIES) {
      this.purgeExpired(now);
      if (this.lastSeen.size >= Cooldown.MAX_ENTRIES) return false;
    }
    this.lastSeen.set(key, now);
    // Limpeza oportunista amortizada (FIX-AUTH-67): no máximo uma varredura
    // por janela — varrer a cada aquisição acima de 10 mil chaves vigentes
    // era o custo quadrático. Expiradas podem ficar até a próxima janela;
    // o teto acima é quem limita a memória nesse intervalo.
    if (
      this.lastSeen.size > 10_000 &&
      (this.lastCleanupAt === null || now - this.lastCleanupAt >= this.windowMs)
    ) {
      this.purgeExpired(now);
    }
    return true;
  }

  private purgeExpired(now: number): void {
    for (const [k, v] of this.lastSeen) {
      if (now - v >= this.windowMs) this.lastSeen.delete(k);
    }
    this.lastCleanupAt = now;
  }
}

/**
 * FIX-AUTH-10-20261216 (Nera 96) — gate anti email-bombing dos e-mails de auth
 * (verificação e reset de senha). O rate limit existente é por IP (20/15min);
 * distribuindo IPs dava para inundar a caixa de uma vítima e queimar SMTP.
 * Cooldown por fluxo+e-mail: o primeiro envio passa, repetições dentro da
 * janela são puladas silenciosamente (resposta neutra preservada).
 */
export function createAuthMailGate(windowMs: number = 60_000) {
  const cooldown = new Cooldown(windowMs);
  return (flow: 'verification' | 'password-reset', email: string, now?: number): boolean => {
    // FIX-AUTH-74: fluxo/e-mail fora da forma canônica furava ou derrubava
    // o gate — fluxo inventado ("Verification", "reset") criava chave
    // distinta a cada chamada e o anti email-bombing nunca barraria o
    // mesmo e-mail; e-mail não-string lançava TypeError no caminho do
    // envio e e-mail em branco passava na chave compartilhada
    // "verification:". Só os dois fluxos declarados e e-mail string com
    // conteúdo agem; o resto é fail-closed sem registrar, sem lançar —
    // a resposta neutra do fluxo de auth fica intacta.
    if (flow !== 'verification' && flow !== 'password-reset') return false;
    if (typeof email !== 'string' || email.trim().length === 0) return false;
    return cooldown.tryAcquire(`${flow}:${email.trim().toLowerCase()}`, now);
  };
}
