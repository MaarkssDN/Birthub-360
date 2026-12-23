import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getTenantId } from '../../lib/async-context.js';

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  message?: string;
  statusCode?: number;
}

interface WindowBucket {
  resetTime: number;
  count: number;
}

// FIX-AUTH-127: o mesmo cliente chegava com grafias distintas do IP e
// cada grafia ganhava bucket próprio, multiplicando o limite —
// '::ffff:127.0.0.1' (socket dual-stack) × '127.0.0.1' (X-Forwarded-For
// atrás de trust proxy), IPv6 maiúsculo/expandido/com zeros à esquerda
// ('2001:DB8::1' × '2001:0db8:0000:...:0001'), forma hex do mapeado
// ('::ffff:7f00:1') e zone id ('fe80::1%eth0'). A chave usa a forma
// canônica: IPv4 sem zeros à esquerda, mapeado desfeito para IPv4 e
// IPv6 expandido em 8 grupos sem zeros à esquerda. String que não é IP
// válido fica como veio (bucket próprio, sem fundir com IP real).
// FIX-AUTH-133: formas numéricas do IPv4 (inteiro único
// '2130706433', curta '127.1'/'127.0.1' e hex '0x7f000001', que
// inet_aton/WHATWG URL leem como 127.0.0.1) escapavam da canonização
// das FIX-AUTH-127/130/132 e ganhavam bucket próprio do mesmo
// cliente, multiplicando o limite. Parte final codifica os bytes
// restantes (a.b: b é 24 bits; a.b.c: c é 16 bits); valor fora da
// faixa segue como veio, sem fundir com IP real.
// FIX-AUTH-134: parte hex pontilhada ('0x7f.0.0.1', '0x7f.1',
// '127.0x1', que inet_aton lê como o mesmo endereço) escapava da
// FIX-AUTH-133, que só conhecia hex como inteiro único, e ganhava
// bucket próprio do mesmo cliente. Cada parte aceita decimal ou
// hex 0x; parte fora da faixa segue como veio.
// FIX-AUTH-135: parte octal do IPv4 (zero à esquerda, dígitos 0–7:
// '0177.0.0.1', '0177.1', inteiro único '017700000001',
// '0300.0250.0.1' = 192.168.0.1, que inet_aton/WHATWG URL leem
// como o mesmo endereço) escapava das FIX-AUTH-133/134 — zero à
// esquerda era lido decimal, então '0177.0.0.1' caía no bucket de
// 177.0.0.1 e ganhava limite próprio do mesmo cliente. Cada parte
// com zero à esquerda é octal; '08'/'019' (zero à esquerda com 8/9)
// não é octal válido (WHATWG rejeita) e segue como veio, sem fundir
// com IP real. Parte fora da faixa idem.
function canonicalNumericIpv4(ip: string): string | null {
  let value: number;
  if (/^0x[0-9a-f]{1,8}$/.test(ip)) {
    value = parseInt(ip, 16);
  } else {
    const parts = ip.split('.');
    if (
      parts.length > 4 ||
      !parts.every((part) => /^\d{1,12}$/.test(part) || /^0x[0-9a-f]{1,8}$/.test(part))
    ) {
      return null;
    }
    const isOctal = (part: string) => /^0[0-7]+$/.test(part);
    if (parts.some((part) => /^0\d+$/.test(part) && !isOctal(part))) return null;
    if (
      parts.length === 4 &&
      !parts.some((part) => part.startsWith('0x') || isOctal(part))
    ) {
      return null;
    }
    const numbers = parts.map((part) =>
      part.startsWith('0x')
        ? parseInt(part, 16)
        : isOctal(part)
          ? parseInt(part, 8)
          : Number(part),
    );
    const head = numbers.slice(0, -1);
    const last = numbers[numbers.length - 1];
    if (!head.every((part) => part <= 255)) return null;
    if (last >= 256 ** (5 - parts.length)) return null;
    const headValue = head.reduce((acc, part) => acc * 256 + part, 0);
    value = headValue * (parts.length === 1 ? 1 : 256 ** (5 - parts.length)) + last;
  }
  return [value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff].join('.');
}

function canonicalIpKey(rawIp: string): string {
  // Caminho quente: IPv4 já canônico (sem zeros à esquerda) é a própria
  // chave — canonicalizar a cada requisição não pode custar no limiter.
  if (/^(25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}$/.test(rawIp)) {
    return rawIp;
  }
  const ip = rawIp.trim().toLowerCase();
  // FIX-AUTH-136: ponto final único do IPv4 ('127.0.0.1.', '127.1.',
  // '2130706433.', '0x7f000001.', grafia FQDN que WHATWG URL lê como
  // o mesmo endereço) escapava das FIX-AUTH-127/130/132–135 e ganhava
  // bucket próprio do mesmo cliente, multiplicando o limite. O ponto
  // final é descartado só quando o restante canoniza como IPv4
  // válido; ponto duplo, octeto fora da faixa e '08.' inválido seguem
  // como vieram, sem fundir com IP real. Embutido no IPv6 com ponto
  // final não é aceito (WHATWG rejeita) e segue como veio.
  if (ip.endsWith('.') && !ip.endsWith('..')) {
    const candidate = ip.slice(0, -1);
    const numeric = canonicalNumericIpv4(candidate);
    if (numeric) return numeric;
    const plain = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(candidate);
    if (
      plain &&
      !plain.slice(1).some((octet) => /^0\d/.test(octet)) &&
      plain.slice(1).every((octet) => Number(octet) <= 255)
    ) {
      return plain.slice(1).map(Number).join('.');
    }
  }
  // FIX-AUTH-130: proxy que anexa a porta do cliente ao
  // X-Forwarded-For entregava '127.0.0.1:8080' / '[::ffff:127.0.0.1]:8080'
  // em req.ip (o proxy-addr repassa a grafia como veio), e cada porta
  // efêmera ganhava bucket próprio do mesmo cliente, multiplicando o
  // limite a cada conexão — as FIX-AUTH-127/128 canonizavam o endereço,
  // não o sufixo de porta/colchetes. Porta válida (0–65535) é descartada
  // e o endereço segue a canonização normal; porta inválida ou host que
  // não é IP segue como veio, sem fundir com IP real.
  const bracketed = /^\[(.+)\](?::(\d{1,5}))?$/.exec(ip);
  if (bracketed) {
    const [, inner, port] = bracketed;
    if (port !== undefined && Number(port) > 65535) return ip;
    // FIX-AUTH-132: a forma entre colchetes só canonizava IPv6 — proxy
    // que entrega '[127.0.0.1]:8080' (mesma grafia host:porta do IPv6)
    // ganhava bucket próprio do mesmo cliente, multiplicando o limite
    // a cada porta efêmera, apesar da FIX-AUTH-130. IPv4 entre
    // colchetes, com ou sem porta, segue a canonização normal; host
    // entre colchetes que não é IP segue como veio.
    const bracketedIpv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(inner);
    // FIX-AUTH-136: '[127.0.0.1.]:8080' canoniza igual ao IPv4 solto
    // com ponto final; ponto final inválido segue como veio.
    if (!inner.includes(':') && inner.endsWith('.')) {
      const canonicalInner = canonicalIpKey(inner);
      if (canonicalInner !== inner) return canonicalInner;
      return ip;
    }
    if (!inner.includes(':') && !bracketedIpv4 && !canonicalNumericIpv4(inner)) return ip;
    if (bracketedIpv4 && !bracketedIpv4.slice(1).every((octet) => Number(octet) <= 255)) return ip;
    return canonicalIpKey(inner);
  }
  const ipv4WithPort = /^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\.?:(\d{1,5})$/.exec(ip);
  if (ipv4WithPort) {
    if (Number(ipv4WithPort[2]) > 65535) return ip;
    return canonicalIpKey(ipv4WithPort[1]);
  }
  const numericWithPort =
    /^((?:\d+|0x[0-9a-f]+)(?:\.(?:\d+|0x[0-9a-f]+)){0,3})\.?:(\d{1,5})$/.exec(ip);
  if (numericWithPort) {
    const canonical = canonicalNumericIpv4(numericWithPort[1]);
    if (!canonical || Number(numericWithPort[2]) > 65535) return ip;
    return canonical;
  }
  const numericIpv4 = canonicalNumericIpv4(ip);
  if (numericIpv4) return numericIpv4;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (ipv4) {
    // Octal válido já canonizou acima; zero à esquerda restante é
    // '08'/'019', inválido — segue como veio, sem fundir com o IP
    // decimal de mesmo valor aparente (FIX-AUTH-135).
    if (ipv4.slice(1).some((octet) => /^0\d/.test(octet))) return ip;
    const octets = ipv4.slice(1).map(Number);
    if (octets.every((octet) => octet <= 255)) return octets.join('.');
    return ip;
  }
  if (!ip.includes(':')) return ip;
  const zoneIndex = ip.indexOf('%');
  let address = zoneIndex === -1 ? ip : ip.slice(0, zoneIndex);
  // FIX-AUTH-128: IPv4 embutido no último grupo do IPv6 fora da forma
  // curta '::ffff:a.b.c.d' escapava da canonização da FIX-AUTH-127 —
  // '0:0:0:0:0:ffff:127.0.0.1' (mapeado expandido), '::127.0.0.1'
  // (compatível) e '2001:db8::192.0.2.1' ganhavam bucket próprio do
  // mesmo endereço. O trecho pontilhado vira os dois grupos hex finais
  // antes da expansão; pontilhado inválido segue como veio.
  if (address.includes('.')) {
    const lastColon = address.lastIndexOf(':');
    const embeddedRaw = address.slice(lastColon + 1);
    // FIX-AUTH-135: IPv4 embutido com parte octal/hex pontilhada
    // ('::ffff:0177.0.0.1') canoniza igual ao IPv4 solto; forma
    // curta embutida não é aceita aqui.
    const embeddedCanonical =
      embeddedRaw.split('.').length === 4 ? canonicalNumericIpv4(embeddedRaw) : null;
    const embedded = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(
      embeddedCanonical ?? embeddedRaw,
    );
    if (!embedded) return ip;
    if (!embeddedCanonical && embedded.slice(1).some((octet) => /^0\d/.test(octet))) {
      return ip;
    }
    const octets = embedded.slice(1).map(Number);
    if (!octets.every((octet) => octet <= 255)) return ip;
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    address = `${address.slice(0, lastColon + 1)}${high}:${low}`;
  }
  const halves = address.split('::');
  if (halves.length > 2) return ip;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (halves.length === 1 && head.length !== 8) return ip;
  if (head.length + tail.length > 8) return ip;
  const groups = [
    ...head,
    ...Array.from({ length: 8 - head.length - tail.length }, () => '0'),
    ...tail,
  ];
  if (!groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) return ip;
  const values = groups.map((group) => parseInt(group, 16));
  // ::ffff:XXXX:XXXX é o mesmo IPv4 mapeado na forma hex.
  if (values.slice(0, 5).every((value) => value === 0) && values[5] === 0xffff) {
    return [values[6] >> 8, values[6] & 0xff, values[7] >> 8, values[7] & 0xff].join('.');
  }
  return values.map((value) => value.toString(16)).join(':');
}

// FIX-AUTH-129: grafias da mesma rota ganhavam bucket próprio e
// multiplicavam o limite — o roteamento do Express é, por padrão (e
// nada neste repo liga 'case sensitive routing'/'strict routing'),
// insensível a caixa e a barra final: '/API/LOGIN', '/api/login/' e
// '/api/login' caem no mesmo handler, mas eram três buckets. A chave
// usa a forma canônica da rota: percent-encoding de caractere
// unreserved (%6c = 'l') decodificado, caixa baixa e sem barra final
// (raiz '/' preservada). Fundir caixa de parâmetro de caminho é o
// lado estrito (compartilhar bucket barra mais cedo, nunca libera).
function canonicalRouteKey(raw: string): string {
  const decoded = raw.replace(/%([0-9a-fA-F]{2})/g, (match, hex: string) => {
    const char = String.fromCharCode(parseInt(hex, 16));
    return /[A-Za-z0-9\-._~]/.test(char) ? char : match;
  });
  const lowered = decoded.toLowerCase();
  return lowered.length > 1 ? lowered.replace(/\/+$/, '') : lowered;
}
const MAX_BUCKETS = 10_000;

export class TenantRateLimiter {
  private buckets = new Map<string, WindowBucket>();
  private lastCleanupAt: number | null = null;
  // FIX-AUTH-102: teto de buckets distintos. A chave é tenant/IP+rota,
  // controlada por quem chama: sem teto, caminhos/IPs distintos dentro
  // da janela faziam o mapa crescer sem limite e bucket expirado nunca
  // era removido se a chave não voltasse — memória sem limite justamente
  // na trava anti-abuso. No teto, chave NOVA é negada sem registrar
  // (fail-closed: não passa, não expulsa vigente — expulsar vigente
  // seria bypass); chave já registrada segue a janela normal e,
  // expirada a massa, a limpeza libera espaço. Mesma semântica do
  // Cooldown da FIX-AUTH-67.
  private static readonly MAX_BUCKETS = 100_000;
  // FIX-AUTH-131: o teto acima limita a QUANTIDADE de buckets, não os
  // bytes de cada chave — baseUrl/path (e tenant/IP grafia livre) entram
  // na chave sem teto de comprimento, e caminho distinto de ~16 KB (o
  // limite de header do Node) vezes o teto de buckets é memória de GB
  // justamente na trava anti-abuso. Chave acima do limite é guardada
  // como hash SHA-256 da tupla: mesmo caminho longo cai no mesmo
  // bucket, caminhos longos distintos que só diferem no fim não
  // colidem (truncar colidiria) e o prefixo nunca colide com a chave
  // curta, que é JSON e começa com '["'.
  private static readonly MAX_KEY_LENGTH = 512;
  private readonly options: Required<RateLimitOptions>;

  constructor(options: RateLimitOptions) {
    // FIX-AUTH-101: opção inválida desligava o limiter em silêncio —
    // max NaN/Infinity faz `count > max` sempre falso (nunca barra),
    // windowMs <=0 renova o bucket a cada requisição, windowMs
    // NaN/Infinity congela a janela e statusCode fora da faixa só
    // quebra na hora do bloqueio. Falhar na construção, não na
    // operação (mesma semântica do Cooldown da FIX-AUTH-55), e guardar
    // cópia normalizada: mutar o objeto depois não desliga a trava.
    if (!options || typeof options !== 'object') {
      throw new Error('TenantRateLimiter: options deve ser um objeto.');
    }
    // FIX-AUTH-124: cada opção é lida uma única vez e o snapshot lido
    // é o conferido e o copiado — getter nas opções antes devolvia
    // valor válido nas leituras da conferência e valor que desliga a
    // trava na releitura da cópia (max Infinity nunca barra,
    // windowMs 0 renova o bucket a cada requisição), apesar da
    // FIX-AUTH-101. Mesma semântica do snapshot da FIX-AUTH-111.
    const { windowMs, max, statusCode, message } = options;
    // FIX-AUTH-126: windowMs fracionário abaixo de 1ms renova o bucket
    // a cada requisição (Date.now tem resolução de 1ms), então o teto
    // nunca é atingido em tráfego sequencial; windowMs fora do inteiro
    // seguro faz now + windowMs perder precisão ou virar Infinity e o
    // bucket nunca expira. max fora do inteiro seguro idem: a contagem
    // nunca alcança o teto. Inteiro seguro nos dois, na construção.
    if (!Number.isSafeInteger(windowMs) || windowMs <= 0) {
      throw new Error('TenantRateLimiter: windowMs deve ser um inteiro positivo.');
    }
    if (!Number.isSafeInteger(max) || max < 1) {
      throw new Error('TenantRateLimiter: max deve ser um inteiro positivo.');
    }
    if (
      statusCode !== undefined &&
      (!Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599)
    ) {
      throw new Error('TenantRateLimiter: statusCode deve ser um inteiro entre 400 e 599.');
    }
    if (
      message !== undefined &&
      (typeof message !== 'string' || message.trim().length === 0)
    ) {
      throw new Error('TenantRateLimiter: message deve ser uma string não vazia.');
    }
    this.options = {
      windowMs,
      max,
      statusCode: statusCode ?? 429,
      message: message ?? 'Muitas requisições. Tente novamente mais tarde.',
    };
  constructor(private readonly options: RateLimitOptions) {
      !Number.isFinite(options.windowMs) ||
      options.windowMs <= 0 ||
      !Number.isFinite(options.max) ||
      options.max <= 0
      // windowMs/max inválidos desligariam o limite silenciosamente.
      throw new Error('TenantRateLimiter: windowMs e max devem ser finitos e positivos.');
  }

  /**
   * A chave inclui tenant/IP + path: sem eviction, paths/IPs variáveis fazem
   * o Map crescer sem limite (buckets expirados nunca eram removidos).
   * Varre expirados e, persistindo o teto, remove os mais antigos.
   */
  private evictIfNeeded(now: number): void {
    if (this.buckets.size < MAX_BUCKETS) return;
    for (const [key, bucket] of this.buckets) {
      if (now >= bucket.resetTime) this.buckets.delete(key);
    while (this.buckets.size >= MAX_BUCKETS) {
      const oldest = this.buckets.keys().next().value;
      if (oldest === undefined) break;
      this.buckets.delete(oldest);
  }

  public getRateLimiter() {
    return (req: Request, res: Response, next: NextFunction): void => {
      const now = Date.now();
      const tenantId = getTenantId();
      // FIX-AUTH-125: a chave do bucket é tupla JSON, nunca concatenação
      // crua com ':' — tenant 'x:/api/a' na rota '/b' e tenant 'x' na rota
      // '/api/a:/b' geravam a mesma chave e compartilhavam o bucket: um
      // tenant esgotava o limite do outro (DoS cruzado entre tenants).
      // Mesma semântica das tuplas das FIX-AUTH-103/104. baseUrl e path
      // entram separados: fronteiras distintas não colidem.
      const rawBucketKey = JSON.stringify(
        tenantId
          ? ['tenant', tenantId, canonicalRouteKey(req.baseUrl || ''), canonicalRouteKey(req.path)]
          : [
              'ip',
              canonicalIpKey(req.ip || 'unknown'),
              canonicalRouteKey(req.baseUrl || ''),
              canonicalRouteKey(req.path),
            ],
      );
      const bucketKey =
        rawBucketKey.length > TenantRateLimiter.MAX_KEY_LENGTH
          ? `sha256:${createHash('sha256').update(rawBucketKey).digest('hex')}`
          : rawBucketKey;

      let bucket = this.buckets.get(bucketKey);

      if (!bucket || now >= bucket.resetTime) {
        // FIX-AUTH-102: no teto, só chave nova paga a limpeza (e é negada
        // se nada expirou); renovar chave existente não cresce o mapa.
        if (!bucket && this.buckets.size >= TenantRateLimiter.MAX_BUCKETS) {
          this.purgeExpired(now);
          if (this.buckets.size >= TenantRateLimiter.MAX_BUCKETS) {
            const retryAfterSeconds = Math.ceil(this.options.windowMs / 1000);
            res.setHeader('X-RateLimit-Limit', this.options.max);
            res.setHeader('X-RateLimit-Remaining', 0);
            res.setHeader('X-RateLimit-Reset', retryAfterSeconds);
            res.setHeader('Retry-After', retryAfterSeconds);
            res.status(this.options.statusCode).json({
              error: {
                code: 'RATE_LIMIT_EXCEEDED',
                message: this.options.message,
                retryAfterSeconds,
              },
            });
            return;
          }
        }
        this.evictIfNeeded(now);
        bucket = {
          resetTime: now + this.options.windowMs,
          count: 1,
        };
        this.buckets.set(bucketKey, bucket);
        // Limpeza oportunista amortizada (FIX-AUTH-102): no máximo uma
        // varredura por janela — varrer a cada chave nova acima de 10 mil
        // buckets vigentes seria custo quadrático. Expirados podem ficar
        // até a próxima janela; o teto acima limita a memória nesse meio.
        if (
          this.buckets.size > 10_000 &&
          (this.lastCleanupAt === null || now - this.lastCleanupAt >= this.options.windowMs)
        ) {
          this.purgeExpired(now);
        }
      } else {
        bucket.count++;
      }

      const remaining = Math.max(0, this.options.max - bucket.count);
      const resetInSeconds = Math.ceil((bucket.resetTime - now) / 1000);

      res.setHeader('X-RateLimit-Limit', this.options.max);
      res.setHeader('X-RateLimit-Remaining', remaining);
      res.setHeader('X-RateLimit-Reset', resetInSeconds);

      if (bucket.count > this.options.max) {
        res.setHeader('Retry-After', resetInSeconds);
        res.status(this.options.statusCode || 429).json({
          success: false,
          code: 'RATE_LIMITED',
          error: this.options.message || 'Muitas requisições. Tente novamente mais tarde.',
          retryable: true,
          retryAfterSeconds: resetInSeconds,
        });
        return;
      }

      next();
    };
  }

  public reset(): void {
    this.buckets.clear();
    this.lastCleanupAt = null;
  }

  private purgeExpired(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (now >= bucket.resetTime) this.buckets.delete(key);
    }
    this.lastCleanupAt = now;
  }
}

export function createTenantRateLimiter(options: RateLimitOptions) {
  const limiter = new TenantRateLimiter(options);
  return limiter.getRateLimiter();
}
