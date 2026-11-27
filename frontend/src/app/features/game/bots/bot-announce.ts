import type { ApiEvent } from '../../../core/api/api-types';
import { EventContext, eventToText } from '../turn/event-text';

/** Events that are bookkeeping around an action, never the action itself. */
const BOOKKEEPING: ReadonlySet<ApiEvent['type']> = new Set(['PhaseChanged', 'TurnStarted', 'RoundAdvanced', 'ReinforcementPoolComputed']);

/** The one line that says what a bot just did: its action, not the phase changes that came with it. Null when nothing happened. */
export function describeStep(events: readonly ApiEvent[], ctx: EventContext): string | null {
  const main = events.find((e) => !BOOKKEEPING.has(e.type)) ?? events[0];
  return main ? eventToText(main, ctx) : null;
}

/** What deserves to interrupt a screen reader: a country changing hands, a player falling and the end of the game. Nothing else. */
export function announcementsOf(events: readonly ApiEvent[], ctx: EventContext): string[] {
  return events.filter((e) => e.type === 'TerritoryConquered' || e.type === 'ParticipantEliminated' || e.type === 'GameWon').map((e) => eventToText(e, ctx));
}

export function turnAnnouncement(botName: string): string {
  return `Turno de ${botName} (bot)`;
}
