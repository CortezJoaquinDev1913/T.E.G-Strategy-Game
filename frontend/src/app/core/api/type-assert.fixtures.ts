// Compile-time assertions for the API contract specs (test helper only: excluded from the app compilation like every *.fixtures.ts).
// `vitest`'s expectTypeOf is fine for small types, but its deep comparison misreports big discriminated unions nested in objects
// (arrays of the 16 events), so the contract specs use the compiler's own identity check instead.

/** True only when A and B are the SAME type (not merely assignable to each other): the check TypeScript itself uses for identity. */
export type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/**
 * `expectEqual<A, B>()` compiles only when A and B are the same type; a mismatch is a build error that names this call.
 * It does nothing at run time.
 */
export function expectEqual<A, B>(..._proof: Equal<A, B> extends true ? [] : [error: 'The two types are NOT the same type']): void {
  // compile-time only
}

/** `expectNotEqual<A, B>()` compiles only when A and B differ (used to prove a check can fail). */
export function expectNotEqual<A, B>(..._proof: Equal<A, B> extends true ? [error: 'The two types are the same type'] : []): void {
  // compile-time only
}

/** The facade is deeply `readonly` (the app never mutates API data) and the generated types are mutable: compare modulo readonly. */
export type DeepMutable<T> = T extends readonly (infer U)[] ? DeepMutable<U>[] : T extends object ? { -readonly [K in keyof T]: DeepMutable<T[K]> } : T;
