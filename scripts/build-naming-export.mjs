#!/usr/bin/env node
// Publishes the Azure naming convention as JSON at public/standards/azure-naming.json, so tools can
// read the standard rather than copy it: the Gherkin (terraform-policy-as-code-azure) and Rego
// (terraform-rego-policies) naming checks are generated from this file. The source of truth is
// components/azure-naming-data.ts, the same data the naming table and name generator render.
//
// Node reads the TypeScript data directly; run with --experimental-strip-types on Node 22 before
// 22.18 (package.json does).

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'standards', 'azure-naming.json');
const SITE = 'https://libredevops.org';

const { azurermData, azureAdData, azureDevOpsData, namingTokens, namingRegions, namingVersion, azurermNameAttributes } = await import(
    join(ROOT, 'components', 'azure-naming-data.ts')
);
const { nameRule, scopeOf, tokenPatterns } = await import(join(ROOT, 'lib', 'naming.ts'));
const rules = JSON.parse(await readFile(join(ROOT, 'lib', 'generated', 'azure-name-rules.json'), 'utf8')).types;

// Each entry gains the anchored pattern its names must match and its length bounds, so a checker
// needs no knowledge of the constructs.
const patterns = tokenPatterns(namingTokens);
const withRules = (entries) => entries.map((entry) => ({ ...entry, ...nameRule(entry.construct, entry.length, patterns) }));

const standard = {
    name: 'Libre DevOps Azure naming convention',
    ...namingVersion,
    url: `${SITE}/docs/documents/azure-naming-convention`,
    source: 'https://github.com/libre-devops/libredevops-dot-org/blob/main/components/azure-naming-data.ts',
    tokens: namingTokens,
    regions: namingRegions,
    azurerm_name_attributes: azurermNameAttributes,
    azure_resources: withRules(azurermData).map((entry) => ({ ...entry, scope: scopeOf(entry, rules) })),
    azure_ad: withRules(azureAdData),
    azure_devops: withRules(azureDevOpsData),
};

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(standard, null, 2) + '\n');
const mapped = azurermData.filter((r) => r.azurerm?.length).length;
console.log(`naming export: ${azurermData.length} Azure resources (${mapped} with azurerm types) -> public/standards/azure-naming.json`);
