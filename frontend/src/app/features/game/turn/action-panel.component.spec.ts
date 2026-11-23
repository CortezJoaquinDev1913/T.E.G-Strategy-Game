import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActionPanelComponent } from './action-panel.component';
import type { PanelAction, TurnPanelView } from './turn-types';

const view = (over: Partial<TurnPanelView> = {}): TurnPanelView => ({
  mode: 'place',
  title: 'Refuerzo',
  instruction: 'Tocá tus territorios para repartir los refuerzos.',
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
  ...over,
});

function setup(input: TurnPanelView, compact = false) {
  const fixture: ComponentFixture<ActionPanelComponent> = TestBed.createComponent(ActionPanelComponent);
  const actions: PanelAction[] = [];
  fixture.componentInstance.action.subscribe((a) => actions.push(a));
  fixture.componentRef.setInput('view', input);
  fixture.componentRef.setInput('compact', compact);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const q = (selector: string) => el.querySelector<HTMLElement>(selector);
  const qa = (selector: string) => [...el.querySelectorAll<HTMLElement>(selector)];
  const button = (text: string) => qa('button').find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;
  const render = (next: TurnPanelView) => {
    fixture.componentRef.setInput('view', next);
    fixture.detectChanges();
  };
  return { fixture, el, q, qa, button, actions, render };
}

describe('ActionPanelComponent', () => {
  it('draws nothing when nobody has anything to do (mode off)', () => {
    const t = setup(view({ mode: 'off', instruction: '', title: 'Refuerzo' }));
    expect(t.q('section')).toBeNull();
    expect(t.el.textContent!.trim()).toBe('');
  });

  it('the phase title is a heading (ASCII: heading font) and the instruction is plain body text', () => {
    const t = setup(view({ title: 'Colocacion inicial' }));
    expect(t.q('h2')!.textContent!.trim()).toBe('Colocacion inicial');
    expect(t.q('.instruction')!.textContent!.trim()).toBe('Tocá tus territorios para repartir los refuerzos.');
    expect(t.q('h2')!.textContent).toMatch(/^[\x00-\x7F]*$/);
  });

  it('the section is named by its heading', () => {
    const t = setup(view());
    const section = t.q('section')!;
    expect(section.getAttribute('aria-labelledby')).toBe(t.q('h2')!.id);
    expect(t.q('h2')!.id).not.toBe('');
  });

  it('hints are listed under the instruction', () => {
    const t = setup(view({ hints: ['Los ejércitos de Asia solo van a países de ese continente.'] }));
    expect(t.qa('.hint').map((h) => h.textContent!.trim())).toEqual(['Los ejércitos de Asia solo van a países de ese continente.']);
  });

  describe('placing', () => {
    const placing = view({
      remaining: 'Quedan 3',
      pools: ['Libres 1', 'Asia 2'],
      draft: [
        { id: 'brasil', name: 'Brasil', armies: 2, detail: '2 de Asia', canAdd: true },
        { id: 'peru', name: 'Perú', armies: 1, detail: '1 libre', canAdd: false },
      ],
    });

    it('shows how many are left and the pools they come from', () => {
      const t = setup(placing);
      expect(t.q('[data-testid="remaining"]')!.textContent!.trim()).toBe('Quedan 3');
      expect(t.qa('.pool').map((p) => p.textContent!.trim())).toEqual(['Libres 1', 'Asia 2']);
    });

    it('lists the draft: country, +N and where the armies come from', () => {
      const t = setup(placing);
      const rows = t.qa('[data-draft-row]');
      expect(rows.map((r) => r.querySelector('.name')!.textContent!.trim())).toEqual(['Brasil', 'Perú']);
      expect(rows[0].querySelector('.armies')!.textContent!.trim()).toBe('+2');
      expect(rows[0].querySelector('.detail')!.textContent!.trim()).toBe('2 de Asia');
    });

    it('each row has "-" and "+" with names that say what they do; "+" is disabled when no more can go there', () => {
      const t = setup(placing);
      const minus = t.q('button[aria-label="Quitar un ejército de Brasil"]') as HTMLButtonElement;
      const plus = t.q('button[aria-label="Sumar un ejército a Brasil"]') as HTMLButtonElement;
      minus.click();
      plus.click();
      expect(t.actions).toEqual([
        { type: 'draftRemove', id: 'brasil' },
        { type: 'draftAdd', id: 'brasil' },
      ]);
      expect((t.q('button[aria-label="Sumar un ejército a Perú"]') as HTMLButtonElement).disabled).toBe(true);
    });

    it('the draft list is a named list; with an empty draft it is not drawn', () => {
      expect(setup(placing).q('ul[aria-label="Tu reparto"]')).toBeTruthy();
      expect(setup(view({ remaining: 'Quedan 3' })).q('ul[aria-label="Tu reparto"]')).toBeNull();
    });
  });

  describe('trades', () => {
    const trading = view({
      trades: [
        {
          index: 0,
          armies: 4,
          enabled: true,
          cards: [
            { id: 'argentina', name: 'Argentina', symbol: 'Galeón' },
            { id: 'brasil', name: 'Brasil', symbol: 'Globo' },
            { id: 'japon', name: 'Japón', symbol: 'Cañón' },
          ],
        },
        { index: 1, armies: 4, enabled: false, cards: [{ id: 'x', name: 'x', symbol: null }, { id: 'y', name: 'y', symbol: null }, { id: 'z', name: 'z', symbol: null }] },
      ],
    });

    it('lists each trade with the cards by country NAME and symbol as text, and the armies it gives', () => {
      const t = setup(trading);
      expect(t.q('h3')!.textContent!.trim()).toBe('Canjear tarjetas');
      const rows = t.qa('[data-trade-row]');
      expect(rows.length).toBe(2);
      const text = rows[0].textContent!.replace(/\s+/g, ' ');
      for (const part of ['Argentina', 'Galeón', 'Brasil', 'Globo', 'Japón', 'Cañón', '4 ejércitos']) expect(text).toContain(part);
    });

    it('a card without a known symbol shows just its name', () => {
      const t = setup(trading);
      expect(t.qa('[data-trade-row]')[1].textContent!.replace(/\s+/g, ' ')).not.toMatch(/·\s*·|null/);
    });

    it('"Canjear" emits the trade of that row; a disabled row cannot be pressed', () => {
      const t = setup(trading);
      const buttons = t.qa('[data-trade-row] button') as HTMLButtonElement[];
      buttons[0].click();
      expect(t.actions).toEqual([{ type: 'trade', index: 0 }]);
      expect(buttons[1].disabled).toBe(true);
      expect(buttons[0].textContent!.trim()).toBe('Canjear');
    });

    it('each Canjear button says which cards it trades', () => {
      const t = setup(trading);
      const first = t.qa('[data-trade-row] button')[0];
      expect(first.getAttribute('aria-label')).toBe('Canjear Argentina, Brasil y Japón por 4 ejércitos');
    });

    it('a mandatory trade is explained', () => {
      const t = setup(view({ ...trading, tradeMandatory: true, mode: 'trade' }));
      expect(t.q('[data-testid="trade-mandatory"]')!.textContent).toMatch(/obligatorio/i);
    });

    it('no trades: no section', () => {
      expect(setup(view()).q('[data-trade-row]')).toBeNull();
      expect(setup(view()).qa('h3').length).toBe(0);
    });
  });

  describe('the stepper (occupation, regroup)', () => {
    const stepping = view({ mode: 'occupy', stepper: { label: 'Ejércitos que quedan en Brasil', min: 1, max: 3, value: 2 } });

    it('shows its label and value as a named group', () => {
      const t = setup(stepping);
      const group = t.q('[role="group"][aria-label="Ejércitos que quedan en Brasil"]')!;
      expect(group).toBeTruthy();
      expect(group.querySelector('output')!.textContent!.trim()).toBe('2');
      expect(group.textContent).toContain('Ejércitos que quedan en Brasil');
    });

    it('"+" and "-" ask for value +1 / -1', () => {
      const t = setup(stepping);
      (t.q('button[aria-label="Menos ejércitos"]') as HTMLButtonElement).click();
      (t.q('button[aria-label="Más ejércitos"]') as HTMLButtonElement).click();
      expect(t.actions).toEqual([
        { type: 'setArmies', value: 1 },
        { type: 'setArmies', value: 3 },
      ]);
    });

    it('is disabled at the limits', () => {
      const low = setup(view({ stepper: { label: 'x', min: 1, max: 3, value: 1 } }));
      expect((low.q('button[aria-label="Menos ejércitos"]') as HTMLButtonElement).disabled).toBe(true);
      expect((low.q('button[aria-label="Más ejércitos"]') as HTMLButtonElement).disabled).toBe(false);
      const high = setup(view({ stepper: { label: 'x', min: 1, max: 3, value: 3 } }));
      expect((high.q('button[aria-label="Más ejércitos"]') as HTMLButtonElement).disabled).toBe(true);
    });

    it('is disabled while a request is in flight', () => {
      const t = setup({ ...stepping, busy: true });
      expect((t.q('button[aria-label="Menos ejércitos"]') as HTMLButtonElement).disabled).toBe(true);
      expect((t.q('button[aria-label="Más ejércitos"]') as HTMLButtonElement).disabled).toBe(true);
    });
  });

  describe('buttons', () => {
    const buttons = view({
      bar: 'Atacar de Argentina a Brasil',
      buttons: [
        { action: { type: 'attack' }, label: 'Atacar', kind: 'primary', enabled: true, reason: null },
        { action: { type: 'cancel' }, label: 'Cancelar', kind: 'secondary', enabled: true, reason: null },
        { action: { type: 'confirmPlacement' }, label: 'Confirmar', kind: 'primary', enabled: false, reason: 'Faltan 2 por colocar.' },
      ],
    });

    it('the bar says what the primary button will do', () => {
      expect(setup(buttons).q('[data-testid="bar-text"]')!.textContent!.trim()).toBe('Atacar de Argentina a Brasil');
    });

    it('each button emits its action and carries the arcade class of its kind', () => {
      const t = setup(buttons);
      t.button('Atacar')!.click();
      t.button('Cancelar')!.click();
      expect(t.actions).toEqual([{ type: 'attack' }, { type: 'cancel' }]);
      expect(t.button('Atacar')!.classList.contains('btn')).toBe(true);
      expect(t.button('Atacar')!.classList.contains('btn-primary')).toBe(true);
      expect(t.button('Cancelar')!.classList.contains('btn-secondary')).toBe(true);
    });

    it('a disabled button cannot be pressed and says WHY in text (linked with aria-describedby)', () => {
      const t = setup(buttons);
      const confirm = t.button('Confirmar')!;
      expect(confirm.disabled).toBe(true);
      confirm.click();
      expect(t.actions).toEqual([]);
      const reason = t.q('.reason')!;
      expect(reason.textContent!.trim()).toBe('Faltan 2 por colocar.');
      expect(confirm.getAttribute('aria-describedby')).toBe(reason.id);
    });

    it('button labels are ASCII (heading font)', () => {
      for (const b of setup(buttons).qa('button')) expect(b.textContent!.trim()).toMatch(/^[\x00-\x7F]*$/);
    });

    it('while sending: "Enviando..." is announced politely', () => {
      const t = setup(view({ busy: true }));
      const busy = t.q('[data-testid="busy"]')!;
      expect(busy.textContent!.trim()).toBe('Enviando...');
      expect(busy.getAttribute('aria-live')).toBe('polite');
      expect(setup(view()).q('[data-testid="busy"]')!.textContent!.trim()).toBe('');
    });

    it('the feedback of a refused click is in a polite live region (not role=status: the page has its own)', () => {
      const t = setup(view({ feedback: 'Ese territorio no es tuyo.' }));
      const feedback = t.q('[data-testid="feedback"]')!;
      expect(feedback.textContent!.trim()).toBe('Ese territorio no es tuyo.');
      expect(feedback.getAttribute('aria-live')).toBe('polite');
      expect(t.el.querySelector('[role="status"], [role="alert"]')).toBeNull();
    });
  });

  describe('compact (inside the fullscreen board)', () => {
    const full = view({
      remaining: 'Quedan 2',
      draft: [{ id: 'brasil', name: 'Brasil', armies: 1, detail: '', canAdd: true }],
      trades: [{ index: 0, armies: 4, enabled: true, cards: [{ id: 'a', name: 'A', symbol: null }, { id: 'b', name: 'B', symbol: null }, { id: 'c', name: 'C', symbol: null }] }],
      stepper: { label: 'Ejércitos a mover', min: 1, max: 3, value: 1 },
      bar: 'Mover de A a B',
      buttons: [{ action: { type: 'regroup' }, label: 'Mover', kind: 'primary', enabled: true, reason: null }],
    });

    it('keeps the instruction, the counters, the stepper, the bar and every button', () => {
      const t = setup(full, true);
      expect(t.q('.instruction')).toBeTruthy();
      expect(t.q('[data-testid="remaining"]')).toBeTruthy();
      expect(t.q('[role="group"]')).toBeTruthy();
      expect(t.q('[data-testid="bar-text"]')).toBeTruthy();
      expect(t.button('Mover')).toBeTruthy();
      t.button('Mover')!.click();
      expect(t.actions).toEqual([{ type: 'regroup' }]);
    });

    it('drops the heading, the draft list and the trade list, and says where to trade', () => {
      const t = setup(full, true);
      expect(t.q('h2')).toBeNull();
      expect(t.q('[data-draft-row]')).toBeNull();
      expect(t.q('[data-trade-row]')).toBeNull();
      expect(t.q('[data-testid="trade-note"]')!.textContent).toMatch(/pantalla completa/i);
    });

    it('the compact panel has its own accessible name (no heading to point at)', () => {
      const t = setup(full, true);
      expect(t.q('section')!.getAttribute('aria-label')).toBe('Acciones del turno');
    });
  });

  it('two panels on one page do not share ids', () => {
    const a = setup(view({ buttons: [{ action: { type: 'confirmPlacement' }, label: 'Confirmar', kind: 'primary', enabled: false, reason: 'x' }] }));
    const b = setup(view({ buttons: [{ action: { type: 'confirmPlacement' }, label: 'Confirmar', kind: 'primary', enabled: false, reason: 'x' }] }));
    expect(a.q('.reason')!.id).not.toBe(b.q('.reason')!.id);
    expect(a.q('h2')!.id).not.toBe(b.q('h2')!.id);
  });

  it('re-renders when the view changes', () => {
    const t = setup(view({ instruction: 'uno' }));
    t.render(view({ instruction: 'dos' }));
    expect(t.q('.instruction')!.textContent!.trim()).toBe('dos');
  });

  describe('static contract of the styles', () => {
    const source = readFileSync(join(process.cwd(), 'src', 'app', 'features', 'game', 'turn', 'action-panel.component.ts'), 'utf8');

    it('buttons and steppers are at least 44px (2.75rem) tall and the layout wraps (no horizontal scroll at 320px)', () => {
      expect(source).toMatch(/min-height:\s*2\.75rem/);
      expect(source).toMatch(/min-width:\s*2\.75rem/);
      expect(source).toMatch(/flex-wrap:\s*wrap/);
      expect(source).toMatch(/min-width:\s*0/);
    });
  });
});
