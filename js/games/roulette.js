'use strict';

/*
  Европейская рулетка: одно зеро, преимущество казино 2,70%.

  Переделано 23.12.2026 по разбору Pragmatic «Roulette»: на столе настоящие
  фишки, при наведении на ставку подсвечиваются все числа, которые она
  покрывает, числа со ставками обведены на колесе, выигравшее число отмечено
  латунным кольцом («долли») до следующей ставки, итог — штамп на сукне.
*/

(function () {
  const { el, money, sleep, toast, sound } = UI;
  const math = ROULETTE_MATH;
  const COLOR_NAMES = { red: 'красное', black: 'чёрное', green: 'зеро' };

  function mount(container) {
    let busy = false;
    let destroyed = false;
    let bets = [];          // [{ type, value, amount }]
    let lastBets = [];
    const history = [];

    const root = el('div', 'game roulette');
    const stage = el('div', 'roulette-stage');

    /* ---------- колесо ---------- */

    const wheelWrap = el('div', 'wheel-wrap');
    const wheel = RouletteWheel.create(wheelWrap);
    if (sound.preload) sound.preload(); // записи колеса и фишки — заранее, к первому вращению
    const resultBadge = el('div', 'wheel-result hidden', '—');
    wheelWrap.appendChild(resultBadge);

    /* ---------- стол ---------- */

    const table = el('div', 'roulette-table');
    const cellNodes = new Map();   // key → node
    const cellBets = new Map();    // key → описание ставки
    const numberNodes = new Map(); // число → клетка

    function addCell(node, bet, key) {
      node.addEventListener('click', () => placeBet(bet, key, node));
      node.addEventListener('mouseenter', () => showCoverage(bet));
      node.addEventListener('mouseleave', clearCoverage);
      node.addEventListener('focus', () => showCoverage(bet));
      node.addEventListener('blur', clearCoverage);
      cellNodes.set(key, node);
      cellBets.set(key, bet);
      return node;
    }

    const zero = el('button', 'cell-bet zero', '0');
    zero.type = 'button';
    zero.setAttribute('aria-label', 'Ставка на зеро');
    addCell(zero, { type: 'straight', value: 0 }, 'straight:0');
    numberNodes.set(0, zero);

    const numbers = el('div', 'numbers-grid');
    // Сетка как на реальном столе: три ряда по 12 чисел.
    for (let row = 2; row >= 0; row--) {
      for (let column = 0; column < 12; column++) {
        const number = column * 3 + row + 1;
        const node = el('button', `cell-bet number ${math.colorOf(number)}`, String(number));
        node.type = 'button';
        node.setAttribute('aria-label', `Ставка на ${number}`);
        numbers.appendChild(addCell(node, { type: 'straight', value: number }, `straight:${number}`));
        numberNodes.set(number, node);
      }
    }

    const columnsBar = el('div', 'columns-bar');
    [3, 2, 1].forEach((column) => {
      const node = el('button', 'cell-bet outside', '2:1');
      node.type = 'button';
      node.title = `Колонка ${column}`;
      node.setAttribute('aria-label', `Ставка на колонку ${column}`);
      columnsBar.appendChild(addCell(node, { type: 'column', value: column }, `column:${column}`));
    });

    const dozensBar = el('div', 'dozens-bar');
    [['1–12', 1], ['13–24', 2], ['25–36', 3]].forEach(([label, value]) => {
      const node = el('button', 'cell-bet outside', label);
      node.type = 'button';
      dozensBar.appendChild(addCell(node, { type: 'dozen', value }, `dozen:${value}`));
    });

    const outsideBar = el('div', 'outside-bar');
    [
      ['1–18', { type: 'low' }, 'low'],
      ['Чёт', { type: 'even' }, 'even'],
      ['Красное', { type: 'red' }, 'red'],
      ['Чёрное', { type: 'black' }, 'black'],
      ['Нечёт', { type: 'odd' }, 'odd'],
      ['19–36', { type: 'high' }, 'high'],
    ].forEach(([label, bet, key]) => {
      const node = el('button', `cell-bet outside ${key}`, label);
      node.type = 'button';
      outsideBar.appendChild(addCell(node, bet, key));
    });

    const grid = el('div', 'table-grid');
    grid.append(zero, numbers, columnsBar);
    table.append(grid, dozensBar, outsideBar);

    const historyBar = el('div', 'roulette-history');
    const board = el('div', 'roulette-board');
    board.append(wheelWrap, table);
    stage.append(historyBar, board);

    /* ---------- пульт ---------- */

    // Первая фишка — наибольшая из 25, 50, 100, которую можно поставить на одно число при текущем
    // потолке выигрыша: иначе первое же нажатие на число упрётся в отказ.
    const straightMax = Limits.maxBet('roulette', { type: 'straight' });
    const firstChip = [25, 50, 100].filter((step) => step <= straightMax).pop() || 25;
    const betPanel = UI.betPanel({ initial: firstChip, label: 'Фишка', steps: [25, 50, 100, 250, 500, 1000], limit: Limits.panel('roulette') });

    const totalLabel = el('div', 'roulette-total', 'На столе: 0');
    const spinButton = el('button', 'btn primary', 'Запустить шарик');
    const repeatButton = el('button', 'btn ghost', 'Повторить');
    const clearButton = el('button', 'btn ghost', 'Убрать ставки');
    spinButton.type = clearButton.type = repeatButton.type = 'button';

    const buttons = el('div', 'control-buttons');
    buttons.append(spinButton, repeatButton, clearButton, totalLabel);

    const controls = el('div', 'controls');
    controls.append(betPanel.root, buttons);

    root.append(stage, controls);
    container.appendChild(root);

    /* ---------- подсветка покрытия ---------- */

    /** Наведение на ставку подсвечивает все числа, которые она покрывает. */
    function showCoverage(bet) {
      if (busy) return;
      clearCoverage();
      for (const [number, node] of numberNodes) {
        if (math.covers(bet, number)) node.classList.add('covered');
      }
    }

    function clearCoverage() {
      for (const node of numberNodes.values()) node.classList.remove('covered');
    }

    function clearDolly() {
      for (const node of numberNodes.values()) node.classList.remove('dolly');
    }

    /* ---------- колесо выезжает вперёд на время вращения ---------- */

    // Как у живых столов: нажали «Запустить шарик» — колесо крупно в центре экрана,
    // стол затемнён; шарик лёг — колесо возвращается на место.
    let backdrop = null;

    function spotlightIn() {
      const rect = wheelWrap.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const phone = vw <= 720;
      const widest = phone ? vw - 16 : Math.min(vw * 0.62, 780);
      const tallest = (vh - (phone ? 150 : 120)) / 0.82; // колесо в наклоне ниже, чем шире
      const target = Math.min(widest, tallest);
      const scale = Math.max(1, target / rect.width);
      const dx = vw / 2 - (rect.left + rect.width / 2);
      const dy = (phone ? vh * 0.44 : vh / 2 + 24) - (rect.top + rect.height / 2);
      wheel.setResolution(rect.width * scale); // чёткая картинка на увеличении
      backdrop = el('div', 'wheel-backdrop');
      document.body.appendChild(backdrop);
      UI.frame(() => { if (backdrop) backdrop.classList.add('on'); });
      wheelWrap.classList.add('spotlight');
      wheelWrap.style.transform = `translate(${dx}px, ${dy}px) scale(${scale})`;
    }

    function spotlightOut() {
      wheelWrap.style.transform = '';
      if (backdrop) {
        const node = backdrop;
        backdrop = null;
        node.classList.remove('on');
        setTimeout(() => node.remove(), 500);
      }
      setTimeout(() => wheelWrap.classList.remove('spotlight'), 650);
    }

    /* ---------- ставки ---------- */

    function keyOf(bet) {
      return bet.value != null ? `${bet.type}:${bet.value}` : bet.type;
    }

    function placeBet(bet, key, node) {
      if (busy) return;
      const amount = betPanel.value;
      if (totalBet() + amount > Wallet.balance) {
        toast(Wallet.refusal('Недостаточно средств на балансе'), 'error');
        return;
      }
      // Потолок считается по всей раскладке: фишка, с которой стол может выиграть больше, не ложится.
      const next = bets.map((item) => Object.assign({}, item));
      const same = next.find((item) => keyOf(item) === key);
      if (same) same.amount += amount;
      else next.push(Object.assign({ amount }, bet));
      const overCap = Limits.problem('roulette', { bets: next });
      if (overCap) {
        toast(overCap, 'error');
        return;
      }

      // Новая ставка открывает новый раунд: прошлый итог со стола убираем.
      clearDolly();
      UI.clearStamp(wheelWrap);

      const existing = bets.find((item) => keyOf(item) === key);
      if (existing) existing.amount += amount;
      else bets.push(Object.assign({ amount }, bet));
      sound.chip();
      renderBets(key);
      node.classList.remove('pulse');
      void node.offsetWidth;
      node.classList.add('pulse');
    }

    function totalBet() {
      return math.totalOf(bets);
    }

    function renderBets(changedKey) {
      for (const [key, node] of cellNodes) {
        const bet = bets.find((item) => keyOf(item) === key);
        const old = node.querySelector('.placed-chip');
        if (bet) {
          if (!old || key === changedKey || old.dataset.amount !== String(bet.amount)) {
            if (old) old.remove();
            const chip = UI.chip(bet.amount, 'placed-chip');
            chip.dataset.amount = String(bet.amount);
            node.appendChild(chip);
          }
        } else if (old) {
          old.remove();
        }
      }
      totalLabel.textContent = `На столе: ${money(totalBet())}`;
      spinButton.disabled = busy || bets.length === 0;
      repeatButton.disabled = busy || !lastBets.length;
      clearButton.disabled = busy || !bets.length;
    }

    function clearBets() {
      bets = [];
      renderBets();
    }

    function restoreLast() {
      if (busy || !lastBets.length) return false;
      const restored = lastBets.map((bet) => Object.assign({}, bet));
      if (math.totalOf(restored) > Wallet.balance) {
        toast('Недостаточно средств для повтора', 'error');
        return false;
      }
      const overCap = Limits.problem('roulette', { bets: restored });
      if (overCap) {
        toast(overCap, 'error');
        return false;
      }
      clearDolly();
      UI.clearStamp(wheelWrap);
      bets = restored;
      sound.chip();
      renderBets();
      return true;
    }

    /* ---------- розыгрыш ---------- */

    async function spin() {
      if (busy || !bets.length) return;
      const total = totalBet();
      // Касса могла уменьшиться, пока фишки лежали на столе.
      const overCap = Limits.problem('roulette', { bets });
      if (overCap) {
        toast(overCap, 'error');
        return;
      }
      if (!Wallet.bet(total, 'roulette')) {
        toast(Wallet.refusal('Недостаточно средств на балансе'), 'error');
        return;
      }

      busy = true;
      lastBets = bets.map((bet) => Object.assign({}, bet));
      clearCoverage();
      clearDolly();
      UI.clearStamp(wheelWrap);
      renderBets();
      betPanel.setEnabled(false);
      // Пока шарик в игре, бейдж прячем — результат читается по колесу.
      resultBadge.className = 'wheel-result hidden';

      // Числа со ставками «на число» обводятся на колесе.
      wheel.setMarks(bets.filter((bet) => bet.type === 'straight').map((bet) => bet.value));
      spotlightIn();

      let round;
      try {
        round = await Engine.roulette.spin(bets, total);
      } catch (error) {
        toast(error.message || 'Раунд не состоялся', 'error');
        spotlightOut();
        wheel.setMarks([]);
        busy = false;
        betPanel.setEnabled(true);
        renderBets();
        return;
      }

      await animate(round);
      if (destroyed) return;

      resultBadge.textContent = String(round.number);
      resultBadge.className = `wheel-result ${round.color}`;

      const won = round.win;
      Wallet.settle(won, 'roulette', { bet: total, label: `Выпало ${round.number}` });

      history.unshift(round.number);
      if (history.length > 14) history.pop();
      renderHistory();

      // Итог на столе: кольцо на выпавшем числе, выигравшие ставки светятся,
      // проигравшие фишки уходят со стола.
      const hitNode = numberNodes.get(round.number);
      if (hitNode) hitNode.classList.add('dolly');
      for (const [key, node] of cellNodes) {
        const bet = bets.find((item) => keyOf(item) === key);
        if (!bet) continue;
        if (math.covers(bet, round.number)) node.classList.add('hit');
        else {
          const chip = node.querySelector('.placed-chip');
          if (chip) chip.classList.add('lost');
        }
      }

      const note = `Выпало ${round.number} · ${COLOR_NAMES[round.color] || ''}`;
      if (won > 0) {
        sound.win();
        UI.stamp(wheelWrap, { kind: 'win', title: 'Выигрыш', amount: won, note, big: won >= total * 10 });
      } else {
        sound.lose();
        UI.stamp(wheelWrap, { kind: 'lose', title: 'Мимо', note });
      }

      // Итог виден крупно на выехавшем колесе, потом колесо уезжает на место,
      // и на столе видно кольцо на числе и выигравшие фишки.
      await sleep(UI.fast() ? 500 : 1500);
      if (destroyed) return;
      spotlightOut();
      await sleep(UI.fast() ? 500 : 1300);
      if (destroyed) return;
      wheel.setMarks([]);
      for (const node of cellNodes.values()) node.classList.remove('hit');
      clearBets();
      busy = false;
      betPanel.setEnabled(true);
      renderBets();
    }

    async function animate(round) {
      sound.click();
      // Звук ведёт само колесо: шорох по скорости шарика, удары о перегородки
      // в момент, когда шарик их пересекает, стук в кармане в конце.
      const wheelSound = sound.wheel;
      if (wheelSound) wheelSound.start(UI.fast());
      wheel.onEvent = (type, value) => {
        if (!wheelSound || destroyed) return;
        if (type === 'speed') wheelSound.speed(value);
        else if (type === 'deflector') wheelSound.deflector();
        else if (type === 'fret') wheelSound.fret(value);
        else if (type === 'settle') { wheelSound.stop(); wheelSound.settle(); }
      };

      await wheel.spinTo(round.number, { fast: UI.fast() });
      wheel.onEvent = null;
      if (wheelSound) wheelSound.stop();
    }

    function renderHistory() {
      // Пустую строку истории не показываем — на телефоне каждая строка на счету.
      historyBar.classList.toggle('empty', history.length === 0);
      historyBar.innerHTML = '';
      historyBar.append(el('span', 'history-label', 'История'));
      for (const number of history) {
        historyBar.appendChild(el('span', `history-item ${math.colorOf(number)}`, String(number)));
      }
    }

    spinButton.addEventListener('click', spin);
    clearButton.addEventListener('click', () => {
      if (busy) return;
      sound.click();
      clearBets();
    });
    repeatButton.addEventListener('click', () => restoreLast());

    // Пробел: крутить; если стол пуст — повторить прошлые ставки и крутить.
    const unbindKey = UI.bindMainKey(() => {
      if (busy) return;
      if (!bets.length && !restoreLast()) return;
      spin();
    });

    renderBets();
    renderHistory();

    return {
      destroy() {
        destroyed = true;
        unbindKey();
        if (sound.wheel) sound.wheel.stop();
        if (backdrop) backdrop.remove();
        wheel.destroy();
        root.remove();
      },
    };
  }

  window.Games = window.Games || {};
  window.Games.roulette = {
    id: 'roulette',
    title: 'Европейская рулетка',
    subtitle: 'Одно зеро · RTP 97,3%',
    icon: '',
    mount,
  };
})();
