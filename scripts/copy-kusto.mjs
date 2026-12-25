#!/usr/bin/env node
// Copies the two scripts of Microsoft's KQL parser that the query check loads, and their notices, from
// node_modules into public/kusto/, which git ignores. Part of `npm run build` and `npm run dev`.
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FROM = join(ROOT, 'node_modules', '@kusto', 'language-service-next');
const TO = join(ROOT, 'public', 'kusto');

// The version is in the path, so a browser never pairs an old copy with a new page.
const { version } = JSON.parse(readFileSync(join(FROM, 'package.json'), 'utf8'));
rmSync(TO, { recursive: true, force: true });
mkdirSync(join(TO, version), { recursive: true });
for (const file of ['bridge.min.js', 'Kusto.Language.Bridge.min.js']) cpSync(join(FROM, file), join(TO, version, file));
cpSync(join(ROOT, 'THIRD-PARTY-NOTICES.md'), join(TO, 'THIRD-PARTY-NOTICES.txt'));
console.log(`Copied the KQL parser ${version} to public/kusto/.`);
