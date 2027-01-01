/**
 * Omie: honestidade sobre credenciais e cadastro real de cliente — connectOmie só persiste depois
 * de validar appKey/appSecret de verdade (ListarClientes); upsertOmieCustomer propaga o erro real
 * do Omie (`faultstring`) em vez de fingir sucesso. Mesma classe de garantia de
 * threecx.service.test.ts/stripe.service.test.ts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

let omieStore: Array<Record<string, unknown>> = [];
const createOmieMock = vi.fn((args: { data: Record<string, unknown> }) => {
  const record = { id: `omie-${omieStore.length + 1}`, createdAt: new Date(), ...args.data };
  omieStore.push(record);
  return Promise.resolve(record);
});
const findFirstOmieMock = vi.fn((args: { where: { id: string; organizationId: string } }) => {
  return Promise.resolve(
    omieStore.find((c) => c.id === args.where.id && c.organizationId === args.where.organizationId) ??
      null,
  );
});

vi.mock('@/lib/prisma', () => ({
  prisma: {
    omieConnection: {
      create: (...args: [{ data: Record<string, unknown> }]) => createOmieMock(...args),
      findFirst: (...args: [{ where: { id: string; organizationId: string } }]) =>
        findFirstOmieMock(...args),
      findMany: (args?: { where?: { organizationId?: string } }) =>
        Promise.resolve(
          args?.where?.organizationId
            ? omieStore.filter((c) => c.organizationId === args.where?.organizationId)
            : omieStore,
        ),
      update: (args: { where: { id: string }; data: Record<string, unknown> }) => {
        const record = omieStore.find((c) => c.id === args.where.id);
        if (!record) return Promise.reject(new Error('record not found'));
        Object.assign(record, args.data);
        return Promise.resolve(record);
      },
      deleteMany: (args: { where: { id: string; organizationId: string } }) => {
        const before = omieStore.length;
        omieStore = omieStore.filter(
          (c) => !(c.id === args.where.id && c.organizationId === args.where.organizationId),
        );
        return Promise.resolve({ count: before - omieStore.length });
      },
    },
  },
}));

const fetchWithTimeoutMock = vi.fn();
vi.mock('@/lib/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/http')>()),
  fetchWithTimeout: (...args: unknown[]) => fetchWithTimeoutMock(...args),
}));

import {
  connectOmie,
  disconnectOmie,
  testOmieConnection,
  upsertOmieCustomer,
} from '@/features/integrations/omie/omie.service';

const ORG_ID = 'org-omie-test';

function jsonResponse(status: number, body: Record<string, unknown>) {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

beforeEach(() => {
  vi.clearAllMocks();
  omieStore = [];
});

describe('connectOmie', () => {
  it('recusa e não persiste quando as credenciais são inválidas', async () => {
    fetchWithTimeoutMock.mockResolvedValue(
      jsonResponse(200, { faultstring: 'Chave de aplicativo inválida', faultcode: '99' }),
    );

    await expect(
      connectOmie(ORG_ID, { appKey: 'wrong-key', appSecret: 'wrong-secret' }),
    ).rejects.toThrow(/Credenciais do Omie inválidas/);
    expect(omieStore).toHaveLength(0);
  });

  it('persiste quando as credenciais são validadas com sucesso', async () => {
    fetchWithTimeoutMock.mockResolvedValue(jsonResponse(200, { clientes_encontrados: [] }));

    const conn = await connectOmie(ORG_ID, { appKey: 'valid-key-1234', appSecret: 'valid-secret' });

    expect(conn.appKeyLast4).toBe('1234');
    expect(fetchWithTimeoutMock).toHaveBeenCalledWith(
      'https://app.omie.com.br/api/v1/geral/clientes/',
      expect.objectContaining({ method: 'POST' }),
      expect.any(Number),
      ['app.omie.com.br'],
    );
  });
});

describe('upsertOmieCustomer — honestidade sobre cadastro real (nunca finge sucesso)', () => {
  it('propaga o erro real do Omie em vez de fingir sucesso', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { clientes_encontrados: [] }));
    const conn = await connectOmie(ORG_ID, { appKey: 'valid-key', appSecret: 'valid-secret' });

    fetchWithTimeoutMock.mockResolvedValueOnce(
      jsonResponse(200, { faultstring: 'CNPJ já cadastrado', faultcode: '20' }),
    );

    await expect(
      upsertOmieCustomer(ORG_ID, conn.id, { name: 'Industria Alfa LTDA', cnpjOrCpf: '12345678000195' }),
    ).rejects.toThrow(/CNPJ já cadastrado/);
  });

  it('cadastra o cliente com sucesso quando o Omie confirma', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { clientes_encontrados: [] }));
    const conn = await connectOmie(ORG_ID, { appKey: 'valid-key', appSecret: 'valid-secret' });

    fetchWithTimeoutMock.mockResolvedValueOnce(
      jsonResponse(200, { codigo_cliente_omie: 89012, status: 'OK' }),
    );

    const customer = await upsertOmieCustomer(ORG_ID, conn.id, {
      name: 'Industria Alfa LTDA',
      cnpjOrCpf: '12345678000195',
      phone: '11987654321',
    });

    expect(customer.id).toBe('89012');
    const [, , , param] = fetchWithTimeoutMock.mock.calls[1];
    void param;
    const secondCallInit = fetchWithTimeoutMock.mock.calls[1][1] as { body: string };
    const sentBody = JSON.parse(secondCallInit.body);
    expect(sentBody.param[0].telefone1_ddd).toBe('11');
    expect(sentBody.param[0].telefone1_numero).toBe('987654321');
  });

  it('rejeita cliente sem nome/CNPJ antes de qualquer chamada de rede', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { clientes_encontrados: [] }));
    const conn = await connectOmie(ORG_ID, { appKey: 'valid-key', appSecret: 'valid-secret' });
    fetchWithTimeoutMock.mockClear();

    await expect(
      upsertOmieCustomer(ORG_ID, conn.id, { name: '', cnpjOrCpf: '' }),
    ).rejects.toThrow(/obrigatórios/);
    expect(fetchWithTimeoutMock).not.toHaveBeenCalled();
  });
});

describe('callOmieRpc — INTEGRATION-002: retry/backoff em falha transiente', () => {
  it('reintenta em falha de rede e eventualmente sucede', async () => {
    vi.useFakeTimers();
    try {
      fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { clientes_encontrados: [] }));
      const conn = await connectOmie(ORG_ID, { appKey: 'valid-key', appSecret: 'valid-secret' });
      fetchWithTimeoutMock.mockClear();

      fetchWithTimeoutMock
        .mockRejectedValueOnce(new Error('fetch failed (ECONNRESET)'))
        .mockResolvedValueOnce(jsonResponse(200, { clientes_encontrados: [] }));

      const promise = testOmieConnection(ORG_ID, conn.id);
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result.success).toBe(true);
      expect(fetchWithTimeoutMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reintenta em HTTP 5xx e esgota as tentativas quando a falha persiste', async () => {
    vi.useFakeTimers();
    try {
      fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { clientes_encontrados: [] }));
      const conn = await connectOmie(ORG_ID, { appKey: 'valid-key', appSecret: 'valid-secret' });
      fetchWithTimeoutMock.mockClear();

      fetchWithTimeoutMock.mockResolvedValue(jsonResponse(502, {}));

      const promise = testOmieConnection(ORG_ID, conn.id).then((r) => {
        if (!r.success) throw new Error(r.message);
        return r;
      });
      // Handler vazio só pra evitar o unhandledRejection do Node entre o runAllTimersAsync
      // resolver a rejeição e o expect().rejects abaixo de fato anexar seu handler.
      promise.catch(() => {});
      await vi.runAllTimersAsync();

      await expect(promise).rejects.toThrow();
      expect(fetchWithTimeoutMock).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('NÃO reintenta em erro definitivo (HTTP 400) — só uma chamada de rede', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { clientes_encontrados: [] }));
    const conn = await connectOmie(ORG_ID, { appKey: 'valid-key', appSecret: 'valid-secret' });
    fetchWithTimeoutMock.mockClear();

    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(400, {}));

    await expect(
      upsertOmieCustomer(ORG_ID, conn.id, { name: 'Industria Delta LTDA', cnpjOrCpf: '55666777000181' }),
    ).rejects.toThrow();
    expect(fetchWithTimeoutMock).toHaveBeenCalledTimes(1);
  });
});

describe('E2–E4 — faultcode isolado, sucesso confirmado e documento válido', () => {
  async function connected() {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { clientes_encontrados: [] }));
    const conn = await connectOmie(ORG_ID, { appKey: 'valid-key', appSecret: 'valid-secret' });
    fetchWithTimeoutMock.mockClear();
    return conn;
  }

  it('T1 (E2): connectOmie recusa e não persiste com faultcode sem faultstring', async () => {
    fetchWithTimeoutMock.mockResolvedValue(jsonResponse(200, { faultcode: '99' }));

    await expect(
      connectOmie(ORG_ID, { appKey: 'wrong-key', appSecret: 'wrong-secret' }),
    ).rejects.toThrow(/faultcode 99/);
    expect(omieStore).toHaveLength(0);
  });

  it('T2 (E2): testOmieConnection reporta falha com faultcode sem faultstring', async () => {
    const conn = await connected();
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { faultcode: '99' }));

    const result = await testOmieConnection(ORG_ID, conn.id);

    expect(result.success).toBe(false);
    expect(result.message).toMatch(/faultcode 99/);
  });

  it('T3 (E2): upsertOmieCustomer propaga faultcode sem faultstring como erro', async () => {
    const conn = await connected();
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { faultcode: '20' }));

    await expect(
      upsertOmieCustomer(ORG_ID, conn.id, {
        name: 'Industria Alfa LTDA',
        cnpjOrCpf: '12345678000195',
      }),
    ).rejects.toThrow(/faultcode 20/);
  });

  it('T4 (E3): sucesso sem codigo_cliente_omie não vira cadastro confirmado', async () => {
    const conn = await connected();
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { status: 'OK' }));

    await expect(
      upsertOmieCustomer(ORG_ID, conn.id, {
        name: 'Industria Alfa LTDA',
        cnpjOrCpf: '12345678000195',
      }),
    ).rejects.toThrow(/não confirmou o cadastro/);
  });

  it('T5 (E3): codigo_cliente_omie inválido (0) não vira cadastro confirmado', async () => {
    const conn = await connected();
    fetchWithTimeoutMock.mockResolvedValueOnce(
      jsonResponse(200, { codigo_cliente_omie: 0, status: 'OK' }),
    );

    await expect(
      upsertOmieCustomer(ORG_ID, conn.id, {
        name: 'Industria Alfa LTDA',
        cnpjOrCpf: '12345678000195',
      }),
    ).rejects.toThrow(/não confirmou o cadastro/);
  });

  it('T6 (E3): sucesso confirmado não fabrica createdAt e normaliza o documento', async () => {
    const conn = await connected();
    fetchWithTimeoutMock.mockResolvedValueOnce(
      jsonResponse(200, { codigo_cliente_omie: 89012, status: 'OK' }),
    );

    const customer = await upsertOmieCustomer(ORG_ID, conn.id, {
      name: 'Industria Alfa LTDA',
      cnpjOrCpf: '12.345.678/0001-95',
    });

    expect(customer.id).toBe('89012');
    expect(customer.cnpjOrCpf).toBe('12345678000195');
    expect(customer).not.toHaveProperty('createdAt');
  });

  it('T7 (E4): CNPJ com dígito verificador errado é recusado antes da rede', async () => {
    const conn = await connected();

    await expect(
      upsertOmieCustomer(ORG_ID, conn.id, {
        name: 'Industria Alfa LTDA',
        cnpjOrCpf: '12345678000199',
      }),
    ).rejects.toThrow(/CNPJ\/CPF inválido/);
    expect(fetchWithTimeoutMock).not.toHaveBeenCalled();
  });

  it('T8 (E4): CPF inválido e documento de 12 dígitos são recusados antes da rede', async () => {
    const conn = await connected();

    await expect(
      upsertOmieCustomer(ORG_ID, conn.id, { name: 'Pessoa Sintética', cnpjOrCpf: '12345678900' }),
    ).rejects.toThrow(/CNPJ\/CPF inválido/);
    await expect(
      upsertOmieCustomer(ORG_ID, conn.id, { name: 'Pessoa Sintética', cnpjOrCpf: '123456789012' }),
    ).rejects.toThrow(/CNPJ\/CPF inválido/);
    expect(fetchWithTimeoutMock).not.toHaveBeenCalled();
  });

  it('T9 (E4): CPF sintético válido cadastra e envia só dígitos', async () => {
    const conn = await connected();
    fetchWithTimeoutMock.mockResolvedValueOnce(
      jsonResponse(200, { codigo_cliente_omie: 77001, status: 'OK' }),
    );

    const customer = await upsertOmieCustomer(ORG_ID, conn.id, {
      name: 'Pessoa Sintética',
      cnpjOrCpf: '123.456.789-09',
    });

    expect(customer.id).toBe('77001');
    const sentBody = JSON.parse(
      (fetchWithTimeoutMock.mock.calls[0][1] as { body: string }).body,
    );
    expect(sentBody.param[0].cnpj_cpf).toBe('12345678909');
  });

  it('T10 (E4): CNPJ válido formatado é aceito e enviado só com dígitos', async () => {
    const conn = await connected();
    fetchWithTimeoutMock.mockResolvedValueOnce(
      jsonResponse(200, { codigo_cliente_omie: 77002, status: 'OK' }),
    );

    const customer = await upsertOmieCustomer(ORG_ID, conn.id, {
      name: 'Industria Sintética LTDA',
      cnpjOrCpf: '20.540.912/0001-63',
    });

    expect(customer.cnpjOrCpf).toBe('20540912000163');
    const sentBody = JSON.parse(
      (fetchWithTimeoutMock.mock.calls[0][1] as { body: string }).body,
    );
    expect(sentBody.param[0].cnpj_cpf).toBe('20540912000163');
  });
});

describe('verdade de estado — corpo inválido e desconexão inexistente (auditoria 58 ELISA)', () => {
  it('connectOmie NÃO persiste credencial quando HTTP 200 vem com corpo não-JSON', async () => {
    fetchWithTimeoutMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.reject(new SyntaxError('Unexpected token <')),
    });
    await expect(
      connectOmie(ORG_ID, { appKey: 'valid-key', appSecret: 'valid-secret' }),
    ).rejects.toThrow(/corpo inválido/);
    expect(omieStore).toHaveLength(0);
  });

  it('testOmieConnection reporta falha (não sucesso) com corpo JSON não-objeto', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { clientes_encontrados: [] }));
    const conn = await connectOmie(ORG_ID, { appKey: 'valid-key', appSecret: 'valid-secret' });
    fetchWithTimeoutMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve(['inesperado']),
    });
    const result = await testOmieConnection(ORG_ID, conn.id);
    expect(result.success).toBe(false);
  });

  it('disconnectOmie de conexão inexistente/de outro tenant é 404, não sucesso', async () => {
    await expect(disconnectOmie(ORG_ID, 'nao-existe')).rejects.toThrow(/não encontrada/);
  });

  it('disconnectOmie remove a conexão do próprio tenant', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { clientes_encontrados: [] }));
    const conn = await connectOmie(ORG_ID, { appKey: 'valid-key', appSecret: 'valid-secret' });
    await disconnectOmie(ORG_ID, conn.id);
    expect(omieStore).toHaveLength(0);
  });
});


describe('IncluirCliente não-idempotente (58 ELISA, 3ª frente)', () => {
  it('falha de rede no cadastro NÃO retenta (cliente pode ter sido criado)', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { clientes_encontrados: [] }));
    const conn = await connectOmie(ORG_ID, { appKey: 'valid-key', appSecret: 'valid-secret' });
    fetchWithTimeoutMock.mockClear();
    fetchWithTimeoutMock.mockRejectedValue(new Error('fetch failed (ECONNRESET)'));
    await expect(
      upsertOmieCustomer(ORG_ID, conn.id, { name: 'Empresa Teste', cnpjOrCpf: '11222333000181' }),
    ).rejects.toThrow();
    expect(fetchWithTimeoutMock).toHaveBeenCalledTimes(1);
  });
});

describe('faultstring sanitizada (58 ELISA, 5ª frente)', () => {
  it('PII na mensagem do provedor é mascarada antes de ecoar ao operador', async () => {
    fetchWithTimeoutMock.mockResolvedValue(
      jsonResponse(200, {
        faultcode: '1',
        faultstring: 'Cliente 11.222.333/0001-81 (contato@empresa.com.br) ja cadastrado',
      }),
    );
    await expect(
      connectOmie(ORG_ID, { appKey: 'k', appSecret: 's' }),
    ).rejects.toThrow(/\[cnpj\].*\[email\]/);
  });
});

describe('validação de contato antes da rede (58 ELISA, 6ª frente)', () => {
  it('e-mail inválido é 400 sem chamada de rede', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { clientes_encontrados: [] }));
    const conn = await connectOmie(ORG_ID, { appKey: 'valid-key', appSecret: 'valid-secret' });
    fetchWithTimeoutMock.mockClear();
    await expect(
      upsertOmieCustomer(ORG_ID, conn.id, {
        name: 'Empresa Teste',
        cnpjOrCpf: '11222333000181',
        email: 'nao-e-email',
      }),
    ).rejects.toThrow(/E-mail inválido/);
    expect(fetchWithTimeoutMock).not.toHaveBeenCalled();
  });
});

describe('connectOmie idempotente por tenant+appKey (58 ELISA, 2027-01-01)', () => {
  it('repetir o connect com a mesma appKey não duplica e atualiza o segredo', async () => {
    fetchWithTimeoutMock.mockResolvedValue(jsonResponse(200, { clientes_encontrados: [] }));

    const first = await connectOmie(ORG_ID, {
      label: 'Omie matriz',
      appKey: 'valid-key-1234',
      appSecret: 'secret-antigo',
    });
    const second = await connectOmie(ORG_ID, {
      appKey: 'valid-key-1234',
      appSecret: 'secret-rotacionado',
    });

    expect(second.id).toBe(first.id);
    expect(second.label).toBe('Omie matriz');
    expect(omieStore).toHaveLength(1);
    expect(omieStore[0].appSecret).toBe('secret-rotacionado');
  });

  it('mesma appKey em outro tenant cria conexão separada (isolamento)', async () => {
    fetchWithTimeoutMock.mockResolvedValue(jsonResponse(200, { clientes_encontrados: [] }));

    const a = await connectOmie(ORG_ID, { appKey: 'valid-key-1234', appSecret: 's1' });
    const b = await connectOmie('org-outra', { appKey: 'valid-key-1234', appSecret: 's2' });

    expect(b.id).not.toBe(a.id);
    expect(omieStore).toHaveLength(2);
  });
});
