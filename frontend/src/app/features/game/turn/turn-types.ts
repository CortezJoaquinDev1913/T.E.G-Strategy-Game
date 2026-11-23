/** What the turn controller is doing for the human who is playing. */
export type TurnMode =
  /** Nobody to act: no game, a bot, the handoff overlay still up, or a finished game. */
  | 'off'
  /** Waiting for the legal moves of this version. */
  | 'loading'
  /** The legal moves could not be loaded (the banner says why). */
  | 'unavailable'
  /** InitialPlacement, or Reinforcement with armies to place. */
  | 'place'
  /** Reinforcement with a mandatory trade: nothing can be placed before it. */
  | 'trade'
  | 'attack'
  /** A conquest is waiting for the armies to leave on the conquered country. */
  | 'occupy'
  | 'regroup'
  /** A phase with nothing to decide (or nothing legal). */
  | 'idle';

/** Everything a button of the action panel can ask for. The panel only emits these; the page hands them to the controller. */
export type PanelAction =
  | { readonly type: 'confirmPlacement' }
  | { readonly type: 'clearDraft' }
  | { readonly type: 'draftAdd'; readonly id: string }
  | { readonly type: 'draftRemove'; readonly id: string }
  | { readonly type: 'trade'; readonly index: number }
  | { readonly type: 'attack' }
  | { readonly type: 'cancel' }
  | { readonly type: 'setArmies'; readonly value: number }
  | { readonly type: 'occupy' }
  | { readonly type: 'regroup' }
  | { readonly type: 'startRegroup' }
  | { readonly type: 'endTurn' }
  | { readonly type: 'reloadMoves' };

export interface PanelButton {
  readonly action: PanelAction;
  /** ASCII only: buttons use the heading font. */
  readonly label: string;
  readonly kind: 'primary' | 'secondary';
  readonly enabled: boolean;
  /** Why it is disabled, in words (null when enabled or when "Enviando..." already says it). */
  readonly reason: string | null;
}

export interface TradeCardView {
  readonly id: string;
  readonly name: string;
  readonly symbol: string | null;
}

export interface TradeRowView {
  readonly index: number;
  readonly cards: readonly TradeCardView[];
  readonly armies: number;
  readonly enabled: boolean;
}

export interface DraftRowView {
  readonly id: string;
  readonly name: string;
  readonly armies: number;
  /** Where those armies come from: "2 de Asia, 1 libre". */
  readonly detail: string;
  readonly canAdd: boolean;
}

export interface StepperView {
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly value: number;
}

/** Pure data for the action panel (the controller builds it, the panel draws it). */
export interface TurnPanelView {
  readonly mode: TurnMode;
  /** Phase title for the heading font: ASCII only. */
  readonly title: string;
  readonly instruction: string;
  /** Extra lines under the instruction (rules that apply now). */
  readonly hints: readonly string[];
  /** Why the last click did nothing. */
  readonly feedback: string | null;
  readonly busy: boolean;
  /** "Quedan 3" while placing. */
  readonly remaining: string | null;
  /** The pools placing draws from, when there is more than one: "Libres 2", "Asia 3". */
  readonly pools: readonly string[];
  readonly draft: readonly DraftRowView[];
  readonly trades: readonly TradeRowView[];
  readonly tradeMandatory: boolean;
  readonly stepper: StepperView | null;
  /** "Atacar de Argentina a Brasil" once the origin and the target are chosen. */
  readonly bar: string | null;
  readonly buttons: readonly PanelButton[];
}
