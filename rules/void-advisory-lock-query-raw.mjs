/** @typedef {import("eslint").Rule.RuleModule} RuleModule */

/**
 * Forbid `$queryRaw` on a bare `pg_advisory_xact_lock(...)`.
 *
 * `pg_advisory_lock`, `pg_advisory_xact_lock` and their `_shared` variants
 * return `void` (Postgres OID 2278). `$queryRaw` maps every result column's
 * type, and `@prisma/adapter-pg` has no mapping for `void`, so
 * `SELECT pg_advisory_xact_lock(...)` throws `UnsupportedNativeDataType` at
 * runtime. Unit tests mock `$queryRaw`, so they pass anyway, and the bug
 * ships.
 *
 * Any of these works:
 *   - `tx.$executeRaw`SELECT pg_advisory_xact_lock(...)`` (no result set read)
 *   - `tx.$queryRaw`SELECT pg_advisory_xact_lock(...)::text`` (cast the column)
 *   - `tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(...)``
 *
 * `pg_try_advisory_*` and `pg_advisory_unlock*` return boolean and are fine.
 *
 */

const VOID_LOCK_CALL = /\bpg_advisory_(?:xact_)?lock(?:_shared)?\s*\(/gi;

/** Index just past the `)` that closes the `(` at `openIndex`, or -1. */
const findClosingParen = (sql, openIndex) => {
  let depth = 0;
  for (let i = openIndex; i < sql.length; i++) {
    if (sql[i] === "(") depth++;
    else if (sql[i] === ")") {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
};

/**
 * True when the SQL selects a void advisory-lock call as a result column
 * without casting it: the call is not a `FROM` / `JOIN` source and its closing
 * paren is not followed by `::`.
 */
export const selectsUncastVoidAdvisoryLock = (sql) => {
  for (const match of sql.matchAll(VOID_LOCK_CALL)) {
    const before = sql.slice(0, match.index);
    if (/\b(?:FROM|JOIN|LATERAL)\s*$/i.test(before)) continue;
    const openIndex = match.index + match[0].length - 1;
    const end = findClosingParen(sql, openIndex);
    if (end === -1) return true;
    if (/^\s*::/.test(sql.slice(end))) continue;
    return true;
  }
  return false;
};

const templateText = (quasi) =>
  quasi.quasis
    .map((element) => element.value.cooked ?? element.value.raw)
    .join("$1");

const propertyName = (callee) => {
  if (callee?.type !== "MemberExpression") return null;
  if (!callee.computed && callee.property.type === "Identifier") {
    return callee.property.name;
  }
  if (callee.property.type === "Literal") return String(callee.property.value);
  return null;
};

/** SQL text of a string literal, untagged template, or `namedRawSqlText(name, sql)`. */
const unsafeSqlText = (node) => {
  if (!node) return null;
  if (node.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }
  if (node.type === "TemplateLiteral") return templateText(node);
  if (
    node.type === "CallExpression" &&
    node.callee.type === "Identifier" &&
    node.callee.name === "namedRawSqlText"
  ) {
    return unsafeSqlText(node.arguments[1]);
  }
  return null;
};

/** @type {RuleModule} */
const noVoidAdvisoryLockQueryRawRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Forbid $queryRaw on an uncast pg_advisory_xact_lock(...): it returns void, which the pg adapter cannot map.",
    },
    schema: [],
    messages: {
      voidLock:
        "`pg_advisory_xact_lock` / `pg_advisory_lock` return `void`, and `$queryRaw` throws `UnsupportedNativeDataType` on a void column under @prisma/adapter-pg (mocked tests hide it). Use `$executeRaw`, add `::text` after the call, or select it `FROM pg_advisory_xact_lock(...)`.",
    },
  },
  create(context) {
    const check = (node, sql) => {
      if (sql !== null && selectsUncastVoidAdvisoryLock(sql)) {
        context.report({ node, messageId: "voidLock" });
      }
    };

    return {
      // tx.$queryRaw`SELECT pg_advisory_xact_lock(...)`
      TaggedTemplateExpression(node) {
        if (propertyName(node.tag) === "$queryRaw") {
          check(node, templateText(node.quasi));
        }
      },
      // tx.$queryRaw(namedSql("x")`...`) / tx.$queryRaw(Prisma.sql`...`)
      // tx.$queryRawUnsafe("SELECT ...") / $queryRawUnsafe(namedRawSqlText(n, sql))
      CallExpression(node) {
        const name = propertyName(node.callee);
        const [first] = node.arguments;
        if (
          name === "$queryRaw" &&
          first?.type === "TaggedTemplateExpression"
        ) {
          check(node, templateText(first.quasi));
        } else if (name === "$queryRawUnsafe") {
          check(node, unsafeSqlText(first));
        }
      },
    };
  },
};

export default {
  rules: {
    "no-void-advisory-lock-query-raw": noVoidAdvisoryLockQueryRawRule,
  },
};
