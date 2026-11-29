---
name: birthhub-auth-onboarding
description: Padrões de UX para autenticação (login, registro, sessão, passkeys) e onboarding/first-run do Birth Hub 360°, incluindo WCAG 2.2 AA (Accessible Authentication 3.3.8, Redundant Entry 3.3.7) e particularidades do app Android/Capacitor. Use ao criar ou revisar telas de login, cadastro, recuperação de senha, verificação, welcome, tour ou checklist de ativação.
---

# Auth & Onboarding — Birth Hub 360°

Superfícies existentes: `WelcomeScreen.tsx` (portal pré-login — composição centralizada é
exceção justificada, Piloto 001), telas de login/registro, `onboarding/v2` (V2 preservado,
reconciliar com tokens Aurora — ver skill `aurora-glass-system`).

## Autenticação — WCAG 2.2 AA (critérios novos, não negociáveis)

- **3.3.8 Accessible Authentication**: nenhum passo pode exigir teste de função cognitiva
  (memória de senha, puzzle, transcrição) sem alternativa. Na prática:
  - **Nunca bloquear paste/autofill** em campos de senha/OTP (`onpaste`, `autocomplete` correto:
    `username`, `current-password`, `new-password`, `one-time-code`).
  - Suporte a password managers é mecanismo de auxílio exigido — não "enganar" o browser nem
    submeter via JS artificial.
  - Preferir **passkeys/WebAuthn** como alternativa: `autocomplete="username"` + conditional
    mediation (autofill) tem maior sucesso que botão dedicado; criar passkey só após auth forte,
    `excludeCredentials`, notificar por e-mail após criação.
  - **CAPTCHA cognitivo proibido** como única opção — usar score-based/invisible ou alternativa
    (contato humano, passkey).
  - OTP: input único, auto-submit ao completar, paste-friendly, reenvio fácil.
- **3.3.7 Redundant Entry**: dado já informado é autopreenchido/selecionável — nunca pedir
  e-mail/senha duas vezes.
- **Enumeração**: erro genérico "e-mail ou senha incorretos" para ambos os campos; rate limit
  com mensagem honesta; não revelar se a conta existe.
- **Sucesso de login deve parecer navegação** (pushState/remoção do form) para password managers
  gravarem a credencial.
- MFA: preferir passkey como segundo fator; lembrar dispositivo com TTL explícito e opt-out;
  exigir MFA no login, não no cadastro; sempre caminho de recuperação.

## Formulários de auth — checklist

- `type="password"` + toggle "mostrar senha" + link "esqueci a senha" sempre visíveis.
- Botão submit desabilita **após** o clique (evita double-submit), nunca enquanto aguarda input.
- Erros: resumo no topo + foco no primeiro erro + inline por campo com `aria-invalid` +
  `aria-describedby`; mensagem diz **como corrigir**, não só o que falhou; nunca só cor vermelha.
- Validação inline no blur/onleave (não por keystroke); mostrar requisitos atendidos
  (positive validation).
- `autocomplete` correto por contexto (login ≠ registro ≠ troca de senha).

## Onboarding / first-run

- **Aha moment primeiro**: mapear de trás para frente a partir do evento de ativação (primeira
  ação que prova valor). Uma critical path mínima até first value; o resto atrás de progressive
  disclosure.
- **Checklist de ativação**: 3–6 itens, começar pelo mais rápido/alto valor, auto-marcar o já
  feito, começar com step já completo ("conta criada"), persistente mas não intrusivo.
  Checklist de 15 itens que some para sempre não funciona.
- **Empty states são oportunidade**: conteúdo de exemplo + preview + CTA claro — nunca tela em
  branco com "Comece aqui" genérico. Usar `EmptyState` do design system.
- **Celebrar micro-wins**: checkmark/animação sutil a cada micro-tarefa concluída.
- Product tours: ≤3–5 passos, puláveis, contagem visível, texto fora de vídeo; perguntar o que o
  usuário quer alcançar antes do tour.
- Onboarding usa o nível de motion **Comercial** (cinematográfico) — é uma das 4 superfícies
  autorizadas; o app autenticado permanece Operacional.

## Capacitor/Android

- Magic links e deep links devem funcionar no app (não só browser).
- Teclado virtual não pode cobrir campo focado (scroll-into-view); `inputmode` correto
  (`email`, `numeric`, `tel`).
- Autenticação biométrica do dispositivo é candidato natural a passkey local.
- Safe-area em telas cheias (notch); touch targets ≥44px.

## Anti-padrões

- Pedir confirmação digitando e-mail/senha novamente.
- CAPTCHA puzzle como única barreira.
- Erro que revela qual campo falhou (enumeração) ou mensagem sem ação corretiva.
- Tour longo não-pulável bloqueando a primeira tarefa real.
- Empty state genérico sem exemplo do que o módulo faz.

## Checklist de saída

- [ ] Nenhum campo de auth bloqueia paste/autofill; `autocomplete` correto em todos.
- [ ] Alternativa sem teste cognitivo existe (passkey/SSO/magic link) ou está no roadmap.
- [ ] Erros genéricos contra enumeração; mensagens com correção sugerida.
- [ ] Estados loading/erro/sucesso definidos; submit não faz double-submit.
- [ ] Onboarding tem critical path ≤ first value e checklist ≤6 itens.
- [ ] Motion no nível Comercial apenas nas superfícies de auth/onboarding.
- [ ] Teclado-only completa login/registro/recuperação; axe-core 0 serious/critical.
