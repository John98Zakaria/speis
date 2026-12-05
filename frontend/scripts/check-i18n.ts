import { readFileSync } from "node:fs";

type Messages = { [key: string]: string | Messages };

function keys(messages: Messages, prefix = ""): string[] {
  return Object.entries(messages).flatMap(([key, value]) =>
    typeof value === "string" ? [`${prefix}${key}`] : keys(value, `${prefix}${key}.`),
  );
}

const load = (language: string): Set<string> =>
  new Set(
    keys(
      JSON.parse(readFileSync(new URL(`../src/i18n/${language}.json`, import.meta.url), "utf8")),
    ),
  );

const de = load("de");
const en = load("en");
const onlyDe = [...de].filter((key) => !en.has(key));
const onlyEn = [...en].filter((key) => !de.has(key));

for (const key of onlyDe) console.error(`only in de.json: ${key}`);
for (const key of onlyEn) console.error(`only in en.json: ${key}`);
if (onlyDe.length + onlyEn.length > 0) process.exit(1);
console.log(`de.json and en.json have the same ${de.size} keys`);
