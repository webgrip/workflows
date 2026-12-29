'use strict';

const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { after, before, test } = require('node:test');
const { parse } = require('yaml');

const read = (path) => readFileSync(join(__dirname, '..', path), 'utf8');
const { jobs } = parse(read('.forgejo/workflows/cloudflare-deploy.yml'));
const edgeVerify = parse(read('.forgejo/composite-actions/edge-verify/action.yml'));

const RELEASE = 'v1.4.0';
const UNKNOWN_TAG = `No deployable version found with tag "${RELEASE}".`;

const stepNamed = (job, name) => {
  const step = jobs[job].steps.find((candidate) => candidate.name === name);
  assert.ok(step, `${job} has no step "${name}"`);
  return step;
};
const positionOf = (job, name) => jobs[job].steps.indexOf(stepNamed(job, name));

function executable(directory, name, script) {
  const path = join(directory, name);
  writeFileSync(path, script);
  chmodSync(path, 0o755);
}

function runWithWrangler(script, { env = {}, wranglerSays = '', wranglerExits = 0 } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'cloudflare-staging-'));
  const calls = join(cwd, 'calls');
  const outputs = join(cwd, 'outputs');
  executable(
    cwd,
    'pnpm',
    `#!/bin/sh
echo "$*" >> "${calls}"
echo '${wranglerSays}'
case "$*" in *'triggers deploy'*) [ -d build/site ] || exit 1 ;; esac
exit ${wranglerExits}
`,
  );
  const result = spawnSync('bash', ['-eo', 'pipefail', '-c', script], {
    cwd,
    encoding: 'utf8',
    env: {
      PATH: `${cwd}:${process.env.PATH}`,
      GITHUB_OUTPUT: outputs,
      GITHUB_STEP_SUMMARY: join(cwd, 'summary'),
      VERSION_TAG: RELEASE,
      STAGING_ENV: 'staging',
      STAGING_URL: 'https://staging.example.org',
      WRANGLER_ENV: '',
      ASSETS_DIRECTORY: 'build/site',
      ...env,
    },
  });
  const linesOf = (path) => (existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n') : []);
  return { ...result, calls: linesOf(calls), outputs: linesOf(outputs) };
}

const lookUp = (options) => runWithWrangler(stepNamed('cfstaging', 'Look for this release').run, options);

test('a release whose version was uploaded before counts as staged', () => {
  assert.deepEqual(lookUp().outputs, ['staged=true']);
});

test('a release without an uploaded version still has to be staged', () => {
  const result = lookUp({ wranglerExits: 1, wranglerSays: UNKNOWN_TAG });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.outputs, ['staged=false']);
});

test('a site that was never live is staged, and nothing is uploaded to the Worker it does not have', () => {
  const result = lookUp({ wranglerExits: 1, wranglerSays: 'Not here [code: 10007]' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.outputs, ['staged=false', 'live=false']);
  assert.match(result.stdout, /::warning::/);
  assert.equal(
    stepNamed('cfstaging', 'Upload the same build for production').if,
    "steps.release.outputs.staged == 'false' && steps.release.outputs.live != 'false'",
  );
});

test('a lookup that fails for another reason stops the job', () => {
  const result = lookUp({ wranglerExits: 1, wranglerSays: 'Authentication error' });
  assert.notEqual(result.status, 0);
  assert.deepEqual(result.outputs, []);
});

test('the lookup changes nothing on Cloudflare', () => {
  for (const call of lookUp().calls) assert.match(call, /--dry-run/);
});

test('staging refuses to run without a release tag or a hostname', () => {
  for (const missing of ['VERSION_TAG', 'STAGING_URL']) {
    const result = lookUp({ env: { [missing]: '' } });
    assert.notEqual(result.status, 0, `${missing} may not be empty`);
    assert.deepEqual(result.calls, []);
  }
});

test('the staging Worker gets the release before production has a version to promote', () => {
  const order = [
    'Look for this release',
    'Build',
    'Deploy to the staging Worker',
    'Verify staging',
    'Upload the same build for production',
  ].map((name) => positionOf('cfstaging', name));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test('a release is built once', () => {
  assert.equal(jobs.cfstaging.steps.filter((step) => step.run === '${{ inputs.build-command }}').length, 1);
  assert.equal(jobs.cfpromote.steps.filter((step) => step.run === '${{ inputs.build-command }}').length, 0);
});

test('a staged release is left alone when its job runs again', () => {
  for (const name of [
    'Build',
    'Deploy to the staging Worker',
    'Verify staging',
  ]) {
    assert.equal(stepNamed('cfstaging', name).if, "steps.release.outputs.staged == 'false'", name);
  }
});

test('the staging deploy goes to the staging environment', () => {
  const { status, calls } = runWithWrangler(stepNamed('cfstaging', 'Deploy to the staging Worker').run);
  assert.equal(status, 0);
  assert.deepEqual(calls, [
    `exec wrangler deploy --env staging --tag ${RELEASE} --message release ${RELEASE}`,
  ]);
});

test('the production version is uploaded and not deployed', () => {
  const { status, calls } = runWithWrangler(stepNamed('cfstaging', 'Upload the same build for production').run);
  assert.equal(status, 0);
  assert.deepEqual(calls, [`exec wrangler versions upload --tag ${RELEASE} --message release ${RELEASE}`]);
});

test('a promote deploys the tagged version and then applies the routes of that release', () => {
  const { status, calls } = runWithWrangler(stepNamed('cfpromote', 'Deploy the staged version').run);
  assert.equal(status, 0);
  assert.deepEqual(calls, [
    `exec wrangler versions deploy --version-tag ${RELEASE}@100% --message promote ${RELEASE} --yes`,
    'exec wrangler triggers deploy',
  ]);
});

test('a promote without the tagged version leaves the routes alone', () => {
  const { status, calls } = runWithWrangler(stepNamed('cfpromote', 'Deploy the staged version').run, {
    wranglerExits: 1,
    wranglerSays: UNKNOWN_TAG,
  });
  assert.notEqual(status, 0);
  assert.equal(calls.length, 1);
});

test('search engines are kept out of staging and let into production', () => {
  assert.match(stepNamed('cfstaging', 'Verify staging').with.indexing, /'noindex'/);
  assert.match(stepNamed('cfpromote', 'Verify the live edge').with.indexing, /'index'/);
});

const SITE = `
const { createServer } = require('node:http');
const server = createServer((request, response) => {
  if (request.headers.host.startsWith('localhost')) response.setHeader('X-Robots-Tag', 'noindex');
  response.end('ok');
});
server.listen(0, () => console.log(server.address().port));
`;
let site;
let port;

before(async () => {
  site = spawn(process.execPath, ['-e', SITE], { stdio: ['ignore', 'pipe', 'inherit'] });
  port = await new Promise((resolve) => site.stdout.once('data', (chunk) => resolve(String(chunk).trim())));
});
after(() => site.kill());

function verifyIndexing(host, indexing) {
  const bin = mkdtempSync(join(tmpdir(), 'edge-verify-'));
  mkdirSync(join(bin, 'site'));
  executable(bin, 'sleep', '#!/bin/sh\nexit 0\n');
  return spawnSync('bash', ['-c', edgeVerify.runs.steps[0].run], {
    cwd: join(bin, 'site'),
    encoding: 'utf8',
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      ORIGIN: `http://${host}:${port}`,
      PROBE: '/',
      PROBE_EXPECT: '200',
      SMOKE_PATHS: '',
      NOT_FOUND_PATH: '',
      CHECK_REDIRECTS: 'false',
      INDEXING: indexing,
    },
  });
}

test('edge-verify tells a hidden site from an indexable one', () => {
  assert.equal(verifyIndexing('localhost', 'noindex').status, 0);
  assert.equal(verifyIndexing('127.0.0.1', 'index').status, 0);
  assert.notEqual(verifyIndexing('127.0.0.1', 'noindex').status, 0);
  assert.notEqual(verifyIndexing('localhost', 'index').status, 0);
});

test('edge-verify leaves indexing alone when nobody asks', () => {
  assert.equal(verifyIndexing('localhost', '').status, 0);
  assert.equal(edgeVerify.inputs.indexing.default, '');
});
