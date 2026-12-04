# Handoff — Onda 0 Aurora Glass: inventário de transformação entregue

- **De**: Devin (execução Onda 0 — descoberta/inventário)
- **Para**: Orquestrador Humano (aprovação) / Agente 00 Astra (decomposição)
- **Data**: 2026-11-28
- **Base**: `feat/squad-100-criacao-20261125` @ `8b4d92729e`

## Entrega

`docs/design/INVENTARIO_TRANSFORMACAO.md` — mapa de superfícies
Persuade/Operate, matriz de débito por critério (S1–S10) × severidade
(P0–P3) × arquivos, achados transversais, itens não verificados e
proposta de ondas O1–O6.

## Decisões que precisam do Orquestrador Humano

1. **Aprovar o inventário** para liberar a Onda 1 (Fundação/Tokens).
2. **Ilha V2 + estados mortos** (~20 arquivos + CSS): remover ou
   reconciliar? Recomendação do inventário: decidir na Onda 1 antes de
   migrar telas.
3. **voice-hub**: módulo gated por 503 backend — migrar agora ou
   documentar exceção até reabertura? (`/landing-new` pública entra na
   Onda 3 de qualquer forma.)
4. **`features/characters`** (259 matches) e **`features/hub`** (sem
   rota): arte intencional ou dead code?
5. **`SocialSellingHub`**: 3 iframes de HTML legado — reconstruir ou
   exceção documentada?
6. **Isolamento**: confirmar criação da worktree
   `agente/30-aurora-glass-v32` + cherry-pick do patch v3
   (`.agents/handoffs/aurora-glass/v3-worktree.patch`) antes de qualquer
   edição em `src/` (plano v3.2 O1; worktree principal está congelada
   para `src/`).

## Não verificado (registrado no inventário §5)

`design-system-guide/` ausente nesta worktree; cobertura de
`prefers-reduced-motion` por feature; auditoria renderizada (screenshots,
axe) — pendente das ondas 5–6.
