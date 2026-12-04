import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER, PHASE_EXPORT } from 'next/constants.js';
import configForPhase from '../../next.config.mjs';

const source = readFileSync(new URL('../../src/lib/localTrackingMode.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
function mode(env) {
  const context = { exports: {}, process: { env } };
  vm.runInNewContext(compiled, context);
  return context.exports.isLocalTrackingMode();
}

test('development command enables isolated GPS automatically', () => {
  const { env } = configForPhase(PHASE_DEVELOPMENT_SERVER);
  assert.equal(env.NEXT_PUBLIC_TRACKING_DATA_MODE, 'local-test');
  assert.equal(mode(env), true);
});

test('production build, start and export embed live GPS without user settings', () => {
  for (const phase of [PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER, PHASE_EXPORT, undefined]) {
    const { env } = configForPhase(phase);
    assert.equal(env.NEXT_PUBLIC_TRACKING_DATA_MODE, 'live');
    assert.equal(mode({ ...env, NODE_ENV: 'development' }), false);
  }
});

test('a stale hosting variable cannot turn a production build into a GPS test server', () => {
  const previous = process.env.NEXT_PUBLIC_TRACKING_DATA_MODE;
  try {
    process.env.NEXT_PUBLIC_TRACKING_DATA_MODE = 'local-test';
    assert.equal(configForPhase(PHASE_PRODUCTION_BUILD).env.NEXT_PUBLIC_TRACKING_DATA_MODE, 'live');
    assert.equal(configForPhase(PHASE_PRODUCTION_SERVER).env.NEXT_PUBLIC_TRACKING_DATA_MODE, 'live');
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_TRACKING_DATA_MODE;
    else process.env.NEXT_PUBLIC_TRACKING_DATA_MODE = previous;
  }
});

test('missing, misspelled or unknown configuration defaults to live', () => {
  for (const value of [undefined, '', 'test', 'development', 'LIVE', 'live']) {
    assert.equal(mode({ NEXT_PUBLIC_TRACKING_DATA_MODE: value }), false);
  }
});
