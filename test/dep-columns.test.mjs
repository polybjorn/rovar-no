import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const board = readFileSync(new URL('../src/components/DepartureBoard.astro', import.meta.url), 'utf8');

test('the two direction boxes are not stretched to each other', () => {
  const rule = board.match(/\.dep-columns\s*\{([^}]*grid-template-columns:\s*1fr 1fr[^}]*)\}/);
  assert.ok(rule, 'no .dep-columns rule found in DepartureBoard.astro');
  assert.match(rule[1], /align-items:\s*start/);
});
