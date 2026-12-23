'use strict';

/*
  Кости в стиле provably fair: игрок выбирает порог 0,01–98,00 и направление.
  Множитель = 99 / шанс, то есть преимущество казино ровно 1%.
*/

(function (root) {
  const HOUSE_EDGE = 0.01;
  const MIN_TARGET = 0.01;
  const MAX_TARGET = 98;

  function chanceOf(target, direction) {
    const value = Math.min(MAX_TARGET, Math.max(MIN_TARGET, Number(target)));
    return direction === 'over' ? 100 - value : value;
  }

  function multiplierOf(target, direction) {
    const chance = chanceOf(target, direction);
    return (100 * (1 - HOUSE_EDGE)) / chance;
  }

  function validate(bet, target, direction) {
    if (!(bet > 0)) return 'Ставка должна быть больше нуля';
    const value = Number(target);
    if (!isFinite(value) || value < MIN_TARGET || value > MAX_TARGET) return 'Порог вне диапазона';
    if (direction !== 'over' && direction !== 'under') return 'Неверное направление';
    return null;
  }

  /** roll — число [0,100). */
  function settle(roll, bet, target, direction) {
    const value = Math.round(roll * 100) / 100;
    const hit = direction === 'over' ? value > Number(target) : value < Number(target);
    const multiplier = multiplierOf(target, direction);
    const win = hit ? Math.round(bet * multiplier) : 0;
    return {
      roll: value,
      hit,
      win,
      bet: Math.round(bet),
      target: Number(target),
      direction,
      multiplier,
      chance: chanceOf(target, direction),
    };
  }

  root.DICE_MATH = { HOUSE_EDGE, MIN_TARGET, MAX_TARGET, chanceOf, multiplierOf, validate, settle };
})(typeof globalThis !== 'undefined' ? globalThis : this);

if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.DICE_MATH;
