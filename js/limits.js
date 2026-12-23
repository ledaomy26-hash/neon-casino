'use strict';

/*
  Потолок выигрыша в интерфейсе (с 23.12.2026). Правило и числа — js/games/limits.js,
  ставку проверяет сервер. Здесь — чтобы игрок видел наибольшую ставку заранее,
  а панель ставки не давала выбрать больше.

  Боевой режим: потолок приходит с сервера (/api/limits и в ответе каждого раунда), рубли.
  Демо: своя касса на фишках — DEMO_BANK плюс проигрыши и минус выигрыши игрока в этом
  браузере, ровно как настоящая касса считается на сервере.
*/

const Limits = (() => {
  const RULES = CASINO_LIMITS;
  const DEMO_BANK = RULES.DEMO_BANKROLL;  // демо-касса, фишек — как стартовая касса (js/games/limits.js)
  const MIN_BET = 10;
  let serverCap = null;       // потолок с сервера, рублей
  const listeners = new Set();

  const isServer = () => Engine.mode === 'server';

  // Демо-окно оператора (admin.html) может положить в кассу или забрать из неё — сдвиг хранится там же.
  const OPS_DEMO_KEY = 'casino.ops.demo.v1';

  function demoOffset() {
    try {
      const data = JSON.parse(localStorage.getItem(OPS_DEMO_KEY) || '{}');
      return Number(data.bankOffset) || 0;
    } catch (error) {
      return 0;
    }
  }

  /** Касса демо: стартовая плюс всё, что игрок проиграл в этом браузере, минус выигранное. */
  function bankroll() {
    const state = Store.state;
    return Math.max(0, DEMO_BANK + demoOffset() + (state.totalBet || 0) - (state.totalWin || 0));
  }

  /** Потолок чистого выигрыша за раунд: фишек в демо, рублей на сервере. */
  function cap() {
    return isServer() ? Math.max(0, serverCap || 0) : RULES.maxProfit(bankroll());
  }

  // Сервер считает в копейках — так наибольшая ставка здесь совпадает с серверной до рубля.
  const unit = () => (isServer() ? 100 : 1);
  const capUnits = () => Math.floor(cap() * unit() + 1e-6);

  function scaled(params) {
    const k = unit();
    const p = Object.assign({}, params || {});
    if (k === 1) return p;
    if (p.bet != null) p.bet = Math.round(p.bet * k);
    if (Array.isArray(p.bets)) p.bets = p.bets.map((bet) => Object.assign({}, bet, { amount: Math.round(bet.amount * k) }));
    return p;
  }

  /** Наибольшая ставка в игре при текущем потолке (рулетка — одна фишка на поле params.type). */
  function maxBet(game, params) {
    return Math.floor(RULES.maxBet(game, capUnits(), scaled(params)) / unit());
  }

  /** Текст отказа или null, если ставка проходит. */
  function problem(game, params) {
    const k = unit();
    const money = (value) => UI.amount(Math.floor(value / k));
    return RULES.refusal(game, capUnits(), scaled(params), { money, stake: money, minBet: MIN_BET * k });
  }

  /** Строка под панелью ставки. */
  function info(game, params) {
    const top = Math.floor(cap());
    if (top <= 0) return { max: 0, closed: true, note: 'Касса казино пуста — игры закрыты' };
    const head = `Потолок выигрыша ${UI.money(top)}`;
    if (game === 'roulette') {
      const straight = maxBet('roulette', { type: 'straight' });
      const closed = maxBet('roulette', { type: 'red' }) < MIN_BET;
      return { max: null, closed, note: closed ? `${head}: касса мала для ставок` : `${head} · на число до ${UI.money(straight)}` };
    }
    const max = maxBet(game, params);
    if (max < MIN_BET) {
      return { max, closed: true, note: game === 'dice' ? `${head}: при таком шансе ставка не проходит` : `${head}: касса мала для этой игры` };
    }
    return { max, closed: false, note: `${head} · ставка до ${UI.money(max)}` };
  }

  /** Для UI.betPanel({ limit }): игра отдаёт, от чего зависит ставка (у костей — шанс). */
  function panel(game, paramsFn) {
    return () => info(game, paramsFn ? paramsFn() : {});
  }

  function emit() {
    for (const listener of Array.from(listeners)) listener();
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  /** Потолок из ответа сервера (рублей). */
  function update(maxProfit) {
    if (typeof maxProfit !== 'number' || !Number.isFinite(maxProfit)) return;
    if (maxProfit === serverCap) return;
    serverCap = maxProfit;
    if (isServer()) emit();
  }

  async function refresh() {
    if (isServer()) {
      try {
        const data = await Engine.api('/limits');
        update(data.maxProfit);
      } catch (error) {
        /* сеть моргнула — останется прежний потолок, сервер всё равно проверит ставку */
      }
    }
    emit();
  }

  // Демо: касса меняется с каждым раундом — вместе с ней и наибольшая ставка.
  if (typeof Store !== 'undefined') Store.subscribe(() => { if (!isServer()) emit(); });

  // Касса поменялась в демо-окне оператора в соседней вкладке — потолок здесь меняется сразу.
  window.addEventListener('storage', (event) => { if (event.key === OPS_DEMO_KEY && !isServer()) emit(); });

  return { DEMO_BANK, MIN_BET, OPS_DEMO_KEY, bankroll, cap, maxBet, problem, info, panel, update, refresh, subscribe };
})();

if (typeof window !== 'undefined') window.Limits = Limits;
