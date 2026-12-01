import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveAppearance, appearancePatch } from '../src/appearance.mjs';
test('removed glass preferences have no effect and system reduced motion takes priority', () => {
  assert.deepEqual(resolveAppearance({ liquidGlass: true }, {}, true), { motion: 'system', reducedMotion: false, sidebarLayout: 'vertical' });
  assert.equal(resolveAppearance({ motion: 'system' }, { reducedMotion: true }, true).reducedMotion, true);
  assert.equal(resolveAppearance({ motion: 'reduced' }, {}, true).reducedMotion, true);
  assert.equal(resolveAppearance({ sidebarLayout: 'horizontal' }).sidebarLayout, 'horizontal');
});
test('UI preferences accept only the intended values', () => {
  const patch = { cloneStorage: 'temporary', motion: 'system', sidebarLayout: 'horizontal' };
  assert.deepEqual(appearancePatch(patch), patch);
  for (const value of [null, [], { liquidGlass: 'yes' }, { cloneStorage: '../files' }, { motion: 'always' }, { themeSource: 'anything' }, { sidebarLayout: 'diagonal' }]) assert.throws(() => appearancePatch(value));
});
