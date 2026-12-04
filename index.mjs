import orderBy from "./rules/order-by.mjs";
import softDeleteNullRelation from "./rules/soft-delete-null-relation.mjs";
import voidAdvisoryLockQueryRaw from "./rules/void-advisory-lock-query-raw.mjs";

const rules = {
  ...softDeleteNullRelation.rules,
  ...voidAdvisoryLockQueryRaw.rules,
  ...orderBy.rules,
};

const plugin = {
  meta: { name: "eslint-plugin-prisma-pitfalls", version: "0.1.0" },
  rules,
  configs: {},
};

plugin.configs.recommended = {
  plugins: { "prisma-pitfalls": plugin },
  rules: {
    "prisma-pitfalls/no-is-null-relation-filter": "error",
    "prisma-pitfalls/no-void-advisory-lock-query-raw": "error",
    "prisma-pitfalls/no-multi-key-order-by-object": "error",
  },
};

export default plugin;
