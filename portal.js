// Hot Wheels id Race Portal, newer "MPID" firmware (no -000c service).
// Protocol research: Mitch Capper, mtxmiller and burkben. See NOTICE.md.

const uuid = (n, s = '000a') => `af0a6ec7-${n}-${s}-84a0-91559fc6f0de`;
export const SERVICE = uuid('0001');
const TXRX = uuid('0002'), FACTORY = uuid('0003'), SESSION = uuid('0004');

export const EVENT = { 1: 'LowBattery', 2: 'CarOn', 3: 'CarOff', 4: 'DriveBy', 5: 'CarHistory',
  6: 'AccessoryAttached', 7: 'AccessoryDetached', 8: 'AccessoryIdentified',
  9: 'GateABlocked', 10: 'GateAUnblocked', 11: 'GateBBlocked', 12: 'GateBUnblocked' };
export const MODE = { fast: 1, normal: 2, info: 3, test: 4 }; // command numbers

// The portal reports metres per second: its two beams are 114 mm apart and timed in
// microseconds. Scale mph is that times 64 (car scale), converted to mph.
export const SCALE_MPH = 64 * 2.23694;

export const hex = (u) => Array.from(u, (x) => x.toString(16).padStart(2, '0')).join('');
export const unhex = (s) => Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16));
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const be32 = (n) => Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n);

export function crc8(bytes) {
  let c = 0xff;
  for (const b of bytes) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = c & 0x80 ? ((c << 1) ^ 7) & 0xff : c << 1;
  }
  return c;
}

// ---- crypto ----
async function ctr(key, iv, data) {
  const k = await crypto.subtle.importKey('raw', key, 'AES-CTR', false, ['encrypt']);
  return new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CTR', counter: iv, length: 128 }, k, data));
}

export async function deriveSessionKey(shared) {
  let secret = shared.slice(0, 32);
  const iv = new Uint8Array(16);
  iv.set(new TextEncoder().encode('mattel'), 9);
  for (let i = 0; i < 100; i++) {
    iv.set(be32(i), 4);
    secret = await ctr(secret.slice(0, 16), iv, secret);
  }
  return secret.slice(0, 16);
}

// Browsers do not reliably import compressed P-256 points, so expand them here.
const P = 2n ** 256n - 2n ** 224n + 2n ** 192n + 2n ** 96n - 1n;
const B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
export function decompress(point) {
  if (point.length !== 33 || (point[0] !== 2 && point[0] !== 3)) throw new Error('Unexpected portal key format');
  const mod = (n) => ((n % P) + P) % P;
  const x = BigInt('0x' + hex(point.slice(1)));
  const rhs = mod(x * x * x - 3n * x + B);
  let y = 1n, base = rhs, e = (P + 1n) / 4n;
  for (; e; e >>= 1n) { if (e & 1n) y = mod(y * base); base = mod(base * base); }
  if (mod(y * y) !== rhs) throw new Error('Portal key is not a valid point');
  if ((y & 1n) !== BigInt(point[0] & 1)) y = P - y;
  return concat(Uint8Array.of(4), point.slice(1), unhex(y.toString(16).padStart(64, '0')));
}

export class Session {
  constructor({ keyPair, salt } = {}) {
    this.keyPair = keyPair;
    this.salt = salt ?? crypto.getRandomValues(new Uint8Array(4));
    this.tx = 0;
    this.buf = [];
  }

  // Takes the portal's 136-byte token, returns the 37 bytes to write back.
  async start(token) {
    if (token.length < 136 || token[0] !== 1) throw new Error(`Unexpected portal token (${token.length} bytes)`);
    const curve = { name: 'ECDH', namedCurve: 'P-256' };
    this.keyPair ??= await crypto.subtle.generateKey(curve, false, ['deriveBits']);
    const theirs = await crypto.subtle.importKey('raw', decompress(token.slice(25, 58)), curve, false, []);
    const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, this.keyPair.privateKey, 256);
    this.peerSalt = token.slice(132, 136);
    this.key = await deriveSessionKey(new Uint8Array(shared));
    const mine = new Uint8Array(await crypto.subtle.exportKey('raw', this.keyPair.publicKey));
    return concat(Uint8Array.of(2 + (mine[64] & 1)), mine.slice(1, 33), this.salt);
  }

  async encrypt(payload) {
    const n = ++this.tx;
    const len = payload.length + 1;
    const head = concat(Uint8Array.of(0x7e), be32(n), Uint8Array.of(len >> 8, len));
    const iv = concat(be32(n), this.salt, this.peerSalt, new Uint8Array(4));
    return concat(head, Uint8Array.of(crc8(head)), await ctr(this.key, iv, concat(payload, Uint8Array.of(crc8(payload)))));
  }

  // Takes raw bytes in any chunking, returns the complete decrypted messages.
  // Calls must not overlap: wait for each one before the next.
  async feed(bytes) {
    this.buf.push(...bytes);
    const out = [];
    for (;;) {
      const at = this.buf.indexOf(0x7e);
      if (at < 0) { this.buf = []; break; }
      this.buf.splice(0, at);
      if (this.buf.length < 8) break;
      if (crc8(this.buf.slice(0, 7)) !== this.buf[7]) { this.buf.shift(); continue; }
      const len = (this.buf[5] << 8) | this.buf[6];
      if (this.buf.length < 8 + len) break;
      const frame = Uint8Array.from(this.buf.splice(0, 8 + len));
      if (!len) continue;
      const iv = concat(frame.slice(1, 5), this.peerSalt, this.salt, new Uint8Array(4));
      const body = await ctr(this.key, iv, frame.slice(8));
      if (crc8(body.slice(0, -1)) === body[body.length - 1]) out.push(body.slice(0, -1));
    }
    return out;
  }
}

// ---- protobuf ----
function fields(bytes) {
  const out = {};
  let i = 0;
  const varint = () => {
    let v = 0n, shift = 0n, b;
    do {
      if (i >= bytes.length) throw new Error('Truncated message');
      b = bytes[i++]; v |= BigInt(b & 127) << shift; shift += 7n;
    } while (b & 128);
    return v;
  };
  const take = (n) => {
    if (i + n > bytes.length) throw new Error('Truncated message');
    return bytes.slice(i, (i += n));
  };
  while (i < bytes.length) {
    const tag = Number(varint()), type = tag & 7;
    if (type === 0) out[tag >> 3] = varint();
    else if (type === 1) out[tag >> 3] = take(8);
    else if (type === 2) out[tag >> 3] = take(Number(varint()));
    else if (type === 5) out[tag >> 3] = take(4);
    else throw new Error(`Unknown wire type ${type}`);
  }
  return out;
}
const int = (v) => (v === undefined ? 0 : Number(BigInt.asIntN(32, v)));
const float = (b) => (b ? new DataView(b.buffer, b.byteOffset, 4).getFloat32(0, true) : 0);
const text = (b) => (b ? new TextDecoder().decode(b) : '');

function parseTag(ndef) {
  const id = text(ndef).match(/pid\.mattel\/([\w+/=-]+)/)?.[1];
  if (!id) return {};
  try {
    const raw = Uint8Array.from(atob(id.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    if (raw.length < 6) return {};
    return { toy: raw.slice(1, 6).reduce((n, b) => n * 256 + b, 0) };
  } catch { return {}; }
}

export function parseMessage(bytes) {
  const m = fields(bytes);
  const msg = { time: Number(m[1] ?? 0n) };
  if (m[2]) {
    const e = fields(m[2]);
    const type = int(e[1]);
    msg.event = { type: EVENT[type] ?? `Event${type}` };
    if (e[2]) {
      const c = fields(e[2]);
      msg.event.car = { uid: c[1] ? hex(c[1]).toUpperCase() : '', ...parseTag(c[3]) };
    }
    if (e[3]) {
      const s = fields(e[3]);
      msg.event.speed = { time: Number(s[1] ?? 0n), mph: float(s[2]) * SCALE_MPH,
        gates: [3, 4, 5, 6].map((n) => int(s[n])), cars: int(s[7]) };
    }
  }
  if (m[3]) {
    const d = fields(m[3]);
    msg.info = { battery: float(d[3]), mode: ['Unknown', 'Fast', 'Normal', 'Test'][int(d[4])] ?? '?', firmware: text(d[10]) };
  }
  if (m[4]) {
    const r = fields(m[4]);
    msg.response = { failed: !!int(r[1]), message: text(r[2]) };
  }
  return msg;
}

export function command(type, now = Math.floor(Date.now() / 1000)) {
  const t = [];
  for (; now > 127; now = Math.floor(now / 128)) t.push((now % 128) | 128);
  return Uint8Array.of(8, ...t, now, 0x12, 2, 8, type);
}

// ---- Bluetooth ----
export class Portal extends EventTarget {
  #emit(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })); }

  // Must be called from a tap: the browser shows its own device chooser.
  async choose() {
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: 'HW' }, { services: [SERVICE] }], optionalServices: [SERVICE] });
    this.device.addEventListener('gattserverdisconnected', () => this.#emit('disconnected'));
  }

  async connect() {
    const step = (s) => this.#emit('step', s);
    step('Connecting');
    const gatt = await this.device.gatt.connect();
    step('Finding portal service');
    const service = await gatt.getPrimaryService(SERVICE);
    const session = new Session();
    let queue = Promise.resolve();
    const txrx = await service.getCharacteristic(TXRX);
    const factory = await service.getCharacteristic(FACTORY);
    const handshake = await service.getCharacteristic(SESSION);
    const receive = (e) => {
      const v = e.target.value;
      const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice();
      queue = queue.then(async () => {
        if (!session.key) return;
        for (const payload of await session.feed(bytes)) {
          this.#emit('raw', hex(payload));
          this.#emit('message', parseMessage(payload));
        }
      }).catch((err) => this.#emit('problem', err));
    };
    this.txrx?.removeEventListener('characteristicvaluechanged', this.receive);
    this.txrx = txrx; this.receive = receive; this.session = session;
    txrx.addEventListener('characteristicvaluechanged', receive);
    step('Subscribing');
    await txrx.startNotifications();
    await handshake.startNotifications().catch(() => {});
    step('Reading portal key');
    const v = await factory.readValue();
    const reply = await session.start(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice());
    step('Securing connection');
    await handshake.writeValueWithResponse(reply);
    this.#emit('connected');
  }

  async send(type) { await this.txrx.writeValueWithResponse(await this.session.encrypt(command(type))); }
  disconnect() { this.device?.gatt.disconnect(); }
}
