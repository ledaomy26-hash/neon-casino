'use strict';

/*
  Provably fair генератор случайных чисел.

  Схема стандартная для казино: серверный сид держится в секрете, игроку заранее
  показывается его SHA-256 (коммит). Каждый раунд числа выводятся детерминированно
  из HMAC-SHA256(serverSeed, `${clientSeed}:${nonce}:${cursor}`), поэтому после
  раскрытия серверного сида любой раунд можно перепроверить.

  ВАЖНО: в браузерной сборке серверный сид генерируется на самом клиенте, поэтому
  это демонстрация схемы, а не защита от недобросовестного оператора. Для боевого
  режима генерация и раскрытие сида должны жить на сервере (см. README).
*/

const RNG = (() => {
  const encoder = new TextEncoder();
  const subtle = (typeof crypto !== 'undefined' && crypto.subtle) ? crypto.subtle : null;

  function randomHex(byteLength) {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    return toHex(bytes);
  }

  function toHex(bytes) {
    let out = '';
    for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
    return out;
  }

  function fromHex(hex) {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    return bytes;
  }

  async function sha256Hex(text) {
    if (!subtle) return 'crypto-unavailable';
    const digest = await subtle.digest('SHA-256', encoder.encode(text));
    return toHex(new Uint8Array(digest));
  }

  async function hmacBytes(serverSeedHex, message) {
    if (!subtle) {
      // Аварийный путь: без WebCrypto честность не доказать, но игра не должна ломаться.
      const bytes = new Uint8Array(32);
      crypto.getRandomValues(bytes);
      return bytes;
    }
    const key = await subtle.importKey(
      'raw', fromHex(serverSeedHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
    );
    const signature = await subtle.sign('HMAC', key, encoder.encode(message));
    return new Uint8Array(signature);
  }

  class Fair {
    constructor() {
      this.serverSeed = randomHex(32);
      this.serverSeedHash = '';
      this.clientSeed = randomHex(8);
      this.nonce = 0;
      this.previous = null; // раскрытый сид прошлой серии
      this.ready = this._commit();
    }

    async _commit() {
      this.serverSeedHash = await sha256Hex(this.serverSeed);
      return this;
    }

    /** Сменить клиентский сид — игрок вправе делать это когда угодно. */
    setClientSeed(seed) {
      const cleaned = String(seed || '').trim().slice(0, 64);
      this.clientSeed = cleaned || randomHex(8);
      this.nonce = 0;
    }

    /** Раскрыть текущий серверный сид и начать новую серию. */
    async rotate() {
      this.previous = {
        serverSeed: this.serverSeed,
        serverSeedHash: this.serverSeedHash,
        clientSeed: this.clientSeed,
        rounds: this.nonce,
      };
      this.serverSeed = randomHex(32);
      this.nonce = 0;
      await this._commit();
      return this.previous;
    }

    /**
     * Числа [0,1) для одного раунда. Каждый вызов увеличивает nonce,
     * поэтому раунды не повторяются и проверяются по отдельности.
     */
    async floats(count) {
      await this.ready;
      this.nonce += 1;
      const result = [];
      let cursor = 0;
      while (result.length < count) {
        const bytes = await hmacBytes(this.serverSeed, `${this.clientSeed}:${this.nonce}:${cursor}`);
        for (let i = 0; i + 4 <= bytes.length && result.length < count; i += 4) {
          const value = (bytes[i] * 16777216 + bytes[i + 1] * 65536 + bytes[i + 2] * 256 + bytes[i + 3]);
          result.push(value / 4294967296);
        }
        cursor += 1;
      }
      return result;
    }

    /** Целые числа 0..max-1 (для барабанов, колеса рулетки, карт). */
    async ints(count, max) {
      const floats = await this.floats(count);
      return floats.map((value) => Math.min(max - 1, Math.floor(value * max)));
    }

    async float() {
      const [value] = await this.floats(1);
      return value;
    }

    snapshot() {
      return {
        serverSeedHash: this.serverSeedHash,
        clientSeed: this.clientSeed,
        nonce: this.nonce,
        previous: this.previous,
      };
    }
  }

  return { Fair, sha256Hex, randomHex };
})();

if (typeof window !== 'undefined') window.RNG = RNG;
