# ESLint plugin for Prisma and GraphQL pitfalls

`@brotskyllc/eslint-plugin-prisma-pitfalls` catches three Prisma and GraphQL mistakes in JavaScript and TypeScript before they reach production: soft-delete relation filters, void-returning PostgreSQL advisory locks, and ambiguous multi-field sort objects.

[npm package](https://www.npmjs.com/package/@brotskyllc/eslint-plugin-prisma-pitfalls) · [License](./LICENSE)

<p>
  <a href="https://www.prlane.com/"><img src="https://www.prlane.com/brand/prlane/prlane-symbol-dark.png" alt="" height="24" align="absmiddle"> Proudly uses PRLane</a>
  &nbsp;·&nbsp;
  <a href="https://www.brotskydesigns.com/"><img src="https://www.brotskydesigns.com/apple-touch-icon.png" alt="" height="24" align="absmiddle"> By Brotsky, LLC</a>
</p>

| Rule | Catches |
| --- | --- |
| `prisma-pitfalls/no-is-null-relation-filter` | `rel: { is: null }` / `rel: { isNot: null }` on a client wrapped in `prisma-extension-soft-delete`. The extension merges `deletedAt: null` into the filter and Prisma rejects the query with `Unknown argument deletedAt`. Write `rel: null` or `NOT: { rel: null }`. |
| `prisma-pitfalls/no-void-advisory-lock-query-raw` | `` $queryRaw`SELECT pg_advisory_xact_lock(...)` ``. The lock functions return `void`, which `@prisma/adapter-pg` cannot map, so the call throws `UnsupportedNativeDataType`. Use `$executeRaw`, add `::text`, or select `FROM pg_advisory_xact_lock(...)`. |
| `prisma-pitfalls/no-multi-key-order-by-object` | `orderBy: { name: Asc, id: Asc }` in GraphQL variables. GraphQL coerces input objects in schema field order, so `id` wins. Use the array form, `[{ name: Asc }, { id: Asc }]`. |

## Used by

<p>
  <a href="https://www.myguardforce.com/"><picture><source media="(prefers-color-scheme: dark)" srcset="https://www.myguardforce.com/myguardforce-logo-dark.svg"><img src="https://www.myguardforce.com/myguardforce-logo.png" alt="" height="24" align="absmiddle"></picture> MyGuardForce</a>
</p>

MyGuardForce’s CI runs the original versions of these lint rules.

## Install

```bash
npm install --save-dev @brotskyllc/eslint-plugin-prisma-pitfalls
```

```js
// eslint.config.mjs
import prismaPitfalls from "@brotskyllc/eslint-plugin-prisma-pitfalls";

export default [
  prismaPitfalls.configs.recommended,
];
```

Requires ESLint 9 or later (flat config).

### Escape hatch

If a query really runs on a client without the soft-delete extension, mark
the line with a reason:

```ts
// is-null-filter-exception: runs on the unextended client
const where = { template: { is: null } };
```

## Tests

```bash
bun install
bun test
```

## Frequently asked questions

### Which rule catches PostgreSQL advisory locks that Prisma cannot deserialize?

`prisma-pitfalls/no-void-advisory-lock-query-raw` detects advisory-lock functions used as the result of a raw Prisma query. See the rule table for supported rewrites.

## License

MIT © Brotsky, LLC
