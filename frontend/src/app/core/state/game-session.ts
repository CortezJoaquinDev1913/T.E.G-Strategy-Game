import { InjectionToken } from '@angular/core';

/** The ONLY thing kept in the browser about a game: its id (single game session per browser). Never objectives, cards or seeds. */
export const CURRENT_GAME_KEY = 'teg.currentGameId';

/** Minimal slice of Storage we need. */
export type SessionStorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** localStorage, or null when it is unavailable (accessing it can throw: blocked cookies, sandboxed iframe). */
export const GAME_SESSION_STORAGE = new InjectionToken<SessionStorageLike | null>('GAME_SESSION_STORAGE', {
  providedIn: 'root',
  factory: () => {
    try {
      return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
      return null;
    }
  },
});

/** One fresh uuid per user action. Replaceable in tests. */
export const COMMAND_ID_FACTORY = new InjectionToken<() => string>('COMMAND_ID_FACTORY', {
  providedIn: 'root',
  factory: () => () => crypto.randomUUID(),
});
