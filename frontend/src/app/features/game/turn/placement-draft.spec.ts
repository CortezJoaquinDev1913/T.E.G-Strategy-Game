import type { PlacementPoolView } from '../../../core/api/api-types';
import { EMPTY_DRAFT, Draft, addArmy, allocate, canAdd, draftTotal, placementsOf, removeArmy, whyNot } from './placement-draft';

const free = (armies: number, ids: string[]): PlacementPoolView => ({ continentId: null, armies, territoryIds: ids });
const bonus = (continentId: string, armies: number, ids: string[]): PlacementPoolView => ({ continentId, armies, territoryIds: ids });

const INITIAL = [free(5, ['a', 'b', 'c'])];
/** 3 free armies over a b c d, plus 4 that only go to c and d (Asia). */
const WITH_ASIA = [free(3, ['a', 'b', 'c', 'd']), bonus('asia', 4, ['c', 'd'])];

const build = (pools: readonly PlacementPoolView[], clicks: string[]): Draft => clicks.reduce((draft, id) => addArmy(pools, draft, id), EMPTY_DRAFT);

describe('placement drafts', () => {
  describe('adding and removing armies', () => {
    it('starts empty', () => {
      expect(EMPTY_DRAFT).toEqual({});
      expect(draftTotal(EMPTY_DRAFT)).toBe(0);
      expect(placementsOf(EMPTY_DRAFT)).toEqual([]);
    });

    it('a click adds ONE army to the territory and never mutates the previous draft', () => {
      const one = addArmy(INITIAL, EMPTY_DRAFT, 'a');
      const two = addArmy(INITIAL, one, 'a');
      expect(one).toEqual({ a: 1 });
      expect(two).toEqual({ a: 2 });
      expect(EMPTY_DRAFT).toEqual({});
      expect(one).toEqual({ a: 1 });
    });

    it('refuses a territory that is in no pool, returning the very same draft', () => {
      const draft = build(INITIAL, ['a']);
      expect(canAdd(INITIAL, draft, 'zzz')).toBe(false);
      expect(addArmy(INITIAL, draft, 'zzz')).toBe(draft);
    });

    it('accepts armies until the pool is spent, then refuses (the pool is exact)', () => {
      const full = build(INITIAL, ['a', 'a', 'b', 'c', 'c']);
      expect(draftTotal(full)).toBe(5);
      expect(canAdd(INITIAL, full, 'a')).toBe(false);
      expect(addArmy(INITIAL, full, 'a')).toBe(full);
    });

    it('removing takes one army away and drops the entry at zero', () => {
      const draft = build(INITIAL, ['a', 'a', 'b']);
      expect(removeArmy(draft, 'a')).toEqual({ a: 1, b: 1 });
      expect(removeArmy(removeArmy(draft, 'b'), 'b')).toEqual({ a: 2 });
      expect(Object.keys(removeArmy(draft, 'b'))).toEqual(['a']);
      expect(draft).toEqual({ a: 2, b: 1 });
    });

    it('removing from a territory that has none is a no-op (same draft)', () => {
      const draft = build(INITIAL, ['a']);
      expect(removeArmy(draft, 'b')).toBe(draft);
    });

    it('the placements keep the order of the territories and only list positive amounts', () => {
      const draft = build(INITIAL, ['b', 'a', 'b', 'c']);
      expect(placementsOf(draft)).toEqual([
        { territoryId: 'b', armies: 2 },
        { territoryId: 'a', armies: 1 },
        { territoryId: 'c', armies: 1 },
      ]);
      expect(placementsOf({ a: 0, b: 2 })).toEqual([{ territoryId: 'b', armies: 2 }]);
    });
  });

  describe('continent pools (the continent armies are used first, and only go to that continent)', () => {
    it('a continent territory consumes the continent pool first, the free pool is untouched', () => {
      const draft = build(WITH_ASIA, ['c', 'c']);
      const result = allocate(WITH_ASIA, draft);
      expect(result.valid).toBe(true);
      expect(result.pools).toEqual([
        { continentId: null, armies: 3, used: 0, left: 3 },
        { continentId: 'asia', armies: 4, used: 2, left: 2 },
      ]);
      expect(result.left).toBe(5);
    });

    it('once the continent pool is spent, more armies on that continent come from the free pool', () => {
      const draft = build(WITH_ASIA, ['c', 'c', 'c', 'c', 'd']);
      const result = allocate(WITH_ASIA, draft);
      expect(result.valid).toBe(true);
      expect(result.pools.map((p) => [p.continentId, p.used, p.left])).toEqual([
        [null, 1, 2],
        ['asia', 4, 0],
      ]);
    });

    it('a non-continent territory only uses the free pool: when it is spent it is refused even if continent armies remain', () => {
      const draft = build(WITH_ASIA, ['a', 'a', 'b']);
      expect(draftTotal(draft)).toBe(3);
      expect(canAdd(WITH_ASIA, draft, 'a')).toBe(false);
      expect(whyNot(WITH_ASIA, draft, 'a')).toBe('continent-only');
      expect(canAdd(WITH_ASIA, draft, 'c')).toBe(true);
    });

    it('everything can be placed in the end: 3 free + 4 continent = 7', () => {
      const draft = build(WITH_ASIA, ['a', 'a', 'a', 'c', 'c', 'd', 'd']);
      const result = allocate(WITH_ASIA, draft);
      expect(result.valid).toBe(true);
      expect(result.left).toBe(0);
      expect(canAdd(WITH_ASIA, draft, 'c')).toBe(false);
      expect(whyNot(WITH_ASIA, draft, 'c')).toBe('none-left');
    });

    it('the order of the clicks does not matter', () => {
      const one = build(WITH_ASIA, ['a', 'a', 'a', 'c', 'c', 'd', 'd']);
      const two = build(WITH_ASIA, ['c', 'd', 'c', 'd', 'a', 'a', 'a']);
      expect(allocate(WITH_ASIA, one).pools).toEqual(allocate(WITH_ASIA, two).pools);
    });

    it('with no free pool left in the descriptor only the continent territories are allowed', () => {
      const onlyAsia = [bonus('asia', 2, ['c', 'd'])];
      expect(canAdd(onlyAsia, EMPTY_DRAFT, 'c')).toBe(true);
      expect(canAdd(onlyAsia, EMPTY_DRAFT, 'a')).toBe(false);
      expect(whyNot(onlyAsia, EMPTY_DRAFT, 'a')).toBe('not-here');
    });

    it('rows say where each army of a territory comes from (continent first, the rest free)', () => {
      const draft = build(WITH_ASIA, ['c', 'c', 'c', 'c', 'c', 'a']);
      const rows = allocate(WITH_ASIA, draft).rows;
      expect(rows).toEqual([
        {
          territoryId: 'c',
          armies: 5,
          parts: [
            { continentId: 'asia', armies: 4 },
            { continentId: null, armies: 1 },
          ],
        },
        { territoryId: 'a', armies: 1, parts: [{ continentId: null, armies: 1 }] },
      ]);
    });

    it('two continent territories share the continent pool in draft order', () => {
      const draft = build(WITH_ASIA, ['d', 'd', 'd', 'c', 'c']);
      const rows = allocate(WITH_ASIA, draft).rows;
      expect(rows[0].parts).toEqual([
        { continentId: 'asia', armies: 3 },
      ]);
      expect(rows[1].parts).toEqual([
        { continentId: 'asia', armies: 1 },
        { continentId: null, armies: 1 },
      ]);
    });
  });

  describe('allocate on drafts that cannot be sent', () => {
    it('is valid when empty and reports the whole pool as left', () => {
      const result = allocate(INITIAL, EMPTY_DRAFT);
      expect(result).toMatchObject({ valid: true, total: 0, poolTotal: 5, left: 5 });
    });

    it('more armies than the pool: invalid', () => {
      expect(allocate(INITIAL, { a: 6 }).valid).toBe(false);
    });

    it('a territory outside every pool: invalid', () => {
      expect(allocate(INITIAL, { zzz: 1 }).valid).toBe(false);
    });

    it('continent armies on the free pool beyond what it holds: invalid', () => {
      expect(allocate(WITH_ASIA, { a: 4 }).valid).toBe(false);
    });

    it('non-positive or fractional amounts: invalid', () => {
      expect(allocate(INITIAL, { a: -1 }).valid).toBe(false);
      expect(allocate(INITIAL, { a: 1.5 }).valid).toBe(false);
      expect(allocate(INITIAL, { a: 0 }).valid).toBe(false);
    });

    it('no pools at all: nothing can be added', () => {
      expect(canAdd([], EMPTY_DRAFT, 'a')).toBe(false);
      expect(whyNot([], EMPTY_DRAFT, 'a')).toBe('not-here');
      expect(allocate([], EMPTY_DRAFT)).toMatchObject({ valid: true, poolTotal: 0, left: 0 });
    });
  });

  describe('whyNot', () => {
    it('is null when the army can be added', () => {
      expect(whyNot(INITIAL, EMPTY_DRAFT, 'a')).toBeNull();
    });

    it('not-here for a territory that is in no pool', () => {
      expect(whyNot(INITIAL, EMPTY_DRAFT, 'zzz')).toBe('not-here');
    });

    it('none-left when the pool is spent', () => {
      expect(whyNot(INITIAL, build(INITIAL, ['a', 'a', 'a', 'a', 'a']), 'b')).toBe('none-left');
    });
  });
});
