import { NgZone, provideZoneChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { appConfig } from './app.config';

describe('Zone.js is kept (not zoneless)', () => {
  it('Zone is loaded through the polyfills option', () => {
    expect(typeof Zone).toBe('function');
    expect(Zone.current).toBeTruthy();
    expect(Zone.current.name).toBeTruthy();
  });

  it('the real app config provides a real NgZone (code run in it is "in the Angular zone")', () => {
    TestBed.configureTestingModule({ providers: [...appConfig.providers, provideRouter([])] });
    const ngZone = TestBed.inject(NgZone);
    expect(ngZone.constructor.name).toBe('NgZone');
    expect(NgZone.isInAngularZone()).toBe(false);
    expect(ngZone.run(() => NgZone.isInAngularZone())).toBe(true);
  });

  it('async callbacks scheduled in the Angular zone are tracked: onStable fires after a setTimeout (needs Zone)', async () => {
    TestBed.configureTestingModule({ providers: [provideZoneChangeDetection({ eventCoalescing: true })] });
    const ngZone = TestBed.inject(NgZone);
    let stable = 0;
    ngZone.onStable.subscribe(() => stable++);
    const before = stable;
    await new Promise<void>((resolve) => ngZone.run(() => setTimeout(resolve, 0)));
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
    expect(stable).toBeGreaterThan(before);
  });

  it('app.config.ts source wires provideZoneChangeDetection with eventCoalescing (no provideZonelessChangeDetection)', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const source = readFileSync(join(process.cwd(), 'src', 'app', 'app.config.ts'), 'utf8');
    expect(source).toContain('provideZoneChangeDetection({ eventCoalescing: true })');
    expect(source).not.toContain('provideZonelessChangeDetection');
  });

  it('angular.json loads zone.js as a polyfill for build and test', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const angular = JSON.parse(readFileSync(join(process.cwd(), 'angular.json'), 'utf8'));
    expect(angular.projects.frontend.architect.build.options.polyfills).toContain('zone.js');
  });
});
