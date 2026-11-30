/**
 * TypeScript loader hook for the bare `.mjs` tests in this repo.
 *
 * `eslint-rules/no-raw-color.test.mjs` runs under plain `node` with no npm
 * script and no test runner, because `package.json` ships exactly
 * `dev/build/start/lint/typecheck/i18n:check/tokens:*` — there is no `test`
 * script to add one to, and adding a runner is a dependency this repo does not
 * need.
 *
 * That precedent works for a guard that only parses text. A test that calls
 * `answerConcierge()` needs the real `lib/api/concierge.ts` and everything it
 * imports — `lib/api/properties.ts`, `lib/api/config.ts`, `data/demo/*` — and
 * those are TypeScript with extensionless specifiers (`from "@/data/demo"`,
 * `from "./types"`). Node's ESM resolver rejects both forms before the test can
 * say anything about behaviour, so a test built on `import()` reports a
 * module-resolution failure as a test failure.
 *
 * This hook closes that gap with Node's own module customization API — the same
 * mechanism `tsx` and `ts-node` use, with none of their resolution rules. It
 * resolves `@/*` and `.` to the file on disk, then transpiles the TypeScript in
 * memory with `typescript` (already a devDependency, already what
 * `tsc --noEmit` parses). Nothing is written to disk, no build step runs, and
 * no test-only entry point is added to `tsconfig.json` or `package.json`.
 *
 * Read the source through `readFileSync` and hand the string to
 * `ts.transpileModule` — never point an interpreter at a directory containing
 * untrusted files, and never let the loaded module resolve `typescript` from a
 * location the repo does not control.
 */
import { readFileSync, existsSync } from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
import ts from "typescript";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The absolute path candidates for a specifier, in the order Node should try. */
function candidates(specifier, parentURL) {
  const out = [];

  if (specifier.startsWith("@/")) {
    const rest = specifier.slice(2);
    out.push(path.join(ROOT, rest + ".ts"), path.join(ROOT, rest, "index.ts"));
  } else if (specifier.startsWith(".") && parentURL) {
    const from = path.join(path.dirname(fileURLToPath(parentURL)), specifier);
    out.push(from + ".ts", from);
  } else if (specifier.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(specifier)) {
    out.push(specifier + ".ts", specifier);
  }

  return out;
}

export function resolve(specifier, context, next) {
  for (const file of candidates(specifier, context.parentURL)) {
    if (existsSync(file) && file.endsWith(".ts")) {
      return { url: pathToFileURL(file).href, shortCircuit: true };
    }
  }
  return next(specifier, context);
}

export function load(url, context, next) {
  if (url.startsWith("file://") && url.endsWith(".ts")) {
    const file = fileURLToPath(url);
    const out = ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
      },
      fileName: file,
    });
    return { format: "module", source: out.outputText, shortCircuit: true };
  }
  return next(url, context);
}