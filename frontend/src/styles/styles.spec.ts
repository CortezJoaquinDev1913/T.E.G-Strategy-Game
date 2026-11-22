import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CRT_CLASS } from '../app/shared/theme/theme.service';

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
// Stylesheets are read from disk (the test runner runs with the project root as cwd).
const read = (name: string) => readFileSync(join(process.cwd(), 'src', 'styles', name), 'utf8');
const baseCss = read('base.css');
const crtCss = read('crt.css');
const fontsCss = read('fonts.css');
const tokensCss = read('tokens.css');

describe('global styles (spec T1, T4)', () => {
  it('the bundled font files and the OFL licence exist next to the stylesheet reference', () => {
    const dir = join(process.cwd(), 'src', 'assets', 'fonts');
    for (const f of ['press-start-2p-latin-400-normal.woff2', 'vt323-latin-400-normal.woff2', 'OFL.txt']) {
      expect(existsSync(join(dir, f)), f).toBe(true);
    }
    expect(readFileSync(join(dir, 'OFL.txt'), 'utf8')).toContain('SIL OPEN FONT LICENSE Version 1.1');
  });

  it('fonts are self-hosted woff2 with font-display: swap and no CDN', () => {
    const css = strip(fontsCss);
    expect(css).toContain('"Press Start 2P"');
    expect(css).toContain('"VT323"');
    expect((css.match(/font-display:\s*swap/g) ?? []).length).toBe(2);
    expect((css.match(/format\("woff2"\)/g) ?? []).length).toBe(2);
    expect(css).not.toMatch(/https?:\/\//);
    expect(css).not.toContain('googleapis');
  });

  it('crt.css: scanlines + vignette, behind the <html> class, never intercepting the pointer', () => {
    const css = strip(crtCss);
    expect(css).toContain(`.${CRT_CLASS}`);
    expect(css).toContain('repeating-linear-gradient');
    expect(css).toContain('radial-gradient');
    expect(css).toContain('pointer-events: none');
    expect(css).toContain('var(--z-crt)');
  });

  it('crt.css switches the effect off under prefers-reduced-motion', () => {
    const css = strip(crtCss);
    const block = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*)\}\s*$/.exec(css);
    expect(block).not.toBeNull();
    expect(block![1]).toMatch(/display:\s*none/);
    expect(block![1]).toMatch(/animation:\s*none/);
  });

  it('base.css disables every animation and transition under prefers-reduced-motion', () => {
    const css = strip(baseCss);
    const block = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/.exec(css);
    expect(block).not.toBeNull();
    expect(block![1]).toContain('animation-duration: 0.01ms !important');
    expect(block![1]).toContain('transition-duration: 0.01ms !important');
    expect(block![1]).toContain('animation-iteration-count: 1 !important');
  });

  it('base.css never removes the focus outline without replacing it, and defines a :focus-visible ring', () => {
    const css = strip(baseCss);
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:\s*var\(--focus-width\)\s+solid\s+var\(--color-focus\)/);
    expect(css).not.toMatch(/outline:\s*none/);
    expect(css).not.toMatch(/outline:\s*0\b/);
  });

  it('base.css has chunky buttons with a pressed state and a disabled state', () => {
    const css = strip(baseCss);
    expect(css).toMatch(/\.btn\s*\{[^}]*border:\s*var\(--border-chunky\)/);
    expect(css).toMatch(/\.btn:active/);
    expect(css).toMatch(/\.btn:disabled/);
    expect(css).toMatch(/\.panel/);
    expect(css).toMatch(/\.scoreboard/);
  });

  it('component-level CSS in the stylesheets only uses tokens: raw colours live in tokens.css alone', () => {
    const hex = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z_-])/;
    for (const css of [baseCss, crtCss, fontsCss]) {
      expect(strip(css)).not.toMatch(hex);
      expect(strip(css)).not.toMatch(/\brgba?\(/);
    }
    expect(strip(tokensCss)).toMatch(hex);
  });
});
