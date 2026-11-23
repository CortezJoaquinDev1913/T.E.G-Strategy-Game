import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BOARD_GEOMETRY } from './board-geometry';
import { BoardState, territoryAriaLabel } from './board-state';
import { BoardComponent } from './board.component';

const STATE: BoardState = {
  brasil: { ownerSeat: 0, ownerName: 'Ana', ownerColor: 'Azul', armies: 3 },
  peru: { ownerSeat: 0, ownerName: 'Ana', ownerColor: 'Azul', armies: 1 },
  alaska: { ownerSeat: 1, ownerName: 'Bruno', ownerColor: 'Rojo', armies: 5 },
};

function setup(inputs: Record<string, unknown> = {}) {
  const fixture: ComponentFixture<BoardComponent> = TestBed.createComponent(BoardComponent);
  fixture.componentRef.setInput('territories', STATE);
  for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const push = (next: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(next)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
  };
  const tags = () => [...el.querySelectorAll<SVGGElement>('#drafts [data-draft-for]')];
  const tag = (id: string) => el.querySelector<SVGGElement>(`#drafts [data-draft-for="${id}"]`);
  const label = (id: string) => el.querySelector(`#territories path[data-id="${id}"]`)!.getAttribute('aria-label');
  return { fixture, el, push, tags, tag, label };
}

describe('BoardComponent: the draft of armies ("+N" next to the counter)', () => {
  it('draws nothing without a draft, in an aria-hidden layer that does not take clicks', () => {
    const t = setup();
    expect(t.tags()).toEqual([]);
    expect(t.el.querySelector('#drafts')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('draws a "+N" tag (text, not colour alone) on each territory with a draft', () => {
    const t = setup({ draft: { brasil: 2, peru: 1 } });
    expect(t.tags().map((g) => [g.getAttribute('data-draft-for'), g.textContent!.trim()])).toEqual([
      ['brasil', '+2'],
      ['peru', '+1'],
    ]);
  });

  it('sits at the counter of the territory (just above it)', () => {
    const t = setup({ draft: { brasil: 2 } });
    const counter = BOARD_GEOMETRY.territories.find((g) => g.id === 'brasil')!.counterPos;
    const m = /translate\((-?[\d.]+) (-?[\d.]+)\)/.exec(t.tag('brasil')!.getAttribute('transform')!)!;
    expect(Number(m[1])).toBe(counter.x);
    expect(Number(m[2])).toBeLessThan(counter.y);
  });

  it('follows the draft: more armies, fewer, none', () => {
    const t = setup({ draft: { brasil: 1 } });
    expect(t.tag('brasil')!.textContent!.trim()).toBe('+1');
    t.push({ draft: { brasil: 4 } });
    expect(t.tag('brasil')!.textContent!.trim()).toBe('+4');
    t.push({ draft: {} });
    expect(t.tags()).toEqual([]);
  });

  it('ignores unknown ids, zero and negative amounts', () => {
    const t = setup({ draft: { atlantida: 3, brasil: 0, peru: -2 } });
    expect(t.tags()).toEqual([]);
  });

  it('the armies already on the territory (the counter) are not changed by the draft', () => {
    const t = setup({ draft: { brasil: 2 } });
    expect(t.el.querySelector('#counters [data-counter-for="brasil"]')!.textContent!.trim()).toBe('3');
  });

  it('the accessible name tells the pending armies; without a draft it is exactly what it was', () => {
    const t = setup({ draft: { brasil: 2, peru: 1 } });
    expect(t.label('brasil')).toBe('Brasil, dueño Ana (azul), 3 ejércitos, +2 por colocar');
    expect(t.label('peru')).toBe('Perú, dueño Ana (azul), 1 ejército, +1 por colocar');
    expect(t.label('alaska')).toBe('Alaska, dueño Bruno (rojo), 5 ejércitos');
    t.push({ draft: {} });
    expect(t.label('brasil')).toBe('Brasil, dueño Ana (azul), 3 ejércitos');
  });

  describe('styles', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'app', 'features', 'board', 'board.component.css'), 'utf8');

    it('the tag uses tokens only and never takes pointer events', () => {
      expect(css).toMatch(/\.draft-chip\s*\{[^}]*var\(--board-draft-bg\)/);
      expect(css).toMatch(/\.draft-text\s*\{[^}]*var\(--board-draft-ink\)/);
      expect(css).toMatch(/\.draft-chip\s*\{[^}]*var\(--board-draft-border\)/);
      expect(css).toMatch(/#drafts[^{]*\{[^}]*pointer-events:\s*none/);
    });
  });
});

@Component({
  imports: [BoardComponent],
  template: `
    <app-board [(fullscreen)]="fullscreen">
      <div boardActions data-testid="bar"><button type="button" data-testid="bar-button" (click)="pressed = pressed + 1">Atacar</button></div>
    </app-board>
  `,
})
class Host {
  readonly fullscreen = signal(false);
  pressed = 0;
}

describe('BoardComponent: an action bar projected into the fullscreen layer', () => {
  function host() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const layer = () => el.querySelector<HTMLElement>('.board')!;
    const bar = () => el.querySelector('[data-testid="bar"]');
    const toggle = () => {
      el.querySelector<HTMLButtonElement>('button[data-action="fullscreen"]')!.click();
      fixture.detectChanges();
    };
    return { fixture, el, layer, bar, toggle };
  }

  it('is not on the page while the board is in its normal place (the page has its own panel)', () => {
    const t = host();
    expect(t.bar()).toBeNull();
  });

  it('appears inside the fullscreen layer (a modal dialog, not inert) when it opens, after the board, and its button works', () => {
    const t = host();
    t.toggle();
    const bar = t.bar()!;
    expect(bar).toBeTruthy();
    expect(t.layer().classList.contains('is-fullscreen')).toBe(true);
    expect(t.layer().contains(bar)).toBe(true);
    expect(t.layer().getAttribute('role')).toBe('dialog');
    expect(bar.closest('[inert]')).toBeNull();
    const viewport = t.layer().querySelector('.viewport')!;
    expect(viewport.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    t.el.querySelector<HTMLButtonElement>('[data-testid="bar-button"]')!.click();
    expect(t.fixture.componentInstance.pressed).toBe(1);
  });

  it('goes away when the layer closes', () => {
    const t = host();
    t.toggle();
    t.toggle();
    expect(t.bar()).toBeNull();
  });

  it('is reachable by keyboard: the focus trap of the layer includes it (Tab cycles through the board controls and the bar)', () => {
    const t = host();
    t.toggle();
    const button = t.el.querySelector<HTMLButtonElement>('[data-testid="bar-button"]')!;
    button.focus();
    expect(document.activeElement).toBe(button);
    // Tab from the last focusable of the layer goes round to the first; the bar's button is the last one
    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).not.toBe(button);
    expect(t.layer().contains(document.activeElement)).toBe(true);
  });
});

describe('territoryAriaLabel with a draft', () => {
  const ana = { ownerSeat: 0, ownerName: 'Ana', ownerColor: 'Azul', armies: 3 } as const;

  it('adds the pending armies after the count', () => {
    expect(territoryAriaLabel('Brasil', ana, 2)).toBe('Brasil, dueño Ana (azul), 3 ejércitos, +2 por colocar');
  });

  it('no draft (0, negative, missing) leaves the name as it was', () => {
    expect(territoryAriaLabel('Brasil', ana, 0)).toBe('Brasil, dueño Ana (azul), 3 ejércitos');
    expect(territoryAriaLabel('Brasil', ana, -1)).toBe('Brasil, dueño Ana (azul), 3 ejércitos');
    expect(territoryAriaLabel('Brasil', ana)).toBe('Brasil, dueño Ana (azul), 3 ejércitos');
  });

  it('a territory without an owner never gets one', () => {
    expect(territoryAriaLabel('Brasil', undefined, 2)).toBe('Brasil, sin dueño');
  });
});
