# Identidade visual Birth Hub 360º

Este diretório reúne os documentos oficiais e os artefatos HTML de referência aprovados durante a revisão visual de outubro de 2026.

## Fontes oficiais, em ordem de precedência

Hierarquia normativa aprovada em 2026-12-12: (1) deliberações humanas D1–D12
(2026-11-19, `.agents/runs/00-deliberacoes-humanas-genesis-brand-system-20261119.md`)
e decisões posteriores; (2) [`v2/FONTE-DE-VERDADE.md`](v2/FONTE-DE-VERDADE.md);
(3) os manuais oficiais abaixo; (4) [`brand-system/`](brand-system/) — biblioteca
oficial única de consolidação; (5) `DESIGN.md` e docs operacionais; (6)
skills/instruções/referências. `src/styles/globals.css` é a autoridade técnica
dos tokens em execução e deve refletir o homologado.

1. [Brandbook](BRANDBOOK-OFICIAL-BIRTH-HUB-360.html)
2. [Manual de Identidade Visual](MANUAL-DE-IDENTIDADE-VISUAL.html)
3. [Manual de Identidade do Produto](MANUAL-DE-IDENTIDADE-DO-PRODUTO.html)
4. [Catálogo de Componentes](CATALOGO-DE-COMPONENTES.html)

Identidade ratificada: **Birth Hub 360°**; Neon ciano `#00D4FF`, rosa
`#FF2D9B`, dourado `#FFC107`, íris `#8B7DFF`; fundos `#F4F7FB` (claro) e
`#0D0D0D` (escuro); Sora/Inter/IBM Plex Mono; 29 personagens oficiais;
proteção do logo 30%, mínimos 140×24px (horizontal) e 32×32px (símbolo);
motion operacional 100–250ms. O sistema `v2/` é Referência Arquitetural
Avançada (D9). `docs/brand-system/` está descontinuado como duplicação (ver
banner lá); `birthub-360-assets/` é acervo legado.

## Artefatos de referência

- [Landing](birthhub360/BirthHub360_Landing.html)
- [Login](birthhub360/BirthHub360_Login.html)
- [Personagens e Avatares Oficiais](birthhub360/BirthHub360_Personagens.html) e [Guia Mestre dos Personagens](GUIA-MESTRE-PERSONAGENS-BIRTH-HUB-360.md)
- [Tokens CSS](birthhub360/tokens/birthhub360.css), [JSON](birthhub360/tokens/birthhub360.json) e [TypeScript](birthhub360/tokens/birthhub360.ts)
- [Tokens dos Personagens](birthhub360/tokens/characters.css), [JSON](birthhub360/tokens/characters.json) e [TypeScript](birthhub360/tokens/characters.ts)
- Assets mestres de marca em `birthhub360/logos/` e de personagens em `birthhub360/characters/` (espelhados em `public/brand/characters/`).

Os HTMLs consomem os assets por caminhos relativos e iniciam em light mode. Para abrir localmente, a partir da raiz do repositório: `python -m http.server 8767`; acesse `/identidade-visual/birthhub360/BirthHub360_Landing.html`, `/identidade-visual/birthhub360/BirthHub360_Login.html` ou `/identidade-visual/birthhub360/BirthHub360_Personagens.html`.

São referências visuais independentes: esta entrega não substitui as telas React, não integra autenticação nem altera o backend. As ações de acesso dos HTMLs permanecem demonstrativas. A Landing usa nomenclatura comercial de capacidades; os nomes formais dos pilares constam no Manual de Produto.

Landing e Login carregam fontes externas; a Landing também usa Tailwind CDN e Lucide. Sua renderização completa requer acesso à rede. Os SVGs mestres ainda contêm cores históricas que diferem dos tokens Neon atuais; foram preservados por determinação do usuário.

Os tokens incluem variantes semânticas de headings para contraste em light mode, derivadas da paleta existente. As classes compartilhadas `bh-card`, `bh-heading` e `bh-kicker`, com `data-accent`, implementam a assinatura de borda completa, título colorido e descrição neutra.
