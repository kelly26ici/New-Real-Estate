/**
 * Guard 5 — Arabic/English dictionary parity, the half the type cannot see.
 *
 * `ar.ts` is annotated `const ar: Dict`, which catches a key MISSING from Arabic
 * and does it well: the error is at the aggregate line naming the namespace. That
 * half of the guard already runs on every `npm run typecheck` and needs no new
 * mechanism.
 *
 * This script exists for the other half. TypeScript allows excess properties
 * from an annotated variable's initialiser, so a key RENAMED or REMOVED in
 * English while Arabic still carries the old one satisfies the annotation and
 * passes typecheck. That is a real drift: the English site shows the new string
 * and Arabic shows the old one, and nothing anywhere complains.
 *
 * Run via `npm run i18n:check`.
 *
 * Why the TypeScript compiler API rather than importing the files: the language
 * dictionaries are TypeScript with extensionless specifiers (`from
 * "./en/core"`), which TypeScript resolves via tsconfig paths and Node's ESM
 * resolver does not. Importing them here fails with ERR_MODULE_NOT_FOUND before
 * any parity conclusion can be drawn, so a script built on `import()` reports a
 * module-resolution failure as though it were a parity failure. Parsing with
 * `typescript` — already a devDependency at ^5, and already the tool
 * `tsc --noEmit` uses — reads the same source the type checker reads and needs no
 * resolver at all.
 *
 * Not a general-purpose i18n linter. It reports missing and orphaned keys and
 * namespaces with the namespace and key path, because "missing key" without a
 * path is useless on a 17k-byte `pages.ts`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "..");
const DICTS = path.join(root, "lib", "i18n", "dictionaries");

const problems = [];

/** Parse one file and collect `export const <name> = { ... }` object literals. */
function exportsOf(file) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const found = [];

  for (const stmt of source.statements) {
    const isExport =
      (ts.canHaveModifiers(stmt) && ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) ||
      stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!isExport) continue;
    if (!ts.isVariableStatement(stmt)) continue;

    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name)) continue;
      if (!decl.initializer || !ts.isObjectLiteralExpression(decl.initializer)) continue;
      found.push({ name: decl.name.text, node: decl.initializer });
    }
  }

  return { source, exports: found };
}

/**
 * Flatten an object literal into `dotted.path -> kind`, so `common.brand` becomes
 * `common.brand -> string` and a nested object recurses. Only object literals are
 * traversed; anything else (string, number, function) is a leaf the parity check
 * compares by path, not by value — the VALUE of an Arabic string is deliberately
 * not compared against English.
 */
function flattenObjectLiteral(node, prefix, out) {
  for (const prop of node.properties) {
    if (ts.isShorthandPropertyAssignment(prop)) continue;
    if (!ts.isPropertyAssignment(prop)) continue;

    const name = prop.name.getText();
    const at = prefix ? `${prefix}.${name}` : name;
    const init = prop.initializer;

    if (ts.isObjectLiteralExpression(init)) {
      flattenObjectLiteral(init, at, out);
    } else {
      out[at] = describeKind(init);
    }
  }
  return out;
}

function describeKind(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return "string";
  if (ts.isNumericLiteral(node)) return "number";
  if (ts.isArrayLiteralExpression(node)) return "array";
  if (ts.isTemplateExpression(node)) return "template";
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return "function";
  if (node.kind === ts.SyntaxKind.TrueKeyword) return "boolean";
  if (node.kind === ts.SyntaxKind.FalseKeyword) return "boolean";
  if (node.kind === ts.SyntaxKind.NullKeyword) return "null";
  return "other";
}

/** Every namespace file in one language, keyed by exported name.
 *
 * Compares the seven namespace FILES, not the `en.ts`/`ar.ts` aggregates: those
 * are two `export const` lines that import all seven and would each show up here
 * as one giant "namespace", hiding which file drifted. `core.ts` alone holds ten
 * of the namespaces (common, nav, labels, listings, forms, mortgage, compare,
 * saved, footer, fx), so comparing per file is the only granularity that names
 * the drifted key usefully.
 */
function namespacesIn(lang) {
  const dir = path.join(DICTS, lang);
  const map = new Map();

  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".ts")) continue;
    for (const exp of exportsOf(path.join(dir, file)).exports) {
      const flat = flattenObjectLiteral(exp.node, "", {});
      // A namespace exported from two files would be a real ambiguity; fail
      // loudly rather than silently comparing whichever file came last.
      if (map.has(exp.name)) {
        problems.push(`DUPLICATE NAMESPACE ${lang}.${exp.name} — exported from more than one file in ${lang}/`);
        continue;
      }
      map.set(exp.name, flat);
    }
  }

  return map;
}

const en = namespacesIn("en");
const ar = namespacesIn("ar");

if (en.size === 0 && ar.size === 0) {
  process.stderr.write(
    "Dictionary parity could not run: no namespaces found.\n" +
      `Looked for export const object literals under ${path.relative(root, DICTS)}/en/ and the ar equivalent.\n` +
      "This is a broken check, not a passing one — fix the script's expected file layout.",
  );
  process.exit(1);
}

for (const [name, enFlat] of en) {
  const arFlat = ar.get(name);

  if (!arFlat) {
    problems.push(`MISSING NAMESPACE ar.${name} — present in en, absent in ar`);
    continue;
  }

  for (const key of Object.keys(enFlat)) {
    if (!(key in arFlat)) {
      problems.push(`MISSING ar.${name}.${key} — en has it, ar does not`);
    } else if (enFlat[key] === "string" && arFlat[key] !== "string") {
      problems.push(`TYPE ar.${name}.${key} is ${arFlat[key]}, en has string`);
    }
  }
  for (const key of Object.keys(arFlat)) {
    if (!(key in enFlat)) {
      problems.push(`ORPHAN ar.${name}.${key} — ar has it, en does not`);
    }
  }
}

for (const name of ar.keys()) {
  if (!en.has(name)) {
    problems.push(`MISSING NAMESPACE en.${name} — present in ar, absent in en`);
  }
}

const enKeyCount = [...en.values()].reduce((n, f) => n + Object.keys(f).length, 0);

if (problems.length > 0) {
  process.stderr.write(
    `Dictionary parity failed (${en.size} namespaces, ${enKeyCount} English keys, ${problems.length} problem${problems.length === 1 ? "" : "s"}):\n` +
      problems.map((p) => `  ${p}`).join("\n") +
      "\n\nA key present in one language and not the other renders that language's copy on one site and nothing on the other.\n",
  );
  process.exit(1);
}

process.stdout.write(`Dictionary parity OK — ${en.size} namespaces, ${enKeyCount} English keys, Arabic in exact agreement\n`);