import type { GamePhase, GameView, LegalMovesView } from '../../../core/api/api-types';
import { Draft, allocate, canAdd } from './placement-draft';
import type { DraftRowView, PanelAction, PanelButton, StepperView, TradeRowView, TurnMode, TurnPanelView } from './turn-types';

/** How the panel names things: countries, continents and the symbol of a card (null when the map is not there). */
export interface TurnNames {
  territory(id: string): string;
  continent(id: string): string;
  symbol(id: string): string | null;
}

/** Phase titles for the HEADING font: ASCII only (the heading font has no good accented capitals). */
const TITLES: Readonly<Record<GamePhase, string>> = {
  InitialPlacement: 'Colocacion inicial',
  Reinforcement: 'Refuerzo',
  Attack: 'Ataque',
  Regroup: 'Reagrupe',
  Card: 'Tarjetas',
  Finished: 'Terminada',
};

/** min..max of the stepper of the current decision (the occupation range, or the quota of the chosen regroup), or null. */
export function stepperBounds(
  mode: TurnMode,
  legal: LegalMovesView | null,
  selected: string | null,
  target: string | null,
): { readonly min: number; readonly max: number; readonly start: number } | null {
  if (!legal) return null;
  if (mode === 'occupy' && legal.occupation) {
    return { min: legal.occupation.min, max: legal.occupation.max, start: legal.occupation.max };
  }
  if (mode === 'regroup' && selected !== null && target !== null) {
    const option = legal.regroups.find((r) => r.from === selected && r.to === target);
    if (option) return { min: 1, max: Math.max(1, option.maxArmies), start: 1 };
  }
  return null;
}

export function clampArmies(value: number, min: number, max: number): number {
  const whole = Math.round(Number.isFinite(value) ? value : min);
  return Math.min(max, Math.max(min, whole));
}

export interface ViewInput {
  readonly mode: TurnMode;
  readonly game: GameView;
  readonly legal: LegalMovesView | null;
  readonly names: TurnNames;
  /** The draft that is valid now (empty outside placing). */
  readonly draft: Draft;
  readonly selected: string | null;
  readonly target: string | null;
  /** The value of the stepper (already clamped), when there is one. */
  readonly armies: number | null;
  readonly feedback: string | null;
  readonly busy: boolean;
}

const MISSING_MOVES = 'No hay jugadas disponibles.';

/** What the panel shows when there is nobody to act (no game, a bot, the handoff overlay): nothing. */
export const OFF_VIEW: TurnPanelView = {
  mode: 'off',
  title: '',
  instruction: '',
  hints: [],
  feedback: null,
  busy: false,
  remaining: null,
  pools: [],
  draft: [],
  trades: [],
  tradeMandatory: false,
  stepper: null,
  bar: null,
  buttons: [],
};

export function buildPanelView(input: ViewInput): TurnPanelView {
  const { mode, game, legal, names, draft, selected, target, feedback, busy } = input;
  const button = (action: PanelAction, label: string, kind: PanelButton['kind'], enabled = true, reason: string | null = null): PanelButton => ({
    action,
    label,
    kind,
    enabled: enabled && !busy,
    reason: enabled ? null : reason,
  });

  const base: TurnPanelView = {
    mode,
    title: mode === 'occupy' ? 'Conquista' : TITLES[game.phase],
    instruction: MISSING_MOVES,
    hints: [],
    feedback,
    busy,
    remaining: null,
    pools: [],
    draft: [],
    trades: [],
    tradeMandatory: false,
    stepper: null,
    bar: null,
    buttons: [],
  };

  if (mode === 'off') return OFF_VIEW;
  if (mode === 'loading') return { ...base, instruction: 'Cargando las jugadas...' };
  if (mode === 'unavailable' || !legal) {
    return { ...base, instruction: 'No pudimos cargar las jugadas.', buttons: [button({ type: 'reloadMoves' }, 'Reintentar', 'primary')] };
  }

  const endButtons: PanelButton[] = [
    ...(legal.canStartRegroup ? [button({ type: 'startRegroup' }, 'Pasar a reagrupar', 'secondary')] : []),
    ...(legal.canEndTurn ? [button({ type: 'endTurn' }, 'Terminar turno', 'secondary')] : []),
  ];

  const trades: TradeRowView[] = legal.trades.map((trade, index) => ({
    index,
    armies: trade.armies,
    enabled: !busy,
    cards: trade.cards.map((id) => ({ id, name: names.territory(id), symbol: names.symbol(id) })),
  }));

  switch (mode) {
    case 'place':
      return placeView(base, input, legal, trades, button);
    case 'trade':
      return {
        ...base,
        instruction: 'Tenés 5 o más tarjetas: canjeá antes de colocar tus refuerzos.',
        trades,
        tradeMandatory: true,
      };
    case 'attack': {
      const from = selected !== null ? names.territory(selected) : '';
      const to = target !== null ? names.territory(target) : '';
      const instruction =
        legal.attacks.length === 0
          ? 'No tenés ataques posibles. Podés pasar a reagrupar o terminar el turno.'
          : selected === null
            ? 'Elegí un territorio tuyo con 2 o más ejércitos para atacar.'
            : target === null
              ? `Atacás desde ${from}. Elegí un territorio marcado en el tablero.`
              : `Listo para atacar ${to} desde ${from}.`;
      return {
        ...base,
        instruction,
        bar: target !== null && selected !== null ? `Atacar de ${from} a ${to}` : null,
        buttons: [
          ...(target !== null ? [button({ type: 'attack' }, 'Atacar', 'primary')] : []),
          ...(selected !== null ? [button({ type: 'cancel' }, 'Cancelar', 'secondary')] : []),
          ...endButtons,
        ],
      };
    }
    case 'occupy': {
      const bounds = stepperBounds(mode, legal, null, null);
      const conquered = game.turn.pendingConquest ? names.territory(game.turn.pendingConquest.to) : 'el país conquistado';
      const stepper: StepperView | null = bounds
        ? { label: `Ejércitos que quedan en ${conquered}`, min: bounds.min, max: bounds.max, value: input.armies ?? bounds.start }
        : null;
      return {
        ...base,
        instruction: `Conquistaste ${conquered}. Elegí cuántos ejércitos dejás ahí.`,
        stepper,
        buttons: [button({ type: 'occupy' }, 'Ocupar', 'primary', stepper !== null)],
      };
    }
    case 'regroup': {
      const from = selected !== null ? names.territory(selected) : '';
      const to = target !== null ? names.territory(target) : '';
      const bounds = stepperBounds(mode, legal, selected, target);
      const instruction =
        legal.regroups.length === 0
          ? 'No hay movimientos posibles. Terminá el turno.'
          : selected === null
            ? 'Elegí un territorio tuyo para mover ejércitos.'
            : target === null
              ? `Mové desde ${from}. Elegí el destino marcado en el tablero.`
              : `Mové ejércitos de ${from} a ${to}.`;
      return {
        ...base,
        instruction,
        stepper: bounds ? { label: 'Ejércitos a mover', min: bounds.min, max: bounds.max, value: input.armies ?? bounds.start } : null,
        bar: bounds ? `Mover de ${from} a ${to}` : null,
        buttons: [
          ...(bounds ? [button({ type: 'regroup' }, 'Mover', 'primary')] : []),
          ...(selected !== null ? [button({ type: 'cancel' }, 'Cancelar', 'secondary')] : []),
          ...endButtons,
        ],
      };
    }
    default:
      return { ...base, trades, buttons: endButtons };
  }
}

function placeView(
  base: TurnPanelView,
  input: ViewInput,
  legal: LegalMovesView,
  trades: readonly TradeRowView[],
  button: (action: PanelAction, label: string, kind: PanelButton['kind'], enabled?: boolean, reason?: string | null) => PanelButton,
): TurnPanelView {
  const { game, names, draft } = input;
  const allocation = allocate(legal.pools, draft);
  const initial = game.phase === 'InitialPlacement';

  const poolLabel = (continentId: string | null) => (continentId === null ? 'Libres' : names.continent(continentId));
  const pools = legal.pools.length > 1 ? allocation.pools.map((pool) => `${poolLabel(pool.continentId)} ${pool.left}`) : [];

  const rows: DraftRowView[] = allocation.rows.map((row) => ({
    id: row.territoryId,
    name: names.territory(row.territoryId),
    armies: row.armies,
    detail:
      legal.pools.length > 1
        ? row.parts.map((part) => (part.continentId === null ? `${part.armies} ${part.armies === 1 ? 'libre' : 'libres'}` : `${part.armies} de ${names.continent(part.continentId)}`)).join(', ')
        : '',
    canAdd: canAdd(legal.pools, draft, row.territoryId),
  }));

  const hints = legal.pools
    .filter((pool) => pool.continentId !== null && pool.armies > 0)
    .map((pool) => `Los ejércitos de ${names.continent(pool.continentId as string)} solo van a países de ese continente.`);

  const canConfirm = allocation.valid && (legal.mustPlaceAll ? allocation.left === 0 : allocation.total > 0);
  const reason = legal.mustPlaceAll ? `Faltan ${allocation.left} por colocar.` : 'Sumá al menos un ejército.';

  return {
    ...base,
    instruction: initial
      ? 'Tocá tus territorios para sumar ejércitos. Tenés que colocarlos todos.'
      : 'Tocá tus territorios para repartir los refuerzos. Podés confirmar de a partes.',
    hints,
    remaining: `Quedan ${allocation.left}`,
    pools,
    draft: rows,
    trades,
    buttons: [
      button({ type: 'confirmPlacement' }, initial ? 'Confirmar' : 'Confirmar refuerzos', 'primary', canConfirm, reason),
      button({ type: 'clearDraft' }, 'Deshacer', 'secondary', allocation.total > 0, 'No hay nada para deshacer.'),
    ],
  };
}
