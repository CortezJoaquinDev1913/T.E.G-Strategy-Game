import { Signal, computed, signal } from '@angular/core';
import type { ApiCommand, GameView, LegalMovesView, MapView } from '../../../core/api/api-types';
import { symbolLabel } from '../game-labels';
import { Draft, EMPTY_DRAFT, Refusal, addArmy, allocate, canAdd, placementsOf, removeArmy, whyNot } from './placement-draft';
import type { PanelAction, TurnMode, TurnPanelView } from './turn-types';
import { OFF_VIEW, TurnNames, buildPanelView, clampArmies, stepperBounds } from './turn-view';

/** Everything the controller reads and does, handed in by the page (so it is testable without a store or a DOM). */
export interface TurnDeps {
  readonly game: Signal<GameView | null>;
  /** The legal moves of the version on screen: null when not loaded or stale (the store guarantees it). */
  readonly legalMoves: Signal<LegalMovesView | null>;
  readonly movesLoading: Signal<boolean>;
  readonly movesFailed: Signal<boolean>;
  /** A human who pressed "Empezar turno" and is playing: never a bot, never behind the handoff overlay. */
  readonly active: Signal<boolean>;
  readonly submitting: Signal<boolean>;
  readonly map: Signal<MapView | null>;
  /** The single write path (GameStore.submit): resolves true when the action became part of the game. */
  readonly send: (command: ApiCommand) => Promise<boolean>;
  readonly reloadMoves: () => void;
}

/** What the player has chosen so far in THIS turn. Drafts are never persisted and never leave this object. */
interface Local {
  readonly key: string;
  readonly selected: string | null;
  readonly target: string | null;
  readonly draft: Draft;
  readonly armies: number | null;
  readonly feedback: string | null;
}

const blank = (key: string): Local => ({ key, selected: null, target: null, draft: EMPTY_DRAFT, armies: null, feedback: null });
const NO_IDS: ReadonlySet<string> = new Set();

/**
 * The turn of the human who is playing, as a small state machine over Signals: it turns clicks on the board and presses on the
 * action panel into commands. What is allowed comes ONLY from the legal-moves descriptor (the engine has the last word; its 422
 * answers are shown by the banner). Choices live here, in memory: the origin and target of an attack or regroup, the armies of a
 * placement draft, the amount of a stepper. They reset when the turn, the phase or the game changes, and they are re-checked
 * against every new descriptor, so a stale choice can never be sent.
 */
export class TurnController {
  private readonly local = signal<Local | null>(null);

  private readonly turnKey = computed(() => {
    const game = this.deps.game();
    return game ? `${game.id}|${game.activeSeat}|${game.round}|${game.placementRound}|${game.phase}` : null;
  });

  /** The choices of the turn on screen (blank when they belong to another turn). */
  private readonly state = computed<Local>(() => {
    const key = this.turnKey() ?? '';
    const local = this.local();
    return local !== null && local.key === key ? local : blank(key);
  });

  private readonly names = computed<TurnNames>(() => {
    const map = this.deps.map();
    const territories = new Map((map?.territories ?? []).map((t) => [t.id, t]));
    const continents = new Map((map?.continents ?? []).map((c) => [c.id, c.name]));
    return {
      territory: (id) => territories.get(id)?.name ?? id,
      continent: (id) => continents.get(id) ?? id,
      symbol: (id) => {
        const t = territories.get(id);
        return t ? symbolLabel(t.symbol) : null;
      },
    };
  });

  readonly mode = computed<TurnMode>(() => {
    const game = this.deps.game();
    if (!game || !this.deps.active()) return 'off';
    const legal = this.deps.legalMoves();
    if (!legal) return this.deps.movesLoading() || !this.deps.movesFailed() ? 'loading' : 'unavailable';
    if (legal.seat !== game.activeSeat || legal.phase !== game.phase) return 'loading';
    switch (game.phase) {
      case 'InitialPlacement':
        return 'place';
      case 'Reinforcement':
        if (legal.tradeMandatory || !legal.canPlace) return legal.trades.length > 0 ? 'trade' : 'idle';
        return 'place';
      case 'Attack':
        return legal.occupation ? 'occupy' : 'attack';
      case 'Regroup':
        return 'regroup';
      default:
        return 'idle';
    }
  });

  /** Valid origin of an attack or regroup (still allowed by the descriptor), or null. */
  readonly selectedId = computed<string | null>(() => {
    const { selected } = this.state();
    const legal = this.deps.legalMoves();
    if (selected === null || !legal) return null;
    const mode = this.mode();
    if (mode === 'attack') return legal.attacks.some((a) => a.from === selected) ? selected : null;
    if (mode === 'regroup') return legal.regroups.some((r) => r.from === selected) ? selected : null;
    return null;
  });

  readonly targetId = computed<string | null>(() => {
    const { target } = this.state();
    const from = this.selectedId();
    const legal = this.deps.legalMoves();
    if (target === null || from === null || !legal) return null;
    return this.targetsOf(from).includes(target) ? target : null;
  });

  readonly draft = computed<Draft>(() => {
    const legal = this.deps.legalMoves();
    if (this.mode() !== 'place' || !legal) return EMPTY_DRAFT;
    const { draft } = this.state();
    return allocate(legal.pools, draft).valid ? draft : EMPTY_DRAFT;
  });

  /** Where this move can go: the targets of the origin (attack, regroup), or, while placing, the territories that still take armies. */
  readonly highlightIds = computed<ReadonlySet<string>>(() => {
    const legal = this.deps.legalMoves();
    const from = this.selectedId();
    if (!legal) return NO_IDS;
    const mode = this.mode();
    if ((mode === 'attack' || mode === 'regroup') && from !== null) return new Set(this.targetsOf(from));
    if (mode === 'place') {
      const draft = this.draft();
      const now = allocate(legal.pools, draft);
      const freeLeft = now.pools.filter((p) => p.continentId === null).reduce((sum, p) => sum + p.left, 0);
      if (freeLeft > 0 || now.left === 0) return NO_IDS; // every own territory accepts (or nothing is left): no need to mark them
      const ids = legal.pools.filter((p) => p.continentId !== null).flatMap((p) => p.territoryIds);
      return new Set(ids.filter((id) => canAdd(legal.pools, draft, id)));
    }
    return NO_IDS;
  });

  /** The board ignores clicks unless a human who started the turn can act, and while a request is on its way. */
  readonly boardDisabled = computed(() => !this.deps.active() || this.deps.submitting());

  readonly feedback = computed(() => (this.mode() === 'off' ? null : this.state().feedback));

  /** The stepper value (occupation or regroup), clamped to its bounds. */
  private readonly armies = computed<number | null>(() => {
    const bounds = stepperBounds(this.mode(), this.deps.legalMoves(), this.selectedId(), this.targetId());
    if (!bounds) return null;
    const chosen = this.state().armies;
    return clampArmies(chosen ?? bounds.start, bounds.min, bounds.max);
  });

  readonly view = computed<TurnPanelView>(() => {
    const game = this.deps.game();
    if (!game) return OFF_VIEW;
    return buildPanelView({
      mode: this.mode(),
      game,
      legal: this.deps.legalMoves(),
      names: this.names(),
      draft: this.draft(),
      selected: this.selectedId(),
      target: this.targetId(),
      armies: this.armies(),
      feedback: this.feedback(),
      busy: this.deps.submitting(),
    });
  });

  constructor(private readonly deps: TurnDeps) {}

  // ---- the board ---------------------------------------------------------------------------------------------------------------------

  clickTerritory(id: string): void {
    if (!this.deps.active() || this.deps.submitting()) return;
    switch (this.mode()) {
      case 'place':
        return this.clickPlace(id);
      case 'attack':
        return this.clickPick(id, 'attack');
      case 'regroup':
        return this.clickPick(id, 'regroup');
      case 'occupy':
        return this.say(`Primero elegí cuántos ejércitos dejás en ${this.conqueredName()} y tocá Ocupar.`);
      case 'trade':
        return this.say('Primero tenés que canjear tarjetas.');
      default:
        return;
    }
  }

  /** Escape: drops the origin and target. True when there was something to drop (so the page leaves Escape alone otherwise). */
  cancel(): boolean {
    const had = this.selectedId() !== null || this.targetId() !== null || this.state().feedback !== null;
    if (!had) return false;
    this.patch({ selected: null, target: null, feedback: null });
    return true;
  }

  // ---- the panel -----------------------------------------------------------------------------------------------------------------------

  async dispatch(action: PanelAction): Promise<boolean> {
    switch (action.type) {
      case 'draftAdd':
        this.clickPlaceOnly(action.id);
        return true;
      case 'draftRemove':
        if (this.mode() === 'place' && !this.deps.submitting()) this.patch({ draft: removeArmy(this.draft(), action.id), feedback: null });
        return true;
      case 'clearDraft':
        if (this.mode() === 'place' && !this.deps.submitting()) this.patch({ draft: EMPTY_DRAFT, feedback: null });
        return true;
      case 'cancel':
        return this.cancel();
      case 'setArmies':
        if (this.armies() !== null) this.patch({ armies: action.value });
        return true;
      case 'reloadMoves':
        this.deps.reloadMoves();
        return true;
      case 'confirmPlacement':
        return this.confirmPlacement();
      case 'trade':
        return this.trade(action.index);
      case 'attack':
        return this.attack();
      case 'occupy':
        return this.occupy();
      case 'regroup':
        return this.regroup();
      case 'startRegroup':
        return this.run(this.mode() !== 'occupy' && this.deps.legalMoves()?.canStartRegroup === true, { type: 'StartRegroup', seat: this.seat() }, true);
      case 'endTurn':
        return this.run(this.mode() !== 'occupy' && this.deps.legalMoves()?.canEndTurn === true, { type: 'EndTurn', seat: this.seat() }, true);
    }
  }

  // ---- the mission decision --------------------------------------------------------------------------------------------------------

  /**
   * The answer of the human whose secret mission is fulfilled: "Si, quiero" (keep playing) or "No, paso" (close the game). Sent only
   * while the engine waits for it. A refusal changes nothing here: the game on screen still says the decision is pending, so the
   * modal that asks it stays open and the error is shown by the banner.
   */
  decideMission(keepPlaying: boolean): Promise<boolean> {
    const pending = this.deps.game()?.activePrivate?.missionDecisionPending === true;
    return this.run(pending, { type: 'DecideAfterMission', seat: this.seat(), keepPlaying }, true);
  }

  // ---- commands ------------------------------------------------------------------------------------------------------------------------

  private confirmPlacement(): Promise<boolean> {
    const legal = this.deps.legalMoves();
    const game = this.deps.game();
    if (this.mode() !== 'place' || !legal || !game) return Promise.resolve(false);
    const draft = this.draft();
    const now = allocate(legal.pools, draft);
    const ready = now.valid && (legal.mustPlaceAll ? now.left === 0 : now.total > 0);
    const type = game.phase === 'InitialPlacement' ? 'PlaceInitialArmies' : 'PlaceReinforcements';
    return this.run(ready, { type, seat: game.activeSeat, placements: placementsOf(draft) }, true);
  }

  private trade(index: number): Promise<boolean> {
    const option = this.deps.legalMoves()?.trades[index];
    const mode = this.mode();
    return this.run(option !== undefined && (mode === 'place' || mode === 'trade'), { type: 'TradeCards', seat: this.seat(), cards: option?.cards ?? [] }, true);
  }

  private attack(): Promise<boolean> {
    const from = this.selectedId();
    const to = this.targetId();
    // The selection stays: the same attack is often repeated. If it stops being legal, the descriptor drops it by itself.
    return this.run(this.mode() === 'attack' && from !== null && to !== null, { type: 'Attack', seat: this.seat(), from: from ?? '', to: to ?? '' }, false);
  }

  private occupy(): Promise<boolean> {
    const armies = this.armies();
    return this.run(this.mode() === 'occupy' && armies !== null, { type: 'MoveAfterConquest', seat: this.seat(), armies: armies ?? 0 }, true);
  }

  private regroup(): Promise<boolean> {
    const from = this.selectedId();
    const to = this.targetId();
    const armies = this.armies();
    return this.run(this.mode() === 'regroup' && from !== null && to !== null && armies !== null, { type: 'Regroup', seat: this.seat(), from: from ?? '', to: to ?? '', armies: armies ?? 0 }, true);
  }

  /** Sends a command when allowed and nothing is in flight; `reset` forgets the choices once the server took it. */
  private async run(allowed: boolean, command: ApiCommand, reset: boolean): Promise<boolean> {
    if (!allowed || this.deps.submitting() || !this.deps.active()) return false;
    const accepted = await this.deps.send(command);
    if (accepted && reset) this.reset();
    return accepted;
  }

  // ---- helpers -------------------------------------------------------------------------------------------------------------------------

  private seat(): number {
    return this.deps.game()?.activeSeat ?? 0;
  }

  private conqueredName(): string {
    const to = this.deps.game()?.turn.pendingConquest?.to;
    return to ? this.names().territory(to) : 'el país conquistado';
  }

  private targetsOf(from: string): string[] {
    const legal = this.deps.legalMoves();
    if (!legal) return [];
    return this.mode() === 'regroup' ? legal.regroups.filter((r) => r.from === from).map((r) => r.to) : legal.attacks.filter((a) => a.from === from).map((a) => a.to);
  }

  private clickPlace(id: string): void {
    const legal = this.deps.legalMoves();
    if (!legal) return;
    const draft = this.draft();
    const refusal = whyNot(legal.pools, draft, id);
    if (refusal === null) this.patch({ draft: addArmy(legal.pools, draft, id), feedback: null });
    else this.say(this.refusalText(refusal, id));
  }

  /** The "+" of a draft row: the same as a click, but only while placing. */
  private clickPlaceOnly(id: string): void {
    if (this.mode() === 'place' && !this.deps.submitting()) this.clickPlace(id);
  }

  private refusalText(refusal: Refusal, id: string): string {
    switch (refusal) {
      case 'none-left':
        return 'Ya colocaste todos los ejércitos.';
      case 'continent-only':
        return 'Los ejércitos que te quedan son de un continente: solo van a sus países marcados.';
      case 'not-here':
        return this.isOwn(id) ? 'Esos ejércitos no se pueden colocar en ese territorio.' : 'Ese territorio no es tuyo.';
    }
  }

  private isOwn(id: string): boolean {
    const game = this.deps.game();
    return game?.territories.some((t) => t.id === id && t.owner === game.activeSeat) ?? false;
  }

  /** Attack and regroup share the same two clicks: an own origin, then one of its marked destinations. */
  private clickPick(id: string, kind: 'attack' | 'regroup'): void {
    const legal = this.deps.legalMoves();
    if (!legal) return;
    const origins = new Set((kind === 'attack' ? legal.attacks : legal.regroups).map((o) => o.from));
    const from = this.selectedId();

    if (from === null) {
      if (origins.has(id)) return this.patch({ selected: id, target: null, armies: null, feedback: null });
      if (this.isOwn(id)) {
        return this.say(kind === 'attack' ? 'Desde ahí no podés atacar: necesitás 2 o más ejércitos y un vecino enemigo.' : 'Desde ahí no podés mover ejércitos.');
      }
      return this.say(kind === 'attack' ? 'Primero elegí un territorio tuyo desde donde atacar.' : 'Primero elegí un territorio tuyo desde donde mover ejércitos.');
    }
    if (id === from) return this.patch({ selected: null, target: null, armies: null, feedback: null });
    if (id === this.targetId()) return this.patch({ target: null, armies: null, feedback: null });
    if (this.targetsOf(from).includes(id)) return this.patch({ target: id, armies: null, feedback: null });
    if (origins.has(id)) return this.patch({ selected: id, target: null, armies: null, feedback: null });
    this.patch({ selected: null, target: null, armies: null, feedback: null }); // anywhere else: clear
  }

  private say(feedback: string): void {
    this.patch({ feedback });
  }

  private patch(change: Partial<Omit<Local, 'key'>>): void {
    const key = this.turnKey();
    if (key === null) return;
    this.local.set({ ...this.state(), ...change, key });
  }

  private reset(): void {
    const key = this.turnKey();
    if (key !== null) this.local.set(blank(key));
  }
}
