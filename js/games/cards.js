'use strict';

/*
  Отрисовка игральных карт.

  Карта — трёхмерный элемент с рубашкой и лицом, поэтому её можно раздать
  «рубашкой вверх» и перевернуть на месте. Значки на лице разложены по
  классической схеме: у семёрки они стоят там же, где в настоящей колоде,
  а нижняя половина перевёрнута.
*/

const Cards = (() => {
  const SUIT_SYMBOLS = ['♠', '♥', '♦', '♣'];
  const RANK_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

  // Позиции значков в сетке 3 колонки × 7 строк. true — значок перевёрнут.
  const LAYOUTS = {
    1: [[2, 4]],
    2: [[2, 1], [2, 7, true]],
    3: [[2, 1], [2, 4], [2, 7, true]],
    4: [[1, 1], [3, 1], [1, 7, true], [3, 7, true]],
    5: [[1, 1], [3, 1], [2, 4], [1, 7, true], [3, 7, true]],
    6: [[1, 1], [3, 1], [1, 4], [3, 4], [1, 7, true], [3, 7, true]],
    7: [[1, 1], [3, 1], [2, 2], [1, 4], [3, 4], [1, 7, true], [3, 7, true]],
    8: [[1, 1], [3, 1], [2, 2], [1, 4], [3, 4], [2, 6, true], [1, 7, true], [3, 7, true]],
    9: [[1, 1], [3, 1], [1, 3], [3, 3], [2, 4], [1, 5, true], [3, 5, true], [1, 7, true], [3, 7, true]],
    10: [[1, 1], [3, 1], [1, 3], [3, 3], [2, 2], [2, 6, true], [1, 5, true], [3, 5, true], [1, 7, true], [3, 7, true]],
  };

  // Картинки: крупная буква в рамке, знак масти над и под ней. Эмодзи не годятся —
  // на разных системах они рисуются по-разному и выбиваются из колоды.
  const COURT = {
    11: { title: 'J' },
    12: { title: 'Q' },
    13: { title: 'K' },
  };

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function corner(rank, suit, className) {
    const box = element('div', `card-corner ${className}`);
    box.append(element('span', 'corner-rank', RANK_LABELS[rank]),
      element('span', 'corner-suit', SUIT_SYMBOLS[suit]));
    return box;
  }

  function pipField(rank, suit) {
    // У туза один крупный знак по центру карты: в ячейке сетки он не помещается
    // и обрезался бы рамкой.
    if (rank === 0) {
      const ace = element('div', 'card-ace');
      ace.append(element('span', 'ace-suit', SUIT_SYMBOLS[suit]));
      return ace;
    }

    const field = element('div', 'card-pips');
    const layout = LAYOUTS[rank + 1];
    if (!layout) return field;

    for (const [column, row, flipped] of layout) {
      const pip = element('span', `pip${flipped ? ' flipped' : ''}`, SUIT_SYMBOLS[suit]);
      pip.style.gridColumn = String(column);
      pip.style.gridRow = String(row);
      field.appendChild(pip);
    }
    return field;
  }

  function courtField(rank, suit) {
    const court = COURT[rank + 1];
    const field = element('div', 'card-court');
    field.append(
      element('span', 'court-ornament top', SUIT_SYMBOLS[suit]),
      element('span', 'court-figure', court.title),
      element('span', 'court-ornament bottom', SUIT_SYMBOLS[suit]),
    );
    return field;
  }

  /**
   * Создаёт карту. card — { rank, suit, label, red } из BLACKJACK_MATH.
   * options.hidden — раздать рубашкой вверх.
   * options.delay  — задержка вылета из башмака, мс.
   */
  function create(card, options) {
    const settings = options || {};
    const node = element('div', 'playing-card');
    if (settings.hidden) node.classList.add('face-down');

    const inner = element('div', 'card-inner');

    const back = element('div', 'card-face card-back');
    back.append(element('div', 'back-pattern'), element('div', 'back-badge', 'N'));

    const front = element('div', `card-face card-front${card && card.red ? ' red' : ''}`);
    if (card) {
      const rank = card.rank;
      front.append(corner(rank, card.suit, 'top-left'), corner(rank, card.suit, 'bottom-right'));
      front.appendChild(rank >= 10 ? courtField(rank, card.suit) : pipField(rank, card.suit));
    }

    inner.append(back, front);
    node.appendChild(inner);
    return node;
  }

  /**
   * Запускает вылет карты из башмака. Вызывается после вставки в DOM:
   * смещение считается от реального положения башмака до места карты.
   */
  function dealFrom(node, originRect, delay) {
    const rect = node.getBoundingClientRect();
    const dx = originRect ? originRect.left - rect.left : -220;
    const dy = originRect ? originRect.top - rect.top : -160;

    node.style.setProperty('--from-x', `${dx}px`);
    node.style.setProperty('--from-y', `${dy}px`);
    node.style.setProperty('--deal-delay', `${delay || 0}ms`);
    node.classList.add('dealing');

    // Двойной кадр даёт браузеру применить стартовое положение до перехода.
    // Таймер — страховка на случай фоновой вкладки, где кадров не будет
    // и карта осталась бы навсегда прозрачной.
    const land = () => node.classList.remove('dealing');
    requestAnimationFrame(() => requestAnimationFrame(land));
    setTimeout(land, 80);
  }

  /** Переворачивает уже лежащую карту лицом вверх. */
  function reveal(node, card) {
    if (!node || !node.classList.contains('face-down')) return;
    const front = node.querySelector('.card-front');
    if (front && card) {
      front.innerHTML = '';
      front.classList.toggle('red', !!card.red);
      front.append(corner(card.rank, card.suit, 'top-left'), corner(card.rank, card.suit, 'bottom-right'));
      front.appendChild(card.rank >= 10 ? courtField(card.rank, card.suit) : pipField(card.rank, card.suit));
    }
    node.classList.remove('face-down');
    node.classList.add('revealing');
    setTimeout(() => node.classList.remove('revealing'), 600);
  }

  /**
   * Карта вылетает рубашкой вверх и переворачивается в полёте — так добирают
   * дилеры у крупных разработчиков. node создаётся с options.hidden.
   */
  function dealFlipped(node, card, originRect, delay) {
    dealFrom(node, originRect, delay);
    setTimeout(() => reveal(node, card), (delay || 0) + 200);
  }

  return { create, dealFrom, dealFlipped, reveal, SUIT_SYMBOLS, RANK_LABELS };
})();

if (typeof window !== 'undefined') window.Cards = Cards;
