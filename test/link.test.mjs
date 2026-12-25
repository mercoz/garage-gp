import test from 'node:test';
import assert from 'node:assert/strict';
import { codeFor, newKeys, publicText, seal, sharedKey, unseal } from '../link.js';

test('phone and TV share a key, and nobody else can read the game', async () => {
  const [tv, phone, other] = await Promise.all([newKeys(), newKeys(), newKeys()]);
  const box = await seal(await sharedKey(phone, await publicText(tv)), { n: 1, g: { name: 'Zoë' } });
  assert.deepEqual(await unseal(await sharedKey(tv, await publicText(phone)), box), { n: 1, g: { name: 'Zoë' } });
  assert.ok(!JSON.stringify(box).includes('Zo'));
  await assert.rejects(async () => unseal(await sharedKey(other, await publicText(phone)), box));
});
test('the TV code is six digits and fixed for a key', async () => {
  const pub = await publicText(await newKeys());
  assert.match(await codeFor(pub), /^[1-9]\d{5}$/);
  assert.equal(await codeFor(pub), await codeFor(pub));
});
