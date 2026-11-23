import type { AttackOutcome } from '../../../core/state/game.store';
import { EventContext, eventToText, plural } from './event-text';

/** One duel of the roll: the n-th highest die of each side. `winner` is null for a die with no rival. */
export interface DicePair {
  readonly attacker: number | null;
  readonly defender: number | null;
  readonly winner: 'attacker' | 'defender' | null;
}

/** Everything the dice tray shows about one roll. Pure data: the tray decides how to draw it. */
export interface DiceView {
  readonly key: string;
  readonly attackerName: string;
  readonly fromName: string;
  readonly toName: string;
  readonly pairs: readonly DicePair[];
  readonly attackerLosses: number;
  readonly defenderLosses: number;
  readonly lossesText: string;
  readonly conquered: boolean;
  readonly headline: string;
  /** Elimination and victory announced by the same answer. */
  readonly notes: readonly string[];
}

/**
 * The server sends both lists sorted from the highest die to the lowest and compares them in that order: the n-th attacker die
 * against the n-th defender die; the attacker needs a STRICTLY higher die, a tie is the defender's. Dice with no rival decide nothing.
 */
function pair(attackerDice: readonly number[], defenderDice: readonly number[]): DicePair[] {
  const length = Math.max(attackerDice.length, defenderDice.length);
  return Array.from({ length }, (_, i) => {
    const attacker = attackerDice[i] ?? null;
    const defender = defenderDice[i] ?? null;
    const winner = attacker === null || defender === null ? null : attacker > defender ? 'attacker' : 'defender';
    return { attacker, defender, winner };
  });
}

/** `viewerSeat` is who is looking at the screen: their own conquest reads "Conquistaste X", anyone else's names the conqueror. */
export function diceView(outcome: AttackOutcome, ctx: EventContext, viewerSeat: number | null): DiceView {
  const attack = outcome.event;
  const conquered = outcome.events.some((e) => e.type === 'TerritoryConquered' && e.to === attack.to);
  const toName = ctx.territoryName(attack.to);
  const attackerName = ctx.seatName(attack.seat);

  const headline = !conquered ? `${toName} resiste` : viewerSeat === attack.seat ? `Conquistaste ${toName}` : `${attackerName} conquistó ${toName}`;
  const notes = outcome.events.filter((e) => e.type === 'ParticipantEliminated' || e.type === 'GameWon').map((e) => eventToText(e, ctx));

  return {
    key: [attack.seat, attack.from, attack.to, attack.attackerDice.join(''), attack.defenderDice.join(''), attack.attackerLosses, attack.defenderLosses, outcome.round].join('|'),
    attackerName,
    fromName: ctx.territoryName(attack.from),
    toName,
    pairs: pair(attack.attackerDice, attack.defenderDice),
    attackerLosses: attack.attackerLosses,
    defenderLosses: attack.defenderLosses,
    lossesText: `Atacante pierde ${plural(attack.attackerLosses, 'ejército', 'ejércitos')}. Defensor pierde ${plural(attack.defenderLosses, 'ejército', 'ejércitos')}.`,
    conquered,
    headline,
    notes,
  };
}
