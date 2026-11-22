import { computed, DestroyRef, DOCUMENT, inject, Injectable, InjectionToken, signal } from '@angular/core';

/** Class added to <html> while the CRT effect is effectively on (see src/styles/crt.css). */
export const CRT_CLASS = 'crt-on';
export const CRT_STORAGE_KEY = 'teg.crt';

/** Minimal slice of Storage we need; null when storage is unavailable. */
export type ThemeStorage = Pick<Storage, 'getItem' | 'setItem'>;

export const THEME_STORAGE = new InjectionToken<ThemeStorage | null>('THEME_STORAGE', {
  providedIn: 'root',
  factory: () => {
    try {
      return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
      return null; // accessing localStorage itself can throw (blocked cookies, sandboxed iframe)
    }
  },
});

/** Minimal slice of MediaQueryList; null when matchMedia is unavailable. */
export interface ReducedMotionQuery {
  readonly matches: boolean;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}

export const REDUCED_MOTION_QUERY = new InjectionToken<ReducedMotionQuery | null>('REDUCED_MOTION_QUERY', {
  providedIn: 'root',
  factory: () => {
    try {
      return typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    } catch {
      return null;
    }
  },
});

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly storage = inject(THEME_STORAGE);
  private readonly query = inject(REDUCED_MOTION_QUERY);
  private readonly root = inject(DOCUMENT).documentElement;

  private readonly crtPreference = signal(this.readPreference());
  private readonly reduced = signal(this.query?.matches ?? false);

  /** True when the user asked for reduced motion (OS setting), live. */
  readonly reducedMotion = this.reduced.asReadonly();
  /** The CRT effect can only be shown when motion is allowed. */
  readonly crtAvailable = computed(() => !this.reduced());
  /** What the user chose (kept even while reduced motion forces the effect off). */
  readonly crtWanted = this.crtPreference.asReadonly();
  /** Effective state: wanted AND motion allowed. */
  readonly crtEnabled = computed(() => this.crtPreference() && !this.reduced());

  constructor() {
    this.syncClass();
    if (this.query) {
      const onChange = () => {
        this.reduced.set(this.query!.matches);
        this.syncClass();
      };
      this.query.addEventListener('change', onChange);
      inject(DestroyRef).onDestroy(() => this.query?.removeEventListener('change', onChange));
    }
  }

  toggleCrt(): void {
    this.setCrt(!this.crtPreference());
  }

  setCrt(on: boolean): void {
    this.crtPreference.set(on);
    this.writePreference(on);
    this.syncClass();
  }

  /** Duration for JS-driven animations (dice, banners): 0 under reduced motion. */
  animationMs(normalMs: number): number {
    return this.reduced() ? 0 : normalMs;
  }

  private syncClass(): void {
    this.root.classList.toggle(CRT_CLASS, this.crtEnabled());
  }

  private readPreference(): boolean {
    try {
      return this.storage?.getItem(CRT_STORAGE_KEY) === 'on';
    } catch {
      return false;
    }
  }

  private writePreference(on: boolean): void {
    try {
      this.storage?.setItem(CRT_STORAGE_KEY, on ? 'on' : 'off');
    } catch {
      /* storage unavailable: the toggle still works for this session */
    }
  }
}
