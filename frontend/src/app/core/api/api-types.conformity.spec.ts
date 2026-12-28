// The app talks to the API through ONE facade (./api-types). Its types must BE the generated ones (./schema.d.ts, made by
// `npm run gen:api` from /openapi/v1.json), not a second hand-written copy. These checks are made by the TypeScript compiler:
// a mismatch is a build error in this file (the Angular test builder type-checks specs); the `it` bodies only list what is checked.
import { PLAYER_COLORS } from '../../shared/ui/player-shapes';
import type * as Api from './api-types';
import { GAME_ID, makeGame, makeLegalMoves, MAP, participant } from './game.fixtures';
import type { components, operations } from './schema';
import { type DeepMutable, expectEqual, expectNotEqual } from './type-assert.fixtures';

type S = components['schemas'];

describe('api-types facade = generated schema (type level, modulo readonly)', () => {
  it('the checker can fail (otherwise the checks below would prove nothing)', () => {
    expectNotEqual<DeepMutable<Api.ParticipantView>, S['TerritoryView']>();
    expectNotEqual<{ a: string }, { a: string | null }>();
    expectNotEqual<'A' | 'B', 'A'>();
  });

  it('game view and its parts', () => {
    expectEqual<DeepMutable<Api.GameView>, S['GameView']>();
    expectEqual<DeepMutable<Api.GameSummary>, S['GameSummary']>();
    expectEqual<DeepMutable<Api.ParticipantView>, S['ParticipantView']>();
    expectEqual<DeepMutable<Api.TerritoryView>, S['TerritoryView']>();
    expectEqual<DeepMutable<Api.TurnView>, S['TurnView']>();
    expectEqual<DeepMutable<Api.ContinentPoolView>, S['ContinentPoolView']>();
    expectEqual<DeepMutable<Api.PendingConquestView>, S['PendingConquestView']>();
    expectEqual<DeepMutable<Api.ActivePrivateView>, S['ActivePrivateView']>();
    expectEqual<DeepMutable<Api.ObjectiveView>, S['ObjectiveView']>();
    expectEqual<DeepMutable<Api.CardView>, S['CardView']>();
  });

  it('the standings of a finished game', () => {
    expectEqual<DeepMutable<Api.FinalStandingsView>, S['FinalStandingsView']>();
    expectEqual<DeepMutable<Api.StandingView>, S['StandingView']>();
    expectEqual<DeepMutable<Api.StatsView>, S['StatsView']>();
    expectEqual<DeepMutable<Api.ScoreWeightsView>, S['ScoreWeightsView']>();
    expectEqual<DeepMutable<Api.ScorePointsView>, S['ScorePointsView']>();
    expectEqual<Api.StandingStatus, 'Alive' | 'Eliminated' | 'Winner'>();
    expectEqual<Api.GameView['standings'], Api.FinalStandingsView | null>(); // null until the game is finished
  });

  it('legal moves', () => {
    expectEqual<DeepMutable<Api.LegalMovesView>, S['LegalMovesView']>();
    expectEqual<DeepMutable<Api.PlacementPoolView>, S['PlacementPoolView']>();
    expectEqual<DeepMutable<Api.TradeOptionView>, S['TradeOptionView']>();
    expectEqual<DeepMutable<Api.AttackOptionView>, S['AttackOptionView']>();
    expectEqual<DeepMutable<Api.OccupationRangeView>, S['OccupationRangeView']>();
    expectEqual<DeepMutable<Api.RegroupOptionView>, S['RegroupOptionView']>();
  });

  it('the map', () => {
    expectEqual<DeepMutable<Api.MapView>, S['MapView']>();
    expectEqual<DeepMutable<Api.MapContinentView>, S['MapContinentView']>();
    expectEqual<DeepMutable<Api.MapTerritoryView>, S['MapTerritoryView']>();
    expectEqual<DeepMutable<Api.MapBorderView>, S['MapBorderView']>();
  });

  it('commands and events (the discriminated unions) and what carries them', () => {
    expectEqual<DeepMutable<Api.ApiCommand>, S['ApiCommand']>();
    expectEqual<DeepMutable<Api.ApiEvent>, S['ApiEvent']>();
    expectEqual<DeepMutable<Api.Placement>, S['Placement']>();
    expectEqual<DeepMutable<Api.ActionResponse>, S['ActionResponse']>();
    expectEqual<DeepMutable<Api.BotTurnResponse>, S['BotTurnResponse']>();
    expectEqual<DeepMutable<Api.HistoryEntry>, S['HistoryEntry']>();
    expectEqual<DeepMutable<Api.AttackResolvedEvent>, S['AttackResolvedEvent']>();
    expectEqual<DeepMutable<Api.EventOf<'GameWon'>>, S['GameWonEvent']>();
  });

  it('requests', () => {
    expectEqual<DeepMutable<Api.CreateGameRequest>, S['CreateGameBody']>();
    expectEqual<DeepMutable<Api.ParticipantBody>, S['ParticipantBody']>();
    expectEqual<DeepMutable<Api.SubmitActionRequest>, S['SubmitActionBody']>();
    expectEqual<DeepMutable<Api.BotTurnRequest>, S['BotTurnBody']>();
  });

  it('the error payload (ProblemDetails) the ApiError is made from', () => {
    expectEqual<DeepMutable<Api.ApiProblem>, S['ApiProblem']>();
  });

  it('enums', () => {
    expectEqual<Api.ParticipantKind, S['ParticipantKind']>();
    expectEqual<Api.GamePhase, S['GamePhase']>();
    expectEqual<Api.GameStatus, S['GameStatus']>();
    expectEqual<Api.ObjectiveKind, S['ObjectiveKind']>();
    expectEqual<Api.MapCardSymbol, S['MapCardSymbol']>();
    expectEqual<Api.MapBorderType, S['MapBorderType']>();
    expectEqual<Api.PlayerColor, S['PlayerColor']>();
    // The enum is the three reasons and nothing else (the API strips `null` from enums: nullability belongs to the property).
    expectEqual<Api.WinReason, S['WinReason']>();
    expectEqual<Api.WinReason, 'Elimination' | 'CommonObjective' | 'SecretObjective'>();
    expectEqual<Api.GameStatusFilter, NonNullable<NonNullable<operations['listGames']['parameters']['query']>['status']>>();
    expectEqual<Api.GameStatusFilter, 'Active' | 'Finished' | 'All'>();
  });

  it('the colours the UI lists at run time are exactly the colours of the schema', () => {
    expectEqual<(typeof PLAYER_COLORS)[number], S['PlayerColor']>();
    expect([...PLAYER_COLORS]).toEqual(['Azul', 'Rojo', 'Negro', 'Amarillo', 'Verde', 'Magenta']);
  });

  it('the facade stays deeply readonly: the app never mutates what the API said', () => {
    expectNotEqual<Api.GameView, S['GameView']>();
    expectNotEqual<Api.ApiCommand, S['ApiCommand']>();
    expectEqual<Api.GameView['ranking'], readonly number[]>();
    expectEqual<Api.GameView['participants'][number]['name'], string>();
  });
});

describe('every field the app reads exists in the schema', () => {
  // `satisfies Record<keyof ...>` makes the compiler demand EXACTLY the keys of the schema type: a field added or removed by the
  // backend (after `npm run gen:api`) breaks this file, and the fixtures are compared to the same list at run time.
  const GAME_KEYS = {
    id: 1, version: 1, status: 1, phase: 1, placementRound: 1, round: 1, firstSeat: 1, activeSeat: 1, ranking: 1, participants: 1,
    territories: 1, turn: 1, drawPileCount: 1, discardPileCount: 1, winner: 1, winReason: 1, closedBy: 1, activePrivate: 1, standings: 1,
  } satisfies Record<keyof S['GameView'], 1>;
  const PARTICIPANT_KEYS = {
    seat: 1, name: 1, kind: 1, color: 1, eliminated: 1, cardCount: 1, tradesDone: 1, territoryCount: 1,
  } satisfies Record<keyof S['ParticipantView'], 1>;
  const TURN_KEYS = {
    freeArmies: 1, continentPools: 1, conquestsThisTurn: 1, pendingConquest: 1, botActions: 1,
  } satisfies Record<keyof S['TurnView'], 1>;
  const PRIVATE_KEYS = { seat: 1, objective: 1, cards: 1, missionFulfilled: 1, missionDecisionPending: 1 } satisfies Record<keyof S['ActivePrivateView'], 1>;
  const LEGAL_KEYS = {
    seat: 1, phase: 1, canEndTurn: 1, canStartRegroup: 1, canPlace: 1, mustPlaceAll: 1, tradeMandatory: 1, hasMoves: 1, pools: 1,
    trades: 1, attacks: 1, occupation: 1, missionDecision: 1, regroups: 1,
  } satisfies Record<keyof S['LegalMovesView'], 1>;
  const MAP_KEYS = { continents: 1, territories: 1, borders: 1 } satisfies Record<keyof S['MapView'], 1>;
  const sorted = (o: object) => Object.keys(o).sort();

  it('the GameView fixture has exactly the fields of the schema (and so do its parts)', () => {
    const game = makeGame();
    expect(sorted(game)).toEqual(sorted(GAME_KEYS));
    expect(sorted(participant(0))).toEqual(sorted(PARTICIPANT_KEYS));
    expect(sorted(game.turn)).toEqual(sorted(TURN_KEYS));
    expect(sorted(game.activePrivate!)).toEqual(sorted(PRIVATE_KEYS));
    expect(game.id).toBe(GAME_ID);
  });

  it('the LegalMovesView and MapView fixtures have exactly the fields of the schema', () => {
    expect(sorted(makeLegalMoves())).toEqual(sorted(LEGAL_KEYS));
    expect(sorted(MAP)).toEqual(sorted(MAP_KEYS));
  });
});
