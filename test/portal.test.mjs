// Vectors: known-answer and real captured packets from burkben/HotWheelsID (MIT).
import test from 'node:test';
import assert from 'node:assert/strict';
import { crc8, deriveSessionKey, decompress, Session, parseMessage, command, hex, unhex } from '../portal.js';

const b64u = (u) => Buffer.from(u).toString('base64url');
async function fixedPair(scalar, compressed) {
  const p = decompress(unhex(compressed));
  const jwk = { kty: 'EC', crv: 'P-256', x: b64u(p.slice(1, 33)), y: b64u(p.slice(33)), ext: true };
  const d = new Uint8Array(32); d[30] = scalar >> 8; d[31] = scalar;
  const alg = { name: 'ECDH', namedCurve: 'P-256' };
  return { publicKey: await crypto.subtle.importKey('jwk', jwk, alg, true, []),
    privateKey: await crypto.subtle.importKey('jwk', { ...jwk, d: b64u(d) }, alg, false, ['deriveBits']) };
}
const PUB = '026780c5fc70275e2c7061a0e7877bb174deadeb9887027f3fa83654158ba7f50c';
const TOKEN = unhex('0153594e5448455449432d544f4b454e303030303030303030030794e3e968325a26fb433d20e305d24b6a5032e87fb0abc035f2b8a448c9abf2' + '0000000000000198967f' + '00'.repeat(64) + '11223344');
const ascii = (s) => new TextEncoder().encode(s);

test('crc8', () => assert.equal(crc8(ascii('123456789')), 0xfb));
test('session key derivation', async () => {
  assert.equal(hex(await deriveSessionKey(Uint8Array.from({ length: 32 }, (_, i) => i))), 'f579f3d6caee3e91f5f9c606e3b4ddcd');
});
test('handshake and first frame match the reference', async () => {
  const s = new Session({ keyPair: await fixedPair(42, PUB), salt: unhex('05060708') });
  assert.equal(hex(await s.start(TOKEN)), PUB + '05060708');
  assert.equal(hex(s.key), 'f5628a946e9b7c06e8ee53e38bd3b02a');
  assert.equal(hex(await s.encrypt(ascii('ping'))), '7e000000010005254a3e0acc7c');
});
test('receives fragmented, noisy and back-to-back frames', async () => {
  const make = (salt, peer) => Object.assign(new Session({ salt: unhex(salt) }), { key: unhex('00112233445566778899aabbccddeeff'), peerSalt: unhex(peer) });
  const a = make('01020304', 'aabbccdd'), b = make('aabbccdd', '01020304');
  const f1 = await a.encrypt(ascii('hello portal')), f2 = await a.encrypt(ascii('two'));
  assert.equal(hex(f1), '7e00000001000d1debea3a6f866a99c0a2a9ecaac9');
  const stream = [0, 0x7e, 1, ...f1, ...f2];
  const got = [];
  for (const byte of stream) got.push(...await b.feed([byte]));
  assert.deepEqual(got.map((g) => new TextDecoder().decode(g)), ['hello portal', 'two']);
});
test('real packets', () => {
  const beat = parseMessage(unhex('1a1a082a10071d0000803f200228003801400b48225205312e302e39'));
  assert.deepEqual(beat.info, { battery: 1, mode: 'Normal', firmware: '1.0.9' });
  const on = parseMessage(unhex('08c0c00d127f0802127b0a07042a7ea2f1628010001a2c91012855027069642e6d617474656c2f41514242726c356241414147414630544b5a63454b6e366938574b412240e073d4be90cff1c5268d1121f028538ffddd07209b31e51fc24100c91ff9605919d02dda5130a9213e248e1465eee93a1222ba376a861956017ddae79305490e'));
  assert.deepEqual(on.event, { type: 'CarOn', car: { uid: '042A7EA2F16280', toy: 1101946459 } });
  assert.equal(parseMessage(unhex('08fbef0d120d080312090a07042a7ea2f16280')).event.type, 'CarOff');
  const pass = parseMessage(unhex('089af40d122f080412090a07042a7ea2f162801a2008f9f00d157e54183f1880b3feffffffffffff0120d0aa0528e08b0a3080e70f')).event;
  assert.equal(pass.type, 'DriveBy');
  assert.equal(pass.speed.mph.toFixed(2), '85.19');
  assert.deepEqual(pass.speed.gates, [-26240, 87376, 165344, 258944]);
});
test('command encoding', () => assert.equal(hex(command(4, 300)), '08ac0212020804'));
