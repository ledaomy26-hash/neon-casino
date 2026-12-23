'use strict';

/*
  Европейская рулетка: 37 секторов (0–36), одно зеро.
  Математическое преимущество казино — 2,70% на любой ставке.

  Файл общий для клиента и сервера.
*/

(function (root) {
  const RED = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];

  // Порядок секторов на реальном колесе — нужен для честной анимации.
  const WHEEL = [
    0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
    5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26
  ];

  function colorOf(number) {
    if (number === 0) return 'green';
    return RED.indexOf(number) >= 0 ? 'red' : 'black';
  }

  // Выплаты «к одному»: ставка возвращается сверху.
  const PAYOUTS = {
    straight: 35,
    red: 1, black: 1, even: 1, odd: 1, low: 1, high: 1,
    dozen: 2, column: 2,
  };

  function covers(bet, number) {
    switch (bet.type) {
      case 'straight': return Number(bet.value) === number;
      case 'red': return colorOf(number) === 'red';
      case 'black': return colorOf(number) === 'black';
      case 'even': return number !== 0 && number % 2 === 0;
      case 'odd': return number % 2 === 1;
      case 'low': return number >= 1 && number <= 18;
      case 'high': return number >= 19 && number <= 36;
      case 'dozen': {
        if (number === 0) return false;
        return Math.ceil(number / 12) === Number(bet.value);
      }
      case 'column': {
        if (number === 0) return false;
        return ((number - 1) % 3) + 1 === Number(bet.value);
      }
      default: return false;
    }
  }

  /** Проверка корректности ставок перед списанием денег. */
  function validate(bets) {
    if (!Array.isArray(bets) || !bets.length) return 'Ставки не сделаны';
    if (bets.length > 40) return 'Слишком много ставок';
    for (const bet of bets) {
      // Только собственные типы таблицы: «__proto__», «constructor» и прочие служебные имена не ставка.
      if (!bet || typeof bet.type !== 'string' || !Object.prototype.hasOwnProperty.call(PAYOUTS, bet.type)) {
        return 'Неизвестный тип ставки';
      }
      if (!(bet.amount > 0)) return 'Ставка должна быть больше нуля';
      if (bet.type === 'straight') {
        const value = Number(bet.value);
        if (!Number.isInteger(value) || value < 0 || value > 36) return 'Неверное число';
      }
      if (bet.type === 'dozen' || bet.type === 'column') {
        const value = Number(bet.value);
        if (![1, 2, 3].includes(value)) return 'Неверный сектор';
      }
    }
    return null;
  }

  function totalOf(bets) {
    return bets.reduce((sum, bet) => sum + Math.round(bet.amount), 0);
  }

  /** Расчёт раунда по выпавшему числу. */
  function settle(number, bets) {
    const results = [];
    let win = 0;
    for (const bet of bets) {
      const hit = covers(bet, number);
      const payout = hit ? Math.round(bet.amount) * (PAYOUTS[bet.type] + 1) : 0;
      win += payout;
      results.push({ bet, hit, payout });
    }
    return {
      number,
      color: colorOf(number),
      bets: results,
      total: totalOf(bets),
      win,
      wheelIndex: WHEEL.indexOf(number),
    };
  }

  root.ROULETTE_MATH = { RED, WHEEL, PAYOUTS, colorOf, covers, validate, settle, totalOf };
})(typeof globalThis !== 'undefined' ? globalThis : this);

if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.ROULETTE_MATH;
