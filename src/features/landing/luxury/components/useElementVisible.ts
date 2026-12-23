import { useEffect, useRef, useState } from 'react';

/**
 * Visibilidade efetiva de um elemento: dentro da viewport
 * (IntersectionObserver) E aba visível (visibilitychange).
 * Sem IntersectionObserver, cai para apenas o estado da aba.
 * Usado para pausar atualizações ilustrativas fora da tela (WCAG 2.2.2).
 */
export function useElementVisible<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let intersecting = true;
    const update = () => setVisible(intersecting && !document.hidden);
    const onVisibilityChange = () => update();
    document.addEventListener('visibilitychange', onVisibilityChange);

    if (!('IntersectionObserver' in window)) {
      update();
      return () => document.removeEventListener('visibilitychange', onVisibilityChange);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        intersecting = entries.some((entry) => entry.isIntersecting);
        update();
      },
      { threshold: 0 },
    );
    observer.observe(el);

    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  return [ref, visible] as const;
}
