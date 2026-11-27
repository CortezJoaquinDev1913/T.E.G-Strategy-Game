import type { ApiEvent } from '../../../core/api/api-types';
import { MAP, makeGame } from '../../../core/api/game.fixtures';
import { makeEventContext } from '../turn/event-text';
import { announcementsOf, describeStep, turnAnnouncement } from './bot-announce';

const ctx = makeEventContext(makeGame(), MAP);

const attack: ApiEvent = { type: 'AttackResolved', seat: 2, from: 'egipto', to: 'alaska', attackerDice: [6], defenderDice: [2], attackerLosses: 0, defenderLosses: 1 };
const conquered: ApiEvent = { type: 'TerritoryConquered', seat: 2, from: 'egipto', to: 'alaska', previousOwner: 1 };
const eliminated: ApiEvent = { type: 'ParticipantEliminated', eliminated: 1, by: 2, inheritedCards: ['', ''] };
const won: ApiEvent = { type: 'GameWon', seat: 2, reason: 'Elimination' };

describe('describeStep: the one line shown for a bot action', () => {
  it('the action itself, not the bookkeeping around it', () => {
    const events: ApiEvent[] = [{ type: 'PhaseChanged', seat: 2, from: 'Reinforcement', to: 'Attack' }, attack, conquered];
    expect(describeStep(events, ctx)).toBe('Cora atacó Alaska desde Egipto. Dados 6 contra 2. Bajas: atacante 0, defensor 1.');
  });

  it('ending the turn reads "terminó su turno"', () => {
    const events: ApiEvent[] = [{ type: 'TurnEnded', seat: 2 }, { type: 'TurnStarted', seat: 0, round: 4, phase: 'Reinforcement' }];
    expect(describeStep(events, ctx)).toBe('Cora terminó su turno.');
  });

  it('when only bookkeeping came, that is what is said; nothing at all is null', () => {
    expect(describeStep([{ type: 'RoundAdvanced', round: 4 }], ctx)).toBe('Empieza la ronda 4.');
    expect(describeStep([], ctx)).toBeNull();
  });

  it('a bot reinforcing names the places', () => {
    const placed: ApiEvent = { type: 'ReinforcementsPlaced', seat: 2, placements: [{ territoryId: 'egipto', armies: 3 }] };
    expect(describeStep([{ type: 'ReinforcementPoolComputed', seat: 2, countryArmies: 3, continentBonuses: [] }, placed], ctx)).toBe('Cora reforzó: Egipto +3.');
  });
});

describe('announcementsOf: what is worth interrupting a screen reader for', () => {
  it('a conquest, an elimination and a win; never a plain attack or a placement', () => {
    expect(announcementsOf([attack], ctx)).toEqual([]);
    expect(announcementsOf([{ type: 'ReinforcementsPlaced', seat: 2, placements: [{ territoryId: 'egipto', armies: 1 }] }], ctx)).toEqual([]);
    expect(announcementsOf([attack, conquered], ctx)).toEqual(['Cora conquistó Alaska a Bruno.']);
    expect(announcementsOf([attack, conquered, eliminated, won], ctx)).toEqual([
      'Cora conquistó Alaska a Bruno.',
      'Cora eliminó a Bruno y heredó 2 tarjetas.',
      'Cora ganó la partida por eliminación de todos los demás.',
    ]);
  });
});

describe('turnAnnouncement', () => {
  it('names the bot', () => {
    expect(turnAnnouncement('Cora')).toBe('Turno de Cora (bot)');
  });
});
