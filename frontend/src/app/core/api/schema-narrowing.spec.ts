// What the OpenAPI document promises (oneOf + discriminator "type") must survive the generator: `switch (x.type)` has to give back
// the fields of THAT command / event and nothing else, and nothing may collapse into `unknown` or `any`. Checked by the compiler.
// A command or an event added, removed or renamed in the backend breaks this file after `npm run gen:api`: that is the signal to
// update the app (see also api-types.conformity.spec.ts).
import { expectTypeOf } from 'vitest';
import type { components } from './schema';
import { expectEqual } from './type-assert.fixtures';

type S = components['schemas'];
type Command = S['ApiCommand'];
type Event = S['ApiEvent'];
type Narrow<U extends { type: string }, K extends U['type']> = Extract<U, { type: K }>;

describe('generated commands: a discriminated union on `type`', () => {
  it('the 9 discriminator values, no more, no less', () => {
    expectTypeOf<Command['type']>().toEqualTypeOf<
      | 'PlaceInitialArmies'
      | 'PlaceReinforcements'
      | 'TradeCards'
      | 'StartRegroup'
      | 'Attack'
      | 'Regroup'
      | 'MoveAfterConquest'
      | 'DecideAfterMission'
      | 'EndTurn'
    >();
  });

  it('nothing collapsed into unknown or any', () => {
    expectTypeOf<Command>().not.toBeAny();
    expectTypeOf<Command>().not.toBeUnknown();
    expectTypeOf<Command>().not.toBeNever();
    expectEqual<keyof Command, 'type' | 'seat'>(); // only what ALL members share is reachable without narrowing
  });

  it('each value of `type` narrows to its own member', () => {
    type ByType = { [K in Command['type']]: Narrow<Command, K> };
    expectEqual<
      ByType,
      {
      PlaceInitialArmies: S['PlaceInitialArmiesCommand'];
      PlaceReinforcements: S['PlaceReinforcementsCommand'];
      TradeCards: S['TradeCardsCommand'];
      StartRegroup: S['StartRegroupCommand'];
      Attack: S['AttackCommand'];
      Regroup: S['RegroupCommand'];
      MoveAfterConquest: S['MoveAfterConquestCommand'];
      DecideAfterMission: S['DecideAfterMissionCommand'];
      EndTurn: S['EndTurnCommand'];
      }
    >();
  });

  it('switch (command.type) gives the fields of that command (control-flow narrowing)', () => {
    const fieldsOf = (cmd: Command) => {
      switch (cmd.type) {
        case 'PlaceInitialArmies':
          expectTypeOf(cmd).toEqualTypeOf<S['PlaceInitialArmiesCommand']>();
          expectTypeOf(cmd.placements).toEqualTypeOf<S['Placement'][]>();
          return ['seat', 'placements'];
        case 'PlaceReinforcements':
          expectTypeOf(cmd).toEqualTypeOf<S['PlaceReinforcementsCommand']>();
          expectTypeOf(cmd.placements).toEqualTypeOf<S['Placement'][]>();
          return ['seat', 'placements'];
        case 'TradeCards':
          expectTypeOf(cmd).toEqualTypeOf<S['TradeCardsCommand']>();
          expectTypeOf(cmd.cards).toEqualTypeOf<string[]>();
          return ['seat', 'cards'];
        case 'StartRegroup':
          expectTypeOf(cmd).toEqualTypeOf<S['StartRegroupCommand']>();
          expectTypeOf<keyof typeof cmd>().toEqualTypeOf<'type' | 'seat'>();
          return ['seat'];
        case 'Attack':
          expectTypeOf(cmd).toEqualTypeOf<S['AttackCommand']>();
          expectTypeOf(cmd.from).toBeString();
          expectTypeOf(cmd.to).toBeString();
          return ['seat', 'from', 'to'];
        case 'Regroup':
          expectTypeOf(cmd).toEqualTypeOf<S['RegroupCommand']>();
          expectTypeOf(cmd.armies).toBeNumber();
          return ['seat', 'from', 'to', 'armies'];
        case 'MoveAfterConquest':
          expectTypeOf(cmd).toEqualTypeOf<S['MoveAfterConquestCommand']>();
          expectTypeOf(cmd.armies).toBeNumber();
          return ['seat', 'armies'];
        case 'DecideAfterMission':
          expectTypeOf(cmd).toEqualTypeOf<S['DecideAfterMissionCommand']>();
          expectTypeOf(cmd.keepPlaying).toBeBoolean();
          return ['seat', 'keepPlaying'];
        case 'EndTurn':
          expectTypeOf(cmd).toEqualTypeOf<S['EndTurnCommand']>();
          expectTypeOf<keyof typeof cmd>().toEqualTypeOf<'type' | 'seat'>();
          return ['seat'];
        default:
          expectTypeOf(cmd).toBeNever(); // exhaustive: a new command in the backend lands here and fails the build
          return [];
      }
    };
    // a real value per command, to run the switch (the types above are the point; this proves the cases are reachable)
    const samples: Command[] = [
      { type: 'PlaceInitialArmies', seat: 0, placements: [] },
      { type: 'PlaceReinforcements', seat: 0, placements: [] },
      { type: 'TradeCards', seat: 0, cards: [] },
      { type: 'StartRegroup', seat: 0 },
      { type: 'Attack', seat: 0, from: 'a', to: 'b' },
      { type: 'Regroup', seat: 0, from: 'a', to: 'b', armies: 1 },
      { type: 'MoveAfterConquest', seat: 0, armies: 2 },
      { type: 'DecideAfterMission', seat: 0, keepPlaying: true },
      { type: 'EndTurn', seat: 0 },
    ];
    expect(samples.map((c) => fieldsOf(c).join(','))).toEqual([
      'seat,placements',
      'seat,placements',
      'seat,cards',
      'seat',
      'seat,from,to',
      'seat,from,to,armies',
      'seat,armies',
      'seat,keepPlaying',
      'seat',
    ]);
  });
});

describe('generated events: a discriminated union on `type`', () => {
  it('the 16 discriminator values, no more, no less', () => {
    expectTypeOf<Event['type']>().toEqualTypeOf<
      | 'InitialArmiesPlaced'
      | 'ReinforcementPoolComputed'
      | 'ReinforcementsPlaced'
      | 'CardsTraded'
      | 'CardAwarded'
      | 'BonusArmiesPlaced'
      | 'AttackResolved'
      | 'TerritoryConquered'
      | 'ParticipantEliminated'
      | 'GameWon'
      | 'ArmiesMovedAfterConquest'
      | 'ArmiesRegrouped'
      | 'PhaseChanged'
      | 'TurnStarted'
      | 'TurnEnded'
      | 'RoundAdvanced'
    >();
  });

  it('nothing collapsed into unknown or any', () => {
    expectTypeOf<Event>().not.toBeAny();
    expectTypeOf<Event>().not.toBeUnknown();
    expectTypeOf<Event>().not.toBeNever();
    expectEqual<keyof Event, 'type'>(); // RoundAdvanced and ParticipantEliminated have no `seat`
  });

  it('each value of `type` narrows to its own member', () => {
    type ByType = { [K in Event['type']]: Narrow<Event, K> };
    expectEqual<
      ByType,
      {
      InitialArmiesPlaced: S['InitialArmiesPlacedEvent'];
      ReinforcementPoolComputed: S['ReinforcementPoolComputedEvent'];
      ReinforcementsPlaced: S['ReinforcementsPlacedEvent'];
      CardsTraded: S['CardsTradedEvent'];
      CardAwarded: S['CardAwardedEvent'];
      BonusArmiesPlaced: S['BonusArmiesPlacedEvent'];
      AttackResolved: S['AttackResolvedEvent'];
      TerritoryConquered: S['TerritoryConqueredEvent'];
      ParticipantEliminated: S['ParticipantEliminatedEvent'];
      GameWon: S['GameWonEvent'];
      ArmiesMovedAfterConquest: S['ArmiesMovedAfterConquestEvent'];
      ArmiesRegrouped: S['ArmiesRegroupedEvent'];
      PhaseChanged: S['PhaseChangedEvent'];
      TurnStarted: S['TurnStartedEvent'];
      TurnEnded: S['TurnEndedEvent'];
      RoundAdvanced: S['RoundAdvancedEvent'];
      }
    >();
  });

  it('switch (event.type) gives the fields of that event (control-flow narrowing)', () => {
    const fieldsOf = (event: Event): string => {
      switch (event.type) {
        case 'InitialArmiesPlaced':
          expectTypeOf(event).toEqualTypeOf<S['InitialArmiesPlacedEvent']>();
          expectTypeOf(event.placementRound).toBeNumber();
          return 'placementRound';
        case 'ReinforcementPoolComputed':
          expectTypeOf(event).toEqualTypeOf<S['ReinforcementPoolComputedEvent']>();
          expectTypeOf(event.continentBonuses).toEqualTypeOf<S['ContinentPoolView'][]>();
          return 'countryArmies';
        case 'ReinforcementsPlaced':
          expectTypeOf(event).toEqualTypeOf<S['ReinforcementsPlacedEvent']>();
          expectTypeOf(event.placements).toEqualTypeOf<S['Placement'][]>();
          return 'placements';
        case 'CardsTraded':
          expectTypeOf(event).toEqualTypeOf<S['CardsTradedEvent']>();
          expectTypeOf(event.cards).toEqualTypeOf<string[]>();
          return 'cards';
        case 'CardAwarded':
          expectTypeOf(event).toEqualTypeOf<S['CardAwardedEvent']>();
          expectTypeOf(event.card).toBeString();
          return 'card';
        case 'BonusArmiesPlaced':
          expectTypeOf(event).toEqualTypeOf<S['BonusArmiesPlacedEvent']>();
          expectTypeOf(event.territoryId).toBeString();
          return 'territoryId';
        case 'AttackResolved':
          expectTypeOf(event).toEqualTypeOf<S['AttackResolvedEvent']>();
          expectTypeOf(event.attackerDice).toEqualTypeOf<number[]>();
          expectTypeOf(event.defenderLosses).toBeNumber();
          return 'attackerDice';
        case 'TerritoryConquered':
          expectTypeOf(event).toEqualTypeOf<S['TerritoryConqueredEvent']>();
          expectTypeOf(event.previousOwner).toBeNumber();
          return 'previousOwner';
        case 'ParticipantEliminated':
          expectTypeOf(event).toEqualTypeOf<S['ParticipantEliminatedEvent']>();
          expectTypeOf<keyof typeof event>().toEqualTypeOf<'type' | 'eliminated' | 'by' | 'inheritedCards'>();
          return 'eliminated';
        case 'GameWon':
          expectTypeOf(event).toEqualTypeOf<S['GameWonEvent']>();
          expectTypeOf(event.reason).toEqualTypeOf<S['WinReason']>();
          expectTypeOf(event.closedBy).toBeNumber();
          expectTypeOf(event.byScore).toBeBoolean();
          return 'reason';
        case 'ArmiesMovedAfterConquest':
          expectTypeOf(event).toEqualTypeOf<S['ArmiesMovedAfterConquestEvent']>();
          return 'armies+to';
        case 'ArmiesRegrouped':
          expectTypeOf(event).toEqualTypeOf<S['ArmiesRegroupedEvent']>();
          return 'armies+from+to';
        case 'PhaseChanged':
          expectTypeOf(event).toEqualTypeOf<S['PhaseChangedEvent']>();
          expectTypeOf(event.to).toEqualTypeOf<S['GamePhase']>();
          return 'from+to';
        case 'TurnStarted':
          expectTypeOf(event).toEqualTypeOf<S['TurnStartedEvent']>();
          expectTypeOf(event.phase).toEqualTypeOf<S['GamePhase']>();
          return 'round+phase';
        case 'TurnEnded':
          expectTypeOf(event).toEqualTypeOf<S['TurnEndedEvent']>();
          expectTypeOf<keyof typeof event>().toEqualTypeOf<'type' | 'seat'>();
          return 'seat';
        case 'RoundAdvanced':
          expectTypeOf(event).toEqualTypeOf<S['RoundAdvancedEvent']>();
          expectTypeOf<keyof typeof event>().toEqualTypeOf<'type' | 'round'>();
          return 'round';
        default:
          expectTypeOf(event).toBeNever(); // exhaustive: a new event in the backend lands here and fails the build
          return '';
      }
    };
    const samples: Event[] = [
      { type: 'InitialArmiesPlaced', seat: 0, placementRound: 1, placements: [] },
      { type: 'ReinforcementPoolComputed', seat: 0, countryArmies: 3, continentBonuses: [] },
      { type: 'ReinforcementsPlaced', seat: 0, placements: [] },
      { type: 'CardsTraded', seat: 0, cards: [], armies: 4 },
      { type: 'CardAwarded', seat: 0, card: '' },
      { type: 'BonusArmiesPlaced', seat: 0, territoryId: 'brasil', armies: 2 },
      { type: 'AttackResolved', seat: 0, from: 'a', to: 'b', attackerDice: [6], defenderDice: [1], attackerLosses: 0, defenderLosses: 1 },
      { type: 'TerritoryConquered', seat: 0, from: 'a', to: 'b', previousOwner: 1 },
      { type: 'ParticipantEliminated', eliminated: 1, by: 0, inheritedCards: [] },
      { type: 'GameWon', seat: 0, reason: 'Elimination', closedBy: 0, byScore: false },
      { type: 'ArmiesMovedAfterConquest', seat: 0, from: 'a', to: 'b', armies: 2 },
      { type: 'ArmiesRegrouped', seat: 0, from: 'a', to: 'b', armies: 1 },
      { type: 'PhaseChanged', seat: 0, from: 'Attack', to: 'Regroup' },
      { type: 'TurnStarted', seat: 0, round: 1, phase: 'Reinforcement' },
      { type: 'TurnEnded', seat: 0 },
      { type: 'RoundAdvanced', round: 2 },
    ];
    expect(new Set(samples.map((e) => e.type)).size).toBe(16);
    expect(samples.map(fieldsOf)).toEqual([
      'placementRound',
      'countryArmies',
      'placements',
      'cards',
      'card',
      'territoryId',
      'attackerDice',
      'previousOwner',
      'eliminated',
      'reason',
      'armies+to',
      'armies+from+to',
      'from+to',
      'round+phase',
      'seat',
      'round',
    ]);
  });
});

describe('the other places where the unions travel', () => {
  it('a submit body, an action answer and a history entry carry the SAME unions (not a copy)', () => {
    expectEqual<S['SubmitActionBody']['command'], Command>();
    expectEqual<S['BotTurnResponse']['command'], Command>();
    expectEqual<S['ActionResponse']['events'][number], Event>();
    expectEqual<S['BotTurnResponse']['events'][number], Event>();
    expectEqual<S['HistoryEntry']['event'], Event>();
  });
});
