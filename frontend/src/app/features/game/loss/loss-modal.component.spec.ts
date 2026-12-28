import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LossModalComponent } from './loss-modal.component';

function render(over: { name?: string; color?: 'Azul' | 'Rojo' | 'Verde'; byName?: string; byColor?: 'Azul' | 'Rojo' | 'Verde' } = {}) {
  const fixture: ComponentFixture<LossModalComponent> = TestBed.createComponent(LossModalComponent);
  fixture.componentRef.setInput('name', over.name ?? 'Bruno');
  fixture.componentRef.setInput('color', over.color ?? 'Rojo');
  fixture.componentRef.setInput('byName', over.byName ?? 'Ana');
  fixture.componentRef.setInput('byColor', over.byColor ?? 'Azul');
  const dismissed = vi.fn();
  fixture.componentInstance.dismissed.subscribe(dismissed);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, dismissed, dialog: () => el.querySelector<HTMLElement>('[role="dialog"]')! };
}

describe('LossModalComponent', () => {
  it('is a modal dialog with an accessible name and description', () => {
    const { dialog, el } = render();
    expect(dialog().getAttribute('aria-modal')).toBe('true');
    expect(el.querySelector(`#${dialog().getAttribute('aria-labelledby')}`)!.textContent!.trim()).toBe('Bruno, has perdido');
    expect(el.querySelector(`#${dialog().getAttribute('aria-describedby')}`)).toBeTruthy();
  });

  it('says who fell and who eliminated them, by name', () => {
    const { el } = render({ name: 'Bruno', byName: 'Cora', byColor: 'Verde' });
    expect(el.textContent).toContain('Bruno, has perdido');
    expect(el.textContent).toContain('Cora te eliminó');
  });

  it('shows both players with their badge (shape + pattern + name, never colour alone)', () => {
    const { el } = render({ name: 'Bruno', color: 'Rojo', byName: 'Ana', byColor: 'Azul' });
    const labels = [...el.querySelectorAll('app-player-badge [role="img"]')].map((b) => b.getAttribute('aria-label')!);
    expect(labels.length).toBe(2);
    expect(labels[0]).toContain('Bruno');
    expect(labels[1]).toContain('Ana');
    expect(el.querySelector('app-player-badge svg')!.getAttribute('data-shape')).toBeTruthy();
  });

  it('has ONE button, "Entendido", that emits dismissed', () => {
    const { el, dismissed } = render();
    const buttons = el.querySelectorAll('button');
    expect(buttons.length).toBe(1);
    expect(buttons[0].textContent!.trim()).toBe('Entendido');
    buttons[0].click();
    expect(dismissed).toHaveBeenCalledTimes(1);
  });

  it('moves the focus to the button', async () => {
    const { fixture, el } = render();
    await fixture.whenStable();
    expect(document.activeElement).toBe(el.querySelector('button'));
  });

  it('Escape and Tab do nothing the player did not ask for: the dialog stays and the focus stays on its only button', () => {
    const { fixture, el, dismissed, dialog } = render();
    for (const key of ['Escape', 'Tab']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      dialog().dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
    fixture.detectChanges();
    expect(dismissed).not.toHaveBeenCalled();
    expect(el.querySelector('[role="dialog"]')).toBeTruthy();
  });

  it('the Press Start title keeps the name as typed (no forced capitals, so no accented capitals)', () => {
    const { fixture, el } = render({ name: 'Inés' });
    fixture.detectChanges();
    expect(el.querySelector('h2')!.textContent!.trim()).toBe('Inés, has perdido');
  });
});
