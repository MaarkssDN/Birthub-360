/**
 * Cálculos monetários puros compartilhados pelo repositório CRM360 e pelos sub-repositórios
 * extraídos na refatoração de hotspot (Onda 3, handoff 00→04): `PrismaCrmDocumentRepository`
 * (documentos comerciais) e `PrismaCrmDealItemsRepository` (produtos/itens de negócio).
 * Extraído de `PrismaCrm360Repository.ts` sem nenhuma mudança de comportamento.
 *
 * FIX-CRM-RECEITA-36 — artefato de cópia (planilha/PDF/página/IA fora da rota) traz
 * quantidade/preço/desconto/imposto textuais em largura total ou com zero-width: sem
 * limpeza, `Number('２')` é NaN e o total do item/documento nascia NaN sem erro explícito
 * (persistia ou quebrava a jusante). NFKC dobra fullwidth/NBSP para ASCII, zero-width/BOM/
 * hífen suave saem e vírgula decimal pt-BR casa o valor; só-invisível/inválido falha
 * explícito — nunca default inventado nem total NaN silencioso.
 */

export type MoneyNumberInput = number | string;

function cleanMoneyNumber(value: unknown, field: string): number {
  if (typeof value === 'number') {
    if (Number.isFinite(value)) return value;
    throw new Error(`${field} inválido para cálculo monetário.`);
  }
  if (typeof value === 'string') {
    const clean = value
      .normalize('NFKC')
      .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
      .replace(/\s/g, '');
    // pt-BR: ponto de milhar e vírgula decimal; sem vírgula, ponto é decimal.
    const normalized = clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean;
    const parsed = normalized ? Number(normalized) : Number.NaN;
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new Error(`${field} inválido para cálculo monetário.`);
}

export function roundMoney(value: MoneyNumberInput): number {
  const numeric = cleanMoneyNumber(value, 'value');
  return Math.round((numeric + Number.EPSILON) * 100) / 100;
}

export interface CalculableItem {
  quantity: MoneyNumberInput;
  unitPrice: MoneyNumberInput;
  discountPercent: MoneyNumberInput;
  taxPercent: MoneyNumberInput;
}

export function calculateItem<T extends CalculableItem>(input: T) {
  const quantity = cleanMoneyNumber(input.quantity, 'quantity');
  const unitPrice = cleanMoneyNumber(input.unitPrice, 'unitPrice');
  const discountPercent = cleanMoneyNumber(input.discountPercent, 'discountPercent');
  const taxPercent = cleanMoneyNumber(input.taxPercent, 'taxPercent');
  const discounted = quantity * unitPrice * (1 - discountPercent / 100);
  return {
    ...input,
    quantity,
    unitPrice,
    discountPercent,
    taxPercent,
    total: roundMoney(discounted * (1 + taxPercent / 100)),
  };
}

export function computeDocumentTotals(lineItems: CalculableItem[]) {
  const items = lineItems.map((item) => ({
    quantity: cleanMoneyNumber(item.quantity, 'quantity'),
    unitPrice: cleanMoneyNumber(item.unitPrice, 'unitPrice'),
    discountPercent: cleanMoneyNumber(item.discountPercent, 'discountPercent'),
    taxPercent: cleanMoneyNumber(item.taxPercent, 'taxPercent'),
  }));
  const subtotal = roundMoney(items.reduce((acc, i) => acc + i.quantity * i.unitPrice, 0));
  const discount = roundMoney(
    items.reduce((acc, i) => acc + i.quantity * i.unitPrice * (i.discountPercent / 100), 0),
  );
  const tax = roundMoney(
    items.reduce(
      (acc, i) =>
        acc +
        (i.quantity * i.unitPrice - i.quantity * i.unitPrice * (i.discountPercent / 100)) *
          (i.taxPercent / 100),
      0,
    ),
  );
  const total = roundMoney(subtotal - discount + tax);
  return { subtotal, discount, tax, total };
}
