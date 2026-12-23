interface SiglaProps {
  /** Sigla exibida, ex.: "LGPD". */
  sigla: string;
  /** Expansão da sigla, ex.: "Lei Geral de Proteção de Dados". */
  expansao: string;
}

/**
 * Sigla com expansão acessível (id4195): `<abbr>` com a expansão no
 * `title` (mouse) e em texto `sr-only` adjacente, para leitor de tela,
 * toque e teclado não dependerem só do hover. Sem mudança visual:
 * `no-underline` remove o sublinhado pontilhado padrão de `abbr[title]`.
 */
export function Sigla({ sigla, expansao }: SiglaProps) {
  return (
    <abbr title={expansao} className="no-underline">
      {sigla}
      <span className="sr-only"> ({expansao})</span>
    </abbr>
  );
}
