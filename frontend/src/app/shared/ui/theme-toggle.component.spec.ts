import { TestBed } from '@angular/core/testing';
import { CRT_CLASS, REDUCED_MOTION_QUERY, THEME_STORAGE, ThemeService } from '../theme/theme.service';
import { ThemeToggleComponent } from './theme-toggle.component';

function setup(reduced: boolean) {
  const store = new Map<string, string>();
  TestBed.configureTestingModule({
    providers: [
      { provide: THEME_STORAGE, useValue: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) } },
      {
        provide: REDUCED_MOTION_QUERY,
        useValue: { matches: reduced, addEventListener: () => undefined, removeEventListener: () => undefined },
      },
    ],
  });
  const fixture = TestBed.createComponent(ThemeToggleComponent);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, theme: TestBed.inject(ThemeService) };
}

describe('ThemeToggleComponent', () => {
  afterEach(() => document.documentElement.classList.remove(CRT_CLASS));

  it('is a labelled native switch (keyboard accessible by construction), unchecked by default', () => {
    const { el } = setup(false);
    const input = el.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(input.getAttribute('role')).toBe('switch');
    expect(input.checked).toBe(false);
    expect(el.querySelector('label')!.textContent).toContain('Efecto CRT');
    expect(input.id).toBeTruthy();
    expect(el.querySelector('label')!.getAttribute('for')).toBe(input.id);
  });

  it('toggling the control toggles the service and the <html> class', () => {
    const { el, fixture, theme } = setup(false);
    const input = el.querySelector('input')!;
    input.click();
    fixture.detectChanges();
    expect(theme.crtEnabled()).toBe(true);
    expect(document.documentElement.classList.contains(CRT_CLASS)).toBe(true);
    input.click();
    fixture.detectChanges();
    expect(theme.crtEnabled()).toBe(false);
  });

  it('under reduced motion the switch is disabled and explains why', () => {
    const { el } = setup(true);
    const input = el.querySelector('input')!;
    expect(input.disabled).toBe(true);
    expect(el.textContent).toContain('movimiento reducido');
  });
});
