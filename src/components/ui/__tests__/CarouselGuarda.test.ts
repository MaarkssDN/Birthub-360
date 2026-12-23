import { describe, expect, it } from 'vitest';
import { resolveCarouselControls } from '../Carousel.js';

describe('Carousel guarda showArrows/showDots (id4040)', () => {
  it('padrão: setas e dots visíveis', () => {
    expect(resolveCarouselControls(true, true)).toEqual({ arrows: true, dots: true });
  });
  it('só dots desligados: setas seguem', () => {
    expect(resolveCarouselControls(true, false)).toEqual({ arrows: true, dots: false });
  });
  it('só setas desligadas: dots são a alternativa por botão', () => {
    expect(resolveCarouselControls(false, true)).toEqual({ arrows: false, dots: true });
  });
  it('ambos desligados: setas forçadas, nunca só swipe', () => {
    expect(resolveCarouselControls(false, false)).toEqual({ arrows: true, dots: false });
  });
});
