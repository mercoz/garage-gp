// Phone to TV link. Both devices only make outgoing connections to public MQTT
// relays, so it works when the network stops devices talking to each other.
// The game is encrypted on the phone; the TV's code is a fingerprint of its key.
const RELAYS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const EC = { name: 'ECDH', namedCurve: 'P-256' };
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const newKeys = () => crypto.subtle.generateKey(EC, true, ['deriveKey']);
export const publicText = async (keys) => b64(await crypto.subtle.exportKey('raw', keys.publicKey));
export async function codeFor(pub) {
  const hash = await crypto.subtle.digest('SHA-256', unb64(pub));
  return String((new DataView(hash).getUint32(0) % 900000) + 100000);
}
export async function sharedKey(keys, pub) {
  const other = await crypto.subtle.importKey('raw', unb64(pub), EC, false, []);
  return crypto.subtle.deriveKey({ name: 'ECDH', public: other }, keys.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function seal(key, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value)))) };
}
export async function unseal(key, { iv, ct }) {
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(ct))));
}

class Relays {
  constructor(listen, onMessage, onUp) {
    this.clients = RELAYS.map((url) => {
      const c = globalThis.mqtt.connect(url, { reconnectPeriod: 2000, connectTimeout: 8000, keepalive: 20, queueQoSZero: false });
      c.on('connect', () => c.subscribe(listen, () => onUp()));
      c.on('message', (_, data) => { if (this.ended) return; try { Promise.resolve(onMessage(JSON.parse(data.toString()))).catch(() => {}); } catch {} });
      c.on('error', () => {});
      return c;
    });
  }
  get up() { return this.clients.some((c) => c.connected); }
  send(topic, value) { const text = JSON.stringify(value); for (const c of this.clients) if (c.connected) c.publish(topic, text); }
  end() { this.ended = true; for (const c of this.clients) c.end(true); }
}

// The phone's side.
export class TvLink {
  constructor(getState, onStatus) {
    this.getState = getState; this.onStatus = onStatus; this.n = 0;
    setInterval(() => this.#tick(), 2000);
  }
  open(code) {
    this.relays?.end();
    this.code = code; this.key = this.pub = null; this.found = this.heard = this.sent = 0; this.started = Date.now();
    this.onStatus('Connecting to TV: reaching the internet');
    this.relays = new Relays(`garage-gp/${code}/tv`, (m) => this.#fromTv(m, code), () => this.#tick());
    this.first = null; // only replies to this connection count
  }
  async #fromTv(m, code) {
    if (typeof m.k !== 'string') return;
    if (m.k !== this.pub) {
      if ((await codeFor(m.k)) !== code) return;
      this.keys ??= newKeys();
      const { relays } = this, keys = await this.keys, key = await sharedKey(keys, m.k), mine = await publicText(keys);
      if (this.relays !== relays) return;
      if (m.k !== this.pub) { this.key = key; this.mine = mine; this.pub = m.k; this.send(); }
    }
    this.found = Date.now();
    if (m.got && this.first && m.got >= this.first && m.got <= this.n) this.heard = Date.now();
    this.#tick();
  }
  async send() {
    if (!this.key || !this.relays.up) return;
    const { key, mine, relays } = this, n = (this.n = Math.max(this.n + 1, Date.now()));
    this.first ??= n; this.sent = Date.now();
    const box = await seal(key, { n, g: this.getState() });
    if (this.relays === relays) relays.send(`garage-gp/${this.code}/phone`, { k: mine, ...box });
  }
  #tick() {
    if (!this.code) return;
    const now = Date.now(), slow = now - this.started > 10000;
    if (now - this.heard < 12000) this.onStatus('TV connected', 'ok');
    else if (!this.relays.up) this.onStatus(slow ? 'This phone cannot reach the TV relay. Check its internet' : 'Connecting to TV: reaching the internet', slow ? 'bad' : '');
    else if (now - this.found > 12000) this.onStatus(slow ? 'TV not found. Check the code and that the TV page is open' : 'Connecting to TV: looking for it', slow ? 'bad' : '');
    else this.onStatus('TV found. Sending the scores');
    if (now - this.sent > 4500) this.send();
  }
}

// The TV's side. Keeps its key, so the code survives a reload.
export async function openTv({ onCode, onStatus, onGame }) {
  let keys;
  try {
    const { pub, priv } = JSON.parse(localStorage.gpTvKeys);
    keys = { publicKey: await crypto.subtle.importKey('jwk', pub, EC, true, []), privateKey: await crypto.subtle.importKey('jwk', priv, EC, true, ['deriveKey']) };
  } catch {
    keys = await newKeys();
    localStorage.gpTvKeys = JSON.stringify({ pub: await crypto.subtle.exportKey('jwk', keys.publicKey), priv: await crypto.subtle.exportKey('jwk', keys.privateKey) });
  }
  const k = await publicText(keys), code = await codeFor(k), started = Date.now();
  let phone, key, last = 0;
  onCode(code);
  const hello = () => {
    onStatus(relays.up ? 'Waiting for the phone' : Date.now() - started > 10000 ? 'This TV cannot reach the relay. Trying again' : 'Connecting');
    relays.send(`garage-gp/${code}/tv`, { k });
  };
  const relays = new Relays(`garage-gp/${code}/phone`, async (m) => {
    const using = m.k === phone ? key : await sharedKey(keys, m.k);
    const { n, g } = await unseal(using, m);
    if (m.k !== phone) { phone = m.k; key = using; last = 0; }
    if (n < last || g?.v !== 1) return;
    relays.send(`garage-gp/${code}/tv`, { k, got: n });
    if (n > last) { last = n; onGame(g); }
  }, hello);
  setInterval(hello, 3000);
}
