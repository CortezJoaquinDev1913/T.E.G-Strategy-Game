import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HandoffOverlayComponent } from './handoff-overlay.component';

function render(name = 'Ana', color: 'Azul' | 'Rojo' = 'Azul') {
  const fixture: ComponentFixture<HandoffOverlayComponent> = TestBed.createComponent(HandoffOverlayComponent);
  fixture.componentRef.setInput('name', name);
  fixture.componentRef.setInput('color', color);
  const started = vi.fn();
  fixture.componentInstance.started.subscribe(started);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, started };
}

describe('HandoffOverlayComponent', () => {
  it('is a modal dialog with an accessible name and description', () => {
    const { el } = render();
    const dialog = el.querySelector('[role="dialog"]')!;
    expect(dialog).toBeTruthy();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const title = el.querySelector(`#${dialog.getAttribute('aria-labelledby')}`)!;
    expect(title.textContent!.trim().length).toBeGreaterThan(0);
    expect(el.querySelector(`#${dialog.getAttribute('aria-describedby')}`)).toBeTruthy();
  });

  it('says whose turn it is: badge (shape + name + colour) and the name in the text', () => {
    const { el } = render('Bruno', 'Rojo');
    expect(el.querySelector('app-player-badge [role="img"]')!.getAttribute('aria-label')).toContain('Bruno');
    expect(el.querySelector('app-player-badge svg')!.getAttribute('data-shape')).toBe('triangle');
    expect(el.textContent).toContain('Es el turno de Bruno');
  });

  it('has ONE button, "Empezar turno", that emits started', () => {
    const { el, started } = render();
    const buttons = el.querySelectorAll('button');
    expect(buttons.length).toBe(1);
    expect(buttons[0].textContent!.trim()).toBe('Empezar turno');
    buttons[0].click();
    expect(started).toHaveBeenCalledTimes(1);
  });

  it('moves the focus to the button', async () => {
    const { fixture, el } = render();
    await fixture.whenStable();
    expect(document.activeElement).toBe(el.querySelector('button'));
  });

  it('Escape does nothing: the dialog stays and nothing is emitted', () => {
    const { fixture, el, started } = render();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    el.querySelector('[role="dialog"]')!.dispatchEvent(event);
    fixture.detectChanges();
    expect(event.defaultPrevented).toBe(true);
    expect(started).not.toHaveBeenCalled();
    expect(el.querySelector('[role="dialog"]')).toBeTruthy();
  });

  it('Tab cannot leave the dialog (the focus stays on its only button)', () => {
    const { el } = render();
    const forward = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    const backward = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
    el.querySelector('[role="dialog"]')!.dispatchEvent(forward);
    el.querySelector('[role="dialog"]')!.dispatchEvent(backward);
    expect(forward.defaultPrevented).toBe(true);
    expect(backward.defaultPrevented).toBe(true);
  });

  it('holds no secret: it only knows a name and a colour', () => {
    const { el } = render();
    expect(el.textContent).not.toMatch(/objetivo|tarjeta/i);
  });
});
