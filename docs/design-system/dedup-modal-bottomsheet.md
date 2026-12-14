# Dedup Modal/BottomSheet — deprecação preparada (lote dedup-modal, sobre 7c669a12)

Inventário em 2026-12-13 (clone birthub360-celia-emptystate):

| Primitivo | Consumidores reais | Testes | Barrel `ui/index.ts` | Substituto |
|---|---|---|---|---|
| `ui/Modal.tsx` (115 linhas) | nenhum | `tests/unit/components/ui/Modal.test.tsx`, `Modal.a11y.test.tsx` | não exportado | `ui/Dialog.tsx` |
| `ui/BottomSheet.tsx` (89 linhas, vaul) | nenhum | nenhum | não exportado | `ui/Drawer.tsx` |

## Por que deprecar, não remover já

- Remoção apaga os testes do Modal junto e muda a superfície de imports
  diretos (`ui/Modal.js`) que código fora deste clone pode ter; deprecação
  com `@deprecated` avisa no editor sem quebrar nada.
- O Dialog já cobre a API do Modal (`isOpen`/`onClose`/`title` + footer,
  `alert`/`describedById`/`onOpenAutoFocus`, cancelamento de ponteiro do
  lote ponteiro-cancelar) e o Drawer cobre painel lateral/inferior.
- BottomSheet tem lacunas registradas (sem botão fechar próprio — só
  arrastar/overlay/Esc; `ring-brand` ~1,9:1 no claro). Se bottom sheet
  deslizável mobile virar requisito de produto, corrigir essas lacunas
  antes de adotar, em vez de ressuscitar como está.

## Migração (quando aparecer consumidor ou na remoção)

- Modal → Dialog: trocar o import; `title`/`isOpen`/`onClose` iguais;
  ações vão p/ `footer`; nome do fechar passa a ser o do Dialog
  ("Fechar modal" × "Fechar diálogo" do Modal — lote consistencia).
- BottomSheet → Drawer: `open`/`onOpenChange`/`title`/`description`
  equivalentes; snap points não têm equivalente (decisão de produto).

## Remoção (lote próprio, não este)

1. Confirmar zero imports de `ui/Modal`/`ui/BottomSheet` fora de testes
   na main viva pós-rebase.
2. Apagar os dois arquivos + testes do Modal; rodar suíte completa/CI.
3. Se `vaul` ficar sem outro consumidor, remover a dependência no mesmo
   lote (conferir lockfile).
