'use strict';

/*
  Слот «Neon Fortune»: 5 барабанов, 10 линий, джокеры и фриспины с множителем ×2.

  Переделано 23.12.2026 по разбору конкурентов (Relax «Book of 99», Pragmatic
  «Wolf Gold»): лента барабана реально прокручивается вниз с размытием, барабаны
  встают по очереди с отскоком, при двух звёздах остальные крутятся дольше,
  кнопка во время вращения — «Стоп», выигрышные линии рисуются поверх барабанов,
  итог ставится штампом. Символы — векторные рисунки вместо эмодзи.

  Математика (slots-math.js) не тронута: результат по-прежнему приходит из
  движка заранее, анимация лишь приводит ленту к выпавшим символам.
*/

(function () {
  const { el, money, sleep, toast, sound } = UI;
  const math = SLOTS_MATH;
  const S = math.SYMBOLS;

  /* ---------- символы: один спрайт на всю страницу ---------- */

  const SPRITE = `
<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true" id="slot-sprite">
  <defs>
    <radialGradient id="g-cherry" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#ff8a8a"/><stop offset=".45" stop-color="#d0182e"/><stop offset="1" stop-color="#6e0716"/></radialGradient>
    <linearGradient id="g-leaf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7fcf55"/><stop offset="1" stop-color="#2b6f27"/></linearGradient>
    <radialGradient id="g-lemon" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="#fff8b5"/><stop offset=".5" stop-color="#f6d42a"/><stop offset="1" stop-color="#c2920b"/></radialGradient>
    <linearGradient id="g-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2bd"/><stop offset=".45" stop-color="#e8b84a"/><stop offset="1" stop-color="#94641a"/></linearGradient>
    <linearGradient id="g-gem" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d4fbff"/><stop offset=".45" stop-color="#3cc7e8"/><stop offset="1" stop-color="#0f5d9c"/></linearGradient>
    <linearGradient id="g-ruby" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff7a7a"/><stop offset=".5" stop-color="#cc1230"/><stop offset="1" stop-color="#76091b"/></linearGradient>
    <radialGradient id="g-violet" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="#c4b6ff"/><stop offset=".55" stop-color="#6b50e3"/><stop offset="1" stop-color="#2c1d80"/></radialGradient>
    <radialGradient id="g-star" cx=".5" cy=".45" r=".6"><stop offset="0" stop-color="#fffbe2"/><stop offset=".5" stop-color="#ffd34d"/><stop offset="1" stop-color="#df8611"/></radialGradient>
  </defs>
  <symbol id="sym-0" viewBox="0 0 100 100">
    <path d="M53 15C49 33 41 47 34 60M53 15c6 18 11 30 15 41" fill="none" stroke="#3b6f27" stroke-width="5" stroke-linecap="round"/>
    <path d="M53 15c12-10 30-6 36 4-14 5-26 4-36-4z" fill="url(#g-leaf)" stroke="#24561f" stroke-width="1.5"/>
    <circle cx="33" cy="70" r="18" fill="url(#g-cherry)" stroke="#4a0610" stroke-width="2"/>
    <circle cx="69" cy="67" r="18" fill="url(#g-cherry)" stroke="#4a0610" stroke-width="2"/>
    <ellipse cx="26" cy="63" rx="5.5" ry="3.5" fill="#fff" opacity=".75" transform="rotate(-35 26 63)"/>
    <ellipse cx="62" cy="60" rx="5.5" ry="3.5" fill="#fff" opacity=".75" transform="rotate(-35 62 60)"/>
  </symbol>
  <symbol id="sym-1" viewBox="0 0 100 100">
    <path d="M10 54c2-13 11-24 24-29 15-6 33-5 46 3 6 4 10 10 12 16 2 6 0 9-2 11-2 12-13 22-27 26-16 4-33 0-43-10-6-5-10-11-10-17z" fill="url(#g-lemon)" stroke="#7d5f05" stroke-width="2"/>
    <path d="M88 43l7-5" stroke="#7d5f05" stroke-width="4" stroke-linecap="round"/>
    <path d="M28 41c10-8 23-10 34-8" stroke="#fffbe0" stroke-width="5" fill="none" opacity=".7" stroke-linecap="round"/>
    <path d="M39 26c4-12 16-17 25-15-4 10-14 17-25 15z" fill="url(#g-leaf)" stroke="#24561f" stroke-width="1.5"/>
  </symbol>
  <symbol id="sym-2" viewBox="0 0 100 100">
    <circle cx="50" cy="12" r="5.5" fill="none" stroke="#6b4a10" stroke-width="3.5"/>
    <path d="M50 16c-20 0-24 19-24 35 0 12-4 18-10 23h68c-6-5-10-11-10-23 0-16-4-35-24-35z" fill="url(#g-gold)" stroke="#6b4a10" stroke-width="2.5" stroke-linejoin="round"/>
    <rect x="13" y="72" width="74" height="9" rx="4.5" fill="url(#g-gold)" stroke="#6b4a10" stroke-width="2.5"/>
    <circle cx="50" cy="88" r="7" fill="url(#g-gold)" stroke="#6b4a10" stroke-width="2.5"/>
    <path d="M38 28c-4 10-4 21-3 32" stroke="#fff8d6" stroke-width="5" fill="none" opacity=".75" stroke-linecap="round"/>
  </symbol>
  <symbol id="sym-3" viewBox="0 0 100 100">
    <polygon points="50,90 9,38 26,15 74,15 91,38" fill="url(#g-gem)" stroke="#0b4a80" stroke-width="2.5" stroke-linejoin="round"/>
    <polyline points="9,38 91,38" stroke="#effcff" stroke-width="2" fill="none" opacity=".85"/>
    <polyline points="26,15 36,38 50,15 64,38 74,15" stroke="#effcff" stroke-width="1.8" fill="none" opacity=".75"/>
    <polyline points="36,38 50,90 64,38" stroke="#0b4a80" stroke-width="1.8" fill="none" opacity=".55"/>
    <polygon points="26,15 36,38 9,38" fill="#fff" opacity=".3"/>
  </symbol>
  <symbol id="sym-4" viewBox="0 0 100 100">
    <text x="50" y="86" text-anchor="middle" font-family="Old Standard, Georgia, serif" font-weight="700" font-size="96" fill="url(#g-ruby)" stroke="#f1cf78" stroke-width="5" paint-order="stroke" stroke-linejoin="round">7</text>
  </symbol>
  <symbol id="sym-5" viewBox="0 0 100 100">
    <path d="M15 72 10 31l22 17 18-30 18 30 22-17-5 41z" fill="url(#g-gold)" stroke="#6b4a10" stroke-width="2.5" stroke-linejoin="round"/>
    <rect x="14" y="70" width="72" height="15" rx="3" fill="url(#g-gold)" stroke="#6b4a10" stroke-width="2.5"/>
    <circle cx="10" cy="29" r="5.5" fill="url(#g-ruby)" stroke="#6b4a10" stroke-width="1.5"/>
    <circle cx="50" cy="16" r="6.5" fill="url(#g-gem)" stroke="#6b4a10" stroke-width="1.5"/>
    <circle cx="90" cy="29" r="5.5" fill="url(#g-ruby)" stroke="#6b4a10" stroke-width="1.5"/>
    <circle cx="50" cy="77.5" r="4.5" fill="url(#g-ruby)"/>
    <circle cx="31" cy="77.5" r="3.2" fill="url(#g-gem)"/>
    <circle cx="69" cy="77.5" r="3.2" fill="url(#g-gem)"/>
  </symbol>
  <symbol id="sym-6" viewBox="0 0 100 100">
    <circle cx="50" cy="50" r="41" fill="url(#g-violet)" stroke="#f1cf78" stroke-width="5"/>
    <circle cx="50" cy="50" r="32" fill="none" stroke="#f1cf78" stroke-width="1.5" stroke-dasharray="3 3"/>
    <text x="50" y="58" text-anchor="middle" font-family="Golos, Segoe UI, sans-serif" font-weight="800" font-size="22" fill="#fff4cf" letter-spacing="1">WILD</text>
  </symbol>
  <symbol id="sym-7" viewBox="0 0 100 100">
    <polygon points="50,5 61,36 95,37 68,57 77,91 50,71 23,91 32,57 5,37 39,36" fill="url(#g-star)" stroke="#9a4f0a" stroke-width="2.5" stroke-linejoin="round"/>
    <polygon points="50,22 56,40 75,41 60,52 65,71 50,60 35,71 40,52 25,41 44,40" fill="#fff6c9" opacity=".45"/>
  </symbol>
</svg>`;

  function ensureSprite() {
    if (document.getElementById('slot-sprite')) return;
    const holder = document.createElement('div');
    holder.innerHTML = SPRITE.trim();
    document.body.appendChild(holder.firstChild);
  }

  function symbolSvg(id, className) {
    return `<svg class="${className || ''}" viewBox="0 0 100 100" aria-hidden="true"><use href="#sym-${id}"/></svg>`;
  }

  function symbolNode(id, className) {
    const node = el('div', className);
    node.innerHTML = symbolSvg(id);
    node.dataset.symbol = String(id);
    node.setAttribute('aria-label', math.NAMES[id]);
    return node;
  }

  // Цвета линий выплат — различимы и на светлых барабанах.
  const LINE_COLORS = ['#e0a92e', '#2fbf83', '#7566f0', '#e5555d', '#2c9cdb', '#e0762e', '#c2417a', '#6aa83b', '#9a6bd9', '#19a3a0'];

  function mount(container) {
    ensureSprite();

    let busy = false;
    let freeSpins = 0;
    let autoLeft = 0;
    let destroyed = false;
    let running = [];       // активные анимации барабанов — для «Стоп»
    let slam = false;

    const root = el('div', 'game slots');

    /* ---------- шкаф и барабаны ---------- */

    const stage = el('div', 'slot-stage');
    const marquee = el('div', 'slot-marquee');
    const banner = el('div', 'slot-banner');
    marquee.append(el('span', 'slot-name', 'Neon Fortune'), banner);

    const windowBox = el('div', 'slot-window');
    const machine = el('div', 'slot-machine');
    const reels = [];
    for (let index = 0; index < 5; index++) {
      const reel = el('div', 'reel');
      const strip = el('div', 'reel-strip');
      const cells = [];
      for (let row = 0; row < 3; row++) {
        const cell = symbolNode(math.REELS[index][row], 'cell');
        strip.appendChild(cell);
        cells.push(cell);
      }
      reel.appendChild(strip);
      machine.appendChild(reel);
      reels.push({ node: reel, strip, cells, index });
    }

    const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    lines.setAttribute('class', 'payline-layer');
    lines.setAttribute('aria-hidden', 'true');
    windowBox.append(machine, lines);
    stage.append(marquee, windowBox);

    /* ---------- пульт ---------- */

    // Панель ставки дёргает onChange уже при создании, поэтому info объявлен выше,
    // а размер ставки приходит аргументом — читать betPanel в этот момент ещё нельзя.
    const info = el('div', 'slot-info');
    const betPanel = UI.betPanel({ initial: 100, onChange: (value) => updateInfo(value), limit: Limits.panel('slots') });

    const spinButton = el('button', 'btn primary spin-btn');
    spinButton.type = 'button';
    spinButton.setAttribute('aria-label', 'Крутить');
    spinButton.innerHTML = '<svg class="icon"><use href="#i-spin"/></svg>';
    const spinZone = el('div', 'spin-zone');
    spinZone.append(spinButton, el('span', 'spin-hint', 'Пробел — крутить'));

    const autoButton = el('button', 'btn ghost', 'Авто ×10');
    autoButton.type = 'button';
    const paytableButton = el('button', 'btn ghost', 'Выплаты');
    paytableButton.type = 'button';
    const buttons = el('div', 'control-buttons');
    buttons.append(autoButton, paytableButton);

    const side = el('div', 'slot-side');
    side.append(info, buttons);

    const controls = el('div', 'controls slot-hud');
    controls.append(betPanel.root, spinZone, side);

    root.append(stage, controls);
    container.appendChild(root);

    /* ---------- вспомогательное ---------- */

    function updateInfo(bet) {
      const value = bet != null ? bet : betPanel.value;
      const perLine = Math.round(value / math.LINE_COUNT);
      info.innerHTML = '';
      info.append(
        chipInfo('Линий', String(math.LINE_COUNT)),
        chipInfo('На линию', money(perLine)),
        chipInfo('Отдача', '95,8%'),
        chipInfo('Фриспины', freeSpins > 0 ? `${freeSpins} ×${math.FREE_SPIN_MULTIPLIER}` : '—'),
      );
    }

    function chipInfo(label, value) {
      const node = el('div', 'info-chip');
      node.append(el('span', 'info-label', label), el('strong', 'info-value', value));
      return node;
    }

    function setSpinState(spinning) {
      spinButton.classList.toggle('stopping', spinning);
      spinButton.setAttribute('aria-label', spinning ? 'Остановить барабаны' : 'Крутить');
      spinButton.innerHTML = spinning
        ? '<svg class="icon"><use href="#i-stop"/></svg>'
        : '<svg class="icon"><use href="#i-spin"/></svg>';
    }

    function clearHighlights() {
      for (const reel of reels) {
        for (const cell of reel.cells) cell.classList.remove('win', 'dim', 'land');
        reel.node.classList.remove('anticipate');
      }
      lines.innerHTML = '';
      UI.clearStamp(windowBox);
      banner.textContent = freeSpins > 0 ? `Фриспины: ${freeSpins}` : '';
    }

    function cellSize(reel) {
      return reel.node.clientHeight / 3 || 100;
    }

    /* ---------- вращение одного барабана ---------- */

    /*
      Лента собирается заново на каждый спин: сверху три выпавших символа,
      под ними случайные с этой же ленты, внизу — то, что видно сейчас.
      Лента едет вниз до нуля: сначала короткий рывок вверх (замах), потом
      разгон, ровный ход с размытием и остановка с лёгким отскоком.
    */
    function spinReel(reel, finalColumn, duration, fillers) {
      const strip = reel.strip;
      const size = cellSize(reel);
      const source = math.REELS[reel.index];

      const current = reel.cells.map((cell) => Number(cell.dataset.symbol));
      strip.innerHTML = '';

      const finals = finalColumn.map((symbol) => symbolNode(symbol, 'cell'));
      finals.forEach((node) => strip.appendChild(node));
      let offset = Math.floor(Math.random() * source.length);
      for (let i = 0; i < fillers; i++) {
        offset = (offset + 1) % source.length;
        strip.appendChild(symbolNode(source[offset], 'strip-sym'));
      }
      current.forEach((symbol) => strip.appendChild(symbolNode(symbol, 'strip-sym')));
      reel.cells = finals;

      const distance = (fillers + 3) * size;
      const y = (value) => `translateY(${value}px)`;
      strip.style.transform = y(-distance);
      strip.classList.add('blur');

      return new Promise((resolve) => {
        let done = false;
        let guard = 0;
        let unblur = 0;
        let animation = null;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(guard);
          clearTimeout(unblur);
          if (animation) {
            try { animation.cancel(); } catch (error) { /* уже отменена */ }
          }
          strip.classList.remove('blur');
          // Оставляем только три выпавших символа — лента снова короткая.
          for (const node of [...strip.children]) {
            if (!finals.includes(node)) node.remove();
          }
          strip.style.transform = y(0);
          for (const cell of finals) {
            cell.classList.remove('land');
            void cell.offsetWidth;
            cell.classList.add('land');
          }
          reel.node.classList.remove('anticipate');
          if (!destroyed) sound.reel();
          resolve();
        };

        // Размытие снимаем чуть раньше остановки — символ «проявляется».
        unblur = setTimeout(() => strip.classList.remove('blur'), duration * 0.82);
        // Страховка для фоновой вкладки: раунд обязан завершиться.
        guard = setTimeout(finish, duration + 120);

        animation = strip.animate([
          { transform: y(-distance), offset: 0, easing: 'ease-out' },
          { transform: y(-distance - size * 0.22), offset: 0.06, easing: 'ease-in' },
          { transform: y(-distance + distance * 0.14), offset: 0.2, easing: 'linear' },
          { transform: y(-size * 1.6), offset: 0.86, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1.35)' },
          { transform: y(0), offset: 1 },
        ], { duration, fill: 'forwards' });
        running.push(animation);
        animation.onfinish = finish;
        if (slam) animation.finish();
      });
    }

    /* ---------- подсветка выигрыша ---------- */

    function highlight(round) {
      if (!round.wins.length) return;
      const winning = new Set();
      for (const win of round.wins) {
        if (win.cells) win.cells.forEach((row, reel) => winning.add(`${row}:${reel}`));
        else if (win.positions) win.positions.forEach(([row, reel]) => winning.add(`${row}:${reel}`));
      }
      for (let row = 0; row < 3; row++) {
        for (let reel = 0; reel < 5; reel++) {
          const cell = reels[reel].cells[row];
          const isWin = winning.has(`${row}:${reel}`);
          cell.classList.toggle('win', isWin);
          cell.classList.toggle('dim', !isWin);
        }
      }
      drawLines(round);
    }

    /** Линии выплат: ломаная через центры клеток выигравшей линии. */
    function drawLines(round) {
      const box = windowBox.getBoundingClientRect();
      lines.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
      lines.innerHTML = '';
      for (const win of round.wins) {
        if (win.line < 0) continue;
        const path = math.LINES[win.line];
        const points = path.map((row, reel) => {
          const rect = reels[reel].cells[row].getBoundingClientRect();
          return [rect.left - box.left + rect.width / 2, rect.top - box.top + rect.height / 2];
        });
        const first = reels[0].node.getBoundingClientRect();
        const last = reels[4].node.getBoundingClientRect();
        points.unshift([first.left - box.left - 4, points[0][1]]);
        points.push([last.right - box.left + 4, points[points.length - 1][1]]);
        let length = 0;
        for (let i = 1; i < points.length; i++) {
          length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
        }
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        line.setAttribute('points', points.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' '));
        line.setAttribute('stroke', LINE_COLORS[win.line % LINE_COLORS.length]);
        line.style.setProperty('--len', String(Math.ceil(length)));
        lines.appendChild(line);
      }
    }

    function showWin(round, bet) {
      if (round.win <= 0) return;
      const ratio = round.win / bet;
      const lineWins = round.wins.filter((win) => win.line >= 0).length;
      const note = round.freeSpins > 0
        ? `${round.scatters} звезды — ${round.freeSpins} фриспинов`
        : `${lineWins} ${lineWins === 1 ? 'линия' : lineWins < 5 ? 'линии' : 'линий'}`;
      UI.stamp(windowBox, {
        kind: 'win',
        title: ratio >= 10 ? 'Крупный выигрыш' : 'Выигрыш',
        amount: round.win,
        note,
        big: ratio >= 10,
        fadeAfter: UI.fast() ? 900 : (ratio >= 10 ? 2600 : 1700),
      });
      if (ratio >= 10) sound.bigWin(); else sound.win();
    }

    /* ---------- основной цикл ---------- */

    async function spin() {
      if (destroyed) return;
      if (busy) { stopNow(); return; }
      const bet = betPanel.value;
      const isFree = freeSpins > 0;

      // Фриспины уже выиграны — потолок проверяется только у платного вращения.
      const overCap = isFree ? null : Limits.problem('slots', { bet });
      if (overCap) {
        toast(overCap, 'error');
        return;
      }
      if (!isFree && !Wallet.bet(bet, 'slots')) {
        toast(Wallet.refusal('Недостаточно средств на балансе'), 'error');
        autoLeft = 0;
        autoButton.textContent = 'Авто ×10';
        return;
      }

      busy = true;
      slam = false;
      running = [];
      setSpinState(true);
      betPanel.setEnabled(false);
      clearHighlights();
      sound.click();

      if (isFree) {
        freeSpins -= 1;
        banner.textContent = `Фриспин ×${math.FREE_SPIN_MULTIPLIER} · осталось ${freeSpins}`;
      }
      updateInfo();

      let round;
      try {
        round = await Engine.slots.spin(bet, isFree ? math.FREE_SPIN_MULTIPLIER : 1);
      } catch (error) {
        toast(error.message || 'Раунд не состоялся', 'error');
        busy = false;
        setSpinState(false);
        betPanel.setEnabled(true);
        autoLeft = 0;
        return;
      }

      // Расписание остановок: барабаны встают слева направо. Если на уже
      // вставших барабанах две звезды, следующие крутятся дольше и светятся.
      const fast = UI.fast();
      const base = fast ? 380 : 950;
      const stagger = fast ? 90 : 230;
      const extra = fast ? 320 : 900;
      const msPerCell = fast ? 30 : 55;
      let scattersBefore = 0;
      let added = 0;
      const plan = reels.map((reel, index) => {
        const column = [0, 1, 2].map((row) => round.grid[row][index]);
        const anticipate = scattersBefore >= 2;
        if (anticipate) added += extra;
        scattersBefore += column.filter((symbol) => symbol === S.SCATTER).length;
        const duration = base + index * stagger + added;
        const fillers = Math.max(6, Math.round(duration / msPerCell) - 3);
        return { reel, column, duration, fillers, anticipate };
      });

      const finished = plan.map((item, index) => {
        if (item.anticipate) {
          const previous = plan[index - 1];
          setTimeout(() => { if (!slam && !destroyed) item.reel.node.classList.add('anticipate'); }, previous.duration);
        }
        return spinReel(item.reel, item.column, item.duration, item.fillers);
      });
      await Promise.all(finished);
      if (destroyed) return;

      running = [];
      highlight(round);
      showWin(round, bet);

      Wallet.settle(round.win, 'slots', {
        bet: isFree ? 0 : bet,
        label: round.freeSpins ? `${round.scatters} звезды` : '',
      });

      if (round.freeSpins > 0) {
        freeSpins += round.freeSpins;
        banner.textContent = `Выпало фриспинов: ${round.freeSpins}`;
        toast(`Фриспины: +${round.freeSpins} с множителем ×${math.FREE_SPIN_MULTIPLIER}`, 'success');
      }

      updateInfo();
      busy = false;
      setSpinState(false);
      betPanel.setEnabled(freeSpins === 0);

      if (freeSpins > 0) {
        await sleep(fast ? 400 : 1200);
        if (!destroyed) spin();
      } else if (autoLeft > 0) {
        autoLeft -= 1;
        autoButton.textContent = autoLeft > 0 ? `Стоп (${autoLeft})` : 'Авто ×10';
        await sleep(round.win > 0 ? (fast ? 500 : 1300) : (fast ? 200 : 450));
        if (autoLeft > 0 && !destroyed && !busy) spin();
      }
    }

    /** «Стоп»: все барабаны встают сразу на выпавшие символы. */
    function stopNow() {
      if (!busy || slam) return;
      slam = true;
      for (const animation of running) {
        try { animation.finish(); } catch (error) { /* уже закончилась */ }
      }
    }

    spinButton.addEventListener('click', () => spin());
    autoButton.addEventListener('click', () => {
      if (autoLeft > 0) {
        autoLeft = 0;
        autoButton.textContent = 'Авто ×10';
        return;
      }
      autoLeft = 10;
      autoButton.textContent = `Стоп (${autoLeft})`;
      if (!busy) spin();
    });
    paytableButton.addEventListener('click', showPaytable);
    const unbindKey = UI.bindMainKey(() => spin());

    function showPaytable() {
      const body = el('div', 'paytable');
      for (const symbol of [5, 4, 3, 2, 1, 0]) {
        const row = el('div', 'paytable-line');
        const face = el('span');
        face.innerHTML = symbolSvg(symbol);
        row.append(
          face,
          el('span', 'paytable-name', math.NAMES[symbol]),
          el('span', 'paytable-pay', `3 → ${math.PAYTABLE[symbol][2]} · 4 → ${math.PAYTABLE[symbol][3]} · 5 → ${math.PAYTABLE[symbol][4]}`),
        );
        body.appendChild(row);
      }
      const note = el('div', 'paytable-note');
      note.innerHTML = `<b>Джокер (WILD)</b> заменяет любой символ, кроме звезды, и платит как корона.<br>` +
        `<b>Звезда</b> — 3 звезды дают ${math.SCATTER_PAY[3]} ставки и ${math.SCATTER_SPINS[3]} фриспинов, ` +
        `4 — ${math.SCATTER_PAY[4]} ставок и ${math.SCATTER_SPINS[4]}, 5 — ${math.SCATTER_PAY[5]} ставок и ${math.SCATTER_SPINS[5]}.<br>` +
        'Выплаты указаны в ставках на линию. Отдача слота — 95,8%.';
      body.appendChild(note);
      Modal.show('Таблица выплат', body);
    }

    updateInfo();
    clearHighlights();

    return {
      destroy() {
        destroyed = true;
        autoLeft = 0;
        unbindKey();
        for (const animation of running) {
          try { animation.cancel(); } catch (error) { /* уже отменена */ }
        }
        root.remove();
      },
    };
  }

  window.Games = window.Games || {};
  window.Games.slots = {
    id: 'slots',
    title: 'Neon Fortune',
    subtitle: 'Слот · 10 линий · RTP 95,8%',
    icon: '',
    mount,
  };
  // Обложка в лобби рисует те же символы, что и барабаны.
  window.SlotSymbols = { ensureSprite, svg: symbolSvg };
})();
