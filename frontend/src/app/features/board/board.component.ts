import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, input, model, output, signal, untracked, viewChild } from '@angular/core';
import { PLAYER_COLORS, PLAYER_VISUALS } from '../../shared/ui/player-shapes';
import { enterNativeFullscreen, exitNativeFullscreen, inertAround, lockLandscape, lockPageScroll, trapTarget, unlockOrientation } from './board-fullscreen';
import { BOARD_GEOMETRY, DEFAULT_LABEL_SIZE } from './board-geometry';
import { hitRadius, HIT_SMALL_CELLS } from './board-hit-area';
import { patternId, patternScale } from './board-patterns';
import { BoardState, labelTone, territoryAriaLabel } from './board-state';
import {
  BUTTON_ZOOM_STEP,
  Point,
  Size,
  ViewAction,
  ViewState,
  aspectRatioValue,
  clampView,
  distance,
  doubleTapView,
  exceedsDragThreshold,
  fitView,
  keyAction,
  panBy,
  pinchStep,
  revealPoint,
  scaleLimits,
  shouldShowLabels,
  viewTransform,
  wheelFactor,
  zoomAt,
} from './board-viewport';
import { waveGlyphPath, BOARD_WAVES } from './board-waves';

let nextBoardUid = 0;

const NO_IDS: readonly string[] = [];
const NO_DRAFT: Readonly<Record<string, number>> = {};
/** The "+N" tag sits this far above the counter of its territory (world units). */
const DRAFT_TAG_LIFT = 30;
/** The content of the world group: the viewBox of the geometry file. */
const CONTENT: Size = BOARD_GEOMETRY.viewBox;
/** Two taps closer than this in time and space are a double tap. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 30;
/** A territory focused with the keyboard is brought at least this far (px) inside the box. */
const REVEAL_MARGIN_PX = 56;
const BAND_ROWS = 9;
const BAND_HEIGHT_CELLS = 3;
const BAND_OFFSET_CELLS = 4;
const TERRITORY_SELECTOR = '[data-id], [data-hit-for]';
/** Font size (world units) of the wrap-route destination labels: keep in sync with `.route-label` in the css. */
const ROUTE_LABEL_SIZE = 20;
const FOCUSABLE = 'button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Font size (world units) of the name label of every territory. */
const LABEL_FONT_SIZES = BOARD_GEOMETRY.territories.map((g) => ({
  id: g.id,
  size: g.labelPos.size && g.labelPos.size !== DEFAULT_LABEL_SIZE ? g.labelPos.size : DEFAULT_LABEL_SIZE,
}));

const sameIds = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((id) => b.has(id));

/** What the open fullscreen layer holds so that closing it (or destroying the board) undoes everything. */
interface FullscreenSession {
  readonly layer: HTMLElement;
  readonly opener: HTMLButtonElement;
  readonly undo: (() => void)[];
  /** True once the browser really is in native fullscreen on the layer: only then does leaving it close the in-app layer. */
  nativeEntered: boolean;
}

/** Territories that get an invisible tap target, the smallest LAST so that it wins where two circles overlap. */
const SMALL_TERRITORIES = BOARD_GEOMETRY.territories.filter((t) => t.cells < HIT_SMALL_CELLS).sort((a, b) => b.cells - a.cells);

const MOTIFS = PLAYER_COLORS.map((color) => ({ color, token: PLAYER_VISUALS[color].token, motif: PLAYER_VISUALS[color].pattern.id }));

/**
 * The SVG board of the 50 territories. PRESENTATIONAL: it draws what it is given and reports clicks; it knows nothing about phases.
 *
 * Layers (inside `g.world`, in paint order): sea, coast, hit (invisible tap targets), territories, rings (selection / highlight /
 * focus), routes, labels, counters. Every colour comes from CSS tokens (tokens.css `--board-*`, `--player-*`).
 *
 * Pan / zoom (see board-viewport.ts): the root svg has the size of its box in CSS px as viewBox; `g.world` carries
 * `translate(x y) scale(s)` and its content is in the units of the geometry file. A `<g transform>` was chosen over changing the
 * viewBox so that the model (px) does not depend on the aspect ratio of the map: a tall phone box is filled when zoomed in.
 * Labels and counters scale WITH the map (like the reference drawing); the invisible tap targets and the rings are sized in screen
 * px so that they stay usable at any zoom. There is no animation: the view changes instantly (so reduced motion holds by construction).
 *
 * Aspect: the box follows the map (CSS `aspect-ratio` from the geometry viewBox, published as `--board-aspect`), so no dead sea is drawn
 * around a landscape map on a portrait phone. Territory names are hidden while their effective font would be under ~7 px.
 *
 * Fullscreen ("Ampliar"): the `fullscreen` model opens a fixed full-viewport layer (the board container itself) that is a modal dialog:
 * focus on the close button, Escape closes, Tab cycles inside, page scroll locked and the page behind inert while open, everything
 * restored on close and on destroy. The real Fullscreen API and the landscape orientation lock are tried (best effort, never throw);
 * leaving native fullscreen closes the layer. The parent owns the state through `[(fullscreen)]`.
 */
@Component({
  selector: 'app-board',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './board.component.html',
  styleUrl: './board.component.css',
})
export class BoardComponent {
  /** Owner and army count by territory id (see `toBoardState`). Empty = no game: everything neutral, no counters. */
  readonly territories = input<BoardState>({});
  readonly selectedId = input<string | null>(null);
  /** Territories to mark with a dashed ring (e.g. valid attack targets). */
  readonly highlightIds = input<ReadonlySet<string> | readonly string[]>(NO_IDS);
  /** Armies put on a territory and not confirmed yet (territory id -> n): drawn as a "+N" tag next to the counter. */
  readonly draft = input<Readonly<Record<string, number>>>(NO_DRAFT);
  /** Ignore clicks and keys, and leave the tab order. Pan and zoom keep working. */
  readonly disabled = input(false);
  /** The board fills the viewport (an in-app layer, plus native fullscreen when the browser allows it). Two-way: `[(fullscreen)]`. */
  readonly fullscreen = model(false);

  readonly territoryClick = output<string>();
  /** The id under the pointer, or null when it leaves. */
  readonly territoryHover = output<string | null>();

  private readonly uid = nextBoardUid++;
  protected readonly helpId = `board-help-${this.uid}`;
  private readonly viewportRef = viewChild.required<ElementRef<HTMLElement>>('viewport');
  private readonly layerRef = viewChild.required<ElementRef<HTMLElement>>('layer');
  private readonly openerRef = viewChild.required<ElementRef<HTMLButtonElement>>('opener');
  private readonly doc = inject(DOCUMENT);
  private session: FullscreenSession | null = null;

  /** CSS `aspect-ratio` of the box, from the geometry (set as --board-aspect: the css has no copy of the numbers). */
  protected readonly aspect = aspectRatioValue(BOARD_GEOMETRY.viewBox);

  protected readonly world = BOARD_GEOMETRY.viewBox;
  protected readonly routes = BOARD_GEOMETRY.routes;
  protected readonly coast = BOARD_GEOMETRY.territories;
  protected readonly patterns = MOTIFS.map((m) => ({ ...m, id: patternId(this.uid, m.color) }));
  protected readonly bands = Array.from(
    { length: Math.ceil(BOARD_GEOMETRY.grid.height / BAND_ROWS) },
    (_, i) => (i * BAND_ROWS + BAND_OFFSET_CELLS) * BOARD_GEOMETRY.grid.cell,
  );
  protected readonly bandHeight = BAND_HEIGHT_CELLS * BOARD_GEOMETRY.grid.cell;
  protected readonly waves = BOARD_WAVES.map((w) => ({ d: waveGlyphPath(w) }));

  // ---- view (pan / zoom) -----------------------------------------------------------------------------------------------------------
  private readonly size = signal<Size>(CONTENT);
  protected readonly view = signal<ViewState>(fitView(CONTENT, CONTENT));
  /** While true the map follows the box when it is resized; any user zoom or pan away from "fit" turns it off. */
  private autoFit = true;

  protected readonly viewBox = computed(() => `0 0 ${this.size().width} ${this.size().height}`);
  protected readonly transform = computed(() => viewTransform(this.view()));
  private readonly scale = computed(() => this.view().scale);
  private readonly limits = computed(() => scaleLimits(this.size(), CONTENT));
  protected readonly atMin = computed(() => this.scale() <= this.limits().min * 1.0001);
  protected readonly atMax = computed(() => this.scale() >= this.limits().max * 0.9999);
  protected readonly patternTransform = computed(() => `scale(${patternScale(this.scale())})`);
  /** Names big enough to read at this scale; the counters are always drawn. The set only changes when a name crosses the threshold. */
  protected readonly shownLabels = computed(
    () => {
      const scale = this.scale();
      return new Set(LABEL_FONT_SIZES.filter((l) => shouldShowLabels(scale, l.size)).map((l) => l.id));
    },
    { equal: sameIds },
  );
  protected readonly routeLabelsShown = computed(() => shouldShowLabels(this.scale(), ROUTE_LABEL_SIZE));

  // ---- what is drawn ---------------------------------------------------------------------------------------------------------------
  private readonly highlighted = computed(() => new Set<string>(this.highlightIds()));
  private readonly focusedId = signal<string | null>(null);

  protected readonly items = computed(() => {
    const state = this.territories();
    const selected = this.selectedId();
    const highlighted = this.highlighted();
    const draft = this.draft();
    return BOARD_GEOMETRY.territories.map((g) => {
      const s = state[g.id];
      const color = s?.ownerColor ?? null;
      const pending = draft[g.id];
      const draftArmies = pending !== undefined && Number.isFinite(pending) && pending > 0 ? pending : 0;
      return {
        draftArmies,
        draftTransform: `translate(${g.counterPos.x} ${g.counterPos.y - DRAFT_TAG_LIFT})`,
        id: g.id,
        continent: g.continent,
        d: g.d,
        label: g.labelPos,
        labelText: g.name.toUpperCase(),
        labelSize: g.labelPos.size && g.labelPos.size !== DEFAULT_LABEL_SIZE ? g.labelPos.size : null,
        tone: labelTone(color, g.labelPos.outside),
        counterTransform: `translate(${g.counterPos.x} ${g.counterPos.y})`,
        armies: s?.armies,
        ownerToken: color ? PLAYER_VISUALS[color].token : null,
        fill: color ? `url(#${patternId(this.uid, color)})` : null,
        ariaLabel: territoryAriaLabel(g.name, s, draftArmies),
        selected: g.id === selected,
        highlighted: highlighted.has(g.id),
      };
    });
  });

  protected readonly rings = computed(() => {
    const byId = new Map(BOARD_GEOMETRY.territories.map((g) => [g.id, g.d]));
    const rings: { key: string; kind: 'highlight' | 'selected' | 'focus'; id: string; d: string }[] = [];
    const add = (kind: 'highlight' | 'selected' | 'focus', id: string | null) => {
      const d = id === null ? undefined : byId.get(id);
      if (id !== null && d !== undefined) rings.push({ key: `${kind}-${id}`, kind, id, d });
    };
    for (const id of this.highlighted()) add('highlight', id);
    add('selected', this.selectedId());
    add('focus', this.focusedId());
    return rings;
  });

  /** Invisible circles of 22 screen px of radius around small territories (see board-hit-area.ts). */
  protected readonly hits = computed(() => {
    const scale = this.scale();
    return SMALL_TERRITORIES.map((g) => ({ id: g.id, x: g.counterPos.x, y: g.counterPos.y, r: hitRadius(scale, g.cells) }));
  });

  // ---- pointer gesture state (not reactive) ----------------------------------------------------------------------------------------
  private readonly pointers = new Map<number, Point>();
  private gesture = { start: { x: 0, y: 0 } as Point, last: { x: 0, y: 0 } as Point, moved: false };
  /** True right after a drag or a pinch, so the click that follows the release does not select a territory. */
  private suppressClick = false;
  private pointerHeld = false;
  private lastPointerType: string | null = null;
  private lastTap: { time: number; point: Point } | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);
    effect(() => {
      const open = this.fullscreen();
      untracked(() => (open ? this.enterFullscreen() : this.leaveFullscreen(true)));
    });
    destroyRef.onDestroy(() => this.leaveFullscreen(false));
    afterNextRender(() => {
      const el = this.viewportRef().nativeElement;
      this.measure(el.clientWidth, el.clientHeight);
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver((entries) => {
        const box = entries.at(-1)?.contentRect;
        if (box) this.measure(box.width, box.height);
      });
      observer.observe(el);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  // ---- territory events -------------------------------------------------------------------------------------------------------------

  protected onTerritoryClick(id: string): void {
    if (this.disabled()) return;
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    this.territoryClick.emit(id);
  }

  protected onActivateKey(event: Event, id: string): void {
    event.preventDefault(); // Space would scroll the page
    if (!this.disabled()) this.territoryClick.emit(id);
  }

  protected onHover(id: string | null): void {
    if (!this.disabled()) this.territoryHover.emit(id);
  }

  /** Keyboard focus shows the ring and brings the territory into view; focus caused by a mouse press shows nothing. */
  protected onFocus(id: string): void {
    if (this.pointerHeld) {
      this.focusedId.set(null);
      return;
    }
    this.focusedId.set(id);
    const geometry = BOARD_GEOMETRY.territories.find((g) => g.id === id);
    if (geometry) this.commit(revealPoint(this.view(), geometry.counterPos, this.size(), CONTENT, REVEAL_MARGIN_PX));
  }

  protected onBlur(): void {
    this.focusedId.set(null);
  }

  // ---- toolbar and keyboard ---------------------------------------------------------------------------------------------------------

  protected zoomIn(): void {
    this.zoomAtCentre(BUTTON_ZOOM_STEP);
  }

  protected zoomOut(): void {
    this.zoomAtCentre(1 / BUTTON_ZOOM_STEP);
  }

  protected fit(): void {
    this.view.set(fitView(this.size(), CONTENT));
    this.autoFit = true;
  }

  protected toggleFullscreen(): void {
    this.fullscreen.update((open) => !open);
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return; // browser shortcuts (ctrl + zoom) stay theirs
    const action = keyAction(event.key);
    if (!action) return;
    event.preventDefault();
    this.apply(action);
  }

  private apply(action: ViewAction): void {
    if (action.kind === 'zoom') this.zoomAtCentre(action.factor);
    else if (action.kind === 'pan') this.commit(panBy(this.view(), action.dx, action.dy, this.size(), CONTENT));
    else this.fit();
  }

  private zoomAtCentre(factor: number): void {
    const { width, height } = this.size();
    this.commit(zoomAt(this.view(), factor, { x: width / 2, y: height / 2 }, this.size(), CONTENT));
  }

  // ---- fullscreen layer -------------------------------------------------------------------------------------------------------------

  private enterFullscreen(): void {
    if (this.session) return;
    const layer = this.layerRef().nativeElement;
    const opener = this.openerRef().nativeElement;
    const session: FullscreenSession = { layer, opener, undo: [], nativeEntered: false };
    this.session = session;
    this.autoFit = true; // the box changes size: start from the whole map

    session.undo.push(lockPageScroll(this.doc), inertAround(layer));
    const onKeydown = (event: KeyboardEvent) => this.onLayerKeydown(event, session);
    const onChange = () => this.onNativeFullscreenChange(session);
    this.doc.addEventListener('keydown', onKeydown);
    this.doc.addEventListener('fullscreenchange', onChange);
    session.undo.push(() => {
      this.doc.removeEventListener('keydown', onKeydown);
      this.doc.removeEventListener('fullscreenchange', onChange);
    });
    opener.focus();

    void enterNativeFullscreen(layer).then(async (entered) => {
      if (this.session !== session) {
        if (entered) exitNativeFullscreen(layer, this.doc); // it opened after we had already closed
        return;
      }
      session.nativeEntered = entered;
      await lockLandscape(this.doc.defaultView?.screen);
    });
  }

  /** Undoes everything the layer did. `restoreFocus` is false when the board is being destroyed. */
  private leaveFullscreen(restoreFocus: boolean): void {
    const session = this.session;
    if (!session) return;
    this.session = null;
    this.autoFit = true;
    for (const undo of session.undo.reverse()) undo();
    exitNativeFullscreen(session.layer, this.doc);
    unlockOrientation(this.doc.defaultView?.screen);
    if (!restoreFocus) return;
    // Back to the opener, unless the focus already went somewhere else on purpose (e.g. the handoff overlay took it).
    const active = this.doc.activeElement;
    if (!active || active === this.doc.body || session.layer.contains(active)) session.opener.focus();
  }

  /** Escape closes; Tab cycles inside the layer (the page behind is inert, so the browser would otherwise leave to its own UI). */
  private onLayerKeydown(event: KeyboardEvent, session: FullscreenSession): void {
    if (event.key === 'Escape') {
      if (event.defaultPrevented) return;
      event.preventDefault();
      this.fullscreen.set(false);
      return;
    }
    if (event.key !== 'Tab') return;
    const items = Array.from(session.layer.querySelectorAll<HTMLElement>(FOCUSABLE));
    const target = trapTarget(items, this.doc.activeElement, event.shiftKey);
    if (!target) return;
    event.preventDefault();
    target.focus();
  }

  /** The browser entered or left native fullscreen: leaving it (Escape, swipe) closes the in-app layer too. */
  private onNativeFullscreenChange(session: FullscreenSession): void {
    if (this.session !== session) return;
    if (this.doc.fullscreenElement === session.layer) {
      session.nativeEntered = true;
      return;
    }
    if (session.nativeEntered) this.fullscreen.set(false);
  }

  // ---- pointer, wheel, double tap ---------------------------------------------------------------------------------------------------

  protected onPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const point = this.local(event);
    this.lastPointerType = event.pointerType;
    if (this.pointers.size === 0) {
      this.gesture = { start: point, last: point, moved: false };
      this.suppressClick = false;
    }
    this.pointers.set(event.pointerId, point);
    this.pointerHeld = true;
    if (this.pointers.size >= 2) this.gesture.moved = true; // a pinch is never a click
  }

  protected onPointerMove(event: PointerEvent): void {
    const previous = this.pointers.get(event.pointerId);
    if (!previous) return;
    const point = this.local(event);
    this.pointers.set(event.pointerId, point);

    if (this.pointers.size >= 2) {
      const ids = [...this.pointers.keys()].slice(0, 2);
      if (!ids.includes(event.pointerId)) return; // a third finger is ignored
      const at = (id: number) => this.pointers.get(id)!;
      const before = ids.map((id) => (id === event.pointerId ? previous : at(id)));
      const after = ids.map(at);
      this.commit(pinchStep(this.view(), [before[0], before[1]], [after[0], after[1]], this.size(), CONTENT));
      return;
    }

    if (!this.gesture.moved) {
      if (!exceedsDragThreshold(this.gesture.start, point)) return;
      this.gesture.moved = true;
      this.gesture.last = this.gesture.start;
      this.capture(event.pointerId);
    }
    this.commit(panBy(this.view(), point.x - this.gesture.last.x, point.y - this.gesture.last.y, this.size(), CONTENT));
    this.gesture.last = point;
  }

  protected onPointerUp(event: PointerEvent): void {
    this.endPointer(event, true);
  }

  protected onPointerCancel(event: PointerEvent): void {
    this.endPointer(event, false);
  }

  private endPointer(event: PointerEvent, canTap: boolean): void {
    if (!this.pointers.has(event.pointerId)) return;
    const point = this.local(event);
    this.pointers.delete(event.pointerId);
    this.release(event.pointerId);
    const moved = this.gesture.moved;
    if (moved) this.suppressClick = true;
    if (this.pointers.size > 0) {
      // one finger of a pinch was lifted: the other keeps panning from where it is
      const [rest] = [...this.pointers.values()];
      this.gesture = { start: rest, last: rest, moved: true };
      return;
    }
    this.pointerHeld = false;
    if (canTap && !moved && event.pointerType !== 'mouse') this.registerTap(event, point);
  }

  /** Double tap (touch / pen): two quick taps in the sea zoom in. Taps on territories are selections, never zoom. */
  private registerTap(event: PointerEvent, point: Point): void {
    if ((event.target as Element | null)?.closest(TERRITORY_SELECTOR)) {
      this.lastTap = null;
      return;
    }
    const now = Date.now();
    const previous = this.lastTap;
    if (previous && now - previous.time <= DOUBLE_TAP_MS && distance(previous.point, point) <= DOUBLE_TAP_PX) {
      this.lastTap = null;
      this.commit(doubleTapView(this.view(), point, this.size(), CONTENT));
    } else {
      this.lastTap = { time: now, point };
    }
  }

  /** Double click with a mouse: zoom in at the point, in the sea only. (Touch double taps are handled above.) */
  protected onDoubleClick(event: MouseEvent): void {
    if (this.lastPointerType && this.lastPointerType !== 'mouse') return;
    if ((event.target as Element | null)?.closest(TERRITORY_SELECTOR)) return;
    this.commit(doubleTapView(this.view(), this.local(event), this.size(), CONTENT));
  }

  /** Wheel (plain or with ctrl) zooms at the pointer. Zooming OUT of an already fitted map is left to the page so it can scroll. */
  protected onWheel(event: WheelEvent): void {
    const factor = wheelFactor(event.deltaY, event.deltaMode);
    if (factor === 1) return;
    if (factor < 1 && this.atMin() && !event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    this.commit(zoomAt(this.view(), factor, this.local(event), this.size(), CONTENT));
  }

  // ---- helpers ----------------------------------------------------------------------------------------------------------------------

  /** Client coordinates -> px inside the box (the svg viewBox is the box in px). */
  private local(event: { clientX: number; clientY: number }): Point {
    const box = this.viewportRef().nativeElement.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private measure(width: number, height: number): void {
    if (!(width > 0 && height > 0)) return; // a hidden box has no size: keep the last good one
    this.size.set({ width, height });
    this.view.set(this.autoFit ? fitView(this.size(), CONTENT) : clampView(this.view(), this.size(), CONTENT));
  }

  private commit(next: ViewState): void {
    this.view.set(next);
    this.autoFit = next.scale <= scaleLimits(this.size(), CONTENT).min * 1.0001;
  }

  private capture(pointerId: number): void {
    try {
      this.viewportRef().nativeElement.setPointerCapture?.(pointerId);
    } catch {
      /* the pointer is already gone: nothing to capture */
    }
  }

  private release(pointerId: number): void {
    try {
      this.viewportRef().nativeElement.releasePointerCapture?.(pointerId);
    } catch {
      /* it was not captured */
    }
  }
}
