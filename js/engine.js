'use strict';

/*
  Единая точка расчёта раундов.

  Есть два режима:
    local  — всё считается в браузере на демо-фишках (витрина, разработка, оффлайн);
    server — раунды считает бэкенд, клиент только рисует результат.

  Интерфейс у режимов одинаковый, поэтому игры не знают, где крутятся барабаны.
  Режим выбирается автоматически: если бэкенд отвечает на /api/health — работаем с ним.
*/

const Engine = (() => {
  const fair = new RNG.Fair();
  let mode = 'local';
  let session = null; // { token, user }

  /* ---------- транспорт ---------- */

  async function api(path, options) {
    const response = await fetch(`/api${path}`, Object.assign({
      headers: Object.assign(
        { 'Content-Type': 'application/json' },
        session ? { Authorization: `Bearer ${session.token}` } : {}
      ),
    }, options || {}));

    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Ошибка сервера (${response.status})`);
    // Каждый раунд приносит свежий потолок выигрыша — касса после него уже другая.
    if (typeof data.maxProfit === 'number' && typeof Limits !== 'undefined') Limits.update(data.maxProfit);
    return data;
  }

  async function detect() {
    try {
      const health = await api('/health');
      if (health && health.ok) mode = 'server';
    } catch (error) {
      mode = 'local';
    }
    return mode;
  }

  /* ---------- кошелёк ---------- */

  const wallet = {
    get balance() {
      return mode === 'server' && session ? session.user.balance : Store.balance;
    },
    /** Списание ставки. В серверном режиме списывает сам бэкенд — здесь только проверка. */
    canBet(amount) {
      return amount > 0 && amount <= wallet.balance;
    },
    applyServerBalance(balance) {
      if (session && typeof balance === 'number') session.user.balance = balance;
    },
  };

  /* ---------- слоты ---------- */

  async function slotsSpin(bet, multiplier) {
    if (mode === 'server') {
      const data = await api('/game/slots/spin', {
        method: 'POST',
        body: JSON.stringify({ bet, multiplier: multiplier || 1 }),
      });
      wallet.applyServerBalance(data.balance);
      return data.round;
    }

    const floats = await fair.floats(5);
    return SLOTS_MATH.spin(floats, bet, multiplier || 1);
  }

  /* ---------- рулетка ---------- */

  async function rouletteSpin(bets, total) {
    if (mode === 'server') {
      const data = await api('/game/roulette/spin', {
        method: 'POST',
        body: JSON.stringify({ bets }),
      });
      wallet.applyServerBalance(data.balance);
      return data.round;
    }

    const [value] = await fair.ints(1, 37);
    return ROULETTE_MATH.settle(value, bets, total);
  }

  /* ---------- кости ---------- */

  async function diceRoll(bet, target, direction) {
    if (mode === 'server') {
      const data = await api('/game/dice/roll', {
        method: 'POST',
        body: JSON.stringify({ bet, target, direction }),
      });
      wallet.applyServerBalance(data.balance);
      return data.round;
    }

    const value = await fair.float();
    return DICE_MATH.settle(value * 100, bet, target, direction);
  }

  /* ---------- блэкджек ---------- */

  /*
    Раздача — состояние с несколькими ходами, поэтому у неё отдельный контракт:
    start → hit/stand/double/split → результат. В локальном режиме состояние живёт
    в замыкании, в серверном — на бэкенде по roundId.
  */
  const blackjack = {
    async start(bet) {
      if (mode === 'server') {
        const data = await api('/game/blackjack/start', { method: 'POST', body: JSON.stringify({ bet }) });
        wallet.applyServerBalance(data.balance);
        return data.round;
      }
      return BLACKJACK_MATH.start(bet, () => fair.ints(1, 52));
    },
    async act(round, action) {
      if (mode === 'server') {
        const data = await api('/game/blackjack/act', {
          method: 'POST',
          body: JSON.stringify({ roundId: round.id, action }),
        });
        wallet.applyServerBalance(data.balance);
        return data.round;
      }
      return BLACKJACK_MATH.act(round, action, () => fair.ints(1, 52));
    },
  };

  /* ---------- казино-холдем (Casino Hold'em) ---------- */

  /*
    Холдему нужна колода без повторов, поэтому карты берутся не поштучно,
    а одной перетасовкой из 51 числа серии.
  */
  const poker = {
    async start(bet) {
      if (mode === 'server') {
        const data = await api('/game/poker/start', { method: 'POST', body: JSON.stringify({ bet }) });
        wallet.applyServerBalance(data.balance);
        return data.round;
      }
      return POKER_MATH.start(bet, async () => POKER_MATH.shuffle(await fair.floats(51)));
    },
    async act(round, action) {
      if (mode === 'server') {
        const data = await api('/game/poker/act', {
          method: 'POST',
          body: JSON.stringify({ roundId: round.id, action }),
        });
        wallet.applyServerBalance(data.balance);
        return data.round;
      }
      return POKER_MATH.act(round, action);
    },
  };

  /* ---------- честность ---------- */

  /* В серверном режиме сиды живут на бэкенде — клиентские здесь ни при чём. */
  const fairness = {
    async snapshot() {
      if (mode === 'server') {
        const data = await api('/fair');
        return { serverSeedHash: data.serverSeedHash, clientSeed: data.clientSeed, nonce: data.nonce, previous: null };
      }
      return fair.snapshot();
    },
    async setClientSeed(seed) {
      const value = String(seed || '').trim().slice(0, 64);
      if (mode === 'server') {
        if (!value) throw new Error('Укажите сид');
        await api('/fair/client-seed', { method: 'POST', body: JSON.stringify({ clientSeed: value }) });
        return;
      }
      fair.setClientSeed(value);
    },
    async rotate() {
      if (mode === 'server') {
        const data = await api('/fair/rotate', { method: 'POST' });
        return {
          serverSeed: data.revealed.serverSeed,
          serverSeedHash: data.revealed.serverHash,
          clientSeed: data.revealed.clientSeed,
          rounds: data.revealed.rounds,
        };
      }
      return fair.rotate();
    },
  };

  return {
    get mode() { return mode; },
    get session() { return session; },
    set session(value) { session = value; },
    detect, api, wallet, fairness, blackjack, poker,
    slots: { spin: slotsSpin },
    roulette: { spin: rouletteSpin },
    dice: { roll: diceRoll },
  };
})();

if (typeof window !== 'undefined') window.Engine = Engine;
