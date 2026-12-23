import * as React from 'react';

import { cn } from '../../lib/utils.js';

const avatarSizeClasses = {
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
} as const;

export type AvatarSize = keyof typeof avatarSizeClasses;

export interface AvatarProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, 'children'> {
  /** Nome da pessoa; usado nas iniciais e, quando não decorativo, no nome acessível. */
  name?: string;
  /** URL da foto. Sem foto (ou se ela falhar ao carregar), caem as iniciais. */
  src?: string | null;
  size?: AvatarSize;
  /**
   * Decorativo por padrão: o nome já está adjacente na tela (padrão Team/Settings),
   * então o avatar sai da árvore acessível em vez de repetir o nome ou as letras.
   * Passe `decorative={false}` quando o avatar estiver isolado, sem nome ao lado:
   * ele vira `role="img"` nomeado pelo `name`.
   */
  decorative?: boolean;
}

/**
 * Iniciais normalizadas: primeira e última palavra, ignorando espaços múltiplos
 * (o `split(' ')` do avatar voice-hub gerava parte vazia). Nome vazio → `?`,
 * sem inventar "User" em inglês.
 */
export function avatarInitials(name?: string): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return `${first}${last}`.toLocaleUpperCase('pt-BR');
}

function Avatar({ name, src, size = 'md', decorative = true, className, ...props }: AvatarProps) {
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;

  // Semântica depois do spread: o chamador não sobrescreve role/aria silenciosamente
  // (mesmo padrão do Alert/Separator). Decorativo sai da árvore; isolado vira imagem nomeada.
  const semantics = decorative
    ? { 'aria-hidden': true as const, role: undefined, 'aria-label': undefined }
    : {
        'aria-hidden': undefined,
        role: 'img' as const,
        'aria-label': name?.trim() ? name.trim() : 'Avatar',
      };

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full border border-line bg-surface-2 font-medium text-ink',
        avatarSizeClasses[size],
        className,
      )}
      {...props}
      {...semantics}
    >
      {showImage ? (
        <img
          src={src ?? undefined}
          alt=""
          aria-hidden="true"
          className="h-full w-full object-cover"
          onError={() => setFailedSrc(src ?? null)}
        />
      ) : (
        <span aria-hidden="true">{avatarInitials(name)}</span>
      )}
    </span>
  );
}

export { Avatar };
