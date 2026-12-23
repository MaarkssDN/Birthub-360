/**
 * Artefato de cópia (fullwidth/zero-width) em texto importado/colado: NFKC dobra fullwidth/NBSP
 * e invisível (zero-width/BOM/hífen suave) sai — o mesmo valor casa nas duas grafias e
 * só-invisível vale ausente (null), nunca fantasma. Caixa/acento preservados.
 */
export function cleanCopyValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const clean = value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
  return clean || null;
}
