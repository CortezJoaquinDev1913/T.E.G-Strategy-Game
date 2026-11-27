import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { GameView, WinReason } from '../../../core/api/api-types';
import { makeGame, participant } from '../../../core/api/game.fixtures';
import { FinishedPanelComponent } from './finished-panel.component';

const finished = (over: Partial<GameView> = {}): GameView =>
  makeGame({ status: 'Finished', phase: 'Finished', winner: 1, winReason: 'Elimination', activePrivate: null, ...over });

function render(game: GameView = finished()) {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture: ComponentFixture<FinishedPanelComponent> = TestBed.createComponent(FinishedPanelComponent);
  fixture.componentRef.setInput('game', game);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const q = (s: string) => el.querySelector<HTMLElement>(s);
  const qa = (s: string) => [...el.querySelectorAll<HTMLElement>(s)];
  return { fixture, el, q, qa };
}

describe('FinishedPanelComponent ("Fin de la partida")', () => {
  it('is a named region titled "Fin de la partida"', () => {
    const t = render();
    const region = t.q('[data-testid="finished"]')!;
    expect(region.getAttribute('aria-labelledby')).toBe(t.q('h2')!.id);
    expect(t.q('h2')!.textContent!.trim()).toBe('Fin de la partida');
  });

  it('names the winner with the badge (shape + name) and what they did', () => {
    const t = render();
    const winner = t.q('[data-testid="winner"]')!;
    expect(winner.querySelector('app-player-badge [role="img"]')!.getAttribute('aria-label')).toContain('Bruno');
    expect(winner.querySelector('app-player-badge svg')!.getAttribute('data-shape')).toBe('triangle');
    expect(t.q('[data-testid="finished-reason"]')!.textContent!.trim()).toBe('Bruno eliminó a todos los rivales.');
  });

  it.each<[WinReason, number, string]>([
    ['Elimination', 3, 'Bruno eliminó a todos los rivales.'],
    ['CommonObjective', 4, 'Bruno alcanzó el objetivo común de 30 países.'],
    ['CommonObjective', 3, 'Bruno alcanzó el objetivo común de 50 países.'],
    ['CommonObjective', 2, 'Bruno alcanzó el objetivo común de 50 países.'],
    ['SecretObjective', 4, 'Bruno cumplió su objetivo secreto.'],
  ])('the reason %s with %i participants: "%s"', (reason, count, text) => {
    const base = makeGame();
    const participants = Array.from({ length: count }, (_, seat) => base.participants[seat] ?? participant(seat % 3, { seat }));
    const t = render(finished({ winReason: reason, participants }));
    expect(t.q('[data-testid="finished-reason"]')!.textContent!.trim()).toBe(text);
  });

  it('a final scoreboard: territories and armies for every participant, the winner and the eliminated marked WITH TEXT', () => {
    const base = makeGame();
    const t = render(
      finished({ participants: base.participants.map((p) => (p.seat === 2 ? { ...p, eliminated: true, territoryCount: 0 } : p)) }),
    );
    const rows = t.qa('[data-final-row]');
    expect(rows.length).toBe(3);
    const stat = (row: HTMLElement, key: string) => row.querySelector(`[data-stat="${key}"]`)!.textContent!.trim();
    // Ana: argentina 4 + brasil 3; Bruno: alaska 5 + japon 2; Cora: egipto 6 (the armies on the map)
    expect(rows.map((r) => [stat(r, 'territories'), stat(r, 'armies')])).toEqual([
      ['2', '7'],
      ['2', '7'],
      ['0', '6'],
    ]);
    expect(rows[1].textContent).toContain('GANADOR');
    expect(rows[0].textContent).not.toContain('GANADOR');
    expect(rows[2].textContent).toContain('ELIMINADO');
    expect(rows[2].textContent).toContain('(bot)');
  });

  it('two buttons: "Nueva partida" goes to /new and "Volver al menu" to /', () => {
    const t = render();
    const links = t.qa('[data-testid="finished-actions"] a');
    expect(links.map((a) => [a.textContent!.trim(), a.getAttribute('href')])).toEqual([
      ['Nueva partida', '/new'],
      ['Volver al menu', '/'],
    ]);
    for (const a of links) expect(a.classList.contains('btn')).toBe(true);
  });

  it('the focus moves to the first button when the panel appears', async () => {
    const t = render();
    await t.fixture.whenStable();
    expect(document.activeElement).toBe(t.qa('[data-testid="finished-actions"] a')[0]);
  });

  it('Escape does nothing special (it is not a dialog)', () => {
    const t = render();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    t.q('[data-testid="finished"]')!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('without a known winner it still says the game is over, and offers the same way out', () => {
    const t = render(finished({ winner: null, winReason: null }));
    expect(t.q('[data-testid="winner"]')).toBeNull();
    expect(t.q('[data-testid="finished"]')!.textContent).toContain('La partida terminó.');
    expect(t.qa('[data-testid="finished-actions"] a').length).toBe(2);
  });

  it('holds no private data', () => {
    const t = render();
    expect(t.el.textContent).not.toMatch(/objetivo|tarjeta/i);
  });

  it('text in the heading font is ASCII', () => {
    const t = render();
    for (const n of t.qa('h1, h2, h3, .btn, .tag, [data-heading]')) expect(n.textContent ?? '', n.textContent ?? '').toMatch(/^[\x00-\x7F]*$/);
  });
});
