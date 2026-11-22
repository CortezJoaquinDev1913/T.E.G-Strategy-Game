import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

// The generator output (docs/tablero/tablero-50.json) is the source of truth; the app keeps a committed copy.
const FRONTEND = process.cwd();
const SOURCE = join(FRONTEND, '..', 'docs', 'tablero', 'tablero-50.json');
const COPY = join(FRONTEND, 'src', 'app', 'features', 'board', 'data', 'board-geometry.json');
const SCRIPT = join(FRONTEND, 'scripts', 'sync-board.mjs');

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const run = (...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', cwd: FRONTEND });

describe('board geometry data flow (generator -> app)', () => {
  it('the committed copy equals the generator output; if not: run "npm run sync:board"', () => {
    const same = isDeepStrictEqual(readJson(COPY), readJson(SOURCE));
    expect(same, 'frontend board-geometry.json differs from docs/tablero/tablero-50.json: run "npm run sync:board" in frontend/').toBe(true);
  });

  it('the copy really is the 50-territory board (not an empty or pilot file)', () => {
    const copy = readJson(COPY) as { territoryCount: number; board: string; territories: unknown[] };
    expect(copy.board).toBe('world-50');
    expect(copy.territoryCount).toBe(50);
    expect(copy.territories.length).toBe(50);
  });

  it('npm script sync:board exists and points at the sync script', () => {
    const pkg = readJson(join(FRONTEND, 'package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts['sync:board']).toBe('node scripts/sync-board.mjs');
  });

  describe('scripts/sync-board.mjs', () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'teg-sync-'));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('--check succeeds on the committed copy', () => {
      const result = run('--check');
      expect(result.status, result.stderr).toBe(0);
    });

    it('copies the source over the target', () => {
      const target = join(dir, 'copy.json');
      writeFileSync(target, '{"stale":true}');
      const result = run('--source', SOURCE, '--target', target);
      expect(result.status, result.stderr).toBe(0);
      expect(isDeepStrictEqual(readJson(target), readJson(SOURCE))).toBe(true);
    });

    it('--check fails with a clear message when the copy drifted, and does not touch it', () => {
      const target = join(dir, 'copy.json');
      const drifted = { ...(readJson(SOURCE) as object), version: 999 };
      writeFileSync(target, JSON.stringify(drifted));
      const result = run('--check', '--source', SOURCE, '--target', target);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('npm run sync:board');
      expect(readJson(target)).toEqual(drifted);
    });

    it('--check fails when the target does not exist', () => {
      const result = run('--check', '--source', SOURCE, '--target', join(dir, 'missing.json'));
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('npm run sync:board');
    });

    it('fails when the generator output is missing', () => {
      const result = run('--source', join(dir, 'nope.json'), '--target', join(dir, 'out.json'));
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('tools/board/build-board.mjs');
    });
  });
});
