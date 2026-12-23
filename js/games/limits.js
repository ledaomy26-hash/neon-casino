'use strict';

/*
  Потолок выигрыша — как у BC.GAME (с 23.12.2026, решение Димона).

  Чистый выигрыш игрока за один раунд не может быть больше 0,75 % кассы казино.
  Касса живая: проигрыши игроков её пополняют, выигрыши уменьшают — вместе с ней
  сам растёт и падает потолок. Ни одна ставка не может забрать больше 0,75 % кассы,
  поэтому разорить казино может только длинная серия наибольших выигрышей подряд.

  Ставка проверяется ДО раунда по наибольшему выигрышу, который она может дать:
    кости     — множитель − 1, зависит от выбранного шанса;
    рулетка   — по раскладке фишек: номер, худший для казино;
    слот      — 203,2 ставки: фриспин ×2 при лучшей раскладке барабанов (×101,6);
                платное вращение даёт меньше — 100,6 чистыми;
    блэкджек  — 4 ставки: разделение и удвоение обеих рук, обе выиграли;
    холдем    — 102 анте: роял-флеш (анте 100:1, колл 1:1) минус 3 анте ставки.
  Числа проверены перебором и раскладами: node tools/limits-check.mjs.

  Файл общий для клиента и сервера и не зависит от единиц: сервер считает в копейках,
  демо — в фишках. Математику игр берёт в момент вызова, поэтому порядок подключения
  файлов не важен.
*/

(function (root) {
  const SHARE = 0.0075;            // 0,75 % кассы на игрока за раунд
  const SLOTS_PROFIT = 203.2;      // ставок чистыми, наибольшее за раунд
  const BLACKJACK_PROFIT = 4;
  const POKER_PROFIT = 102;
  // Стартовая касса демо, фишек — как у настоящего сервера (слово Димона 23.12.2026: 3 000 000).
  const DEMO_BANKROLL = 3000000;

  const GAMES = ['slots', 'roulette', 'blackjack', 'dice', 'poker'];

  /** Потолок чистого выигрыша за раунд при данной кассе. Пустая касса — потолок ноль. */
  function maxProfit(bankroll) {
    const value = Number(bankroll);
    return Number.isFinite(value) && value > 0 ? Math.floor(value * SHARE) : 0;
  }

  /** Наибольший чистый выигрыш, который может дать ставка (без самой ставки). */
  function profitOf(game, params) {
    const p = params || {};
    const bet = Math.max(0, Number(p.bet) || 0);
    switch (game) {
      case 'slots': return bet * SLOTS_PROFIT;
      case 'blackjack': return bet * BLACKJACK_PROFIT;
      case 'poker': return bet * POKER_PROFIT;
      case 'dice': {
        const multiplier = root.DICE_MATH.multiplierOf(p.target, p.direction);
        return Math.max(0, Math.round(bet * multiplier) - Math.round(bet));
      }
      case 'roulette': {
        const bets = Array.isArray(p.bets) ? p.bets : [];
        if (!bets.length) return 0;
        const math = root.ROULETTE_MATH;
        const total = math.totalOf(bets);
        let worst = 0;
        for (let number = 0; number <= 36; number++) {
          worst = Math.max(worst, math.settle(number, bets).win - total);
        }
        return worst;
      }
      default: return Infinity;
    }
  }

  /**
   * Наибольшая ставка, выигрыш с которой не перешагнёт потолок.
   * Для рулетки — одна фишка на поле params.type (straight, red, dozen…).
   */
  function maxBet(game, cap, params) {
    const p = params || {};
    const limit = Math.max(0, Math.floor(Number(cap) || 0));
    if (!limit) return 0;

    if (game === 'roulette') {
      const payout = root.ROULETTE_MATH.PAYOUTS[p.type || 'straight'] || 35;
      return Math.floor(limit / payout);
    }

    let per;
    if (game === 'slots') per = SLOTS_PROFIT;
    else if (game === 'blackjack') per = BLACKJACK_PROFIT;
    else if (game === 'poker') per = POKER_PROFIT;
    else if (game === 'dice') per = root.DICE_MATH.multiplierOf(p.target, p.direction) - 1;
    else return 0;
    if (!(per > 0)) return 0;

    // Деление даёт ответ с точностью до округления выплаты — дальше подгоняем по самой выплате.
    let bet = Math.floor(limit / per + 1e-9);
    const fits = (value) => profitOf(game, Object.assign({}, p, { bet: value })) <= limit;
    while (bet > 0 && !fits(bet)) bet -= 1;
    for (let step = 0; step < 3 && fits(bet + 1); step++) bet += 1;
    return bet;
  }

  /**
   * Текст отказа, если ставка выигрывает больше потолка, иначе null.
   * opts.money — как писать суммы выигрыша, opts.stake — как писать ставки,
   * opts.minBet — наименьшая ставка в тех же единицах.
   */
  function refusal(game, cap, params, opts) {
    const o = opts || {};
    const money = o.money || String;
    const stake = o.stake || money;
    const limit = Math.max(0, Math.floor(Number(cap) || 0));
    const profit = profitOf(game, params);
    if (profit <= limit) return null;
    if (!limit) return 'Касса казино пуста — игры закрыты, пока её не пополнят';

    const head = `Выигрыш за раунд не может быть больше ${money(limit)} — это 0,75 % кассы казино.`;
    if (game === 'roulette') {
      return `${head} С этими фишками можно выиграть ${money(profit)} — уберите часть. На одно число — до ${stake(maxBet('roulette', limit, { type: 'straight' }))}.`;
    }
    const top = maxBet(game, limit, params);
    if (top < (o.minBet || 1)) {
      return game === 'dice'
        ? `${head} При таком шансе не проходит даже наименьшая ставка — поднимите шанс.`
        : `${head} Касса пока мала для этой игры: даже наименьшая ставка может выиграть больше.`;
    }
    return `${head} Наибольшая ставка сейчас — ${stake(top)}${game === 'dice' ? ' при таком шансе' : ''}.`;
  }

  root.CASINO_LIMITS = {
    SHARE, SLOTS_PROFIT, BLACKJACK_PROFIT, POKER_PROFIT, GAMES, DEMO_BANKROLL,
    maxProfit, profitOf, maxBet, refusal,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);

if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.CASINO_LIMITS;
