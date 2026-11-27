import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { BotSpeed } from './bot-pacing';
import { SpeedToggleComponent } from './speed-toggle.component';

function render(speed: BotSpeed = 'normal') {
  const fixture: ComponentFixture<SpeedToggleComponent> = TestBed.createComponent(SpeedToggleComponent);
  fixture.componentRef.setInput('speed', speed);
  const changed = vi.fn();
  fixture.componentInstance.speedChange.subscribe(changed);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const buttons = () => [...el.querySelectorAll<HTMLButtonElement>('button')];
  return { fixture, el, changed, buttons };
}

describe('SpeedToggleComponent ("Velocidad")', () => {
  it('is a named group with two real buttons: Normal and Rapida', () => {
    const t = render();
    const group = t.el.querySelector('[role="group"]')!;
    expect(group.getAttribute('aria-label')).toBe('Velocidad');
    expect(t.el.textContent).toContain('Velocidad');
    expect(t.buttons().map((b) => b.textContent!.trim())).toEqual(['Normal', 'Rapida']);
    expect(t.buttons().every((b) => b.type === 'button')).toBe(true);
  });

  it('says which one is on with aria-pressed (and a text mark: never colour alone)', () => {
    const t = render('rapida');
    expect(t.buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    const normal = render('normal');
    expect(normal.buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    expect(normal.buttons()[0].classList.contains('is-on')).toBe(true);
  });

  it('pressing the other one emits it; pressing the current one emits nothing', () => {
    const t = render('normal');
    t.buttons()[0].click();
    expect(t.changed).not.toHaveBeenCalled();
    t.buttons()[1].click();
    expect(t.changed).toHaveBeenCalledWith('rapida');
  });

  it('is operable by keyboard: buttons are native (Enter/Space) and the css gives them at least 44px', () => {
    const t = render();
    for (const b of t.buttons()) expect(b.tabIndex).toBe(0);
    const source = readFileSync(join(process.cwd(), 'src', 'app', 'features', 'game', 'bots', 'speed-toggle.component.ts'), 'utf8');
    expect(source).toMatch(/min-height:\s*2\.75rem/);
    expect(source).toMatch(/min-width:\s*2\.75rem/);
  });

  it('text in the heading font is ASCII', () => {
    const t = render();
    for (const b of t.buttons()) expect(b.textContent).toMatch(/^[\x00-\x7F]*$/);
  });
});
