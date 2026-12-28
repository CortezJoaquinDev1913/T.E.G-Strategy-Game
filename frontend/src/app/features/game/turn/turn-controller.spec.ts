import { signal } from '@angular/core';
import type { ApiCommand, GameView, LegalMovesView, MapView } from '../../../core/api/api-types';
import { MAP, makeGame, makeLegalMoves } from '../../../core/api/game.fixtures';
import { TurnController } from './turn-controller';
import type { PanelAction, PanelButton } from './turn-types';

// Ana (seat 0, human, active) owns argentina (4) and brasil (3); Bruno owns alaska and japon; Cora (bot) owns egipto.

interface Options {
  game?: Partial<GameView>;
  legal?: Partial<LegalMovesView> | null;
  active?: boolean;
  map?: MapView | null;
}

function harness(options: Options = {}) {
  const game = signal<GameView | null>(makeGame(options.game));
  const legal = signal<LegalMovesView | null>(options.legal === null ? null : makeLegalMoves(options.legal));
  const active = signal(options.active ?? true);
  const submitting = signal(false);
  const loading = signal(false);
  const failed = signal(false);
  const map = signal<MapView | null>(options.map === undefined ? MAP : options.map);
  const sent: ApiCommand[] = [];
  let answer = true;
  const send = vi.fn(async (command: ApiCommand) => {
    sent.push(command);
    return answer;
  });
  const reloadMoves = vi.fn();
  const controller = new TurnController({ game, legalMoves: legal, movesLoading: loading, movesFailed: failed, active, submitting, map, send, reloadMoves });
  const button = (label: string): PanelButton | undefined => controller.view().buttons.find((b) => b.label === label);
  const press = (label: string) => controller.dispatch(button(label)!.action);
  return {
    controller,
    game,
    legal,
    active,
    submitting,
    loading,
    failed,
    map,
    sent,
    send,
    reloadMoves,
    failNext: () => (answer = false),
    button,
    press,
    labels: () => controller.view().buttons.map((b) => b.label),
    click: (...ids: string[]) => ids.forEach((id) => controller.clickTerritory(id)),
  };
}

const INITIAL: Options = {
  game: { phase: 'InitialPlacement' },
  legal: { phase: 'InitialPlacement', mustPlaceAll: true, pools: [{ continentId: null, armies: 5, territoryIds: ['argentina', 'brasil'] }] },
};

const ATTACK: Options = {
  game: { phase: 'Attack' },
  legal: {
    phase: 'Attack',
    canEndTurn: true,
    canStartRegroup: true,
    canPlace: false,
    pools: [],
    attacks: [
      { from: 'argentina', to: 'alaska' },
      { from: 'argentina', to: 'egipto' },
      { from: 'brasil', to: 'egipto' },
    ],
  },
};

const OCCUPY: Options = {
  game: { phase: 'Attack', turn: { freeArmies: 0, continentPools: [], conquestsThisTurn: 1, pendingConquest: { from: 'argentina', to: 'brasil' }, botActions: 0 } },
  legal: { phase: 'Attack', canPlace: false, pools: [], occupation: { min: 1, max: 3 } },
};

const REGROUP: Options = {
  game: { phase: 'Regroup' },
  legal: {
    phase: 'Regroup',
    canEndTurn: true,
    canPlace: false,
    pools: [],
    regroups: [
      { from: 'argentina', to: 'brasil', maxArmies: 3 },
      { from: 'brasil', to: 'argentina', maxArmies: 2 },
    ],
  },
};

/** 3 free armies over argentina and brasil, 4 only for America del Sur (both of Ana's are in it). The names in MAP: see game.fixtures. */
const WITH_CONTINENT: Options = {
  game: { phase: 'Reinforcement' },
  legal: {
    pools: [
      { continentId: null, armies: 3, territoryIds: ['argentina', 'brasil'] },
      { continentId: 'america-del-sur', armies: 4, territoryIds: ['argentina'] },
    ],
  },
};

const TRADES = [
  { cards: ['argentina', 'brasil', 'japon'], armies: 4 },
  { cards: ['argentina', 'brasil', 'egipto'], armies: 4 },
];

describe('TurnController', () => {
  describe('mode', () => {
    it('is off without a game, for a bot or behind the handoff (not active), (finished: idle, nothing to decide)', () => {
      expect(harness({ active: false }).controller.mode()).toBe('off');
      const none = harness();
      none.game.set(null);
      expect(none.controller.mode()).toBe('off');
      const done = harness({ game: { phase: 'Finished', status: 'Finished' }, legal: { phase: 'Finished' } });
      expect(done.controller.mode()).toBe('idle');
    });

    it('is loading while the legal moves are on their way, and unavailable when they failed', () => {
      const t = harness({ legal: null });
      expect(t.controller.mode()).toBe('loading'); // not loaded yet and nothing failed: it is coming
      t.loading.set(true);
      expect(t.controller.mode()).toBe('loading');
      t.loading.set(false);
      t.failed.set(true);
      expect(t.controller.mode()).toBe('unavailable');
    });

    it('legal moves of another seat or phase (a stale answer) are not trusted: loading', () => {
      expect(harness({ legal: { seat: 1 } }).controller.mode()).toBe('loading');
      expect(harness({ game: { phase: 'Attack' }, legal: { phase: 'Reinforcement' } }).controller.mode()).toBe('loading');
    });

    it.each([
      ['InitialPlacement', INITIAL, 'place'],
      ['Reinforcement', {}, 'place'],
      ['Attack', ATTACK, 'attack'],
      ['Attack with a conquest pending', OCCUPY, 'occupy'],
      ['Regroup', REGROUP, 'regroup'],
    ] as const)('%s -> %s', (_name, options, mode) => {
      expect(harness(options).controller.mode()).toBe(mode);
    });

    it('a mandatory trade blocks placing: mode trade (idle if there is nothing to trade)', () => {
      expect(harness({ legal: { tradeMandatory: true, canPlace: false, trades: TRADES } }).controller.mode()).toBe('trade');
      expect(harness({ legal: { tradeMandatory: true, canPlace: false, trades: [] } }).controller.mode()).toBe('idle');
    });
  });

  describe('board flags', () => {
    it('the board is disabled unless a human who started the turn can act, and while a request is in flight', () => {
      const t = harness();
      expect(t.controller.boardDisabled()).toBe(false);
      t.submitting.set(true);
      expect(t.controller.boardDisabled()).toBe(true);
      t.submitting.set(false);
      t.active.set(false);
      expect(t.controller.boardDisabled()).toBe(true);
    });

    it('no selection, highlight or draft while off', () => {
      const t = harness({ active: false });
      t.click('argentina');
      expect(t.controller.selectedId()).toBeNull();
      expect(t.controller.highlightIds().size).toBe(0);
      expect(t.controller.draft()).toEqual({});
    });
  });

  describe('initial placement (the pool is exact)', () => {
    it('a click on an own territory adds one army to the draft; "Quedan N" counts down', () => {
      const t = harness(INITIAL);
      expect(t.controller.view().remaining).toBe('Quedan 5');
      t.click('argentina', 'argentina', 'brasil');
      expect(t.controller.draft()).toEqual({ argentina: 2, brasil: 1 });
      expect(t.controller.view().remaining).toBe('Quedan 2');
      expect(t.controller.view().draft.map((r) => [r.id, r.name, r.armies])).toEqual([
        ['argentina', 'Argentina', 2],
        ['brasil', 'Brasil', 1],
      ]);
    });

    it('a territory of another player says it is not yours and adds nothing', () => {
      const t = harness(INITIAL);
      t.click('alaska');
      expect(t.controller.draft()).toEqual({});
      expect(t.controller.feedback()).toContain('no es tuyo');
      t.click('argentina');
      expect(t.controller.feedback()).toBeNull();
    });

    it('cannot go over the pool', () => {
      const t = harness(INITIAL);
      t.click('argentina', 'argentina', 'argentina', 'argentina', 'argentina', 'argentina');
      expect(t.controller.draft()).toEqual({ argentina: 5 });
      expect(t.controller.feedback()).toContain('todos');
    });

    it('"Confirmar" is disabled until the draft equals the pool, and says how many are missing', () => {
      const t = harness(INITIAL);
      t.click('argentina', 'argentina');
      expect(t.button('Confirmar')).toMatchObject({ enabled: false, reason: 'Faltan 3 por colocar.' });
      t.click('brasil', 'brasil', 'brasil');
      expect(t.button('Confirmar')).toMatchObject({ enabled: true, reason: null, kind: 'primary' });
    });

    it('confirming sends PlaceInitialArmies with the placements, exactly, for the active seat; the draft is then cleared', async () => {
      const t = harness({ ...INITIAL, game: { phase: 'InitialPlacement', activeSeat: 1 }, legal: { ...INITIAL.legal, seat: 1, pools: [{ continentId: null, armies: 3, territoryIds: ['alaska', 'japon'] }] } });
      t.click('alaska', 'japon', 'alaska');
      expect(await t.press('Confirmar')).toBe(true);
      expect(t.sent).toEqual([
        {
          type: 'PlaceInitialArmies',
          seat: 1,
          placements: [
            { territoryId: 'alaska', armies: 2 },
            { territoryId: 'japon', armies: 1 },
          ],
        },
      ]);
      expect(t.controller.draft()).toEqual({});
    });

    it('a failed send keeps the draft (the player can fix it or retry)', async () => {
      const t = harness(INITIAL);
      t.click('argentina', 'argentina', 'argentina', 'brasil', 'brasil');
      t.failNext();
      expect(await t.press('Confirmar')).toBe(false);
      expect(t.controller.draft()).toEqual({ argentina: 3, brasil: 2 });
    });

    it('does not send an incomplete draft even if asked (the button is disabled, the action is guarded)', async () => {
      const t = harness(INITIAL);
      t.click('argentina');
      expect(await t.controller.dispatch({ type: 'confirmPlacement' })).toBe(false);
      expect(t.sent).toEqual([]);
    });

    it('draftRemove takes one army off and draftAdd puts one on (the rows of the panel)', async () => {
      const t = harness(INITIAL);
      t.click('argentina', 'argentina', 'brasil');
      await t.controller.dispatch({ type: 'draftRemove', id: 'argentina' });
      expect(t.controller.draft()).toEqual({ argentina: 1, brasil: 1 });
      await t.controller.dispatch({ type: 'draftAdd', id: 'brasil' });
      expect(t.controller.draft()).toEqual({ argentina: 1, brasil: 2 });
      await t.controller.dispatch({ type: 'draftRemove', id: 'argentina' });
      expect(t.controller.draft()).toEqual({ brasil: 2 });
    });

    it('"Deshacer" empties the draft; it is disabled when there is nothing to undo', async () => {
      const t = harness(INITIAL);
      expect(t.button('Deshacer')?.enabled).toBe(false);
      t.click('argentina');
      expect(t.button('Deshacer')?.enabled).toBe(true);
      await t.press('Deshacer');
      expect(t.controller.draft()).toEqual({});
    });

    it('while a request is in flight clicks and actions do nothing and the buttons are disabled', async () => {
      const t = harness(INITIAL);
      t.click('argentina', 'argentina', 'argentina', 'brasil', 'brasil');
      t.submitting.set(true);
      t.click('argentina');
      expect(t.controller.draft()).toEqual({ argentina: 3, brasil: 2 });
      expect(t.controller.view().busy).toBe(true);
      expect(t.controller.view().buttons.every((b) => !b.enabled)).toBe(true);
      expect(await t.controller.dispatch({ type: 'confirmPlacement' })).toBe(false);
      expect(t.sent).toEqual([]);
    });

    it('a new turn (another seat) starts with an empty draft', () => {
      const t = harness(INITIAL);
      t.click('argentina');
      t.game.set(makeGame({ phase: 'InitialPlacement', activeSeat: 1, version: 8 }));
      t.legal.set(makeLegalMoves({ seat: 1, phase: 'InitialPlacement', pools: [{ continentId: null, armies: 5, territoryIds: ['alaska'] }] }));
      expect(t.controller.draft()).toEqual({});
    });

    it('a draft that no longer fits the pools (e.g. after a refresh) is not shown nor sent', () => {
      const t = harness(INITIAL);
      t.click('argentina', 'argentina', 'argentina', 'argentina');
      t.legal.set(makeLegalMoves({ phase: 'InitialPlacement', mustPlaceAll: true, pools: [{ continentId: null, armies: 2, territoryIds: ['argentina'] }] }));
      expect(t.controller.draft()).toEqual({});
    });
  });

  describe('reinforcement', () => {
    it('Confirmar refuerzos accepts a partial placement and sends PlaceReinforcements', async () => {
      const t = harness();
      expect(t.button('Confirmar refuerzos')).toMatchObject({ enabled: false, reason: 'Sumá al menos un ejército.' });
      t.click('brasil');
      expect(t.button('Confirmar refuerzos')?.enabled).toBe(true);
      expect(t.controller.view().remaining).toBe('Quedan 2');
      await t.press('Confirmar refuerzos');
      expect(t.sent).toEqual([{ type: 'PlaceReinforcements', seat: 0, placements: [{ territoryId: 'brasil', armies: 1 }] }]);
    });

    it('never offers EndTurn or StartRegroup', () => {
      const t = harness();
      expect(t.labels().some((l) => /terminar|reagrupar/i.test(l))).toBe(false);
    });

    it('lists the legal trades with the country names and symbols of the cards, and the armies each gives', () => {
      const t = harness({ legal: { trades: TRADES } });
      const [first] = t.controller.view().trades;
      expect(first.index).toBe(0);
      expect(first.armies).toBe(4);
      expect(first.cards).toEqual([
        { id: 'argentina', name: 'Argentina', symbol: 'Galeón' },
        { id: 'brasil', name: 'Brasil', symbol: 'Globo' },
        { id: 'japon', name: 'Japón', symbol: 'Cañón' },
      ]);
      expect(t.controller.view().trades.length).toBe(2);
      expect(t.controller.view().tradeMandatory).toBe(false);
    });

    it('a card whose country the map does not know shows its id', () => {
      const t = harness({ legal: { trades: [{ cards: ['atlantida', 'brasil', 'japon'], armies: 4 }] }, map: null });
      expect(t.controller.view().trades[0].cards[0]).toEqual({ id: 'atlantida', name: 'atlantida', symbol: null });
    });

    it('trading sends TradeCards with the cards of that option and clears the draft; placing is still possible if the trade is optional', async () => {
      const t = harness({ legal: { trades: TRADES } });
      t.click('brasil');
      expect(await t.controller.dispatch({ type: 'trade', index: 1 })).toBe(true);
      expect(t.sent).toEqual([{ type: 'TradeCards', seat: 0, cards: ['argentina', 'brasil', 'egipto'] }]);
      expect(t.controller.draft()).toEqual({});
    });

    it('trade with an index that does not exist sends nothing', async () => {
      const t = harness({ legal: { trades: TRADES } });
      expect(await t.controller.dispatch({ type: 'trade', index: 7 })).toBe(false);
      expect(t.sent).toEqual([]);
    });

    it('a mandatory trade: nothing can be placed, it says why, and there is no Confirmar', () => {
      const t = harness({ legal: { tradeMandatory: true, canPlace: false, trades: TRADES } });
      expect(t.controller.view().tradeMandatory).toBe(true);
      expect(t.controller.view().instruction).toMatch(/canje/i);
      t.click('brasil');
      expect(t.controller.draft()).toEqual({});
      expect(t.controller.feedback()).toMatch(/canje/i);
      expect(t.labels().some((l) => l.startsWith('Confirmar'))).toBe(false);
    });

    describe('with a continent pool', () => {
      it('shows each pool and what is left of it', () => {
        const t = harness(WITH_CONTINENT);
        expect(t.controller.view().pools).toEqual(['Libres 3', 'América del Sur 4']);
        expect(t.controller.view().remaining).toBe('Quedan 7');
      });

      it('an army on the continent consumes the continent pool first, and the row says so', () => {
        const t = harness(WITH_CONTINENT);
        t.click('argentina', 'argentina');
        expect(t.controller.view().pools).toEqual(['Libres 3', 'América del Sur 2']);
        expect(t.controller.view().draft[0].detail).toBe('2 de América del Sur');
      });

      it('the continent armies cannot go outside the continent: with only those left, a free-only territory is refused and the continent ones are highlighted', () => {
        const t = harness(WITH_CONTINENT);
        t.click('brasil', 'brasil', 'brasil'); // spends the 3 free armies
        expect(t.controller.view().remaining).toBe('Quedan 4');
        expect([...t.controller.highlightIds()]).toEqual(['argentina']);
        t.click('brasil');
        expect(t.controller.draft()).toEqual({ brasil: 3 });
        expect(t.controller.feedback()).toContain('continente');
        t.click('argentina');
        expect(t.controller.draft()).toEqual({ brasil: 3, argentina: 1 });
      });

      it('with free armies left nothing is highlighted (every own territory accepts)', () => {
        expect(harness(WITH_CONTINENT).controller.highlightIds().size).toBe(0);
      });

      it('names the rule in a hint', () => {
        expect(harness(WITH_CONTINENT).controller.view().hints.join(' ')).toContain('América del Sur');
      });
    });
  });

  describe('attack', () => {
    it('asks for an own territory first: an enemy one or one that cannot attack says why', () => {
      const t = harness(ATTACK);
      t.click('alaska');
      expect(t.controller.selectedId()).toBeNull();
      expect(t.controller.feedback()).toContain('tuyo');
      t.click('brasil', 'brasil'); // brasil IS an origin: selects, then toggles off
      const noOrigin = harness({ ...ATTACK, legal: { ...ATTACK.legal, attacks: [{ from: 'argentina', to: 'alaska' }] } });
      noOrigin.click('brasil');
      expect(noOrigin.controller.selectedId()).toBeNull();
      expect(noOrigin.controller.feedback()).toContain('2 o más');
    });

    it('an origin is selected and its legal targets (only) are highlighted', () => {
      const t = harness(ATTACK);
      t.click('argentina');
      expect(t.controller.selectedId()).toBe('argentina');
      expect([...t.controller.highlightIds()].sort()).toEqual(['alaska', 'egipto']);
      expect(t.controller.view().instruction).toContain('Argentina');
    });

    it('clicking a highlighted territory makes it the target; the bar says "Atacar de A a B"', () => {
      const t = harness(ATTACK);
      t.click('argentina', 'alaska');
      expect(t.controller.targetId()).toBe('alaska');
      expect(t.controller.view().bar).toBe('Atacar de Argentina a Alaska');
      expect(t.button('Atacar')).toMatchObject({ enabled: true, kind: 'primary' });
      expect(t.button('Cancelar')?.enabled).toBe(true);
    });

    it('without a target there is no Atacar button', () => {
      const t = harness(ATTACK);
      t.click('argentina');
      expect(t.button('Atacar')).toBeUndefined();
      expect(t.button('Cancelar')).toBeDefined();
      expect(t.controller.view().bar).toBeNull();
    });

    it('Atacar sends Attack{from,to} (the server rolls the dice) and keeps the selection while that attack is still legal', async () => {
      const t = harness(ATTACK);
      t.click('argentina', 'alaska');
      expect(await t.press('Atacar')).toBe(true);
      expect(t.sent).toEqual([{ type: 'Attack', seat: 0, from: 'argentina', to: 'alaska' }]);
      expect(t.controller.selectedId()).toBe('argentina');
      expect(t.controller.targetId()).toBe('alaska');
    });

    it('the selection drops by itself when the new legal moves no longer allow it (a conquest, the origin ran out of armies)', () => {
      const t = harness(ATTACK);
      t.click('argentina', 'alaska');
      t.legal.set(makeLegalMoves({ ...(ATTACK.legal as object), attacks: [{ from: 'argentina', to: 'egipto' }] } as Partial<LegalMovesView>) as LegalMovesView);
      expect(t.controller.targetId()).toBeNull();
      expect(t.controller.selectedId()).toBe('argentina');
      t.legal.set(makeLegalMoves({ ...(ATTACK.legal as object), attacks: [{ from: 'brasil', to: 'egipto' }] } as Partial<LegalMovesView>) as LegalMovesView);
      expect(t.controller.selectedId()).toBeNull();
      expect(t.controller.highlightIds().size).toBe(0);
    });

    it('a failed attack keeps the selection too', async () => {
      const t = harness(ATTACK);
      t.click('argentina', 'alaska');
      t.failNext();
      expect(await t.press('Atacar')).toBe(false);
      expect(t.controller.targetId()).toBe('alaska');
    });

    it('clicking the origin again clears the selection', () => {
      const t = harness(ATTACK);
      t.click('argentina', 'argentina');
      expect(t.controller.selectedId()).toBeNull();
      expect(t.controller.highlightIds().size).toBe(0);
    });

    it('clicking another own origin moves the selection there', () => {
      const t = harness(ATTACK);
      t.click('argentina', 'alaska', 'brasil');
      expect(t.controller.selectedId()).toBe('brasil');
      expect(t.controller.targetId()).toBeNull();
      expect([...t.controller.highlightIds()]).toEqual(['egipto']);
    });

    it('clicking another highlighted territory changes the target; clicking the target again drops only the target', () => {
      const t = harness(ATTACK);
      t.click('argentina', 'alaska', 'egipto');
      expect(t.controller.targetId()).toBe('egipto');
      t.click('egipto');
      expect(t.controller.targetId()).toBeNull();
      expect(t.controller.selectedId()).toBe('argentina');
    });

    it('clicking anywhere else (not an origin, not a target) clears the selection', () => {
      const t = harness(ATTACK);
      t.click('argentina', 'japon');
      expect(t.controller.selectedId()).toBeNull();
      expect(t.controller.highlightIds().size).toBe(0);
    });

    it('cancel() clears the selection and says whether it had anything to clear (so Escape can close the fullscreen otherwise)', async () => {
      const t = harness(ATTACK);
      expect(t.controller.cancel()).toBe(false);
      t.click('argentina', 'alaska');
      expect(t.controller.cancel()).toBe(true);
      expect(t.controller.selectedId()).toBeNull();
      expect(t.controller.targetId()).toBeNull();
      t.click('argentina');
      await t.press('Cancelar');
      expect(t.controller.selectedId()).toBeNull();
    });

    it('offers "Pasar a reagrupar" and "Terminar turno" only when the descriptor allows them', () => {
      expect(harness(ATTACK).labels()).toEqual(expect.arrayContaining(['Pasar a reagrupar', 'Terminar turno']));
      const none = harness({ ...ATTACK, legal: { ...ATTACK.legal, canEndTurn: false, canStartRegroup: false } });
      expect(none.labels()).toEqual([]);
    });

    it('StartRegroup and EndTurn send their commands and clear the selection', async () => {
      const t = harness(ATTACK);
      t.click('argentina');
      await t.press('Pasar a reagrupar');
      await t.press('Terminar turno');
      expect(t.sent).toEqual([
        { type: 'StartRegroup', seat: 0 },
        { type: 'EndTurn', seat: 0 },
      ]);
      expect(t.controller.selectedId()).toBeNull();
    });

    it('with no attack at all it says so', () => {
      const t = harness({ ...ATTACK, legal: { ...ATTACK.legal, attacks: [] } });
      expect(t.controller.view().instruction).toMatch(/no tenés ataques/i);
    });
  });

  describe('occupying a conquered country', () => {
    it('only the occupation picker: a stepper from the descriptor, defaulting to the maximum', () => {
      const t = harness(OCCUPY);
      expect(t.controller.mode()).toBe('occupy');
      expect(t.controller.view().stepper).toEqual({ label: 'Ejércitos que quedan en Brasil', min: 1, max: 3, value: 3 });
      expect(t.controller.view().instruction).toContain('Brasil');
      expect(t.labels()).toEqual(['Ocupar']);
    });

    it('setArmies moves the value and clamps it to min..max', async () => {
      const t = harness(OCCUPY);
      await t.controller.dispatch({ type: 'setArmies', value: 2 });
      expect(t.controller.view().stepper?.value).toBe(2);
      await t.controller.dispatch({ type: 'setArmies', value: 9 });
      expect(t.controller.view().stepper?.value).toBe(3);
      await t.controller.dispatch({ type: 'setArmies', value: 0 });
      expect(t.controller.view().stepper?.value).toBe(1);
      await t.controller.dispatch({ type: 'setArmies', value: 1.7 });
      expect(Number.isInteger(t.controller.view().stepper?.value)).toBe(true);
    });

    it('Ocupar sends MoveAfterConquest with the TOTAL left on the conquered country', async () => {
      const t = harness(OCCUPY);
      await t.controller.dispatch({ type: 'setArmies', value: 2 });
      expect(await t.press('Ocupar')).toBe(true);
      expect(t.sent).toEqual([{ type: 'MoveAfterConquest', seat: 0, armies: 2 }]);
    });

    it('the default (maximum) is sent when the stepper was not touched', async () => {
      const t = harness(OCCUPY);
      await t.press('Ocupar');
      expect(t.sent[0]).toEqual({ type: 'MoveAfterConquest', seat: 0, armies: 3 });
    });

    it('clicking the board does nothing but explain; no attack, no end of turn', () => {
      const t = harness(OCCUPY);
      t.click('argentina', 'alaska');
      expect(t.controller.selectedId()).toBeNull();
      expect(t.controller.feedback()).toContain('Brasil');
      expect(t.labels().some((l) => /atacar|terminar|reagrupar/i.test(l))).toBe(false);
    });

    it('the chosen number is forgotten after occupying', async () => {
      const t = harness(OCCUPY);
      await t.controller.dispatch({ type: 'setArmies', value: 1 });
      await t.press('Ocupar');
      expect(t.controller.view().stepper?.value).toBe(3);
    });
  });

  describe('regroup', () => {
    it('an own origin of the regroups is selected and its destinations highlighted', () => {
      const t = harness(REGROUP);
      t.click('argentina');
      expect(t.controller.selectedId()).toBe('argentina');
      expect([...t.controller.highlightIds()]).toEqual(['brasil']);
    });

    it('a destination gives the stepper 1..maxArmies of THAT pair, and the bar', () => {
      const t = harness(REGROUP);
      t.click('argentina', 'brasil');
      expect(t.controller.view().stepper).toEqual({ label: 'Ejércitos a mover', min: 1, max: 3, value: 1 });
      expect(t.controller.view().bar).toBe('Mover de Argentina a Brasil');
      const other = harness(REGROUP);
      other.click('brasil', 'argentina');
      expect(other.controller.view().stepper?.max).toBe(2);
    });

    it('Mover sends Regroup{from,to,armies} and then forgets the choice', async () => {
      const t = harness(REGROUP);
      t.click('argentina', 'brasil');
      await t.controller.dispatch({ type: 'setArmies', value: 2 });
      expect(await t.press('Mover')).toBe(true);
      expect(t.sent).toEqual([{ type: 'Regroup', seat: 0, from: 'argentina', to: 'brasil', armies: 2 }]);
      expect(t.controller.selectedId()).toBeNull();
      expect(t.controller.targetId()).toBeNull();
    });

    it('the amount is clamped to the maximum of the pair, and resets when the pair changes', async () => {
      const t = harness(REGROUP);
      t.click('argentina', 'brasil');
      await t.controller.dispatch({ type: 'setArmies', value: 99 });
      expect(t.controller.view().stepper?.value).toBe(3);
      t.click('argentina', 'brasil', 'argentina');
      expect(t.controller.view().stepper?.value).toBe(1);
      expect(t.controller.view().stepper?.max).toBe(2);
    });

    it('offers Terminar turno (the descriptor allows it) and never StartRegroup', async () => {
      const t = harness(REGROUP);
      expect(t.labels()).toEqual(['Terminar turno']);
      await t.press('Terminar turno');
      expect(t.sent).toEqual([{ type: 'EndTurn', seat: 0 }]);
    });

    it('a click on a non-origin or an enemy territory says so', () => {
      const t = harness(REGROUP);
      t.click('alaska');
      expect(t.controller.feedback()).toContain('tuyo');
      expect(t.controller.selectedId()).toBeNull();
    });
  });

  describe('the panel when there is nothing to show', () => {
    it('without a game, or for a bot, the view is "off": no text, no buttons, nothing to draw', () => {
      const none = harness();
      none.game.set(null);
      const bot = harness({ active: false });
      for (const t of [none, bot]) {
        const view = t.controller.view();
        expect(view.mode).toBe('off');
        expect(view.instruction).toBe('');
        expect(view.buttons).toEqual([]);
        expect(view.draft).toEqual([]);
        expect(view.trades).toEqual([]);
        expect(view.stepper).toBeNull();
        expect(view.remaining).toBeNull();
      }
    });

    it('loading and unavailable have their own text; the unavailable one offers a way to try again', async () => {
      const t = harness({ legal: null });
      t.loading.set(true);
      expect(t.controller.view().instruction).toMatch(/cargando/i);
      t.loading.set(false);
      t.failed.set(true);
      expect(t.controller.view().instruction).toMatch(/no pudimos cargar/i);
      expect(t.labels()).toEqual(['Reintentar']);
      await t.press('Reintentar');
      expect(t.reloadMoves).toHaveBeenCalledTimes(1);
    });

    it('titles are ASCII (they use the heading font)', () => {
      for (const options of [INITIAL, {}, ATTACK, OCCUPY, REGROUP]) {
        expect(harness(options).controller.view().title).toMatch(/^[\x20-\x7E]+$/);
      }
      expect(harness(INITIAL).controller.view().title).toBe('Colocacion inicial');
    });

    it('every button label is ASCII (heading font)', () => {
      for (const options of [INITIAL, { legal: { trades: TRADES } }, ATTACK, OCCUPY, REGROUP, { legal: null }] as Options[]) {
        const t = harness(options);
        t.click('argentina');
        for (const b of t.controller.view().buttons) expect(b.label).toMatch(/^[\x20-\x7E]+$/);
      }
    });
  });

  describe('an action nobody asked for', () => {
    it('actions of another mode do nothing (no stale click can send the wrong command)', async () => {
      const t = harness(ATTACK);
      for (const action of [{ type: 'occupy' }, { type: 'regroup' }, { type: 'confirmPlacement' }, { type: 'attack' }] as PanelAction[]) {
        expect(await t.controller.dispatch(action)).toBe(false);
      }
      expect(t.sent).toEqual([]);
    });

    it('endTurn and startRegroup are refused when the descriptor does not allow them', async () => {
      const t = harness({ ...ATTACK, legal: { ...ATTACK.legal, canEndTurn: false, canStartRegroup: false } });
      expect(await t.controller.dispatch({ type: 'endTurn' })).toBe(false);
      expect(await t.controller.dispatch({ type: 'startRegroup' })).toBe(false);
      expect(t.sent).toEqual([]);
    });
  });

  describe('the decision after a fulfilled mission', () => {
    /** Ana latched her mission and the engine waits for her answer. */
    const DECIDING: Options = {
      game: {
        phase: 'Attack',
        activePrivate: {
          seat: 0,
          objective: { kind: 'Occupation', number: 3, target: null },
          cards: [],
          missionFulfilled: true,
          missionDecisionPending: true,
        },
      },
      legal: { phase: 'Attack', canPlace: false, pools: [], missionDecision: true },
    };

    it('"Si, quiero" sends DecideAfterMission with keepPlaying=true for the active seat', async () => {
      const t = harness(DECIDING);
      expect(await t.controller.decideMission(true)).toBe(true);
      expect(t.sent).toEqual([{ type: 'DecideAfterMission', seat: 0, keepPlaying: true }]);
    });

    it('"No, paso" sends keepPlaying=false', async () => {
      const t = harness(DECIDING);
      expect(await t.controller.decideMission(false)).toBe(true);
      expect(t.sent).toEqual([{ type: 'DecideAfterMission', seat: 0, keepPlaying: false }]);
    });

    it('a refused answer (an error) resolves false and leaves the pending decision on screen', async () => {
      const t = harness(DECIDING);
      t.failNext();
      expect(await t.controller.decideMission(true)).toBe(false);
      expect(t.game()!.activePrivate!.missionDecisionPending).toBe(true); // nothing the controller did changed the game: the modal stays
    });

    it('sends nothing when no decision is pending, behind the handoff (not active) or while a request is in flight', async () => {
      const none = harness({ game: { phase: 'Attack' }, legal: { phase: 'Attack' } });
      expect(await none.controller.decideMission(true)).toBe(false);
      const behind = harness({ ...DECIDING, active: false });
      expect(await behind.controller.decideMission(true)).toBe(false);
      const busy = harness(DECIDING);
      busy.submitting.set(true);
      expect(await busy.controller.decideMission(false)).toBe(false);
      expect([...none.sent, ...behind.sent, ...busy.sent]).toEqual([]);
    });
  });
});
