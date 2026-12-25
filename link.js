// Sends the game to the TV directly over the network (WebRTC). The public PeerJS
// server only introduces the two devices; names and scores do not go through it.
export const TV_PREFIX = 'garage-gp-tv-';

export class TvLink {
  constructor(getState, onStatus) {
    this.getState = getState; this.onStatus = onStatus;
    setInterval(() => this.#tick(), 5000);
  }
  open(code) { this.close(); this.code = code; this.onStatus('Connecting to TV'); this.#dial(); }
  close() { this.code = null; const old = this.peer; this.peer = this.conn = null; old?.destroy(); }
  send() { if (this.conn?.open) this.conn.send(this.getState()); }

  #dial() {
    const old = this.peer;
    this.peer = this.conn = null;
    old?.destroy();
    this.dialled = Date.now(); this.heard = 0;
    const peer = (this.peer = new Peer());
    peer.on('open', () => {
      const conn = (this.conn = peer.connect(TV_PREFIX + this.code, { reliable: true }));
      conn.on('open', () => this.send());
      conn.on('close', () => { if (this.peer === peer) { this.onStatus('TV lost. Reconnecting', 'bad'); this.#dial(); } });
      conn.on('data', () => { if (this.peer !== peer) return; if (!this.heard) this.onStatus('TV connected', 'ok'); this.heard = Date.now(); });
    });
    peer.on('error', (e) => this.peer === peer && this.onStatus(e.type === 'peer-unavailable' ? 'TV not found. Check the code' : 'TV connection problem. Trying again', 'bad'));
  }
  #tick() {
    if (!this.code) return;
    if (Date.now() - Math.max(this.dialled, this.heard) > 9000) { if (this.heard) this.onStatus('TV lost. Reconnecting', 'bad'); this.#dial(); }
    else this.send();
  }
}
