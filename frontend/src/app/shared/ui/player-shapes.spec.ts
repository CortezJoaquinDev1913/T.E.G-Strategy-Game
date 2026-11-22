import { PLAYER_COLORS, PLAYER_VISUALS, playerAriaLabel } from './player-shapes';

// The backend enum PlayerColor, exactly as the API sends it (see apply-progress-batch12a).
const BACKEND_COLORS = ['Azul', 'Rojo', 'Negro', 'Amarillo', 'Verde', 'Magenta'];

describe('player shapes (spec T3: shape + pattern + label, not colour alone)', () => {
  it('covers exactly the six colours of the backend enum', () => {
    expect([...PLAYER_COLORS].sort()).toEqual([...BACKEND_COLORS].sort());
    expect(Object.keys(PLAYER_VISUALS).sort()).toEqual([...BACKEND_COLORS].sort());
  });

  it('the six shape ids are pairwise distinct', () => {
    const ids = PLAYER_COLORS.map((c) => PLAYER_VISUALS[c].shape.id);
    expect(new Set(ids).size).toBe(6);
  });

  it('the six pattern ids are pairwise distinct', () => {
    const ids = PLAYER_COLORS.map((c) => PLAYER_VISUALS[c].pattern.id);
    expect(new Set(ids).size).toBe(6);
  });

  it('the six geometries (not only their names) are pairwise distinct', () => {
    const geometry = PLAYER_COLORS.map((c) => {
      const s = PLAYER_VISUALS[c].shape;
      return s.kind === 'circle' ? `circle:${s.radius}` : `polygon:${s.points}`;
    });
    expect(new Set(geometry).size).toBe(6);
  });

  it('each colour maps to the css token name used by tokens.css', () => {
    expect(PLAYER_VISUALS.Azul.token).toBe('azul');
    expect(PLAYER_VISUALS.Magenta.token).toBe('magenta');
  });

  it('accessible name is in Spanish and carries name, colour and state', () => {
    expect(playerAriaLabel('Ana', 'Azul', 'normal')).toBe('Jugador Ana, color azul');
    expect(playerAriaLabel('Ana', 'Azul', 'active')).toBe('Jugador Ana, color azul, turno actual');
    expect(playerAriaLabel('Ana', 'Azul', 'eliminated')).toBe('Jugador Ana, color azul, eliminado');
  });
});
