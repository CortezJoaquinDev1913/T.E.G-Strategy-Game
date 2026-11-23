// Test fixtures only (excluded from the app compilation in tsconfig.app.json). Plain factories: no test-runner globals here.
import type { GameView, LegalMovesView, MapView, ParticipantView, TerritoryView } from './api-types';

export const GAME_ID = '3f2b8c1e-5d4a-4b6f-9a7e-0c1d2e3f4a5b';

export function participant(seat: number, over: Partial<ParticipantView> = {}): ParticipantView {
  const defaults: ParticipantView[] = [
    { seat: 0, name: 'Ana', kind: 'Human', color: 'Azul', eliminated: false, cardCount: 2, tradesDone: 0, territoryCount: 2 },
    { seat: 1, name: 'Bruno', kind: 'Human', color: 'Rojo', eliminated: false, cardCount: 1, tradesDone: 0, territoryCount: 2 },
    { seat: 2, name: 'Cora', kind: 'Bot', color: 'Verde', eliminated: false, cardCount: 0, tradesDone: 0, territoryCount: 1 },
  ];
  return { ...defaults[seat], ...over };
}

export const TERRITORIES: readonly TerritoryView[] = [
  { id: 'argentina', owner: 0, armies: 4 },
  { id: 'brasil', owner: 0, armies: 3 },
  { id: 'alaska', owner: 1, armies: 5 },
  { id: 'japon', owner: 1, armies: 2 },
  { id: 'egipto', owner: 2, armies: 6 },
];

/** A 3-participant game: Ana (human, seat 0) is active; Ana holds a secret objective and two cards. */
export function makeGame(over: Partial<GameView> = {}): GameView {
  return {
    id: GAME_ID,
    version: 7,
    status: 'Active',
    phase: 'Reinforcement',
    placementRound: 2,
    round: 3,
    firstSeat: 0,
    activeSeat: 0,
    ranking: [0, 1, 2],
    participants: [participant(0), participant(1), participant(2)],
    territories: TERRITORIES,
    turn: { freeArmies: 3, continentPools: [], conquestsThisTurn: 0, pendingConquest: null, botActions: 0 },
    drawPileCount: 44,
    discardPileCount: 0,
    winner: null,
    winReason: null,
    activePrivate: {
      seat: 0,
      objective: { kind: 'Occupation', number: 3, target: null },
      cards: [
        { territoryId: 'argentina', bonusClaimed: false },
        { territoryId: 'japon', bonusClaimed: true },
      ],
    },
    ...over,
  };
}

/** The legal moves of Ana (seat 0) in the Reinforcement fixture: a free pool of 3 over her two countries. */
export function makeLegalMoves(over: Partial<LegalMovesView> = {}): LegalMovesView {
  return {
    seat: 0,
    phase: 'Reinforcement',
    canEndTurn: false,
    canStartRegroup: false,
    canPlace: true,
    mustPlaceAll: false,
    tradeMandatory: false,
    hasMoves: true,
    pools: [{ continentId: null, armies: 3, territoryIds: ['argentina', 'brasil'] }],
    trades: [],
    attacks: [],
    occupation: null,
    regroups: [],
    ...over,
  };
}

export const MAP: MapView = {
  continents: [
    { id: 'america-del-sur', name: 'América del Sur', bonus: 3, territories: ['argentina', 'brasil'] },
    { id: 'asia', name: 'Asia', bonus: 7, territories: ['japon'] },
  ],
  territories: [
    { id: 'argentina', name: 'Argentina', continent: 'america-del-sur', symbol: 'galeon' },
    { id: 'brasil', name: 'Brasil', continent: 'america-del-sur', symbol: 'globo' },
    { id: 'alaska', name: 'Alaska', continent: 'america-del-norte', symbol: 'canon' },
    { id: 'japon', name: 'Japón', continent: 'asia', symbol: 'canon' },
    { id: 'egipto', name: 'Egipto', continent: 'africa', symbol: 'globo' },
  ],
  borders: [{ a: 'argentina', b: 'brasil', type: 'land' }],
};
