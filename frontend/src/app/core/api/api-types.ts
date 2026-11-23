/*
 * SCHEMA NOTICE: these types are HAND-WRITTEN mirrors of the backend contracts
 * (backend/src/Teg.Api/Contracts/*.cs and backend/src/Teg.Application/Views/GameView.cs).
 * Task 17.2 replaces them with the types generated from /openapi/v1.json (`npm run gen:api`, core/api/schema.d.ts).
 * Until then, change them ONLY together with the C# records. Wire format: camelCase, enums as their C# names.
 */
import type { PlayerColor } from '../../shared/ui/player-shapes';

export type { PlayerColor };

// ---- enums (strings, exactly as the C# names) ----------------------------------------------------------------------------------

export type ParticipantKind = 'Human' | 'Bot';
export type GamePhase = 'InitialPlacement' | 'Reinforcement' | 'Attack' | 'Regroup' | 'Card' | 'Finished';
export type GameStatus = 'Active' | 'Finished';
export type WinReason = 'Elimination' | 'CommonObjective' | 'SecretObjective';
export type ObjectiveKind = 'None' | 'Common' | 'Occupation' | 'Destruction';
export type GameStatusFilter = 'Active' | 'Finished' | 'All';
/** Map enums are lowercase on the wire (the strings of docs/mapa.json). */
export type MapCardSymbol = 'galeon' | 'globo' | 'canon';
export type MapBorderType = 'land' | 'bridge';

// ---- game view -------------------------------------------------------------------------------------------------------------------

export interface ParticipantView {
  readonly seat: number;
  readonly name: string;
  readonly kind: ParticipantKind;
  readonly color: PlayerColor;
  readonly eliminated: boolean;
  readonly cardCount: number;
  readonly tradesDone: number;
  readonly territoryCount: number;
}

export interface TerritoryView {
  readonly id: string;
  readonly owner: number;
  readonly armies: number;
}

export interface ContinentPoolView {
  readonly continentId: string;
  readonly armies: number;
}

export interface PendingConquestView {
  readonly from: string;
  readonly to: string;
}

export interface TurnView {
  readonly freeArmies: number;
  readonly continentPools: readonly ContinentPoolView[];
  readonly conquestsThisTurn: number;
  readonly pendingConquest: PendingConquestView | null;
  readonly botActions: number;
}

/** `number` is the objective of reglas.md section 8 (occupation 1-9, destruction 10-15; null for none and common). */
export interface ObjectiveView {
  readonly kind: ObjectiveKind;
  readonly number: number | null;
  readonly target: PlayerColor | null;
}

export interface CardView {
  readonly territoryId: string;
  readonly bonusClaimed: boolean;
}

/** What only the ACTIVE participant may see; null once the game is finished. */
export interface ActivePrivateView {
  readonly seat: number;
  readonly objective: ObjectiveView;
  readonly cards: readonly CardView[];
}

export interface GameView {
  readonly id: string;
  readonly version: number;
  readonly status: GameStatus;
  readonly phase: GamePhase;
  readonly placementRound: number;
  readonly round: number;
  readonly firstSeat: number;
  readonly activeSeat: number;
  readonly ranking: readonly number[];
  readonly participants: readonly ParticipantView[];
  readonly territories: readonly TerritoryView[];
  readonly turn: TurnView;
  readonly drawPileCount: number;
  readonly discardPileCount: number;
  readonly winner: number | null;
  readonly winReason: WinReason | null;
  readonly activePrivate: ActivePrivateView | null;
}

export interface GameSummary {
  readonly id: string;
  readonly status: GameStatus;
  readonly version: number;
  readonly phase: GamePhase;
  readonly round: number;
  readonly activeSeat: number;
  readonly participants: readonly ParticipantView[];
  readonly winner: number | null;
}

// ---- requests --------------------------------------------------------------------------------------------------------------------

export interface ParticipantBody {
  readonly name: string;
  readonly kind: ParticipantKind;
  readonly color: PlayerColor;
}

/** 2 to 4 participants in table order, at least one human, different colours. The seed is optional (the server draws one). */
export interface CreateGameRequest {
  readonly participants: readonly ParticipantBody[];
  readonly seed?: number | null;
}

export interface Placement {
  readonly territoryId: string;
  readonly armies: number;
}

/** A command: `type` is the discriminator (the engine's command name); `seat` is who acts (the active participant). */
export type ApiCommand =
  | { readonly type: 'PlaceInitialArmies'; readonly seat: number; readonly placements: readonly Placement[] }
  | { readonly type: 'PlaceReinforcements'; readonly seat: number; readonly placements: readonly Placement[] }
  | { readonly type: 'TradeCards'; readonly seat: number; readonly cards: readonly string[] }
  | { readonly type: 'StartRegroup'; readonly seat: number }
  | { readonly type: 'Attack'; readonly seat: number; readonly from: string; readonly to: string }
  | { readonly type: 'Regroup'; readonly seat: number; readonly from: string; readonly to: string; readonly armies: number }
  /** `armies` is the TOTAL the conquered country ends up with (1 to 3). */
  | { readonly type: 'MoveAfterConquest'; readonly seat: number; readonly armies: number }
  | { readonly type: 'EndTurn'; readonly seat: number };

export interface SubmitActionRequest {
  readonly expectedVersion: number;
  /** A uuid of its own per user action: repeating the same one is harmless (409 ALREADY_APPLIED). */
  readonly commandId: string;
  readonly command: ApiCommand;
}

export interface BotTurnRequest {
  readonly expectedVersion?: number | null;
}

// ---- events and action responses ------------------------------------------------------------------------------------------------

export type ApiEvent =
  | { readonly type: 'InitialArmiesPlaced'; readonly seat: number; readonly placementRound: number; readonly placements: readonly Placement[] }
  | {
      readonly type: 'ReinforcementPoolComputed';
      readonly seat: number;
      readonly countryArmies: number;
      readonly continentBonuses: readonly ContinentPoolView[];
    }
  | { readonly type: 'ReinforcementsPlaced'; readonly seat: number; readonly placements: readonly Placement[] }
  | { readonly type: 'CardsTraded'; readonly seat: number; readonly cards: readonly string[]; readonly armies: number }
  /** `card` is always "": which card was drawn is a secret. */
  | { readonly type: 'CardAwarded'; readonly seat: number; readonly card: string }
  | { readonly type: 'BonusArmiesPlaced'; readonly seat: number; readonly territoryId: string; readonly armies: number }
  | {
      readonly type: 'AttackResolved';
      readonly seat: number;
      readonly from: string;
      readonly to: string;
      readonly attackerDice: readonly number[];
      readonly defenderDice: readonly number[];
      readonly attackerLosses: number;
      readonly defenderLosses: number;
    }
  | { readonly type: 'TerritoryConquered'; readonly seat: number; readonly from: string; readonly to: string; readonly previousOwner: number }
  /** `inheritedCards` holds one "" per card. */
  | { readonly type: 'ParticipantEliminated'; readonly eliminated: number; readonly by: number; readonly inheritedCards: readonly string[] }
  | { readonly type: 'GameWon'; readonly seat: number; readonly reason: WinReason }
  | { readonly type: 'ArmiesMovedAfterConquest'; readonly seat: number; readonly from: string; readonly to: string; readonly armies: number }
  | { readonly type: 'ArmiesRegrouped'; readonly seat: number; readonly from: string; readonly to: string; readonly armies: number }
  | { readonly type: 'PhaseChanged'; readonly seat: number; readonly from: GamePhase; readonly to: GamePhase }
  | { readonly type: 'TurnStarted'; readonly seat: number; readonly round: number; readonly phase: GamePhase }
  | { readonly type: 'TurnEnded'; readonly seat: number }
  | { readonly type: 'RoundAdvanced'; readonly round: number };

/** One event type picked out of the union (e.g. `EventOf<'AttackResolved'>`). */
export type EventOf<T extends ApiEvent['type']> = Extract<ApiEvent, { readonly type: T }>;
export type AttackResolvedEvent = EventOf<'AttackResolved'>;

export interface ActionResponse {
  readonly game: GameView;
  readonly events: readonly ApiEvent[];
}

export interface BotTurnResponse {
  readonly game: GameView;
  readonly events: readonly ApiEvent[];
  readonly command: ApiCommand;
}

/** `seq` numbers every event the store has: events that are not shown leave gaps. */
export interface HistoryEntry {
  readonly seq: number;
  readonly version: number;
  readonly commandId: string;
  readonly actorSeat: number;
  readonly event: ApiEvent;
}

// ---- legal moves -----------------------------------------------------------------------------------------------------------------

export interface PlacementPoolView {
  readonly continentId: string | null;
  readonly armies: number;
  readonly territoryIds: readonly string[];
}

export interface TradeOptionView {
  readonly cards: readonly string[];
  readonly armies: number;
}

export interface AttackOptionView {
  readonly from: string;
  readonly to: string;
}

export interface OccupationRangeView {
  readonly min: number;
  readonly max: number;
}

export interface RegroupOptionView {
  readonly from: string;
  readonly to: string;
  readonly maxArmies: number;
}

export interface LegalMovesView {
  readonly seat: number;
  readonly phase: GamePhase;
  readonly canEndTurn: boolean;
  readonly canStartRegroup: boolean;
  readonly canPlace: boolean;
  readonly mustPlaceAll: boolean;
  readonly tradeMandatory: boolean;
  readonly hasMoves: boolean;
  readonly pools: readonly PlacementPoolView[];
  readonly trades: readonly TradeOptionView[];
  readonly attacks: readonly AttackOptionView[];
  readonly occupation: OccupationRangeView | null;
  readonly regroups: readonly RegroupOptionView[];
}

// ---- the map ---------------------------------------------------------------------------------------------------------------------

export interface MapContinentView {
  readonly id: string;
  readonly name: string;
  readonly bonus: number;
  readonly territories: readonly string[];
}

export interface MapTerritoryView {
  readonly id: string;
  readonly name: string;
  readonly continent: string;
  readonly symbol: MapCardSymbol;
}

export interface MapBorderView {
  readonly a: string;
  readonly b: string;
  readonly type: MapBorderType;
}

export interface MapView {
  readonly continents: readonly MapContinentView[];
  readonly territories: readonly MapTerritoryView[];
  readonly borders: readonly MapBorderView[];
}

// ---- errors ----------------------------------------------------------------------------------------------------------------------

/** The RFC 9457 body of every error of the API (`application/problem+json`). `game` is only present for ALREADY_APPLIED. */
export interface ApiProblem {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly detail: string;
  readonly code: string;
  readonly kind: string;
  readonly traceId: string;
  readonly game?: GameView;
}
