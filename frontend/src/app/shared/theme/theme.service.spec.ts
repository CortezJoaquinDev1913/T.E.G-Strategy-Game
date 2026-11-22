import { TestBed } from '@angular/core/testing';
import {
  CRT_CLASS,
  CRT_STORAGE_KEY,
  REDUCED_MOTION_QUERY,
  THEME_STORAGE,
  ThemeService,
} from './theme.service';

class MemoryStorage {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

class ThrowingStorage {
  getItem(): string | null {
    throw new Error('storage unavailable');
  }
  setItem(): void {
    throw new Error('quota / private mode');
  }
}

class FakeMediaQuery {
  matches: boolean;
  private listeners: Array<() => void> = [];
  constructor(matches: boolean) {
    this.matches = matches;
  }
  addEventListener(_type: 'change', listener: () => void): void {
    this.listeners.push(listener);
  }
  removeEventListener(_type: 'change', listener: () => void): void {
    this.listeners = this.listeners.filter((l) => l !== listener);
  }
  set(matches: boolean): void {
    this.matches = matches;
    this.listeners.forEach((l) => l());
  }
}

function create(options: { storage?: unknown; reduced?: FakeMediaQuery | null } = {}): ThemeService {
  TestBed.configureTestingModule({
    providers: [
      { provide: THEME_STORAGE, useValue: 'storage' in options ? options.storage : new MemoryStorage() },
      { provide: REDUCED_MOTION_QUERY, useValue: 'reduced' in options ? options.reduced : new FakeMediaQuery(false) },
    ],
  });
  return TestBed.inject(ThemeService);
}

const html = () => document.documentElement;

describe('ThemeService (CRT toggle and reduced motion)', () => {
  afterEach(() => html().classList.remove(CRT_CLASS));

  it('is OFF by default and adds no class', () => {
    const theme = create();
    expect(theme.crtEnabled()).toBe(false);
    expect(html().classList.contains(CRT_CLASS)).toBe(false);
  });

  it('toggle switches the class on <html> on and off', () => {
    const theme = create();
    theme.toggleCrt();
    expect(theme.crtEnabled()).toBe(true);
    expect(html().classList.contains(CRT_CLASS)).toBe(true);
    theme.toggleCrt();
    expect(theme.crtEnabled()).toBe(false);
    expect(html().classList.contains(CRT_CLASS)).toBe(false);
  });

  it('persists the choice and a new service reads it back (round trip)', () => {
    const storage = new MemoryStorage();
    create({ storage }).setCrt(true);
    expect(storage.data.get(CRT_STORAGE_KEY)).toBe('on');

    TestBed.resetTestingModule();
    html().classList.remove(CRT_CLASS);
    const again = create({ storage });
    expect(again.crtEnabled()).toBe(true);
    expect(html().classList.contains(CRT_CLASS)).toBe(true);

    again.setCrt(false);
    expect(storage.data.get(CRT_STORAGE_KEY)).toBe('off');
  });

  it('ignores garbage in storage (stays OFF)', () => {
    const storage = new MemoryStorage();
    storage.setItem(CRT_STORAGE_KEY, '{not json');
    expect(create({ storage }).crtEnabled()).toBe(false);
  });

  it('works when storage throws on read and write', () => {
    const theme = create({ storage: new ThrowingStorage() });
    expect(theme.crtEnabled()).toBe(false);
    expect(() => theme.toggleCrt()).not.toThrow();
    expect(theme.crtEnabled()).toBe(true);
    expect(html().classList.contains(CRT_CLASS)).toBe(true);
  });

  it('works when there is no storage at all (null)', () => {
    const theme = create({ storage: null });
    theme.toggleCrt();
    expect(theme.crtEnabled()).toBe(true);
  });

  it('works when matchMedia is unavailable (null): motion is allowed', () => {
    const theme = create({ reduced: null });
    expect(theme.reducedMotion()).toBe(false);
    theme.setCrt(true);
    expect(theme.crtEnabled()).toBe(true);
  });

  it('reduced motion forces CRT off even if the stored preference is ON', () => {
    const storage = new MemoryStorage();
    storage.setItem(CRT_STORAGE_KEY, 'on');
    const theme = create({ storage, reduced: new FakeMediaQuery(true) });
    expect(theme.reducedMotion()).toBe(true);
    expect(theme.crtEnabled()).toBe(false);
    expect(theme.crtAvailable()).toBe(false);
    expect(html().classList.contains(CRT_CLASS)).toBe(false);
    theme.setCrt(true);
    expect(theme.crtEnabled()).toBe(false);
    expect(html().classList.contains(CRT_CLASS)).toBe(false);
  });

  it('follows the media query live, in both directions', () => {
    const media = new FakeMediaQuery(false);
    const theme = create({ reduced: media });
    theme.setCrt(true);
    expect(html().classList.contains(CRT_CLASS)).toBe(true);

    media.set(true);
    expect(theme.reducedMotion()).toBe(true);
    expect(html().classList.contains(CRT_CLASS)).toBe(false);

    media.set(false);
    expect(theme.reducedMotion()).toBe(false);
    expect(html().classList.contains(CRT_CLASS)).toBe(true);
  });

  it('exposes animationMs: 0 when reduced motion, the given duration otherwise', () => {
    const media = new FakeMediaQuery(false);
    const theme = create({ reduced: media });
    expect(theme.animationMs(600)).toBe(600);
    media.set(true);
    expect(theme.animationMs(600)).toBe(0);
  });
});
