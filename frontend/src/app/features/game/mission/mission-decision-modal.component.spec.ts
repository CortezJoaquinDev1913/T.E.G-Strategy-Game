import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MissionDecisionModalComponent } from './mission-decision-modal.component';

function render(description = 'Conquistar Asia y 2 países de América del Sur.', busy = false) {
  const fixture: ComponentFixture<MissionDecisionModalComponent> = TestBed.createComponent(MissionDecisionModalComponent);
  fixture.componentRef.setInput('description', description);
  fixture.componentRef.setInput('busy', busy);
  const decided = vi.fn();
  fixture.componentInstance.decided.subscribe(decided);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const dialog = () => el.querySelector<HTMLElement>('[role="alertdialog"]')!;
  const buttons = () => [...el.querySelectorAll<HTMLButtonElement>('button')];
  const button = (text: string) => buttons().find((b) => b.textContent?.trim() === text)!;
  const keydown = (key: string, shiftKey = false) => {
    const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
    const target = el.contains(document.activeElement) ? document.activeElement! : dialog();
    target.dispatchEvent(event);
    return event;
  };
  /** What a person reads: the title, then the text, as one sentence. */
  const spoken = () => {
    const title = el.querySelector(`#${dialog().getAttribute('aria-labelledby')}`)!.textContent!.trim();
    const text = el.querySelector(`#${dialog().getAttribute('aria-describedby')}`)!.textContent!.trim();
    return `${title} ${text}`.replace(/\s+/g, ' ');
  };
  return { fixture, el, decided, dialog, buttons, button, keydown, spoken };
}

describe('MissionDecisionModalComponent', () => {
  it('is an alertdialog (modal) with an accessible name and description', () => {
    const { dialog, el } = render();
    expect(dialog()).toBeTruthy();
    expect(dialog().getAttribute('aria-modal')).toBe('true');
    expect(el.querySelector(`#${dialog().getAttribute('aria-labelledby')}`)!.textContent!.trim().length).toBeGreaterThan(0);
    expect(el.querySelector(`#${dialog().getAttribute('aria-describedby')}`)).toBeTruthy();
  });

  it('says the exact words of the spec with the description of the mission', () => {
    const { spoken } = render('Conquistar Asia y 2 países de América del Sur.');
    expect(spoken()).toBe('¡¡¡HAS GANADO!!! Cumpliste con tu objetivo de conquistar Asia y 2 países de América del Sur. ¿Querés continuar? ¿Podrás conquistar todos los países?');
  });

  it('a description of a destruction mission reads the same way (no double period, no capital after "de")', () => {
    const { spoken } = render('Destruir al ejército verde.');
    expect(spoken()).toContain('Cumpliste con tu objetivo de destruir al ejército verde. ¿Querés continuar?');
  });

  it('the Press Start heading has no accented capitals', () => {
    const { el, dialog } = render();
    const title = el.querySelector(`#${dialog().getAttribute('aria-labelledby')}`)!.textContent!;
    expect(title).not.toMatch(/[ÁÉÍÓÚÑÜ]/);
  });

  it('has exactly two buttons, "Sí, quiero" and "No, paso"', () => {
    const { buttons } = render();
    expect(buttons().map((b) => b.textContent!.trim())).toEqual(['Sí, quiero', 'No, paso']);
  });

  it('"Sí, quiero" emits true and "No, paso" emits false (the page decides when it closes)', () => {
    const { button, decided, dialog } = render();
    button('Sí, quiero').click();
    expect(decided).toHaveBeenLastCalledWith(true);
    button('No, paso').click();
    expect(decided).toHaveBeenLastCalledWith(false);
    expect(decided).toHaveBeenCalledTimes(2);
    expect(dialog()).toBeTruthy(); // presentational: an error keeps it open, a new game state removes it
  });

  it('while an answer is on its way both buttons are disabled (no double answer)', () => {
    const { buttons, decided } = render('Conquistar Asia y 2 países de América del Sur.', true);
    expect(buttons().every((b) => b.disabled)).toBe(true);
    buttons().forEach((b) => b.click());
    expect(decided).not.toHaveBeenCalled();
  });

  it('the focus lands on "Sí, quiero", the safe answer (it keeps the game going)', async () => {
    const { fixture, button } = render();
    await fixture.whenStable();
    expect(document.activeElement).toBe(button('Sí, quiero'));
  });

  it('Escape does nothing: the decision cannot be skipped', () => {
    const { keydown, decided, dialog } = render();
    const event = keydown('Escape');
    expect(event.defaultPrevented).toBe(true);
    expect(decided).not.toHaveBeenCalled();
    expect(dialog()).toBeTruthy();
  });

  it('Tab cycles between its two buttons and never leaves the dialog', async () => {
    const { fixture, button, keydown } = render();
    await fixture.whenStable();
    button('No, paso').focus();
    expect(keydown('Tab').defaultPrevented).toBe(true); // from the last: back to the first
    expect(document.activeElement).toBe(button('Sí, quiero'));
    expect(keydown('Tab', true).defaultPrevented).toBe(true); // shift from the first: to the last
    expect(document.activeElement).toBe(button('No, paso'));
    expect(keydown('Tab', true).defaultPrevented).toBe(false); // in the middle the browser moves it by itself
  });

  it('the buttons use the arcade button style (the 44px touch target is set by the component CSS)', () => {
    const { buttons } = render();
    expect(buttons().every((b) => b.classList.contains('btn'))).toBe(true);
    expect(buttons()[0].classList.contains('btn-primary')).toBe(true);
  });
});
