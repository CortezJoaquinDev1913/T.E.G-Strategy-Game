/*
 * THE facade of the API contract: the only file the app imports its API types from.
 *
 * Every type here is DERIVED from ./schema.d.ts, which `npm run gen:api` generates from the running API (/openapi/v1.json) and is
 * committed. Nothing is copied by hand: when the backend changes, regenerate (`npm run gen:api`); `npm run check:api` fails when the
 * committed schema no longer matches the API. api-types.conformity.spec.ts proves, with the compiler, that each type below is the
 * generated one (modulo `readonly`), and schema-narrowing.spec.ts that commands and events are discriminated unions on `type`.
 *
 * Wire format: camelCase, enums as their C# names (the map enums, `galeon|globo|canon` and `land|bridge`, are lowercase).
 * View models that only the UI needs (not the wire) do NOT belong here: they live next to the feature that uses them.
 */
import type { components, operations } from './schema';

type Schemas = components['schemas'];

/**
 * The app never mutates what the API said, so every API type is deeply `readonly` (the generator emits mutable arrays and fields).
 * It adds no information: DeepMutable<Facade> is the generated type (checked in api-types.conformity.spec.ts).
 */
export type DeepReadonly<T> = T extends readonly (infer U)[] ? readonly DeepReadonly<U>[] : T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> } : T;

// ---- enums (strings, exactly as the C# names) ----------------------------------------------------------------------------------

export type ParticipantKind = Schemas['ParticipantKind'];
export type GamePhase = Schemas['GamePhase'];
export type GameStatus = Schemas['GameStatus'];
export type ObjectiveKind = Schemas['ObjectiveKind'];
export type PlayerColor = Schemas['PlayerColor'];
/** How the game CLOSED (not who won): the last survivor, the common objective, or a secret mission. Nullability stays on the property (`GameView.winReason`). */
export type WinReason = Schemas['WinReason'];
/** How a participant ended, in the standings of a finished game. */
export type StandingStatus = Schemas['StandingStatus'];
/** The `status` query of the game list. */
export type GameStatusFilter = NonNullable<NonNullable<operations['listGames']['parameters']['query']>['status']>;
/** Map enums are lowercase on the wire (the strings of docs/mapa.json). */
export type MapCardSymbol = Schemas['MapCardSymbol'];
export type MapBorderType = Schemas['MapBorderType'];

// ---- game view -------------------------------------------------------------------------------------------------------------------

export type ParticipantView = DeepReadonly<Schemas['ParticipantView']>;
export type TerritoryView = DeepReadonly<Schemas['TerritoryView']>;
export type ContinentPoolView = DeepReadonly<Schemas['ContinentPoolView']>;
export type PendingConquestView = DeepReadonly<Schemas['PendingConquestView']>;
export type TurnView = DeepReadonly<Schemas['TurnView']>;
/** `number` is the objective of reglas.md section 8 (occupation 1-9, destruction 10-15; null for none and common). */
export type ObjectiveView = DeepReadonly<Schemas['ObjectiveView']>;
export type CardView = DeepReadonly<Schemas['CardView']>;
/** What only the ACTIVE participant may see (objective, cards, whether the mission is fulfilled and the answer is due); null once the game is finished. */
export type ActivePrivateView = DeepReadonly<Schemas['ActivePrivateView']>;
/** What each thing a participant did is worth in the final score; the screen shows these, it never repeats the numbers. */
export type ScoreWeightsView = DeepReadonly<Schemas['ScoreWeightsView']>;
export type ScorePointsView = DeepReadonly<Schemas['ScorePointsView']>;
export type StatsView = DeepReadonly<Schemas['StatsView']>;
/** One participant of the final standings, their mission revealed. */
export type StandingView = DeepReadonly<Schemas['StandingView']>;
/** The result of a finished game (`GameView.standings`: null until then). Rows go by score; the winner is not always the first. */
export type FinalStandingsView = DeepReadonly<Schemas['FinalStandingsView']>;
export type GameView = DeepReadonly<Schemas['GameView']>;
export type GameSummary = DeepReadonly<Schemas['GameSummary']>;

// ---- requests --------------------------------------------------------------------------------------------------------------------

export type ParticipantBody = DeepReadonly<Schemas['ParticipantBody']>;
/** 2 to 4 participants in table order, at least one human, different colours. The seed is optional (the server draws one). */
export type CreateGameRequest = DeepReadonly<Schemas['CreateGameBody']>;
export type Placement = DeepReadonly<Schemas['Placement']>;

/**
 * A command: `type` is the discriminator (the engine's command name); `seat` is who acts (the active participant).
 * `MoveAfterConquest.armies` is the TOTAL the conquered country ends up with (1 to 3).
 */
export type ApiCommand = DeepReadonly<Schemas['ApiCommand']>;
/** One command picked out of the union (e.g. `CommandOf<'Attack'>`). */
export type CommandOf<T extends ApiCommand['type']> = Extract<ApiCommand, { readonly type: T }>;

/** `commandId` is a uuid of its own per user action: repeating the same one is harmless (409 ALREADY_APPLIED). */
export type SubmitActionRequest = DeepReadonly<Schemas['SubmitActionBody']>;
export type BotTurnRequest = DeepReadonly<Schemas['BotTurnBody']>;

// ---- events and action responses ------------------------------------------------------------------------------------------------

/** `CardAwarded.card` is always "" (which card was drawn is a secret); `ParticipantEliminated.inheritedCards` holds one "" per card. */
export type ApiEvent = DeepReadonly<Schemas['ApiEvent']>;
/** One event type picked out of the union (e.g. `EventOf<'AttackResolved'>`). */
export type EventOf<T extends ApiEvent['type']> = Extract<ApiEvent, { readonly type: T }>;
export type AttackResolvedEvent = EventOf<'AttackResolved'>;

export type ActionResponse = DeepReadonly<Schemas['ActionResponse']>;
export type BotTurnResponse = DeepReadonly<Schemas['BotTurnResponse']>;
/** `seq` is the position among the events that are shown (1, 2, 3..., never a hole); `version` is the game's version after the action, minus the earlier actions that showed nothing. */
export type HistoryEntry = DeepReadonly<Schemas['HistoryEntry']>;

// ---- legal moves -----------------------------------------------------------------------------------------------------------------

export type PlacementPoolView = DeepReadonly<Schemas['PlacementPoolView']>;
export type TradeOptionView = DeepReadonly<Schemas['TradeOptionView']>;
export type AttackOptionView = DeepReadonly<Schemas['AttackOptionView']>;
export type OccupationRangeView = DeepReadonly<Schemas['OccupationRangeView']>;
export type RegroupOptionView = DeepReadonly<Schemas['RegroupOptionView']>;
export type LegalMovesView = DeepReadonly<Schemas['LegalMovesView']>;

// ---- the map ---------------------------------------------------------------------------------------------------------------------

export type MapContinentView = DeepReadonly<Schemas['MapContinentView']>;
export type MapTerritoryView = DeepReadonly<Schemas['MapTerritoryView']>;
export type MapBorderView = DeepReadonly<Schemas['MapBorderView']>;
export type MapView = DeepReadonly<Schemas['MapView']>;

// ---- errors ----------------------------------------------------------------------------------------------------------------------

/** The RFC 9457 body of every error of the API (`application/problem+json`). `game` is only present for ALREADY_APPLIED. */
export type ApiProblem = DeepReadonly<Schemas['ApiProblem']>;
