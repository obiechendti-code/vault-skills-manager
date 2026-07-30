import test from 'node:test';
import assert from 'node:assert/strict';

import { scanText } from '../check-secrets.mjs';

test('secret scanner accepts ordinary source text', () => {
  assert.deepEqual(scanText('const mode = "production";'), []);
});

test('secret scanner detects representative credential formats without returning values', () => {
  const awsKey = ['AKIA', 'ABCDEFGHIJKLMNOP'].join('');
  const privateKeyHeader = ['-----BEGIN ', 'PRIVATE KEY-----'].join('');
  const findings = scanText(`key=${awsKey}\n${privateKeyHeader}`);

  assert.deepEqual(
    findings.map(({ rule, line }) => ({ rule, line })),
    [
      { rule: 'aws-access-key', line: 1 },
      { rule: 'private-key', line: 2 }
    ]
  );
  assert.equal(findings.some(finding => 'value' in finding), false);
});

test('secret scanner detects an opaque value assigned to a secret-like variable', () => {
  const opaqueValue = ['Ab3dEf6h', 'Jk9mNp2q', 'Rs5vWx8z'].join('');
  const findings = scanText(`SERVICE_TOKEN="${opaqueValue}"`);

  assert.deepEqual(findings, [
    { rule: 'generic-secret-assignment', line: 1 }
  ]);
});
