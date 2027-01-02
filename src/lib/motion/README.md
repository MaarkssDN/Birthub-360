# Motion funcional — `src/lib/motion/` (35 Mia, Squad 30)

Motion só comunica estado. Todo movimento se classifica em uma de três
categorias; sem classificação, ele não deveria existir.

| Categoria    | O que é                                                | Toggle "Efeitos" desligado | `prefers-reduced-motion`                 |
| ------------ | ------------------------------------------------------ | -------------------------- | ---------------------------------------- |
| `state`      | loading, skeleton, spinner, sync em andamento          | continua (é feedback)      | para, estado fica estático + `aria-busy` |
| `attention`  | ação pendente (item não lido, alerta acionável)        | para                       | para                                     |
| `decorative` | partículas, spark, tilt, magnetic, glow, pulso de hero | para                       | para                                     |

Regras duras:

- Reduced-motion do sistema é teto: o toggle nunca religa movimento contra ele.
- `attention` só pulsa enquanto houver ação pendente; resolveu ou o usuário
  interagiu, para. Pulso infinito sem ação é decorativo disfarçado.
- Padrão do toggle: ligado (preserva o comportamento atual). Se o padrão na
  landing deve ser desligado é decisão do Marks, ainda aberta.

## API

```ts
import { initEffects, useMotionEnabled, EffectsToggle } from '@/lib/motion';
import '@/lib/motion/effects.css'; // uma vez, no entrypoint

initEffects(); // boot, antes do render: <html data-effects="on|off">

// Componente decorativo (ClickSpark, ParticleSystem, Magnetic, TiltCard):
if (!useMotionEnabled('decorative')) return null;

// Pulso de atenção:
const pulsa = useMotionEnabled('attention', { attentionPending: naoLidos > 0 });
```

Em CSS/JSX, marque o movimento: `data-motion="state|attention|decorative"`
(ou a classe `.fx-decorative`). A folha `effects.css` desliga cada categoria
conforme a tabela. Movimento sem marcação não é tocado de propósito: apagar
`animate-pulse` global mataria skeleton/loading legítimo (117 arquivos).

## Handoffs de ligação (fora da propriedade desta frente)

1. **Shell (31 Noa)** — `initEffects()` + import de `effects.css` no
   entrypoint; `<EffectsToggle />` na topbar ao lado do toggle de som
   (avaliar agrupar som+efeitos+tema em "Preferências" se a barra estiver cheia).
2. **Componentes decorativos (donos de `src/components/ui/**`)** —
   `ClickSpark`/`ParticleSystem` retornam `null` sem `useMotionEnabled('decorative')`;
   `Magnetic`/`TiltCard` sem listeners com efeitos desligados, reduced-motion
   ou ponteiro coarse; `Button`/`Fab` com magnetic/shine desligados por padrão
   no shell, opt-in só em CTA de landing.
3. **Donos de feature (codemod)** — classificar `animate-pulse` (117 arq.) e
   `animate-ping` (19 arq.) com `data-motion`; remover pulso decorativo de
   hero/badge; `animate-spin` só em loading real com `aria-busy`.
4. **`src/lib/motion.ts` / `motion-v2.ts` (arquivos legados fora desta pasta)**
   — variantes infinitas (`pulseGlow`, `shimmer`) devem consultar
   `shouldAnimate('decorative', …)` além do reduced-motion que já respeitam.

Diagnóstico completo: frente 4 do despacho de design (2027-01-02) —
`animate-pulse` 117 arq., `animate-ping` 19, `Magnetic` 68, `transition-all` 152,
toggle de efeitos inexistente.
