'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');

const workflow = readFileSync(join(__dirname, '../.forgejo/workflows/lighthouse-budgets.yml'), 'utf8');
const generator = workflow.match(/<<'JS'\n([\s\S]*?)\n\s*JS\n/)[1];

function floorFor(collect, level = 'error') {
  const cwd = mkdtempSync(join(tmpdir(), 'speed-floor-'));
  writeFileSync(join(cwd, 'lighthouserc.json'), JSON.stringify({ ci: { collect } }));
  return spawnSync(process.execPath, ['-'], {
    cwd,
    input: generator,
    encoding: 'utf8',
    env: { ...process.env, FLOOR_LEVEL: level, FLOOR_RUNS: '3' },
  });
}

test('measures the pages of the site as a phone, whatever the site itself emulates', () => {
  const url = ['http://localhost/index.html'];
  const result = floorFor({
    staticDistDir: './dist',
    url,
    numberOfRuns: 1,
    settings: { preset: 'desktop', formFactor: 'desktop', throttlingMethod: 'provided', chromeFlags: '--no-sandbox' },
  });
  const { collect } = JSON.parse(result.stdout).ci;
  assert.deepEqual(collect, {
    staticDistDir: './dist',
    url,
    numberOfRuns: 3,
    settings: { chromeFlags: '--no-sandbox' },
  });
});

test('fails or warns on the median largest contentful paint above 2.5 seconds', () => {
  for (const level of ['error', 'warn']) {
    const { assertions } = JSON.parse(floorFor({}, level).stdout).ci.assert;
    assert.deepEqual(assertions['largest-contentful-paint'], [
      level,
      { maxNumericValue: 2500, aggregationMethod: 'median-run' },
    ]);
  }
});

test('judges blocking time on the best run, so one stall on a busy runner fails nobody', () => {
  const { assertions } = JSON.parse(floorFor({}).stdout).ci.assert;
  assert.deepEqual(assertions['total-blocking-time'], [
    'error',
    { maxNumericValue: 200, aggregationMethod: 'optimistic' },
  ]);
});

test('refuses an unknown level instead of passing every site', () => {
  assert.notEqual(floorFor({}, 'eror').status, 0);
});
