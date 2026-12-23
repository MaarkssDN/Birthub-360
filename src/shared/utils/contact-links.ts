function phoneDigits(value?: string | null): string {
  return value?.replace(/\D/g, '').replace(/^00/, '') || '';
}

function internationalPhoneDigits(value?: string | null): string {
  const digits = phoneDigits(value);
  if (!digits) return '';

  if (value?.trim().startsWith('+')) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export function getTelephoneLink(value?: string | null): string {
  const digits = internationalPhoneDigits(value);
  return digits.length >= 10 && digits.length <= 15 ? `tel:+${digits}` : '';
}

export function getWhatsAppLink(value?: string | null, options?: { text?: string }): string {
  const digits = internationalPhoneDigits(value);
  if (digits.length < 10 || digits.length > 15) return '';
  const text = options?.text ? `?text=${encodeURIComponent(options.text)}` : '';
  return `https://wa.me/${digits}${text}`;
}

export function validContactEmails(values?: Array<string | null | undefined> | null): string[] {
  return Array.from(
    new Set(
      (values || [])
        .map((email) => email?.trim().toLowerCase() || '')
        .filter((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)),
    ),
  );
}

export function getEmailLink(
  value?: string | null,
  options?: { subject?: string; body?: string },
): string {
  const [email] = validContactEmails([value]);
  if (value?.trim() && !email) return '';

  const params = new URLSearchParams();
  if (options?.subject) params.set('subject', options.subject);
  if (options?.body) params.set('body', options.body);
  const query = params.toString();
  return `mailto:${email || ''}${query ? `?${query}` : ''}`;
}

export function validContactPhones(values?: Array<string | null | undefined> | null): string[] {
  return Array.from(
    new Set(
      (values || [])
        .map((phone) => phone?.trim() || '')
        .filter((phone) => !!getTelephoneLink(phone)),
    ),
  );
}
