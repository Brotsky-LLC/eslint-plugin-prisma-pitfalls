import { describe, expect, test } from "bun:test";
import { Linter } from "eslint";

import orderByRules from "../rules/order-by.mjs";

// NOTE: ESLint's `RuleTester` calls `describe()` from inside its own `run()`,
// which Bun rejects when `run()` is itself invoked inside a `test()` body.
// Driving `Linter` directly keeps this suite independent of that
// harness quirk.
const linter = new Linter();

const RULE = "prisma-pitfalls/no-multi-key-order-by-object";

const config = {
  plugins: { "prisma-pitfalls": orderByRules },
  rules: { [RULE]: "error" as const },
  languageOptions: {
    ecmaVersion: 2022 as const,
    sourceType: "module" as const,
  },
};

const lint = (code: string) => linter.verify(code, config);
const fix = (code: string) => linter.verifyAndFix(code, config).output;

describe("prisma-pitfalls/no-multi-key-order-by-object", () => {
  test("accepts the array form, which preserves sort priority", () => {
    expect(
      lint(
        `const v = { orderBy: [{ name: SortOrder.Asc }, { id: SortOrder.Asc }] };`
      )
    ).toEqual([]);
  });

  test("accepts a single-key object, which is unambiguous", () => {
    expect(lint(`const v = { orderBy: { name: SortOrder.Asc } };`)).toEqual([]);
  });

  test("ignores Prisma's own orderBy, a different and correctly-ordered API", () => {
    // Prisma takes string literals rather than the generated SortOrder enum.
    expect(lint(`const v = { orderBy: { name: "asc", id: "asc" } };`)).toEqual(
      []
    );
  });

  test("ignores an object with a spread, whose key set is not statically known", () => {
    expect(
      lint(`const v = { orderBy: { ...base, name: SortOrder.Asc } };`)
    ).toEqual([]);
  });

  test("flags a two-key object", () => {
    const messages = lint(
      `const v = { orderBy: { name: SortOrder.Asc, id: SortOrder.Asc } };`
    );

    expect(messages).toHaveLength(1);
    expect(messages[0].ruleId).toBe(RULE);
  });

  test("autofixes a two-key object to the array form, keeping written order", () => {
    expect(
      fix(`const v = { orderBy: { name: SortOrder.Asc, id: SortOrder.Asc } };`)
    ).toBe(
      `const v = { orderBy: [{ name: SortOrder.Asc }, { id: SortOrder.Asc }] };`
    );
  });

  test("autofixes a three-key object, keeping written order", () => {
    expect(
      fix(
        `const v = { orderBy: { lastName: SortOrder.Asc, firstName: SortOrder.Asc, id: SortOrder.Asc } };`
      )
    ).toBe(
      `const v = { orderBy: [{ lastName: SortOrder.Asc }, { firstName: SortOrder.Asc }, { id: SortOrder.Asc }] };`
    );
  });

  test("flags a conditional sort direction, which is still a SortOrder value", () => {
    expect(
      lint(
        `const v = { orderBy: { name: asc ? SortOrder.Asc : SortOrder.Desc, id: SortOrder.Asc } };`
      )
    ).toHaveLength(1);
  });

  test("flags a hoisted orderBy constant, not just an inline orderBy: key", () => {
    // The migration's first pass only rewrote inline `orderBy: { … }`, so 12
    // constants like this one shipped unmigrated and broke CI. An object whose
    // every value is a SortOrder member can only be an orderBy, wherever it is
    // written.
    const messages = lint(
      `const SITE_BAN_ORDER_BY = { bannedAt: SortOrder.Desc, id: SortOrder.Desc };`
    );

    expect(messages).toHaveLength(1);
    expect(messages[0].ruleId).toBe(RULE);
  });

  test("autofixes a hoisted constant to the array form", () => {
    expect(
      fix(
        `const SITE_BAN_ORDER_BY = { bannedAt: SortOrder.Desc, id: SortOrder.Desc };`
      )
    ).toBe(
      `const SITE_BAN_ORDER_BY = [{ bannedAt: SortOrder.Desc }, { id: SortOrder.Desc }];`
    );
  });

  test("reports a hoisted constant exactly once, not twice", () => {
    // Both the ObjectExpression and the Property visitor can see the same node
    // when a constant is inlined at the call site; the report must not double up.
    expect(
      lint(`const v = { orderBy: { name: SortOrder.Asc, id: SortOrder.Asc } };`)
    ).toHaveLength(1);
  });

  test("leaves a single-key hoisted constant alone", () => {
    expect(lint(`const ORDER_BY = { name: SortOrder.Asc };`)).toEqual([]);
  });

  test("still reports, but does not autofix, an object carrying comments", () => {
    // `getText(property)` drops comments between properties, so autofixing here
    // would silently delete them. Report only, and leave the edit to a human.
    const code = `const v = { orderBy: {
      // sort by name first
      name: SortOrder.Asc,
      id: SortOrder.Asc,
    } };`;

    expect(lint(code)).toHaveLength(1);
    expect(fix(code)).toBe(code);
    expect(fix(code)).toContain("// sort by name first");
  });
});
