// Vitest runs outside a React Server Components bundle, where the `server-only`
// package throws on import. Aliasing it to this empty module keeps the same
// guard in Next.js while letting the pure modules be unit-tested.
export {};
