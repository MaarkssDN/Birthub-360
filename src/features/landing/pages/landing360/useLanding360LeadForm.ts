import type React from 'react';
import { useState } from 'react';
import { type HeroVariant, trackLeadFormSubmitted } from '@/lib/analytics/conversionTelemetry';
import { SoundFX } from '@/lib/soundEffects';
import {
  LANDING_DEMO_CONSENT_PURPOSE,
  LANDING_DEMO_CONSENT_VERSION,
} from '@/shared/contracts/publicLead.constants';

export interface LeadFormFieldErrors {
  nome?: string;
  email?: string;
  whatsapp?: string;
  consent?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function useLanding360LeadForm(abVariant: HeroVariant) {
  // LGPD: consentimento nunca pré-marcado; o texto exibido é o canônico gravado pelo servidor.
  const [leadForm, setLeadForm] = useState({
    nome: '',
    email: '',
    whatsapp: '',
    equipe: '6 a 15',
    consent: false,
    website: '',
  });
  const [leadLoading, setLeadLoading] = useState(false);
  const [leadSubmitted, setLeadSubmitted] = useState(false);
  const [leadError, setLeadError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<LeadFormFieldErrors>({});

  // Validação mínima de WhatsApp BR: DDI opcional + DDD + número (10–13 dígitos no total).
  const isValidWhatsapp = (raw: string): boolean => {
    const digits = raw.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 13;
  };

  const leadSubmitErrorMessage = (code?: string): string => {
    if (code === 'invalid_payload') {
      return 'Verifique os dados informados e tente novamente.';
    }
    if (code === 'rate_limited') {
      return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.';
    }
    if (code === 'unavailable') {
      return 'Canal de contato temporariamente indisponível. Tente novamente mais tarde.';
    }
    return 'Não foi possível enviar sua solicitação agora. Tente novamente em instantes.';
  };

  const clearFieldError = (field: keyof LeadFormFieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleLeadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (leadLoading) return;
    setLeadError('');

    const nextFieldErrors: LeadFormFieldErrors = {};

    if (leadForm.nome.trim().length < 2) {
      nextFieldErrors.nome = 'Informe seu nome completo (mínimo de 2 caracteres).';
    }

    if (!EMAIL_RE.test(leadForm.email.trim())) {
      nextFieldErrors.email = 'Informe um e-mail corporativo válido.';
    }

    // WhatsApp é opcional (coleta mínima LGPD): só valida formato se preenchido.
    if (leadForm.whatsapp.trim() !== '' && !isValidWhatsapp(leadForm.whatsapp)) {
      nextFieldErrors.whatsapp = 'Informe um WhatsApp válido com DDD (ex: (11) 99999-9999).';
    }

    // LGPD: consentimento nunca pré-marcado — o envio exige a caixa marcada.
    if (!leadForm.consent) {
      nextFieldErrors.consent =
        'É necessário concordar com o tratamento de dados (LGPD) para continuar.';
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      const firstMsg =
        nextFieldErrors.consent ||
        nextFieldErrors.whatsapp ||
        nextFieldErrors.nome ||
        nextFieldErrors.email ||
        'Verifique os campos destacados.';
      setLeadError(firstMsg);
      return;
    }

    setFieldErrors({});
    setLeadLoading(true);
    SoundFX.play('click');
    try {
      const res = await fetch('/api/public/demo-leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nome: leadForm.nome.trim(),
          email: leadForm.email.trim(),
          whatsapp: leadForm.whatsapp.trim() === '' ? undefined : leadForm.whatsapp.trim(),
          equipe: leadForm.equipe,
          consent: true,
          consentTextVersion: LANDING_DEMO_CONSENT_VERSION,
          purpose: LANDING_DEMO_CONSENT_PURPOSE,
          website: leadForm.website || undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        success?: boolean;
        error?: string;
        fields?: Record<string, string>;
      } | null;
      if (!res.ok || data?.ok === false || data?.success === false) {
        if (data?.fields) {
          const serverFields: LeadFormFieldErrors = {};
          if (data.fields.nome) serverFields.nome = 'Informe seu nome completo.';
          if (data.fields.email) serverFields.email = 'Informe um e-mail válido.';
          if (data.fields.whatsapp)
            serverFields.whatsapp = 'Informe um WhatsApp válido com DDD (ex: (11) 99999-9999).';
          if (data.fields.consent)
            serverFields.consent =
              'É necessário concordar com o tratamento de dados (LGPD) para continuar.';
          setFieldErrors(serverFields);
        }
      // Verdade de estado: sucesso só com confirmação explícita do servidor
      // (contrato real: 202 { ok: true }). Um 2xx com corpo vazio/ambíguo
      // (proxy, HTML, JSON inesperado) NÃO é solicitação recebida.
      if (!res.ok || (data?.ok !== true && data?.success !== true)) {
        setLeadError(leadSubmitErrorMessage(data?.error));
        return;
      }
      setLeadSubmitted(true);
      trackLeadFormSubmitted(abVariant, {
        teamSize: leadForm.equipe,
        source: 'landing_form_objective',
      });
    } catch {
      setLeadError('Falha de conexão. Verifique sua internet e tente novamente.');
    } finally {
      setLeadLoading(false);
    }
  };

  return {
    leadForm,
    setLeadForm,
    leadLoading,
    leadSubmitted,
    setLeadSubmitted,
    leadError,
    fieldErrors,
    clearFieldError,
    handleLeadSubmit,
  };
}

export type UseLanding360LeadFormResult = ReturnType<typeof useLanding360LeadForm>;
