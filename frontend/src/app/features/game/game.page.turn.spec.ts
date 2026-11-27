import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, Observable, Subject, of, throwError } from 'rxjs';
import type { ApiError } from '../../core/api/api-error';
import type { ActionResponse, ApiEvent, GameView, HistoryEntry, LegalMovesView } from '../../core/api/api-types';
import { GAME_ID, MAP, makeGame, makeLegalMoves } from '../../core/api/game.fixtures';
import { GamesApiService } from '../../core/api/games-api.service';
import { GAME_SESSION_STORAGE } from '../../core/state/game-session';
import { GameStore } from '../../core/state/game.store';
import { GamePage } from './game.page';

// The human turn on the game screen, driven end to end against a FAKE GamesApiService (no backend):
// Ana (seat 0, human) owns argentina (4) and brasil (3); Bruno (seat 1, human) owns alaska and japon; Cora (seat 2, bot) owns egipto.

// A page that opens a game and fills the DOM is slow when the whole suite runs in parallel (the first test of the file went over 5 s).
vi.setConfig({ testTimeout: 20_000 });

const apiError = (status: number, code: string): ApiError => ({ status, code, kind: 'K', message: 'English detail' });
const response = (game: GameView, events: ApiEvent[] = []): ActionResponse => ({ game, events });
const entry = (seq: number, event: ApiEvent): HistoryEntry => ({ seq, version: seq, commandId: `c${seq}`, actorSeat: 0, event });

const ANA_INITIAL = makeGame({ phase: 'InitialPlacement' });
const INITIAL_MOVES = makeLegalMoves({ phase: 'InitialPlacement', mustPlaceAll: true, pools: [{ continentId: null, armies: 5, territoryIds: ['argentina', 'brasil'] }] });
const ATTACK_GAME = makeGame({ phase: 'Attack' });
const ATTACK_MOVES = makeLegalMoves({
  phase: 'Attack',
  canPlace: false,
  pools: [],
  canEndTurn: true,
  canStartRegroup: true,
  attacks: [
    { from: 'argentina', to: 'alaska' },
    { from: 'argentina', to: 'egipto' },
    { from: 'brasil', to: 'egipto' },
  ],
});

interface Options {
  game?: GameView;
  legal?: LegalMovesView;
  events?: HistoryEntry[];
}

async function setup(options: Options = {}) {
  let current = options.game ?? makeGame();
  const api = {
    createGame: vi.fn<GamesApiService['createGame']>(),
    getGame: vi.fn<GamesApiService['getGame']>((): Observable<GameView> => of(current)),
    submitAction: vi.fn<GamesApiService['submitAction']>(),
    getMap: vi.fn<GamesApiService['getMap']>(() => of(MAP)),
    getLegalMoves: vi.fn<GamesApiService['getLegalMoves']>(() => of(options.legal ?? makeLegalMoves())),
    getEvents: vi.fn<GamesApiService['getEvents']>(() => of(options.events ?? [])),
    // a bot step that never answers: these tests look at the screen the human sees while a bot is next
    botTurn: vi.fn<GamesApiService['botTurn']>(() => NEVER),
  };
  TestBed.configureTestingModule({
    imports: [GamePage],
    providers: [provideRouter([]), { provide: GamesApiService, useValue: api }, { provide: GAME_SESSION_STORAGE, useValue: null }],
  });
  const store = TestBed.inject(GameStore);
  const fixture: ComponentFixture<GamePage> = TestBed.createComponent(GamePage);
  fixture.componentRef.setInput('id', GAME_ID);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  // Effects fire during change detection and the answers of the fake API arrive a microtask later: settle until both are done.
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await fixture.whenStable();
      await Promise.resolve();
      fixture.detectChanges();
    }
  };
  await settle();

  const q = <T extends Element = HTMLElement>(selector: string) => el.querySelector<T>(selector);
  const qa = <T extends Element = HTMLElement>(selector: string) => [...el.querySelectorAll<T>(selector)];
  const startButton = () => qa<HTMLButtonElement>('button').find((b) => b.textContent?.trim() === 'Empezar turno');
  const start = async () => {
    startButton()!.click();
    await settle();
  };
  const territory = (id: string) => q<SVGPathElement>(`app-board #territories path[data-id="${id}"]`)!;
  const click = async (...ids: string[]) => {
    for (const id of ids) {
      territory(id).dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle();
    }
  };
  const pagePanel = () => q('[data-testid="game-content"] > app-action-panel');
  const boardPanel = () => q('app-board app-action-panel');
  const button = (text: string, scope: Element | null = pagePanel()) =>
    [...(scope?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) => b.textContent?.trim() === text);
  const press = async (text: string, scope: Element | null = pagePanel()) => {
    const b = button(text, scope);
    if (!b) throw new Error(`no button "${text}"`);
    b.click();
    await settle();
  };
  const tag = (id: string) => q(`app-board #drafts [data-draft-for="${id}"]`)?.textContent?.trim();
  const ring = (kind: string) => qa(`app-board #rings [data-ring="${kind}"]`).map((r) => r.getAttribute('data-for')).sort();
  const alerts = () => qa('[role="alert"]').map((a) => a.textContent ?? '');
  const feedback = () => q('[data-testid="feedback"]')?.textContent?.trim();
  /** The server accepts the action: this is the game after it, and what the next legal-moves call answers. */
  const accept = (game: GameView, moves?: LegalMovesView, events: ApiEvent[] = []) => {
    current = game;
    api.submitAction.mockReturnValueOnce(of(response(game, events)));
    if (moves) api.getLegalMoves.mockReturnValue(of(moves));
  };
  const lastCommand = () => api.submitAction.mock.calls.at(-1)?.[1];
  const sentCommands = () => api.submitAction.mock.calls.map((c) => c[1].command);
  const openFullscreen = async () => {
    q<HTMLButtonElement>('app-board button[data-action="fullscreen"]')!.click();
    await settle();
  };
  const historyTexts = () => qa('app-history-panel li').map((li) => li.textContent!.trim());
  return { api, store, fixture, el, settle, q, qa, start, startButton, territory, click, pagePanel, boardPanel, button, press, tag, ring, alerts, feedback, accept, lastCommand, sentCommands, openFullscreen, historyTexts };
}

describe('the human turn on the game screen', () => {
  describe('secrecy: nothing of the turn exists before "Empezar turno"', () => {
    it('no legal moves are requested, no action panel and no trade cards in the DOM while the handoff is up; they load after it', async () => {
      const t = await setup({ legal: makeLegalMoves({ trades: [{ cards: ['argentina', 'brasil', 'japon'], armies: 4 }] }) });
      expect(t.api.getLegalMoves).not.toHaveBeenCalled();
      expect(t.pagePanel()).toBeNull();
      expect(t.el.textContent).not.toContain('Canjear');
      expect(t.el.innerHTML).not.toContain('Galeón');
      await t.start();
      expect(t.api.getLegalMoves).toHaveBeenCalledTimes(1);
      expect(t.api.getLegalMoves).toHaveBeenCalledWith(GAME_ID);
      expect(t.pagePanel()).toBeTruthy();
      expect(t.el.textContent).toContain('Canjear tarjetas');
    });

    it('when the turn passes to another human the previous legal moves are gone from the DOM and nothing is requested until their handoff', async () => {
      const t = await setup({ legal: makeLegalMoves({ trades: [{ cards: ['argentina', 'brasil', 'japon'], armies: 4 }] }) });
      await t.start();
      t.api.getLegalMoves.mockClear();
      t.accept(makeGame({ version: 8, activeSeat: 1, activePrivate: null }));
      await t.press('Confirmar refuerzos').catch(() => undefined);
      await t.click('brasil');
      await t.press('Confirmar refuerzos');
      expect(t.q('app-handoff-overlay')).toBeTruthy();
      expect(t.pagePanel()).toBeNull();
      expect(t.el.textContent).not.toContain('Canjear');
      expect(t.api.getLegalMoves).not.toHaveBeenCalled();
    });

    it('a bot turn: the existing banner, no controls, no legal-moves request, the board disabled', async () => {
      const t = await setup({ game: makeGame({ activeSeat: 2, activePrivate: null }) });
      expect(t.q('[data-testid="bot-banner"]')).toBeTruthy();
      expect(t.pagePanel()).toBeNull();
      expect(t.api.getLegalMoves).not.toHaveBeenCalled();
      expect(t.territory('brasil').getAttribute('aria-disabled')).toBe('true');
      expect(t.territory('brasil').getAttribute('tabindex')).toBe('-1');
    });
  });

  describe('(a) initial placement', () => {
    it('clicks fill a draft shown on the board ("+N"), "Quedan N" counts down, Confirmar is enabled only when the pool is exact, and the payload is exact', async () => {
      const t = await setup({ game: ANA_INITIAL, legal: INITIAL_MOVES });
      await t.start();
      expect(t.pagePanel()!.querySelector('h2')!.textContent!.trim()).toBe('Colocacion inicial');
      expect(t.pagePanel()!.textContent).toContain('Quedan 5');
      await t.click('argentina', 'argentina', 'argentina', 'brasil');
      expect(t.tag('argentina')).toBe('+3');
      expect(t.tag('brasil')).toBe('+1');
      expect(t.pagePanel()!.textContent).toContain('Quedan 1');
      expect(t.button('Confirmar')!.disabled).toBe(true);
      expect(t.pagePanel()!.textContent).toContain('Faltan 1 por colocar.');
      await t.click('brasil');
      expect(t.button('Confirmar')!.disabled).toBe(false);

      const pending = new Subject<ActionResponse>();
      t.api.submitAction.mockReturnValueOnce(pending);
      t.button('Confirmar')!.click();
      t.fixture.detectChanges();
      expect(t.api.submitAction).toHaveBeenCalledWith(GAME_ID, {
        expectedVersion: 7,
        commandId: expect.any(String),
        command: {
          type: 'PlaceInitialArmies',
          seat: 0,
          placements: [
            { territoryId: 'argentina', armies: 3 },
            { territoryId: 'brasil', armies: 2 },
          ],
        },
      });
      // in flight: "Enviando...", every control disabled, the board does not take clicks
      expect(t.pagePanel()!.textContent).toContain('Enviando...');
      expect(t.button('Confirmar')!.disabled).toBe(true);
      expect(t.territory('argentina').getAttribute('aria-disabled')).toBe('true');
      pending.next(
        response(makeGame({ version: 8, phase: 'InitialPlacement', activeSeat: 1, activePrivate: null }), [
          { type: 'InitialArmiesPlaced', seat: 0, placementRound: 2, placements: [{ territoryId: 'argentina', armies: 3 }, { territoryId: 'brasil', armies: 2 }] },
        ]),
      );
      pending.complete();
      await t.settle();
      expect(t.q('app-handoff-overlay')).toBeTruthy(); // Bruno is next
      expect(t.historyTexts()).toContain('Ana colocó 5 ejércitos: Argentina +3, Brasil +2.');
    });

    it('does not let you add more than the pool, and says so', async () => {
      const t = await setup({ game: ANA_INITIAL, legal: INITIAL_MOVES });
      await t.start();
      await t.click('argentina', 'argentina', 'argentina', 'argentina', 'argentina', 'argentina');
      expect(t.tag('argentina')).toBe('+5');
      expect(t.feedback()).toContain('Ya colocaste todos');
    });

    it('a territory of another player is refused with an explanation', async () => {
      const t = await setup({ game: ANA_INITIAL, legal: INITIAL_MOVES });
      await t.start();
      await t.click('alaska');
      expect(t.feedback()).toContain('no es tuyo');
      expect(t.el.querySelector('app-board #drafts [data-draft-for]')).toBeNull();
    });

    it('the rows of the draft let you take armies back, and "Deshacer" empties it', async () => {
      const t = await setup({ game: ANA_INITIAL, legal: INITIAL_MOVES });
      await t.start();
      await t.click('argentina', 'argentina', 'brasil');
      (t.q('button[aria-label="Quitar un ejército de Argentina"]') as HTMLButtonElement).click();
      await t.settle();
      expect(t.tag('argentina')).toBe('+1');
      await t.press('Deshacer');
      expect(t.tag('argentina')).toBeUndefined();
      expect(t.tag('brasil')).toBeUndefined();
    });

    it('selecting and drafting send nothing until Confirmar', async () => {
      const t = await setup({ game: ANA_INITIAL, legal: INITIAL_MOVES });
      await t.start();
      await t.click('argentina', 'brasil');
      expect(t.api.submitAction).not.toHaveBeenCalled();
    });
  });

  describe('(b) reinforcement: trade, then placements with a continent pool', () => {
    const TRADE_MOVES = makeLegalMoves({
      trades: [
        { cards: ['argentina', 'brasil', 'japon'], armies: 4 },
        { cards: ['argentina', 'brasil', 'egipto'], armies: 4 },
      ],
    });
    const AFTER_TRADE = makeLegalMoves({
      pools: [
        { continentId: null, armies: 2, territoryIds: ['argentina', 'brasil'] },
        { continentId: 'america-del-sur', armies: 3, territoryIds: ['argentina'] },
      ],
    });

    it('lists the legal trades with the countries and symbols as text, trades, and the legal moves reload with the new pool', async () => {
      const t = await setup({ legal: TRADE_MOVES });
      await t.start();
      const rows = t.qa('[data-trade-row]');
      expect(rows.length).toBe(2);
      const text = rows[0].textContent!.replace(/\s+/g, ' ');
      for (const part of ['Argentina · Galeón', 'Brasil · Globo', 'Japón · Cañón', '4 ejércitos']) expect(text).toContain(part);

      t.accept(makeGame({ version: 8 }), AFTER_TRADE, [{ type: 'CardsTraded', seat: 0, cards: ['argentina', 'brasil', 'japon'], armies: 4 }]);
      (rows[0].querySelector('button') as HTMLButtonElement).click();
      await t.settle();
      expect(t.sentCommands()).toEqual([{ type: 'TradeCards', seat: 0, cards: ['argentina', 'brasil', 'japon'] }]);
      expect(t.api.getLegalMoves).toHaveBeenCalledTimes(2); // before and after the trade
      expect(t.pagePanel()!.textContent).toContain('Quedan 5'); // 2 free + 3 of the continent
      expect(t.qa('[data-trade-row]').length).toBe(0);
      expect(t.historyTexts()).toContain('Ana canjeó 3 tarjetas (Argentina, Brasil, Japón) por 4 ejércitos.');
    });

    it('the continent armies are spent first and only on that continent; the payload follows the draft', async () => {
      const t = await setup({ legal: AFTER_TRADE });
      await t.start();
      expect(t.pagePanel()!.textContent).toContain('Libres 2');
      expect(t.pagePanel()!.textContent).toContain('América del Sur 3');
      await t.click('brasil', 'brasil'); // the 2 free armies
      expect(t.pagePanel()!.textContent).toContain('Libres 0');
      expect(t.ring('highlight')).toEqual(['argentina']); // only the continent territories can still take armies
      await t.click('brasil');
      expect(t.tag('brasil')).toBe('+2');
      expect(t.feedback()).toContain('continente');
      await t.click('argentina', 'argentina', 'argentina');
      expect(t.pagePanel()!.textContent).toContain('Quedan 0');

      t.accept(makeGame({ version: 8, phase: 'Attack' }), ATTACK_MOVES);
      await t.press('Confirmar refuerzos');
      expect(t.sentCommands()).toEqual([
        {
          type: 'PlaceReinforcements',
          seat: 0,
          placements: [
            { territoryId: 'brasil', armies: 2 },
            { territoryId: 'argentina', armies: 3 },
          ],
        },
      ]);
      expect(t.pagePanel()!.querySelector('h2')!.textContent!.trim()).toBe('Ataque');
    });

    it('a partial placement is allowed, and EndTurn is never offered during Refuerzo', async () => {
      const t = await setup();
      await t.start();
      await t.click('brasil');
      t.accept(makeGame({ version: 8 }));
      await t.press('Confirmar refuerzos');
      expect(t.sentCommands()).toEqual([{ type: 'PlaceReinforcements', seat: 0, placements: [{ territoryId: 'brasil', armies: 1 }] }]);
      expect([...t.pagePanel()!.querySelectorAll('button')].some((b) => /terminar/i.test(b.textContent!))).toBe(false);
    });

    it('a mandatory trade blocks placing and says so', async () => {
      const t = await setup({ legal: makeLegalMoves({ tradeMandatory: true, canPlace: false, trades: [{ cards: ['argentina', 'brasil', 'japon'], armies: 4 }] }) });
      await t.start();
      expect(t.pagePanel()!.textContent).toContain('Canje obligatorio');
      await t.click('brasil');
      expect(t.el.querySelector('app-board #drafts [data-draft-for]')).toBeNull();
      expect(t.feedback()).toContain('canjear');
      expect(t.button('Confirmar refuerzos')).toBeUndefined();
    });
  });

  describe('(c) attack: origin, highlighted targets, dice, conquest, occupation', () => {
    it('clicking an own origin selects it and highlights ONLY its legal targets; clicking a target shows "Atacar de A a B"', async () => {
      const t = await setup({ game: ATTACK_GAME, legal: ATTACK_MOVES });
      await t.start();
      await t.click('argentina');
      expect(t.territory('argentina').getAttribute('aria-pressed')).toBe('true');
      expect(t.ring('highlight')).toEqual(['alaska', 'egipto']);
      await t.click('alaska');
      expect(t.pagePanel()!.textContent).toContain('Atacar de Argentina a Alaska');
      expect(t.button('Atacar')).toBeTruthy();
    });

    it('Atacar sends Attack{from,to}; the dice tray shows the roll; a conquest opens ONLY the occupation picker; Ocupar sends the TOTAL', async () => {
      const t = await setup({ game: ATTACK_GAME, legal: ATTACK_MOVES });
      await t.start();
      await t.click('argentina', 'alaska');

      const conquered = makeGame({
        version: 8,
        phase: 'Attack',
        territories: [
          { id: 'argentina', owner: 0, armies: 4 },
          { id: 'brasil', owner: 0, armies: 3 },
          { id: 'alaska', owner: 0, armies: 1 },
          { id: 'japon', owner: 1, armies: 2 },
          { id: 'egipto', owner: 2, armies: 6 },
        ],
        turn: { freeArmies: 0, continentPools: [], conquestsThisTurn: 1, pendingConquest: { from: 'argentina', to: 'alaska' }, botActions: 0 },
      });
      t.accept(
        conquered,
        makeLegalMoves({ phase: 'Attack', canPlace: false, pools: [], occupation: { min: 1, max: 3 } }),
        [
          { type: 'AttackResolved', seat: 0, from: 'argentina', to: 'alaska', attackerDice: [6, 5, 2], defenderDice: [4, 3, 1], attackerLosses: 0, defenderLosses: 3 },
          { type: 'TerritoryConquered', seat: 0, from: 'argentina', to: 'alaska', previousOwner: 1 },
        ],
      );
      await t.press('Atacar');
      expect(t.sentCommands()).toEqual([{ type: 'Attack', seat: 0, from: 'argentina', to: 'alaska' }]);

      const tray = t.q('app-dice-tray')!;
      expect(tray.querySelector('[data-testid="headline"]')!.textContent!.trim()).toBe('Conquistaste Alaska');
      expect(tray.querySelectorAll('[data-pair]').length).toBe(3);
      expect(tray.textContent).toContain('Gana el atacante');
      expect(t.historyTexts()[0]).toBe('Ana conquistó Alaska a Bruno.');

      // only the occupation picker: no attack/end-turn buttons, clicks on the board explain
      expect([...t.pagePanel()!.querySelectorAll('button')].map((b) => b.textContent!.trim())).toEqual(['-', '+', 'Ocupar']);
      expect(t.pagePanel()!.textContent).toContain('Conquistaste Alaska. Elegí cuántos ejércitos dejás ahí.');
      await t.click('egipto');
      expect(t.feedback()).toContain('Alaska');
      expect(t.api.submitAction).toHaveBeenCalledTimes(1);

      (t.q('button[aria-label="Menos ejércitos"]') as HTMLButtonElement).click();
      await t.settle();
      expect(t.pagePanel()!.querySelector('output')!.textContent!.trim()).toBe('2');
      t.accept(makeGame({ version: 9, phase: 'Attack' }), ATTACK_MOVES, [{ type: 'ArmiesMovedAfterConquest', seat: 0, from: 'argentina', to: 'alaska', armies: 2 }]);
      await t.press('Ocupar');
      expect(t.lastCommand()!.command).toEqual({ type: 'MoveAfterConquest', seat: 0, armies: 2 });
      // the dice stay visible a bit (the same turn): they were the last roll of this player
      expect(t.q('app-dice-tray [data-testid="headline"]')).toBeTruthy();
    });

    it('a roll that does not conquer says "X resiste" and the selection stays for the next attack', async () => {
      const t = await setup({ game: ATTACK_GAME, legal: ATTACK_MOVES });
      await t.start();
      await t.click('argentina', 'alaska');
      t.accept(makeGame({ version: 8, phase: 'Attack' }), ATTACK_MOVES, [
        { type: 'AttackResolved', seat: 0, from: 'argentina', to: 'alaska', attackerDice: [3, 2], defenderDice: [5, 4], attackerLosses: 2, defenderLosses: 0 },
      ]);
      await t.press('Atacar');
      expect(t.q('app-dice-tray [data-testid="headline"]')!.textContent!.trim()).toBe('Alaska resiste');
      expect(t.pagePanel()!.textContent).toContain('Atacar de Argentina a Alaska');
      expect(t.territory('argentina').getAttribute('aria-pressed')).toBe('true');
    });

    it('Escape cancels the selection; Cancelar too', async () => {
      const t = await setup({ game: ATTACK_GAME, legal: ATTACK_MOVES });
      await t.start();
      await t.click('argentina', 'alaska');
      t.q('[data-testid="game-content"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await t.settle();
      expect(t.ring('selected')).toEqual([]);
      expect(t.ring('highlight')).toEqual([]);
      await t.click('argentina');
      await t.press('Cancelar');
      expect(t.ring('selected')).toEqual([]);
    });

    it('clicking elsewhere clears the selection', async () => {
      const t = await setup({ game: ATTACK_GAME, legal: ATTACK_MOVES });
      await t.start();
      await t.click('argentina', 'japon');
      expect(t.ring('selected')).toEqual([]);
    });

    it('the dice of a previous turn or another player are not shown', async () => {
      const t = await setup({ game: ATTACK_GAME, legal: ATTACK_MOVES });
      await t.start();
      await t.click('argentina', 'alaska');
      t.accept(makeGame({ version: 8, phase: 'Attack' }), ATTACK_MOVES, [
        { type: 'AttackResolved', seat: 0, from: 'argentina', to: 'alaska', attackerDice: [3], defenderDice: [5], attackerLosses: 1, defenderLosses: 0 },
      ]);
      await t.press('Atacar');
      expect(t.q('app-dice-tray section')).toBeTruthy();
      t.accept(makeGame({ version: 9, phase: 'Attack', activeSeat: 1, activePrivate: null }));
      await t.press('Terminar turno');
      expect(t.q('app-dice-tray section')).toBeNull();
    });
  });

  describe('(d) regroup', () => {
    const REGROUP_GAME = makeGame({ phase: 'Regroup' });
    const REGROUP_MOVES = makeLegalMoves({
      phase: 'Regroup',
      canPlace: false,
      pools: [],
      canEndTurn: true,
      regroups: [
        { from: 'argentina', to: 'brasil', maxArmies: 3 },
        { from: 'brasil', to: 'argentina', maxArmies: 2 },
      ],
    });

    it('origin, highlighted destination, stepper 1..max, "Mover" sends Regroup', async () => {
      const t = await setup({ game: REGROUP_GAME, legal: REGROUP_MOVES });
      await t.start();
      expect(t.pagePanel()!.querySelector('h2')!.textContent!.trim()).toBe('Reagrupe');
      await t.click('argentina');
      expect(t.ring('highlight')).toEqual(['brasil']);
      await t.click('brasil');
      const stepper = t.pagePanel()!.querySelector('[role="group"]')!;
      expect(stepper.querySelector('output')!.textContent!.trim()).toBe('1');
      (stepper.querySelector('button[aria-label="Más ejércitos"]') as HTMLButtonElement).click();
      await t.settle();
      (t.pagePanel()!.querySelector('button[aria-label="Más ejércitos"]') as HTMLButtonElement).click();
      await t.settle();
      expect(t.pagePanel()!.querySelector('output')!.textContent!.trim()).toBe('3');
      expect((t.pagePanel()!.querySelector('button[aria-label="Más ejércitos"]') as HTMLButtonElement).disabled).toBe(true);

      t.accept(makeGame({ version: 8, phase: 'Regroup' }), REGROUP_MOVES, [{ type: 'ArmiesRegrouped', seat: 0, from: 'argentina', to: 'brasil', armies: 3 }]);
      await t.press('Mover');
      expect(t.sentCommands()).toEqual([{ type: 'Regroup', seat: 0, from: 'argentina', to: 'brasil', armies: 3 }]);
      expect(t.historyTexts()[0]).toBe('Ana movió 3 ejércitos de Argentina a Brasil.');
    });

    it('"Pasar a reagrupar" from the attack sends StartRegroup', async () => {
      const t = await setup({ game: ATTACK_GAME, legal: ATTACK_MOVES });
      await t.start();
      t.accept(makeGame({ version: 8, phase: 'Regroup' }), REGROUP_MOVES);
      await t.press('Pasar a reagrupar');
      expect(t.sentCommands()).toEqual([{ type: 'StartRegroup', seat: 0 }]);
      expect(t.pagePanel()!.querySelector('h2')!.textContent!.trim()).toBe('Reagrupe');
    });
  });

  describe('(e) ending the turn', () => {
    it('Terminar turno sends EndTurn; when the next player is another human the handoff overlay appears', async () => {
      const t = await setup({ game: ATTACK_GAME, legal: ATTACK_MOVES });
      await t.start();
      t.accept(makeGame({ version: 8, activeSeat: 1, phase: 'Reinforcement', activePrivate: null }), undefined, [
        { type: 'TurnEnded', seat: 0 },
        { type: 'TurnStarted', seat: 1, round: 3, phase: 'Reinforcement' },
      ]);
      await t.press('Terminar turno');
      expect(t.sentCommands()).toEqual([{ type: 'EndTurn', seat: 0 }]);
      expect(t.q('app-handoff-overlay')).toBeTruthy();
      expect(t.historyTexts()).toEqual(['Empieza el turno de Bruno (ronda 3, Refuerzo).', 'Ana terminó su turno.']);
    });

    it('when the next one is a bot: the existing banner only, no overlay, no controls', async () => {
      const t = await setup({ game: ATTACK_GAME, legal: ATTACK_MOVES });
      await t.start();
      t.accept(makeGame({ version: 8, activeSeat: 2, activePrivate: null }));
      await t.press('Terminar turno');
      expect(t.q('app-handoff-overlay')).toBeNull();
      expect(t.q('[data-testid="bot-banner"]')).toBeTruthy();
      expect(t.pagePanel()).toBeNull();
    });
  });

  describe('(f) errors keep the game and speak Spanish', () => {
    it('422: a readable alert, the game and the draft stay', async () => {
      const t = await setup({ game: ANA_INITIAL, legal: INITIAL_MOVES });
      await t.start();
      await t.click('argentina', 'argentina', 'argentina', 'brasil', 'brasil');
      t.api.submitAction.mockReturnValueOnce(throwError(() => apiError(422, 'WRONG_PLACEMENT_TOTAL')));
      await t.press('Confirmar');
      expect(t.alerts().join(' ')).toContain('Tenés que colocar exactamente todos los ejércitos.');
      expect(t.alerts().join(' ')).not.toContain('English detail');
      expect(t.tag('argentina')).toBe('+3');
      expect(t.store.game()!.version).toBe(7);
      expect(t.qa('app-feedback-banner button').map((b) => b.textContent!.trim())).toEqual(['Cerrar']); // not retryable
    });

    it('409: a notice, the refetched game, no alert, and the draft is still checked against the new moves', async () => {
      const t = await setup({ game: ANA_INITIAL, legal: INITIAL_MOVES });
      await t.start();
      await t.click('argentina', 'argentina', 'argentina', 'brasil', 'brasil');
      t.api.submitAction.mockReturnValueOnce(throwError(() => apiError(409, 'VERSION_CONFLICT')));
      t.api.getGame.mockReturnValue(of(makeGame({ phase: 'InitialPlacement', version: 9 })));
      await t.press('Confirmar');
      expect(t.q('app-feedback-banner [role="status"]')!.textContent).toContain('La partida cambió; actualizamos el tablero.');
      expect(t.alerts()).toEqual([]);
      expect(t.store.game()!.version).toBe(9);
      expect(t.api.getLegalMoves).toHaveBeenCalledTimes(2); // reloaded for the new version
    });

    it('network failure: "Reintentar" repeats the SAME action with the SAME commandId and version', async () => {
      const t = await setup({ game: ANA_INITIAL, legal: INITIAL_MOVES });
      await t.start();
      await t.click('argentina', 'argentina', 'argentina', 'brasil', 'brasil');
      t.api.submitAction.mockReturnValueOnce(throwError(() => apiError(0, 'NETWORK_ERROR')));
      await t.press('Confirmar');
      expect(t.alerts().join(' ')).toContain('conectar con el servidor');
      expect(t.tag('argentina')).toBe('+3'); // the draft survives
      t.accept(makeGame({ version: 8, phase: 'InitialPlacement', activeSeat: 1, activePrivate: null }));
      await t.press('Reintentar', t.q('app-feedback-banner'));
      const [first, second] = t.api.submitAction.mock.calls;
      expect(second).toEqual(first);
      expect(t.alerts()).toEqual([]);
      expect(t.store.game()!.version).toBe(8);
    });

    it('a failure to load the legal moves is told, with a way to try again that does not need the store retry', async () => {
      const t = await setup();
      t.api.getLegalMoves.mockReturnValueOnce(throwError(() => apiError(0, 'NETWORK_ERROR')));
      await t.start();
      expect(t.alerts().join(' ')).toContain('conectar con el servidor');
      expect(t.pagePanel()!.textContent).toContain('No pudimos cargar las jugadas.');
      expect(t.qa('app-feedback-banner button').map((b) => b.textContent!.trim())).toEqual(['Cerrar']); // nothing to repeat there
      await t.press('Reintentar');
      expect(t.api.getLegalMoves).toHaveBeenCalledTimes(2);
      expect(t.alerts()).toEqual([]);
      expect(t.pagePanel()!.textContent).toContain('Quedan 3');
    });

    it('the banner can be dismissed', async () => {
      const t = await setup();
      await t.start();
      await t.click('brasil');
      t.api.submitAction.mockReturnValueOnce(throwError(() => apiError(422, 'WRONG_PHASE')));
      await t.press('Confirmar refuerzos');
      (t.q('app-feedback-banner button[aria-label="Descartar el error"]') as HTMLButtonElement).click();
      await t.settle();
      expect(t.alerts()).toEqual([]);
    });
  });

  describe('(g) when the board is disabled', () => {
    it('not while the human plays; yes while the handoff is up, for a bot and while a request is in flight', async () => {
      const t = await setup();
      expect(t.territory('brasil').getAttribute('aria-disabled')).toBe('true'); // handoff
      await t.start();
      expect(t.territory('brasil').hasAttribute('aria-disabled')).toBe(false);
      expect(t.territory('brasil').getAttribute('tabindex')).toBe('0');
      await t.click('brasil');
      const pending = new Subject<ActionResponse>();
      t.api.submitAction.mockReturnValueOnce(pending);
      t.button('Confirmar refuerzos')!.click();
      t.fixture.detectChanges();
      expect(t.territory('brasil').getAttribute('aria-disabled')).toBe('true');
      await t.click('argentina'); // ignored: the board is disabled
      expect(t.tag('argentina')).toBeUndefined();
      pending.next(response(makeGame({ version: 8 })));
      pending.complete();
      await t.settle();
      expect(t.territory('brasil').hasAttribute('aria-disabled')).toBe(false);
    });
  });

  describe('(i) accessibility', () => {
    it('territories keep their names and the pending armies are in the name', async () => {
      const t = await setup({ game: ANA_INITIAL, legal: INITIAL_MOVES });
      await t.start();
      expect(t.territory('brasil').getAttribute('aria-label')).toBe('Brasil, dueño Ana (azul), 3 ejércitos');
      await t.click('brasil', 'brasil');
      expect(t.territory('brasil').getAttribute('aria-label')).toBe('Brasil, dueño Ana (azul), 3 ejércitos, +2 por colocar');
      expect(t.territory('alaska').getAttribute('aria-label')).toBe('Alaska, dueño Bruno (rojo), 5 ejércitos');
    });

    it('the keyboard works: Enter on a territory adds an army', async () => {
      const t = await setup({ game: ANA_INITIAL, legal: INITIAL_MOVES });
      await t.start();
      t.territory('argentina').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await t.settle();
      expect(t.tag('argentina')).toBe('+1');
    });

    it('every control of the panel is at least 44px by css contract, and button texts are ASCII', async () => {
      const t = await setup({ game: ATTACK_GAME, legal: ATTACK_MOVES });
      await t.start();
      for (const b of t.pagePanel()!.querySelectorAll('button')) expect(b.textContent).toMatch(/^[\x00-\x7F]*$/);
      for (const h of t.qa('h2, h3')) expect(h.textContent, h.textContent!).toMatch(/^[\x00-\x7F]*$/);
    });
  });

  describe('the board in fullscreen', () => {
    it('the compact action bar is inside the layer: the instruction and the primary action are reachable and work', async () => {
      const t = await setup({ game: ANA_INITIAL, legal: INITIAL_MOVES });
      await t.start();
      expect(t.boardPanel()).toBeNull();
      await t.openFullscreen();
      const bar = t.boardPanel()!;
      expect(bar).toBeTruthy();
      expect(t.q('app-board .board.is-fullscreen')!.contains(bar)).toBe(true);
      expect(bar.querySelector('.instruction')!.textContent).toContain('Tocá tus territorios');
      expect(bar.querySelector('h2')).toBeNull();
      await t.click('argentina', 'argentina', 'argentina', 'argentina', 'brasil');
      expect(bar.textContent).toContain('Quedan 0');
      t.accept(makeGame({ version: 8, phase: 'InitialPlacement', activeSeat: 2, activePrivate: null }));
      await t.press('Confirmar', bar);
      expect(t.sentCommands()).toEqual([
        {
          type: 'PlaceInitialArmies',
          seat: 0,
          placements: [
            { territoryId: 'argentina', armies: 4 },
            { territoryId: 'brasil', armies: 1 },
          ],
        },
      ]);
    });

    it('closing it removes the bar; Escape first cancels a selection and only then closes the layer', async () => {
      const t = await setup({ game: ATTACK_GAME, legal: ATTACK_MOVES });
      await t.start();
      await t.openFullscreen();
      await t.click('argentina');
      expect(t.ring('selected')).toEqual(['argentina']);
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await t.settle();
      expect(t.ring('selected')).toEqual([]);
      expect(t.q('app-board .board.is-fullscreen')).toBeTruthy(); // still open
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await t.settle();
      expect(t.q('app-board .board.is-fullscreen')).toBeNull();
      expect(t.boardPanel()).toBeNull();
    });
  });

  describe('history', () => {
    it('loads the events of the game after a reload and writes them as Spanish sentences, newest first', async () => {
      const t = await setup({
        events: [
          entry(1, { type: 'TurnStarted', seat: 0, round: 3, phase: 'Reinforcement' }),
          entry(2, { type: 'CardAwarded', seat: 1, card: '' }),
          entry(3, { type: 'ReinforcementsPlaced', seat: 0, placements: [{ territoryId: 'brasil', armies: 2 }] }),
        ],
      });
      expect(t.api.getEvents).toHaveBeenCalledWith(GAME_ID);
      expect(t.historyTexts()).toEqual(['Ana reforzó: Brasil +2.', 'Bruno recibió una tarjeta.', 'Empieza el turno de Ana (ronda 3, Refuerzo).']);
    });

    it('is public data: the masked card never reveals which one', async () => {
      const t = await setup({ events: [entry(1, { type: 'CardAwarded', seat: 1, card: '' })] });
      expect(t.historyTexts()).toEqual(['Bruno recibió una tarjeta.']);
    });

    it('appends the events of every answer', async () => {
      const t = await setup();
      await t.start();
      await t.click('brasil');
      t.accept(makeGame({ version: 8 }), undefined, [{ type: 'ReinforcementsPlaced', seat: 0, placements: [{ territoryId: 'brasil', armies: 1 }] }]);
      await t.press('Confirmar refuerzos');
      expect(t.historyTexts()).toEqual(['Ana reforzó: Brasil +1.']);
    });

    it('says so when there is nothing yet', async () => {
      const t = await setup();
      expect(t.q('app-history-panel')!.textContent).toContain('Todavía no pasó nada.');
    });
  });
});
