import type { ApiEvent } from '../../../core/api/api-types';
import { MAP, makeGame } from '../../../core/api/game.fixtures';
import { EventContext, eventToText, isPrivateEvent, makeEventContext } from './event-text';

const NAMES: Record<number, string> = { 0: 'Ana', 1: 'Bruno', 2: 'Cora' };
const COUNTRIES: Record<string, string> = { brasil: 'Brasil', peru: 'Perú', chile: 'Chile', argentina: 'Argentina' };
const CONTINENTS: Record<string, string> = { 'america-del-sur': 'América del Sur', asia: 'Asia' };

const ctx: EventContext = {
  seatName: (seat) => NAMES[seat] ?? `Jugador ${seat + 1}`,
  territoryName: (id) => COUNTRIES[id] ?? id,
  continentName: (id) => CONTINENTS[id] ?? id,
};
const text = (event: ApiEvent) => eventToText(event, ctx);

describe('eventToText: one Spanish sentence per public event', () => {
  it('InitialArmiesPlaced', () => {
    expect(
      text({ type: 'InitialArmiesPlaced', seat: 0, placementRound: 1, placements: [{ territoryId: 'brasil', armies: 3 }, { territoryId: 'peru', armies: 2 }] }),
    ).toBe('Ana colocó 5 ejércitos: Brasil +3, Perú +2.');
    expect(text({ type: 'InitialArmiesPlaced', seat: 1, placementRound: 2, placements: [{ territoryId: 'chile', armies: 1 }] })).toBe(
      'Bruno colocó 1 ejército: Chile +1.',
    );
  });

  it('ReinforcementPoolComputed: country armies alone, with one bonus, with several', () => {
    expect(text({ type: 'ReinforcementPoolComputed', seat: 0, countryArmies: 4, continentBonuses: [] })).toBe('Ana recibe 4 ejércitos de refuerzo.');
    expect(
      text({ type: 'ReinforcementPoolComputed', seat: 0, countryArmies: 4, continentBonuses: [{ continentId: 'america-del-sur', armies: 3 }] }),
    ).toBe('Ana recibe 7 ejércitos de refuerzo: 4 por países y 3 por América del Sur.');
    expect(
      text({
        type: 'ReinforcementPoolComputed',
        seat: 1,
        countryArmies: 3,
        continentBonuses: [
          { continentId: 'america-del-sur', armies: 3 },
          { continentId: 'asia', armies: 7 },
        ],
      }),
    ).toBe('Bruno recibe 13 ejércitos de refuerzo: 3 por países, 3 por América del Sur y 7 por Asia.');
  });

  it('ReinforcementsPlaced', () => {
    expect(text({ type: 'ReinforcementsPlaced', seat: 2, placements: [{ territoryId: 'brasil', armies: 2 }, { territoryId: 'peru', armies: 1 }] })).toBe(
      'Cora reforzó: Brasil +2, Perú +1.',
    );
  });

  it('CardsTraded names the countries of the three cards (they become public) and the armies', () => {
    expect(text({ type: 'CardsTraded', seat: 0, cards: ['brasil', 'peru', 'chile'], armies: 7 })).toBe(
      'Ana canjeó 3 tarjetas (Brasil, Perú, Chile) por 7 ejércitos.',
    );
  });

  it('CardAwarded is masked: "recibió una tarjeta", even if a card id ever came with it', () => {
    expect(text({ type: 'CardAwarded', seat: 0, card: '' })).toBe('Ana recibió una tarjeta.');
    const leaked = text({ type: 'CardAwarded', seat: 0, card: 'brasil' });
    expect(leaked).toBe('Ana recibió una tarjeta.');
    expect(leaked).not.toContain('Brasil');
  });

  it('BonusArmiesPlaced', () => {
    expect(text({ type: 'BonusArmiesPlaced', seat: 1, territoryId: 'peru', armies: 2 })).toBe('Bruno recibió 2 ejércitos de premio en Perú.');
    expect(text({ type: 'BonusArmiesPlaced', seat: 1, territoryId: 'peru', armies: 1 })).toBe('Bruno recibió 1 ejército de premio en Perú.');
  });

  it('AttackResolved: who, where, the dice as sent and the losses', () => {
    expect(
      text({ type: 'AttackResolved', seat: 0, from: 'argentina', to: 'brasil', attackerDice: [6, 3], defenderDice: [5], attackerLosses: 0, defenderLosses: 1 }),
    ).toBe('Ana atacó Brasil desde Argentina. Dados 6 3 contra 5. Bajas: atacante 0, defensor 1.');
  });

  it('TerritoryConquered names the previous owner', () => {
    expect(text({ type: 'TerritoryConquered', seat: 0, from: 'argentina', to: 'brasil', previousOwner: 1 })).toBe('Ana conquistó Brasil a Bruno.');
  });

  it('ParticipantEliminated: with inherited cards (a count only), with one, with none', () => {
    expect(text({ type: 'ParticipantEliminated', eliminated: 1, by: 0, inheritedCards: ['', ''] })).toBe('Ana eliminó a Bruno y heredó 2 tarjetas.');
    expect(text({ type: 'ParticipantEliminated', eliminated: 1, by: 0, inheritedCards: [''] })).toBe('Ana eliminó a Bruno y heredó 1 tarjeta.');
    expect(text({ type: 'ParticipantEliminated', eliminated: 2, by: 0, inheritedCards: [] })).toBe('Ana eliminó a Cora.');
  });

  it('GameWon says how', () => {
    expect(text({ type: 'GameWon', seat: 0, reason: 'Elimination', closedBy: 0, byScore: false })).toBe('Ana ganó la partida por eliminación de todos los demás.');
    expect(text({ type: 'GameWon', seat: 1, reason: 'CommonObjective', closedBy: 1, byScore: false })).toBe('Bruno ganó la partida con el objetivo común.');
    expect(text({ type: 'GameWon', seat: 2, reason: 'SecretObjective', closedBy: 2, byScore: false })).toBe('Cora ganó la partida con su objetivo secreto.');
  });

  it('GameWon by score: who won, who closed the game and with what', () => {
    expect(text({ type: 'GameWon', seat: 1, reason: 'SecretObjective', closedBy: 0, byScore: true })).toBe(
      'Ganó Bruno por puntaje: Ana cerró la partida con su objetivo secreto.',
    );
    expect(text({ type: 'GameWon', seat: 0, reason: 'CommonObjective', closedBy: 2, byScore: true })).toBe(
      'Ganó Ana por puntaje: Cora cerró la partida con el objetivo común.',
    );
  });

  it('GameWon by score where the winner closed it too still reads well', () => {
    expect(text({ type: 'GameWon', seat: 0, reason: 'SecretObjective', closedBy: 0, byScore: true })).toBe(
      'Ganó Ana por puntaje: Ana cerró la partida con su objetivo secreto.',
    );
  });

  it('private events (never sent by the API) are defensively NOT rendered: an empty sentence', () => {
    const fulfilled = { type: 'MissionFulfilled', seat: 0, round: 3 } as unknown as ApiEvent;
    const decided = { type: 'MissionDecisionMade', seat: 0, keepPlaying: true } as unknown as ApiEvent;
    expect(text(fulfilled)).toBe('');
    expect(text(decided)).toBe('');
    expect(isPrivateEvent(fulfilled)).toBe(true);
    expect(isPrivateEvent(decided)).toBe(true);
    const ended: ApiEvent = { type: 'TurnEnded', seat: 0 };
    expect(isPrivateEvent(ended)).toBe(false);
  });

  it('ArmiesMovedAfterConquest: the TOTAL left on the conquered country', () => {
    expect(text({ type: 'ArmiesMovedAfterConquest', seat: 0, from: 'argentina', to: 'brasil', armies: 3 })).toBe('Ana dejó 3 ejércitos en Brasil.');
    expect(text({ type: 'ArmiesMovedAfterConquest', seat: 0, from: 'argentina', to: 'brasil', armies: 1 })).toBe('Ana dejó 1 ejército en Brasil.');
  });

  it('ArmiesRegrouped', () => {
    expect(text({ type: 'ArmiesRegrouped', seat: 1, from: 'brasil', to: 'peru', armies: 2 })).toBe('Bruno movió 2 ejércitos de Brasil a Perú.');
  });

  it('PhaseChanged names the phase it goes to', () => {
    expect(text({ type: 'PhaseChanged', seat: 0, from: 'Reinforcement', to: 'Attack' })).toBe('Ana pasa a Ataque.');
    expect(text({ type: 'PhaseChanged', seat: 0, from: 'Attack', to: 'Regroup' })).toBe('Ana pasa a Reagrupe.');
    expect(text({ type: 'PhaseChanged', seat: 0, from: 'Attack', to: 'Finished' })).toBe('La partida terminó.');
  });

  it('TurnStarted, TurnEnded, RoundAdvanced', () => {
    expect(text({ type: 'TurnStarted', seat: 0, round: 3, phase: 'Reinforcement' })).toBe('Empieza el turno de Ana (ronda 3, Refuerzo).');
    expect(text({ type: 'TurnEnded', seat: 1 })).toBe('Bruno terminó su turno.');
    expect(text({ type: 'RoundAdvanced', round: 4 })).toBe('Empieza la ronda 4.');
  });

  it('unknown seats and countries fall back to something readable, never "undefined"', () => {
    expect(text({ type: 'TurnEnded', seat: 7 })).toBe('Jugador 8 terminó su turno.');
    expect(text({ type: 'BonusArmiesPlaced', seat: 0, territoryId: 'atlantida', armies: 2 })).toBe('Ana recibió 2 ejércitos de premio en atlantida.');
  });

  it('EVERY event type the API can return has a sentence (the record below must list them all: it is checked by the compiler)', () => {
    const samples: Record<ApiEvent['type'], ApiEvent> = {
      InitialArmiesPlaced: { type: 'InitialArmiesPlaced', seat: 0, placementRound: 1, placements: [{ territoryId: 'brasil', armies: 1 }] },
      ReinforcementPoolComputed: { type: 'ReinforcementPoolComputed', seat: 0, countryArmies: 3, continentBonuses: [] },
      ReinforcementsPlaced: { type: 'ReinforcementsPlaced', seat: 0, placements: [{ territoryId: 'brasil', armies: 1 }] },
      CardsTraded: { type: 'CardsTraded', seat: 0, cards: ['brasil', 'peru', 'chile'], armies: 4 },
      CardAwarded: { type: 'CardAwarded', seat: 0, card: '' },
      BonusArmiesPlaced: { type: 'BonusArmiesPlaced', seat: 0, territoryId: 'brasil', armies: 2 },
      AttackResolved: { type: 'AttackResolved', seat: 0, from: 'brasil', to: 'peru', attackerDice: [4], defenderDice: [3], attackerLosses: 0, defenderLosses: 1 },
      TerritoryConquered: { type: 'TerritoryConquered', seat: 0, from: 'brasil', to: 'peru', previousOwner: 1 },
      ParticipantEliminated: { type: 'ParticipantEliminated', eliminated: 1, by: 0, inheritedCards: [] },
      GameWon: { type: 'GameWon', seat: 0, reason: 'Elimination', closedBy: 0, byScore: false },
      ArmiesMovedAfterConquest: { type: 'ArmiesMovedAfterConquest', seat: 0, from: 'brasil', to: 'peru', armies: 2 },
      ArmiesRegrouped: { type: 'ArmiesRegrouped', seat: 0, from: 'brasil', to: 'peru', armies: 2 },
      PhaseChanged: { type: 'PhaseChanged', seat: 0, from: 'Attack', to: 'Regroup' },
      TurnStarted: { type: 'TurnStarted', seat: 0, round: 1, phase: 'Attack' },
      TurnEnded: { type: 'TurnEnded', seat: 0 },
      RoundAdvanced: { type: 'RoundAdvanced', round: 2 },
    };
    expect(Object.keys(samples).length).toBe(16);
    for (const event of Object.values(samples)) {
      const sentence = text(event);
      expect(sentence, event.type).toMatch(/^[A-ZÁÉÍÓÚÑ].*\.$/);
      expect(sentence).not.toMatch(/undefined|null|\[object|NaN/);
    }
  });
});

describe('makeEventContext', () => {
  const game = makeGame();

  it('names seats from the participants and countries and continents from the map', () => {
    const c = makeEventContext(game, MAP);
    expect(c.seatName(0)).toBe('Ana');
    expect(c.seatName(2)).toBe('Cora');
    expect(c.territoryName('japon')).toBe('Japón');
    expect(c.continentName('america-del-sur')).toBe('América del Sur');
  });

  it('without the map the country id is shown; an unknown seat is "Jugador N"', () => {
    const c = makeEventContext(game, null);
    expect(c.territoryName('japon')).toBe('japon');
    expect(c.continentName('asia')).toBe('asia');
    expect(c.seatName(9)).toBe('Jugador 10');
  });

  it('without a game every seat is "Jugador N"', () => {
    expect(makeEventContext(null, MAP).seatName(0)).toBe('Jugador 1');
  });
});
