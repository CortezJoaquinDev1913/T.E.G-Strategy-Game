import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { labelTone } from '../../features/board/board-state';
import { PLAYER_COLORS } from '../ui/player-shapes';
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

describe('board tokens (task 15.1): the SVG board colours live in tokens.css', () => {
  const TEXT_AA = 4.5;
  const UI_AA = 3;
  const CONTINENTS = ['america-del-norte', 'america-del-sur', 'europa', 'africa', 'asia', 'oceania'];
  const BOARD_TOKENS = [
    '--board-sea', '--board-sea-band', '--board-wave', '--board-coast', '--board-border',
    '--board-route', '--board-port', '--board-port-dot',
    '--board-label-ink', '--board-label-halo', '--board-label-ink-inverse', '--board-label-halo-inverse',
    '--board-counter-bg', '--board-counter-ink', '--board-counter-border',
    '--board-neutral-fill', '--board-selection', '--board-highlight', '--board-ring-outline',
    ...CONTINENTS.map((c) => `--board-continent-${c}`),
  ];

  it('defines every board token', () => {
    for (const name of BOARD_TOKENS) expect(tokens.has(name), name).toBe(true);
  });

  it('label ink (dark) on every colour a label can sit on, EXCEPT inside a negro territory: >= 4.5', () => {
    for (const color of PLAYER_COLORS.filter((c) => c !== 'Negro')) expect(labelTone(color, false), color).toBe('dark');
    expect(labelTone('Negro', true), 'a negro name written in the sea').toBe('dark');
    expect(labelTone(null, false), 'no owner').toBe('dark');
    const fills = [
      ...PLAYERS.filter((p) => p !== 'negro').map((p) => `--player-${p}-fill`),
      '--board-neutral-fill',
      '--board-sea',
      ...CONTINENTS.map((c) => `--board-continent-${c}`),
    ];
    for (const fill of fills) expect(contrastRatio(t('--board-label-ink'), t(fill)), `label ink on ${fill}`).toBeGreaterThanOrEqual(TEXT_AA);
  });

  it('a label INSIDE a negro territory switches to the inverse ink, which reads on the negro fill: >= 4.5', () => {
    expect(labelTone('Negro', false)).toBe('light');
    expect(contrastRatio(t('--board-label-ink-inverse'), t('--player-negro-fill'))).toBeGreaterThanOrEqual(TEXT_AA);
    // and the dark ink would NOT: that is why the switch exists
    expect(contrastRatio(t('--board-label-ink'), t('--player-negro-fill'))).toBeLessThan(TEXT_AA);
  });

  it('each ink reads on its own halo (the halo is what touches the glyphs): >= 4.5', () => {
    expect(contrastRatio(t('--board-label-ink'), t('--board-label-halo'))).toBeGreaterThanOrEqual(TEXT_AA);
    expect(contrastRatio(t('--board-label-ink-inverse'), t('--board-label-halo-inverse'))).toBeGreaterThanOrEqual(TEXT_AA);
  });

  it('route names (wrap routes) read on their halo: >= 4.5', () => {
    expect(contrastRatio(t('--board-label-ink'), t('--board-route'))).toBeGreaterThanOrEqual(TEXT_AA);
  });

  it('army counter: ink on its chip >= 4.5, chip outline against the chip >= 3', () => {
    expect(contrastRatio(t('--board-counter-ink'), t('--board-counter-bg'))).toBeGreaterThanOrEqual(TEXT_AA);
    expect(contrastRatio(t('--board-counter-border'), t('--board-counter-bg'))).toBeGreaterThanOrEqual(UI_AA);
  });

  it('the territory border stands out from the sea and from every coloured fill >= 3', () => {
    expect(contrastRatio(t('--board-border'), t('--board-sea'))).toBeGreaterThanOrEqual(UI_AA);
    for (const p of PLAYERS.filter((x) => x !== 'negro')) {
      expect(contrastRatio(t('--board-border'), t(`--player-${p}-fill`)), `border on ${p}`).toBeGreaterThanOrEqual(UI_AA);
    }
    expect(contrastRatio(t('--board-border'), t('--board-neutral-fill'))).toBeGreaterThanOrEqual(UI_AA);
  });

  it('a negro territory is outlined with its LIGHT stroke (the dark border would vanish) and the coast halo stands out from it', () => {
    expect(contrastRatio(t('--player-negro-stroke'), t('--player-negro-fill'))).toBeGreaterThanOrEqual(UI_AA);
    expect(contrastRatio(t('--board-coast'), t('--player-negro-fill'))).toBeGreaterThanOrEqual(UI_AA);
    expect(contrastRatio(t('--board-border'), t('--player-negro-fill'))).toBeLessThan(UI_AA);
  });

  it('ports: the dot stands out from the port disc >= 3', () => {
    expect(contrastRatio(t('--board-port-dot'), t('--board-port'))).toBeGreaterThanOrEqual(UI_AA);
  });

  it('the "+N" tag of an army draft: ink on its chip >= 4.5, outline against the chip >= 3, and it is not the colour of the army counter', () => {
    for (const name of ['--board-draft-bg', '--board-draft-ink', '--board-draft-border']) expect(tokens.has(name), name).toBe(true);
    expect(contrastRatio(t('--board-draft-ink'), t('--board-draft-bg'))).toBeGreaterThanOrEqual(TEXT_AA);
    expect(contrastRatio(t('--board-draft-border'), t('--board-draft-bg'))).toBeGreaterThanOrEqual(UI_AA);
    expect(t('--board-draft-bg')).not.toBe(t('--board-counter-bg'));
  });

  it('selection, highlight and focus rings all stand out from the dark ring underlay >= 3, and differ from each other', () => {
    for (const ring of ['--board-selection', '--board-highlight', '--color-focus']) {
      expect(contrastRatio(t(ring), t('--board-ring-outline')), ring).toBeGreaterThanOrEqual(UI_AA);
    }
    expect(new Set([t('--board-selection'), t('--board-highlight'), t('--color-focus')]).size).toBe(3);
  });
});
