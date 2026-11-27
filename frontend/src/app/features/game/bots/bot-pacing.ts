import { InjectionToken } from '@angular/core';

/** "normal" is the pace of the design; "rapida" is for people who have seen enough of the bots. */
export type BotSpeed = 'normal' | 'rapida';

/** How long the runner waits, in milliseconds. */
export interface BotPacing {
  /** After an action of a bot, before its next one. */
  readonly action: number;
  /** When the turn passes from one bot to another: the "Turno de X" banner stays long enough to be followed. */
  readonly banner: number;
}

/**
 * The pauses. Reduced motion does NOT change them: it removes movement (nothing here moves), not time, and faster changes of the
 * board would be harder to follow, not easier.
 */
export const BOT_PACING = new InjectionToken<Readonly<Record<BotSpeed, BotPacing>>>('BOT_PACING', {
  providedIn: 'root',
  factory: () => ({
    normal: { action: 500, banner: 1200 },
    rapida: { action: 100, banner: 300 },
  }),
});

/** After this many failures in a row that a refetch fixed (409, a race), the runner stops and says so. */
export const MAX_AUTO_RECOVERIES = 3;

/** A timer the tests can drive: `after` schedules, and returns the way to cancel. */
export interface BotClock {
  after(ms: number, fn: () => void): () => void;
}

export const BOT_CLOCK = new InjectionToken<BotClock>('BOT_CLOCK', {
  providedIn: 'root',
  factory: () => ({
    after: (ms, fn) => {
      const handle = setTimeout(fn, ms);
      return () => clearTimeout(handle);
    },
  }),
});

/** Minimal slice of Storage the speed setting needs. */
export type SpeedStorage = Pick<Storage, 'getItem' | 'setItem'>;

export const BOT_SPEED_KEY = 'teg.botSpeed';

/** localStorage, or null when it is unavailable (accessing it can throw: blocked cookies, sandboxed iframe). */
export const BOT_SPEED_STORAGE = new InjectionToken<SpeedStorage | null>('BOT_SPEED_STORAGE', {
  providedIn: 'root',
  factory: () => {
    try {
      return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
      return null;
    }
  },
});

export function parseSpeed(raw: unknown): BotSpeed {
  return raw === 'rapida' ? 'rapida' : 'normal';
}
