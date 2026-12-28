import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { GameView, StandingView } from '../../../core/api/api-types';
import { makeFinishedGame, makeGame, standing, WEIGHTS } from '../../../core/api/game.fixtures';
import { FinalStatsComponent } from './final-stats.component';

// makeFinishedGame: Cora (seat 2, bot, not a candidate) rank 1 with 161 points; Bruno (1) rank 2, WINNER, 106,5; Ana (0) rank 3, 81, she
// closed the game with her mission (round 5) and Bruno latched his in round 4 and went on. The winner is NOT the first column.

function render(game: GameView = makeFinishedGame()) {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture: ComponentFixture<FinalStatsComponent> = TestBed.createComponent(FinalStatsComponent);
  fixture.componentRef.setInput('game', game);
  const history: number[] = [];
  fixture.componentInstance.showHistory.subscribe(() => history.push(1));
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const q = (s: string) => el.querySelector<HTMLElement>(s);
  const qa = (s: string) => [...el.querySelectorAll<HTMLElement>(s)];
  /** The text of the cells of a row (key = data-stat), one per participant column, in column order. */
  const row = (key: string) => qa(`tr[data-stat="${key}"] td`).map((c) => c.textContent!.replace(/\s+/g, ' ').trim());
  return { fixture, el, q, qa, row, history };
}

const withRows = (rows: StandingView[], over: Partial<GameView> = {}) =>
  makeFinishedGame({ standings: { byScore: false, weights: WEIGHTS, rows }, ...over });

describe('FinalStatsComponent ("Fin de la partida")', () => {
  it('is a named region titled "Fin de la partida" and takes the focus when it appears', async () => {
    const t = render();
    const region = t.q('[data-testid="finished"]')!;
    expect(region.getAttribute('aria-labelledby')).toBe(t.q('h2')!.id);
    expect(t.q('h2')!.textContent!.trim()).toBe('Fin de la partida');
    await t.fixture.whenStable();
    expect(document.activeElement).toBe(t.q('h2'));
  });

  it('says who won and how it closed (same words as the announcement)', () => {
    const t = render();
    expect(t.q('[data-testid="finished-winner"]')!.textContent).toContain('Bruno ha ganado');
    expect(t.q('[data-testid="finished-winner"] app-player-badge [role="img"]')!.getAttribute('aria-label')).toContain('Bruno');
    expect(t.q('[data-testid="finished-reason"]')!.textContent!.trim()).toBe('Mayor puntaje entre los candidatos');
  });

  it('is a real table: one column per participant, in the order of the standings (by score), every header with its scope', () => {
    const t = render();
    const table = t.q('table')!;
    expect(table.querySelector('caption')).toBeTruthy();
    const columns = t.qa('thead th[scope="col"]');
    expect(columns.length).toBe(4); // the label column + the three participants
    expect(columns.slice(1).map((c) => c.textContent!.replace(/\s+/g, ' '))).toEqual([
      expect.stringContaining('Cora'),
      expect.stringContaining('Bruno'),
      expect.stringContaining('Ana'),
    ]);
    for (const th of t.qa('tbody th')) expect(th.getAttribute('scope')).toBe('row');
  });

  it('every row, with the label and the number of cells it has: status, countries, conquered, eliminated, armies, cards, total, mission, common', () => {
    const t = render();
    expect(t.qa('tbody tr').map((r) => [r.dataset['stat'], r.querySelector('th')!.textContent!.replace(/\s+/g, ' ').trim().split(' (')[0].split(' x')[0]])).toEqual([
      ['status', 'Estado'],
      ['countries', 'Países al final'],
      ['conquered', 'Países conquistados'],
      ['eliminations', 'Jugadores eliminados'],
      ['armies', 'Ejércitos colocados'],
      ['cards', 'Tarjetas ganadas'],
      ['total', 'Total de puntos'],
      ['mission', 'Misión secreta'],
      ['common', 'Objetivo común'],
    ]);
    for (const r of t.qa('tbody tr')) expect(r.querySelectorAll('td').length).toBe(3);
  });

  it('status in words, never colour alone: Vivo / Eliminado / Ganador', () => {
    const t = render(
      withRows([standing(2, 1, { status: 'Eliminated' }), standing(1, 2, { status: 'Winner', candidate: true }), standing(0, 3, { status: 'Alive' })]),
    );
    expect(t.row('status')).toEqual(['Eliminado', 'Ganador', 'Vivo']);
  });

  it('each stat shows the QUANTITY and the POINTS ("cantidad · puntos"), from the standings', () => {
    const t = render();
    // Cora, Bruno, Ana
    expect(t.row('countries')).toEqual(['20 · 100', '15 · 75', '12 · 60']);
    expect(t.row('conquered')).toEqual(['6 · 12', '5 · 10', '4 · 8']);
    expect(t.row('eliminations')).toEqual(['1 · 20', '0 · 0', '0 · 0']);
    expect(t.row('armies')).toEqual(['40 · 20', '31 · 15,5', '20 · 10']);
    expect(t.row('cards')).toEqual(['3 · 9', '2 · 6', '1 · 3']);
  });

  it('the total of points (decimals with a comma)', () => {
    expect(render().row('total')).toEqual(['161', '106,5', '81']);
  });

  it('the weights come from the standings, not from constants of the screen', () => {
    const heavy = { ...WEIGHTS, countriesAtEnd: 7, cardsEarned: 4 };
    const t = render(makeFinishedGame({ standings: { ...makeFinishedGame().standings!, weights: heavy } }));
    const label = (key: string) => t.q(`tr[data-stat="${key}"] th`)!.textContent!.replace(/\s+/g, ' ');
    expect(label('countries')).toContain('x7');
    expect(label('cards')).toContain('x4');
    expect(label('armies')).toContain('x0,5');
    expect(label('eliminations')).toContain('x20');
    expect(label('conquered')).toContain('x2');
  });

  it('the winner is highlighted by the standings (status), NOT by being first: column header and cells, with text', () => {
    const t = render();
    const heads = t.qa('thead th[scope="col"]').slice(1);
    expect(heads.map((h) => h.classList.contains('is-winner'))).toEqual([false, true, false]);
    expect(heads[1].textContent).toContain('GANADOR');
    for (const r of t.qa('tbody tr')) expect([...r.querySelectorAll('td')].map((c) => c.classList.contains('is-winner'))).toEqual([false, true, false]);
    expect(heads[0].textContent).not.toContain('GANADOR');
  });

  it('a bot is marked as such', () => {
    expect(render().qa('thead th')[1].textContent).toContain('(bot)');
  });

  it('the mission: the description, and "✔ ronda N, siguió" / "✔ ronda N, cerró" / "✘"', () => {
    const t = render();
    const [cora, bruno, ana] = t.row('mission');
    expect(bruno).toContain('Destruir al ejército verde.');
    expect(bruno).toContain('✔ ronda 4, siguió');
    expect(ana).toContain('Conquistar Asia y 2 países de América del Sur.');
    expect(ana).toContain('✔ ronda 5, cerró'); // she closed it with her mission (winReason SecretObjective, closedBy her)
    expect(cora).toContain('✘');
  });

  it('"cerró" needs the mission to be what closed the game: closing by the common objective is not "cerró" for the mission', () => {
    const t = render(makeFinishedGame({ winReason: 'CommonObjective', closedBy: 0 }));
    expect(t.row('mission')[2]).toContain('✔ ronda 5, siguió');
  });

  it('the symbols have a text alternative', () => {
    const t = render();
    const marks = t.qa('tr[data-stat="mission"] [role="img"]').map((m) => m.getAttribute('aria-label'));
    expect(marks).toEqual(['No cumplida', 'Cumplida', 'Cumplida']);
  });

  it('the common objective: ✔ / ✘ with the number of countries it asks', () => {
    const t = render(
      withRows([standing(2, 1, { commonObjectiveMet: true }), standing(1, 2, { status: 'Winner', candidate: true }), standing(0, 3)], { winner: 1 }),
    );
    expect(t.row('common')).toEqual(['✔', '✘', '✘']);
    expect(t.q('tr[data-stat="common"] th')!.textContent).toContain('50 países');
  });

  it('a 4-participant game asks 30 countries for the common objective', () => {
    const base = makeGame();
    const four = makeFinishedGame({ participants: [...base.participants, { ...base.participants[0], seat: 3, name: 'Dani', color: 'Magenta' }] });
    expect(render(four).q('tr[data-stat="common"] th')!.textContent).toContain('30 países');
  });

  it('LEGACY: a finished game with zero stats and no missions (None / Common) renders everything without errors', () => {
    const t = render(
      withRows(
        [
          standing(1, 1, { status: 'Winner', candidate: true, countriesAtEnd: 50, commonObjectiveMet: true }),
          standing(0, 2, { mission: { kind: 'Common', number: null, target: null } }),
          standing(2, 3, { status: 'Eliminated' }),
        ],
        { winReason: 'CommonObjective', closedBy: 1 },
      ),
    );
    expect(t.row('countries')).toEqual(['50 · 250', '0 · 0', '0 · 0']);
    expect(t.row('conquered')).toEqual(['0 · 0', '0 · 0', '0 · 0']);
    expect(t.row('total')).toEqual(['250', '0', '0']);
    const [none, common] = t.row('mission');
    expect(none).toContain('Sin misión');
    expect(none).not.toMatch(/✔|✘/);
    expect(common).toContain('Ocupar 30 países.');
    expect(common).toContain('✘');
    expect(t.el.textContent).not.toMatch(/undefined|null|NaN|\[object/);
  });

  it('with no standings at all (a view that has none) it still says who won and offers the way out', () => {
    const t = render(makeFinishedGame({ standings: null }));
    expect(t.q('table')).toBeNull();
    expect(t.q('[data-testid="finished-winner"]')!.textContent).toContain('Bruno ha ganado');
    expect(t.qa('[data-testid="finished-actions"] a').length).toBe(2);
  });

  it('the wide table scrolls by itself on a phone: a labelled, focusable region', () => {
    const scroller = render().q('[data-testid="finished-scroll"]')!;
    expect(scroller.getAttribute('role')).toBe('region');
    expect(scroller.getAttribute('tabindex')).toBe('0');
    expect(scroller.getAttribute('aria-label')).toBeTruthy();
  });

  it('the ways on: "Nueva partida" (/new), "Ver historial" (a button) and "Volver al menu" (/)', () => {
    const t = render();
    const actions = t.qa('[data-testid="finished-actions"] > *');
    expect(actions.map((a) => a.textContent!.trim())).toEqual(['Nueva partida', 'Ver historial', 'Volver al menu']);
    expect(actions.map((a) => a.getAttribute('href'))).toEqual(['/new', null, '/']);
    for (const a of actions) expect(a.classList.contains('btn')).toBe(true);
    expect(actions[1].tagName).toBe('BUTTON');
  });

  it('"Ver historial" emits showHistory', () => {
    const t = render();
    t.qa('[data-testid="finished-actions"] button')[0].click();
    expect(t.history.length).toBe(1);
  });

  it('Escape does nothing special (it is not a dialog)', () => {
    const t = render();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    t.q('[data-testid="finished"]')!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('text in the heading font is ASCII (no accented capitals)', () => {
    const t = render();
    for (const n of t.qa('h1, h2, h3, .btn, [data-heading]')) expect(n.textContent ?? '', n.textContent ?? '').toMatch(/^[\x00-\x7F]*$/);
  });
});
