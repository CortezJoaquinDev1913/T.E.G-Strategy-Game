import type { ObjectiveView } from '../../core/api/api-types';
import { COLOR_NAMES, commonObjectiveTarget, objectiveText, phaseLabel, symbolLabel, winnerSentence, winReasonLabel } from './game-labels';

const occupation = (number: number): ObjectiveView => ({ kind: 'Occupation', number, target: null });

describe('objectiveText (reglas.md section 8, short Spanish)', () => {
  it.each([
    [1, 'Conquistar África, 5 países de América del Norte y 4 de Europa.'],
    [2, 'Conquistar América del Sur, 7 países de Europa y 3 países limítrofes entre sí en cualquier lugar.'],
    [3, 'Conquistar Asia y 2 países de América del Sur.'],
    [4, 'Conquistar Europa, 4 países de Asia y 2 de América del Sur.'],
    [5, 'Conquistar América del Norte, 2 países de Oceanía y 4 de Asia.'],
    [6, 'Conquistar 2 países de Oceanía, 2 de África, 2 de América del Sur, 3 de Europa, 4 de América del Norte y 3 de Asia.'],
    [7, 'Conquistar Oceanía, América del Norte y 2 países de Europa.'],
    [8, 'Conquistar América del Sur, África y 4 países de Asia.'],
    [9, 'Conquistar Oceanía, África y 5 países de América del Norte.'],
  ])('occupation objective %i', (n, text) => {
    expect(objectiveText(occupation(n))).toBe(text);
  });

  it.each([
    [10, 'Azul', 'Destruir al ejército azul.'],
    [11, 'Rojo', 'Destruir al ejército rojo.'],
    [12, 'Negro', 'Destruir al ejército negro.'],
    [13, 'Amarillo', 'Destruir al ejército amarillo.'],
    [14, 'Verde', 'Destruir al ejército verde.'],
    [15, 'Magenta', 'Destruir al ejército magenta.'],
  ] as const)('destruction objective %i names the FINAL target colour (%s)', (n, color, text) => {
    expect(objectiveText({ kind: 'Destruction', number: n, target: color })).toBe(text);
  });

  it('a destruction objective whose target was re-assigned (e.g. to the player on the right) names that target, not the number\'s colour', () => {
    expect(objectiveText({ kind: 'Destruction', number: 10, target: 'Verde' })).toBe('Destruir al ejército verde.');
  });

  it('none (2 and 3 players): conquer all 50 countries', () => {
    expect(objectiveText({ kind: 'None', number: null, target: null })).toBe('Conquistar los 50 países.');
  });

  it('common (a destruction objective that fell back): occupy 30 countries', () => {
    expect(objectiveText({ kind: 'Common', number: null, target: null })).toBe('Ocupar 30 países.');
  });

  it('an unknown objective number still says something', () => {
    expect(objectiveText(occupation(99))).toBe('Objetivo secreto número 99.');
  });
});

describe('labels', () => {
  it('colour names are the lowercase Spanish names', () => {
    expect(COLOR_NAMES).toEqual({ Azul: 'azul', Rojo: 'rojo', Negro: 'negro', Amarillo: 'amarillo', Verde: 'verde', Magenta: 'magenta' });
  });

  it('phase names in Spanish', () => {
    expect(phaseLabel('InitialPlacement')).toBe('Colocación inicial');
    expect(phaseLabel('Reinforcement')).toBe('Refuerzo');
    expect(phaseLabel('Attack')).toBe('Ataque');
    expect(phaseLabel('Regroup')).toBe('Reagrupe');
    expect(phaseLabel('Card')).toBe('Tarjetas');
    expect(phaseLabel('Finished')).toBe('Terminada');
  });

  it('card symbols are words, never colour', () => {
    expect(symbolLabel('galeon')).toBe('Galeón');
    expect(symbolLabel('globo')).toBe('Globo');
    expect(symbolLabel('canon')).toBe('Cañón');
  });

  it('win reasons', () => {
    expect(winReasonLabel('Elimination')).toContain('elimin');
    expect(winReasonLabel('CommonObjective')).toContain('común');
    expect(winReasonLabel('SecretObjective')).toContain('secreto');
  });

  it('the common objective is 30 countries with 4 players and 50 with 2 or 3 (reglas section 8)', () => {
    expect(commonObjectiveTarget(4)).toBe(30);
    expect(commonObjectiveTarget(3)).toBe(50);
    expect(commonObjectiveTarget(2)).toBe(50);
  });

  it('what the winner did, as a predicate for the finished screen', () => {
    expect(winnerSentence('Elimination', 3)).toBe('eliminó a todos los rivales');
    expect(winnerSentence('CommonObjective', 4)).toBe('alcanzó el objetivo común de 30 países');
    expect(winnerSentence('CommonObjective', 2)).toBe('alcanzó el objetivo común de 50 países');
    expect(winnerSentence('SecretObjective', 4)).toBe('cumplió su objetivo secreto');
  });
});
