'use strict';

/*
  Казино-холдем (Casino Hold'em): техасский холдем против дилера.

  Правила:
    1. Игрок ставит анте и получает две карты. Сразу открывается флоп — три общие карты.
    2. Решение одно: колл (доплата ровно 2× анте) или пас (анте теряется).
    3. После колла открываются тёрн и ривер, дилер вскрывается.
    4. Дилер входит в игру с парой четвёрок или лучше. Не вошёл — колл возвращается,
       анте платится по таблице.
    5. Комбинация собирается из семи карт: две свои плюс пять общих.

  Анте платится по силе руки: роял-флеш 100:1, стрит-флеш 20:1, каре 10:1,
  фулл-хаус 3:1, флеш 2:1, всё остальное 1:1. Преимущество заведения — 2,16% от анте.

  Карты приходят перетасованной колодой, а не потоком из полной колоды, как в
  блэкджеке: в холдеме одна и та же карта не может лежать в двух местах сразу.
*/

(function (root) {
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const SUITS = ['♠', '♥', '♦', '♣'];

  // Названия комбинаций по возрастанию силы — индекс совпадает с категорией.
  const CATEGORY_NAMES = [
    'Старшая карта', 'Пара', 'Две пары', 'Тройка', 'Стрит',
    'Флеш', 'Фулл-хаус', 'Каре', 'Стрит-флеш',
  ];

  // Выплата на анте по категории комбинации игрока. Роял-флеш считается отдельно.
  const ANTE_PAYTABLE = [1, 1, 1, 1, 1, 2, 3, 10, 20];
  const ROYAL_PAY = 100;

  // Дилер входит в игру с парой четвёрок и выше. Четвёрка в покерном счёте — 4.
  const QUALIFY_PAIR = 4;

  const CALL_MULTIPLIER = 2;

  function cardFromIndex(index) {
    const rank = index % 13;
    const suit = Math.floor(index / 13) % 4;
    return { rank, suit, label: RANKS[rank] + SUITS[suit], red: suit === 1 || suit === 2 };
  }

  /** Покерное достоинство карты: туз старший (14), король 13, двойка 2. */
  function pokerValue(card) {
    return card.rank === 0 ? 14 : card.rank + 1;
  }

  /**
   * Перетасовка колоды по Фишеру—Йетсу из готового ряда чисел [0,1).
   * Нужен 51 элемент; при нехватке колода останется частично неперемешанной,
   * поэтому вызывающая сторона обязана передать полный ряд.
   */
  function shuffle(numbers) {
    const deck = [];
    for (let index = 0; index < 52; index++) deck.push(index);
    for (let i = 51; i > 0; i--) {
      const value = numbers[51 - i];
      const j = Math.min(i, Math.floor((value == null ? 0 : value) * (i + 1)));
      const swap = deck[i];
      deck[i] = deck[j];
      deck[j] = swap;
    }
    return deck;
  }

  /**
   * Старшая карта стрита или 0, если стрита нет.
   * Туз играет и снизу: A-2-3-4-5 — стрит со старшей пятёркой.
   */
  function straightHigh(values) {
    const present = {};
    for (const value of values) {
      present[value] = true;
      if (value === 14) present[1] = true;
    }
    let run = 0;
    for (let value = 14; value >= 1; value--) {
      if (present[value]) {
        run += 1;
        if (run === 5) return value + 4;
      } else {
        run = 0;
      }
    }
    return 0;
  }

  /**
   * Лучшая комбинация из пяти—семи карт.
   * Возвращает { category, ranks, name } — сравнивать через compare.
   */
  function evaluate(cards) {
    const values = cards.map(pokerValue);

    const bySuit = [[], [], [], []];
    cards.forEach((card, index) => bySuit[card.suit].push(values[index]));

    let flushSuit = -1;
    for (let suit = 0; suit < 4; suit++) {
      if (bySuit[suit].length >= 5) flushSuit = suit;
    }

    if (flushSuit >= 0) {
      const high = straightHigh(bySuit[flushSuit]);
      if (high) return named(8, [high]);
    }

    const counts = new Map();
    for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);

    // Сначала по количеству одинаковых, при равенстве — по старшинству.
    const groups = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const kickers = (skip, need) => groups
      .filter((group) => !skip.includes(group[0]))
      .map((group) => group[0])
      .slice(0, need);

    if (groups[0][1] === 4) return named(7, [groups[0][0], ...kickers([groups[0][0]], 1)]);
    if (groups[0][1] === 3 && groups[1] && groups[1][1] >= 2) return named(6, [groups[0][0], groups[1][0]]);

    if (flushSuit >= 0) {
      const top = bySuit[flushSuit].slice().sort((a, b) => b - a).slice(0, 5);
      return named(5, top);
    }

    const straight = straightHigh(values);
    if (straight) return named(4, [straight]);

    if (groups[0][1] === 3) return named(3, [groups[0][0], ...kickers([groups[0][0]], 2)]);
    if (groups[0][1] === 2 && groups[1] && groups[1][1] === 2) {
      return named(2, [groups[0][0], groups[1][0], ...kickers([groups[0][0], groups[1][0]], 1)]);
    }
    if (groups[0][1] === 2) return named(1, [groups[0][0], ...kickers([groups[0][0]], 3)]);

    return named(0, values.slice().sort((a, b) => b - a).slice(0, 5));
  }

  function named(category, ranks) {
    const royal = category === 8 && ranks[0] === 14;
    return {
      category,
      ranks,
      royal,
      name: royal ? 'Роял-флеш' : CATEGORY_NAMES[category],
    };
  }

  /** >0 — первая рука сильнее, <0 — вторая, 0 — равные. */
  function compare(left, right) {
    if (left.category !== right.category) return left.category - right.category;
    const length = Math.max(left.ranks.length, right.ranks.length);
    for (let index = 0; index < length; index++) {
      const a = left.ranks[index] || 0;
      const b = right.ranks[index] || 0;
      if (a !== b) return a - b;
    }
    return 0;
  }

  /** Дилер играет с парой четвёрок и выше. */
  function qualifies(hand) {
    if (hand.category > 1) return true;
    return hand.category === 1 && hand.ranks[0] >= QUALIFY_PAIR;
  }

  function antePayout(hand) {
    if (hand.royal) return ROYAL_PAY;
    return ANTE_PAYTABLE[hand.category];
  }

  /**
   * Раздача. drawDeck возвращает Promise с перетасованной колодой —
   * массивом неповторяющихся индексов 0..51 длиной не меньше девяти.
   */
  async function start(ante, drawDeck) {
    const deck = await drawDeck();
    const cards = deck.slice(0, 9).map(cardFromIndex);
    const bet = Math.round(ante);

    return {
      id: `hd_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`,
      ante: bet,
      call: 0,
      totalBet: bet,
      player: [cards[0], cards[1]],
      dealer: [cards[2], cards[3]],
      board: [cards[4], cards[5], cards[6], cards[7], cards[8]],
      revealed: 3,
      dealerHidden: true,
      stage: 'decide',
      result: null,
      win: 0,
      message: '',
      hands: null,
    };
  }

  /**
   * Единственное решение игрока: 'call' или 'fold'.
   * Колл требует доплаты 2× анте — вызывающая сторона списывает
   * разницу round.totalBet до и после хода.
   */
  function act(round, action) {
    if (round.stage !== 'decide') return round;

    if (action === 'fold') {
      round.stage = 'done';
      round.result = 'fold';
      round.win = 0;
      round.message = 'Пас. Анте остаётся у казино';
      return round;
    }

    if (action !== 'call') return round;

    round.call = round.ante * CALL_MULTIPLIER;
    round.totalBet = round.ante + round.call;
    round.revealed = 5;
    round.dealerHidden = false;
    return settle(round);
  }

  /** Подводит итог вскрытых карт. win — сколько возвращается игроку вместе со ставками. */
  function settle(round) {
    const player = evaluate(round.player.concat(round.board));
    const dealer = evaluate(round.dealer.concat(round.board));
    const antePay = antePayout(player);
    const played = qualifies(dealer);
    const verdict = compare(player, dealer);

    let win = 0;
    if (!played) {
      // Дилер не вошёл в игру: колл возвращается, анте платится по таблице.
      win = round.ante * (1 + antePay) + round.call;
      round.result = 'nodealer';
      round.message = `Дилер не вошёл в игру. ${player.name} — анте ${antePay}:1`;
    } else if (verdict > 0) {
      win = round.ante * (1 + antePay) + round.call * 2;
      round.result = 'win';
      round.message = `${player.name} против ${dealer.name} — вы выиграли`;
    } else if (verdict === 0) {
      win = round.ante + round.call;
      round.result = 'push';
      round.message = `Ничья: ${player.name} у обоих. Ставки возвращены`;
    } else {
      win = 0;
      round.result = 'lose';
      round.message = `${dealer.name} у дилера против ${player.name} — вы проиграли`;
    }

    round.hands = {
      player: { category: player.category, name: player.name, royal: player.royal },
      dealer: { category: dealer.category, name: dealer.name, royal: dealer.royal, qualified: played },
      antePay,
    };
    round.win = Math.round(win);
    round.stage = 'done';
    return round;
  }

  root.POKER_MATH = {
    RANKS, SUITS, CATEGORY_NAMES, ANTE_PAYTABLE, ROYAL_PAY, CALL_MULTIPLIER,
    cardFromIndex, pokerValue, shuffle, evaluate, compare, qualifies, antePayout,
    start, act, settle,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);

if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.POKER_MATH;
