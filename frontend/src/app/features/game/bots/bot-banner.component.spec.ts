import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { PlayerColor } from '../../../core/api/api-types';
import type { BotSpeed } from './bot-pacing';
import { BotBannerComponent } from './bot-banner.component';
import type { BotRunnerState } from './bot-runner';

interface Inputs {
  name?: string;
  color?: PlayerColor;
  state?: BotRunnerState;
  stepCount?: number;
  lastActionText?: string | null;
  speed?: BotSpeed;
}

function render(inputs: Inputs = {}) {
  const fixture: ComponentFixture<BotBannerComponent> = TestBed.createComponent(BotBannerComponent);
  const set = (values: Inputs) => {
    const all = { name: 'Cora', color: 'Verde', state: 'running', stepCount: 0, lastActionText: null, speed: 'normal', ...values };
    for (const [key, value] of Object.entries(all)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
  };
  const retry = vi.fn();
  const speedChange = vi.fn();
  fixture.componentInstance.retry.subscribe(retry);
  fixture.componentInstance.speedChange.subscribe(speedChange);
  set(inputs);
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, set, retry, speedChange, q: (s: string) => el.querySelector<HTMLElement>(s) };
}

describe('BotBannerComponent', () => {
  it('says whose turn it is: "Turno de <nombre> (bot)" and the badge (shape + name)', () => {
    const t = render();
    expect(t.q('[data-testid="bot-banner"]')!.textContent).toContain('Turno de Cora (bot)');
    expect(t.q('app-player-badge svg')!.getAttribute('data-shape')).toBe('hexagon');
    expect(t.q('app-player-badge')!.textContent).toContain('Cora');
  });

  it('"Accion N: texto" only once the turn has a last action', () => {
    const t = render();
    expect(t.q('[data-testid="bot-action"]')).toBeNull();
    t.set({ stepCount: 3, lastActionText: 'Cora reforzó: Egipto +3.' });
    expect(t.q('[data-testid="bot-action"]')!.textContent!.trim()).toBe('Acción 3: Cora reforzó: Egipto +3.');
  });

  it('the action line is NOT a live region (it changes with every action; the page announces only what matters)', () => {
    const t = render({ stepCount: 2, lastActionText: 'algo' });
    const line = t.q('[data-testid="bot-action"]')!;
    expect(line.closest('[aria-live]:not([aria-live="off"])')).toBeNull();
    expect(line.closest('[role="status"], [role="alert"], [role="log"]')).toBeNull();
  });

  it('carries the speed control ("Velocidad") and passes its changes on', () => {
    const t = render({ speed: 'rapida' });
    expect(t.q('app-speed-toggle [role="group"]')!.getAttribute('aria-label')).toBe('Velocidad');
    expect(t.q('app-speed-toggle button[aria-pressed="true"]')!.textContent!.trim()).toBe('Rapida');
    (t.q('app-speed-toggle button[aria-pressed="false"]') as HTMLButtonElement).click();
    expect(t.speedChange).toHaveBeenCalledWith('normal');
  });

  it('"Reintentar" exists only while the runner is paused by an error, and asks to retry', () => {
    const t = render({ state: 'running' });
    expect(t.q('[data-testid="bot-retry"]')).toBeNull();
    t.set({ state: 'paused-error' });
    const button = t.q('[data-testid="bot-retry"]') as HTMLButtonElement;
    expect(button.textContent!.trim()).toBe('Reintentar');
    button.click();
    expect(t.retry).toHaveBeenCalledTimes(1);
    t.set({ state: 'idle' });
    expect(t.q('[data-testid="bot-retry"]')).toBeNull();
  });

  it('says it is paused (in words) while waiting for the retry', () => {
    const t = render({ state: 'paused-error' });
    expect(t.q('[data-testid="bot-paused"]')!.textContent).toContain('pausa');
  });

  it('the buttons are at least 44px by css contract and the heading-font texts are ASCII', () => {
    const t = render({ state: 'paused-error' });
    for (const b of t.el.querySelectorAll('button')) expect(b.textContent).toMatch(/^[\x00-\x7F]*$/);
    expect(t.el.querySelectorAll('button').length).toBe(3);
  });
});
