import { throwError } from 'rxjs';
import type { ActivePrivateView, ApiEvent, GameView } from '../../core/api/api-types';
import { GAME_ID, makeGame, makeLegalMoves, participant } from '../../core/api/game.fixtures';
import { FakeServer, anaVsCora, apiError, ev, openGamePage, withAna, withBot, withBruno } from './game-page.fixtures';

// The secret mission and the loss on the game screen, end to end against a FAKE server and a FAKE bot clock.
// Ana (seat 0) and Bruno (seat 1) are humans and Cora (seat 2) the bot of the 3-participant fixture; `anaVsCora` is 1 human + 1 bot.

vi.setConfig({ testTimeout: 20_000 });

const ANA_MISSION = 'conquistar Asia y 2 países de América del Sur'; // in the sentence of the modal
const ANA_MISSION_PANEL = 'Conquistar Asia y 2 países de América del Sur.'; // in the private panel
const MISSION_COPY = 'Cumpliste con tu objetivo de';

const ana = (over: Partial<ActivePrivateView> = {}): ActivePrivateView => ({
  seat: 0,
  objective: { kind: 'Occupation', number: 3, target: null },
  cards: [],
  missionFulfilled: true,
  missionDecisionPending: true,
  ...over,
});
const ATTACK_MOVES = makeLegalMoves({ phase: 'Attack', canPlace: false, pools: [], canEndTurn: true, canStartRegroup: true, attacks: [{ from: 'argentina', to: 'alaska' }], missionDecision: true });
const eliminated = (seat: number, by: number): ApiEvent => ({ type: 'ParticipantEliminated', eliminated: seat, by, inheritedCards: [] });
const pending = (version = 7) => withAna(version, { phase: 'Attack', activePrivate: ana() });

describe('the mission decision on the game screen', () => {
  it('is NOT in the DOM behind the handoff: the player has not pressed "Empezar turno" yet', async () => {
    const t = await openGamePage({ game: pending(), legal: ATTACK_MOVES });
    expect(t.overlay()).toBeTruthy();
    expect(t.q('[role="alertdialog"]')).toBeNull();
    expect(t.el.textContent).not.toContain('HAS GANADO');
    expect(t.el.textContent).not.toContain(MISSION_COPY);
    expect(t.el.textContent).not.toContain(ANA_MISSION);
    expect(t.el.textContent).not.toContain(ANA_MISSION_PANEL);
  });

  it('after "Empezar turno" the modal asks, with the exact words and the description of her mission, and blocks the board', async () => {
    const t = await openGamePage({ game: pending(), legal: ATTACK_MOVES });
    await t.start();
    const dialog = t.q('[role="alertdialog"]')!;
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain('¡¡¡HAS GANADO!!!');
    expect(dialog.textContent).toContain(`${MISSION_COPY} ${ANA_MISSION}. ¿Querés continuar? ¿Podrás conquistar todos los países?`);
    expect([...dialog.querySelectorAll('button')].map((b) => b.textContent!.trim())).toEqual(['Sí, quiero', 'No, paso']);
    expect(t.q('[data-testid="game-content"]')!.hasAttribute('inert')).toBe(true); // the board cannot be reached under it
    expect(document.activeElement!.textContent!.trim()).toBe('Sí, quiero');
  });

  it('"Sí, quiero" posts DecideAfterMission keepPlaying=true with the version on screen, and the modal goes away with the new game', async () => {
    const t = await openGamePage({ game: pending(7), legal: ATTACK_MOVES });
    await t.start();
    t.accept(withAna(8, { phase: 'Attack', activePrivate: ana({ missionDecisionPending: false }) }));
    await t.press('Sí, quiero', t.q('[role="alertdialog"]'));
    expect(t.api.submitAction).toHaveBeenCalledTimes(1);
    const [id, request] = t.api.submitAction.mock.calls[0];
    expect(id).toBe(GAME_ID);
    expect(request.expectedVersion).toBe(7);
    expect(request.command).toEqual({ type: 'DecideAfterMission', seat: 0, keepPlaying: true });
    expect(t.q('[role="alertdialog"]')).toBeNull();
    expect(t.q('[data-testid="game-content"]')!.hasAttribute('inert')).toBe(false);
  });

  it('"No, paso" posts keepPlaying=false; the game finishes and the modal is gone', async () => {
    const t = await openGamePage({ game: pending(7), legal: ATTACK_MOVES });
    await t.start();
    t.accept(withAna(8, { status: 'Finished', phase: 'Finished', winner: 0, winReason: 'SecretObjective', closedBy: 0, activePrivate: null }), [
      { type: 'GameWon', seat: 0, reason: 'SecretObjective', closedBy: 0, byScore: false },
    ]);
    await t.press('No, paso', t.q('[role="alertdialog"]'));
    expect(t.api.submitAction.mock.calls[0][1].command).toEqual({ type: 'DecideAfterMission', seat: 0, keepPlaying: false });
    expect(t.q('[role="alertdialog"]')).toBeNull();
  });

  it('a refused answer keeps the modal on screen and shows the error', async () => {
    const t = await openGamePage({ game: pending(7), legal: ATTACK_MOVES });
    await t.start();
    t.api.submitAction.mockReturnValueOnce(throwError(() => apiError(422, 'NO_MISSION_DECISION_PENDING')));
    await t.press('Sí, quiero', t.q('[role="alertdialog"]'));
    expect(t.q('[role="alertdialog"]')).toBeTruthy();
    expect(t.alerts().join(' ').length).toBeGreaterThan(0);
    // and it can be answered again
    t.accept(withAna(8, { phase: 'Attack', activePrivate: ana({ missionDecisionPending: false }) }));
    await t.press('Sí, quiero', t.q('[role="alertdialog"]'));
    expect(t.q('[role="alertdialog"]')).toBeNull();
  });

  it('with no decision pending there is no modal (a player who continued is never asked again)', async () => {
    const t = await openGamePage({ game: withAna(7, { phase: 'Attack', activePrivate: ana({ missionDecisionPending: false }) }), legal: ATTACK_MOVES });
    await t.start();
    expect(t.q('[role="alertdialog"]')).toBeNull();
    expect(t.q('[data-testid="game-content"]')!.hasAttribute('inert')).toBe(false);
  });

  it('on ANOTHER human turn there is no trace of the mission: not behind the handoff, not after it', async () => {
    // Ana latched and continued; now it is Bruno's turn.
    const t = await openGamePage({ game: withBruno(8, { phase: 'Attack' }), legal: { ...ATTACK_MOVES, seat: 1, missionDecision: false } });
    for (const text of [MISSION_COPY, 'HAS GANADO', ANA_MISSION, ANA_MISSION_PANEL]) expect(t.el.textContent).not.toContain(text);
    await t.start();
    expect(t.q('[role="alertdialog"]')).toBeNull();
    for (const text of [MISSION_COPY, 'HAS GANADO', ANA_MISSION, ANA_MISSION_PANEL]) expect(t.el.textContent).not.toContain(text);
  });

  it('a bot turn never opens a modal, whatever the data says', async () => {
    const t = await openGamePage({ game: withBot(7, { phase: 'Attack', activePrivate: ana({ seat: 2 }) }) });
    expect(t.q('[role="alertdialog"]')).toBeNull();
    expect(t.el.textContent).not.toContain('HAS GANADO');
    expect(t.el.textContent).not.toContain(ANA_MISSION);
  });
});

describe('the "has perdido" modal on the game screen', () => {
  /** Cora (bot) eliminates Bruno (human) in her first step; her second step ends her turn and Ana is next. */
  const script = () =>
    new FakeServer(withBot(7))
      .step(withBot(8, { participants: [participant(0), participant(1, { eliminated: true }), participant(2)] }), [ev.roll(2), ev.conquest(2), eliminated(1, 2)])
      .step(withAna(9, { round: 4, participants: [participant(0), participant(1, { eliminated: true }), participant(2)] }), [ev.endTurn(2)]);

  it('a human eliminated LIVE by a bot: the modal names both, the bot loop STOPS and resumes when it is dismissed', async () => {
    const t = await openGamePage({ server: script() });
    expect(t.api.botTurn).toHaveBeenCalledTimes(1); // the first step ran by itself
    const dialog = t.q('[data-testid="loss-modal"]')!;
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain('Bruno, has perdido');
    expect(dialog.textContent).toContain('Cora te eliminó');
    expect(t.clock.pending).toBe(0); // the pause before the next step was cancelled: nothing runs behind the modal
    await t.settle();
    expect(t.api.botTurn).toHaveBeenCalledTimes(1);

    await t.press('Entendido', dialog);
    expect(t.q('[data-testid="loss-modal"]')).toBeNull();
    expect(t.api.botTurn).toHaveBeenCalledTimes(2); // resumed from the state it has
    expect(t.versionsSent()).toEqual([7, 8]);
    expect(t.overlay()).toBeTruthy(); // Ana is next: her handoff
  });

  it('while the modal is open the content is inert and the keyboard cannot reach the board', async () => {
    const t = await openGamePage({ server: script() });
    expect(t.q('[data-testid="game-content"]')!.hasAttribute('inert')).toBe(true);
    expect(t.overlay()).toBeNull(); // one modal at a time: Ana's handoff waits for it
    await t.press('Entendido');
    expect(t.overlay()).toBeTruthy(); // ...and comes up after it (the content is still inert behind it)
    expect(t.q('[data-testid="game-content"]')!.hasAttribute('inert')).toBe(true);
    await t.start();
    expect(t.q('[data-testid="game-content"]')!.hasAttribute('inert')).toBe(false);
  });

  it('a BOT eliminated shows nothing and the loop goes on', async () => {
    // Ana (human) and two bots: Cora (seat 1) eliminates Dora (seat 2), then ends her turn.
    const table = (version: number, activeSeat: number, dora: { eliminated: boolean }, over: Partial<GameView> = {}) =>
      makeGame({
        version,
        activeSeat,
        participants: [participant(0), participant(2, { seat: 1 }), participant(2, { seat: 2, name: 'Dora', color: 'Magenta', ...dora })],
        activePrivate: activeSeat === 0 ? makeGame().activePrivate : null,
        ...over,
      });
    const server = new FakeServer(table(7, 1, { eliminated: false }))
      .step(table(8, 1, { eliminated: true }), [ev.roll(1), ev.conquest(1, 2), eliminated(2, 1)])
      .step(table(9, 0, { eliminated: true }, { round: 4 }), [ev.endTurn(1)]);
    const t = await openGamePage({ server });
    expect(t.api.botTurn).toHaveBeenCalledTimes(1);
    expect(t.q('[data-testid="loss-modal"]')).toBeNull();
    await t.tick(); // the pause elapsed: nothing was holding the loop
    expect(t.versionsSent()).toEqual([7, 8]);
    expect(t.q('[data-testid="loss-modal"]')).toBeNull();
    expect(t.overlay()).toBeTruthy(); // Ana is next
  });

  it('a reload of a game where somebody already fell shows no "has perdido" (it comes from live events only)', async () => {
    const server = new FakeServer(withAna(8, { participants: [participant(0), participant(1, { eliminated: true }), participant(2)] }));
    server.apply(server.game, [eliminated(1, 0)]);
    const t = await openGamePage({ server });
    expect(t.api.getEvents).toHaveBeenCalled();
    expect(t.historyTexts().some((line) => line.includes('Ana eliminó a Bruno'))).toBe(true); // it is in the history...
    expect(t.q('[data-testid="loss-modal"]')).toBeNull(); // ...but nobody is told again
    expect(t.overlay()).toBeTruthy();
  });

  it('the last human falls and the game ends: the loss comes FIRST, then the announcement; the bot loop does not come back', async () => {
    const server = new FakeServer(anaVsCora(7, 1)).step(
      anaVsCora(8, 1, { status: 'Finished', phase: 'Finished', winner: 1, winReason: 'Elimination', closedBy: 1, activePrivate: null, participants: [participant(0, { eliminated: true }), participant(2, { seat: 1 })] }),
      [ev.roll(1), ev.conquest(1, 0), eliminated(0, 1), ev.won(1)],
    );
    const t = await openGamePage({ server });
    expect(t.q('[data-testid="loss-modal"]')!.textContent).toContain('Ana, has perdido');
    expect(t.q('[data-testid="game-over"]')).toBeNull(); // one modal at a time: the announcement waits for "Entendido"
    await t.press('Entendido', t.q('[data-testid="loss-modal"]'));
    expect(t.q('[data-testid="loss-modal"]')).toBeNull();
    expect(t.api.botTurn).toHaveBeenCalledTimes(1);
    expect(t.clock.pending).toBe(0);
    expect(t.q('[data-testid="game-over"]')!.textContent).toContain('Cora ha ganado');
    expect(t.q('[data-testid="game-content"]')!.hasAttribute('inert')).toBe(true);
    await t.press('Ver estadísticas', t.q('[data-testid="game-over"]'));
    expect(t.q('[data-testid="finished"]')).toBeTruthy();
  });

  it('when a human also fulfils the mission in the same action, the loss comes first and the decision after it', async () => {
    const t = await openGamePage({ game: withAna(7, { phase: 'Attack' }), legal: ATTACK_MOVES });
    await t.start();
    t.store.applyGame(
      withAna(8, { phase: 'Attack', participants: [participant(0), participant(1, { eliminated: true }), participant(2)], activePrivate: ana() }),
      [ev.conquest(0, 1), eliminated(1, 0)],
    );
    await t.settle();
    expect(t.q('[data-testid="loss-modal"]')).toBeTruthy();
    expect(t.q('[role="alertdialog"]')).toBeNull();
    await t.press('Entendido', t.q('[data-testid="loss-modal"]'));
    expect(t.q('[role="alertdialog"]')).toBeTruthy();
  });
});
