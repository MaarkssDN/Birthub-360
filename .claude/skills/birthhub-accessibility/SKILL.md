---
name: birthhub-accessibility
description: Auditoria de acessibilidade baseada em WCAG 2.2 AA para React/Next.js.
---

REGRAS DO BIRTH HUB 360°:
- Autoridade visual: hierarquia Genesis — deliberações D1–D12 > `identidade-visual/v2/FONTE-DE-VERDADE.md` > manuais de `identidade-visual/` > `identidade-visual/brand-system/` > `DESIGN.md` > skills/instruções. `docs/design/BIRTHHUB-360-DESIGN-LANGUAGE.md` é referência histórica, não autoridade. Tokens em execução: `src/styles/globals.css`.
- Preserve a identidade existente quando o pedido for refinamento.
- Não invente dados, funcionalidades ou estados.
- Não faça refatorações não relacionadas.
- Não introduza efeitos apenas por tendência.
- Considere desktop, mobile, light mode e dark mode quando aplicável.
- Considere acessibilidade e reduced motion.
- Valide a interface renderizada, não apenas o código.

# Birth Hub 360° Accessibility

Audite como referência WCAG 2.2 AA:
HTML semântico, nomes acessíveis, labels, teclado, foco visível, contraste, mensagens de erro, ARIA, dialogs, menus, tabelas e formulários.

Nunca use cor como único indicador.
Não remova outline sem fornecer foco equivalente.
Corrija acessibilidade sem degradar a identidade visual.
