/** @typedef {import("eslint").Rule.RuleModule} RuleModule */

/**
 * Forbid `{ is: null }` / `{ isNot: null }` relation filters.
 *
 * A Prisma client wrapped in `prisma-extension-soft-delete` merges
 * `deletedAt: null` into every nested relation filter it walks. The traversal
 * it rides on spots the `is` / `isNot` modifier by **truthiness**, so a `null`
 * value reads as "no modifier", the object is treated as a plain where-input,
 * and the query becomes `{ is: null, deletedAt: null }`. Prisma rejects that
 * with `Unknown argument deletedAt` before it reaches the database.
 *
 * The mistake passes mocked unit tests, because the extension only runs on
 * the real client, so it tends to reach production.
 *
 * Fixes:
 *   - `rel: { is: null }`    -> `rel: null`
 *   - `rel: { isNot: null }` -> `NOT: { rel: null }`
 *
 * The one legitimate exception is a query that genuinely runs on the
 * unextended client (one without the soft-delete extension), where the modifier form is valid. Mark it
 * with a comment on the line above the `is` / `isNot` property (or the
 * relation property that holds it), or at the end of the same line:
 *
 *   // is-null-filter-exception: runs on the unextended client
 *
 * The reason is required, on the same line as the marker: a bare marker does
 * not count.
 *
 * The rule matches a literal `null`, plus a `null` that can be the result of a
 * ternary branch, a `??` / `||` fallback or an `&&`, since those reach Prisma as
 * `{ is: null }` at runtime. A `null` the expression can never return, such as
 * the left side of `??` or `||`, is not reported.
 * It cannot see a value that only turns out to be `null` at runtime (a
 * variable, a function result); a test that walks the built `where` covers those.
 */

const EXCEPTION_MARKER = "is-null-filter-exception:";
const MODIFIERS = new Set(["is", "isNot"]);

/**
 * The statically known key of a non-spread property, or null: `is`, `"is"`,
 * `["is"]` and the expression-free template literal `[`is`]` all read as `is`.
 */
const keyName = (property) => {
  if (property.type !== "Property") return null;
  const { key } = property;
  if (key.type === "Identifier" && !property.computed) return key.name;
  if (key.type === "Literal" && typeof key.value === "string") return key.value;
  if (
    key.type === "TemplateLiteral" &&
    key.expressions.length === 0 &&
    key.quasis.length === 1
  ) {
    return key.quasis[0].value.cooked ?? null;
  }
  return null;
};

/** Looks through `null as never`, `null!`, `null satisfies T`, `(null)`. */
const unwrap = (node) => {
  let current = node;
  while (
    current &&
    (current.type === "TSAsExpression" ||
      current.type === "TSNonNullExpression" ||
      current.type === "TSSatisfiesExpression" ||
      current.type === "TSTypeAssertion" ||
      current.type === "ChainExpression")
  ) {
    current = current.expression;
  }
  return current;
};

/** True when evaluating `node` can yield the literal `null`. */
const canBeLiteralNull = (node) => {
  const value = unwrap(node);
  if (!value) return false;
  switch (value.type) {
    case "Literal":
      return value.raw === "null";
    case "ConditionalExpression":
      return (
        canBeLiteralNull(value.consequent) || canBeLiteralNull(value.alternate)
      );
    case "LogicalExpression":
      // `??` and `||` never hand back a null left operand: `??` moves on to
      // the right side for null, and `||` for anything falsy, so only the
      // fallback can be the result. `&&` hands back a falsy left operand.
      return value.operator === "&&"
        ? canBeLiteralNull(value.left) || canBeLiteralNull(value.right)
        : canBeLiteralNull(value.right);
    default:
      return false;
  }
};

/** @type {RuleModule} */
const noIsNullRelationFilterRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Forbid `{ is: null }` / `{ isNot: null }` relation filters, which the soft-delete extension rewrites into a query Prisma rejects.",
    },
    schema: [],
    messages: {
      isNull:
        "`{ is: null }` throws `Unknown argument deletedAt` on a soft-delete-extended client: the extension merges `deletedAt: null` into it. Use the shorthand `relation: null` instead. If this genuinely runs on a client without the soft-delete extension, add `// is-null-filter-exception: <reason>` on the line above.",
      isNotNull:
        "`{ isNot: null }` throws `Unknown argument deletedAt` on a soft-delete-extended client: the extension merges `deletedAt: null` into it. Write `NOT: { relation: null }` instead, which selects the same rows on both clients. If this genuinely runs on a client without the soft-delete extension, add `// is-null-filter-exception: <reason>` on the line above.",
      exceptionNeedsReason:
        "`is-null-filter-exception:` needs a reason after the colon, e.g. `// is-null-filter-exception: runs on the unextended client`.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    /** Comments directly above `node` or trailing on the line it ends on. */
    const attachedComments = (node) => {
      const before = sourceCode.getCommentsBefore(node);
      const trailing = sourceCode
        .getAllComments()
        .filter(
          (comment) =>
            comment.range[0] >= node.range[1] &&
            comment.loc.start.line === node.loc.end.line
        );
      return [...before, ...trailing];
    };

    /**
     * `"ok"` when an exception comment with a reason is attached, `"blank"`
     * when the marker is present with no reason, `"none"` otherwise.
     */
    const exceptionState = (nodes) => {
      let sawBlank = false;
      for (const node of nodes) {
        for (const comment of attachedComments(node)) {
          const index = comment.value.indexOf(EXCEPTION_MARKER);
          if (index === -1) continue;
          const reason = comment.value
            .slice(index + EXCEPTION_MARKER.length)
            .trim();
          if (reason.length > 0) return "ok";
          sawBlank = true;
        }
      }
      return sawBlank ? "blank" : "none";
    };

    return {
      Property(node) {
        const name = keyName(node);
        if (name === null || !MODIFIERS.has(name)) return;
        if (!canBeLiteralNull(node.value)) return;

        // `rel: { is: null }`: the comment may sit above either the modifier
        // or the relation property that holds it.
        const holder = node.parent?.parent;
        const relationProperty =
          node.parent?.type === "ObjectExpression" &&
          holder?.type === "Property" &&
          holder.value === node.parent
            ? holder
            : null;

        const state = exceptionState(
          relationProperty ? [node, relationProperty] : [node]
        );
        if (state === "ok") return;

        context.report({
          node,
          messageId:
            state === "blank"
              ? "exceptionNeedsReason"
              : name === "is"
                ? "isNull"
                : "isNotNull",
        });
      },
    };
  },
};

export default {
  rules: {
    "no-is-null-relation-filter": noIsNullRelationFilterRule,
  },
};
