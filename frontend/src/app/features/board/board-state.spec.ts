import type { GameView } from '../../core/api/api-types';
import { makeGame, participant } from '../../core/api/game.fixtures';
import { labelTone, territoryAriaLabel, toBoardState } from './board-state';

describe('toBoardState (GameView -> what the board draws)', () => {
  it('no game: nothing is owned (an empty map, every territory neutral)', () => {
    expect(toBoardState(null)).toEqual({});
  });

  it('maps each territory to its owner seat, name, colour and army count', () => {
    const state = toBoardState(makeGame());
    expect(state['argentina']).toEqual({ ownerSeat: 0, ownerName: 'Ana', ownerColor: 'Azul', armies: 4 });
    expect(state['alaska']).toEqual({ ownerSeat: 1, ownerName: 'Bruno', ownerColor: 'Rojo', armies: 5 });
    expect(state['egipto']).toEqual({ ownerSeat: 2, ownerName: 'Cora', ownerColor: 'Verde', armies: 6 });
  });

  it('has exactly one entry per territory of the view (no invented ones)', () => {
    const game = makeGame();
    expect(Object.keys(toBoardState(game)).sort()).toEqual(game.territories.map((t) => t.id).sort());
    expect(toBoardState(makeGame({ territories: [] }))).toEqual({});
  });

  it('follows a change of owner and armies', () => {
    const game = makeGame({ territories: [{ id: 'brasil', owner: 2, armies: 9 }] });
    expect(toBoardState(game)['brasil']).toEqual({ ownerSeat: 2, ownerName: 'Cora', ownerColor: 'Verde', armies: 9 });
  });

  it('an owner seat the participants do not know stays neutral (no colour, no name)', () => {
    const game = makeGame({ territories: [{ id: 'brasil', owner: 9, armies: 2 }] });
    expect(toBoardState(game)['brasil']).toEqual({ ownerSeat: 9, ownerName: null, ownerColor: null, armies: 2 });
  });

  it('keeps the colour of an eliminated participant (it owns nothing, but never crashes)', () => {
    const game = makeGame({
      participants: [participant(0), participant(1, { eliminated: true }), participant(2)],
      territories: [{ id: 'brasil', owner: 1, armies: 1 }],
    });
    expect(toBoardState(game)['brasil']?.ownerColor).toBe('Rojo');
  });

  it('carries only public data: the private panel of the view never reaches the board state', () => {
    const withSecret = makeGame();
    const withoutSecret: GameView = { ...withSecret, activePrivate: null };
    expect(toBoardState(withSecret)).toEqual(toBoardState(withoutSecret));
    expect(JSON.stringify(toBoardState(withSecret))).not.toMatch(/objective|cards|bonusClaimed/i);
  });
});

describe('labelTone (dark or light name ink)', () => {
  it('a name written inside a negro territory is light; every other case is dark', () => {
    expect(labelTone('Negro', false)).toBe('light');
    expect(labelTone('Negro', true)).toBe('dark'); // outside: it sits on the sea
    expect(labelTone('Azul', false)).toBe('dark');
    expect(labelTone('Amarillo', false)).toBe('dark');
    expect(labelTone(null, false)).toBe('dark');
  });
});

describe('territoryAriaLabel', () => {
  const ana = { ownerSeat: 0, ownerName: 'Ana', ownerColor: 'Azul', armies: 5 } as const;

  it('owner, colour and armies', () => {
    expect(territoryAriaLabel('Brasil', ana)).toBe('Brasil, dueño Ana (azul), 5 ejércitos');
    expect(territoryAriaLabel('Japón', { ownerSeat: 1, ownerName: 'Bruno', ownerColor: 'Rojo', armies: 12 })).toBe(
      'Japón, dueño Bruno (rojo), 12 ejércitos',
    );
  });

  it('one army is singular', () => {
    expect(territoryAriaLabel('Brasil', { ...ana, armies: 1 })).toBe('Brasil, dueño Ana (azul), 1 ejército');
  });

  it('no state (before a game) or no colour: "sin dueño"', () => {
    expect(territoryAriaLabel('Brasil', undefined)).toBe('Brasil, sin dueño');
    expect(territoryAriaLabel('Perú', { ownerSeat: 9, ownerName: null, ownerColor: null, armies: 2 })).toBe('Perú, sin dueño');
  });

  it('an owner without a known army count leaves the count out', () => {
    expect(territoryAriaLabel('Brasil', { ownerSeat: 0, ownerName: 'Ana', ownerColor: 'Verde' })).toBe('Brasil, dueño Ana (verde)');
  });
});
