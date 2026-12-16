---
name: birthhub-web-interface-guidelines
description: Quality gate para alinhamento, responsividade, foco, estados, formulários e comportamento web.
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

# Birth Hub 360° Web Interface Guidelines

Faça quality gate de:
alinhamento, grid, responsividade, overflow, safe areas, foco, hit targets, inputs mobile, empty states, erros, skeletons, títulos, nomenclatura, números tabulares e feedback.

Valide 360, 375, 390, 412, 768, 1024, 1280 e 1440+.
Não aceite correção que resolva um breakpoint quebrando outro.
