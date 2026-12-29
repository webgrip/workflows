'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { existsSync, mkdtempSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { parse } = require('yaml');

const action = parse(
  readFileSync(join(__dirname, '../.forgejo/composite-actions/pick-release/action.yml'), 'utf8'),
);
const pick = action.runs.steps.find((step) => step.id === 'pick').run;

function pickFrom(tags, requested = '') {
  const root = mkdtempSync(join(tmpdir(), 'pick-release-'));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', '-c', 'commit.gpgsign=false', ...args], {
      cwd: root,
    });
  git('init', '--quiet', '--bare', 'remote.git');
  git('init', '--quiet', 'seed');
  git('-C', 'seed', 'commit', '--quiet', '--allow-empty', '-m', 'chore: seed');
  for (const tag of tags) git('-C', 'seed', '-c', 'tag.gpgsign=false', 'tag', tag);
  git('-C', 'seed', 'push', '--quiet', '--tags', join(root, 'remote.git'), 'HEAD:refs/heads/main');
  git('init', '--quiet', 'work');
  git('-C', 'work', 'remote', 'add', 'origin', join(root, 'remote.git'));
  const outputs = join(root, 'outputs');
  const result = spawnSync('bash', ['-eo', 'pipefail', '-c', pick], {
    cwd: join(root, 'work'),
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: root, GITHUB_OUTPUT: outputs, REQUESTED: requested },
  });
  return { ...result, output: existsSync(outputs) ? readFileSync(outputs, 'utf8').trim() : '' };
}

test('takes the newest release by version, not by name', () => {
  assert.equal(pickFrom(['v0.0.0', 'v0.9.0', 'v0.10.0']).output, 'tag=v0.10.0');
});

test('takes the release that was asked for, so an older one can go back live', () => {
  assert.equal(pickFrom(['v0.1.0', 'v0.2.0'], 'v0.1.0').output, 'tag=v0.1.0');
});

test('skips release candidates and other tags', () => {
  assert.equal(pickFrom(['v0.1.0', 'v0.2.0-rc.1', 'vendor-1']).output, 'tag=v0.1.0');
});

test('fails on a release that does not exist', () => {
  for (const requested of ['v0.3.0', 'v0', '.*', '-x']) {
    const result = pickFrom(['v0.1.0'], requested);
    assert.notEqual(result.status, 0, requested);
    assert.equal(result.output, '');
  }
});

test('fails while nothing was released yet', () => {
  for (const tags of [[], ['v0.0.0']]) assert.notEqual(pickFrom(tags).status, 0);
});
