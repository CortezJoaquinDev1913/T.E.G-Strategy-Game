import type { ApiEvent, AttackResolvedEvent } from '../../../core/api/api-types';
import type { AttackOutcome } from '../../../core/state/game.store';
import { diceView } from './dice-view';
import type { EventContext } from './event-text';

const NAMES: Record<number, string> = { 0: 'Ana', 1: 'Bruno', 2: 'Cora' };
const COUNTRIES: Record<string, string> = { brasil: 'Brasil', argentina: 'Argentina' };
const ctx: EventContext = {
  seatName: (seat) => NAMES[seat] ?? `Jugador ${seat + 1}`,
  territoryName: (id) => COUNTRIES[id] ?? id,
  continentName: (id) => id,
};

const attack = (over: Partial<AttackResolvedEvent> = {}): AttackResolvedEvent => ({
  type: 'AttackResolved',
  seat: 0,
  from: 'argentina',
  to: 'brasil',
  attackerDice: [6, 3, 2],
  defenderDice: [5, 3],
  attackerLosses: 1,
  defenderLosses: 1,
  ...over,
});
const outcome = (event: AttackResolvedEvent, extra: ApiEvent[] = []): AttackOutcome => ({ gameId: 'g', seat: event.seat, round: 3, event, events: [event, ...extra] });
const conquered: ApiEvent = { type: 'TerritoryConquered', seat: 0, from: 'argentina', to: 'brasil', previousOwner: 1 };

describe('diceView (the view model of the dice tray)', () => {
  it('pairs the dice as sent (highest first): the attacker wins a pair only with a HIGHER die, a tie goes to the defender', () => {
    const view = diceView(outcome(attack({ attackerDice: [6, 3], defenderDice: [5, 3], attackerLosses: 1, defenderLosses: 1 })), ctx, 0);
    expect(view.pairs).toEqual([
      { attacker: 6, defender: 5, winner: 'attacker' },
      { attacker: 3, defender: 3, winner: 'defender' },
    ]);
  });

  it('a die without a rival (3 attacker dice against 2) is unpaired: nobody wins it', () => {
    const view = diceView(outcome(attack({ attackerDice: [6, 4, 2], defenderDice: [5, 1] })), ctx, 0);
    expect(view.pairs).toEqual([
      { attacker: 6, defender: 5, winner: 'attacker' },
      { attacker: 4, defender: 1, winner: 'attacker' },
      { attacker: 2, defender: null, winner: null },
    ]);
  });

  it('a defender die with no attacker die against it is unpaired too', () => {
    const view = diceView(outcome(attack({ attackerDice: [4], defenderDice: [3, 2, 1] })), ctx, 0);
    expect(view.pairs).toEqual([
      { attacker: 4, defender: 3, winner: 'attacker' },
      { attacker: null, defender: 2, winner: null },
      { attacker: null, defender: 1, winner: null },
    ]);
  });

  it('a tie on every pair makes the defender win them all', () => {
    const view = diceView(outcome(attack({ attackerDice: [5, 3], defenderDice: [5, 3], attackerLosses: 2, defenderLosses: 0 })), ctx, 0);
    expect(view.pairs.map((p) => p.winner)).toEqual(['defender', 'defender']);
  });

  it('carries the names of the countries, the attacker and the losses in words', () => {
    const view = diceView(outcome(attack({ attackerLosses: 1, defenderLosses: 0 })), ctx, 0);
    expect(view.fromName).toBe('Argentina');
    expect(view.toName).toBe('Brasil');
    expect(view.attackerName).toBe('Ana');
    expect(view.attackerLosses).toBe(1);
    expect(view.defenderLosses).toBe(0);
    expect(view.lossesText).toBe('Atacante pierde 1 ejército. Defensor pierde 0 ejércitos.');
  });

  describe('the headline', () => {
    it('your conquest: "Conquistaste X"', () => {
      expect(diceView(outcome(attack(), [conquered]), ctx, 0).headline).toBe('Conquistaste Brasil');
    });

    it('somebody else\'s conquest names them', () => {
      expect(diceView(outcome(attack({ seat: 2 }), [{ ...conquered, seat: 2 }]), ctx, 0).headline).toBe('Cora conquistó Brasil');
    });

    it('no conquest: "X resiste"', () => {
      expect(diceView(outcome(attack()), ctx, 0).headline).toBe('Brasil resiste');
    });

    it('a conquest of ANOTHER country in the same answer does not count', () => {
      expect(diceView(outcome(attack(), [{ ...conquered, to: 'peru' }]), ctx, 0).conquered).toBe(false);
    });

    it('conquered flag', () => {
      expect(diceView(outcome(attack(), [conquered]), ctx, 0).conquered).toBe(true);
      expect(diceView(outcome(attack()), ctx, 0).conquered).toBe(false);
    });
  });

  it('notes: an elimination and a win in the same answer are told', () => {
    const view = diceView(
      outcome(attack(), [conquered, { type: 'ParticipantEliminated', eliminated: 1, by: 0, inheritedCards: ['', ''] }, { type: 'GameWon', seat: 0, reason: 'Elimination', closedBy: 0, byScore: false }]),
      ctx,
      0,
    );
    expect(view.notes).toEqual(['Ana eliminó a Bruno y heredó 2 tarjetas.', 'Ana ganó la partida por eliminación de todos los demás.']);
  });

  it('no notes for an ordinary roll', () => {
    expect(diceView(outcome(attack()), ctx, 0).notes).toEqual([]);
  });

  it('a different roll gets a different key (so the tray is drawn anew and the dice can tumble again)', () => {
    const one = diceView(outcome(attack({ attackerDice: [6, 3] })), ctx, 0);
    const two = diceView(outcome(attack({ attackerDice: [6, 2] })), ctx, 0);
    expect(one.key).not.toBe(two.key);
  });

  it('works without a viewer (nobody sitting at the screen): third person', () => {
    expect(diceView(outcome(attack(), [conquered]), ctx, null).headline).toBe('Ana conquistó Brasil');
  });
});
