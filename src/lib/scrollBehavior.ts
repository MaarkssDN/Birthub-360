// Respeita prefers-reduced-motion em rolagem programática: 'smooth' vira
// 'auto' (salto instantâneo) quando o usuário pede movimento reduzido.
export function scrollBehavior(): ScrollBehavior {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'smooth';
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}
