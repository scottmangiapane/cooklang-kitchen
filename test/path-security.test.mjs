import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveExistingWithin } from '../path-security.mjs';

// The resolver returns canonical paths, so canonicalize the sandbox too
// (on macOS, os.tmpdir() is under /var, a symlink to /private/var).
const sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cooklang-path-security-')));
const root = path.join(sandbox, 'recipes');
const safe = path.join(root, 'safe.cook');
const secret = path.join(sandbox, 'secret.txt');
fs.mkdirSync(root);
fs.writeFileSync(safe, 'salt @salt{1%tsp}');
fs.writeFileSync(secret, 'DO NOT SERVE');

test.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));

test('allows existing files inside the root only', () => {
  assert.equal(resolveExistingWithin(root, safe), safe);
  assert.equal(resolveExistingWithin(root, secret), null);
  assert.equal(resolveExistingWithin(root, path.join(root, '..', 'secret.txt')), null);
  assert.equal(resolveExistingWithin(root, path.join(root, 'missing.cook')), null);
});

test('follows links that stay inside the root and rejects those that leave it', () => {
  fs.symlinkSync(safe, path.join(root, 'internal.cook'));
  fs.symlinkSync(secret, path.join(root, 'external.txt'));
  assert.equal(resolveExistingWithin(root, path.join(root, 'internal.cook')), safe);
  assert.equal(resolveExistingWithin(root, path.join(root, 'external.txt')), null);
});

test('fails closed when the root is missing', () => {
  assert.equal(resolveExistingWithin(path.join(sandbox, 'missing'), safe), null);
});
