import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const entrySourceUrl = new URL('../bin/vsk.mjs', import.meta.url);
const diagnoseSourceUrl = new URL('../commands/diagnose.mjs', import.meta.url);

test('Gemini API key is sent in a header rather than the request URL', () => {
  const queryStringCredential = ['generateContent', '?key='].join('');
  const source = fs.readFileSync(diagnoseSourceUrl, 'utf8');

  assert.equal(source.includes(queryStringCredential), false);
  assert.match(source, /['"]x-goog-api-key['"]\s*:\s*apiKey/);
});

test('CLI entrypoint does not retain a duplicate Gemini request implementation', () => {
  const source = fs.readFileSync(entrySourceUrl, 'utf8');
  assert.equal(source.includes('function queryAiExplain'), false);
});
