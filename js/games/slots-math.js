/*
  Математика слота «Neon Fortune» — 5 барабанов × 3 ряда, 10 линий.

  Файл намеренно написан на ES5 без модулей: он подключается и в браузере,
  и в серверном движке, и в симуляторе RTP (cscript //E:JScript tools/rtp.js).

  Все выигрыши считаются в ставках на линию (bet / 10).
*/

(function (root) {
  'use strict';

  var SYMBOLS = {
    CHERRY: 0, LEMON: 1, BELL: 2, DIAMOND: 3, SEVEN: 4, CROWN: 5, WILD: 6, SCATTER: 7
  };

  var FACES = ['🍒', '🍋', '🔔', '💎', '7️⃣', '👑', '🃏', '⭐'];
  var NAMES = ['Вишня', 'Лимон', 'Колокол', 'Алмаз', 'Семёрка', 'Корона', 'Джокер', 'Звезда'];

  // Выплаты за 3/4/5 подряд слева направо, в ставках на линию.
  // Подобраны симулятором tools/rtp.js под целевую отдачу ~95%.
  var PAYTABLE = {
    0: [0, 0, 5, 16, 55],
    1: [0, 0, 5, 16, 55],
    2: [0, 0, 9, 30, 95],
    3: [0, 0, 16, 56, 175],
    4: [0, 0, 33, 112, 350],
    5: [0, 0, 66, 222, 820],
    6: [0, 0, 66, 222, 820]  // джокер платит как корона
  };

  // Выплата за скаттеры (в общих ставках) и количество фриспинов.
  var SCATTER_PAY = { 3: 3, 4: 15, 5: 100 };
  var SCATTER_SPINS = { 3: 8, 4: 12, 5: 20 };

  // Ленты барабанов. Джокер только на 2, 3, 4 барабанах — классическая схема.
  var REELS = [
    [0,1,2,0,3,1,0,4,2,1,0,7,3,1,2,0,5,1,0,2,3,1,0,4,2,1,3,0,1,2],
    [1,0,2,3,1,6,0,2,4,1,0,3,2,7,1,0,5,2,1,3,0,2,1,4,0,2,3,1,0,2],
    [0,2,1,3,0,6,2,1,4,0,3,2,1,7,0,2,5,1,3,0,2,1,4,0,3,2,1,0,2,1],
    [1,2,0,3,2,6,1,0,4,2,3,1,0,7,2,1,5,0,3,2,1,0,4,2,1,3,0,2,1,0],
    [2,1,0,3,1,2,0,4,1,3,2,0,7,1,2,5,0,1,3,2,0,4,1,2,0,3,1,2,0,1]
  ];

  // 10 линий выплат: индекс ряда (0 — верх) для каждого барабана.
  var LINES = [
    [1,1,1,1,1],
    [0,0,0,0,0],
    [2,2,2,2,2],
    [0,1,2,1,0],
    [2,1,0,1,2],
    [1,0,0,0,1],
    [1,2,2,2,1],
    [0,0,1,2,2],
    [2,2,1,0,0],
    [1,0,1,2,1]
  ];

  var LINE_COUNT = LINES.length;

  /** Сетка 3×5 по позициям остановки барабанов. grid[row][reel] */
  function buildGrid(stops) {
    var grid = [[], [], []];
    for (var reel = 0; reel < REELS.length; reel++) {
      var strip = REELS[reel];
      for (var row = 0; row < 3; row++) {
        grid[row][reel] = strip[(stops[reel] + row) % strip.length];
      }
    }
    return grid;
  }

  /** Совпадает ли символ с базовым с учётом джокера. */
  function matches(symbol, base) {
    if (symbol === SYMBOLS.SCATTER) return false;
    if (symbol === base) return true;
    return symbol === SYMBOLS.WILD;
  }

  function evaluateLine(grid, line) {
    var first = grid[line[0]][0];
    if (first === SYMBOLS.SCATTER) return null;

    // Базовым считаем первый не-джокер в цепочке, иначе саму джокерную линию.
    var base = first;
    var length = 1;
    for (var reel = 1; reel < 5; reel++) {
      var symbol = grid[line[reel]][reel];
      if (base === SYMBOLS.WILD && symbol !== SYMBOLS.WILD && symbol !== SYMBOLS.SCATTER) {
        base = symbol;
        length++;
        continue;
      }
      if (matches(symbol, base)) length++;
      else break;
    }

    if (length < 3) return null;
    var pay = PAYTABLE[base] ? PAYTABLE[base][length - 1] : 0;
    if (!pay) return null;
    return { symbol: base, length: length, pay: pay };
  }

  function countScatters(grid) {
    var count = 0;
    var positions = [];
    for (var row = 0; row < 3; row++) {
      for (var reel = 0; reel < 5; reel++) {
        if (grid[row][reel] === SYMBOLS.SCATTER) {
          count++;
          positions.push([row, reel]);
        }
      }
    }
    return { count: count, positions: positions };
  }

  /**
   * Один спин. floats — пять чисел [0,1) от provably fair генератора.
   * bet — общая ставка за спин (делится на 10 линий).
   */
  function spin(floats, bet, multiplier) {
    var stops = [];
    for (var reel = 0; reel < REELS.length; reel++) {
      stops.push(Math.floor(floats[reel] * REELS[reel].length) % REELS[reel].length);
    }

    var grid = buildGrid(stops);
    var linePay = bet / LINE_COUNT;
    var factor = multiplier || 1;
    var wins = [];
    var total = 0;

    for (var index = 0; index < LINES.length; index++) {
      var result = evaluateLine(grid, LINES[index]);
      if (!result) continue;
      var amount = result.pay * linePay * factor;
      total += amount;
      wins.push({
        line: index,
        symbol: result.symbol,
        length: result.length,
        amount: amount,
        cells: LINES[index].slice(0, result.length)
      });
    }

    var scatter = countScatters(grid);
    var freeSpins = 0;
    if (scatter.count >= 3) {
      var pay = SCATTER_PAY[Math.min(5, scatter.count)] || 0;
      total += pay * bet * factor;
      freeSpins = SCATTER_SPINS[Math.min(5, scatter.count)] || 0;
      wins.push({
        line: -1,
        symbol: SYMBOLS.SCATTER,
        length: scatter.count,
        amount: pay * bet * factor,
        cells: null,
        positions: scatter.positions
      });
    }

    return {
      stops: stops,
      grid: grid,
      wins: wins,
      win: total,
      scatters: scatter.count,
      freeSpins: freeSpins,
      multiplier: factor
    };
  }

  root.SLOTS_MATH = {
    SYMBOLS: SYMBOLS,
    FACES: FACES,
    NAMES: NAMES,
    PAYTABLE: PAYTABLE,
    SCATTER_PAY: SCATTER_PAY,
    SCATTER_SPINS: SCATTER_SPINS,
    REELS: REELS,
    LINES: LINES,
    LINE_COUNT: LINE_COUNT,
    FREE_SPIN_MULTIPLIER: 2,
    buildGrid: buildGrid,
    spin: spin
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
