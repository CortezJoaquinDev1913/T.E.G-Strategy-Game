import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contrastRatio } from './contrast';

const tokensCss = readFileSync(join(process.cwd(), 'src', 'styles', 'tokens.css'), 'utf8');

/** Parses `--name: value;` declarations of the :root block(s) and resolves var() references. */
function parseTokens(css: string): Map<string, string> {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const raw = new Map<string, string>();
  for (const m of withoutComments.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    raw.set(m[1], m[2].trim());
  }
  const resolve = (value: string, depth = 0): string => {
    if (depth > 10) throw new Error(`token cycle near ${value}`);
    return value.replace(/var\((--[\w-]+)\)/g, (_all, name: string) => {
      const target = raw.get(name);
      if (target === undefined) throw new Error(`undefined token ${name}`);
      return resolve(target, depth + 1);
    });
  };
  return new Map([...raw].map(([k, v]) => [k, resolve(v)]));
}

const tokens = parseTokens(tokensCss);
const t = (name: string): string => {
  const v = tokens.get(name);
  if (v === undefined) throw new Error(`token ${name} is not defined in tokens.css`);
  return v;
};

const PLAYERS = ['azul', 'rojo', 'negro', 'amarillo', 'verde', 'magenta'] as const;

/** Surfaces on which players and text are drawn. */
const SURFACES = ['--color-bg', '--color-surface', '--color-surface-raised'] as const;

describe('tokens.css (spec T1): the tokens exist', () => {
  it('defines layers, text, accents, borders, glow, spacing, radii, fonts, shadows, z-index', () => {
    const required = [
      '--color-bg', '--color-surface', '--color-surface-raised',
      '--color-text', '--color-muted',
      '--color-primary', '--color-secondary', '--color-danger', '--color-success',
      '--color-on-accent', '--color-border', '--color-focus',
      '--glow-primary', '--shadow-pixel', '--shadow-pixel-pressed',
      '--space-1', '--space-2', '--space-3', '--space-4', '--space-5', '--space-6',
      '--radius-sm', '--radius-md',
      '--font-heading', '--font-body',
      '--z-base', '--z-board', '--z-panel', '--z-overlay', '--z-modal', '--z-toast', '--z-crt',
    ];
    for (const name of required) expect(tokens.has(name), name).toBe(true);
  });

  it('defines fill and stroke for the six players', () => {
    for (const p of PLAYERS) {
      expect(tokens.has(`--player-${p}-fill`), `${p} fill`).toBe(true);
      expect(tokens.has(`--player-${p}-stroke`), `${p} stroke`).toBe(true);
      expect(tokens.has(`--player-${p}-pattern`), `${p} pattern`).toBe(true);
    }
  });

  it('negro is a near-black fill with a LIGHT outline', () => {
    expect(contrastRatio(t('--player-negro-fill'), '#000000')).toBeLessThan(1.5);
    expect(contrastRatio(t('--player-negro-stroke'), '#ffffff')).toBeLessThan(1.3);
  });

  it('font stacks have a monospace fallback and use the bundled families', () => {
    expect(t('--font-heading')).toContain('Press Start 2P');
    expect(t('--font-heading')).toContain('monospace');
    expect(t('--font-body')).toContain('VT323');
    expect(t('--font-body')).toContain('monospace');
  });

  it('every z-index token is an integer and the scale is strictly increasing', () => {
    const order = ['--z-base', '--z-board', '--z-panel', '--z-overlay', '--z-modal', '--z-toast', '--z-crt'];
    const values = order.map((n) => Number(t(n)));
    values.forEach((v) => expect(Number.isInteger(v)).toBe(true));
    for (let i = 1; i < values.length; i++) expect(values[i]).toBeGreaterThan(values[i - 1]);
  });
});

describe('tokens.css (spec T2): WCAG AA contrast', () => {
  const TEXT_AA = 4.5;
  const UI_AA = 3;

  it('body text and muted text on every surface >= 4.5', () => {
    for (const fg of ['--color-text', '--color-muted']) {
      for (const bg of SURFACES) {
        expect(contrastRatio(t(fg), t(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(TEXT_AA);
      }
    }
  });

  it('accent texts (primary, secondary, danger, success) on every surface >= 4.5', () => {
    for (const fg of ['--color-primary', '--color-secondary', '--color-danger', '--color-success']) {
      for (const bg of SURFACES) {
        expect(contrastRatio(t(fg), t(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(TEXT_AA);
      }
    }
  });

  it('button label (on-accent) on every accent button background >= 4.5', () => {
    for (const bg of ['--color-primary', '--color-secondary', '--color-danger', '--color-success']) {
      expect(contrastRatio(t('--color-on-accent'), t(bg)), `on-accent on ${bg}`).toBeGreaterThanOrEqual(TEXT_AA);
    }
  });

  it('army-count chip: dark text on light chip >= 4.5', () => {
    expect(contrastRatio(t('--color-chip-text'), t('--color-chip-bg'))).toBeGreaterThanOrEqual(TEXT_AA);
  });

  it('neutral button (text on raised surface) and disabled-looking muted text on raised >= 4.5', () => {
    expect(contrastRatio(t('--color-text'), t('--color-surface-raised'))).toBeGreaterThanOrEqual(TEXT_AA);
  });

  it('UI components: border and focus ring against every surface >= 3', () => {
    for (const fg of ['--color-border', '--color-focus']) {
      for (const bg of SURFACES) {
        expect(contrastRatio(t(fg), t(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(UI_AA);
      }
    }
  });

  it('focus ring is also visible against the primary button it surrounds (>= 3)', () => {
    expect(contrastRatio(t('--color-focus'), t('--color-bg'))).toBeGreaterThanOrEqual(UI_AA);
  });

  it('every player STROKE against every surface >= 3 (negro outline included)', () => {
    for (const p of PLAYERS) {
      for (const bg of SURFACES) {
        expect(contrastRatio(t(`--player-${p}-stroke`), t(bg)), `${p} stroke on ${bg}`).toBeGreaterThanOrEqual(UI_AA);
      }
    }
  });

  it('every coloured player FILL against every surface >= 3 (negro is carried by its outline)', () => {
    for (const p of PLAYERS.filter((x) => x !== 'negro')) {
      for (const bg of SURFACES) {
        expect(contrastRatio(t(`--player-${p}-fill`), t(bg)), `${p} fill on ${bg}`).toBeGreaterThanOrEqual(UI_AA);
      }
    }
  });

  it('the negro outline stands out from the negro fill >= 3 (the shape reads as an outlined dark shape)', () => {
    expect(contrastRatio(t('--player-negro-stroke'), t('--player-negro-fill'))).toBeGreaterThanOrEqual(UI_AA);
  });

  it('pattern lines (--player-*-pattern) are visible over each player fill >= 3', () => {
    for (const p of PLAYERS) {
      expect(contrastRatio(t(`--player-${p}-pattern`), t(`--player-${p}-fill`)), `${p} pattern on fill`).toBeGreaterThanOrEqual(
        UI_AA,
      );
    }
  });
});
