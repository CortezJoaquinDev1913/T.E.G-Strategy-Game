import { contrastRatio, parseHex, relativeLuminance } from './contrast';

describe('contrast (WCAG 2.x)', () => {
  it('parses #rgb and #rrggbb (case-insensitive)', () => {
    expect(parseHex('#fff')).toEqual([255, 255, 255]);
    expect(parseHex('#0B0d1A')).toEqual([11, 13, 26]);
  });

  it('rejects anything that is not a hex colour', () => {
    expect(() => parseHex('red')).toThrow();
    expect(() => parseHex('#12')).toThrow();
    expect(() => parseHex('var(--x)')).toThrow();
  });

  it('relative luminance: black 0, white 1', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 10);
  });

  it('black on white is 21:1 (order does not matter)', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 10);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 10);
  });

  it('the same colour is 1:1', () => {
    expect(contrastRatio('#3d8bff', '#3d8bff')).toBe(1);
  });

  it('known mid values: #777 on white is 4.48 and #767676 on white is 4.54', () => {
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  it('known mid value: pure red on white is 4.00', () => {
    expect(contrastRatio('#ff0000', '#ffffff')).toBeCloseTo(4.0, 2);
  });

  it('shorthand and long forms agree', () => {
    expect(contrastRatio('#fff', '#000')).toBeCloseTo(21, 10);
  });
});
