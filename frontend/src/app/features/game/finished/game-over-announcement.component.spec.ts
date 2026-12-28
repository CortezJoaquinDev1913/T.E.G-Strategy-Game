import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { GameView, WinReason } from '../../../core/api/api-types';
import { makeFinishedGame, makeGame, participant, standing, WEIGHTS } from '../../../core/api/game.fixtures';
import { GameOverAnnouncementComponent } from './game-over-announcement.component';

/** A finished game won by Bruno (seat 1) with the given reason, not by score unless the standings say so. */
const finished = (reason: WinReason | null, byScore = false, over: Partial<GameView> = {}): GameView =>
  makeFinishedGame({
    winReason: reason,
    closedBy: 1,
    standings: { byScore, weights: WEIGHTS, rows: [standing(1, 1, { status: 'Winner', candidate: true }), standing(0, 2), standing(2, 3)] },
    ...over,
  });

function render(game: GameView = finished('Elimination')) {
  TestBed.configureTestingModule({});
  const fixture: ComponentFixture<GameOverAnnouncementComponent> = TestBed.createComponent(GameOverAnnouncementComponent);
  fixture.componentRef.setInput('game', game);
  const shown: number[] = [];
  fixture.componentInstance.showStats.subscribe(() => shown.push(1));
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const q = (s: string) => el.querySelector<HTMLElement>(s);
  const qa = (s: string) => [...el.querySelectorAll<HTMLElement>(s)];
  return { fixture, el, q, qa, shown };
}

describe('GameOverAnnouncementComponent ("Se terminó la partida")', () => {
  it('is a modal dialog named by its title: "Se terminó la partida"', () => {
    const t = render();
    const dialog = t.q('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('data-testid')).toBe('game-over');
    expect(dialog.getAttribute('aria-labelledby')).toBe(t.q('h2')!.id);
    expect(t.q('h2')!.textContent!.trim()).toBe('Se terminó la partida');
  });

  it('names the winner with the badge (shape + name): "<Jugador> ha ganado"', () => {
    const t = render();
    const winner = t.q('[data-testid="game-over-winner"]')!;
    expect(winner.textContent!.trim()).toContain('Bruno ha ganado');
    expect(winner.querySelector('app-player-badge [role="img"]')!.getAttribute('aria-label')).toContain('Bruno');
    expect(winner.querySelector('app-player-badge svg')!.getAttribute('data-shape')).toBe('triangle');
  });

  it.each<[WinReason, boolean, string]>([
    ['Elimination', false, 'Último jugador en pie'],
    ['CommonObjective', false, 'Objetivo común cumplido'],
    ['SecretObjective', false, 'Misión cumplida'],
    ['SecretObjective', true, 'Mayor puntaje entre los candidatos'],
    ['CommonObjective', true, 'Mayor puntaje entre los candidatos'],
  ])('how it closed: %s (by score: %s) reads "%s"', (reason, byScore, text) => {
    const t = render(finished(reason, byScore));
    expect(t.q('[data-testid="game-over-reason"]')!.textContent!.trim()).toBe(text);
  });

  it('when the winner is not who closed the game, it also says who closed it', () => {
    const t = render(finished('SecretObjective', true, { closedBy: 0 }));
    expect(t.q('[data-testid="game-over-closer"]')!.textContent!.trim()).toBe('Ana cerró la partida.');
  });

  it('when the winner closed it there is no such line', () => {
    expect(render(finished('SecretObjective')).q('[data-testid="game-over-closer"]')).toBeNull();
  });

  it('a button leads to the stats: "Ver estadísticas" emits showStats', () => {
    const t = render();
    const button = t.qa('button');
    expect(button.map((b) => b.textContent!.trim())).toEqual(['Ver estadísticas']);
    button[0].click();
    expect(t.shown.length).toBe(1);
  });

  it('the focus lands on the button when it appears, and Tab and Escape do not leave (it is a modal)', async () => {
    const t = render();
    await t.fixture.whenStable();
    const button = t.q('button')!;
    expect(document.activeElement).toBe(button);
    for (const key of ['Escape', 'Tab']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      t.q('[role="dialog"]')!.dispatchEvent(event);
      expect(event.defaultPrevented, key).toBe(true);
    }
  });

  it('without a known winner or reason it still says the game is over, and offers the way on', () => {
    const t = render(finished(null, false, { winner: null, standings: null }));
    expect(t.q('h2')!.textContent!.trim()).toBe('Se terminó la partida');
    expect(t.q('[data-testid="game-over-winner"]')).toBeNull();
    expect(t.q('[data-testid="game-over-reason"]')).toBeNull();
    expect(t.qa('button').length).toBe(1);
  });

  it('a legacy finished game (no standings, no closer) renders the winner and the reason without errors', () => {
    const t = render(makeGame({ status: 'Finished', phase: 'Finished', winner: 1, winReason: 'CommonObjective', closedBy: null, activePrivate: null, standings: null }));
    expect(t.q('[data-testid="game-over-winner"]')!.textContent).toContain('Bruno ha ganado');
    expect(t.q('[data-testid="game-over-reason"]')!.textContent!.trim()).toBe('Objetivo común cumplido');
    expect(t.q('[data-testid="game-over-closer"]')).toBeNull();
  });

  it('holds no private data: no mission text', () => {
    const t = render(finished('SecretObjective', true, { closedBy: 0 }));
    expect(t.el.textContent).not.toMatch(/Conquistar|Destruir|objetivo secreto/i);
  });

  it('a name with an accent keeps its case; the heading font never gets an accented capital', () => {
    const base = makeGame();
    const t = render(
      finished('Elimination', false, { participants: [base.participants[0], participant(1, { name: 'Ángel' }), base.participants[2]] }),
    );
    // The names and the sentences are written in mixed case (text-transform: none): no accented capital is ever forced.
    for (const n of t.qa('h2, .btn')) expect(n.textContent ?? '', n.textContent ?? '').not.toMatch(/[ÁÉÍÓÚÑÜ]/);
    expect(t.q('[data-testid="game-over-winner"]')!.textContent).toContain('Ángel ha ganado');
  });
});
