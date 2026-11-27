import { TestBed } from '@angular/core/testing';
import { BOT_CLOCK, BOT_PACING, BOT_SPEED_KEY, BOT_SPEED_STORAGE, parseSpeed } from './bot-pacing';

describe('bot pacing', () => {
  afterEach(() => vi.useRealTimers());

  it('the table: normal 500 ms between actions and 1200 ms between bots; rapida 100 / 300', () => {
    const table = TestBed.inject(BOT_PACING);
    expect(table.normal).toEqual({ action: 500, banner: 1200 });
    expect(table.rapida).toEqual({ action: 100, banner: 300 });
  });

  it('parseSpeed accepts only the two known modes; anything else is normal', () => {
    expect(parseSpeed('rapida')).toBe('rapida');
    expect(parseSpeed('normal')).toBe('normal');
    for (const raw of [null, undefined, '', 'RAPIDA', 'fast', 3, {}]) expect(parseSpeed(raw), String(raw)).toBe('normal');
  });

  it('the storage key is its own (it never mixes with the game id)', () => {
    expect(BOT_SPEED_KEY).toBe('teg.botSpeed');
  });

  it('the default storage is localStorage or null, never a throw', () => {
    expect(() => TestBed.inject(BOT_SPEED_STORAGE)).not.toThrow();
  });

  it('the default clock fires after the given milliseconds and can be cancelled', () => {
    vi.useFakeTimers();
    const clock = TestBed.inject(BOT_CLOCK);
    const fired = vi.fn();
    clock.after(500, fired);
    vi.advanceTimersByTime(499);
    expect(fired).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fired).toHaveBeenCalledTimes(1);

    const cancelled = vi.fn();
    const cancel = clock.after(500, cancelled);
    cancel();
    vi.advanceTimersByTime(1000);
    expect(cancelled).not.toHaveBeenCalled();
  });
});
