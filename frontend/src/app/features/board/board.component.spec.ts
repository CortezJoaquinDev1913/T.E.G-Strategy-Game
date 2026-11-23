import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PLAYER_COLORS, PLAYER_VISUALS, type PlayerColor } from '../../shared/ui/player-shapes';
import { BOARD_GEOMETRY } from './board-geometry';
import { HIT_SMALL_CELLS, HIT_MAX_RADIUS } from './board-hit-area';
import { BOARD_WAVES } from './board-waves';
import { MAX_ZOOM_FACTOR, fitScale } from './board-viewport';
import type { BoardState, BoardTerritoryState } from './board-state';
import { BoardComponent } from './board.component';

const CONTENT = BOARD_GEOMETRY.viewBox;
const IDS = BOARD_GEOMETRY.territories.map((t) => t.id);
const mapa = JSON.parse(readFileSync(join(process.cwd(), '..', 'docs', 'mapa.json'), 'utf8')) as { territories: { id: string }[] };

const owned = (color: PlayerColor, name: string, armies?: number, seat = 0): BoardTerritoryState => ({
  ownerSeat: seat,
  ownerName: name,
  ownerColor: color,
  ...(armies === undefined ? {} : { armies }),
});

/** A captured ResizeObserver so the tests can tell the board how big its box is. */
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  constructor(private readonly callback: (entries: { contentRect: { width: number; height: number } }[]) => void) {
    FakeResizeObserver.instances.push(this);
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  trigger(width: number, height: number) {
    this.callback([{ contentRect: { width, height } }]);
  }
}

interface Inputs {
  territories?: BoardState;
  selectedId?: string | null;
  highlightIds?: ReadonlySet<string> | readonly string[];
  disabled?: boolean;
  fullscreen?: boolean;
}

function setup(inputs: Inputs = {}) {
  const fixture: ComponentFixture<BoardComponent> = TestBed.createComponent(BoardComponent);
  const component = fixture.componentInstance;
  const clicks: string[] = [];
  const hovers: (string | null)[] = [];
  component.territoryClick.subscribe((id) => clicks.push(id));
  component.territoryHover.subscribe((id) => hovers.push(id));
  const push = (next: Inputs) => {
    for (const [key, value] of Object.entries(next)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
  };
  push(inputs);
  TestBed.tick(); // runs the afterNextRender hooks: the board starts observing its box
  const el = fixture.nativeElement as HTMLElement;
  const q = <T extends Element = Element>(selector: string) => el.querySelector<T>(selector);
  const qa = <T extends Element = Element>(selector: string) => [...el.querySelectorAll<T>(selector)];
  const territory = (id: string) => q<SVGPathElement>(`#territories path[data-id="${id}"]`)!;
  const world = () => q<SVGGElement>('g.world')!;
  const view = () => {
    const m = /translate\((-?[\d.e-]+) (-?[\d.e-]+)\) scale\(([\d.e-]+)\)/.exec(world().getAttribute('transform') ?? '');
    if (!m) throw new Error(`unexpected transform: ${world().getAttribute('transform')}`);
    return { x: Number(m[1]), y: Number(m[2]), scale: Number(m[3]) };
  };
  const resize = (width: number, height: number) => {
    FakeResizeObserver.instances.at(-1)!.trigger(width, height);
    fixture.detectChanges();
  };
  const button = (action: string) => q<HTMLButtonElement>(`button[data-action="${action}"]`)!;
  const press = (action: string) => {
    button(action).click();
    fixture.detectChanges();
  };
  const viewport = () => q<HTMLElement>('.viewport')!;
  const fire = <E extends Event>(target: Element, event: E): E => {
    target.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };
  const pointer = (type: string, init: { id?: number; x?: number; y?: number; kind?: string; button?: number } = {}) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, {
      pointerId: init.id ?? 1,
      clientX: init.x ?? 0,
      clientY: init.y ?? 0,
      pointerType: init.kind ?? 'mouse',
      button: init.button ?? 0,
      isPrimary: true,
    });
    return event;
  };
  const key = (target: Element, name: string, init: KeyboardEventInit = {}) =>
    fire(target, new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }));
  return { fixture, component, el, q, qa, push, territory, world, view, resize, button, press, viewport, fire, pointer, key, clicks, hovers };
}

beforeEach(() => {
  FakeResizeObserver.instances = [];
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
});
afterEach(() => vi.unstubAllGlobals());

describe('BoardComponent: structure and layers', () => {
  it('renders ONE svg, a group with an accessible name', () => {
    const t = setup();
    expect(t.qa('svg').length).toBe(1);
    const svg = t.q('svg')!;
    expect(svg.getAttribute('role')).toBe('group');
    expect(svg.getAttribute('aria-label')).toMatch(/Tablero.*50 territorios/);
  });

  it('has the layers in order: sea, coast, hit, territories, rings, routes, labels, counters, drafts', () => {
    const t = setup();
    expect([...t.world().children].map((g) => g.id)).toEqual(['sea', 'coast', 'hit', 'territories', 'rings', 'routes', 'labels', 'counters', 'drafts']);
  });

  it('draws the 50 territories as paths with data-id and id, in the order of the geometry file', () => {
    const t = setup();
    const paths = t.qa<SVGPathElement>('#territories path[data-id]');
    expect(paths.map((p) => p.dataset['id'])).toEqual(IDS);
    expect(paths.map((p) => p.id)).toEqual(IDS);
    expect(paths.map((p) => p.getAttribute('d'))).toEqual(BOARD_GEOMETRY.territories.map((g) => g.d));
    expect(paths.length).toBe(50);
  });

  it('every id the board renders (paths, labels, counters, hit circles, routes) exists in docs/mapa.json', () => {
    const t = setup({ territories: Object.fromEntries(IDS.map((id) => [id, owned('Azul', 'Ana', 1)])) });
    const known = new Set(mapa.territories.map((x) => x.id));
    const used = [
      ...t.qa('[data-id]').map((e) => e.getAttribute('data-id')),
      ...t.qa('#labels [data-for]').map((e) => e.getAttribute('data-for')),
      ...t.qa('#counters [data-counter-for]').map((e) => e.getAttribute('data-counter-for')),
      ...t.qa('#hit [data-hit-for]').map((e) => e.getAttribute('data-hit-for')),
      ...t.qa('#routes [data-a]').flatMap((e) => [e.getAttribute('data-a'), e.getAttribute('data-b')]),
    ];
    expect(used.length).toBeGreaterThan(150);
    for (const id of used) expect(known.has(id!), String(id)).toBe(true);
  });

  it('the sea has a rectangle, horizontal bands and the sparse wave glyphs of the reference', () => {
    const t = setup();
    expect(t.qa('#sea rect').length).toBeGreaterThan(5);
    expect(t.qa('#sea path').length).toBe(BOARD_WAVES.length);
    expect(t.qa('#sea path').length).toBe(126);
  });

  it('the coast layer has a halo outline per territory and is hidden from assistive tech', () => {
    const t = setup();
    expect(t.qa('#coast path').length).toBe(50);
    expect(t.q('#coast')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('draws 23 maritime routes, each with a dotted path and 2 port markers', () => {
    const t = setup();
    const routes = t.qa('#routes g[data-a]');
    expect(routes.length).toBe(23);
    for (const r of routes) {
      expect(r.querySelectorAll('path.route').length, r.id).toBeGreaterThan(0);
      expect(r.querySelectorAll('circle.port').length, r.id).toBe(2);
      expect(r.querySelectorAll('circle.port-dot').length, r.id).toBe(2);
    }
    expect(routes.map((r) => r.id).sort()).toEqual(BOARD_GEOMETRY.routes.map((r) => r.id).sort());
  });

  it('the 2 wrap routes have arrows at the map edge and the name of the destination at each edge', () => {
    const t = setup();
    const wraps = t.qa('#routes g[data-wrap="true"]');
    expect(wraps.map((w) => w.id).sort()).toEqual(['route-alaska-kamchatka', 'route-australia-chile']);
    const texts = (id: string) => [...t.q(`#${id}`)!.querySelectorAll('text.route-label')].map((x) => x.textContent);
    expect(texts('route-alaska-kamchatka')).toEqual(['KAMCHATKA', 'ALASKA']);
    expect(texts('route-australia-chile')).toEqual(['AUSTRALIA', 'CHILE']);
    for (const w of wraps) expect(w.querySelectorAll('path.wrap-mark').length).toBe(2);
    // the 21 other routes carry no text
    expect(t.qa('#routes g:not([data-wrap]) text').length).toBe(0);
  });

  it('writes every territory name in its label (upper case), honouring the size override', () => {
    const t = setup();
    const labels = t.qa<SVGTextElement>('#labels text');
    expect(labels.length).toBe(50);
    expect(t.q('#labels text[data-for="brasil"]')!.textContent).toBe('BRASIL');
    expect(t.q('#labels text[data-for="canada"]')!.textContent).toBe('CANADÁ');
    expect(t.q<SVGTextElement>('#labels text[data-for="nueva-york"]')!.style.fontSize).toBe('15px');
    expect(t.q<SVGTextElement>('#labels text[data-for="brasil"]')!.style.fontSize).toBe('');
    const brasil = BOARD_GEOMETRY.territories.find((x) => x.id === 'brasil')!;
    expect(Number(t.q('#labels text[data-for="brasil"]')!.getAttribute('x'))).toBe(brasil.labelPos.x);
    expect(t.q('#labels text[data-for="brasil"]')!.getAttribute('text-anchor')).toBe(brasil.labelPos.anchor);
  });

  it('labels, counters, routes, rings and the sea never take the pointer (clicks go to the territory below)', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'app', 'features', 'board', 'board.component.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const t = setup();
    for (const layer of ['sea', 'coast', 'routes', 'rings', 'labels', 'counters']) {
      expect(t.q(`#${layer}`), layer).not.toBeNull();
      expect(css, layer).toMatch(new RegExp(`#${layer}[^{]*\\{[^}]*pointer-events:\\s*none`));
    }
  });
});

describe('BoardComponent: no game (empty state)', () => {
  it('every territory is neutral: no owner, a continent tint, "sin dueño"', () => {
    const t = setup();
    for (const g of BOARD_GEOMETRY.territories) {
      const path = t.territory(g.id);
      expect(path.hasAttribute('data-owner'), g.id).toBe(false);
      expect(path.getAttribute('data-continent'), g.id).toBe(g.continent);
      expect(path.hasAttribute('fill'), `${g.id} is filled by its tint class, not by a pattern`).toBe(false);
      expect(path.getAttribute('aria-label'), g.id).toBe(`${g.name}, sin dueño`);
    }
  });

  it('shows no army counters at all (armies are unknown)', () => {
    const t = setup();
    expect(t.qa('#counters g').length).toBe(0);
  });
});

describe('BoardComponent: owners (colour + pattern + counter + label)', () => {
  const ALL: BoardState = {
    brasil: owned('Azul', 'Ana', 5),
    alaska: owned('Rojo', 'Bruno', 1, 1),
    egipto: owned('Negro', 'Cora', 12, 2),
    japon: owned('Amarillo', 'Dani', 2, 3),
    francia: owned('Verde', 'Eva', 7, 4),
    india: owned('Magenta', 'Fede', 3, 5),
  };

  it('defines the six patterns once in <defs>, one distinct motif per colour, consistent with the player badge', () => {
    const t = setup({ territories: ALL });
    const patterns = t.qa<SVGPatternElement>('defs pattern');
    expect(patterns.length).toBe(6);
    expect(patterns.map((p) => p.dataset['motif'])).toEqual(PLAYER_COLORS.map((c) => PLAYER_VISUALS[c].pattern.id));
    expect(new Set(patterns.map((p) => p.id)).size).toBe(6);
    expect(new Set(patterns.map((p) => p.innerHTML)).size).toBe(6); // 6 different drawings
  });

  it('a territory is filled with the pattern of its owner colour, and carries the owner token', () => {
    const t = setup({ territories: ALL });
    const expectations: [string, PlayerColor][] = [
      ['brasil', 'Azul'], ['alaska', 'Rojo'], ['egipto', 'Negro'], ['japon', 'Amarillo'], ['francia', 'Verde'], ['india', 'Magenta'],
    ];
    for (const [id, color] of expectations) {
      const path = t.territory(id);
      const pattern = t.q<SVGPatternElement>(`defs pattern[data-color="${color}"]`)!;
      expect(path.getAttribute('fill'), id).toBe(`url(#${pattern.id})`);
      expect(path.dataset['owner'], id).toBe(PLAYER_VISUALS[color].token);
      expect(pattern.dataset['motif'], id).toBe(PLAYER_VISUALS[color].pattern.id);
    }
    // a territory nobody owns in the same render stays unfilled by a pattern
    expect(t.territory('peru').hasAttribute('fill')).toBe(false);
  });

  it('owner colours change when the state changes (not frozen at first render)', () => {
    const t = setup({ territories: { brasil: owned('Azul', 'Ana', 5) } });
    const patternOf = (c: PlayerColor) => t.q(`defs pattern[data-color="${c}"]`)!.id;
    expect(t.territory('brasil').getAttribute('fill')).toBe(`url(#${patternOf('Azul')})`);
    t.push({ territories: { brasil: owned('Verde', 'Eva', 2) } });
    expect(t.territory('brasil').getAttribute('fill')).toBe(`url(#${patternOf('Verde')})`);
    expect(t.territory('brasil').getAttribute('aria-label')).toBe('Brasil, dueño Eva (verde), 2 ejércitos');
  });

  it('shows the armies in the counter of each owned territory', () => {
    const t = setup({ territories: ALL });
    expect(t.qa('#counters [data-counter-for]').length).toBe(6);
    expect(t.q('#counters [data-counter-for="brasil"] text')!.textContent!.trim()).toBe('5');
    expect(t.q('#counters [data-counter-for="egipto"] text')!.textContent!.trim()).toBe('12');
    const g = BOARD_GEOMETRY.territories.find((x) => x.id === 'brasil')!;
    expect(t.q('#counters [data-counter-for="brasil"]')!.getAttribute('transform')).toBe(`translate(${g.counterPos.x} ${g.counterPos.y})`);
  });

  it('an owner without an army count shows no counter', () => {
    const t = setup({ territories: { brasil: owned('Azul', 'Ana') } });
    expect(t.qa('#counters g').length).toBe(0);
    expect(t.territory('brasil').getAttribute('aria-label')).toBe('Brasil, dueño Ana (azul)');
  });

  it('aria-labels say owner, colour and armies', () => {
    const t = setup({ territories: ALL });
    expect(t.territory('brasil').getAttribute('aria-label')).toBe('Brasil, dueño Ana (azul), 5 ejércitos');
    expect(t.territory('alaska').getAttribute('aria-label')).toBe('Alaska, dueño Bruno (rojo), 1 ejército');
    expect(t.territory('peru').getAttribute('aria-label')).toBe('Perú, sin dueño');
  });

  it('a name inside a negro territory uses the light ink; outside it, or on other colours, the dark ink', () => {
    const inside = BOARD_GEOMETRY.territories.find((g) => !g.labelPos.outside)!;
    const outside = BOARD_GEOMETRY.territories.find((g) => g.labelPos.outside)!;
    const t = setup({
      territories: { [inside.id]: owned('Negro', 'Ana', 1), [outside.id]: owned('Negro', 'Ana', 1), brasil: owned('Azul', 'Ana', 1) },
    });
    const tone = (id: string) => t.q(`#labels text[data-for="${id}"]`)!.getAttribute('data-tone');
    expect(tone(inside.id)).toBe('light');
    expect(tone(outside.id)).toBe('dark');
    expect(tone('brasil')).toBe('dark');
  });
});

describe('BoardComponent: selection, highlight, focus', () => {
  it('every territory is a focusable button in file order, with aria-pressed false', () => {
    const t = setup();
    const paths = t.qa<SVGPathElement>('#territories path[data-id]');
    for (const p of paths) {
      expect(p.getAttribute('role'), p.id).toBe('button');
      expect(p.getAttribute('tabindex'), p.id).toBe('0');
      expect(p.getAttribute('aria-pressed'), p.id).toBe('false');
    }
  });

  it('the selected territory has aria-pressed true and a selection ring; the others do not', () => {
    const t = setup({ selectedId: 'brasil' });
    expect(t.territory('brasil').getAttribute('aria-pressed')).toBe('true');
    expect(t.qa('#territories path[aria-pressed="true"]').length).toBe(1);
    const rings = t.qa('#rings [data-ring="selected"]');
    expect(rings.length).toBe(1);
    expect(rings[0].getAttribute('data-for')).toBe('brasil');
    expect(rings[0].querySelector('path')!.getAttribute('d')).toBe(BOARD_GEOMETRY.territories.find((g) => g.id === 'brasil')!.d);
    t.push({ selectedId: 'peru' });
    expect(t.territory('brasil').getAttribute('aria-pressed')).toBe('false');
    expect(t.territory('peru').getAttribute('aria-pressed')).toBe('true');
    t.push({ selectedId: null });
    expect(t.qa('#rings [data-ring="selected"]').length).toBe(0);
  });

  it('highlighted territories get a dashed ring (a Set or an array of ids)', () => {
    const t = setup({ highlightIds: new Set(['peru', 'chile']) });
    expect(t.qa('#rings [data-ring="highlight"]').map((r) => r.getAttribute('data-for')).sort()).toEqual(['chile', 'peru']);
    expect(t.territory('peru').getAttribute('data-highlighted')).toBe('true');
    expect(t.territory('brasil').hasAttribute('data-highlighted')).toBe(false);
    t.push({ highlightIds: ['brasil'] });
    expect(t.qa('#rings [data-ring="highlight"]').map((r) => r.getAttribute('data-for'))).toEqual(['brasil']);
    t.push({ highlightIds: new Set<string>() });
    expect(t.qa('#rings [data-ring="highlight"]').length).toBe(0);
  });

  it('keyboard focus shows a focus ring on that territory and blur removes it', () => {
    const t = setup();
    t.fire(t.territory('brasil'), new Event('focus'));
    expect(t.qa('#rings [data-ring="focus"]').map((r) => r.getAttribute('data-for'))).toEqual(['brasil']);
    t.fire(t.territory('brasil'), new Event('blur'));
    expect(t.qa('#rings [data-ring="focus"]').length).toBe(0);
  });

  it('focus that comes from a mouse press shows no focus ring (that is what :focus-visible is for)', () => {
    const t = setup();
    t.fire(t.territory('brasil'), t.pointer('pointerdown', { x: 10, y: 10 }));
    t.fire(t.territory('brasil'), new Event('focus'));
    expect(t.qa('#rings [data-ring="focus"]').length).toBe(0);
    t.fire(t.territory('brasil'), t.pointer('pointerup', { x: 10, y: 10 }));
  });
});

describe('BoardComponent: clicks, keys, hover, disabled', () => {
  it('a click on a territory emits its id', () => {
    const t = setup();
    t.territory('brasil').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    t.territory('peru').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(t.clicks).toEqual(['brasil', 'peru']);
  });

  it('Enter and Space on a territory emit its id; Space does not scroll the page; other keys do nothing', () => {
    const t = setup();
    t.key(t.territory('chile'), 'Enter');
    const space = t.key(t.territory('chile'), ' ');
    t.key(t.territory('chile'), 'a');
    t.key(t.territory('chile'), 'Tab');
    expect(t.clicks).toEqual(['chile', 'chile']);
    expect(space.defaultPrevented).toBe(true);
  });

  it('clicking the sea does nothing', () => {
    const t = setup();
    t.q('#sea rect')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    t.viewport().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(t.clicks).toEqual([]);
  });

  it('hovering a territory emits its id and leaving emits null', () => {
    const t = setup();
    t.fire(t.territory('brasil'), new Event('pointerenter'));
    t.fire(t.territory('brasil'), new Event('pointerleave'));
    expect(t.hovers).toEqual(['brasil', null]);
  });

  it('a disabled board ignores clicks and keys, leaves the tab order and says so', () => {
    const t = setup({ disabled: true });
    t.territory('brasil').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    t.key(t.territory('brasil'), 'Enter');
    expect(t.clicks).toEqual([]);
    expect(t.territory('brasil').getAttribute('tabindex')).toBe('-1');
    expect(t.territory('brasil').getAttribute('aria-disabled')).toBe('true');
    t.push({ disabled: false });
    expect(t.territory('brasil').getAttribute('tabindex')).toBe('0');
    expect(t.territory('brasil').hasAttribute('aria-disabled')).toBe(false);
  });
});

describe('BoardComponent: invisible hit areas for small territories', () => {
  const small = BOARD_GEOMETRY.territories.filter((g) => g.cells < HIT_SMALL_CELLS);

  it('only territories with fewer than 110 cells get a circle, centred on their counter', () => {
    const t = setup();
    const circles = t.qa<SVGCircleElement>('#hit circle');
    expect(small.length).toBeGreaterThan(10);
    expect(small.length).toBeLessThan(50);
    expect(circles.map((c) => c.dataset['hitFor']).sort()).toEqual(small.map((g) => g.id).sort());
    for (const g of small) {
      const c = t.q<SVGCircleElement>(`#hit circle[data-hit-for="${g.id}"]`)!;
      expect(Number(c.getAttribute('cx')), g.id).toBe(g.counterPos.x);
      expect(Number(c.getAttribute('cy')), g.id).toBe(g.counterPos.y);
    }
  });

  it('the radius is 22 screen px at the current zoom (22 / scale world units), capped', () => {
    const t = setup();
    // fallback viewport = map size: scale 1 -> radius 22
    expect(t.view().scale).toBe(1);
    expect(Number(t.q('#hit circle')!.getAttribute('r'))).toBeCloseTo(22, 6);
    // a phone: scale ~0.18 -> 22/0.18 = 122 units, capped
    t.resize(343, 352);
    expect(Number(t.q('#hit circle')!.getAttribute('r'))).toBe(HIT_MAX_RADIUS);
    // zoom in: the circle shrinks in world units, staying 22px on screen
    for (let i = 0; i < 4; i++) t.press('zoom-in');
    const scale = t.view().scale;
    expect(scale).toBeGreaterThan(0.9);
    const r = Number(t.q('#hit circle')!.getAttribute('r'));
    expect(r).toBeLessThan(HIT_MAX_RADIUS);
    expect(r).toBeCloseTo(22 / scale, 6);
  });

  it('the circles are transparent, below the territories, and a tap on one selects its territory', () => {
    const t = setup();
    const layers = [...t.world().children].map((g) => g.id);
    expect(layers.indexOf('hit')).toBeLessThan(layers.indexOf('territories'));
    const circle = t.q('#hit circle')!;
    expect(circle.getAttribute('aria-hidden')).toBe('true');
    circle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(t.clicks).toEqual([circle.getAttribute('data-hit-for')]);
  });

  it('the smallest territory is drawn last, so it wins where two circles overlap', () => {
    const t = setup();
    const order = t.qa('#hit circle').map((c) => BOARD_GEOMETRY.territories.find((g) => g.id === c.getAttribute('data-hit-for'))!.cells);
    expect(order).toEqual([...order].sort((a, b) => b - a));
  });
});

describe('BoardComponent: zoom and pan controls', () => {
  it('has four buttons: + - Centrar and Ampliar, labelled for assistive tech and ASCII in the heading font', () => {
    const t = setup();
    const buttons = t.qa<HTMLButtonElement>('.toolbar button');
    expect(buttons.map((b) => b.textContent!.trim())).toEqual(['+', '-', 'Centrar', 'Ampliar']);
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Acercar el tablero',
      'Alejar el tablero',
      'Centrar el tablero',
      'Ampliar el tablero a pantalla completa',
    ]);
    for (const b of buttons) {
      expect(b.type).toBe('button');
      expect(b.textContent!).toMatch(/^[\x00-\x7F]*$/);
    }
    expect(t.q('.toolbar')!.getAttribute('role')).toBe('toolbar');
  });

  it('starts showing the whole map: scale = fit, and the svg is as big as the box', () => {
    const t = setup();
    t.resize(900, 416);
    expect(t.q('svg')!.getAttribute('viewBox')).toBe('0 0 900 416');
    expect(t.view().scale).toBeCloseTo(fitScale({ width: 900, height: 416 }, CONTENT), 10);
  });

  it('"+" zooms in, "-" zooms out, "Centrar" goes back to the whole map', () => {
    const t = setup();
    t.resize(900, 416);
    const fit = t.view().scale;
    t.press('zoom-in');
    expect(t.view().scale).toBeCloseTo(fit * 1.5, 10);
    t.press('zoom-in');
    expect(t.view().scale).toBeCloseTo(fit * 2.25, 10);
    t.press('zoom-out');
    expect(t.view().scale).toBeCloseTo(fit * 1.5, 10);
    t.press('zoom-in');
    t.press('fit');
    expect(t.view().scale).toBeCloseTo(fit, 10);
  });

  it('never zooms beyond 5x fit nor below fit; the buttons say so without losing focus (aria-disabled)', () => {
    const t = setup();
    t.resize(900, 416);
    const fit = t.view().scale;
    expect(t.button('zoom-out').getAttribute('aria-disabled')).toBe('true');
    expect(t.button('fit').getAttribute('aria-disabled')).toBe('true');
    expect(t.button('zoom-in').hasAttribute('aria-disabled')).toBe(false);
    t.press('zoom-out');
    expect(t.view().scale).toBeCloseTo(fit, 10);
    for (let i = 0; i < 12; i++) t.press('zoom-in');
    expect(t.view().scale).toBeCloseTo(fit * MAX_ZOOM_FACTOR, 10);
    expect(t.button('zoom-in').getAttribute('aria-disabled')).toBe('true');
    expect(t.button('zoom-out').hasAttribute('aria-disabled')).toBe(false);
    expect(t.button('zoom-in').hasAttribute('disabled')).toBe(false);
  });

  it('the map is re-fitted when the box is resized while the user has not moved it', () => {
    const t = setup();
    t.resize(900, 416);
    t.resize(343, 352);
    expect(t.q('svg')!.getAttribute('viewBox')).toBe('0 0 343 352');
    expect(t.view().scale).toBeCloseTo(343 / CONTENT.width, 10);
  });

  it('a zoomed-in map keeps its zoom (clamped) when the box is resized', () => {
    const t = setup();
    t.resize(900, 416);
    t.press('zoom-in');
    t.press('zoom-in');
    const before = t.view().scale;
    t.resize(800, 416);
    expect(t.view().scale).toBeGreaterThan(fitScale({ width: 800, height: 416 }, CONTENT));
    expect(t.view().scale).toBeLessThanOrEqual(before);
    t.press('fit');
    expect(t.view().scale).toBeCloseTo(fitScale({ width: 800, height: 416 }, CONTENT), 10);
  });

  it('ignores a zero-size measurement (a hidden box)', () => {
    const t = setup();
    t.resize(900, 416);
    t.resize(0, 0);
    expect(t.q('svg')!.getAttribute('viewBox')).toBe('0 0 900 416');
  });
});

describe('BoardComponent: pointer, wheel and keyboard navigation', () => {
  function zoomed() {
    const t = setup();
    t.resize(900, 416);
    t.press('zoom-in');
    t.press('zoom-in');
    return t;
  }

  it('dragging with one pointer pans the map', () => {
    const t = zoomed();
    const before = t.view();
    t.fire(t.viewport(), t.pointer('pointerdown', { x: 300, y: 200 }));
    t.fire(t.viewport(), t.pointer('pointermove', { x: 280, y: 190 }));
    t.fire(t.viewport(), t.pointer('pointermove', { x: 250, y: 180 }));
    t.fire(t.viewport(), t.pointer('pointerup', { x: 250, y: 180 }));
    const after = t.view();
    expect(after.scale).toBeCloseTo(before.scale, 10);
    expect(after.x).toBeCloseTo(before.x - 50, 6);
    expect(after.y).toBeCloseTo(before.y - 20, 6);
  });

  it('a drag longer than 6px is not a click: the territory under the pointer is NOT selected', () => {
    const t = zoomed();
    const path = t.territory('brasil');
    t.fire(path, t.pointer('pointerdown', { x: 300, y: 200 }));
    t.fire(path, t.pointer('pointermove', { x: 320, y: 200 }));
    t.fire(path, t.pointer('pointerup', { x: 320, y: 200 }));
    path.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(t.clicks).toEqual([]);
  });

  it('a movement of up to 6px is still a click, and does not pan', () => {
    const t = zoomed();
    const before = t.view();
    const path = t.territory('brasil');
    t.fire(path, t.pointer('pointerdown', { x: 300, y: 200 }));
    t.fire(path, t.pointer('pointermove', { x: 303, y: 202 }));
    t.fire(path, t.pointer('pointerup', { x: 303, y: 202 }));
    path.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(t.clicks).toEqual(['brasil']);
    expect(t.view()).toEqual(before);
  });

  it('after a drag, the next plain click works again', () => {
    const t = zoomed();
    const path = t.territory('brasil');
    t.fire(path, t.pointer('pointerdown', { x: 300, y: 200 }));
    t.fire(path, t.pointer('pointermove', { x: 340, y: 200 }));
    t.fire(path, t.pointer('pointerup', { x: 340, y: 200 }));
    path.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    t.fire(path, t.pointer('pointerdown', { x: 340, y: 200 }));
    t.fire(path, t.pointer('pointerup', { x: 340, y: 200 }));
    path.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(t.clicks).toEqual(['brasil']);
  });

  it('two pointers moving apart pinch-zoom in; moving together zoom out', () => {
    const t = setup();
    t.resize(900, 416);
    const fit = t.view().scale;
    t.fire(t.viewport(), t.pointer('pointerdown', { id: 1, x: 400, y: 200 }));
    t.fire(t.viewport(), t.pointer('pointerdown', { id: 2, x: 500, y: 200 }));
    t.fire(t.viewport(), t.pointer('pointermove', { id: 1, x: 350, y: 200 }));
    t.fire(t.viewport(), t.pointer('pointermove', { id: 2, x: 550, y: 200 }));
    const zoomedIn = t.view().scale;
    expect(zoomedIn).toBeGreaterThan(fit * 1.5);
    t.fire(t.viewport(), t.pointer('pointermove', { id: 1, x: 420, y: 200 }));
    t.fire(t.viewport(), t.pointer('pointermove', { id: 2, x: 480, y: 200 }));
    expect(t.view().scale).toBeLessThan(zoomedIn);
    t.fire(t.viewport(), t.pointer('pointerup', { id: 1, x: 420, y: 200 }));
    t.fire(t.viewport(), t.pointer('pointerup', { id: 2, x: 480, y: 200 }));
  });

  it('a pinch is not a click either', () => {
    const t = setup();
    t.resize(900, 416);
    const path = t.territory('brasil');
    t.fire(path, t.pointer('pointerdown', { id: 1, x: 400, y: 200, kind: 'touch' }));
    t.fire(path, t.pointer('pointerdown', { id: 2, x: 420, y: 200, kind: 'touch' }));
    t.fire(path, t.pointer('pointerup', { id: 2, x: 420, y: 200, kind: 'touch' }));
    t.fire(path, t.pointer('pointerup', { id: 1, x: 400, y: 200, kind: 'touch' }));
    path.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(t.clicks).toEqual([]);
  });

  it('the wheel zooms in and out at the pointer, with or without ctrl, and keeps the page from scrolling', () => {
    const t = setup();
    t.resize(900, 416);
    const fit = t.view().scale;
    const up = t.fire(t.viewport(), new WheelEvent('wheel', { deltaY: -100, clientX: 450, clientY: 200, bubbles: true, cancelable: true }));
    expect(up.defaultPrevented).toBe(true);
    expect(t.view().scale).toBeGreaterThan(fit);
    const ctrl = t.fire(t.viewport(), new WheelEvent('wheel', { deltaY: -100, clientX: 450, clientY: 200, ctrlKey: true, bubbles: true, cancelable: true }));
    expect(ctrl.defaultPrevented).toBe(true);
    const mid = t.view().scale;
    expect(mid).toBeGreaterThan(fit * 1.2);
    t.fire(t.viewport(), new WheelEvent('wheel', { deltaY: 100, clientX: 450, clientY: 200, bubbles: true, cancelable: true }));
    expect(t.view().scale).toBeLessThan(mid);
  });

  it('a wheel that would zoom out of an already fitted map is left to the page (it scrolls)', () => {
    const t = setup();
    t.resize(900, 416);
    const out = t.fire(t.viewport(), new WheelEvent('wheel', { deltaY: 100, clientX: 450, clientY: 200, bubbles: true, cancelable: true }));
    expect(out.defaultPrevented).toBe(false);
    const fit = t.view().scale;
    expect(fit).toBeCloseTo(fitScale({ width: 900, height: 416 }, CONTENT), 10);
  });

  it('a double click on the sea zooms in at that point; on a territory it does not (two clicks are two clicks)', () => {
    const t = setup();
    t.resize(900, 416);
    const fit = t.view().scale;
    t.fire(t.territory('brasil'), new MouseEvent('dblclick', { bubbles: true, clientX: 300, clientY: 200 }));
    expect(t.view().scale).toBeCloseTo(fit, 10);
    t.fire(t.q('#sea rect')!, new MouseEvent('dblclick', { bubbles: true, clientX: 300, clientY: 200 }));
    expect(t.view().scale).toBeCloseTo(fit * 2, 10);
  });

  describe('double tap (touch)', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
    afterEach(() => vi.useRealTimers());

    const tap = (t: ReturnType<typeof setup>, target: Element, x = 300, y = 200) => {
      t.fire(target, t.pointer('pointerdown', { x, y, kind: 'touch' }));
      t.fire(target, t.pointer('pointerup', { x, y, kind: 'touch' }));
    };

    it('two quick taps on the sea zoom in', () => {
      const t = setup();
      t.resize(900, 416);
      const fit = t.view().scale;
      const sea = t.q('#sea rect')!;
      tap(t, sea);
      expect(t.view().scale).toBeCloseTo(fit, 10);
      vi.setSystemTime(Date.now() + 200);
      tap(t, sea);
      expect(t.view().scale).toBeCloseTo(fit * 2, 10);
    });

    it('two slow taps, or two taps far apart, do not', () => {
      const t = setup();
      t.resize(900, 416);
      const fit = t.view().scale;
      const sea = t.q('#sea rect')!;
      tap(t, sea);
      vi.setSystemTime(Date.now() + 800);
      tap(t, sea);
      vi.setSystemTime(Date.now() + 100);
      tap(t, sea, 600, 50);
      expect(t.view().scale).toBeCloseTo(fit, 10);
    });

    it('two quick taps on a territory do not zoom', () => {
      const t = setup();
      t.resize(900, 416);
      const fit = t.view().scale;
      tap(t, t.territory('brasil'));
      vi.setSystemTime(Date.now() + 150);
      tap(t, t.territory('brasil'));
      expect(t.view().scale).toBeCloseTo(fit, 10);
    });
  });

  it('keys: + zooms in, - out, 0 fits, arrows pan (with the focus on a territory)', () => {
    const t = setup();
    t.resize(900, 416);
    const fit = t.view().scale;
    const path = t.territory('brasil');
    const plus = t.key(path, '+');
    expect(plus.defaultPrevented).toBe(true);
    expect(t.view().scale).toBeCloseTo(fit * 1.5, 10);
    t.key(path, '+');
    const before = t.view();
    t.key(path, 'ArrowRight');
    expect(t.view().x).toBeLessThan(before.x);
    t.key(path, 'ArrowLeft');
    t.key(path, 'ArrowLeft');
    expect(t.view().x).toBeGreaterThan(before.x - 1e-9);
    t.key(path, 'ArrowDown');
    expect(t.view().y).toBeLessThan(before.y);
    t.key(path, '-');
    expect(t.view().scale).toBeCloseTo(fit * 1.5, 10);
    t.key(path, '0');
    expect(t.view().scale).toBeCloseTo(fit, 10);
  });

  it('keys with ctrl or meta (browser shortcuts) are left alone', () => {
    const t = setup();
    t.resize(900, 416);
    const fit = t.view().scale;
    const ev = t.key(t.territory('brasil'), '+', { ctrlKey: true });
    expect(ev.defaultPrevented).toBe(false);
    expect(t.view().scale).toBeCloseTo(fit, 10);
  });

  it('focusing a territory that is out of view brings it into view (keyboard users)', () => {
    const t = setup();
    t.resize(900, 416);
    for (let i = 0; i < 12; i++) t.press('zoom-in'); // 5x fit, around the centre of the box
    // alaska is on the far left of the map, out of view
    const alaska = BOARD_GEOMETRY.territories.find((g) => g.id === 'alaska')!;
    const screenX = () => alaska.counterPos.x * t.view().scale + t.view().x;
    expect(screenX()).toBeLessThan(0);
    t.fire(t.territory('alaska'), new Event('focus'));
    expect(screenX()).toBeGreaterThanOrEqual(0);
    expect(screenX()).toBeLessThanOrEqual(900);
  });
});

describe('BoardComponent: static contract of the styles and template', () => {
  const css = readFileSync(join(process.cwd(), 'src', 'app', 'features', 'board', 'board.component.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

  it('the board surface does not scroll or zoom the page with touch gestures: touch-action none', () => {
    expect(css).toMatch(/\.viewport\s*\{[^}]*touch-action:\s*none/);
  });

  it('the toolbar buttons are at least 44px (2.75rem) in both directions', () => {
    expect(css).toMatch(/\.toolbar \.btn\s*\{[^}]*min-height:\s*2\.75rem/);
    expect(css).toMatch(/\.toolbar \.btn\s*\{[^}]*min-width:\s*2\.75rem/);
  });

  it('has no animation or transition of its own (reduced motion is respected by construction)', () => {
    expect(css).not.toMatch(/\btransition\b|\banimation\b|@keyframes/);
  });

  it('the text is VT323 through the body font token and every colour is a token', () => {
    expect(css).toContain('var(--font-body)');
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/);
  });

  it('has a visible focus ring for territories drawn from tokens', () => {
    expect(css).toMatch(/\[data-ring="focus"\]/);
    expect(css).toContain('var(--color-focus)');
  });

  it('the viewport never overflows the page horizontally (width 100%, min-width 0, clipped)', () => {
    expect(css).toMatch(/\.viewport\s*\{[^}]*width:\s*100%/);
    expect(css).toMatch(/\.viewport\s*\{[^}]*overflow:\s*clip/);
  });
});

describe('BoardComponent: the box follows the map aspect (no dead sea)', () => {
  const css = readFileSync(join(process.cwd(), 'src', 'app', 'features', 'board', 'board.component.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

  it('publishes the aspect of the geometry as a CSS custom property of the board, derived from BOARD_GEOMETRY.viewBox', () => {
    const t = setup();
    expect(t.q<HTMLElement>('.board')!.style.getPropertyValue('--board-aspect')).toBe(`${CONTENT.width} / ${CONTENT.height}`);
  });

  it('the viewport uses it as aspect-ratio and never exceeds the screen (max-height ~75vh); the numbers are not hard-coded in the css', () => {
    expect(css).toMatch(/\.viewport\s*\{[^}]*aspect-ratio:\s*var\(--board-aspect/);
    expect(css).toMatch(/\.viewport\s*\{[^}]*max-height:\s*75d?vh/);
    expect(css).not.toMatch(/1872|864/);
  });

  it('the viewport no longer forces a tall minimum height', () => {
    const viewport = /\n\.viewport\s*\{[^}]*\}/.exec(css)![0];
    expect(viewport).not.toMatch(/min-height/);
  });

  it('the svg fills the box without depending on a percentage of an aspect-ratio height', () => {
    expect(css).toMatch(/(^|\n)svg\s*\{[^}]*position:\s*absolute[^}]*inset:\s*0/);
  });
});

describe('BoardComponent: territory names hide when they would be illegible', () => {
  const armies = { territories: { brasil: owned('Azul', 'Ana', 3), japon: owned('Rojo', 'Bruno', 7) } };
  const labelCount = (t: ReturnType<typeof setup>) => t.qa('#labels text.label').length;

  it('a phone-sized box at fit (3 px labels): no names, but the counters stay', () => {
    const t = setup(armies);
    t.resize(253, 117);
    expect(labelCount(t)).toBe(0);
    expect(t.qa('#counters [data-counter-for]').length).toBe(2);
    expect(t.q('#territories path[data-id="brasil"]')!.getAttribute('aria-label')).toContain('Brasil'); // the name is still there for assistive tech
  });

  it('a desktop-sized box: all 50 names', () => {
    const t = setup(armies);
    t.resize(1000, 462);
    expect(labelCount(t)).toBe(50);
  });

  it('zooming a phone in brings the names back, and zooming out hides them again', () => {
    const t = setup(armies);
    t.resize(308, 142);
    expect(labelCount(t)).toBe(0);
    for (let i = 0; i < 12; i++) t.press('zoom-in');
    expect(labelCount(t)).toBeGreaterThan(40);
    t.press('fit');
    expect(labelCount(t)).toBe(0);
  });

  it('a bigger box (fullscreen in landscape) shows them without zooming', () => {
    const t = setup();
    t.resize(308, 142);
    expect(labelCount(t)).toBe(0);
    t.resize(844, 330);
    expect(labelCount(t)).toBeGreaterThan(40);
  });

  it('each label decides by its own font size (the 15 px override needs a little more scale than 19 px)', () => {
    const t = setup();
    // scale 0.4: 19 px -> 7.6 shown; 15 px (nueva-york) -> 6.0 hidden
    t.resize(0.4 * CONTENT.width, 0.4 * CONTENT.height);
    expect(t.q('#labels text[data-for="brasil"]')).not.toBeNull();
    expect(t.q('#labels text[data-for="nueva-york"]')).toBeNull();
  });

  it('the wrap-route destination names follow the same rule', () => {
    const t = setup();
    t.resize(253, 117);
    expect(t.qa('#routes text.route-label').length).toBe(0);
    t.resize(1000, 462);
    expect(t.qa('#routes text.route-label').length).toBe(4);
  });
});

describe('BoardComponent: fullscreen layer', () => {
  const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const css = readFileSync(join(process.cwd(), 'src', 'app', 'features', 'board', 'board.component.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

  /** jsdom has no Fullscreen API nor Screen Orientation API: these are the stubs. */
  function stubNative(options: { request?: () => Promise<void> } = {}) {
    const state = { element: null as Element | null };
    const request = vi.fn(function (this: HTMLElement) {
      const result = options.request ? options.request() : Promise.resolve();
      if (!options.request) state.element = this;
      return result;
    });
    const exit = vi.fn(() => {
      state.element = null;
      return Promise.resolve();
    });
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, writable: true, value: request });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => state.element });
    Object.defineProperty(document, 'exitFullscreen', { configurable: true, writable: true, value: exit });
    const userLeaves = () => {
      state.element = null;
      document.dispatchEvent(new Event('fullscreenchange'));
    };
    const entered = () => document.dispatchEvent(new Event('fullscreenchange'));
    return { request, exit, state, userLeaves, entered };
  }

  function stubOrientation(lock: () => Promise<void> = () => Promise.resolve()) {
    const orientation = { lock: vi.fn(lock), unlock: vi.fn() };
    Object.defineProperty(window.screen, 'orientation', { configurable: true, value: orientation });
    return orientation;
  }

  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, 'requestFullscreen');
    Reflect.deleteProperty(document, 'fullscreenElement');
    Reflect.deleteProperty(document, 'exitFullscreen');
    Reflect.deleteProperty(window.screen, 'orientation');
    document.documentElement.removeAttribute('style');
    document.body.removeAttribute('style');
    document.querySelectorAll('[data-outside]').forEach((e) => e.remove());
  });

  function openable(inputs: Inputs = {}) {
    const t = setup(inputs);
    const events: boolean[] = [];
    t.component.fullscreen.subscribe((value) => events.push(value));
    const opener = () => t.button('fullscreen');
    const layer = () => t.q<HTMLElement>('.board')!;
    const open = () => {
      opener().click();
      t.fixture.detectChanges();
    };
    const close = open;
    const isOpen = () => layer().classList.contains('is-fullscreen');
    const tab = (target: Element, shiftKey = false) => t.fire(target, new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));
    const escape = (target: Element = document.body) => t.fire(target, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const focusables = () => [...layer().querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex]:not([tabindex="-1"])')];
    return { ...t, events, opener, layer, open, close, isOpen, tab, escape, focusables };
  }

  describe('state: model "fullscreen" + output "fullscreenChange"', () => {
    it('starts closed: a plain board, no dialog semantics, no hint', () => {
      const t = openable();
      expect(t.component.fullscreen()).toBe(false);
      expect(t.isOpen()).toBe(false);
      expect(t.layer().hasAttribute('role')).toBe(false);
      expect(t.layer().hasAttribute('aria-modal')).toBe(false);
      expect(t.q('.hint')).toBeNull();
      expect(t.opener().textContent!.trim()).toBe('Ampliar');
    });

    it('"Ampliar" opens: the layer, dialog semantics, "Cerrar" with its Spanish name, the event, and the portrait hint in the body font', () => {
      const t = openable();
      t.open();
      expect(t.component.fullscreen()).toBe(true);
      expect(t.events).toEqual([true]);
      expect(t.isOpen()).toBe(true);
      expect(t.layer().getAttribute('role')).toBe('dialog');
      expect(t.layer().getAttribute('aria-modal')).toBe('true');
      expect(t.layer().getAttribute('aria-label')).toMatch(/pantalla completa/i);
      expect(t.opener().textContent!.trim()).toBe('Cerrar');
      expect(t.opener().getAttribute('aria-label')).toBe('Cerrar pantalla completa');
      expect(t.q('.hint')!.textContent!.trim()).toBe('Girá el teléfono para ver más mapa.');
      expect(t.layer().contains(t.q('.toolbar'))).toBe(true); // the toolbar stays inside the layer
    });

    it('"Cerrar" closes it and says so', () => {
      const t = openable();
      t.open();
      t.close();
      expect(t.component.fullscreen()).toBe(false);
      expect(t.events).toEqual([true, false]);
      expect(t.isOpen()).toBe(false);
      expect(t.layer().hasAttribute('role')).toBe(false);
      expect(t.q('.hint')).toBeNull();
      expect(t.opener().textContent!.trim()).toBe('Ampliar');
      expect(t.opener().getAttribute('aria-label')).toBe('Ampliar el tablero a pantalla completa');
    });

    it('the parent can control it through the input (open and close) without echoing a change event', () => {
      const t = openable();
      t.push({ fullscreen: true });
      expect(t.isOpen()).toBe(true);
      t.push({ fullscreen: false });
      expect(t.isOpen()).toBe(false);
      expect(t.events).toEqual([]);
    });

    it('both button labels are ASCII (heading font, no accented capitals)', () => {
      const t = openable();
      expect(t.opener().textContent!).toMatch(/^[\x00-\x7F]*$/);
      t.open();
      expect(t.opener().textContent!).toMatch(/^[\x00-\x7F]*$/);
    });
  });

  describe('keyboard and focus', () => {
    it('opening by click leaves the focus on the close button', () => {
      const t = openable();
      t.opener().focus();
      t.open();
      expect(document.activeElement).toBe(t.opener());
    });

    it('opened from the parent (no click): the focus moves to the close button', () => {
      const t = openable();
      t.push({ fullscreen: true });
      expect(document.activeElement).toBe(t.opener());
    });

    it('Escape closes it, tells the parent, and the focus goes back to the opener (also if it was on a territory)', () => {
      const t = openable();
      t.open();
      t.territory('brasil').focus();
      expect(document.activeElement).toBe(t.territory('brasil'));
      t.escape(document.activeElement!);
      expect(t.isOpen()).toBe(false);
      expect(t.events).toEqual([true, false]);
      expect(document.activeElement).toBe(t.opener());
    });

    it('Escape works when the focus is on the body (the sea was clicked)', () => {
      const t = openable();
      t.open();
      (document.activeElement as HTMLElement).blur();
      t.escape(document.body);
      expect(t.isOpen()).toBe(false);
    });

    it('Escape while closed does nothing (no event, not prevented)', () => {
      const t = openable();
      const event = t.escape();
      expect(t.events).toEqual([]);
      expect(event.defaultPrevented).toBe(false);
    });

    it('Escape after the board was closed once no longer reacts (listeners removed)', () => {
      const t = openable();
      t.open();
      t.close();
      t.events.length = 0;
      t.escape();
      expect(t.events).toEqual([]);
    });

    it('Tab on the last focusable goes to the first; Shift+Tab on the first goes to the last (no focus escapes)', () => {
      const t = openable();
      t.open();
      const items = t.focusables();
      expect(items.length).toBeGreaterThan(4);
      const last = items.at(-1)!;
      last.focus();
      expect(t.tab(last).defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(items[0]);
      expect(t.tab(items[0], true).defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(last);
    });

    it('Tab in the middle is left to the browser', () => {
      const t = openable();
      t.open();
      const items = t.focusables();
      items[1].focus();
      expect(t.tab(items[1]).defaultPrevented).toBe(false);
    });

    it('with the focus lost on the body Tab lands on the first focusable', () => {
      const t = openable();
      t.open();
      (document.activeElement as HTMLElement).blur();
      expect(t.tab(document.body).defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(t.focusables()[0]);
    });

    it('Tab does nothing special while closed', () => {
      const t = openable();
      expect(t.tab(document.body).defaultPrevented).toBe(false);
    });

    it('the view keys keep working inside the layer', () => {
      const t = openable();
      t.resize(844, 330);
      t.open();
      const fit = t.view().scale;
      t.key(t.layer(), '+');
      expect(t.view().scale).toBeCloseTo(fit * 1.5, 10);
    });
  });

  describe('page scroll lock and the page behind (inert)', () => {
    it('locks the page scroll while open and restores it on close', () => {
      document.documentElement.style.overflow = 'auto';
      const t = openable();
      t.open();
      expect(document.documentElement.style.overflow).toBe('hidden');
      expect(document.body.style.overflow).toBe('hidden');
      t.close();
      expect(document.documentElement.style.overflow).toBe('auto');
      expect(document.body.style.overflow).toBe('');
    });

    it('restores the page scroll when the board is destroyed while open', () => {
      const t = openable();
      t.open();
      expect(document.documentElement.style.overflow).toBe('hidden');
      t.fixture.destroy();
      expect(document.documentElement.style.overflow).toBe('');
      expect(document.body.style.overflow).toBe('');
    });

    function outside() {
      const el = document.createElement('div');
      el.setAttribute('data-outside', '');
      document.body.appendChild(el);
      return el;
    }

    it('everything around the layer is inert while open, and only that; the layer itself is not', () => {
      const other = outside();
      const t = openable();
      const host = t.el;
      const sibling = document.createElement('p');
      host.parentElement!.appendChild(sibling);
      t.open();
      expect(other.hasAttribute('inert')).toBe(true);
      expect(sibling.hasAttribute('inert')).toBe(true);
      expect(t.layer().hasAttribute('inert')).toBe(false);
      expect(host.hasAttribute('inert')).toBe(false);
      t.close();
      expect(other.hasAttribute('inert')).toBe(false);
      expect(sibling.hasAttribute('inert')).toBe(false);
      sibling.remove();
    });

    it('the page behind is released when the board is destroyed while open', () => {
      const other = outside();
      const t = openable();
      t.open();
      expect(other.hasAttribute('inert')).toBe(true);
      t.fixture.destroy();
      expect(other.hasAttribute('inert')).toBe(false);
    });

    it('does not touch what was already inert', () => {
      const other = outside();
      other.setAttribute('inert', '');
      const t = openable();
      t.open();
      t.close();
      expect(other.hasAttribute('inert')).toBe(true);
    });
  });

  describe('the real Fullscreen API (best effort)', () => {
    it('requests native fullscreen on the layer when opening, and exits it when closing', async () => {
      const native = stubNative();
      const t = openable();
      t.open();
      await settled();
      expect(native.request).toHaveBeenCalledTimes(1);
      expect(native.request.mock.contexts[0]).toBe(t.layer());
      t.close();
      expect(native.exit).toHaveBeenCalledTimes(1);
    });

    it('a browser without the API still gets the in-app layer, no error', async () => {
      const t = openable();
      t.open();
      await settled();
      expect(t.isOpen()).toBe(true);
      t.close();
      expect(t.isOpen()).toBe(false);
    });

    it('a request that throws synchronously does not break anything', async () => {
      const native = stubNative({
        request: () => {
          throw new TypeError('not allowed');
        },
      });
      const t = openable();
      t.open();
      await settled();
      expect(native.request).toHaveBeenCalled();
      expect(t.isOpen()).toBe(true);
      t.close();
      expect(t.isOpen()).toBe(false);
      expect(native.exit).not.toHaveBeenCalled(); // it never entered
    });

    it('a rejected request keeps the in-app layer, and a later "fullscreenchange" does not close it (we never entered)', async () => {
      const native = stubNative({ request: () => Promise.reject(new TypeError('denied')) });
      const t = openable();
      t.open();
      await settled();
      expect(t.isOpen()).toBe(true);
      native.userLeaves();
      t.fixture.detectChanges();
      expect(t.component.fullscreen()).toBe(true);
      expect(t.isOpen()).toBe(true);
      expect(t.events).toEqual([true]);
    });

    it('if the user leaves native fullscreen (Escape in the browser, swipe), the in-app layer closes too and the parent is told', async () => {
      const native = stubNative();
      const t = openable();
      t.open();
      await settled();
      native.entered();
      native.userLeaves();
      t.fixture.detectChanges();
      expect(t.isOpen()).toBe(false);
      expect(t.events).toEqual([true, false]);
      expect(document.documentElement.style.overflow).toBe('');
    });

    it('after the user left native fullscreen, closing in the app does not exit a second time', async () => {
      const native = stubNative();
      const t = openable();
      t.open();
      await settled();
      native.userLeaves();
      t.fixture.detectChanges();
      expect(native.exit).not.toHaveBeenCalled();
    });

    it('a request that resolves AFTER the layer was closed leaves native fullscreen again', async () => {
      let resolve!: () => void;
      const native = stubNative({ request: () => new Promise<void>((r) => (resolve = r)) });
      const t = openable();
      t.open();
      t.close();
      native.state.element = t.layer(); // the browser entered right after we closed
      resolve();
      await settled();
      expect(native.exit).toHaveBeenCalledTimes(1);
    });

    it('destroying the board while open leaves native fullscreen', async () => {
      const native = stubNative();
      const t = openable();
      t.open();
      await settled();
      t.fixture.destroy();
      expect(native.exit).toHaveBeenCalledTimes(1);
    });
  });

  describe('screen orientation lock (best effort)', () => {
    it('tries to lock landscape while open and unlocks on close', async () => {
      const orientation = stubOrientation();
      const t = openable();
      t.open();
      await settled();
      expect(orientation.lock).toHaveBeenCalledWith('landscape');
      t.close();
      expect(orientation.unlock).toHaveBeenCalledTimes(1);
    });

    it('a lock that fails never breaks or blocks the layer', async () => {
      const orientation = stubOrientation(() => Promise.reject(new DOMException('no', 'NotSupportedError')));
      const t = openable();
      t.open();
      await settled();
      expect(orientation.lock).toHaveBeenCalled();
      expect(t.isOpen()).toBe(true);
      t.close();
      expect(t.isOpen()).toBe(false);
      expect(orientation.unlock).toHaveBeenCalled();
    });

    it('a lock that throws synchronously is swallowed too', async () => {
      stubOrientation(() => {
        throw new Error('x');
      });
      const t = openable();
      t.open();
      await settled();
      expect(t.isOpen()).toBe(true);
    });

    it('no Screen Orientation API: nothing happens', async () => {
      const t = openable();
      t.open();
      await settled();
      t.close();
      expect(t.isOpen()).toBe(false);
    });

    it('does not lock if the layer was closed before the native request settled; unlocks on destroy', async () => {
      let resolve!: () => void;
      stubNative({ request: () => new Promise<void>((r) => (resolve = r)) });
      const orientation = stubOrientation();
      const t = openable();
      t.open();
      t.close();
      resolve();
      await settled();
      expect(orientation.lock).not.toHaveBeenCalled();
      t.open();
      await settled();
      t.fixture.destroy();
      expect(orientation.unlock).toHaveBeenCalledTimes(2);
    });
  });

  describe('created open', () => {
    it('a board created with fullscreen already true is open: focus on the close button, page locked', () => {
      const t = openable({ fullscreen: true });
      expect(t.isOpen()).toBe(true);
      expect(document.activeElement).toBe(t.opener());
      expect(document.documentElement.style.overflow).toBe('hidden');
    });
  });

  describe('fit while open', () => {
    it('a zoom made inline does not survive the jump to fullscreen and back: each box starts from the whole map', () => {
      const t = openable();
      t.resize(308, 142);
      t.press('zoom-in');
      t.press('zoom-in');
      t.open();
      t.resize(844, 330);
      expect(t.view().scale).toBeCloseTo(fitScale({ width: 844, height: 330 }, CONTENT), 10);
      t.press('zoom-in');
      t.close();
      t.resize(308, 142);
      expect(t.view().scale).toBeCloseTo(fitScale({ width: 308, height: 142 }, CONTENT), 10);
    });

    it('the fit logic recomputes when the layer changes the size of the box (min scale = the new fit)', () => {
      const t = openable();
      t.resize(308, 142);
      const inline = t.view().scale;
      t.open();
      t.resize(844, 330);
      expect(t.q('svg')!.getAttribute('viewBox')).toBe('0 0 844 330');
      expect(t.view().scale).toBeCloseTo(fitScale({ width: 844, height: 330 }, CONTENT), 10);
      expect(t.view().scale / inline).toBeGreaterThan(2);
      t.press('zoom-out');
      expect(t.view().scale).toBeCloseTo(fitScale({ width: 844, height: 330 }, CONTENT), 10); // still the minimum
    });
  });

  describe('static contract of the layer styles', () => {
    const layerRule = /\.is-fullscreen\s*\{[^}]*\}/.exec(css)?.[0] ?? '';

    it('is a fixed full-viewport layer above the page and below the handoff overlay, opaque, with safe-area insets', () => {
      expect(layerRule).toMatch(/position:\s*fixed/);
      expect(layerRule).toMatch(/inset:\s*0/);
      expect(layerRule).toMatch(/height:\s*100dvh/);
      expect(layerRule).toMatch(/z-index:\s*var\(--z-overlay\)/);
      expect(layerRule).toMatch(/background:\s*var\(--color-bg\)/);
      for (const side of ['top', 'right', 'bottom', 'left']) expect(layerRule).toContain(`env(safe-area-inset-${side})`);
      const tokens = readFileSync(join(process.cwd(), 'src', 'styles', 'tokens.css'), 'utf8');
      const z = (name: string) => Number(new RegExp(`--z-${name}:\\s*(\\d+)`).exec(tokens)![1]);
      expect(z('overlay')).toBeGreaterThan(z('panel'));
      expect(z('overlay')).toBeLessThan(z('modal')); // the handoff overlay uses --z-modal
    });

    it('the surface takes the rest of the viewport: the aspect box is released in fullscreen', () => {
      expect(css).toMatch(/\.is-fullscreen \.viewport\s*\{[^}]*flex:\s*1 1 0/);
      expect(css).toMatch(/\.is-fullscreen \.viewport\s*\{[^}]*aspect-ratio:\s*auto/);
      expect(css).toMatch(/\.is-fullscreen \.viewport\s*\{[^}]*max-height:\s*none/);
    });

    it('the portrait hint is in the body font and hidden in landscape by a media query', () => {
      expect(css).toMatch(/@media\s*\(orientation:\s*landscape\)\s*\{[^}]*\.hint\s*\{[^}]*display:\s*none/);
      expect(css).toMatch(/\.hint\s*\{[^}]*font-size/);
    });

    it('the fullscreen button is at least 44 x 44 like the other toolbar buttons (same class) and has no transition', () => {
      expect(css).toMatch(/\.toolbar \.btn\s*\{[^}]*min-height:\s*2\.75rem/);
      expect(css).toMatch(/\.toolbar \.btn\s*\{[^}]*min-width:\s*2\.75rem/);
      expect(css).not.toMatch(/\btransition\b|\banimation\b/);
    });
  });
});
