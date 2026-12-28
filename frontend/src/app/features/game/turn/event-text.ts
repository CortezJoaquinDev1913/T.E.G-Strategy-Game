import type { ApiEvent, GameView, MapView, Placement } from '../../../core/api/api-types';
import { phaseLabel, winReasonLabel } from '../game-labels';

/** What a sentence needs to name people and places. */
export interface EventContext {
  seatName(seat: number): string;
  territoryName(id: string): string;
  continentName(id: string): string;
}

/** The events that only the Domain knows (the latch of a mission and its answer). The API never sends them; if one ever arrives it is not shown. */
const PRIVATE_EVENTS: ReadonlySet<string> = new Set(['MissionFulfilled', 'MissionDecisionMade']);

export function isPrivateEvent(event: { readonly type: string }): boolean {
  return PRIVATE_EVENTS.has(event.type);
}

/** Names from the game (participants) and the map (countries, continents); anything unknown is shown readably, never "undefined". */
export function makeEventContext(game: GameView | null, map: MapView | null): EventContext {
  const seats = new Map((game?.participants ?? []).map((p) => [p.seat, p.name]));
  const territories = new Map((map?.territories ?? []).map((t) => [t.id, t.name]));
  const continents = new Map((map?.continents ?? []).map((c) => [c.id, c.name]));
  return {
    seatName: (seat) => seats.get(seat) ?? `Jugador ${seat + 1}`,
    territoryName: (id) => territories.get(id) ?? id,
    continentName: (id) => continents.get(id) ?? id,
  };
}

/** "1 ejército" / "2 ejércitos". */
export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

const armies = (n: number) => plural(n, 'ejército', 'ejércitos');
const cards = (n: number) => plural(n, 'tarjeta', 'tarjetas');

function placementsText(placements: readonly Placement[], ctx: EventContext): string {
  return placements.map((p) => `${ctx.territoryName(p.territoryId)} +${p.armies}`).join(', ');
}

function joinWithAnd(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`;
}

/**
 * One Spanish sentence for an event, from the PUBLIC event DTOs only: a drawn or inherited card is masked by the server
 * ("" per card) and is never revealed here, whatever the payload says.
 */
export function eventToText(event: ApiEvent, ctx: EventContext): string {
  const who = (seat: number) => ctx.seatName(seat);
  const place = (id: string) => ctx.territoryName(id);
  if (isPrivateEvent(event)) return ''; // never rendered: the API filters them, this is the second lock

  switch (event.type) {
    case 'InitialArmiesPlaced': {
      const total = event.placements.reduce((sum, p) => sum + p.armies, 0);
      return `${who(event.seat)} colocó ${armies(total)}: ${placementsText(event.placements, ctx)}.`;
    }
    case 'ReinforcementPoolComputed': {
      const bonusTotal = event.continentBonuses.reduce((sum, b) => sum + b.armies, 0);
      const total = event.countryArmies + bonusTotal;
      if (event.continentBonuses.length === 0) return `${who(event.seat)} recibe ${armies(total)} de refuerzo.`;
      const parts = [`${event.countryArmies} por países`, ...event.continentBonuses.map((b) => `${b.armies} por ${ctx.continentName(b.continentId)}`)];
      return `${who(event.seat)} recibe ${armies(total)} de refuerzo: ${joinWithAnd(parts)}.`;
    }
    case 'ReinforcementsPlaced':
      return `${who(event.seat)} reforzó: ${placementsText(event.placements, ctx)}.`;
    case 'CardsTraded':
      return `${who(event.seat)} canjeó ${cards(event.cards.length)} (${event.cards.map(place).join(', ')}) por ${armies(event.armies)}.`;
    case 'CardAwarded':
      return `${who(event.seat)} recibió una tarjeta.`; // which one is a secret
    case 'BonusArmiesPlaced':
      return `${who(event.seat)} recibió ${armies(event.armies)} de premio en ${place(event.territoryId)}.`;
    case 'AttackResolved':
      return (
        `${who(event.seat)} atacó ${place(event.to)} desde ${place(event.from)}. ` +
        `Dados ${event.attackerDice.join(' ')} contra ${event.defenderDice.join(' ')}. ` +
        `Bajas: atacante ${event.attackerLosses}, defensor ${event.defenderLosses}.`
      );
    case 'TerritoryConquered':
      return `${who(event.seat)} conquistó ${place(event.to)} a ${who(event.previousOwner)}.`;
    case 'ParticipantEliminated': {
      const base = `${who(event.by)} eliminó a ${who(event.eliminated)}`;
      return event.inheritedCards.length > 0 ? `${base} y heredó ${cards(event.inheritedCards.length)}.` : `${base}.`;
    }
    case 'GameWon':
      // `reason` is how the game CLOSED; when the score decided, the winner may not be who closed it.
      return event.byScore
        ? `Ganó ${who(event.seat)} por puntaje: ${who(event.closedBy)} cerró la partida ${winReasonLabel(event.reason)}.`
        : `${who(event.seat)} ganó la partida ${winReasonLabel(event.reason)}.`;
    case 'ArmiesMovedAfterConquest':
      return `${who(event.seat)} dejó ${armies(event.armies)} en ${place(event.to)}.`;
    case 'ArmiesRegrouped':
      return `${who(event.seat)} movió ${armies(event.armies)} de ${place(event.from)} a ${place(event.to)}.`;
    case 'PhaseChanged':
      return event.to === 'Finished' ? 'La partida terminó.' : `${who(event.seat)} pasa a ${phaseLabel(event.to)}.`;
    case 'TurnStarted':
      return `Empieza el turno de ${who(event.seat)} (ronda ${event.round}, ${phaseLabel(event.phase)}).`;
    case 'TurnEnded':
      return `${who(event.seat)} terminó su turno.`;
    case 'RoundAdvanced':
      return `Empieza la ronda ${event.round}.`;
  }
}
