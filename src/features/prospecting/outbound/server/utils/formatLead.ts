import { isValidCnpjFormat, isValidEmailFormat, isValidPhoneFormat } from '../validators.js';

/** Cópia de PDF/planilha/página: NFKC dobra fullwidth/NBSP para ASCII e
 * zero-width/BOM/hífen suave saem — identidade/enum/e-mail em variante casam a
 * forma limpa; só-invisível vale como ausente. */
function cleanCopyText(value: unknown): string {
  return typeof value === 'string'
    ? value
        .normalize('NFKC')
        .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
}

/** Texto livre (roteiro): grafia preservada, só o invisível sai. */
function cleanCopyFreeText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[\u200b-\u200d\ufeff\u00ad]/g, '') : '';
}

/** Lista legada: itens limpos, só-invisível fora, duplicado em outra grafia uma vez só. */
function cleanCopyList(values: unknown, lower = false): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const cleaned = lower ? cleanCopyText(value).toLowerCase() : cleanCopyText(value);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

// Só valida um campo quando ele está sendo de fato alterado para um valor novo —
// nunca quando é reenviado sem mudança (o botão "Salvar" manda o lead inteiro de
// volta), senão um dado legado imperfeito de um lead antigo travaria qualquer
// edição futura nele, mesmo em campos que a pessoa nem tocou.
export function validateChangedLeadFields(
  incoming: {
    cnpj?: string;
    phone?: string;
    corporate_email?: string;
    decision_maker_email?: string;
  },
  current: {
    cnpj?: string;
    phone?: string;
    corporate_email?: string;
    decision_maker_email?: string;
  },
): string[] {
  const errors: string[] = [];
  // Comparação e validação na forma limpa: o mesmo valor copiado em variante
  // não é mudança (não trava legado imperfeito reenviado) e valor válido
  // copiado não é recusado; só-invisível vale como vazio, como '' já valia.
  const cleaned = (key: keyof typeof incoming) => cleanCopyText(incoming[key]);
  const changed = (key: keyof typeof incoming) =>
    incoming[key] !== undefined && cleaned(key) !== cleanCopyText(current[key]);

  if (changed('cnpj') && cleaned('cnpj') && !isValidCnpjFormat(cleaned('cnpj'))) {
    errors.push('CNPJ com formato ou dígito verificador inválido.');
  }
  if (changed('phone') && cleaned('phone') && !isValidPhoneFormat(cleaned('phone'))) {
    errors.push('Telefone precisa ter entre 10 e 13 dígitos.');
  }
  if (
    changed('corporate_email') &&
    cleaned('corporate_email') &&
    !isValidEmailFormat(cleaned('corporate_email'))
  ) {
    errors.push('E-mail corporativo com formato inválido.');
  }
  if (
    changed('decision_maker_email') &&
    cleaned('decision_maker_email') &&
    !isValidEmailFormat(cleaned('decision_maker_email'))
  ) {
    errors.push('E-mail do decisor com formato inválido.');
  }
  return errors;
}

// SQLite guarda tags/qsa/dossiê/e-mails/telefones como texto JSON. O client (LeadCard)
// espera arrays/objetos reais, então todo endpoint que devolve leads precisa passar por aqui.
export function formatLeadRow(leadObj: any, messages: any[] = []): any {
  const copies: any = {};
  let lastEngineUsed: string | null = null;
  messages.forEach((msgObj: any) => {
    const channel = cleanCopyText(msgObj.channel);
    if (channel) {
      copies[channel] = cleanCopyFreeText(msgObj.content);
    }
    const engineUsed = cleanCopyText(msgObj.engine_used);
    if (engineUsed) {
      lastEngineUsed = engineUsed;
    }
  });

  let tags: string[] = [];
  try {
    if (typeof leadObj.tags === 'string') {
      tags = JSON.parse(leadObj.tags);
    } else if (Array.isArray(leadObj.tags)) {
      tags = leadObj.tags;
    }
  } catch (_e: any) {
    tags = [];
  }

  let newsDossier = null;
  try {
    if (leadObj.news_dossier && typeof leadObj.news_dossier === 'string') {
      newsDossier = JSON.parse(leadObj.news_dossier);
    } else if (leadObj.news_dossier) {
      newsDossier = leadObj.news_dossier;
    }
  } catch (_e: any) {
    newsDossier = null;
  }

  let dmEmails: string[] = [];
  try {
    if (leadObj.decision_maker_emails) {
      dmEmails =
        typeof leadObj.decision_maker_emails === 'string'
          ? JSON.parse(leadObj.decision_maker_emails)
          : leadObj.decision_maker_emails;
    }
  } catch (_e: any) {
    dmEmails = [];
  }
  dmEmails = cleanCopyList(dmEmails, true);
  if (dmEmails.length === 0 && cleanCopyText(leadObj.decision_maker_email)) {
    dmEmails = [cleanCopyText(leadObj.decision_maker_email).toLowerCase()];
  }

  let dmPhones: string[] = [];
  try {
    if (leadObj.decision_maker_phones) {
      dmPhones =
        typeof leadObj.decision_maker_phones === 'string'
          ? JSON.parse(leadObj.decision_maker_phones)
          : leadObj.decision_maker_phones;
    }
  } catch (_e: any) {
    dmPhones = [];
  }
  dmPhones = cleanCopyList(dmPhones);
  if (dmPhones.length === 0 && cleanCopyText(leadObj.decision_maker_phone)) {
    dmPhones = [cleanCopyText(leadObj.decision_maker_phone)];
  }

  let qsa: any[] = [];
  try {
    if (leadObj.qsa && typeof leadObj.qsa === 'string') {
      qsa = JSON.parse(leadObj.qsa);
    } else if (Array.isArray(leadObj.qsa)) {
      qsa = leadObj.qsa;
    }
  } catch (_e: any) {
    qsa = [];
  }

  leadObj.tags = cleanCopyList(tags);
  leadObj.qsa = (Array.isArray(qsa) ? qsa : [])
    .map((socio: any) => {
      if (!socio || typeof socio !== 'object') return socio;
      const cleanedSocio = { ...socio };
      for (const key of ['nome_socio', 'qualificacao_socio']) {
        if (typeof cleanedSocio[key] === 'string') {
          cleanedSocio[key] = cleanCopyText(cleanedSocio[key]);
        }
      }
      return cleanedSocio;
    })
    .filter(
      (socio: any) =>
        !socio ||
        typeof socio !== 'object' ||
        Object.values(socio).some(
          (v: any) => cleanCopyText(v) !== '' || (v && typeof v !== 'string'),
        ),
    );
  // Identidade/contato do snapshot legado saem na forma limpa (só-invisível
  // vira vazio e cai nos padrões abaixo); registro gravado não é renomeado.
  for (const key of [
    'cnpj',
    'phone',
    'corporate_email',
    'decision_maker_name',
    'decision_maker_title',
    'decision_maker_email',
    'decision_maker_phone',
    'decision_maker_linkedin',
  ]) {
    if (typeof leadObj[key] === 'string') {
      leadObj[key] = cleanCopyText(leadObj[key]);
    }
  }
  leadObj.stage = cleanCopyText(leadObj.stage) || 'prospecto';
  leadObj.copies = copies;
  leadObj.engine_used = lastEngineUsed;
  leadObj.copies_generated = Object.values(copies).some(
    (c: any) => typeof c === 'string' && c.trim().length > 10,
  );
  leadObj.messages = messages;
  leadObj.news_dossier = newsDossier;
  const enrichedFlag =
    typeof leadObj.is_enriched === 'string'
      ? !['', '0', 'false', 'nao', 'não'].includes(cleanCopyText(leadObj.is_enriched).toLowerCase())
      : Boolean(leadObj.is_enriched);
  leadObj.is_enriched = Boolean(enrichedFlag || newsDossier);
  leadObj.decision_maker_emails = dmEmails;
  leadObj.decision_maker_phones = dmPhones;

  leadObj.decision_makers = leadObj.decision_maker_name
    ? [
        {
          name: leadObj.decision_maker_name,
          title: leadObj.decision_maker_title || 'Decisor',
          email: leadObj.decision_maker_email || dmEmails[0] || '',
          emails: dmEmails,
          phone: leadObj.decision_maker_phone || dmPhones[0] || leadObj.phone || '',
          phones: dmPhones,
          linkedin: leadObj.decision_maker_linkedin || '',
        },
      ]
    : [];

  return leadObj;
}

// Previsibilidade: um roteiro já marcado como 'sent' (efetivamente usado com o
// cliente) não é sobrescrito silenciosamente ao regenerar — precisa de force=true
// explícito. Quando sobrescreve, guarda a versão anterior em message_versions para
// nunca perder o que já foi enviado.
export async function upsertMessageWithVersioning(
  db: any,
  params: {
    msgId: string;
    campaignId: string;
    leadId: string;
    channel: string;
    content: string;
    engineUsed?: string;
    force?: boolean;
  },
): Promise<{ content: string; skipped: boolean }> {
  const { msgId, campaignId, leadId, force } = params;
  // Canal/engine em variante gravam na forma limpa; roteiro é texto livre
  // (grafia preservada, só invisível sai).
  const channel = cleanCopyText(params.channel);
  const content = cleanCopyFreeText(params.content);
  const engineUsed = cleanCopyText(params.engineUsed) || null;

  let existing: { content: string; status: string } | null = null;
  try {
    const existingRes = await db.exec(`SELECT content, status FROM messages WHERE id = ?`, [msgId]);
    if (existingRes.length > 0 && existingRes[0].values.length > 0) {
      existing = { content: existingRes[0].values[0][0], status: existingRes[0].values[0][1] };
    }
  } catch (_err: any) {
    existing = null;
  }

  // Status legado em variante ('ｓｅｎｔ') também é roteiro já enviado.
  if (existing && cleanCopyText(existing.status).toLowerCase() === 'sent' && !force) {
    return { content: existing.content, skipped: true };
  }

  if (
    existing?.content &&
    cleanCopyFreeText(existing.content).trim().length > 10 &&
    existing.content !== content
  ) {
    try {
      await db.run(
        `INSERT INTO message_versions (message_id, lead_id, channel, content, engine_used) VALUES (?, ?, ?, ?, ?)`,
        [msgId, leadId, channel, existing.content, null],
      );
    } catch (err: any) {
      console.error('Falha ao versionar mensagem anterior:', err);
    }
  }

  try {
    await db.run(
      `
      INSERT INTO messages (id, campaign_id, lead_id, channel, role, content, status, engine_used, created_at)
      VALUES (?, ?, ?, ?, 'assistant', ?, 'reviewed', ?, ?)
      ON CONFLICT(id) DO UPDATE SET content = excluded.content, status = 'reviewed', engine_used = excluded.engine_used
    `,
      [msgId, campaignId, leadId, channel, content, engineUsed, new Date().toISOString()],
    );
  } catch (_err: any) {
    await db.run(
      `UPDATE messages SET content = ?, status = 'reviewed', engine_used = ? WHERE id = ?`,
      [content, engineUsed, msgId],
    );
  }

  return { content, skipped: false };
}
