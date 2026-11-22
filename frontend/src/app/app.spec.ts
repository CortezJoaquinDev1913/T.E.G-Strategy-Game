import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { HomePage } from './features/home/home.page';
import { StyleguidePage } from './features/styleguide/styleguide.page';

describe('App shell and routes', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      // HomePage reads the saved game through the store, which needs the HTTP client (no request is made without a saved id).
      providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  it('has a router outlet and the CRT toggle in the shell', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('router-outlet')).toBeTruthy();
    expect(el.querySelector('input[type="checkbox"]')).toBeTruthy();
  });

  it('declares the home, new game, game and styleguide routes', () => {
    const paths = routes.map((r) => r.path);
    expect(paths).toContain('');
    expect(paths).toContain('new');
    expect(paths).toContain('games/:id');
    expect(paths).toContain('styleguide');
  });

  it('home shows the game title and an original-game disclaimer', () => {
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')!.textContent).toContain('T.E.G.');
    expect(el.textContent).toContain('inspirado');
  });

  it('home links to the styleguide', () => {
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    const link = (fixture.nativeElement as HTMLElement).querySelector('a[href$="/styleguide"]');
    expect(link).toBeTruthy();
  });

  it('styleguide shows palette, six players, typography, buttons, panel and dice samples', () => {
    const fixture = TestBed.createComponent(StyleguidePage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('[data-sg="swatch"]').length).toBeGreaterThanOrEqual(8);
    const shapes = new Set(Array.from(el.querySelectorAll('app-player-badge svg')).map((s) => s.getAttribute('data-shape')));
    expect(shapes.size).toBe(6);
    expect(el.querySelector('[data-sg="typography"]')).toBeTruthy();
    expect(el.querySelectorAll('[data-sg="button"]').length).toBeGreaterThanOrEqual(6);
    expect(el.querySelector('[data-sg="scoreboard"]')).toBeTruthy();
    expect(el.querySelector('[data-sg="dice"]')).toBeTruthy();
  });
});
