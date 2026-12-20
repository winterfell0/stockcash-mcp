import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

test('release excludes private deployment settings and signing material', t => {
  if (!existsSync('.git')) return t.skip('source archive');
  const names = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0');
  const privateFile = /(^|\/)(keys\/|\.deploy\..*\.toml$|\.dev\.vars(?:\..*)?$|\.env(?:\..*)?$|[^/]*\.(?:pem|p12|pfx)$)/i;
  assert.deepEqual(names.filter(n => privateFile.test(n) && !n.endsWith('.example')), []);
});
