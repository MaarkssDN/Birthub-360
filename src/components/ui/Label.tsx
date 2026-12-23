/* eslint-disable jsx-a11y/label-has-associated-control -- primitivo repassa htmlFor ou envolve o controle */
import * as React from 'react';
import { cn } from '../../lib/utils.js';

export type LabelProps = React.LabelHTMLAttributes<HTMLLabelElement> & {
  /** Campo obrigatório: asterisco visual decorativo + "(obrigatório)" para leitor de tela. */
  required?: boolean;
  /** Campo opcional: sufixo "(opcional)" visível (ignorado se `required`). */
  optional?: boolean;
  /** Campo desabilitado: esmaece o rótulo e expõe `data-disabled`. */
  disabled?: boolean;
};

const Label = React.forwardRef<HTMLLabelElement, LabelProps>(
  ({ className, required, optional, disabled, children, ...props }, ref) => {
    return (
      /* Primitivo genérico que repassa `{...props}` (inclusive `htmlFor`, se o chamador passar) ou
         envolve o controle como filho (`<Label><input/></Label>`) — o linter não consegue provar
         estaticamente a associação num spread, mas quem usa este componente é responsável por
         passar `htmlFor`/aninhar o controle, do mesmo jeito que já é cobrado de um <label> nativo. */
      // biome-ignore lint/a11y/noLabelWithoutControl: chamador passa htmlFor/aninha o controle via {...props}, ver comentário acima
      <label
        ref={ref}
        data-disabled={disabled || undefined}
        aria-disabled={disabled || undefined}
        className={cn(
          'text-[10px] font-bold text-ink-2 uppercase tracking-wider mb-1.5 block',
          'peer-disabled:opacity-50 peer-disabled:cursor-not-allowed',
          disabled && 'opacity-50 cursor-not-allowed',
          className,
        )}
        {...props}
      >
        {children}
        {required ? (
          <>
            <span aria-hidden="true" className="text-danger">
              {' *'}
            </span>
            <span className="sr-only"> (obrigatório)</span>
          </>
        ) : optional ? (
          <span className="normal-case font-normal"> (opcional)</span>
        ) : null}
      </label>
    );
  },
);
Label.displayName = 'Label';

export { Label };
