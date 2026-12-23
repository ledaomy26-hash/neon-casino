'use strict';

/*
  Казино-холдем (Casino Hold'em) против дилера: анте, флоп, одно решение — колл или пас.
  Это не покер между игроками: ставок на тёрне и ривере в этой игре нет по правилам.

  Переделано 23.12.2026 по разбору Habanero «Caribbean Hold'em»: таблица
  выплат сбоку от стола, а не между столом и кнопками; на сукне места анте и
  колла с фишками; после колла тёрн, ривер и карты дилера открываются по
  очереди; выигравшая строка таблицы подсвечивается; итог — крупный штамп.
  Математика (poker-math.js) не тронута.
*/

(function () {
  const { el, money, toast, sound, pause } = UI;
  const math = POKER_MATH;

  // Строки таблицы выплат: категория комбинации → множитель анте.
  const PAYROWS = [
    ['Роял-флеш', '100:1', (hand) => hand.category === 8 && hand.royal],
    ['Стрит-флеш', '20:1', (hand) => hand.category === 8 && !hand.royal],
    ['Каре', '10:1', (hand) => hand.category === 7],
    ['Фулл-хаус', '3:1', (hand) => hand.category === 6],
    ['Флеш', '2:1', (hand) => hand.category === 5],
    ['Остальное', '1:1', (hand) => hand.category <= 4],
  ];

  function mount(container) {
    let round = null;
    let busy = false;
    let destroyed = false;

    let playerNodes = [];
    let dealerNodes = [];
    let boardNodes = [];

    const root = el('div', 'game holdem');

    const table = el('div', 'hd-table');
    const shoe = el('div', 'hd-shoe');
    shoe.append(el('div', 'shoe-body'), el('div', 'shoe-label', "CASINO HOLD'EM"));

    // Правило «дилер входит с пары четвёрок» написано в таблице выплат рядом со столом.
    const dealerArea = el('div', 'hd-area dealer');
    const dealerCards = el('div', 'cards');
    const dealerHand = el('div', 'hd-combo', '');
    dealerArea.append(el('div', 'area-title', 'Дилер'), dealerCards, dealerHand);

    const boardArea = el('div', 'hd-board');
    const boardCards = el('div', 'cards');
    boardArea.append(boardCards);

    const message = el('div', 'hd-message', 'Поставьте анте и раздайте карты');

    const playerArea = el('div', 'hd-area player');
    const playerCards = el('div', 'cards');
    const playerHand = el('div', 'hd-combo', '');
    playerArea.append(playerCards, playerHand);

    // Места для ставок на сукне: анте и колл.
    const spots = el('div', 'hd-spots');
    const anteSpot = el('div', 'bet-spot empty');
    const callSpot = el('div', 'bet-spot empty');
    anteSpot.append(el('span', 'spot-name', 'Анте'));
    callSpot.append(el('span', 'spot-name', 'Колл'));
    spots.append(anteSpot, callSpot);

    const paytable = el('div', 'hd-paytable');
    paytable.appendChild(el('div', 'paytable-title', 'Выплата на анте'));
    const payNodes = PAYROWS.map(([name, pay]) => {
      const row = el('div', 'paytable-row');
      row.append(el('span', null, name), el('span', 'paytable-pay', pay));
      paytable.appendChild(row);
      return row;
    });
    paytable.appendChild(el('p', 'paytable-note', 'Дилер входит в игру с пары четвёрок. ' +
      'Не вошёл — колл возвращается, анте платится по таблице.'));

    const side = el('div', 'hd-side');
    side.appendChild(paytable);

    const betPanel = UI.betPanel({ initial: 100, label: 'Анте', steps: [50, 100, 250, 500, 1000, 2500], onChange: (value) => {
      if (!round || round.stage === 'done') setSpot(anteSpot, value, true);
    }, limit: Limits.panel('poker') });

    const dealButton = el('button', 'btn primary', 'Раздать');
    const callButton = el('button', 'btn action', 'Колл');
    const foldButton = el('button', 'btn action ghost', 'Пас');
    [dealButton, callButton, foldButton].forEach((button) => { button.type = 'button'; });

    // На узком экране таблица выплат спрятана — открывается этой кнопкой.
    const payToggle = el('button', 'btn ghost paytable-toggle', 'Выплаты');
    payToggle.type = 'button';
    payToggle.addEventListener('click', () => {
      side.classList.toggle('open');
      payToggle.setAttribute('aria-expanded', side.classList.contains('open') ? 'true' : 'false');
    });

    const actionButtons = el('div', 'control-buttons');
    const stake = el('div', 'hd-stake', '');
    actionButtons.append(dealButton, callButton, foldButton, payToggle, stake);

    const controls = el('div', 'controls');
    controls.append(betPanel.root, actionButtons);

    // Места ставок справа от карт игрока — стол ниже, пульт остаётся в экране.
    const playerRow = el('div', 'hd-player-row');
    playerRow.append(playerArea, spots);
    table.append(shoe, dealerArea, boardArea, message, playerRow);
    const layout = el('div', 'hd-layout');
    layout.append(table, side);
    root.append(layout, controls);
    container.appendChild(root);

    /* ---------- стол ---------- */

    function setSpot(spot, amount, preview) {
      const old = spot.querySelector('.chip-token');
      if (old) old.remove();
      const label = spot.querySelector('.bet-spot-label') || el('span', 'bet-spot-label');
      if (amount > 0) {
        const chip = UI.chip(amount, preview ? null : 'drop');
        spot.insertBefore(chip, spot.firstChild);
        spot.classList.remove('empty');
        label.textContent = money(amount);
        spot.appendChild(label);
        spot.style.opacity = preview ? '0.55' : '';
      } else {
        spot.classList.add('empty');
        label.remove();
        spot.style.opacity = '';
      }
    }

    function dealCard(host, card, hidden, delay) {
      const node = Cards.create(hidden ? null : card, { hidden });
      host.appendChild(node);
      Cards.dealFrom(node, shoe.getBoundingClientRect(), delay);
      setTimeout(() => { if (!destroyed) sound.card(); }, delay || 0);
      return node;
    }

    function clearTable() {
      UI.clearStamp(table);
      dealerCards.innerHTML = '';
      boardCards.innerHTML = '';
      playerCards.innerHTML = '';
      playerNodes = [];
      dealerNodes = [];
      boardNodes = [];
      dealerHand.textContent = '';
      playerHand.textContent = '';
      dealerHand.className = 'hd-combo';
      playerHand.className = 'hd-combo';
      for (const row of payNodes) row.classList.remove('lit');
      setSpot(callSpot, 0);
    }

    /* Карты приходят в порядке раздачи: сначала игроку, потом дилеру, потом флоп. */
    function layoutCards() {
      playerNodes = round.player.map((card, index) => dealCard(playerCards, card, false, index * 200));
      dealerNodes = round.dealer.map((card, index) => dealCard(dealerCards, card, true, 400 + index * 200));
      boardNodes = round.board.map((card, index) => {
        const hidden = index >= round.revealed;
        return dealCard(boardCards, card, hidden, 800 + index * 160);
      });
    }

    /** Вскрытие по очереди: тёрн, ривер, затем обе карты дилера. */
    async function revealAll() {
      for (let index = 3; index < round.board.length; index++) {
        await pause(420);
        if (destroyed) return;
        Cards.reveal(boardNodes[index], round.board[index]);
        sound.card();
      }
      await pause(360);
      if (destroyed) return;
      for (let index = 0; index < round.dealer.length; index++) {
        Cards.reveal(dealerNodes[index], round.dealer[index]);
        sound.card();
        await pause(320);
        if (destroyed) return;
      }
    }

    function showCombos() {
      if (!round.hands) return;
      playerHand.textContent = round.hands.player.name;
      const tone = { lose: 'lose', win: 'win', nodealer: 'win' }[round.result] || '';
      playerHand.className = `hd-combo ${tone}`.trim();
      dealerHand.textContent = round.hands.dealer.qualified
        ? round.hands.dealer.name
        : `${round.hands.dealer.name} — не входит в игру`;
      dealerHand.className = 'hd-combo';
      if (round.result === 'win' || round.result === 'nodealer') {
        PAYROWS.forEach(([, , test], index) => {
          if (test(round.hands.player)) payNodes[index].classList.add('lit');
        });
      }
    }

    /* До решения показываем силу того, что уже видно: свои две карты плюс флоп. */
    function showCurrentHand() {
      const known = round.player.concat(round.board.slice(0, round.revealed));
      if (known.some((card) => card.hidden)) return;
      const hand = math.evaluate(known);
      playerHand.textContent = hand.name;
      playerHand.className = 'hd-combo';
    }

    function updateStake() {
      if (!round) { stake.textContent = ''; return; }
      const call = round.call || round.ante * math.CALL_MULTIPLIER;
      stake.textContent = round.stage === 'decide'
        ? `Анте ${money(round.ante)} · колл ${money(call)} ${UI.currency()}`
        : `В игре ${money(round.totalBet)} ${UI.currency()}`;
    }

    function updateButtons() {
      const deciding = round && round.stage === 'decide';
      const callCost = round ? round.ante * math.CALL_MULTIPLIER : 0;
      dealButton.hidden = !!deciding;
      dealButton.disabled = busy;
      dealButton.textContent = round && round.stage === 'done' ? 'Новая раздача' : 'Раздать';
      callButton.hidden = !deciding;
      foldButton.hidden = !deciding;
      callButton.disabled = !deciding || busy || Wallet.balance < callCost;
      foldButton.disabled = !deciding || busy;
      betPanel.setEnabled(!deciding && !busy);
      callButton.textContent = deciding ? `Колл ${money(callCost)} ${UI.currency()}` : 'Колл';
    }

    /* ---------- ход игры ---------- */

    async function deal() {
      if (busy) return;
      const ante = betPanel.value;
      const overCap = Limits.problem('poker', { bet: ante });
      if (overCap) {
        toast(overCap, 'error');
        return;
      }

      // Колл стоит ещё две анте: без запаса игрок сможет только спасовать.
      const need = ante * (1 + math.CALL_MULTIPLIER);
      if (Wallet.balance < need) {
        toast(`Нужен запас на колл — ${money(need)} ${UI.currency()}`, 'error');
        return;
      }
      if (!Wallet.bet(ante, 'poker')) {
        toast(Wallet.refusal('Недостаточно средств на балансе'), 'error');
        return;
      }

      busy = true;
      message.textContent = 'Раздача…';
      clearTable();
      setSpot(anteSpot, ante);
      sound.chip();
      updateButtons();

      try {
        round = await Engine.poker.start(ante);
      } catch (error) {
        toast(error.message || 'Раздача не состоялась', 'error');
        busy = false;
        updateButtons();
        return;
      }

      layoutCards();
      updateStake();
      await pause(1300);
      if (destroyed) return;

      showCurrentHand();
      busy = false;
      message.textContent = 'Колл или пас?';
      updateButtons();
    }

    async function act(action) {
      if (!round || busy || round.stage !== 'decide') return;

      if (action === 'call') {
        const extra = round.ante * math.CALL_MULTIPLIER;
        if (!Wallet.adjust(-extra, 'poker')) {
          toast('Недостаточно средств на колл', 'error');
          return;
        }
        setSpot(callSpot, extra);
        sound.chip();
      }

      busy = true;
      message.textContent = action === 'call' ? 'Вскрываемся…' : 'Пас';
      updateButtons();

      const before = round;
      try {
        round = await Engine.poker.act(round, action);
      } catch (error) {
        toast(error.message || 'Ход не принят', 'error');
        round = before;
        if (action === 'call') {
          Wallet.adjust(round.ante * math.CALL_MULTIPLIER, 'poker');
          setSpot(callSpot, 0);
        }
        busy = false;
        updateButtons();
        return;
      }

      if (action === 'call') {
        await revealAll();
        if (destroyed) return;
        showCombos();
      }

      updateStake();
      finish();
    }

    function finish() {
      message.textContent = round.message;
      Wallet.settle(round.win, 'poker', { bet: round.totalBet, label: round.message });

      const results = {
        win: ['win', 'Выигрыш', null],
        nodealer: ['win', 'Дилер не вошёл', 'колл возвращён, анте по таблице'],
        push: ['push', 'Ничья', 'ставки возвращены'],
        lose: ['lose', 'Проигрыш', null],
        fold: ['lose', 'Пас', 'анте остаётся у казино'],
      };
      const [kind, title, note] = results[round.result] || ['info', 'Раунд закрыт', null];
      UI.stamp(table, {
        kind,
        title,
        amount: kind === 'win' ? round.win : null,
        note,
        big: round.win >= round.totalBet * 4,
      });

      if (round.win > round.totalBet) sound.win();
      else if (round.win === 0) sound.lose();

      busy = false;
      updateButtons();
    }

    dealButton.addEventListener('click', deal);
    callButton.addEventListener('click', () => act('call'));
    foldButton.addEventListener('click', () => act('fold'));
    const unbindKey = UI.bindMainKey(() => {
      if (!round || round.stage === 'done') deal();
    });

    setSpot(anteSpot, betPanel.value, true);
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
  window.Games.poker = {
    id: 'poker',
    title: 'Казино холдем',
    subtitle: 'Против дилера · RTP 99,1%',
    icon: '',
    mount,
  };
})();
