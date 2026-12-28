import type { ObjectiveView } from '../../core/api/api-types';
import { closeReasonLabel, COLOR_NAMES, commonObjectiveTarget, formatPoints, objectiveText, phaseLabel, standingStatusLabel, symbolLabel, winReasonLabel } from './game-labels';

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

  it('how the game closed, for the announcement and the stats: one phrase per reason, and the score wins over the reason', () => {
    expect(closeReasonLabel('Elimination', false)).toBe('Último jugador en pie');
    expect(closeReasonLabel('CommonObjective', false)).toBe('Objetivo común cumplido');
    expect(closeReasonLabel('SecretObjective', false)).toBe('Misión cumplida');
    for (const reason of ['Elimination', 'CommonObjective', 'SecretObjective'] as const) {
      expect(closeReasonLabel(reason, true)).toBe('Mayor puntaje entre los candidatos');
    }
    expect(closeReasonLabel(null, false)).toBeNull();
    expect(closeReasonLabel(null, true)).toBe('Mayor puntaje entre los candidatos');
  });

  it('the status of a standing, in words', () => {
    expect(standingStatusLabel('Alive')).toBe('Vivo');
    expect(standingStatusLabel('Eliminated')).toBe('Eliminado');
    expect(standingStatusLabel('Winner')).toBe('Ganador');
  });

  it('points and weights: integers bare, halves with a comma', () => {
    expect(formatPoints(100)).toBe('100');
    expect(formatPoints(0)).toBe('0');
    expect(formatPoints(15.5)).toBe('15,5');
    expect(formatPoints(0.5)).toBe('0,5');
  });
});
