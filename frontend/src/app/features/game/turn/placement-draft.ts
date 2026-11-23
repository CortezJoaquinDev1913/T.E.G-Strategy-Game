import type { Placement, PlacementPoolView } from '../../../core/api/api-types';

/**
 * The armies the player has put on the board but not sent yet (territory id -> armies). Immutable: every operation returns a new
 * draft (or the SAME one when nothing changes). It lives in the turn controller, never in the store and never persisted.
 */
export type Draft = Readonly<Record<string, number>>;

export const EMPTY_DRAFT: Draft = {};

/** Where one territory of the draft takes its armies from: a continent pool (`continentId`) or the free pool (`null`). */
export interface RowPart {
  readonly continentId: string | null;
  readonly armies: number;
}

export interface DraftRow {
  readonly territoryId: string;
  readonly armies: number;
  readonly parts: readonly RowPart[];
}

export interface PoolLeft {
  readonly continentId: string | null;
  readonly armies: number;
  readonly used: number;
  readonly left: number;
}

export interface Allocation {
  /** Would the engine accept this draft as (part of) a placement? */
  readonly valid: boolean;
  readonly total: number;
  readonly poolTotal: number;
  /** Armies still to place (poolTotal - total); only meaningful when `valid`. */
  readonly left: number;
  readonly pools: readonly PoolLeft[];
  readonly rows: readonly DraftRow[];
}

/** Why an army cannot be added to a territory (null: it can). */
export type Refusal = 'not-here' | 'none-left' | 'continent-only';

/**
 * How the engine spends a placement (Reinforce.Spend): armies put on a continent that has a bonus use that bonus FIRST (it is the
 * more restricted kind), whatever remains must come from the free pool, which can go anywhere offered. The pools come from the
 * legal-moves descriptor: this module only mirrors that accounting to show what is left; the engine still has the last word.
 */
export function allocate(pools: readonly PlacementPoolView[], draft: Draft): Allocation {
  const entries = Object.entries(draft);
  const total = entries.reduce((sum, [, armies]) => sum + armies, 0);
  const poolTotal = pools.reduce((sum, pool) => sum + pool.armies, 0);
  const continentPools = pools.filter((pool) => pool.continentId !== null);
  const freeArmies = pools.filter((pool) => pool.continentId === null).reduce((sum, pool) => sum + pool.armies, 0);

  const amountsOk = entries.every(([, armies]) => Number.isInteger(armies) && armies > 0);
  const territoriesOk = entries.every(([id]) => pools.some((pool) => pool.territoryIds.includes(id)));

  const used = new Map<PlacementPoolView, number>();
  for (const pool of continentPools) {
    const placedThere = entries.filter(([id]) => pool.territoryIds.includes(id)).reduce((sum, [, armies]) => sum + armies, 0);
    used.set(pool, Math.min(placedThere, pool.armies));
  }
  const fromContinents = [...used.values()].reduce((sum, n) => sum + n, 0);
  const fromFree = total - fromContinents;

  const valid = amountsOk && territoriesOk && total <= poolTotal && fromFree <= freeArmies;

  const poolsLeft: PoolLeft[] = pools.map((pool) => {
    const spent = pool.continentId === null ? fromFree : (used.get(pool) ?? 0);
    return { continentId: pool.continentId, armies: pool.armies, used: spent, left: pool.armies - spent };
  });

  // Row by row, in draft order: each territory of a continent drinks from that continent's bonus first.
  const bonusLeft = new Map(continentPools.map((pool) => [pool, pool.armies]));
  const rows: DraftRow[] = entries.map(([territoryId, armies]) => {
    const pool = continentPools.find((p) => p.territoryIds.includes(territoryId));
    const parts: RowPart[] = [];
    let rest = armies;
    if (pool) {
      const fromBonus = Math.min(rest, bonusLeft.get(pool) ?? 0);
      bonusLeft.set(pool, (bonusLeft.get(pool) ?? 0) - fromBonus);
      if (fromBonus > 0) parts.push({ continentId: pool.continentId, armies: fromBonus });
      rest -= fromBonus;
    }
    if (rest > 0) parts.push({ continentId: null, armies: rest });
    return { territoryId, armies, parts };
  });

  return { valid, total, poolTotal, left: poolTotal - total, pools: poolsLeft, rows };
}

export function draftTotal(draft: Draft): number {
  return Object.values(draft).reduce((sum, armies) => sum + armies, 0);
}

const isInSomePool = (pools: readonly PlacementPoolView[], id: string): boolean => pools.some((pool) => pool.territoryIds.includes(id));

function plusOne(draft: Draft, id: string): Draft {
  return { ...draft, [id]: (draft[id] ?? 0) + 1 };
}

export function canAdd(pools: readonly PlacementPoolView[], draft: Draft, id: string): boolean {
  return isInSomePool(pools, id) && allocate(pools, plusOne(draft, id)).valid;
}

/** One more army on the territory, or the very same draft when it is not allowed. */
export function addArmy(pools: readonly PlacementPoolView[], draft: Draft, id: string): Draft {
  return canAdd(pools, draft, id) ? plusOne(draft, id) : draft;
}

/** One army less on the territory (the entry disappears at zero); the very same draft when it has none. */
export function removeArmy(draft: Draft, id: string): Draft {
  const current = draft[id] ?? 0;
  if (current <= 0) return draft;
  // Rebuilt entry by entry so that the territories keep the order the player first touched them in.
  return Object.fromEntries(
    Object.entries(draft).flatMap(([key, armies]): [string, number][] => (key !== id ? [[key, armies]] : armies > 1 ? [[key, armies - 1]] : [])),
  );
}

/** The placements to send: one entry per territory, in the order the player first touched them. */
export function placementsOf(draft: Draft): Placement[] {
  return Object.entries(draft)
    .filter(([, armies]) => armies > 0)
    .map(([territoryId, armies]) => ({ territoryId, armies }));
}

/** The reason an army cannot go on this territory now; null when it can. */
export function whyNot(pools: readonly PlacementPoolView[], draft: Draft, id: string): Refusal | null {
  if (!isInSomePool(pools, id)) return 'not-here';
  if (canAdd(pools, draft, id)) return null;
  const now = allocate(pools, draft);
  const onlyContinentsLeft = now.pools.some((pool) => pool.continentId !== null && pool.left > 0);
  return onlyContinentsLeft ? 'continent-only' : 'none-left';
}
