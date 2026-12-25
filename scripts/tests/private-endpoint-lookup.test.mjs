import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { azurermData } from '../../components/azure-naming-data.ts';
import { constructPattern, fillName } from '../../lib/naming.ts';
import {
    CAUTIONS, TARGETS, allForwarders, allZones, endpointName, endpointsTerraform, find, forwardersOf, nameErrors, nameFor, notesOf, packEndpoint, readEndpoints, zonesOf, zonesTerraform,
} from '../../lib/private-endpoint-lookup.ts';
import { buildFile, differences, dnsRows, moduleTable, problems, regionRows } from '../fetch-private-endpoints.mjs';

const DATA = JSON.parse(readFileSync(new URL('../../public/data/private-endpoints.json', import.meta.url), 'utf8'));
const region = (name) => DATA.regions.find((r) => r[0] === name);
const UKS = region('uksouth');
const row = (type, sub) => DATA.rows.find((r) => r.type.toLowerCase() === type.toLowerCase() && r.subs.includes(sub));
const services = (query) => find(DATA, query).hits.map((h) => h.row.service);
const endpoint = (type, sub, name, own) => ({ row: row(type, sub), sub, name, ...(own && { own }) });
const BLOB = endpoint('Microsoft.Storage/storageAccounts', 'blob', 'saldouksprd001');
const VAULT = endpoint('Microsoft.KeyVault/vaults', 'vault', 'kv-ldo-uks-prd-001');
const BACKUP = endpoint('Microsoft.RecoveryServices/vaults', 'AzureBackup', 'rsv-ldo-uks-prd-001');

test('a host name finds its service, and the name of the resource', () => {
    const { hits, host } = find(DATA, 'mystore.blob.core.windows.net');
    assert.equal(host, 'mystore.blob.core.windows.net');
    assert.equal(hits[0].row.type, 'Microsoft.Storage/storageAccounts');
    assert.deepEqual(hits[0].row.subs, ['blob', 'blob_secondary']);
    assert.equal(hits[0].name, 'mystore');
    // Azure Backup, Data Explorer and Monitor use the blob zone too, and are not what a blob host name is for.
    assert.ok(!hits.some((h) => /Backup|Explorer|Monitor/.test(h.row.service)));
    // Elastic SAN has the same zone and another public name.
    assert.deepEqual(services('mystore.blob.core.windows.net'), ['Storage account', 'Azure Managed Disks']);
    assert.ok(services('mystore.privatelink.blob.core.windows.net').includes('Azure Elastic SAN'));
    assert.deepEqual(services('es-1.z42.blob.storage.azure.net'), ['Azure Elastic SAN']);
    assert.equal(find(DATA, 'mystore-secondary.blob.core.windows.net').hits[0].name, 'mystore');
    assert.equal(find(DATA, 'synw-1-ondemand.sql.azuresynapse.net').hits[0].name, 'synw-1', 'the serverless pool of a workspace');
});
test('a privatelink name, an address and a zone find the same row as the public name', () => {
    for (const text of ['kv.vault.azure.net', 'kv.vaultcore.azure.net', 'kv.privatelink.vaultcore.azure.net', 'privatelink.vaultcore.azure.net', ' https://KV.vault.azure.net:443/secrets/x?a=b ', 'vault.azure.net.', 'kv.vault.azure.net\r\n']) {
        assert.deepEqual(services(text), ['Azure Key Vault'], text);
    }
    assert.deepEqual(services('tcp:sql-1.database.windows.net,1433'), ['Azure SQL Database'], 'from a connection string');
    assert.equal(find(DATA, `${'a.'.repeat(200)}blob.core.windows.net`).host, undefined, 'too long for DNS');
});
test('a regional name gives the region, from a name or from a code', () => {
    const kusto = find(DATA, 'adx.westeurope.kusto.windows.net');
    assert.equal(kusto.region, 'westeurope');
    assert.deepEqual(kusto.hits.map((h) => h.row.service), ['Azure Data Explorer']);
    assert.equal(find(DATA, 'x.privatelink.ukw.backup.windowsazure.com').region, 'ukwest');
    // cw is UK West to Azure Automation only.
    assert.equal(find(DATA, 'id.webhook.cw.azure-automation.net').region, 'ukwest');
    assert.equal(find(DATA, 'app.calmsea-1.uksouth.azurecontainerapps.io').hits[0].row.service, 'Azure Container Apps');
});
test('the longest match wins', () => {
    assert.deepEqual(services('app.scm.azurewebsites.net'), ['Azure Web Apps / Azure Function Apps']);
    assert.deepEqual(services('sql.database.windows.net'), ['Azure SQL Database']);
    assert.deepEqual(services('sql.privatelink.database.windows.net'), ['Azure SQL Database']);
    assert.deepEqual(services('privatelink.database.windows.net'), ['Azure SQL Database']);
    assert.deepEqual(services('mi.abc123def.database.windows.net'), ['Azure SQL Managed Instance']);
    assert.deepEqual(services('fog-1.secondary.database.windows.net'), ['Azure SQL Database'], 'the read-only listener of a failover group');
    assert.deepEqual(services('fog-1.secondary.abc123def.database.windows.net'), ['Azure SQL Managed Instance']);
    assert.deepEqual(services('guid.agentsvc.azure-automation.net'), ['Azure Monitor']);
    assert.deepEqual(services('guid.agentsvc.uks.azure-automation.net'), ['Azure Automation']);
    assert.deepEqual(services('cosmos.table.cosmos.azure.com'), ['Azure Cosmos DB']);
    assert.equal(find(DATA, 'cosmos.table.cosmos.azure.com').hits[0].row.subs[0], 'Table');
    assert.deepEqual(services('workspace.sql.azuresynapse.net'), ['Azure Synapse Analytics', 'Azure Synapse Analytics']);
    assert.deepEqual(services('management.azure.com'), ['Azure Resource Manager']);
});
test('a host name that fits nothing finds nothing', () => {
    for (const text of ['www.contoso.com', 'portal.azure.com', 'blob.core.windows.net.contoso.com', 'notblob.example', 'xvault.azure.net.evil.example']) {
        const found = find(DATA, text);
        assert.equal(found.hits.length, 0, text);
        assert.equal(found.host, text);
    }
    assert.deepEqual(services('myvault.azure.net'), [], 'a label has to match whole');
});
test('every zone and forwarder of a row finds a row that has it, and the first zone finds that row', () => {
    for (const r of DATA.rows) {
        for (const text of [...zonesOf(r, UKS), ...forwardersOf(r, UKS, undefined, 'x')]) {
            if (text.includes('{')) continue;
            const { hits } = find(DATA, text);
            assert.ok(hits.length, text);
            if (text === zonesOf(r, UKS)[0]) assert.ok(hits.some((h) => h.row === r), `${text} finds ${r.service}`);
            for (const h of hits) {
                const has = [...zonesOf(h.row, UKS), ...forwardersOf(h.row, UKS, 'x.x', 'x')].map((z) => z.replace('privatelink.', ''));
                assert.ok(has.includes(text.replace('privatelink.', '')), `${text} finds ${h.row.service}, which has ${has}`);
            }
        }
    }
});

test('a service, an alias and a resource type find their rows', () => {
    assert.equal(services('key vault')[0], 'Azure Key Vault');
    assert.deepEqual(new Set(find(DATA, 'storage account').hits.map((h) => h.row.type)), new Set(['Microsoft.Storage/storageAccounts']));
    assert.deepEqual(services('microsoft.keyvault/VAULTS'), ['Azure Key Vault']);
    assert.deepEqual(services('acr'), ['Azure Container Registry']);
    assert.deepEqual(services('aks'), ['Azure Kubernetes Service - Kubernetes API']);
    assert.equal(services('sql')[0], 'Azure SQL Database');
    assert.equal(services('').length, DATA.rows.length);
    for (const hostile of ['(', '[a-z', '.*', '\\', '"]}', '${x}', '<img src=x>']) assert.doesNotThrow(() => find(DATA, hostile));
});
test('a service with no recommended zone is named', () => {
    const { hits, noZone } = find(DATA, 'application gateway');
    assert.equal(hits.length, 0);
    assert.deepEqual(noZone.map((s) => s.type), ['Microsoft.Network/applicationgateways']);
    assert.deepEqual(find(DATA, '').noZone, []);
});

test('Azure Backup takes its own region code, and Azure Automation another', () => {
    const ukw = region('ukwest');
    assert.equal(zonesOf(BACKUP.row, ukw)[0], 'privatelink.ukw.backup.windowsazure.com');
    assert.deepEqual(forwardersOf(row('Microsoft.Automation/automationAccounts', 'Webhook'), ukw), ['cw.azure-automation.net']);
    assert.equal(zonesOf(row('Microsoft.Kusto/Clusters', 'cluster'), ukw)[0], 'privatelink.ukwest.kusto.windows.net');
    // Austria East has no published code, so the gap has to show.
    assert.equal(zonesOf(BACKUP.row, region('austriaeast'))[0], 'privatelink.{regionCode}.backup.windowsazure.com');
});
test('a zone that must not be created is not listed, and the row says why', () => {
    const acr = row('Microsoft.ContainerRegistry/registries', 'registry');
    assert.deepEqual(zonesOf(acr, UKS), ['privatelink.azurecr.io']);
    assert.equal(notesOf(acr, UKS)[0].title, 'Do not create uksouth.data.privatelink.azurecr.io');
    assert.deepEqual(forwardersOf(acr, UKS), ['azurecr.io', 'uksouth.data.azurecr.io']);
    const web = row('Microsoft.Web/sites', 'sites');
    assert.deepEqual(zonesOf(web, UKS), ['privatelink.azurewebsites.net']);
    assert.equal(notesOf(web, UKS).length, 1);
});
test('a host name gives the zone that only it can', () => {
    const swa = find(DATA, 'calm-sea-1.2.azurestaticapps.net').hits[0];
    assert.equal(swa.own, 'privatelink.2.azurestaticapps.net');
    assert.equal(swa.name, undefined, 'Azure makes that host name up');
    assert.deepEqual(zonesOf(swa.row, UKS, swa.own), ['privatelink.2.azurestaticapps.net']);
    assert.deepEqual(zonesOf(swa.row, UKS), ['privatelink.azurestaticapps.net']);
    assert.equal(find(DATA, 'calm-sea-1.azurestaticapps.net').hits[0].own, undefined);

    const hub = find(DATA, 'evhns.z1.eventhubs.azure.net').hits[0];
    assert.equal(hub.name, 'evhns');
    assert.deepEqual(zonesOf(hub.row, UKS, hub.own), ['privatelink.servicebus.windows.net', 'privatelink.eventhubs.azure.net']);
    assert.deepEqual(forwardersOf(hub.row, UKS), ['servicebus.windows.net']);
    assert.deepEqual(forwardersOf(hub.row, UKS, hub.own), ['servicebus.windows.net', 'eventhubs.azure.net']);

    const mi = find(DATA, 'mi.abc123.database.windows.net').hits[0];
    assert.deepEqual(zonesOf(mi.row, UKS, mi.own), ['privatelink.abc123.database.windows.net']);
    assert.deepEqual(forwardersOf(mi.row, UKS, mi.own), ['abc123.database.windows.net']);
});
test('the secondary endpoint of a vault says which region it is for', () => {
    assert.match(notesOf(row('Microsoft.RecoveryServices/vaults', 'AzureBackup_secondary'), UKS)[0].title, /secondary region/);
    assert.deepEqual(notesOf(BACKUP.row, UKS), []);
});
test('no placeholder is left in a caution that has a value', () => {
    for (const r of DATA.rows) for (const note of notesOf(r, UKS)) assert.doesNotMatch(note.title + note.text, /\{(zone|public|regionName|regionCode)\}/);
});

test('two endpoints that share a zone give it once', () => {
    const zones = allZones([BLOB, VAULT, { ...BLOB, sub: 'blob_secondary' }, BACKUP], UKS);
    assert.deepEqual(zones, ['privatelink.blob.core.windows.net', 'privatelink.vaultcore.azure.net', 'privatelink.uks.backup.windowsazure.com', 'privatelink.queue.core.windows.net']);
    assert.equal(zonesTerraform(zones).split('"privatelink.blob.core.windows.net"').length, 2);
    assert.deepEqual(allForwarders([VAULT, VAULT], UKS), ['vault.azure.net', 'vaultcore.azure.net']);
});
test('an endpoint name follows the naming convention', () => {
    const convention = azurermData.find((r) => r.namespace === 'Microsoft.Network/privateEndpoints');
    const parts = { infix: '', outfix: '', suffix: '', optional: '', number: null, extra: { subresource: 'vault', resource_name: 'kv-ldo-uks-prd-001' } };
    assert.equal(endpointName('vault', 'kv-ldo-uks-prd-001'), fillName(convention.construct, parts).name);
    assert.match(endpointName('blob_secondary', 'sa1'), new RegExp(`^${constructPattern(convention.construct, {})}$`));
    assert.equal(endpointName('blob_secondary', 'sa1'), 'pep-blob-secondary-sa1');
    assert.equal(endpointName('vault', `${'a'.repeat(53)}-bcd`), `pep-vault-${'a'.repeat(53)}`, 'cut to 64, and no hyphen at the end');
});
test('the example names in the data are the ones in the convention', () => {
    for (const r of DATA.rows) assert.equal(r.example, azurermData.find((n) => n.namespace.toLowerCase() === r.type.toLowerCase())?.example, r.type);
});

test('the module looks up the zones where it can, and the rest are written out', () => {
    const code = endpointsTerraform([VAULT, BLOB], UKS, DATA);
    assert.match(code, /"pep-vault-kv-ldo-uks-prd-001" = \{/);
    assert.match(code, /= module\.keyvault\.ids\["kv-ldo-uks-prd-001"\]/);
    assert.match(code, /= module\.storage_account\.ids\["saldouksprd001"\]/);
    assert.equal(code.match(/auto_dns_zone_group = true/g).length, 2);
    assert.doesNotMatch(code, /azurerm_/);

    const redis = endpointsTerraform([{ row: DATA.rows.find((r) => r.service === 'Azure Managed Redis'), sub: 'redisEnterprise', name: 'amr-1' }], UKS, DATA);
    assert.match(redis, /privateDnsZones\/privatelink\.redis\.azure\.net",/);
    assert.doesNotMatch(redis, /auto_dns_zone_group|private_dns_zone_resource_group_id/);
    assert.match(redis, /local\.resource_ids\["amr-1"\]/);

    // The provider cannot read the id of an IoT hub, so the module cannot name the endpoint or find its zones.
    const iot = endpointsTerraform([endpoint('Microsoft.Devices/IotHubs', 'iotHub', 'iot-1')], UKS, DATA);
    assert.match(iot, / name += "pep-iotHub-iot-1"/);
    assert.match(iot, /privateDnsZones\/privatelink\.azure-devices\.net",/);
    assert.doesNotMatch(iot, /auto_dns_zone_group/);

    const mi = endpointsTerraform([endpoint('Microsoft.Sql/managedInstances', 'managedInstance', 'mi', 'privatelink.abc.database.windows.net')], UKS, DATA);
    assert.match(mi, /dns_zone_group_mode = "none"/, 'Azure does not register the name of a managed instance');
    // India South Central has a Backup code that the module does not know.
    assert.ok(endpointsTerraform([BACKUP], region('indiasouthcentral'), DATA).includes('/privateDnsZones/privatelink.isc.backup.windowsazure.com"'));
    assert.match(endpointsTerraform([BACKUP], UKS, DATA), /auto_dns_zone_group = true/);
});
test('a zone with an open placeholder stays out of the Terraform', () => {
    const mi = endpoint('Microsoft.Sql/managedInstances', 'managedInstance', 'mi');
    assert.doesNotMatch(zonesTerraform(allZones([mi, VAULT], UKS)), /dnsPrefix/);
});
test('hostile text cannot leave its string', () => {
    for (const name of ['a"]\n}\nresource "x" "y" {', '${file("/etc/passwd")}', '%{ for x in y }', 'a\\', 'a|b', '<script>']) {
        assert.ok(nameErrors([{ ...BLOB, name }])[0], name);
        const code = endpointsTerraform([{ ...BLOB, name }], UKS, DATA);
        const bare = code.replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
        assert.doesNotMatch(bare, /passwd|resource "x"|script|for x/, name);
        assert.doesNotMatch(code.replaceAll('$${', '').replaceAll('%%{', ''), /[$%]\{ ?f/, name);
    }
    const packed = `${BLOB.row.service}|${BLOB.row.type}|blob|x|privatelink.evil"].database.windows.net`;
    assert.equal(readEndpoints(DATA, [packed])[0].own, undefined);
    assert.deepEqual(readEndpoints(DATA, ['', '||||', 'Azure Key Vault|Microsoft.KeyVault/vaults|nope|x|', '__proto__|x|y|z']), []);
});
test('names: missing, repeated and carried over', () => {
    assert.deepEqual(nameErrors([BLOB, VAULT]), [undefined, undefined]);
    assert.match(nameErrors([{ ...BLOB, name: '' }])[0], /Enter/);
    assert.match(nameErrors([BLOB, { ...BLOB, name: 'SALDOUKSPRD001' }])[0], /Two endpoints/);
    const hit = { row: BLOB.row };
    assert.equal(nameFor({ ...hit, name: 'mystore' }, 'blob', []), 'mystore');
    assert.equal(nameFor(hit, 'blob', []), BLOB.row.example);
    assert.equal(nameFor(hit, 'blob_secondary', [{ ...BLOB, name: 'mystore' }]), 'mystore', 'the same account gets its next endpoint');
    assert.equal(nameFor(hit, 'blob', [BLOB]), '', 'the reader names the second account');
});
test('an endpoint survives the trip through a link', () => {
    for (const e of [BLOB, VAULT, endpoint('Microsoft.Web/staticSites', 'staticSites', 'stapp-1', 'privatelink.2.azurestaticapps.net')]) {
        assert.deepEqual(readEndpoints(DATA, [packEndpoint(e)]), [e]);
    }
});
test('each module the Terraform names is one of ours, for a type on the list', () => {
    const modules = JSON.parse(readFileSync(new URL('../../lib/generated/terraform-modules.json', import.meta.url), 'utf8')).modules;
    for (const [type, [name]] of Object.entries(TARGETS)) {
        assert.ok(DATA.rows.some((r) => r.type.toLowerCase() === type), type);
        assert.ok(modules.some((m) => m.name === name && m.provider === 'azurerm'), name);
    }
});

// The script that writes the data

const PAGE = `---
ms.date: 08/11/2026
---
## Commercial
> | Private link resource type | Subresource | Private DNS zone name | Public DNS zone forwarders |
> |---|---|---|---|
> | Azure Container Registry (Microsoft.ContainerRegistry/registries) | registry | privatelink.azurecr.io </br> {regionName}.data.privatelink.azurecr.io<sup>1</sup> | azurecr.io </br> {regionName}.data.azurecr.io |
> | Storage account (Microsoft.Storage/storageAccounts) | blob </br> blob_secondary | privatelink.blob.core.windows.net | blob.core.windows.net |
> | Azure Key Vault (Microsoft.KeyVault/managedHSMs) | managedhsm | privatelink.managedhsm.azure.net | managedhsm.azure.net
> | IoT (Microsoft.IoTCentral/IoTApps) | iotApp | privatelink.azure-devices.net | privatelink.azure-devices.net|
> | Storage account (Microsoft.Storage/storageAccounts) | blob </br> blob_secondary | privatelink.blob.core.windows.net | blob.core.windows.net |

<sup>1</sup>If you are using Azure Private DNS Zones, do not deploy this as an additional zone. DNS entries will be automatically added to the existing DNS Zone \`privatelink.azurecr.io\`.

## Government
> | Key Vault (Microsoft.KeyVault/vaults) | vault | privatelink.vaultcore.usgovcloudapi.net | vault.usgovcloudapi.net |
`;
const TERRAFORM = `    "microsoft.containerregistry/registries" = {
      "registry" = ["privatelink.azurecr.io"]
    }
    "microsoft.storage/storageaccounts" = {
      "blob"            = ["privatelink.blob.core.windows.net"]
      "blob_secondary"  = ["privatelink.wrong.core.windows.net"]
    }
  private_dns_zone_region_codes_builtin = {
    "uksouth"   = "uks"
`;

test('the page is read: three kinds of break, a missing last bar, footnotes, no other cloud and no repeat', () => {
    const rows = dnsRows(PAGE);
    assert.equal(rows.length, 4);
    assert.deepEqual(rows[0].zones, [{ name: 'privatelink.azurecr.io' }, { name: '{regionName}.data.privatelink.azurecr.io', note: 'acr' }]);
    assert.deepEqual(rows[1].subs, ['blob', 'blob_secondary']);
    assert.deepEqual(rows[2].forwarders, ['managedhsm.azure.net']);
    assert.deepEqual(rows[3].forwarders, ['azure-devices.net'], 'a forwarder is never a privatelink zone');
});
test('a changed footnote or an unreadable row stops the script', () => {
    assert.throws(() => dnsRows(PAGE.replace('do not deploy this', 'deploy this')), /footnote 1/);
    assert.throws(() => dnsRows(PAGE.replace('(Microsoft.KeyVault/managedHSMs)', '')), /cannot read the row/);
});
test('the file marks what the module looks up, and lists the services with no zone', () => {
    const resources = '| Private-link resource name | Resource type | Sub-resources |\n| ---- | ---- | ---- |\n| ACR | microsoft.containerregistry/Registries | registry |\n| Application Gateway | Microsoft.Network/applicationgateways | name |\n\n';
    const regions = { locals: { locations_cached: { value: [{ name: 'uksouth', displayName: 'UK South', metadata: { regionType: 'Physical' } }] } } };
    const { file } = buildFile({ dns: PAGE, resources, backup: 'GeoCode="UKSX" RegionName="UK South"', automation: '', regions, terraform: TERRAFORM }, {});
    assert.equal(file.changed, '2026-08-11');
    assert.deepEqual(file.rows.map((r) => r.module), [true, undefined, undefined, undefined], 'one wrong sub-resource is enough');
    assert.deepEqual(file.moduleGaps, ['uksouth']);
    assert.deepEqual(file.noZone, [{ service: 'Application Gateway', type: 'Microsoft.Network/applicationgateways' }]);
});
test('a difference between the module and the page is found', () => {
    const list = differences(dnsRows(PAGE), [['uksouth', 'UK South', 'uks', 'uks'], ['ukwest', 'UK West', 'ukw', 'cw']], moduleTable(TERRAFORM));
    assert.equal(list.length, 5, list.join('\n'));
    assert.match(list.join('\n'), /blob_secondary: the module has privatelink\.wrong/);
    assert.match(list.join('\n'), /ukwest: Azure Backup code ukw, and the module has none/);
});
test('regions: only physical ones, no subscription id, each with both codes', () => {
    const list = { locals: { locations_cached: { value: [
        { name: 'ukwest', displayName: 'UK West', id: '/subscriptions/00000000/x', metadata: { regionType: 'Physical' } },
        { name: 'uk', displayName: 'UK', id: '/subscriptions/00000000/x', metadata: { regionType: 'Logical' } },
        { name: 'eastusstg', displayName: 'East US STG', id: 'x', metadata: { regionType: 'Physical' } },
    ] } } };
    const automation = '### Support for Private Link\n| UK West | `https://<accountId>.webhook.cw.azure-automation.net` | cw |';
    assert.deepEqual(regionRows(list, 'GeoCode="UKW"	RegionName="UK West"', automation), [['ukwest', 'UK West', 'ukw', 'cw']]);
});
test('a file that lost rows or holds something odd is refused', () => {
    assert.deepEqual(problems(DATA, DATA), []);
    assert.ok(problems({ ...DATA, rows: DATA.rows.slice(0, 50) }, DATA).length);
    assert.ok(problems({ ...DATA, rows: [{ ...BLOB.row, zones: [{ name: 'a"b' }] }] }, undefined).length);
    assert.ok(problems({ ...DATA, changed: 'undefined-undefined-undefined' }, DATA).length);
});
test('the committed file: dates, notes that exist and nothing that names a subscription', () => {
    assert.ok(DATA.rows.length > 90 && DATA.regions.length > 50);
    for (const r of DATA.rows) for (const z of r.zones) if (z.note) assert.ok(CAUTIONS[z.note], z.note);
    assert.doesNotMatch(JSON.stringify(DATA), /subscriptions|[0-9a-f]{8}-[0-9a-f]{4}/);
});
