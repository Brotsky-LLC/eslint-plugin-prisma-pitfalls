/** @typedef {import("eslint").Rule.RuleModule} RuleModule */

/**
 * Forbid multi-key `orderBy` object literals in GraphQL variables.
 *
 * A GraphQL input *object* cannot carry sort priority across the boundary:
 * coercion iterates the input type's fields in schema order, not the order the
 * client wrote them, and `id` is the first field on virtually every generated
 * `*OrderByInput`. So `{ name: Asc, id: Asc }` — meaning "name, with id as a
 * tiebreaker" — reaches the resolver as `{ id, name }` and sorts by `id`.
 *
 * List element order *is* preserved, so the array form expresses priority
 * correctly: `[{ name: Asc }, { id: Asc }]`.

 */

/** @type {RuleModule} */
const noMultiKeyOrderByObjectRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require the array form for multi-key GraphQL orderBy variables, so sort priority survives input coercion.",
    },
    fixable: "code",
    schema: [],
    messages: {
      multiKeyObject:
        "Multi-key `orderBy` object literals do not preserve sort priority: GraphQL coerces input objects in the input type's field order, not the order written here, so `id` (the first field on generated *OrderByInput types) wins. Use the array form instead — `orderBy: [{ {{first}}: … }, { {{second}}: … }]`.",
    },
  },
  create(context) {
    /** Sort-order enum members look like `SortOrder.Asc` / `SortOrder.Desc`. */
    const isSortOrderValue = (node) => {
      if (!node) return false;
      if (
        node.type === "MemberExpression" &&
        node.object.type === "Identifier" &&
        node.object.name === "SortOrder"
      ) {
        return true;
      }
      // Conditional / logical expressions whose branches are SortOrder members
      if (node.type === "ConditionalExpression") {
        return (
          isSortOrderValue(node.consequent) || isSortOrderValue(node.alternate)
        );
      }
      if (node.type === "LogicalExpression") {
        return isSortOrderValue(node.left) || isSortOrderValue(node.right);
      }
      return false;
    };

    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const reported = new WeakSet();

    const report = (objectExpression) => {
      if (reported.has(objectExpression)) return;
      reported.add(objectExpression);

      const props = objectExpression.properties;

      // `getText(property)` excludes comments sitting between properties, so
      // autofixing an object that carries them would silently delete them.
      // Report without a fix in that case and let a human move the comment.
      const hasComments =
        sourceCode.getCommentsInside(objectExpression).length > 0;

      context.report({
        node: objectExpression,
        messageId: "multiKeyObject",
        data: {
          first:
            props[0].key.type === "Identifier" ? props[0].key.name : "first",
          second:
            props[1].key.type === "Identifier" ? props[1].key.name : "second",
        },
        fix: hasComments
          ? undefined
          : (fixer) => {
              const entries = props.map((p) => sourceCode.getText(p));
              return fixer.replaceText(
                objectExpression,
                `[${entries.map((e) => `{ ${e} }`).join(", ")}]`
              );
            },
      });
    };

    /** Plain `key: value` pairs only — a spread makes the shape unknowable. */
    const plainProps = (objectExpression) => {
      const props = objectExpression.properties;
      if (props.some((p) => p.type !== "Property" || p.computed)) return null;
      if (props.length < 2) return null;
      return props;
    };

    return {
      // Catches the object wherever it is written, including a hoisted
      // `const SITE_BAN_ORDER_BY = { bannedAt: Desc, id: Desc }` that is only
      // later passed as `orderBy:`. An object whose every value is a SortOrder
      // member can only be an orderBy, so this is safe to flag on sight —
      // and it is the shape a migration's first pass missed.
      ObjectExpression(node) {
        const props = plainProps(node);
        if (!props) return;
        if (!props.every((p) => isSortOrderValue(p.value))) return;
        report(node);
      },

      // Catches a mixed `orderBy: { … }` where only some values are literal
      // SortOrder members (e.g. one is a helper call), which the check above
      // deliberately will not match. Prisma's own `orderBy` (string
      // "asc"/"desc") has no SortOrder member at all and stays untouched.
      Property(node) {
        if (node.computed) return;
        const key = node.key;
        const keyName =
          key.type === "Identifier"
            ? key.name
            : key.type === "Literal"
              ? key.value
              : null;
        if (keyName !== "orderBy") return;
        if (node.value.type !== "ObjectExpression") return;

        const props = plainProps(node.value);
        if (!props) return;
        if (!props.some((p) => isSortOrderValue(p.value))) return;
        report(node.value);
      },
    };
  },
};

export default {
  rules: {
    "no-multi-key-order-by-object": noMultiKeyOrderByObjectRule,
  },
};
