import { describe, expect, it } from 'vitest';
import { brandIconBase, iconAriaHiddenProps } from './brandIconBase.js';

describe('iconAriaHiddenProps', () => {
  it('ícone sem nome acessível é decorativo por padrão', () => {
    expect(iconAriaHiddenProps({})).toEqual({ 'aria-hidden': true });
    expect(brandIconBase({})['aria-hidden']).toBe(true);
  });

  it('aria-label informado não esconde o ícone', () => {
    expect(iconAriaHiddenProps({ 'aria-label': 'Início' })).toEqual({});
    expect(brandIconBase({ 'aria-label': 'Início' })['aria-hidden']).toBeUndefined();
  });

  it('title informado não esconde o ícone', () => {
    expect(iconAriaHiddenProps({ title: 'Início' })).toEqual({});
  });

  it('aria-hidden explícito do chamador prevalece', () => {
    expect(iconAriaHiddenProps({ 'aria-hidden': false })).toEqual({});
    expect(brandIconBase({ 'aria-hidden': false })['aria-hidden']).toBe(false);
  });
});
