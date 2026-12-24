/**
 * FIX-AUTH-9-20261216 (Nera 96) — cooldown do e-mail de boas-vindas.
 */
import { describe, expect, it } from 'vitest';

import { Cooldown, createAuthMailGate } from '../cooldown.js';

describe('Cooldown', () => {
  it('primeira vez passa, repetição na janela é barrada, após a janela passa', () => {
    const cooldown = new Cooldown(1000);
    expect(cooldown.tryAcquire('u1', 0)).toBe(true);
    expect(cooldown.tryAcquire('u1', 500)).toBe(false);
    expect(cooldown.tryAcquire('u1', 999)).toBe(false);
    expect(cooldown.tryAcquire('u1', 1000)).toBe(true);
  });

  it('chaves distintas não se bloqueiam', () => {
    const cooldown = new Cooldown(1000);
    expect(cooldown.tryAcquire('u1', 0)).toBe(true);
    expect(cooldown.tryAcquire('u2', 0)).toBe(true);
    expect(cooldown.tryAcquire('u2', 1)).toBe(false);
  });
  // FIX-AUTH-53: a limpeza oportunista (>10 mil chaves) só remove expiradas;
  // se removesse também as vigentes, encher o mapa viraria bypass do cooldown.
  it('limpeza oportunista preserva chave ainda dentro da janela', () => {
    const cooldown = new Cooldown(1000);
    for (let i = 0; i < 10_000; i++) {
      expect(cooldown.tryAcquire(`k${i}`, 0)).toBe(true);
    }
    // Chave vigente registrada depois da massa expirável.
    expect(cooldown.tryAcquire('vigente', 500)).toBe(true);
    // Nova aquisição após a massa expirar dispara a limpeza.
    expect(cooldown.tryAcquire('nova', 1200)).toBe(true);
    // A vigente (700ms de 1000) continua barrada; só passa no fim da janela.
    expect(cooldown.tryAcquire('vigente', 1200)).toBe(false);
    expect(cooldown.tryAcquire('vigente', 1500)).toBe(true);
  });

  // FIX-AUTH-53: relógio andando para trás (ajuste NTP) não libera a chave:
  // now - last negativo continua dentro da janela (fail-closed).
  it('relógio para trás não libera a chave antes da janela', () => {
    const cooldown = new Cooldown(1000);
    expect(cooldown.tryAcquire('u1', 5000)).toBe(true);
    expect(cooldown.tryAcquire('u1', 4000)).toBe(false);
    expect(cooldown.tryAcquire('u1', 5999)).toBe(false);
    expect(cooldown.tryAcquire('u1', 6000)).toBe(true);
  });

  // FIX-AUTH-53: espaços ao redor do e-mail não criam chave distinta —
  // sem o trim, " ana@empresa.com " furaria o gate anti email-bombing.
  it('gate de e-mail de auth ignora espaços ao redor do e-mail', () => {
    const gate = createAuthMailGate(60_000);
    expect(gate('verification', '  Ana@Empresa.com  ', 0)).toBe(true);
    expect(gate('verification', 'ana@empresa.com', 1000)).toBe(false);
    expect(gate('password-reset', '\tana@empresa.com\n', 1000)).toBe(true);
    expect(gate('password-reset', 'ana@empresa.com', 2000)).toBe(false);
  });

  // FIX-AUTH-53: a janela padrão do gate é a política declarada (60s);
  // encurtar o default sem atualizar o mapa reprova aqui.
  it('gate de e-mail de auth usa janela padrão de 60 segundos', () => {
    const gate = createAuthMailGate();
    expect(gate('verification', 'ana@empresa.com', 0)).toBe(true);
    expect(gate('verification', 'ana@empresa.com', 59_999)).toBe(false);
    expect(gate('verification', 'ana@empresa.com', 60_000)).toBe(true);
  });

  // FIX-AUTH-55: janela inválida não pode desligar o cooldown em silêncio
  // (NaN/<=0 libera tudo; Infinity barra para sempre) — falha na construção.
  it('rejeita janela inválida na construção (Cooldown e gate)', () => {
    for (const windowMs of [0, -1000, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => new Cooldown(windowMs)).toThrow(
        'Cooldown: windowMs deve ser um número positivo.',
      );
      expect(() => createAuthMailGate(windowMs)).toThrow(
        'Cooldown: windowMs deve ser um número positivo.',
      );
    }
    // Janela válida mínima continua funcionando.
    const cooldown = new Cooldown(1);
    expect(cooldown.tryAcquire('u1', 0)).toBe(true);
    expect(cooldown.tryAcquire('u1', 0)).toBe(false);
    expect(cooldown.tryAcquire('u1', 1)).toBe(true);
  });

  // FIX-AUTH-56: relógio inválido não pode envenenar o mapa — NaN gravado
  // desligava o cooldown para sempre na chave; Infinity gravado barrava
  // para sempre. Fail-closed sem registrar: o now válido seguinte vale.
  it('relógio inválido é barrado sem registrar nem envenenar a chave', () => {
    const cooldown = new Cooldown(1000);
    for (const now of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(cooldown.tryAcquire('u1', now)).toBe(false);
    }
    // Nada foi gravado: a primeira aquisição válida passa e barra a repetição.
    expect(cooldown.tryAcquire('u1', 0)).toBe(true);
    expect(cooldown.tryAcquire('u1', Number.NaN)).toBe(false);
    expect(cooldown.tryAcquire('u1', 500)).toBe(false);
    expect(cooldown.tryAcquire('u1', 1000)).toBe(true);
    // Gate herda: inválido não consome o primeiro envio válido.
    const gate = createAuthMailGate(60_000);
    expect(gate('verification', 'ana@empresa.com', Number.NaN)).toBe(false);
    expect(gate('verification', 'ana@empresa.com', 0)).toBe(true);
    expect(gate('verification', 'ana@empresa.com', 1000)).toBe(false);
  });

  it('gate de e-mail de auth separa fluxo e normaliza o e-mail', () => {
    const gate = createAuthMailGate(60_000);
    expect(gate('verification', 'Ana@Empresa.com', 0)).toBe(true);
    expect(gate('verification', 'ana@empresa.com', 1000)).toBe(false);
    // Outro fluxo para o mesmo e-mail não é bloqueado pelo primeiro.
    expect(gate('password-reset', 'ana@empresa.com', 1000)).toBe(true);
    expect(gate('password-reset', 'ana@empresa.com', 2000)).toBe(false);
    // Após a janela, volta a enviar.
    expect(gate('verification', 'ana@empresa.com', 60_000)).toBe(true);
  });

  // FIX-AUTH-74: fluxo/e-mail fora da forma canônica não pode furar nem
  // derrubar o gate — fluxo inventado criava chave distinta a cada chamada
  // (bypass do anti email-bombing), e-mail não-string lançava TypeError no
  // caminho do envio e e-mail em branco passava na chave compartilhada
  // "verification:". Fail-closed sem registrar: o envio válido seguinte vale.
  it('gate nega fluxo/e-mail malformados sem lançar nem registrar', () => {
    const gate = createAuthMailGate(60_000);
    for (const flow of ['Verification', 'VERIFICATION', 'reset', '', null, 123]) {
      expect(gate(flow as never, 'ana@empresa.com', 0)).toBe(false);
    }
    for (const email of ['', '   ', null, undefined, 123, {}, ['ana@empresa.com']]) {
      expect(gate('verification', email as never, 0)).toBe(false);
    }
    // Nada foi registrado: primeiro envio válido passa e barra a repetição.
    expect(gate('verification', 'ana@empresa.com', 0)).toBe(true);
    expect(gate('verification', 'ana@empresa.com', 1000)).toBe(false);
    expect(gate('password-reset', 'ana@empresa.com', 1000)).toBe(true);
  });

  // FIX-AUTH-79: a classe em si (welcome-email usa user.id direto) aceitava
  // chave em branco/não-string — ''/'   ' virava chave compartilhada entre
  // usuários distintos e objeto/array novo a cada chamada era chave distinta
  // sempre (Map por identidade): cooldown nunca barrava. A FIX-AUTH-74 só
  // validou o gate de e-mail. Fail-closed sem registrar, sem lançar.
  it('chave em branco ou não-string é negada sem registrar', () => {
    const cooldown = new Cooldown(1000);
    for (const key of ['', '   ', null, undefined, 123, {}, [], ['u1']]) {
      expect(cooldown.tryAcquire(key as never, 0)).toBe(false);
      expect(cooldown.tryAcquire(key as never, 0)).toBe(false);
    }
    // Nada foi registrado: chave válida passa e barra a repetição.
    expect(cooldown.tryAcquire('u1', 0)).toBe(true);
    expect(cooldown.tryAcquire('u1', 500)).toBe(false);
    expect(cooldown.tryAcquire('u1', 1000)).toBe(true);
  });

  // FIX-AUTH-67: chave é controlada por quem chama (e-mail) — sem teto,
  // chaves distintas dentro da janela cresciam o mapa sem limite e a
  // limpeza varria tudo a cada aquisição. No teto, chave nova é negada
  // sem registrar nem expulsar vigente; expirada a massa, volta a passar.
  it('teto de chaves distintas nega chave nova sem expulsar vigente e libera após a janela', () => {
    const cooldown = new Cooldown(1000);
    let accepted = 0;
    for (let i = 0; i < 100_000; i++) {
      if (cooldown.tryAcquire(`k${i}`, 0)) accepted++;
    }
    expect(accepted).toBe(100_000);
    // Chave nova no teto: negada (e não registrada — segue negada).
    expect(cooldown.tryAcquire('extra', 1)).toBe(false);
    expect(cooldown.tryAcquire('extra', 2)).toBe(false);
    // Vigente não foi expulsa para abrir espaço: repetição segue barrada.
    expect(cooldown.tryAcquire('k0', 500)).toBe(false);
    // Massa expirada: a limpeza no teto libera e a chave nova passa.
    expect(cooldown.tryAcquire('extra', 1000)).toBe(true);
    expect(cooldown.tryAcquire('extra', 1500)).toBe(false);
  });
});
