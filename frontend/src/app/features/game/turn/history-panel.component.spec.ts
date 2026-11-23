import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HistoryPanelComponent, HistoryLine } from './history-panel.component';

const lines = (n: number): HistoryLine[] => Array.from({ length: n }, (_, i) => ({ id: `e${i + 1}`, text: `Evento ${i + 1}.` }));

function setup(input: readonly HistoryLine[]) {
  const fixture: ComponentFixture<HistoryPanelComponent> = TestBed.createComponent(HistoryPanelComponent);
  fixture.componentRef.setInput('lines', input);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const texts = () => [...el.querySelectorAll('li')].map((li) => li.textContent!.trim());
  return { fixture, el, texts };
}

describe('HistoryPanelComponent', () => {
  it('is a named section with a heading (ASCII: heading font)', () => {
    const t = setup(lines(1));
    const section = t.el.querySelector('section')!;
    expect(section.getAttribute('aria-labelledby')).toBe(t.el.querySelector('h2')!.id);
    expect(t.el.querySelector('h2')!.textContent!.trim()).toBe('Historial');
  });

  it('says so when nothing happened yet', () => {
    const t = setup([]);
    expect(t.texts()).toEqual([]);
    expect(t.el.textContent).toContain('Todavía no pasó nada.');
  });

  it('shows the most recent first', () => {
    expect(setup(lines(3)).texts()).toEqual(['Evento 3.', 'Evento 2.', 'Evento 1.']);
  });

  it('shows at most the 40 most recent', () => {
    const t = setup(lines(100));
    expect(t.texts().length).toBe(40);
    expect(t.texts()[0]).toBe('Evento 100.');
    expect(t.texts().at(-1)).toBe('Evento 61.');
  });

  it('the list can be scrolled with the keyboard (focusable, named)', () => {
    const t = setup(lines(2));
    const list = t.el.querySelector('ol')!;
    expect(list.getAttribute('tabindex')).toBe('0');
    expect(list.getAttribute('aria-label')).toBe('Eventos recientes');
  });

  it('follows the lines it is given', () => {
    const t = setup(lines(1));
    t.fixture.componentRef.setInput('lines', lines(2));
    t.fixture.detectChanges();
    expect(t.texts()).toEqual(['Evento 2.', 'Evento 1.']);
  });
});
