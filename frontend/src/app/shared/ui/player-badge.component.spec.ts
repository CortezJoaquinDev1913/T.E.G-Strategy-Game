import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PlayerBadgeComponent } from './player-badge.component';
import { PLAYER_COLORS, PlayerColor } from './player-shapes';

@Component({
  imports: [PlayerBadgeComponent],
  template: `
    @for (c of colors; track c) {
      <app-player-badge [color]="c" [name]="'Jugador ' + c" />
    }
  `,
})
class SixHost {
  readonly colors = PLAYER_COLORS;
}

function render(color: PlayerColor, name: string, state?: 'normal' | 'active' | 'eliminated') {
  const fixture = TestBed.createComponent(PlayerBadgeComponent);
  fixture.componentRef.setInput('color', color);
  fixture.componentRef.setInput('name', name);
  if (state) fixture.componentRef.setInput('state', state);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('PlayerBadgeComponent', () => {
  it('renders the name as visible text and a Spanish accessible name', () => {
    const el = render('Azul', 'Ana');
    expect(el.textContent).toContain('Ana');
    const root = el.querySelector('[role="img"]')!;
    expect(root.getAttribute('aria-label')).toBe('Jugador Ana, color azul');
  });

  it('draws an inline SVG with the shape and pattern of the colour', () => {
    const el = render('Verde', 'Eva');
    const svg = el.querySelector('svg')!;
    expect(svg).toBeTruthy();
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('data-shape')).toBe('hexagon');
    expect(svg.getAttribute('data-pattern')).toBe('vertical');
  });

  it('grayscale: six badges stay identifiable by shape + pattern + name with no colour', () => {
    const fixture = TestBed.createComponent(SixHost);
    fixture.detectChanges();
    const badges = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('app-player-badge'));
    expect(badges.length).toBe(6);
    const shapes = badges.map((b) => b.querySelector('svg')!.getAttribute('data-shape'));
    const patterns = badges.map((b) => b.querySelector('svg')!.getAttribute('data-pattern'));
    const labels = badges.map((b) => b.querySelector('.badge-name')!.textContent!.trim());
    expect(new Set(shapes).size).toBe(6);
    expect(new Set(patterns).size).toBe(6);
    expect(new Set(labels).size).toBe(6);
    labels.forEach((l) => expect(l.length).toBeGreaterThan(0));
  });

  it('svg ids inside one page never collide between badges of the same colour', () => {
    const fixture = TestBed.createComponent(SixHost);
    fixture.detectChanges();
    const ids = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('pattern')).map((p) => p.id);
    expect(ids.length).toBe(6);
    expect(new Set(ids).size).toBe(6);
  });

  it('eliminated: visible text tag and struck-through name, not only colour', () => {
    const el = render('Rojo', 'Beto', 'eliminated');
    expect(el.textContent).toContain('ELIMINADO');
    expect(el.querySelector('.badge')!.classList.contains('is-eliminated')).toBe(true);
    expect(el.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe(
      'Jugador Beto, color rojo, eliminado',
    );
    expect(el.querySelector('svg')!.getAttribute('data-state')).toBe('eliminated');
  });

  it('active: visible text tag, not only colour', () => {
    const el = render('Negro', 'Cami', 'active');
    expect(el.textContent).toContain('TURNO');
    expect(el.querySelector('.badge')!.classList.contains('is-active')).toBe(true);
    expect(el.querySelector('[role="img"]')!.getAttribute('aria-label')).toContain('turno actual');
  });

  it('normal state shows no state tag', () => {
    const el = render('Amarillo', 'Dani');
    expect(el.textContent).not.toContain('ELIMINADO');
    expect(el.textContent).not.toContain('TURNO');
  });
});
