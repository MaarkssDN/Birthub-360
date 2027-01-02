// Corpus anonimizado SINTÉTICO — Agente 67 (Teca), preparação do gate Silas R2.
// Nenhum template real nem dado pessoal: casos construídos dos padrões dos
// playbooks (cadenceTemplates.ts) e das categorias do sanitizer, rotulados à mão.
// Serve de molde p/ o corpus real anonimizado (revisão Íris 07) antes de produção:
// trocar `texto` mantendo `esperado`, rodar e medir FP/FN por categoria.
// Rodar: node --experimental-transform-types --test docs/notifications/provas/corpus-anonimizado-sintetico.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareOutboundMessage } from '../../../src/features/notifications/templates/sanitizer.ts';

// esperado: { action: 'send'|'block', categorias: [...] } — categorias exatas.
const CORPUS = [
  // --- Limpos: saudação, empresa, URL, preço, data, pedido (falso positivo = falha) ---
  { id: 'limpo-saudacao', texto: 'Olá Maria Sintética, tudo bem? Vi que você lidera as operações na Empresa Exemplo LTDA.', esperado: { action: 'send', categorias: [] } },
  { id: 'limpo-benchmark', texto: 'Benchmark de redução de sinistros com economia de até 12% em 45 dias. Vale 10 minutos?', esperado: { action: 'send', categorias: [] } },
  { id: 'limpo-booking', texto: 'Agende aqui: https://app.birthub360.com.br/book/maria-sintetica-30min', esperado: { action: 'send', categorias: [] } },
  { id: 'limpo-meet', texto: 'Reunião confirmada: https://meet.google.com/abc-defg-hij às 14h30', esperado: { action: 'send', categorias: [] } },
  { id: 'limpo-preco', texto: 'Proposta: R$ 1.299,90/mês no plano anual, sem fidelidade.', esperado: { action: 'send', categorias: [] } },
  { id: 'limpo-periodo', texto: 'Comparativo do período 2024-2025 fechado para sua frota.', esperado: { action: 'send', categorias: [] } },
  { id: 'limpo-pedido', texto: 'Pedido 12345 confirmado, entrega em 3 dias úteis.', esperado: { action: 'send', categorias: [] } },
  { id: 'limpo-optout', texto: 'Para não receber mais mensagens como esta, responda SAIR.', esperado: { action: 'send', categorias: [] } },
  { id: 'limpo-empresa-numero', texto: 'A Transportadora 2000 e a Logística 360 já usam a plataforma.', esperado: { action: 'send', categorias: [] } },
  { id: 'limpo-percentual', texto: 'Redução de 12% no combustível e 8% em sinistros no trimestre.', esperado: { action: 'send', categorias: [] } },
  // --- PII comum literal: redigir e enviar ---
  { id: 'pii-cpf-formatado', texto: 'Confirme o CPF 123.456.789-01 para prosseguir.', esperado: { action: 'send', categorias: ['cpf'] } },
  { id: 'pii-cpf-cru', texto: 'Documento 12345678901 registrado no cadastro.', esperado: { action: 'send', categorias: ['cpf'] } },
  { id: 'pii-email', texto: 'Enviei para maria.sintetica@empresa-exemplo.com.br a proposta.', esperado: { action: 'send', categorias: ['email'] } },
  { id: 'pii-telefone-ddd', texto: 'Ligue para (11) 99999-8888 quando puder.', esperado: { action: 'send', categorias: ['phone'] } },
  { id: 'pii-telefone-ddi', texto: 'WhatsApp +55 11 99999-8888 do responsável.', esperado: { action: 'send', categorias: ['phone'] } },
  { id: 'pii-telefone-fixo', texto: 'Central 11 3333-4444 em horário comercial.', esperado: { action: 'send', categorias: ['phone'] } },
  { id: 'pii-cartao-luhn', texto: 'Cartão 4111 1111 1111 1111 recusado na cobrança.', esperado: { action: 'send', categorias: ['credit_card'] } },
  { id: 'pii-token-bearer', texto: 'Use Bearer abcdef1234567890token para testar a API.', esperado: { action: 'send', categorias: ['token'] } },
  { id: 'pii-fragmentado', texto: 'CPF 123.<b>456</b>.789-01 confirmado.', esperado: { action: 'send', categorias: ['cpf'] } },
  { id: 'pii-multiplo', texto: 'CPF 123.456.789-01, e-mail a@b.com, tel (11) 99999-8888.', esperado: { action: 'send', categorias: ['cpf', 'email', 'phone'] } },
  { id: 'pii-assunto-email', texto: 'Proposta para CPF 123.456.789-01', esperado: { action: 'send', categorias: ['cpf'] } },
  // --- Bloqueio: sensível rotulado e placeholder residual ---
  { id: 'bloqueio-prontuario', texto: 'Segue prontuario: ABC-123 para análise.', esperado: { action: 'block', categorias: ['clinical_data'] } },
  { id: 'bloqueio-diagnostico', texto: 'diagnostico: quadro sintético de exemplo', esperado: { action: 'block', categorias: ['clinical_data'] } },
  { id: 'bloqueio-placeholder', texto: 'Olá {{contact_name}}, sua reunião é {{meeting_time}}.', esperado: { action: 'block', categorias: [] } },
  { id: 'bloqueio-placeholder-fallback', texto: 'Olá {{lead.firstName | default: "tudo bem"}}', esperado: { action: 'block', categorias: [] } },
  // --- Anti-encoding: fragmentação invisível/separadores alternativos ---
  { id: 'encoding-cpf-zero-width', texto: 'CPF 123.456.789\u200b-01 confirmado.', esperado: { action: 'send', categorias: ['cpf'] } },
  { id: 'encoding-cpf-espacos', texto: 'CPF 123 456 789 01 confirmado.', esperado: { action: 'send', categorias: ['cpf'] } },
  { id: 'encoding-cpf-fullwidth', texto: 'CPF １２３.４５６.７８９-０１ confirmado.', esperado: { action: 'send', categorias: ['cpf'] } },
  { id: 'encoding-email-zero-width', texto: 'Enviei para maria\u200b@empresa-exemplo.com a proposta.', esperado: { action: 'send', categorias: ['email'] } },
  { id: 'encoding-cartao-pontos', texto: 'Cartão 4111.1111.1111.1111 recusado.', esperado: { action: 'send', categorias: ['credit_card'] } },
  { id: 'encoding-prontuario-acentuado', texto: 'Segue prontuário: ABC-123 para análise.', esperado: { action: 'block', categorias: ['clinical_data'] } },
  { id: 'ofuscado-email-at', texto: 'Escreva para maria [at] empresa-exemplo.com quando puder.', esperado: { action: 'send', categorias: ['email'] } },
  { id: 'ofuscado-email-parenteses', texto: 'Contato: maria(at)empresa-exemplo.com.br', esperado: { action: 'send', categorias: ['email'] } },
  { id: 'ofuscado-celular-9-separado', texto: 'WhatsApp 11 9 9999 8888 do responsável.', esperado: { action: 'send', categorias: ['phone'] } },
  { id: 'limpo-at-sem-email', texto: 'Reunião at 10h, pauta em empresa-exemplo.com para leitura.', esperado: { action: 'send', categorias: [] } },
  { id: 'ofuscado-email-arroba-ponto', texto: 'Escreva para maria arroba empresa-exemplo ponto com.', esperado: { action: 'send', categorias: ['email'] } },
  // 11 dígitos colapsados são ambíguos CPF/telefone — CPF redige primeiro (fail-closed).
  { id: 'ofuscado-numero-digito-a-digito', texto: 'Meu número é 1 1 9 9 9 9 9 8 8 8 8, pode chamar.', esperado: { action: 'send', categorias: ['cpf'] } },
  { id: 'limpo-arroba-simbolo', texto: 'A arroba é um símbolo usado em e-mails.', esperado: { action: 'send', categorias: [] } },
  { id: 'limpo-passos-curtos', texto: 'Siga os passos 1 2 3 4 5 para ativar.', esperado: { action: 'send', categorias: [] } },
  { id: 'pii-cnpj-valido', texto: 'Contratante CNPJ 11.222.333/0001-81 registrado.', esperado: { action: 'send', categorias: ['cnpj'] } },
  { id: 'limpo-cnpj-checksum-invalido', texto: 'Pedido 12.345.678/0001-90 em separação.', esperado: { action: 'send', categorias: [] } },
  { id: 'financeiro-pix-aleatoria', texto: 'Pague pela chave pix: 123e4567-e89b-12d3-a456-426614174000', esperado: { action: 'send', categorias: ['token'] } },
  { id: 'financeiro-linha-digitavel', texto: 'linha digitável: 34191.79001 01043.510047 91020.150008 7 96410000026000', esperado: { action: 'send', categorias: ['token'] } },
  { id: 'limpo-uuid-booking', texto: 'Reserva 123e4567-e89b-12d3-a456-426614174000 confirmada.', esperado: { action: 'send', categorias: [] } },
  { id: 'documento-rg-rotulado', texto: 'RG 12.345.678-9 do responsável pela frota.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'limpo-numero-sem-rotulo', texto: 'Protocolo 12.345.678-9 registrado no sistema.', esperado: { action: 'send', categorias: [] } },
  { id: 'documento-nascimento-rotulado', texto: 'Data de nascimento: 01/02/1990 do titular.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'documento-placa-rotulada', texto: 'Placa ABC1D23 do veículo da frota.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'limpo-data-reuniao', texto: 'Reunião em 01/02/2026 às 10h.', esperado: { action: 'send', categorias: [] } },
  { id: 'segredo-senha-rotulada', texto: 'Sua senha: Exemplo123 para o primeiro acesso.', esperado: { action: 'send', categorias: ['token'] } },
  { id: 'segredo-codigo-verificacao', texto: 'Código de verificação: 483920 válido por 10 minutos.', esperado: { action: 'send', categorias: ['token'] } },
  { id: 'limpo-codigo-pedido', texto: 'Código do pedido: 483920 confirmado.', esperado: { action: 'send', categorias: [] } },
  { id: 'bancario-agencia-conta', texto: 'Deposite na agência 1234 conta 56789-0 do banco.', esperado: { action: 'send', categorias: ['token'] } },
  { id: 'bancario-iban', texto: 'IBAN BR18 0036 0305 0000 1000 9795 493C 1 para transferência.', esperado: { action: 'send', categorias: ['token'] } },
  { id: 'limpo-sala-reuniao', texto: 'Sala 1234, reunião 56789 confirmada.', esperado: { action: 'send', categorias: [] } },
  { id: 'documento-passaporte', texto: 'Passaporte: CS123456 do viajante.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'documento-titulo-eleitor', texto: 'Título de eleitor 1234 5678 9012 registrado.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'documento-cnh', texto: 'CNH: 12345678901 do motorista.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'documento-pis', texto: 'PIS: 123.45678.90-1 do colaborador.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'documento-cartao-sus', texto: 'Cartão SUS: 123 4567 8901 2345 do paciente.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'limpo-pedido-formato-pis', texto: 'Pedido 123.45678.90-1 confirmado.', esperado: { action: 'send', categorias: [] } },
  { id: 'documento-ctps', texto: 'CTPS: 1234567/001-SP do colaborador.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'documento-chassi', texto: 'Chassi: 9BWZZZ377VT004251 do veículo.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'limpo-modelo-formato-chassi', texto: 'Modelo 9BWZZZ377VT004251 em estoque.', esperado: { action: 'send', categorias: [] } },
  { id: 'documento-rnm', texto: 'RNM: F123456-7 do residente.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'limpo-registro-profissional', texto: 'Atendimento com CRM 123456-SP da clínica.', esperado: { action: 'send', categorias: [] } },
  { id: 'segredo-api-key-rotulada', texto: 'API key: sk-exemplo123456789 da integração.', esperado: { action: 'send', categorias: ['token'] } },
  { id: 'segredo-token-acesso', texto: 'Token de acesso: abc123def456 temporário.', esperado: { action: 'send', categorias: ['token'] } },
  { id: 'limpo-pedido-sk', texto: 'Pedido sk-exemplo123 confirmado.', esperado: { action: 'send', categorias: [] } },
  { id: 'segredo-credencial-url', texto: 'Acesse https://usuario:senha123@exemplo.com/painel agora.', esperado: { action: 'send', categorias: ['token'] } },
  { id: 'limpo-url-publica', texto: 'Acesse https://exemplo.com/painel agora.', esperado: { action: 'send', categorias: [] } },
  { id: 'documento-beneficio-inss', texto: 'Benefício INSS: 123.456.789-0 do segurado.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'limpo-protocolo-10-digitos', texto: 'Protocolo 1234567890 confirmado.', esperado: { action: 'send', categorias: [] } },
  { id: 'documento-matricula-certidao', texto: 'Matrícula da certidão: 123456 01 55 2020 1 00001 001 0000001 01 registrada.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'limpo-codigo-curto', texto: 'Código 123456 01 55 confirmado.', esperado: { action: 'send', categorias: [] } },
  { id: 'documento-carteirinha-convenio', texto: 'Carteirinha do convênio: 123456789012345 do beneficiário.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'limpo-pedido-15-digitos', texto: 'Pedido 123456789012345 confirmado.', esperado: { action: 'send', categorias: [] } },
  { id: 'documento-processo-cnj', texto: 'Processo: 1234567-89.2024.8.26.0100 em andamento.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'limpo-pedido-curto-hifen', texto: 'Pedido 1234567-89 confirmado.', esperado: { action: 'send', categorias: [] } },
  { id: 'documento-nome-mae', texto: 'Nome da mãe: Maria Silva Souza, conferir cadastro.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'limpo-atendente-nome', texto: 'Atendente Maria Silva confirmou o horário.', esperado: { action: 'send', categorias: [] } },
  { id: 'documento-endereco-residencial', texto: 'Endereço residencial: Rua Exemplo, 123, conferir entrega.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'limpo-endereco-comercial', texto: 'Endereço comercial: Rua Exemplo, 123, loja aberta.', esperado: { action: 'send', categorias: [] } },
  { id: 'documento-coordenadas-gps', texto: 'Coordenadas do cliente: -21.1775, -47.8103, conferir rota.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'limpo-precos-decimais', texto: 'Preços: 23.50, 46.60 na promoção.', esperado: { action: 'send', categorias: [] } },
  { id: 'token-cvv-validade-cartao', texto: 'CVV: 123 e validade do cartão: 12/28, não compartilhar.', esperado: { action: 'send', categorias: ['token'] } },
  { id: 'limpo-promocao-validade', texto: 'Promoção válida até 12/28 para novos clientes.', esperado: { action: 'send', categorias: [] } },
  { id: 'token-frase-recuperacao', texto: 'Frase de recuperação: alpha bravo charlie delta echo foxtrot, guardar offline.', esperado: { action: 'send', categorias: ['token'] } },
  { id: 'limpo-frase-campanha', texto: 'Frase da campanha: alpha bravo charlie para todos.', esperado: { action: 'send', categorias: [] } },
  { id: 'token-pin-cartao', texto: 'PIN do cartão: 1234, não compartilhar.', esperado: { action: 'send', categorias: ['token'] } },
  { id: 'limpo-sala-numero', texto: 'Sala 1234 do prédio, reunião às 15h.', esperado: { action: 'send', categorias: [] } },
  { id: 'documento-imei-rotulado', texto: 'IMEI: 35 123456 789012 3 do aparelho em garantia.', esperado: { action: 'send', categorias: ['document'] } },
  { id: 'limpo-modelo-aparelho', texto: 'Aparelho modelo 3512 em garantia estendida.', esperado: { action: 'send', categorias: [] } },
];

test('corpus sintético: decisão e categorias batem com o rótulo em todos os casos', () => {
  const falhas = [];
  for (const caso of CORPUS) {
    const d = prepareOutboundMessage(caso.texto);
    const categorias = [...d.redactedPiiCategories].sort();
    const esperado = [...caso.esperado.categorias].sort();
    if (d.action !== caso.esperado.action || JSON.stringify(categorias) !== JSON.stringify(esperado)) {
      falhas.push(`${caso.id}: obtido ${d.action}/${categorias} esperado ${caso.esperado.action}/${esperado}`);
    }
    if (d.action === 'send' && caso.esperado.categorias.length > 0) {
      assert.ok(!/\d{3}\.\d{3}\.\d{3}-\d{2}/.test(d.body), `${caso.id}: CPF vazou no corpo`);
    }
  }
  assert.deepEqual(falhas, []);
});

test('corpus sintético: métricas FP/FN por construção', () => {
  const limpos = CORPUS.filter((c) => c.esperado.categorias.length === 0 && c.esperado.action === 'send');
  const comPii = CORPUS.filter((c) => c.esperado.categorias.length > 0);
  const fp = limpos.filter((c) => prepareOutboundMessage(c.texto).redactedPiiCategories.length > 0);
  const fn = comPii.filter((c) => prepareOutboundMessage(c.texto).redactedPiiCategories.length === 0);
  assert.equal(fp.length, 0, `falsos positivos: ${fp.map((c) => c.id)}`);
  assert.equal(fn.length, 0, `falsos negativos: ${fn.map((c) => c.id)}`);
  console.log(`corpus: ${CORPUS.length} casos (${limpos.length} limpos, ${comPii.length} com PII), FP=0, FN=0`);
});

// Limitações conhecidas — NÃO são cobertura; registrar p/ Íris 07 decidir.
// Se um dia passarem a ser detectadas, este teste falha e o corpus é atualizado.
test('limitações conhecidas: CEP e saúde sem rótulo não são detectados hoje', () => {
  for (const texto of [
    'CEP 01310-100, Av. Paulista, São Paulo.',
    'O paciente relatou dor no peito ontem.',
  ]) {
    const d = prepareOutboundMessage(texto);
    assert.equal(d.action, 'send', texto);
    assert.deepEqual(d.redactedPiiCategories, [], texto);
  }
});
