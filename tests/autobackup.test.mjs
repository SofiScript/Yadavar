import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SNAPSHOTS, trimSnapshots, countActiveReminders } from '../js/autobackup.js';

test('trimSnapshots keeps the newest entries first and caps at the limit', () => {
  const entries = Array.from({ length: 14 }, (_, i) => ({ id: i + 1, at: 1000 + i }));
  const kept = trimSnapshots(entries, MAX_SNAPSHOTS);
  assert.equal(kept.length, 10);
  assert.deepEqual(kept.map((e) => e.id), [14, 13, 12, 11, 10, 9, 8, 7, 6, 5]);
  assert.equal(kept[0].id, 14);
});

test('trimSnapshots respects a custom max and ignores malformed entries', () => {
  const kept = trimSnapshots([
    { id: 'old', at: 10 },
    null,
    { id: 'bad', at: 'not-a-number' },
    { id: 'new', at: 30 },
    { id: 'mid', at: 20 },
  ], 2);
  assert.deepEqual(kept.map((e) => e.id), ['new', 'mid']);
});

test('trimSnapshots returns an empty array for non-arrays or zero limit', () => {
  assert.deepEqual(trimSnapshots(null), []);
  assert.deepEqual(trimSnapshots([{ id: 1, at: 1 }], 0), []);
});

test('countActiveReminders counts only status 0 reminders from a snapshot string', () => {
  const snap = JSON.stringify({
    reminders: [{ status: 0 }, { status: 0 }, { status: 1 }, { status: 2 }],
  });
  assert.equal(countActiveReminders(snap), 2);
  assert.equal(countActiveReminders('{broken'), 0);
  assert.equal(countActiveReminders({ reminders: [{ status: 0 }] }), 1);
  assert.equal(countActiveReminders('{}'), 0);
});
