'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');

const workflow = readFileSync(join(__dirname, '../.forgejo/workflows/lighthouse-budgets.yml'), 'utf8');
const generator = workflow.match(/<<'JS'\n([\s\S]*?)\n\s*JS\n/)[1];

function floorFor(collect, level = 'error', cpuWaitPercent = '', page = '') {
  const cwd = mkdtempSync(join(tmpdir(), 'speed-floor-'));
  writeFileSync(join(cwd, 'lighthouserc.json'), JSON.stringify({ ci: { collect } }));
  return spawnSync(process.execPath, ['-'], {
    cwd,
    input: generator,
    encoding: 'utf8',
    env: { ...process.env, FLOOR_LEVEL: level, FLOOR_RUNS: '3', CPU_WAIT_PERCENT: cpuWaitPercent, PAGE: page },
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

test('measures one page at a time when a page is given', () => {
  const url = ['http://localhost/index.html', 'http://localhost/about.html'];
  const { collect } = JSON.parse(floorFor({ url }, 'error', '', url[1]).stdout).ci;
  assert.deepEqual(collect.url, [url[1]]);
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

test('only warns about load times when work waited for the processor half of the time or more', () => {
  const levelsAt = (percent) => {
    const { assertions } = JSON.parse(floorFor({}, 'error', percent).stdout).ci.assert;
    return Object.fromEntries(Object.entries(assertions).map(([audit, [level]]) => [audit, level]));
  };
  const strict = {
    'largest-contentful-paint': 'error',
    'cumulative-layout-shift': 'error',
    'total-blocking-time': 'error',
    'resource-summary:script:size': 'error',
    'resource-summary:font:size': 'error',
    'resource-summary:total:size': 'error',
  };
  assert.deepEqual(levelsAt(''), strict);
  assert.deepEqual(levelsAt('49'), strict);
  assert.deepEqual(levelsAt('50'), {
    ...strict,
    'largest-contentful-paint': 'warn',
    'total-blocking-time': 'warn',
  });
});

test('refuses an unknown level instead of passing every site', () => {
  assert.notEqual(floorFor({}, 'eror').status, 0);
});
