import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
    bucketLabel,
    displayGroupLabel,
    groupBuckets,
    panelLabel,
    percentLabel,
    resetDetails,
    resetLabel,
    selectPanelBucket,
    sourceLabel,
    updatedLabel,
    windowLabel,
} from '../usageView.js';

const buckets = [
    {id: 'short', group: 'Premium', name: 'Session', window: '5h', remaining: 0.8},
    {id: 'weekly', group: 'Premium', name: 'Weekly', window: 'weekly', remaining: 0},
    {id: 'other-weekly', group: 'Standard', name: 'Weekly', window: 'weekly', remaining: 0.625},
    {id: 'other-short', group: 'Standard', name: 'Session', window: '5h', remaining: 0.98493},
    {id: 'weekly-only', group: 'Separate model', name: 'Weekly', window: 'weekly', remaining: 1},
];
assert.deepEqual(groupBuckets(buckets).map(group => group.name), ['Premium', 'Standard', 'Separate model']);
assert.deepEqual(groupBuckets(buckets)[1].buckets, [buckets[2], buckets[3]]);

// Panel label only shows concise integer percentage + mode (like codex extension)
assert.equal(panelLabel(buckets), '80% left');
assert.equal(panelLabel(buckets, 'weekly'), '0% left');
assert.equal(panelLabel(buckets, 'weekly', 'all', 'used'), '100% used');
assert.equal(panelLabel(buckets, 'missing'), '80% left');
assert.equal(panelLabel([]), '--');
assert.equal(panelLabel([], 'missing'), '--');
assert.equal(panelLabel(buckets, '', 'all'), '0% left');
assert.equal(panelLabel([buckets[2], buckets[4]]), '63% left');
assert.equal(panelLabel(buckets.slice(0, 2), '', '5h', 'used'), '20% used');
assert.equal(selectPanelBucket(buckets, '', '5h').id, 'short');
assert.equal(selectPanelBucket(buckets, '', 'all').id, 'weekly');
assert.equal(selectPanelBucket(buckets, 'other-weekly').id, 'other-weekly');

const cliBuckets = [
    {id: 'cli:3p-5h', group: 'CLI quota · 3p', name: '3p-5h', window: '5h', remaining: 1},
    {id: 'cli:3p-weekly', group: 'CLI quota · 3p', name: '3p-weekly', window: 'weekly', remaining: 0.498844},
    {id: 'cli:gemini-5h', group: 'CLI quota · gemini', name: 'gemini-5h', window: '5h', remaining: 0.9201},
    {id: 'cli:gemini-weekly', group: 'CLI quota · gemini', name: 'gemini-weekly', window: 'weekly', remaining: 0.8762},
    {id: 'cli:gemini-argon-wtu-weekly', group: 'CLI quota · gemini-argon-wtu', name: 'gemini-argon-wtu-weekly', window: 'weekly', remaining: 0},
];
assert.equal(panelLabel(cliBuckets, 'cli:gemini-5h'), '92% left');
assert.equal(panelLabel(cliBuckets, 'cli:gemini-weekly'), '88% left');
assert.equal(panelLabel(cliBuckets, 'cli:3p-weekly'), '50% left');
assert.equal(panelLabel(cliBuckets), '92% left');
assert.equal(panelLabel(cliBuckets.slice(2, 4)), '92% left');
assert.equal(panelLabel(cliBuckets.slice(2, 4), '', 'all'), '88% left');
assert.equal(panelLabel([{id: 'cli:gemini-pro', group: 'CLI model quota (window not provided)', name: 'gemini-pro', window: 'unknown', remaining: 0.425}], 'cli:gemini-pro'), '43% left');

assert.equal(displayGroupLabel('CLI quota · gemini'), 'Gemini');
assert.equal(displayGroupLabel('CLI quota · 3p'), 'Claude/GPT');
assert.equal(displayGroupLabel('3p'), 'Claude/GPT');
assert.equal(displayGroupLabel('Premium'), 'Premium');
assert.equal(bucketLabel(buckets[0]), 'Premium · 5h');
assert.equal(bucketLabel(cliBuckets[0]), 'Claude/GPT · 5h');
assert.equal(bucketLabel(cliBuckets[1]), 'Claude/GPT · Weekly');
assert.equal(bucketLabel(cliBuckets[2]), 'Gemini · 5h');
assert.equal(windowLabel({name: 'Daily limit', window: 'daily'}), 'daily');
assert.equal(windowLabel({name: 'Model quota', window: 'unknown'}), 'Model quota');
assert.equal(windowLabel({name: 'Model quota'}), 'Model quota');

assert.equal(percentLabel(0), '0% left');
assert.equal(percentLabel(1), '100% left');
assert.equal(percentLabel(1, 'used'), '0% used');
assert.equal(percentLabel(0, 'used'), '100% used');
assert.equal(percentLabel(0.425), '43% left');
assert.equal(percentLabel(0.498844), '50% left');
assert.equal(percentLabel(0.1), '10% left');

const now = Date.parse('2026-11-22T00:00:00Z');
assert.equal(resetLabel(null, now), 'Reset time unavailable');
assert.equal(resetLabel('bad', now), 'Reset time unavailable');
assert.equal(resetLabel('2026-11-21T00:00:00Z', now), 'Reset due — refresh to confirm');
assert.equal(resetLabel('2026-11-22T00:00:01Z', now), 'Resets in 1m');
assert.equal(resetLabel('2026-11-22T05:20:00Z', now), 'Resets in 5h 20m');
assert.equal(resetLabel('2026-11-25T03:00:00Z', now), 'Resets in 3d 3h');
assert.equal(resetDetails(null, now), 'Reset time unavailable');
assert.equal(resetDetails('bad', now), 'Reset time unavailable');
assert.match(resetDetails('2026-11-22T05:20:00Z', now), /^Resets in 5h 20m · /);

const metadata = JSON.parse(readFileSync(new URL('../metadata.json', import.meta.url)));
assert.equal(metadata.uuid, 'antigravity-usage-indicator@stone.dev');
assert.equal(metadata['settings-schema'], 'org.gnome.shell.extensions.antigravity-usage-indicator');
assert.deepEqual(metadata['shell-version'], ['45', '46', '47', '48', '49', '50', '51']);

assert.equal(sourceLabel({source: 'cli'}), 'CLI (latest session)');
assert.equal(sourceLabel({source: 'summary', sourcePid: 123}), 'PID 123');
assert.equal(sourceLabel({source: 'import'}), 'Imported response (manual capture)');
assert.equal(updatedLabel('2026-11-23T00:00:00Z'),
    new Date('2026-11-23T00:00:00Z').toLocaleString([], {dateStyle: 'short', timeStyle: 'short'}));
console.log('View and metadata tests passed');
