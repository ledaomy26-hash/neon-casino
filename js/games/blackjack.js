'use strict';

/*
  Блэкджек: выплата 3:2, дилер стоит на мягких 17, удвоение и одно разделение.

  Переделано 23.12.2026 по разбору Relax «Blackjack Neo»: дилер добирает по
  одной карте — она вылетает рубашкой вверх и переворачивается в полёте, сумма
  растёт после каждой; карты в руке ложатся внахлёст, под рукой игрока — свет
  лампы; на сукне круг ставки с фишкой и напечатанные правила; кнопки
  появляются по ситуации; подсказка лучшего хода по базовой стратегии; итог —
  штамп. Математика (blackjack-math.js) не тронута.
*/

(function () {
  const { el, money, toast, sound, pause } = UI;
  const math = BLACKJACK_MATH;

  /* ---------- базовая стратегия: S17, удвоение на любых двух, одно разделение ---------- */

  function cardPoints(card) {
    return card.rank === 0 ? 11 : Math.min(10, card.rank + 1);
  }

  function recommend(hand, upCard, available) {
    const d = cardPoints(upCard);
    const cards = hand.cards;
    const can = (action) => available.includes(action);

    let hard = 0;
    let aces = 0;
    for (const card of cards) {
      if (card.rank === 0) { aces += 1; hard += 1; } else hard += Math.min(10, card.rank + 1);
    }
    const soft = aces > 0 && hard + 10 <= 21;
    const total = soft ? hard + 10 : hard;

    if (cards.length === 2 && can('split')) {
      const p = cardPoints(cards[0]);
      if (p === 11 || p === 8) return 'split';
      if (p === 9 && d !== 7 && d < 10) return 'split';
      if (p === 7 && d <= 7) return 'split';
      if (p === 6 && d <= 6) return 'split';
      if (p === 4 && (d === 5 || d === 6)) return 'split';
      if ((p === 2 || p === 3) && d <= 7) return 'split';
    }

    if (soft) {
      if (total >= 19) return 'stand';
      if (total === 18) {
        if (d >= 3 && d <= 6) return can('double') ? 'double' : 'stand';
        return d <= 8 ? 'stand' : 'hit';
      }
      if (total === 17) return d >= 3 && d <= 6 && can('double') ? 'double' : 'hit';
      if (total >= 15) return d >= 4 && d <= 6 && can('double') ? 'double' : 'hit';
      return d >= 5 && d <= 6 && can('double') ? 'double' : 'hit';
    }

    if (total >= 17) return 'stand';
    if (total >= 13) return d <= 6 ? 'stand' : 'hit';
    if (total === 12) return d >= 4 && d <= 6 ? 'stand' : 'hit';
    if (total === 11) return d <= 10 && can('double') ? 'double' : 'hit';
    if (total === 10) return d <= 9 && can('double') ? 'double' : 'hit';
    if (total === 9) return d >= 3 && d <= 6 && can('double') ? 'double' : 'hit';
    return 'hit';
  }

  function hintsOn() {
    return Store.state.settings.hints !== false;
  }

  function mount(container) {
    let round = null;
    let busy = false;
    let destroyed = false;
    // Итог руки показываем только после хода дилера — иначе интрига ломается:
    // «Проигрыш» под рукой, пока дилер ещё открывает карту.
    let revealed = false;

    // Узлы уже лежащих карт — чтобы раздавать только новые, а не перерисовывать стол.
    let dealerNodes = [];
    let handViews = [];

    const root = el('div', 'game blackjack');

    const table = el('div', 'bj-table');
    const shoe = el('div', 'bj-shoe');
    shoe.append(el('div', 'shoe-body'), el('div', 'shoe-label', 'ВЫПЛАТА 3:2'));

    // Правила, напечатанные на сукне дугой — как на настоящем столе.
    const print = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    print.setAttribute('class', 'table-print');
    print.setAttribute('viewBox', '0 0 640 70');
    print.setAttribute('aria-hidden', 'true');
    print.innerHTML = '<defs><path id="bj-arc" d="M20 12 Q320 100 620 12"/></defs>' +
      '<text><textPath href="#bj-arc" startOffset="50%" text-anchor="middle">' +
      'БЛЭКДЖЕК ПЛАТИТ 3 К 2 · ДИЛЕР СТОИТ НА 17</textPath></text>';

    const dealerArea = el('div', 'bj-area dealer');
    const dealerCards = el('div', 'cards');
    const dealerScore = el('div', 'score', '');
    dealerArea.append(el('div', 'area-title', 'Дилер'), dealerCards, dealerScore);

    const message = el('div', 'bj-message', 'Сделайте ставку и раздайте карты');

    const playerArea = el('div', 'bj-area player');
    const playerHands = el('div', 'hands');
    const spot = el('div', 'bet-spot empty');
    const spotLabel = el('span', 'bet-spot-label', 'Ставка');
    spot.appendChild(spotLabel);
    playerArea.append(playerHands, spot);

    const betPanel = UI.betPanel({
      initial: 100, steps: [50, 100, 250, 500, 1000, 2500], onChange: (value) => updateSpot(value),
      limit: Limits.panel('blackjack'),
    });

    const dealButton = el('button', 'btn primary', 'Раздать');
    const hitButton = el('button', 'btn action', 'Ещё');
    const standButton = el('button', 'btn action', 'Хватит');
    const doubleButton = el('button', 'btn action ghost', 'Удвоить');
    const splitButton = el('button', 'btn action ghost', 'Разделить');
    [dealButton, hitButton, standButton, doubleButton, splitButton].forEach((button) => { button.type = 'button'; });

    const actionButtons = el('div', 'control-buttons');
    actionButtons.append(dealButton, hitButton, standButton, doubleButton, splitButton);

    const controls = el('div', 'controls');
    controls.append(betPanel.root, actionButtons);

    table.append(shoe, dealerArea, print, message, playerArea);
    root.append(table, controls);
    container.appendChild(root);

    /* ---------- круг ставки ---------- */

    function updateSpot(value) {
      const amount = value != null ? value : (round && round.stage === 'player' ? round.totalBet : betPanel.value);
      const old = spot.querySelector('.chip-token');
      if (old && old.dataset.amount === String(amount)) return;
      if (old) old.remove();
      if (amount > 0) {
        const chip = UI.chip(amount, 'drop');
        chip.dataset.amount = String(amount);
        spot.insertBefore(chip, spotLabel);
        spot.classList.remove('empty');
        spotLabel.textContent = `${money(amount)} ${UI.currency()}`;
      } else {
        spot.classList.add('empty');
        spotLabel.textContent = 'Ставка';
      }
    }

    /* ---------- раздача карт ---------- */

    function dealCard(host, card, hidden, delay) {
      const node = Cards.create(hidden ? null : card, { hidden });
      host.appendChild(node);
      Cards.dealFrom(node, shoe.getBoundingClientRect(), delay);
      setTimeout(() => { if (!destroyed) sound.card(); }, delay || 0);
      return node;
    }

    function setDealerScore(count) {
      const cards = round.dealer.cards.slice(0, count);
      const value = math.handValue(cards);
      dealerScore.textContent = String(value.total);
      dealerScore.classList.toggle('bust', value.total > 21);
    }

    /** Первые две карты дилера: одна открыта, вторая рубашкой вверх. */
    function dealDealerOpening() {
      const cards = round.dealer.cards;
      for (let index = dealerNodes.length; index < Math.min(2, cards.length); index++) {
        // Первые две карты раздаются вперемешку с картами игрока — отсюда шаг задержки.
        const hidden = index === 1;
        dealerNodes.push(dealCard(dealerCards, cards[index], hidden, index * 260 + 130));
      }
      dealerScore.textContent = String(math.handValue([cards[0]]).total);
      dealerScore.classList.remove('bust');
    }

    /*
      Ход дилера — по одной карте, с паузами: сначала переворачивается закрытая,
      потом каждая новая вылетает рубашкой вверх и открывается в полёте.
      Раунд уже посчитан движком — анимация только показывает его по шагам.
    */
    async function playDealer() {
      const cards = round.dealer.cards;
      const origin = shoe.getBoundingClientRect();
      const hole = dealerNodes[1];
      if (hole && hole.classList.contains('face-down')) {
        message.textContent = 'Дилер открывает карту';
        await pause(300);
        if (destroyed) return;
        Cards.reveal(hole, cards[1]);
        sound.card();
        await pause(480);
        if (destroyed) return;
        setDealerScore(2);
      }
      for (let index = dealerNodes.length; index < cards.length; index++) {
        message.textContent = 'Дилер добирает';
        await pause(260);
        if (destroyed) return;
        const node = Cards.create(cards[index], { hidden: true });
        dealerCards.appendChild(node);
        Cards.dealFlipped(node, cards[index], origin, 0);
        sound.card();
        dealerNodes.push(node);
        await pause(620);
        if (destroyed) return;
        setDealerScore(index + 1);
      }
      if (dealerNodes.length >= 2) setDealerScore(cards.length);
    }

    function buildHandView(index) {
      const node = el('div', 'hand');
      const cards = el('div', 'cards');
      const score = el('div', 'score', '');
      const footer = el('div', 'hand-footer');
      node.append(cards, score, footer);
      playerHands.appendChild(node);
      return { node, cards, score, footer, nodes: [], index };
    }

    function syncHands() {
      // Разделение меняет число рук — тогда руки собираются заново.
      if (handViews.length !== round.hands.length) {
        playerHands.innerHTML = '';
        handViews = round.hands.map((_, index) => buildHandView(index));
      }

      round.hands.forEach((hand, index) => {
        const view = handViews[index];

        for (let card = view.nodes.length; card < hand.cards.length; card++) {
          const delay = round.hands.length === 1 && view.nodes.length === 0 && card < 2 ? card * 260 : 0;
          view.nodes.push(dealCard(view.cards, hand.cards[card], false, delay));
        }

        const value = math.handValue(hand.cards);
        view.score.textContent = value.blackjack ? 'BJ' : String(value.total);
        view.score.classList.toggle('bust', value.total > 21);
        view.score.classList.toggle('blackjack', !!value.blackjack);

        view.node.classList.toggle('active', round.active === index && round.stage === 'player');
        view.node.classList.remove('win', 'lose', 'push', 'bust', 'blackjack');
        if (hand.result && revealed) view.node.classList.add(hand.result);

        view.footer.innerHTML = '';
        // Ставку под рукой пишем, только когда рук несколько: у одной руки
        // сумма уже стоит у круга ставки.
        if (round.hands.length > 1) view.footer.append(el('span', 'hand-bet', `${money(hand.bet)} ${UI.currency()}`));
        if (hand.result && revealed) view.footer.append(el('span', `hand-result ${hand.result}`, resultLabel(hand)));
      });
    }

    function resetTable() {
      UI.clearStamp(table);
      dealerCards.innerHTML = '';
      playerHands.innerHTML = '';
      dealerNodes = [];
      handViews = [];
      dealerScore.textContent = '';
    }

    function resultLabel(hand) {
      switch (hand.result) {
        case 'blackjack': return `Блэкджек +${money(hand.win)}`;
        case 'win': return `+${money(hand.win)}`;
        case 'push': return 'Ничья';
        case 'bust': return 'Перебор';
        default: return 'Проигрыш';
      }
    }

    /* ---------- кнопки по ситуации ---------- */

    function updateButtons() {
      const playing = round && round.stage === 'player';
      const available = playing ? math.actions(round) : [];
      const extra = currentHandBet();

      dealButton.hidden = playing || (round && round.stage === 'done' && !revealed);
      dealButton.disabled = busy;
      dealButton.textContent = round && round.stage === 'done' ? 'Новая раздача' : 'Раздать';

      const show = (button, action) => {
        button.hidden = !playing || !available.includes(action);
        button.disabled = busy;
        button.classList.remove('hint');
      };
      show(hitButton, 'hit');
      show(standButton, 'stand');
      show(doubleButton, 'double');
      show(splitButton, 'split');
      if (playing && Wallet.balance < extra) {
        doubleButton.disabled = true;
        splitButton.disabled = true;
      }

      if (playing && !busy && hintsOn()) {
        const hand = round.hands[round.active];
        let advice = recommend(hand, round.dealer.cards[0], available);
        // На удвоение или разделение не хватает денег — советуем взять карту.
        if ((advice === 'double' || advice === 'split') && Wallet.balance < extra) advice = 'hit';
        const target = { hit: hitButton, stand: standButton, double: doubleButton, split: splitButton }[advice];
        if (target && !target.hidden && !target.disabled) target.classList.add('hint');
      }

      betPanel.setEnabled(!playing && !busy);
    }

    function currentHandBet() {
      if (!round) return 0;
      const hand = round.hands[round.active];
      return hand ? hand.bet : 0;
    }

    /* ---------- ход игры ---------- */

    async function deal() {
      if (busy) return;
      const bet = betPanel.value;
      const overCap = Limits.problem('blackjack', { bet });
      if (overCap) {
        toast(overCap, 'error');
        return;
      }
      if (!Wallet.bet(bet, 'blackjack')) {
        toast(Wallet.refusal('Недостаточно средств на балансе'), 'error');
        return;
      }

      busy = true;
      revealed = false;
      message.textContent = 'Раздача…';
      resetTable();
      sound.chip();
      updateSpot(bet);
      updateButtons();

      try {
        round = await Engine.blackjack.start(bet);
      } catch (error) {
        toast(error.message || 'Раздача не состоялась', 'error');
        busy = false;
        updateButtons();
        return;
      }

      syncHands();
      dealDealerOpening();
      await pause(820); // ждём, пока карты долетят
      if (destroyed) return;

      if (round.stage === 'done') {
        await finish();
        return;
      }
      busy = false;
      message.textContent = 'Ваш ход';
      syncHands();
      updateButtons();
    }

    async function act(action) {
      if (!round || busy || round.stage !== 'player') return;
      const before = round.totalBet;

      // Удвоение и разделение требуют довзноса — списываем до хода.
      if (action === 'double' || action === 'split') {
        const extra = round.hands[round.active].bet;
        if (!Wallet.adjust(-extra, 'blackjack')) {
          toast('Недостаточно средств', 'error');
          return;
        }
      }

      busy = true;
      updateButtons();
      if (action === 'hit' || action === 'double') sound.click();

      try {
        round = await Engine.blackjack.act(round, action);
      } catch (error) {
        toast(error.message || 'Ход не принят', 'error');
        if (action === 'double' || action === 'split') Wallet.adjust(round.totalBet - before, 'blackjack');
        busy = false;
        updateButtons();
        return;
      }

      syncHands();
      updateSpot(round.totalBet);
      await pause(440);
      if (destroyed) return;

      if (round.stage === 'done') {
        await finish();
        return;
      }
      busy = false;
      message.textContent = round.hands.length > 1 ? `Рука ${round.active + 1}: ваш ход` : 'Ваш ход';
      updateButtons();
    }

    async function finish() {
      busy = true;
      updateButtons();

      // Дилер играет, только если у игрока осталась живая рука; иначе просто
      // открывает закрытую карту.
      await playDealer();
      if (destroyed) return;

      revealed = true;
      syncHands();
      message.textContent = round.message;

      Wallet.settle(round.win, 'blackjack', { bet: round.totalBet, label: round.message });
      stampResult();

      busy = false;
      updateButtons();
    }

    function stampResult() {
      const hands = round.hands;
      if (hands.length === 1) {
        const hand = hands[0];
        const kinds = {
          blackjack: ['win', 'Блэкджек'],
          win: ['win', 'Выигрыш'],
          push: ['push', 'Ничья'],
          bust: ['lose', 'Перебор'],
          lose: ['lose', 'Проигрыш'],
        };
        const [kind, title] = kinds[hand.result] || ['lose', 'Проигрыш'];
        UI.stamp(table, {
          kind,
          title,
          amount: kind === 'win' ? hand.win : null,
          note: kind === 'push' ? 'ставка возвращена' : null,
        });
      } else if (round.win > 0) {
        UI.stamp(table, { kind: round.win >= round.totalBet ? 'win' : 'push', title: 'Выплата', amount: round.win });
      } else {
        UI.stamp(table, { kind: 'lose', title: 'Проигрыш' });
      }

      if (round.win > round.totalBet) sound.win();
      else if (round.win === 0) sound.lose();
    }

    dealButton.addEventListener('click', deal);
    hitButton.addEventListener('click', () => act('hit'));
    standButton.addEventListener('click', () => act('stand'));
    doubleButton.addEventListener('click', () => act('double'));
    splitButton.addEventListener('click', () => act('split'));
    const unbindKey = UI.bindMainKey(() => {
      if (!round || round.stage === 'done') deal();
    });

    updateSpot(betPanel.value);
    updateButtons();

    return {
      destroy() {
        destroyed = true;
        unbindKey();
        root.remove();
      },
    };
  }

  window.Games = window.Games || {};
  window.Games.blackjack = {
    id: 'blackjack',
    title: 'Блэкджек',
    subtitle: 'Выплата 3:2 · RTP 99,4%',
    icon: '',
    mount,
  };
})();
