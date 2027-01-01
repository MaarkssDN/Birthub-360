import { useCallback, useEffect, useRef, useState } from 'react';

interface UseScrollSpyOptions {
  /** Desliga a observação (ex.: modo command, onde as seções não existem). */
  enabled?: boolean;
  /**
   * Faixa de ativação do IntersectionObserver. O padrão usa uma faixa
   * estreita abaixo do topo em vez de uma razão de visibilidade, para
   * seções mais altas que a viewport também ativarem.
   */
  rootMargin?: string;
  /** Tempo em que um clique de âncora segura o estado durante o voo do scroll. */
  lockMs?: number;
}

export interface UseScrollSpyResult {
  activeId: string | null;
  /** Marca a seção do clique como atual e ignora seções intermediárias do voo. */
  lockToSection: (id: string) => void;
}

/**
 * Scrollspy por IntersectionObserver.
 *
 * `sectionIds` deve vir na ordem do documento (não necessariamente na
 * ordem visual da navegação): quando duas seções cruzam a faixa ao mesmo
 * tempo, a última na ordem do documento é a atual. Sem seção na faixa
 * (hero, rodapé, intervalo entre seções) o último estado é mantido.
 * O hash inicial é respeitado no mount, mas nunca é atualizado ao rolar.
 */
export function useScrollSpy(
  sectionIds: readonly string[],
  { enabled = true, rootMargin = '-40% 0px -55% 0px', lockMs = 1200 }: UseScrollSpyOptions = {},
): UseScrollSpyResult {
  const [activeId, setActiveId] = useState<string | null>(null);
  const visibleRef = useRef<Set<string>>(new Set());
  const lockedIdRef = useRef<string | null>(null);
  const lockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idsKey = sectionIds.join('\0');

  const clearLock = useCallback(() => {
    lockedIdRef.current = null;
    if (lockTimerRef.current !== null) {
      clearTimeout(lockTimerRef.current);
      lockTimerRef.current = null;
    }
  }, []);

  const lockToSection = useCallback(
    (id: string) => {
      if (!idsKey.split('\0').includes(id)) return;
      clearLock();
      lockedIdRef.current = id;
      setActiveId(id);
      lockTimerRef.current = setTimeout(clearLock, lockMs);
    },
    [clearLock, idsKey, lockMs],
  );

  useEffect(() => {
    visibleRef.current.clear();
    clearLock();
    if (!enabled) {
      setActiveId(null);
      return;
    }

    const ids = idsKey.split('\0').filter(Boolean);
    const hashId = (() => {
      try {
        return decodeURIComponent(window.location.hash.replace(/^#/, ''));
      } catch {
        return '';
      }
    })();
    if (ids.includes(hashId)) setActiveId(hashId);

    if (!('IntersectionObserver' in window)) return;
    const elements = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    if (elements.length === 0) {
      setActiveId(null);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visibleRef.current.add(entry.target.id);
          else visibleRef.current.delete(entry.target.id);
        }
        const lockedId = lockedIdRef.current;
        if (lockedId !== null) {
          // O voo do clique terminou quando o destino entra na faixa;
          // até lá, seções intermediárias não piscam como atuais.
          if (visibleRef.current.has(lockedId)) {
            clearLock();
            setActiveId(lockedId);
          }
          return;
        }
        const current = [...ids].reverse().find((id) => visibleRef.current.has(id));
        if (current) setActiveId(current);
      },
      { rootMargin, threshold: 0 },
    );
    elements.forEach((el) => {
      observer.observe(el);
    });
    return () => observer.disconnect();
  }, [clearLock, enabled, idsKey, rootMargin]);

  useEffect(() => clearLock, [clearLock]);

  return { activeId, lockToSection };
}
