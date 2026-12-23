import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('CTAs landing como Link endereçável (id3870 restantes)', () => {
  it('Impeccable: 4 CTAs /login replace + voltar / replace, onClick só som/tracking', () => {
    const source = read('src/features/landing/pages/Landing360Impeccable.tsx');
    expect(source.match(/<Link to="\/login" replace/g)).toHaveLength(4);
    expect(source.match(/<Link to="\/" replace/g)).toHaveLength(1);
    expect(source).not.toContain('onClick={goLogin}>');
    expect(source).not.toContain('onClick={goHome}');
    // handlers de link não navegam: quem navega é o Link
    const linkHandlers = source.slice(
      source.indexOf('const goLoginLink'),
      source.indexOf('const openPillar'),
    );
    expect(linkHandlers).toContain("SoundFX.play('click')");
    expect(linkHandlers).toContain('trackHeroCtaPrimaryClick');
    expect(linkHandlers).not.toContain('nav(');
    // clique modificado não mexe no estado da aba atual
    expect(linkHandlers).toContain('isModifiedClick');
    // modais seguem com o handler que navega
    expect(source.match(/onProceedToLogin=\{goLogin\}/g)).toHaveLength(2);
  });

  it('Topbar/Footer/PublicPage/Hero: Link /login com handler de limpeza', () => {
    for (const path of [
      'src/features/landing/pages/landing360/Landing360Topbar.tsx',
      'src/features/landing/pages/landing360/Landing360Footer.tsx',
      'src/features/landing/pages/landing360/Landing360PublicPage.tsx',
      'src/features/landing/components/hero-n1/HeroEditorialHeadline.tsx',
    ]) {
      const source = read(path);
      expect(source, path).toContain('<Link');
      expect(source, path).toContain('to="/login"');
      expect(source, path).not.toMatch(/<button[^>]*onClick=\{(handleGoToLogin|onGoToLogin)\}/);
    }
  });

  it('Landing360: handler de link só som/limpeza/scroll; modal mantém navegação', () => {
    const source = read('src/features/landing/pages/Landing360.tsx');
    const linkHandler = source.slice(
      source.indexOf('const handleLoginLinkClick'),
      source.indexOf('const handleSwitchView'),
    );
    expect(linkHandler).toContain("SoundFX.play('confirm')");
    expect(linkHandler).toContain('setActiveModal(null)');
    expect(linkHandler).not.toContain('navigate(');
    expect(source.match(/handleGoToLogin=\{handleLoginLinkClick\}/g)).toHaveLength(3);
    expect(source.match(/onProceedToLogin=\{handleGoToLogin\}/g)).toHaveLength(2);
  });

  it('Login: Voltar ao Início como Link / replace', () => {
    const source = read('src/features/landing/pages/landing360/Landing360Login.tsx');
    expect(source).toContain('to="/"');
    expect(source).toContain('Voltar ao Início');
    expect(source).not.toMatch(/<button[^>]*onClick=\{handleBackToHome\}/);
  });
});
