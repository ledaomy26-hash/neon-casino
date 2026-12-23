'use strict';

/*
  Кости: игрок сам задаёт шанс, преимущество казино фиксировано — 1%.

  Переделано 23.12.2026 по разбору Hacksaw «Dice»: одна шкала вместо двух —
  зелёная зона выигрыша, красная проигрыша, ручка задаёт порог; после броска
  результат падает на шкалу в точку выпавшего числа. Свои 3D-кубики оставлены:
  у конкурентов их нет, бросок у нас живее. Математика (dice-math.js) не тронута.
*/

(function () {
  const { el, money, toast, sound } = UI;
  const math = DICE_MATH;

  function mount(container) {
    let busy = false;
    let destroyed = false;
    let target = 50;
    let direction = 'under';
    const history = [];

    const root = el('div', 'game dice');
    const stage = el('div', 'dice-stage');

    /* ---------- стол с кубиками ---------- */

    // Два десятичных кубика: левый даёт десятки, правый — единицы.
    // Вместе они читаются как результат броска 00–99.
    const board = el('div', 'dice-board');
    const dice = [0, 1].map((index) => {
      const die = el('div', 'die');
      die.dataset.role = index === 0 ? 'десятки' : 'единицы';
      const cube = el('div', 'die-cube');
      const faces = ['front', 'back', 'right', 'left', 'top', 'bottom'].map((side) => {
        const face = el('div', `die-face ${side}`, '0');
        cube.appendChild(face);
        return face;
      });
      die.appendChild(cube);
      board.appendChild(die);
      return { die, cube, faces, index };
    });
    const shadow = el('div', 'dice-shadow');
    board.appendChild(shadow);

    const readout = el('div', 'dice-readout');
    const rollValue = el('div', 'dice-value idle', '00,00');
    const rollHint = el('div', 'dice-hint', 'Задайте порог и бросьте кости');
    readout.append(rollValue, rollHint);

    const top = el('div', 'dice-top');
    top.append(board, readout);

    /* ---------- шкала ---------- */

    const meter = el('div', 'dice-meter');
    const track = el('div', 'dice-track');
    const trackFill = el('div', 'track-fill');
    track.appendChild(trackFill);
    const marker = el('div', 'track-marker');
    const rollMarker = el('div', 'roll-marker hidden');
    const rollNum = el('span', 'roll-num', '');
    rollMarker.append(rollNum, el('span', 'roll-die'));

    const slider = el('input', 'dice-slider');
    slider.type = 'range';
    slider.min = '1';
    slider.max = '95';
    slider.step = '0.5';
    slider.value = String(target);
    slider.setAttribute('aria-label', 'Порог броска');

    const scale = el('div', 'track-scale');
    for (const tick of ['0', '25', '50', '75', '100']) scale.appendChild(el('span', null, tick));

    // Шкала и подписи считаются от одной ширины — внутренний блок с отступами.
    const meterInner = el('div');
    meterInner.style.position = 'relative';
    meterInner.append(track, marker, rollMarker);
    meter.append(meterInner, slider, scale);

    const stats = el('div', 'dice-stats');
    const directionSwitch = el('div', 'dice-direction');
    directionSwitch.setAttribute('role', 'group');
    directionSwitch.setAttribute('aria-label', 'Направление');
    const underButton = el('button', 'btn ghost active', 'Меньше');
    const overButton = el('button', 'btn ghost', 'Больше');
    underButton.type = overButton.type = 'button';
    directionSwitch.append(underButton, overButton);

    const row = el('div', 'dice-row');
    row.append(directionSwitch, stats);

    const historyBar = el('div', 'dice-history');

    stage.append(top, meter, row, historyBar);

    /* ---------- пульт ---------- */

    // Панель ставки вызывает onChange ещё при создании — размер ставки приходит
    // аргументом, читать betPanel в этот момент нельзя.
    // Потолок выигрыша зависит от шанса: чем меньше шанс, тем меньше наибольшая ставка.
    const betPanel = UI.betPanel({
      initial: 100, steps: [50, 100, 250, 500, 1000, 5000], onChange: (value) => update(value),
      limit: Limits.panel('dice', () => ({ target, direction })),
    });
    const rollButton = el('button', 'btn primary', 'Бросок');
    rollButton.type = 'button';

    const buttons = el('div', 'control-buttons');
    buttons.append(rollButton);

    const controls = el('div', 'controls');
    controls.append(betPanel.root, buttons);

    root.append(stage, controls);
    container.appendChild(root);

    /* ---------- расчёты интерфейса ---------- */

    function update(betValue) {
      const bet = betValue != null ? betValue : betPanel.value;
      const chance = math.chanceOf(target, direction);
      const multiplier = math.multiplierOf(target, direction);
      const payout = Math.round(bet * multiplier);

      stats.innerHTML = '';
      stats.append(
        statChip('Шанс', `${chance.toFixed(2).replace('.', ',')}%`),
        statChip('Множитель', UI.multiplier(multiplier)),
        statChip('Выплата', money(payout)),
        // Сколько реально прибавится к балансу: при шансе 95% это всего +4 со ставки 100.
        statChip('Чистыми', `+${money(payout - bet)}`),
      );

      const percent = Number(target);
      trackFill.style.left = direction === 'under' ? '0%' : `${percent}%`;
      trackFill.style.width = direction === 'under' ? `${percent}%` : `${100 - percent}%`;
      marker.style.left = `${percent}%`;
      marker.textContent = `${direction === 'under' ? '<' : '>'} ${target.toFixed(1).replace('.', ',')}`;
    }

    function statChip(label, value) {
      const node = el('div', 'info-chip');
      node.append(el('span', 'info-label', label), el('strong', 'info-value', value));
      return node;
    }

    slider.addEventListener('input', () => {
      target = Number(slider.value);
      rollMarker.classList.add('hidden');
      betPanel.refreshLimit();
      update();
    });

    function setDirection(next) {
      direction = next;
      underButton.classList.toggle('active', next === 'under');
      overButton.classList.toggle('active', next === 'over');
      underButton.setAttribute('aria-pressed', next === 'under' ? 'true' : 'false');
      overButton.setAttribute('aria-pressed', next === 'over' ? 'true' : 'false');
      rollMarker.classList.add('hidden');
      sound.click();
      betPanel.refreshLimit();
      update();
    }
    underButton.addEventListener('click', () => setDirection('under'));
    overButton.addEventListener('click', () => setDirection('over'));

    /* ---------- бросок ---------- */

    /**
     * Кидает кубики и оставляет на передних гранях цифры результата:
     * левый — десятки, правый — единицы (47,83 → «4» и «7»).
     */
    function throwDice(value) {
      const fast = UI.fast();
      const duration = fast ? 620 : 1250;
      const digits = [Math.floor(value / 10) % 10, Math.floor(value) % 10];

      shadow.classList.remove('landing');
      void shadow.offsetWidth;
      shadow.classList.add('landing');
      shadow.style.setProperty('--land-time', `${duration}ms`);

      dice.forEach((item, index) => {
        // Пока кубик кувыркается, на гранях мелькают случайные цифры.
        for (const face of item.faces) face.textContent = String(Math.floor(Math.random() * 10));
        item.faces[0].textContent = String(digits[index]);

        // Обороты кратны полному кругу, поэтому в конце к игроку повёрнута
        // именно передняя грань с нужной цифрой.
        const turnsX = 360 * (2 + Math.floor(Math.random() * 3));
        const turnsY = 360 * (2 + Math.floor(Math.random() * 3));
        item.cube.style.setProperty('--spin-x', `${turnsX}deg`);
        item.cube.style.setProperty('--spin-y', `${turnsY}deg`);
        item.die.style.setProperty('--throw-time', `${duration}ms`);
        item.die.style.setProperty('--throw-delay', `${index * 70}ms`);

        item.die.classList.remove('throwing');
        void item.die.offsetWidth;   // сброс анимации, иначе повторный бросок не запустится
        item.die.classList.add('throwing');
      });

      // Стук кубиков о стол.
      setTimeout(() => { if (!destroyed) sound.stop(); }, duration * 0.45);
      setTimeout(() => { if (!destroyed) sound.stop(); }, duration * 0.72);

      return UI.sleep(duration + 120);
    }

    /** Результат падает на шкалу — в точку выпавшего числа. */
    function dropMarker(result) {
      rollMarker.classList.remove('win', 'lose', 'hidden');
      rollMarker.style.transition = 'none';
      rollMarker.style.left = '50%';
      void rollMarker.offsetWidth;
      rollMarker.style.transition = '';
      rollMarker.classList.add(result.hit ? 'win' : 'lose');
      rollNum.textContent = result.roll.toFixed(2).replace('.', ',');
      UI.frame(() => { rollMarker.style.left = `${Math.min(100, Math.max(0, result.roll))}%`; });
    }

    async function roll() {
      if (busy || destroyed) return;
      const bet = betPanel.value;
      const overCap = Limits.problem('dice', { bet, target, direction });
      if (overCap) {
        toast(overCap, 'error');
        return;
      }
      if (!Wallet.bet(bet, 'dice')) {
        toast(Wallet.refusal('Недостаточно средств на балансе'), 'error');
        return;
      }

      busy = true;
      rollButton.disabled = true;
      betPanel.setEnabled(false);
      slider.disabled = true;
      UI.clearStamp(stage);
      rollMarker.classList.add('hidden');
      rollValue.classList.remove('win', 'lose');
      rollValue.classList.add('idle');
      rollHint.textContent = 'Бросок…';
      sound.click();

      let result;
      try {
        result = await Engine.dice.roll(bet, target, direction);
      } catch (error) {
        toast(error.message || 'Раунд не состоялся', 'error');
        busy = false;
        rollButton.disabled = false;
        slider.disabled = false;
        betPanel.setEnabled(true);
        rollHint.textContent = 'Задайте порог и бросьте кости';
        return;
      }

      await throwDice(result.roll);
      if (destroyed) return;

      rollValue.textContent = result.roll.toFixed(2).replace('.', ',');
      rollValue.classList.remove('idle');
      rollValue.classList.add(result.hit ? 'win' : 'lose');
      rollHint.textContent = result.hit
        ? `Выигрыш ${money(result.win)} · ${UI.multiplier(result.multiplier)}`
        : `Мимо: нужно ${direction === 'under' ? 'меньше' : 'больше'} ${target.toFixed(1).replace('.', ',')}`;
      dropMarker(result);

      Wallet.settle(result.win, 'dice', {
        bet,
        label: `${direction === 'under' ? '<' : '>'} ${target}`,
      });

      if (result.hit) {
        sound.win();
        // Крупный выигрыш (от ×5) получает штамп; обычный — цвет и маркер на шкале.
        if (result.multiplier >= 5) {
          UI.stamp(stage, { kind: 'win', title: 'Выигрыш', amount: result.win, note: UI.multiplier(result.multiplier), big: result.multiplier >= 10 });
        }
      } else {
        sound.lose();
      }

      history.unshift(result);
      if (history.length > 12) history.pop();
      renderHistory();

      busy = false;
      rollButton.disabled = false;
      slider.disabled = false;
      betPanel.setEnabled(true);
      update();
    }

    function renderHistory() {
      historyBar.innerHTML = '';
      for (const item of history) {
        historyBar.appendChild(
          el('span', `dice-chip ${item.hit ? 'win' : 'lose'}`, item.roll.toFixed(2).replace('.', ','))
        );
      }
    }

    rollButton.addEventListener('click', roll);
    const unbindKey = UI.bindMainKey(() => roll());
    update();

    return {
      destroy() {
        destroyed = true;
        unbindKey();
        root.remove();
      },
    };
  }

  window.Games = window.Games || {};
  window.Games.dice = {
    id: 'dice',
    title: 'Кости',
    subtitle: 'Свой шанс · RTP 99%',
    icon: '',
    mount,
  };
})();
