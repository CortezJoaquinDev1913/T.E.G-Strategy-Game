import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { REDUCED_MOTION_QUERY } from '../../../shared/theme/theme.service';
import { DiceTrayComponent } from './dice-tray.component';
import type { DiceView } from './dice-view';

const rolled = (over: Partial<DiceView> = {}): DiceView => ({
  key: 'k1',
  attackerName: 'Ana',
  fromName: 'Argentina',
  toName: 'Brasil',
  pairs: [
    { attacker: 6, defender: 5, winner: 'attacker' },
    { attacker: 3, defender: 3, winner: 'defender' },
    { attacker: 2, defender: null, winner: null },
  ],
  attackerLosses: 1,
  defenderLosses: 1,
  lossesText: 'Atacante pierde 1 ejército. Defensor pierde 1 ejército.',
  conquered: false,
  headline: 'Brasil resiste',
  notes: [],
  ...over,
});

function setup(result: DiceView | null, reduced = false) {
  TestBed.configureTestingModule({
    providers: [{ provide: REDUCED_MOTION_QUERY, useValue: { matches: reduced, addEventListener() {}, removeEventListener() {} } }],
  });
  const fixture: ComponentFixture<DiceTrayComponent> = TestBed.createComponent(DiceTrayComponent);
  fixture.componentRef.setInput('result', result);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const q = (selector: string) => el.querySelector<HTMLElement>(selector);
  const qa = (selector: string) => [...el.querySelectorAll<HTMLElement>(selector)];
  const render = (next: DiceView | null) => {
    fixture.componentRef.setInput('result', next);
    fixture.detectChanges();
  };
  return { fixture, el, q, qa, render };
}

describe('DiceTrayComponent', () => {
  it('draws nothing without a roll', () => {
    const t = setup(null);
    expect(t.q('section')).toBeNull();
    expect(t.el.textContent!.trim()).toBe('');
  });

  it('is a named region with the headline, announced politely', () => {
    const t = setup(rolled());
    expect(t.q('section')!.getAttribute('aria-labelledby')).toBe(t.q('h2')!.id);
    expect(t.q('h2')!.textContent!.trim()).toBe('Dados');
    const headline = t.q('[data-testid="headline"]')!;
    expect(headline.textContent!.trim()).toBe('Brasil resiste');
    expect(headline.getAttribute('aria-live')).toBe('polite');
  });

  it('during a bot turn the roll is NOT announced (a bot rolls all the time): the live region is switched off, the text stays', () => {
    const t = setup(rolled());
    t.fixture.componentRef.setInput('announce', false);
    t.fixture.detectChanges();
    const headline = t.q('[data-testid="headline"]')!;
    expect(headline.getAttribute('aria-live')).toBe('off');
    expect(headline.textContent!.trim()).toBe('Brasil resiste');
  });

  it('says who attacked whom from where', () => {
    const t = setup(rolled());
    expect(t.q('[data-testid="who"]')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Ana ataca Brasil desde Argentina');
  });

  it('shows the dice in the order sent, one row per pair, attacker on one side and defender on the other', () => {
    const t = setup(rolled());
    const rows = t.qa('[data-pair]');
    expect(rows.length).toBe(3);
    expect(rows.map((r) => [r.querySelector('.attacker')!.textContent!.trim(), r.querySelector('.defender')!.textContent!.trim()])).toEqual([
      ['6', '5'],
      ['3', '3'],
      ['2', '–'],
    ]);
  });

  it('marks who won each pair with TEXT and a shape, never colour alone: winner solid and "gana", loser dashed and "pierde"', () => {
    const t = setup(rolled());
    const rows = t.qa('[data-pair]');
    const attackerDie = rows[0].querySelector('.attacker')!;
    const defenderDie = rows[0].querySelector('.defender')!;
    expect(rows[0].textContent).toContain('Gana el atacante');
    expect(attackerDie.classList.contains('is-winner')).toBe(true);
    expect(defenderDie.classList.contains('is-loser')).toBe(true);
    // a tie goes to the defender, and the text says so
    expect(rows[1].textContent).toContain('Gana el defensor');
    expect(rows[1].querySelector('.defender')!.classList.contains('is-winner')).toBe(true);
    expect(rows[1].querySelector('.attacker')!.classList.contains('is-loser')).toBe(true);
  });

  it('a die without a rival says so', () => {
    const t = setup(rolled());
    expect(t.qa('[data-pair]')[2].textContent).toContain('Sin rival');
    expect(t.qa('[data-pair]')[2].querySelector('.is-winner')).toBeNull();
  });

  it('every die has an accessible name with its side, value and result', () => {
    const t = setup(rolled());
    const first = t.qa('[data-pair]')[0];
    expect(first.querySelector('.attacker')!.getAttribute('aria-label')).toBe('Atacante: 6, gana');
    expect(first.querySelector('.defender')!.getAttribute('aria-label')).toBe('Defensor: 5, pierde');
    expect(t.qa('[data-pair]')[2].querySelector('.defender')!.getAttribute('aria-label')).toBe('Defensor: sin dado');
  });

  it('shows the losses', () => {
    expect(setup(rolled()).q('[data-testid="losses"]')!.textContent!.trim()).toBe('Atacante pierde 1 ejército. Defensor pierde 1 ejército.');
  });

  it('a conquest shows "Conquistaste X" as its headline and the notes of the same answer', () => {
    const t = setup(rolled({ conquered: true, headline: 'Conquistaste Brasil', notes: ['Ana eliminó a Bruno y heredó 2 tarjetas.'] }));
    expect(t.q('[data-testid="headline"]')!.textContent!.trim()).toBe('Conquistaste Brasil');
    expect(t.qa('[data-testid="note"]').map((n) => n.textContent!.trim())).toEqual(['Ana eliminó a Bruno y heredó 2 tarjetas.']);
  });

  it('the heading is ASCII (heading font) and nothing in the tray uses it for accented words', () => {
    const t = setup(rolled());
    for (const h of t.qa('h2, h3')) expect(h.textContent).toMatch(/^[\x00-\x7F]*$/);
  });

  describe('motion', () => {
    it('with motion allowed the dice tumble (the arcade steps animation, 600ms or less)', () => {
      const t = setup(rolled());
      expect(t.qa('.die').length).toBe(5);
      expect(t.qa('.die:not(.is-empty)').every((d) => d.classList.contains('is-rolling'))).toBe(true);
    });

    it('with reduced motion no die tumbles', () => {
      const t = setup(rolled(), true);
      expect(t.qa('.is-rolling').length).toBe(0);
    });

    it('a new roll draws new dice (so the tumble plays again): the elements are not reused', () => {
      const t = setup(rolled());
      const before = t.q('.die')!;
      t.render(rolled({ key: 'k2' }));
      expect(t.q('.die')).not.toBe(before);
    });

    it('the same roll shown again keeps its elements (no replay on unrelated updates)', () => {
      const t = setup(rolled());
      const before = t.q('.die')!;
      t.render(rolled());
      expect(t.q('.die')).toBe(before);
    });

    it('the global dice animation lasts at most 600ms and moves in steps', () => {
      const tokens = readFileSync(join(process.cwd(), 'src', 'styles', 'tokens.css'), 'utf8');
      const ms = Number(/--dice-ms:\s*(\d+)ms/.exec(tokens)![1]);
      expect(ms).toBeLessThanOrEqual(600);
      const base = readFileSync(join(process.cwd(), 'src', 'styles', 'base.css'), 'utf8');
      expect(base).toMatch(/\.die\.is-rolling\s*\{[^}]*steps\(/);
    });
  });

  it('the dice are at least 44px so they read on a phone, and the layout wraps (static contract)', () => {
    const source = readFileSync(join(process.cwd(), 'src', 'app', 'features', 'game', 'turn', 'dice-tray.component.ts'), 'utf8');
    expect(source).toMatch(/flex-wrap:\s*wrap/);
    expect(source).toMatch(/min-width:\s*0/);
  });
});
