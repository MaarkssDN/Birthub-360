---
name: birthhub-shadcn-system
description: Governança de componentes React, Tailwind e shadcn/ui para o design system do Birth Hub 360°.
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

# Birth Hub 360° Component System

Use componentes existentes antes de criar novos.
Centralize tokens.
Preserve hover, focus, disabled, loading e error.
Prefira composição a variantes excessivas.
Adapte shadcn/ui ao Design Language do Birth Hub em vez de usar sua aparência padrão.
Antes de criar componente: procure existente, variante existente e possibilidade de composição.
