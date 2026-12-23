'use strict';

/*
  Данные окна оператора (23.12.2026): одинаковый набор вызовов для сервера и для демо.

  server — запросы /api/admin/* с ключом оператора в заголовке X-Admin-Token.
  local  — демо на витрине без сервера: касса и статистика — настоящие данные демо-игры
           этого браузера, а заявки на вывод, счета и другие игроки — ПРИМЕРЫ, помеченные
           «пример», чтобы было видно, как выглядит работа оператора. Всё хранится в
           localStorage (casino.ops.demo.v1); касса демо меняется и на самом сайте.
*/

const AdminApi = (() => {
  /* ---------- сервер ---------- */

  let token = '';

  async function request(path, options) {
    const response = await fetch(`/api${path}`, Object.assign({}, options, {
      headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token },
    }));
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || `Ошибка сервера (${response.status})`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  const post = (path, body) => request(path, { method: 'POST', body: JSON.stringify(body || {}) });
  const q = (value) => encodeURIComponent(value == null ? '' : value);

  const server = {
    kind: 'server',
    currency: '₽',
    setToken(value) { token = String(value || ''); },
    me: () => request('/admin/me'),
    stats: (period) => request(`/admin/stats?period=${q(period)}`),
    bank: () => request('/admin/bank'),
    bankMove: (action, amount, note) => post('/admin/bank', { action, amount, note }),
    withdrawals: (status) => request(`/admin/withdrawals?status=${q(status)}`),
    approveWithdrawal: (id, note) => post(`/admin/withdrawals/${Number(id)}/approve`, { note }),
    rejectWithdrawal: (id, reason) => post(`/admin/withdrawals/${Number(id)}/reject`, { reason }),
    deposits: (status) => request(`/admin/deposits?status=${q(status)}`),
    confirmDeposit: (id, note) => post(`/admin/deposits/${Number(id)}/confirm`, { note }),
    rejectDeposit: (id, note) => post(`/admin/deposits/${Number(id)}/reject`, { note }),
    players: (text) => request(`/admin/users?q=${q(text)}`),
    player: (id) => request(`/admin/users/${Number(id)}`),
    setKyc: (id, status) => post(`/admin/users/${Number(id)}/kyc`, { status }),
    setBan: (id, banned, reason) => post(`/admin/users/${Number(id)}/ban`, { banned, reason }),
    restrict: (id, what) => post(`/admin/users/${Number(id)}/restrict`, what),
    operators: () => request('/admin/operators'),
    createOperator: (name, role) => post('/admin/operators', { name, role }),
    revokeOperator: (id) => post(`/admin/operators/${Number(id)}/revoke`),
    log: () => request('/admin/log?limit=200'),
  };

  /* ---------- демо ---------- */

  const KEY = 'casino.ops.demo.v1';
  const STATE_KEY = 'casino.state.v1';
  const DAY = 24 * 3600 * 1000;
  const ROLES = {
    support: { title: 'Поддержка', can: ['support'] },
    operator: { title: 'Оператор', can: ['support', 'players', 'money', 'stats', 'bank.view'] },
    owner: { title: 'Владелец', can: ['support', 'players', 'money', 'stats', 'bank.view', 'bank.edit', 'operators', 'log'] },
  };
  const GAME_TITLES = { slots: 'Слот', roulette: 'Рулетка', blackjack: 'Блэкджек', poker: 'Казино холдем', dice: 'Кости' };
  const RTP_THEORY = { slots: 0.958, roulette: 0.973, blackjack: 0.994, poker: 0.991, dice: 0.99 };

  /** Примеры для демо — заметно помеченные: адреса @example.com зарезервированы под примеры. */
  function seed() {
    const now = Date.now();
    const player = (id, email, balance, deposited, withdrawn, kyc) => ({
      id, email, balance, deposited, withdrawn, kyc, banned: false, createdAt: now - 9 * DAY, example: true,
      pauseUntil: 0, excludedUntil: 0,
    });
    return {
      bankOffset: 0,
      bankLog: [],
      examplePlayers: [
        player(2, 'пример.игрок1@example.com', 4200, 15000, 6000, 'approved'),
        player(3, 'пример.игрок2@example.com', 900, 3000, 0, 'none'),
      ],
      withdrawals: [
        { id: 101, userId: 2, amount: 3000, status: 'pending', address: 'TExampleWalletAddress0001', createdAt: now - 25 * 60000, example: true },
        { id: 102, userId: 3, amount: 1500, status: 'pending', address: 'TExampleWalletAddress0002', createdAt: now - 3 * 3600000, example: true },
      ],
      deposits: [
        { id: 201, userId: 3, amount: 2000, status: 'pending', provider: 'manual', externalId: 'man_3_example_47', address: 'TYourCasinoWalletExample', createdAt: now - 12 * 60000, example: true },
      ],
      operators: [],
      log: [],
    };
  }

  function load() {
    try {
      const data = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (data && data.examplePlayers) return data;
    } catch (error) { /* битые данные — начнём заново */ }
    return seed();
  }

  function save(data) {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (error) { /* приватный режим */ }
  }

  function demoState() {
    try { return JSON.parse(localStorage.getItem(STATE_KEY) || 'null') || {}; } catch (error) { return {}; }
  }

  function change(mutate) {
    const data = load();
    const result = mutate(data);
    save(data);
    return result;
  }

  function addLog(data, action, target, details) {
    data.log.unshift({ id: Date.now() + Math.random(), operator: 'Владелец (демо)', action, target, details: details || null, at: Date.now() });
    data.log.length = Math.min(data.log.length, 200);
  }

  const fail = (status, message) => { const error = new Error(message); error.status = status; throw error; };
  const wait = (value) => new Promise((resolve) => setTimeout(() => resolve(value), 80));

  function bankroll(data) {
    const state = demoState();
    return Math.max(0, CASINO_LIMITS.DEMO_BANKROLL + (data.bankOffset || 0) + (state.totalBet || 0) - (state.totalWin || 0));
  }

  /** Игрок этого браузера — настоящий, со своими демо-цифрами. */
  function browserPlayer() {
    const state = demoState();
    const club = state.club || {};
    return {
      id: 1,
      email: 'Игрок этого браузера (демо)',
      balance: state.balance != null ? state.balance : 10000,
      deposited: 0,
      withdrawn: 0,
      kyc: 'none',
      banned: false,
      createdAt: null,
      pauseUntil: club.pauseUntil || 0,
      excludedUntil: 0,
      rounds: state.rounds || 0,
      bets: state.totalBet || 0,
      wins: state.totalWin || 0,
      lastPlayedAt: state.history && state.history[0] ? state.history[0].at : null,
    };
  }

  function allPlayers(data) {
    return [browserPlayer()].concat(data.examplePlayers);
  }

  function brief(player) {
    const now = Date.now();
    return {
      id: player.id, email: player.email, balance: player.balance, createdAt: player.createdAt,
      lastPlayedAt: player.lastPlayedAt || null, banned: !!player.banned, kyc: player.kyc,
      paused: player.pauseUntil > now, excluded: player.excludedUntil > now, example: !!player.example,
    };
  }

  function moneyRow(data, item, type) {
    const player = allPlayers(data).find((p) => p.id === item.userId) || {};
    return Object.assign({}, item, {
      type,
      email: player.email,
      player: { balance: player.balance, kyc: player.kyc, deposited: player.deposited, withdrawn: player.withdrawn, banned: !!player.banned },
    });
  }

  const byStatus = (status, pendingName) => (item) => {
    if (status === 'all') return true;
    if (status === 'done') return item.status !== pendingName;
    return item.status === pendingName;
  };

  function card(id) {
    const data = load();
    const player = allPlayers(data).find((p) => p.id === Number(id));
    if (!player) fail(404, 'Игрок не найден');
    const state = demoState();
    const isBrowser = player.id === 1;
    const history = isBrowser ? (state.history || []).filter((item) => item.bet > 0).slice(0, 20) : [];
    return {
      player: Object.assign(brief(player), {
        deposited: player.deposited, withdrawn: player.withdrawn, wagerLeft: 0,
        rounds: isBrowser ? player.rounds : 0, bets: isBrowser ? player.bets : 0, wins: isBrowser ? player.wins : 0,
        result: isBrowser ? player.wins - player.bets : 0, lossDay: 0, supportThread: null,
      }),
      responsible: {
        limits: [],
        pauseUntil: player.pauseUntil > Date.now() ? player.pauseUntil : 0,
        excludedUntil: player.excludedUntil > Date.now() ? player.excludedUntil : 0,
        forever: false,
      },
      transactions: data.withdrawals.concat(data.deposits.map((d) => Object.assign({ type: 'deposit' }, d)))
        .filter((item) => item.userId === player.id)
        .map((item) => ({ id: item.id, type: item.type || 'withdraw', amount: item.amount, status: item.status, note: item.note || null, createdAt: item.createdAt })),
      rounds: history.map((item) => ({ game: item.game, title: GAME_TITLES[item.game] || item.game, bet: item.bet, win: item.win, at: item.at })),
    };
  }

  const local = {
    kind: 'local',
    currency: 'фишек',
    setToken() {},
    me: () => wait({ id: 0, name: 'Владелец (демо)', role: 'owner', roleTitle: 'Владелец', can: ROLES.owner.can }),

    stats(period) {
      const state = demoState();
      const per = state.perGame || {};
      const games = Object.keys(GAME_TITLES).map((game) => {
        const row = per[game] || { bet: 0, win: 0, rounds: 0 };
        return { game, title: GAME_TITLES[game], rounds: row.rounds, bets: row.bet, wins: row.win, profit: row.bet - row.win, rtp: row.bet ? row.win / row.bet : null, theory: RTP_THEORY[game] };
      });
      const bets = games.reduce((sum, row) => sum + row.bets, 0);
      const wins = games.reduce((sum, row) => sum + row.wins, 0);
      const data = load();
      return wait({
        period: period || 'all', allTime: true,
        players: 1, newPlayers: 0, activePlayers: bets ? 1 : 0,
        playerBalance: state.balance != null ? state.balance : 10000,
        deposits: 0, withdrawals: 0,
        pendingWithdrawals: data.withdrawals.filter((item) => item.status === 'pending').reduce((sum, item) => sum + item.amount, 0),
        rounds: games.reduce((sum, row) => sum + row.rounds, 0),
        bets, wins, profit: bets - wins, rtp: bets ? wins / bets : null,
        bankroll: bankroll(data), maxProfit: CASINO_LIMITS.maxProfit(bankroll(data)),
        games,
      });
    },

    bank() {
      const data = load();
      const value = bankroll(data);
      const state = demoState();
      return wait({
        bankroll: value,
        maxProfit: CASINO_LIMITS.maxProfit(value),
        share: CASINO_LIMITS.SHARE,
        playerBalance: state.balance != null ? state.balance : 10000,
        log: data.bankLog.concat([{ delta: CASINO_LIMITS.DEMO_BANKROLL, balanceAfter: CASINO_LIMITS.DEMO_BANKROLL, note: 'стартовая касса демо', at: null }]),
      });
    },

    bankMove(action, amountValue, note) {
      const amount = Math.round(Number(amountValue));
      if (!Number.isFinite(amount) || amount < 0 || (action !== 'set' && amount === 0)) return Promise.reject(Object.assign(new Error('Сумма — положительное число'), { status: 400 }));
      change((data) => {
        const before = bankroll(data);
        const delta = action === 'add' ? amount : action === 'take' ? -amount : amount - before;
        data.bankOffset = (data.bankOffset || 0) + delta;
        data.bankLog.unshift({ delta, balanceAfter: before + delta, note: note || (action === 'add' ? 'положил' : action === 'take' ? 'забрал' : 'выставил по кошельку'), at: Date.now() });
        addLog(data, `bank.${action}`, 'касса', `${delta >= 0 ? '+' : '−'}${Math.abs(delta).toLocaleString('ru-RU')} фишек${note ? ` — ${note}` : ''}`);
      });
      return local.bank();
    },

    withdrawals(status) {
      const data = load();
      return wait({ withdrawals: data.withdrawals.filter(byStatus(status, 'pending')).map((item) => moneyRow(data, item, 'withdraw')) });
    },
    approveWithdrawal(id, note) {
      return wait(change((data) => {
        const item = data.withdrawals.find((w) => w.id === Number(id));
        if (!item || item.status !== 'pending') fail(409, 'Заявка уже обработана');
        item.status = 'sent'; item.note = note || 'выплачено'; item.updatedAt = Date.now();
        const player = data.examplePlayers.find((p) => p.id === item.userId);
        if (player) player.withdrawn += item.amount;
        addLog(data, 'withdraw.approve', `вывод #${item.id}`, item.note);
        return { ok: true };
      }));
    },
    rejectWithdrawal(id, reason) {
      return wait(change((data) => {
        const item = data.withdrawals.find((w) => w.id === Number(id));
        if (!item || item.status !== 'pending') fail(409, 'Заявка уже обработана');
        item.status = 'rejected'; item.note = reason || 'отклонено'; item.updatedAt = Date.now();
        const player = data.examplePlayers.find((p) => p.id === item.userId);
        if (player) player.balance += item.amount;
        addLog(data, 'withdraw.reject', `вывод #${item.id}`, item.note);
        return { ok: true };
      }));
    },

    deposits(status) {
      const data = load();
      return wait({ deposits: data.deposits.filter(byStatus(status, 'pending')).map((item) => moneyRow(data, item, 'deposit')) });
    },
    confirmDeposit(id, note) {
      return wait(change((data) => {
        const item = data.deposits.find((d) => d.id === Number(id));
        if (!item || item.status !== 'pending') fail(409, 'Счёт уже обработан');
        item.status = 'paid'; item.note = note || 'зачислено'; item.updatedAt = Date.now();
        const player = data.examplePlayers.find((p) => p.id === item.userId);
        if (player) { player.balance += item.amount; player.deposited += item.amount; }
        addLog(data, 'deposit.confirm', `пополнение #${item.id}`, item.note);
        return { ok: true };
      }));
    },
    rejectDeposit(id, note) {
      return wait(change((data) => {
        const item = data.deposits.find((d) => d.id === Number(id));
        if (!item || item.status !== 'pending') fail(409, 'Счёт уже обработан');
        item.status = 'rejected'; item.note = note || 'закрыт без оплаты'; item.updatedAt = Date.now();
        addLog(data, 'deposit.reject', `пополнение #${item.id}`, item.note);
        return { ok: true };
      }));
    },

    players(text) {
      const query = String(text || '').trim().toLowerCase();
      const data = load();
      return wait({ players: allPlayers(data).filter((p) => !query || p.email.toLowerCase().includes(query) || String(p.id) === query.replace('#', '')).map(brief) });
    },
    player: (id) => wait(card(id)),
    setKyc(id, status) {
      change((data) => {
        const player = data.examplePlayers.find((p) => p.id === Number(id));
        if (!player) fail(400, 'В демо проверка личности меняется только у примеров');
        player.kyc = status;
        addLog(data, 'player.kyc', player.email, `проверка личности: ${status}`);
      });
      return local.player(id);
    },
    setBan(id, banned, reason) {
      change((data) => {
        const player = data.examplePlayers.find((p) => p.id === Number(id));
        if (!player) fail(400, 'Игрока этого браузера в демо не заблокировать — только примеры');
        player.banned = !!banned;
        addLog(data, banned ? 'player.ban' : 'player.unban', player.email, reason || null);
      });
      return local.player(id);
    },
    restrict(id, what) {
      change((data) => {
        const now = Date.now();
        const until = what.pause != null ? now + Number(what.pause) * 60000
          : (Number(what.exclude) ? now + Number(what.exclude) * 30 * DAY : 253402300799000);
        // Игрок этого браузера ставит паузу себе сам — в «Настройках» сайта; здесь — только примеры.
        if (Number(id) === 1) fail(400, 'В демо паузу игроку этого браузера ставит он сам: «Настройки» → «Ответственная игра»');
        const player = data.examplePlayers.find((p) => p.id === Number(id));
        if (!player) fail(404, 'Игрок не найден');
        if (what.pause != null) player.pauseUntil = Math.max(player.pauseUntil, until);
        else player.excludedUntil = Math.max(player.excludedUntil, until);
        addLog(data, what.pause != null ? 'player.pause' : 'player.exclude', `игрок #${id}`,
          what.pause != null ? `пауза ${what.pause} мин` : (Number(what.exclude) ? `самоисключение на ${what.exclude} мес.` : 'самоисключение без срока'));
      });
      return local.player(id);
    },

    operators: () => wait({ operators: load().operators }),
    createOperator(name, role) {
      const title = String(name || '').trim();
      if (title.length < 2) return Promise.reject(Object.assign(new Error('Имя оператора — от 2 знаков'), { status: 400 }));
      const key = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
      return wait(change((data) => {
        const id = (data.operators[0] ? data.operators[0].id : 0) + 1;
        data.operators.unshift({ id, name: title, role, roleTitle: ROLES[role] ? ROLES[role].title : role, createdAt: Date.now(), createdBy: 'Владелец (демо)', revokedAt: null, lastSeenAt: null });
        addLog(data, 'operator.create', `оператор #${id}`, `${title}, роль ${ROLES[role] ? ROLES[role].title : role}`);
        return { id, name: title, role, token: key, demo: true };
      }));
    },
    revokeOperator(id) {
      return wait(change((data) => {
        const item = data.operators.find((o) => o.id === Number(id));
        if (!item || item.revokedAt) fail(409, 'Ключ уже отозван');
        item.revokedAt = Date.now();
        addLog(data, 'operator.revoke', `оператор #${item.id}`, item.name);
        return { ok: true };
      }));
    },
    log: () => wait({ log: load().log }),

    /** Начать демо заново: примеры на место, касса — стартовая. */
    reset() { localStorage.removeItem(KEY); },
  };

  return { server, local, ROLES, KEY };
})();

if (typeof window !== 'undefined') window.AdminApi = AdminApi;
