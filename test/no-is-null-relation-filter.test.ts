import { describe, expect, test } from "bun:test";
import { Linter } from "eslint";

import softDeleteNullRelationRules from "../rules/soft-delete-null-relation.mjs";

// NOTE: ESLint's `RuleTester` calls `describe()` from inside its own `run()`,
// which Bun rejects when `run()` is itself invoked inside a `test()` body.
// Driving `Linter` directly keeps this suite independent of that harness quirk.
const linter = new Linter();

const RULE = "prisma-pitfalls/no-is-null-relation-filter";

const config = {
  plugins: { "prisma-pitfalls": softDeleteNullRelationRules },
  rules: { [RULE]: "error" as const },
  languageOptions: {
    ecmaVersion: 2022 as const,
    sourceType: "module" as const,
  },
};

const lint = (code: string) => linter.verify(code, config);

describe("prisma-pitfalls/no-is-null-relation-filter", () => {
  test("accepts the `relation: null` shorthand", () => {
    expect(lint(`const where = { reversedBy: null };`)).toEqual([]);
  });

  test("accepts `NOT: { relation: null }` for a relation that must exist", () => {
    expect(
      lint(`const where = { NOT: { nispomClearedVisit: null } };`)
    ).toEqual([]);
  });

  test("accepts `is` / `isNot` holding a real filter, which the extension handles", () => {
    expect(
      lint(
        `const where = { template: { is: { id: "t1" } }, other: { isNot: { id: "t2" } } };`
      )
    ).toEqual([]);
  });

  test("accepts `is: undefined`, which Prisma drops", () => {
    expect(lint(`const where = { template: { is: undefined } };`)).toEqual([]);
  });

  test("flags `is: null` and points at the shorthand", () => {
    const messages = lint(`const where = { template: { is: null } };`);

    expect(messages).toHaveLength(1);
    expect(messages[0].ruleId).toBe(RULE);
    expect(messages[0].message).toContain("relation: null");
  });

  test("flags `isNot: null` and points at `NOT: { relation: null }`", () => {
    const messages = lint(`const where = { visit: { isNot: null } };`);

    expect(messages).toHaveLength(1);
    expect(messages[0].ruleId).toBe(RULE);
    expect(messages[0].message).toContain("NOT: { relation: null }");
  });

  test("flags a nested filter, however deep", () => {
    expect(
      lint(
        `const where = { training: { OR: [{ presentation: { is: null } }, { id: "x" }] } };`
      )
    ).toHaveLength(1);
  });

  test("flags a hoisted constant that is only later used as a where", () => {
    expect(
      lint(`export const PRESERVED = { OR: [{ visit: { isNot: null } }] };`)
    ).toHaveLength(1);
  });

  test("flags quoted keys", () => {
    expect(lint(`const where = { template: { "is": null } };`)).toHaveLength(1);
  });

  test("flags a parenthesised null", () => {
    expect(lint(`const where = { template: { is: (null) } };`)).toHaveLength(1);
  });

  test("flags computed keys whose name is known statically", () => {
    // Prisma receives the same `is: null`, so these must not slip past.
    expect(lint('const where = { template: { ["is"]: null } };')).toHaveLength(
      1
    );
    expect(lint("const where = { template: { [`is`]: null } };")).toHaveLength(
      1
    );
    expect(
      lint("const where = { template: { [`isNot`]: null } };")
    ).toHaveLength(1);
  });

  test("does not guess at a computed key it cannot resolve", () => {
    expect(
      lint(`const where = { template: { [\`\${name}\`]: null } };`)
    ).toEqual([]);
    expect(lint("const where = { template: { [name]: null } };")).toEqual([]);
  });

  test("flags a ternary branch that can yield null", () => {
    expect(
      lint(`const where = { template: { is: hasTemplate ? { id } : null } };`)
    ).toHaveLength(1);
    expect(
      lint(
        `const where = { template: { isNot: hasTemplate ? null : { id } } };`
      )
    ).toHaveLength(1);
  });

  test("flags a `??` or `||` fallback that can be null", () => {
    expect(
      lint(`const where = { template: { isNot: maybeFilter ?? null } };`)
    ).toHaveLength(1);
    expect(
      lint(`const where = { template: { is: maybeFilter || null } };`)
    ).toHaveLength(1);
  });

  test("accepts `??` and `||` whose fallback is a real filter, however the left side looks", () => {
    // A null left operand never comes back: `??` and `||` move on to the
    // fallback, so these always hand Prisma a non-null object.
    expect(
      lint(
        `const where = { template: { is: (present ? { id: "x" } : null) ?? { id: "fallback" } } };`
      )
    ).toEqual([]);
    expect(
      lint(
        `const where = { template: { isNot: (present ? { id: "x" } : null) || { id: "fallback" } } };`
      )
    ).toEqual([]);
    expect(
      lint(`const where = { template: { is: null ?? { id: "fallback" } } };`)
    ).toEqual([]);
  });

  test("flags `&&`, which hands back a null left operand", () => {
    expect(
      lint(`const where = { template: { is: null && { id: "x" } } };`)
    ).toHaveLength(1);
    expect(
      lint(`const where = { template: { is: hasTemplate && null } };`)
    ).toHaveLength(1);
  });

  test("does not guess at a value it cannot see", () => {
    // Only a runtime walk of the built `where` can catch this.
    expect(lint(`const where = { template: { is: maybeNull } };`)).toEqual([]);
  });

  test("reports each offending modifier separately", () => {
    expect(
      lint(`const where = { a: { is: null }, b: { isNot: null } };`)
    ).toHaveLength(2);
  });

  describe("the `is-null-filter-exception` allow-comment", () => {
    test("accepts a reasoned comment on the line above the modifier", () => {
      expect(
        lint(
          [
            "const where = {",
            "  template: {",
            "    // is-null-filter-exception: runs on the unextended client",
            "    is: null,",
            "  },",
            "};",
          ].join("\n")
        )
      ).toEqual([]);
    });

    test("accepts a reasoned comment on the line above the relation", () => {
      expect(
        lint(
          [
            "const where = {",
            "  // is-null-filter-exception: runs on the unextended client",
            "  template: { is: null },",
            "};",
          ].join("\n")
        )
      ).toEqual([]);
    });

    test("accepts a reasoned comment at the end of the same line", () => {
      expect(
        lint(
          `const where = { template: { is: null } }; // is-null-filter-exception: unextended client only`
        )
      ).toEqual([]);
      expect(
        lint(
          [
            "const where = {",
            "  template: { isNot: null }, // is-null-filter-exception: unextended client only",
            "};",
          ].join("\n")
        )
      ).toEqual([]);
    });

    test("accepts a reasoned block comment", () => {
      expect(
        lint(
          [
            "const where = {",
            "  /* is-null-filter-exception: unextended client only */",
            "  template: { is: null },",
            "};",
          ].join("\n")
        )
      ).toEqual([]);
    });

    test("rejects a marker with no reason and says why", () => {
      const messages = lint(
        [
          "const where = {",
          "  // is-null-filter-exception:",
          "  template: { is: null },",
          "};",
        ].join("\n")
      );

      expect(messages).toHaveLength(1);
      expect(messages[0].message).toContain("needs a reason");
    });

    test("does not let a comment cover a different relation further down", () => {
      const messages = lint(
        [
          "const where = {",
          "  // is-null-filter-exception: unextended client only",
          "  a: { is: null },",
          "  b: { is: null },",
          "};",
        ].join("\n")
      );

      expect(messages).toHaveLength(1);
      expect(messages[0].line).toBe(4);
    });

    test("ignores an unrelated comment", () => {
      expect(
        lint(
          [
            "const where = {",
            "  // the template is optional",
            "  template: { is: null },",
            "};",
          ].join("\n")
        )
      ).toHaveLength(1);
    });
  });
});
