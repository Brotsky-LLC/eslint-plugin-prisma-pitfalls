import { describe, expect, test } from "bun:test";
import { Linter } from "eslint";

import voidAdvisoryLockQueryRawRules from "../rules/void-advisory-lock-query-raw.mjs";

// Driving `Linter` directly rather than `RuleTester`, which calls `describe()`
// from inside `run()` and Bun rejects that inside a `test()` body.
const linter = new Linter();

const RULE = "prisma-pitfalls/no-void-advisory-lock-query-raw";

const config = {
  plugins: { "prisma-pitfalls": voidAdvisoryLockQueryRawRules },
  rules: { [RULE]: "error" as const },
  languageOptions: {
    ecmaVersion: 2022 as const,
    sourceType: "module" as const,
  },
};

const lint = (code: string) => linter.verify(code, config);

describe("prisma-pitfalls/no-void-advisory-lock-query-raw", () => {
  test("flags a bare pg_advisory_xact_lock selected with $queryRaw", () => {
    const messages = lint(
      "await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;"
    );

    expect(messages).toHaveLength(1);
    expect(messages[0].ruleId).toBe(RULE);
    expect(messages[0].message).toContain("$executeRaw");
  });

  test("flags the multi-line and nested-interpolation forms", () => {
    expect(
      lint(
        "await tx.$queryRaw`\n  SELECT pg_advisory_xact_lock(hashtext(${`a:${b}`}))\n`;"
      )
    ).toHaveLength(1);
    expect(
      lint(
        "await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey(\n a,\n b\n)}))`;"
      )
    ).toHaveLength(1);
  });

  test("flags pg_advisory_lock, the _shared variants, and an alias without a cast", () => {
    expect(
      lint("await db.$queryRaw`SELECT pg_advisory_lock(${k})`;")
    ).toHaveLength(1);
    expect(
      lint("await db.$queryRaw`SELECT pg_advisory_xact_lock_shared(${k})`;")
    ).toHaveLength(1);
    expect(
      lint("await db.$queryRaw`SELECT pg_advisory_xact_lock(${k}) AS locked`;")
    ).toHaveLength(1);
  });

  test("flags the namedSql, Prisma.sql and $queryRawUnsafe forms", () => {
    expect(
      lint(
        'await tx.$queryRaw(namedSql("lock")`SELECT pg_advisory_xact_lock(hashtext(${k}))`);'
      )
    ).toHaveLength(1);
    expect(
      lint(
        "await tx.$queryRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${k}))`);"
      )
    ).toHaveLength(1);
    expect(
      lint(
        'await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock(hashtext($1))", k);'
      )
    ).toHaveLength(1);
    expect(
      lint(
        'await tx.$queryRawUnsafe(namedRawSqlText("lock", "SELECT pg_advisory_xact_lock(1)"));'
      )
    ).toHaveLength(1);
  });

  test("accepts $executeRaw, which reads no result columns", () => {
    expect(
      lint(
        "await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;"
      )
    ).toEqual([]);
  });

  test("accepts a ::text cast after the call", () => {
    expect(
      lint(
        "await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text`;"
      )
    ).toEqual([]);
    expect(
      lint(
        "await tx.$queryRaw`\n  SELECT pg_advisory_xact_lock(hashtext(${key})) :: text\n`;"
      )
    ).toEqual([]);
  });

  test("accepts the lock used as a FROM source", () => {
    expect(
      lint(
        "await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(${LOCK})`;"
      )
    ).toEqual([]);
    expect(
      lint(
        'await tx.$queryRaw`SELECT 1::integer AS "locked"\n FROM pg_advisory_xact_lock(\n hashtextextended(${k}, 0)\n )`;'
      )
    ).toEqual([]);
  });

  test("accepts boolean-returning try-lock and unlock calls", () => {
    expect(
      lint("await db.$queryRaw`SELECT pg_try_advisory_lock(${k})`;")
    ).toEqual([]);
    expect(
      lint(
        "await db.$queryRaw`SELECT pg_try_advisory_xact_lock(hashtext(${k})) AS available`;"
      )
    ).toEqual([]);
    expect(
      lint("await db.$queryRaw`SELECT pg_advisory_unlock(${k})`;")
    ).toEqual([]);
  });
});
