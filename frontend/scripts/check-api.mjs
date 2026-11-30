// Drift guard of the generated API types. NEEDS THE API RUNNING (it reads /openapi/v1.json).
//   node scripts/check-api.mjs                       generate from http://localhost:5080/openapi/v1.json and compare with
//                                                    src/app/core/api/schema.d.ts (the committed file)
// Exit codes: 0 = in sync, 1 = the committed file differs (or is missing): run `npm run gen:api`,
//             2 = could not generate (API not running, not an OpenAPI document...): that is not a drift.
// Options: --url <url or file of the OpenAPI document> --target <file> (used by the tests).
// It never writes the committed file: it generates into a temporary directory.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
// Keep these two in step with the "gen:api" script of package.json (a test compares them).
const url = option('--url', 'http://localhost:5080/openapi/v1.json');
const target = resolve(option('--target', join(FRONTEND, 'src', 'app', 'core', 'api', 'schema.d.ts')));
const generator = join(FRONTEND, 'node_modules', 'openapi-typescript', 'bin', 'cli.js');

const lines = (text) => text.replace(/\r\n/g, '\n').split('\n'); // git on Windows may check files out with CRLF

/** @returns {{code: number, message: string}} */
function check() {
  if (!existsSync(generator)) {
    return { code: 2, message: 'openapi-typescript is not installed. Run: npm ci' };
  }
  const dir = mkdtempSync(join(tmpdir(), 'teg-check-api-'));
  try {
    const fresh = join(dir, 'schema.d.ts');
    const run = spawnSync(process.execPath, [generator, url, '-o', fresh], { encoding: 'utf8', cwd: FRONTEND });
    if (run.status !== 0 || !existsSync(fresh)) {
      const why = `${run.stderr ?? ''}${run.stdout ?? ''}`.trim().split('\n').slice(0, 6).join('\n');
      return {
        code: 2,
        message:
          `Could not generate the API types from ${url}\n${why}\n` +
          'Is the API running? Start it (needs the database: docker compose up -d db) with:\n' +
          '  dotnet run --project backend/src/Teg.Api --launch-profile http',
      };
    }

    const hint = 'The committed API types are out of date. Run: npm run gen:api (with the API running) and commit src/app/core/api/schema.d.ts';
    if (!existsSync(target)) {
      return { code: 1, message: `${hint}\n(${target} does not exist)` };
    }
    const expected = lines(readFileSync(fresh, 'utf8'));
    const actual = lines(readFileSync(target, 'utf8'));
    const max = Math.max(expected.length, actual.length);
    for (let i = 0; i < max; i++) {
      if (expected[i] !== actual[i]) {
        return {
          code: 1,
          message: `${hint}\nFirst difference at line ${i + 1} of ${target}:\n  API now  : ${expected[i] ?? '(end of file)'}\n  committed: ${actual[i] ?? '(end of file)'}`,
        };
      }
    }
    return { code: 0, message: `API types are in sync with ${url} (${target})` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const { code, message } = check();
(code === 0 ? console.log : console.error)(message);
process.exit(code);
