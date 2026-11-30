/**
 * Generate the Python layer's catalogue from the site's own data.
 *
 * The catalogue lives in `data/demo/properties.ts` because the site renders it;
 * the concierge reads `data/properties.json` because Python does not import
 * TypeScript. This script is the bridge, and it is a reader of the source
 * rather than a second copy of it: every listing it writes is parsed out of the
 * same file `listProperties` serves, so the concierge cannot answer from a
 * catalogue the site does not have.
 *
 * Run with `npm run catalogue`. It overwrites the JSON in place, so the
 * committed file is a snapshot and this is how it is refreshed.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "data/demo/properties.ts");
const target = join(root, "data/properties.json");

/** `en: "..."`, tolerant of escaped quotes inside the string. */
const en = /en:\s*"((?:[^"\\]|\\.)*)"/;

function unescape(value) {
  return value.replace(/\\"/g, '"').replace(/\\n/g, " ").replace(/\\/g, "");
}

/** A quoted string value, e.g. `"cedar-heights"`. */
const string = /"((?:[^"\\]|\\.)*)"/;

/**
 * One seed row, as written: `{ n: 1, slug: "…", title: {…}, … }`. Read by its
 * field names rather than by position, so a reordered seed row still parses.
 *
 * Fields are separated by commas, but several share a line and their values
 * contain commas of their own — `title: {…}`, `images: [[…]]`, `amenities: […]`.
 * So the row is scanned once, tracking bracket depth and string quotes, and cut
 * only at commas that are outside both. Reading it line-by-line instead would
 * merge every field on a shared line into one name.
 */
function parseSeed(row) {
  const fields = {};

  // The row is the whole record, braces included: `{ n: 1, slug: "…" },`. The
  // field scanner below counts nesting from zero, so the record's own braces
  // must come off first — scanning `{ n: 1, …` as it stands cuts at the comma
  // after `n` with a segment that begins `{`, which the key matcher cannot read,
  // and that field is silently lost. Losing `n` here loses every listing's id.
  const body = row.trim().replace(/,$/, "").trim();
  if (!body.startsWith("{") || !body.endsWith("}")) {
    throw new Error(`seed row is not an object literal: ${row.slice(0, 80)}`);
  }
  const record = body.slice(1, -1);

  let depth = 0;
  let quoted = false;
  let escaped = false;
  let start = 0;

  const cut = (end) => {
    const segment = record.slice(start, end).trim();
    const key = segment.match(/^(\w+):\s*([\s\S]*)$/);
    if (key) fields[key[1]] = key[2].trim();
    start = end + 1;
  };

  for (let i = 0; i < record.length; i++) {
    const c = record[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (c === "\\") {
      escaped = true;
      continue;
    }
    if (c === '"') {
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") depth--;
    else if (c === "," && depth === 0) cut(i);
  }
  if (start < record.length) cut(record.length);
  return fields;
}

/** The seed rows, split on the line that closes a record. */
function splitRows(text, declaration) {
  // `= [` opens the array. Searching for `[` alone would match the `[]` of the
  // `Seed[]` type annotation and yield nothing.
  const open = text.indexOf("= [", declaration) + 3;
  const rows = [];
  let depth = 0;
  let rowStart = open;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === "[" || c === "{") depth++;
    else if (c === "]" && depth === 0) break;
    else if (c === "]" || c === "}") {
      depth--;
      if (depth === 0) {
        const end = text.indexOf("\n", i);
        rows.push(text.slice(rowStart, end === -1 ? text.length : end).trim());
        rowStart = end + 1;
      }
    }
  }
  return rows.filter(Boolean);
}

function num(value, fallback = null) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function readHoods() {
  const hoods = new URLSearchParams();
  const text = readFileSync(join(root, "data/demo/neighborhoods.ts"), "utf8");
  // Each record opens with its slug on its own line, then the localised name.
  for (const match of text.matchAll(/slug:\s*"([^"]+)",\s*\n\s*name:\s*\{\s*en:\s*"((?:[^"\\]|\\.)*)"/g)) {
    hoods.set(match[1], unescape(match[2]));
  }
  if (hoods.size === 0) throw new Error("no neighbourhoods parsed from data/demo/neighborhoods.ts");
  return hoods;
}

function main() {
  const hoods = readHoods();
  const text = readFileSync(source, "utf8");
  const start = text.indexOf("const rows: Seed[] = [");
  if (start === -1) throw new Error("could not find the seed rows in data/demo/properties.ts");

  const listings = [];
  for (const row of splitRows(text, start)) {
    const f = parseSeed(row);
    const slug = string.exec(f.slug ?? "")?.[1];
    const hood = string.exec(f.hood ?? "")?.[1];
    if (!slug || !hood) throw new Error(`seed row without a slug or neighbourhood: ${row.slice(0, 80)}`);

    const hoodName = hoods.get(hood);
    if (!hoodName) throw new Error(`unknown neighbourhood "${hood}" on ${slug}`);

    const amenities = (f.amenities ?? "").match(/"((?:[^"\\]|\\.)*)"/g) ?? [];
    listings.push({
      id: `p-${String(num(f.n)).padStart(3, "0")}`,
      slug,
      title: unescape(en.exec(f.title)?.[1] ?? ""),
      purpose: string.exec(f.purpose ?? "")?.[1] ?? "",
      price: num(f.price),
      type: string.exec(f.type ?? "")?.[1] ?? "",
      style: string.exec(f.style ?? "")?.[1] ?? "",
      bedrooms: num(f.beds),
      bathrooms: num(f.baths),
      area: num(f.area),
      neighborhood: hood,
      location: `${hoodName}, Meridian Bay`,
      summary: unescape(en.exec(f.summary)?.[1] ?? ""),
      amenities: amenities.map((a) => unescape(a.slice(1, -1))),
      isDemo: true,
    });
  }

  if (listings.length === 0) throw new Error("no listings parsed — the seed rows are not where this script expects them");
  if (new Set(listings.map((l) => l.id)).size !== listings.length) {
    throw new Error("duplicate listing ids parsed from the seed rows");
  }

  writeFileSync(target, `${JSON.stringify(listings, null, 2)}\n`, "utf8");
  console.log(`wrote ${listings.length} listings to ${target.replace(/\\/g, "/")}`);
}

main();