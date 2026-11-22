import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Component styles and templates must use design tokens (var(--...)), never raw colours.
// The only place for raw colour literals is src/styles/tokens.css (outside src/app).

const HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z_-])/;
const COLOR_FN = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const appDir = join(process.cwd(), 'src', 'app');
const files = walk(appDir).filter((f) => /\.(css|ts|html)$/.test(f) && !/\.spec\.ts$/.test(f));

describe('no raw colours under src/app (spec T1)', () => {
  it('scans a non-trivial set of files', () => {
    expect(files.length).toBeGreaterThan(5);
    expect(files.some((f) => f.endsWith('.css'))).toBe(true);
  });

  it('contains no hex colour literal', () => {
    const offenders = files.filter((f) => HEX.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('contains no rgb()/hsl()/oklch() colour function', () => {
    const offenders = files.filter((f) => COLOR_FN.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('the detector itself catches a hex literal and a colour function', () => {
    expect(HEX.test('color: #00f0ff;')).toBe(true);
    expect(HEX.test('fill="#fff"')).toBe(true);
    expect(HEX.test('color: var(--color-text);')).toBe(false);
    expect(COLOR_FN.test('background: rgba(0,0,0,.5)')).toBe(true);
  });
});
