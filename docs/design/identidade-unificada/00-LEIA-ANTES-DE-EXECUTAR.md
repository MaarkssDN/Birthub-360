# IDENTIDADE UNIFICADA — LEIA ANTES DE EXECUTAR

**Operação**: Consolidação de toda a identidade visual, marca, produto,
Design System, UX/UI e experiência digital do Birthub 360 em **uma única
identidade, um único Design System, um único Motion System, um único
sistema de iconografia e um único planejamento**.

**Status**: **NO-GO GLOBAL** — Missão 1 (consolidação do conhecimento +
planejamento) em execução. Nenhuma implementação autorizada.
**Data de abertura**: 2026-11-27 · **Fuso**: America/Sao_Paulo
**Coordenação**: operação unificada designada pelo responsável humano
(Marcelo), sob governança do AGENTS.md global e da MATRIZ_PROPRIEDADE.

---

## Fontes canônicas (não duplicar — ler antes)

| Documento | Papel |
|---|---|
| `.agents/handoffs/CONSOLIDACAO-IDENTIDADE-VISUAL-UNIFICADA.md` | Transferência de conhecimento das 3 frentes (base deste plano) |
| `public/design-lab/identidade-v2/FONTE-DE-VERDADE.md` | Decisões C01–C10 confirmadas + errata V2.1 |
| `docs/design/AURORA-GLASS-V3.md` | Implementação Aurora Glass v3.0/v3.1 (não homologada) |
| `docs/design/AURORA-GLASS-V3.2-PLANO.md` | Plano v3.2 aprovado, NÃO iniciado |
| `docs/design/TOKEN-AUDIT.md` | Auditoria de tokens canônicos |
| `docs/design/BIRTHHUB-360-DESIGN-LANGUAGE.md` / `-DESIGN-SYSTEM.md` | Linguagem e sistema vigentes |
| `.agents/handoffs/HANDOFF-DESIGN-SYSTEM.md` | "Design System Bible" (Lotes 01–03) |
| `D:\PRESERVACAO\AURORA-GLASS-V3\` | Patch + arquivos + manifesto SHA-256 (21 arquivos) |
| `D:\PRESERVACAO\V2-OUTRA-FRENTE\` | 23 arquivos V2 preservados + manifesto SHA-256 |
| `design-system-guide/` | Evidência: 263 screenshots, 465 componentes, 166 tokens |

## Decisões IMUTÁVEIS (herdadas — não reabrir)

1. **Paleta Neon oficial** (decisão C02): Azul `#00D4FF` · Rosa `#FF2D9B`
   · Dourado `#FFC107` · Íris `#8B7DFF` · Dark `#0D0D0D` · Light `#F4F7FB`.
   Navy/Gold "Strategic Command Center" está **obsoleto**.
2. **Tipografia**: Sora (display) · Inter (interface) · IBM Plex Mono
   (dados). Sem branco/preto puro em títulos e subtítulos (C04).
3. **Ícones 3D em CSS puro** (Icon3D) — sem WebGL/Three.js por ícone.
4. **Vidro com níveis** (subtle/glass/pop + scrim); sem vidro-sobre-
   vidro sem separação de blur; proibido visual "gamer".
5. **Dois níveis de movimento**: Comercial (cinematográfico) ×
   Operacional (discreto); `prefers-reduced-motion` obrigatório.
6. Logotipo oficial e personagens **não são redesenhados** (C06).
7. Nenhum merge/push/deploy/exclusão sem autorização expressa e parecer
   independente (Agente 09 — Silas).

## Regras operacionais desta operação

- Trabalho pesado na **nuvem**; homologação local somente sob coordenação
  do responsável pela operação Windows + squad de homologação.
- `D:\Birthub-360` e `D:\Github\Birthub-360` são a **mesma** localização
  física (junction NTFS) — não tratar como ambientes independentes.
- Worktrees de squads existentes em `D:\Github\Birthub-360-worktrees\`
  **não devem ser tocadas** por esta operação.
- Auditoria independente (Silas/Agente 09) permanece separada da execução.
- Squad Git atua separadamente, recebendo candidatas com evidências.

## Índice da documentação desta operação

| Arquivo | Conteúdo |
|---|---|
| `01-DIAGNOSTICO-E-INVENTARIO.md` | Diagnóstico das 3 frentes, inventário de artefatos, matrizes de sobreposição e de arquivos, implementações aproveitáveis |
| `02-ARQUITETURA-IDENTIDADE-E-TOKENS.md` | Arquitetura definitiva de tokens (6 camadas), tipografia semântica, redução de branco |
| `03-DESIGN-SYSTEM-E-COMPONENTES.md` | Matriz de componentes V1/V2/V3, Icon3D, Motion System, feature flags |
| `04-PLANO-MESTRE-10-ETAPAS.md` | Roadmap unificado (Etapas 01–10) + planejamento da tela piloto |
| `05-GOVERNANCA-E-HOMOLOGACAO.md` | Responsabilidades, handoffs, checklists, matriz de riscos, critérios de homologação |
| `06-DECISOES-PENDENTES.md` | Lista objetiva de decisões que exigem aprovação humana |
| `RELATORIO-EXECUTIVO.html` | Relatório executivo da Missão 1 |
