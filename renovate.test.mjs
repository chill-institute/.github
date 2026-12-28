import assert from 'node:assert/strict';
import { getConfig } from './node_modules/renovate/dist/config/defaults.js';
import { mergeChildConfig } from './node_modules/renovate/dist/config/utils.js';
import { applyPackageRules } from './node_modules/renovate/dist/util/package-rules/index.js';
import preset from './renovate-config.json' with { type: 'json' };

const config = mergeChildConfig(getConfig(), preset);
const sunday = ['* 0-5 * * 0'];
const anytime = ['at any time'];
assert.equal(config.timezone, 'UTC');
assert.equal(config.osvVulnerabilityAlerts, true);
assert.deepEqual(config.vulnerabilityAlerts.schedule, []);
assert.equal(config.vulnerabilityAlerts.prCreation, 'immediate');
assert.equal(config.lockFileMaintenance.enabled, true);
assert.deepEqual(config.lockFileMaintenance.schedule, sunday);

async function update(depName, updateType, manager = 'github-actions', datasource = 'github-tags') {
  const dependency = await applyPackageRules({ ...config, manager, datasource, depName, packageName: depName });
  return applyPackageRules({ ...dependency, updateType });
}

for (const runtime of ['node', 'python']) {
  for (const type of ['minor', 'patch']) {
    const fix = await update(runtime, type, 'mise');
    assert.deepEqual(fix.schedule, anytime);
    assert.equal(fix.minimumReleaseAge, null);
  }
  const major = await update(runtime, 'major', 'mise');
  assert.deepEqual(major.schedule, sunday);
  assert.equal(major.dependencyDashboardApproval, true);
  assert.equal(major.automerge, false);
}
for (const type of ['pin', 'pinDigest']) {
  assert.deepEqual((await update('actions/checkout', type)).schedule, anytime);
}
assert.deepEqual((await update('actions/checkout', 'digest')).schedule, sunday);
assert.equal((await update('chill-institute/.github', 'pinDigest')).automerge, false);
const provider = await update('example/provider', 'minor', 'terraform', 'terraform-provider');
assert.equal(provider.automerge, false);
assert.equal(provider.minimumReleaseAge, '7 days');
const tools = await update('vite-plus', 'patch', 'npm', 'npm');
assert.deepEqual(tools.schedule, sunday);
assert.equal(tools.internalChecksFilter, 'strict');
assert.equal(tools.prCreation, 'immediate');
