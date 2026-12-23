'use strict';

/*
  Блэкджек с непрерывным перемешиванием (каждая карта тянется из полной колоды).

  Правила: блэкджек платит 3:2, дилер добирает до 17 и стоит на мягких 17,
  разрешены удвоение на любых двух картах и одно разделение пары.
  Страховки нет — она только ухудшает отдачу игроку.

  drawCard — функция, возвращающая Promise с массивом из одного индекса 0..51.
*/

(function (root) {
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const SUITS = ['♠', '♥', '♦', '♣'];

  function cardFromIndex(index) {
    const rank = index % 13;
    const suit = Math.floor(index / 13) % 4;
    return { rank, suit, label: RANKS[rank] + SUITS[suit], red: suit === 1 || suit === 2 };
  }

  function cardValue(card) {
    if (card.rank === 0) return 11;
    return Math.min(10, card.rank + 1);
  }

  /** Сумма руки с учётом «мягкого» туза. */
  function handValue(cards) {
    let total = 0;
    let aces = 0;
    for (const card of cards) {
      total += cardValue(card);
      if (card.rank === 0) aces += 1;
    }
    while (total > 21 && aces > 0) {
      total -= 10;
      aces -= 1;
    }
    return { total, soft: aces > 0, blackjack: cards.length === 2 && total === 21 };
  }

  async function draw(drawCard) {
    const [index] = await drawCard();
    return cardFromIndex(index);
  }

  function newHand(bet, cards) {
    return { cards: cards || [], bet: Math.round(bet), done: false, doubled: false, result: null, win: 0 };
  }

  async function start(bet, drawCard) {
    const round = {
      id: `bj_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`,
      bet: Math.round(bet),
      totalBet: Math.round(bet),
      hands: [newHand(bet)],
      active: 0,
      dealer: { cards: [], hidden: true },
      stage: 'player',
      win: 0,
      message: '',
    };

    round.hands[0].cards.push(await draw(drawCard));
    round.dealer.cards.push(await draw(drawCard));
    round.hands[0].cards.push(await draw(drawCard));
    round.dealer.cards.push(await draw(drawCard));

    const player = handValue(round.hands[0].cards);
    const dealer = handValue(round.dealer.cards);

    if (player.blackjack || dealer.blackjack) {
      round.dealer.hidden = false;
      return finish(round);
    }
    return round;
  }

  function canSplit(round) {
    if (round.hands.length !== 1) return false;
    const hand = round.hands[0];
    if (hand.cards.length !== 2) return false;
    return cardValue(hand.cards[0]) === cardValue(hand.cards[1]);
  }

  function canDouble(round) {
    const hand = round.hands[round.active];
    return hand && !hand.done && hand.cards.length === 2 && !hand.doubled;
  }

  function actions(round) {
    if (round.stage !== 'player') return [];
    const list = ['hit', 'stand'];
    if (canDouble(round)) list.push('double');
    if (canSplit(round)) list.push('split');
    return list;
  }

  function advance(round) {
    // Переходим к следующей незавершённой руке, иначе — очередь дилера.
    for (let index = 0; index < round.hands.length; index++) {
      if (!round.hands[index].done) {
        round.active = index;
        return false;
      }
    }
    return true;
  }

  async function dealerPlay(round, drawCard) {
    round.dealer.hidden = false;
    const alive = round.hands.some((hand) => handValue(hand.cards).total <= 21);
    if (alive) {
      let value = handValue(round.dealer.cards);
      while (value.total < 17) {
        round.dealer.cards.push(await draw(drawCard));
        value = handValue(round.dealer.cards);
      }
    }
    return finish(round);
  }

  /** Подводим итоги всех рук. win — сколько возвращается игроку вместе со ставкой. */
  function finish(round) {
    const dealer = handValue(round.dealer.cards);
    let win = 0;

    for (const hand of round.hands) {
      const player = handValue(hand.cards);
      if (player.total > 21) {
        hand.result = 'bust';
        hand.win = 0;
      } else if (player.blackjack && !dealer.blackjack && round.hands.length === 1) {
        hand.result = 'blackjack';
        hand.win = Math.round(hand.bet * 2.5);
      } else if (dealer.total > 21 || player.total > dealer.total) {
        hand.result = 'win';
        hand.win = hand.bet * 2;
      } else if (player.total === dealer.total && player.blackjack === dealer.blackjack) {
        hand.result = 'push';
        hand.win = hand.bet;
      } else {
        hand.result = 'lose';
        hand.win = 0;
      }
      hand.done = true;
      win += hand.win;
    }

    round.win = win;
    round.stage = 'done';
    round.message = describe(round);
    return round;
  }

  function describe(round) {
    if (round.hands.length > 1) {
      const won = round.hands.filter((hand) => hand.result === 'win' || hand.result === 'blackjack').length;
      return `Выиграно рук: ${won} из ${round.hands.length}`;
    }
    const hand = round.hands[0];
    switch (hand.result) {
      case 'blackjack': return 'Блэкджек! Выплата 3:2';
      case 'win': return 'Вы выиграли';
      case 'push': return 'Ничья, ставка возвращена';
      case 'bust': return 'Перебор';
      default: return 'Выиграл дилер';
    }
  }

  /**
   * Ход игрока. Для double и split нужны дополнительные деньги — вызывающая
   * сторона обязана списать разницу round.totalBet до и после.
   */
  async function act(round, action, drawCard) {
    if (round.stage !== 'player') return round;
    const hand = round.hands[round.active];

    if (action === 'hit') {
      hand.cards.push(await draw(drawCard));
      if (handValue(hand.cards).total >= 21) hand.done = true;
    } else if (action === 'stand') {
      hand.done = true;
    } else if (action === 'double') {
      if (!canDouble(round)) return round;
      round.totalBet += hand.bet;
      hand.bet *= 2;
      hand.doubled = true;
      hand.cards.push(await draw(drawCard));
      hand.done = true;
    } else if (action === 'split') {
      if (!canSplit(round)) return round;
      const [first, second] = hand.cards;
      round.totalBet += hand.bet;
      const left = newHand(hand.bet, [first, await draw(drawCard)]);
      const right = newHand(hand.bet, [second, await draw(drawCard)]);
      round.hands = [left, right];
      round.active = 0;

      // Разделённые тузы получают ровно по одной карте — стандартное правило.
      // Без него преимущество переходит к игроку и казино играет в убыток.
      const splitAces = first.rank === 0;
      if (splitAces) {
        left.done = true;
        right.done = true;
      } else {
        if (handValue(left.cards).total === 21) left.done = true;
        if (handValue(right.cards).total === 21) right.done = true;
      }
    }

    const everyoneDone = advance(round);
    if (everyoneDone) {
      round.stage = 'dealer';
      return dealerPlay(round, drawCard);
    }
    return round;
  }

  root.BLACKJACK_MATH = {
    RANKS, SUITS, cardFromIndex, cardValue, handValue,
    start, act, actions, canSplit, canDouble, finish,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);

if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.BLACKJACK_MATH;
