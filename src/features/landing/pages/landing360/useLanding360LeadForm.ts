import type React from 'react';
import { useState } from 'react';
import { type HeroVariant, trackLeadFormSubmitted } from '@/lib/analytics/conversionTelemetry';
import { SoundFX } from '@/lib/soundEffects';
import {
  LANDING_DEMO_CONSENT_PURPOSE,
  LANDING_DEMO_CONSENT_VERSION,
} from '@/shared/contracts/publicLead.constants';

// Extraído verbatim de ../Landing360.tsx (DEM-20261210-HOTSPOTS-MODULARIZACAO).
// Refatoração mecânica: JSX/estado movidos sem alteração de conteúdo, ordem ou props.
export function useLanding360LeadForm(abVariant: HeroVariant) {
  // --- FORMULÁRIO OBJETIVO DE CAPTURA DE LEAD ---
  // LGPD (validação Agente 21, 2026-11-13): consentimento NUNCA pré-marcado;
  // o texto exibido é o canônico gravado pelo servidor (publicLead.constants).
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

  const handleLeadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (leadLoading) return;
    setLeadError('');
    // LGPD: consentimento nunca pré-marcado — o envio exige a caixa marcada.
    if (!leadForm.consent) {
      setLeadError('É necessário concordar com o tratamento de dados (LGPD) para continuar.');
      return;
    }
    // WhatsApp é opcional (decisão LGPD confirmada): só valida formato se preenchido.
    if (leadForm.whatsapp.trim() !== '' && !isValidWhatsapp(leadForm.whatsapp)) {
      setLeadError('Informe um WhatsApp válido com DDD (ex: (11) 99999-9999).');
      return;
    }
    setLeadLoading(true);
    SoundFX.play('click');
    try {
      // Contrato real: POST /api/public/demo-leads (Agente 01, PR #216).
      // O servidor valida consent === true, consentTextVersion e purpose,
      // e ancora a prova em ConsentAuditRecord com IP hasheado e timestamp do servidor.
      // Qualquer falha é exibida de forma observável — nunca sucesso falso.
      const res = await fetch('/api/public/demo-leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nome: leadForm.nome,
          email: leadForm.email,
          whatsapp: leadForm.whatsapp.trim() === '' ? undefined : leadForm.whatsapp,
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
      } | null;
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
    handleLeadSubmit,
  };
}

export type UseLanding360LeadFormResult = ReturnType<typeof useLanding360LeadForm>;
