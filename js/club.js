'use strict';

/*
  Клуб (23.12.2026) — то, что есть у конкурентов кроме игр, без сервера и честно:
  уровни по обороту, кэшбэк с проигрыша, задания дня, колесо дня с открытыми
  шансами, ответственная игра (напоминание о времени, лимит проигрыша, пауза).

  Всё — в демо-фишках, без денежной ценности, на устройстве игрока. Общий чат,
  турниры с другими игроками и лента «чужих выигрышей» сюда НЕ входят: без
  сервера их можно только изобразить ботами, а это обман.
*/

const Club = (() => {
  const { el, money, toast, sound } = UI;

  /* ---------- уровни ---------- */

  // Оборот — сумма всех ставок фишками. Кэшбэк растёт с уровнем, за каждый новый уровень — подарок.
  const LEVELS = [
    { name: 'Новичок', from: 0, cashback: 0.02, gift: 0 },
    { name: 'Бронза', from: 10000, cashback: 0.03, gift: 1000 },
    { name: 'Серебро', from: 50000, cashback: 0.04, gift: 3000 },
    { name: 'Золото', from: 200000, cashback: 0.05, gift: 8000 },
    { name: 'Платина', from: 1000000, cashback: 0.07, gift: 25000 },
    { name: 'Бриллиант', from: 5000000, cashback: 0.10, gift: 80000 },
  ];

  function level() {
    const wagered = Store.state.totalBet || 0;
    let index = 0;
    LEVELS.forEach((item, i) => { if (wagered >= item.from) index = i; });
    const current = LEVELS[index];
    const next = LEVELS[index + 1] || null;
    const progress = next ? (wagered - current.from) / (next.from - current.from) : 1;
    return { index, current, next, wagered, progress: Math.max(0, Math.min(1, progress)) };
  }

  function giftsDue() {
    const { index } = level();
    const club = Store.state.club;
    let sum = 0;
    for (let i = club.levelRewarded + 1; i <= index; i++) sum += LEVELS[i].gift;
    return sum;
  }

  function claimGifts() {
    const sum = giftsDue();
    if (!sum) return 0;
    const { index } = level();
    Store.updateClub((club) => { club.levelRewarded = index; });
    Store.credit(sum, 'club', 'Подарок за уровень');
    return sum;
  }

  /* ---------- кэшбэк ---------- */

  /** Кэшбэк = процент уровня от чистого проигрыша с прошлого получения. */
  function cashbackDue() {
    const club = Store.state.club;
    const lost = (Store.state.totalBet - club.cashbackBet) - (Store.state.totalWin - club.cashbackWin);
    if (lost <= 0) return 0;
    return Math.floor(lost * level().current.cashback);
  }

  function claimCashback() {
    const sum = cashbackDue();
    // Снимок делаем всегда: выигрыш после проигрыша тоже «обнуляет» счёт.
    Store.updateClub((club) => {
      club.cashbackBet = Store.state.totalBet;
      club.cashbackWin = Store.state.totalWin;
    });
    if (sum > 0) Store.credit(sum, 'club', 'Кэшбэк');
    return sum;
  }

  /* ---------- задания дня ---------- */

  const TASKS = [
    { id: 'slots20', title: 'Сыграйте 20 вращений в Neon Fortune', game: 'slots', kind: 'rounds', need: 20, reward: 800 },
    { id: 'roulette5', title: 'Сыграйте 5 раундов рулетки', game: 'roulette', kind: 'rounds', need: 5, reward: 600 },
    { id: 'bjwin3', title: 'Выиграйте 3 раздачи в блэкджек', game: 'blackjack', kind: 'wins', need: 3, reward: 900 },
    { id: 'poker5', title: 'Сыграйте 5 раздач казино холдема', game: 'poker', kind: 'rounds', need: 5, reward: 700 },
    { id: 'dice10', title: 'Сделайте 10 бросков костей', game: 'dice', kind: 'rounds', need: 10, reward: 500 },
    { id: 'x5', title: 'Выиграйте ×5 и больше за один раунд', game: null, kind: 'bigwin', need: 1, reward: 1200 },
    { id: 'all5', title: 'Сыграйте во все пять игр', game: null, kind: 'games', need: 5, reward: 1000 },
    { id: 'wins10', title: 'Выиграйте 10 раундов в любых играх', game: null, kind: 'wins', need: 10, reward: 1000 },
  ];

  function today() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  /** Три задания дня — одни и те же весь день, на следующий день новые. */
  function todaysTasks() {
    const day = today();
    let seed = 0;
    for (const ch of day) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const pool = TASKS.slice();
    const picked = [];
    while (picked.length < 3 && pool.length) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      picked.push(pool.splice(seed % pool.length, 1)[0]);
    }
    return picked;
  }

  function ensureDay() {
    const club = Store.state.club;
    const day = today();
    if (club.tasksDay === day) return;
    Store.updateClub((data) => {
      data.tasksDay = day;
      data.tasks = {};
      for (const task of todaysTasks()) data.tasks[task.id] = { progress: 0, games: [], claimed: false };
    });
  }

  function taskState(task) {
    ensureDay();
    return Store.state.club.tasks[task.id] || { progress: 0, games: [], claimed: false };
  }

  /** Новый сыгранный раунд — продвигаем задания. */
  function onRound(item) {
    ensureDay();
    const tasks = todaysTasks();
    let changed = false;
    Store.state.club.tasks = Store.state.club.tasks || {};
    for (const task of tasks) {
      const state = Store.state.club.tasks[task.id] || (Store.state.club.tasks[task.id] = { progress: 0, games: [], claimed: false });
      if (state.progress >= task.need) continue;
      if (task.game && task.game !== item.game) continue;
      const won = item.win > 0 && item.win > (item.bet || 0);
      if (task.kind === 'rounds') { state.progress += 1; changed = true; }
      else if (task.kind === 'wins' && won) { state.progress += 1; changed = true; }
      else if (task.kind === 'bigwin' && item.bet > 0 && item.win >= item.bet * 5) { state.progress = 1; changed = true; }
      else if (task.kind === 'games' && !state.games.includes(item.game)) {
        state.games.push(item.game);
        state.progress = state.games.length;
        changed = true;
      }
      if (changed && state.progress >= task.need) {
        state.progress = task.need;
        toast(`Задание выполнено: ${task.title}. Заберите ${money(task.reward)} в лобби`, 'success');
      }
    }
    if (changed) Store.updateClub(() => {});
  }

  function claimTask(task) {
    const state = taskState(task);
    if (state.claimed || state.progress < task.need) return 0;
    Store.updateClub((club) => { club.tasks[task.id].claimed = true; });
    Store.credit(task.reward, 'club', 'Задание дня');
    return task.reward;
  }

  /* ---------- колесо дня ---------- */

  // Шансы открыты и показаны игроку. Среднее — 2 465 фишек (как прежний талон в 2 500).
  const WHEEL = [
    { value: 1000, weight: 22, color: '#1d7a4b' },
    { value: 1500, weight: 20, color: '#2453a3' },
    { value: 2000, weight: 18, color: '#55379c' },
    { value: 2500, weight: 14, color: '#b33a6e' },
    { value: 3000, weight: 12, color: '#c95b26' },
    { value: 5000, weight: 9, color: '#1c1b20' },
    { value: 7500, weight: 3, color: '#6d4425' },
    { value: 10000, weight: 2, color: '#d2a338' },
  ];

  function wheelReady() {
    return Store.bonusAvailableIn() === 0;
  }

  function pickSegment() {
    const total = WHEEL.reduce((sum, item) => sum + item.weight, 0);
    const random = new Uint32Array(1);
    crypto.getRandomValues(random);
    let point = (random[0] / 4294967296) * total;
    for (let i = 0; i < WHEEL.length; i++) {
      point -= WHEEL[i].weight;
      if (point < 0) return i;
    }
    return WHEEL.length - 1;
  }

  function openWheel(onDone) {
    const body = el('div', 'fortune');
    const stage = el('div', 'fortune-stage');
    const disc = el('div', 'fortune-disc');
    const step = 360 / WHEEL.length;
    disc.style.background = `conic-gradient(${WHEEL.map((item, i) => `${item.color} ${i * step}deg ${(i + 1) * step}deg`).join(', ')})`;
    WHEEL.forEach((item, i) => {
      const label = el('span', 'fortune-label', item.value >= 1000 ? `${item.value / 1000}К`.replace('.', ',') : String(item.value));
      label.style.setProperty('--angle', `${i * step + step / 2}deg`);
      disc.appendChild(label);
    });
    stage.append(el('span', 'fortune-pointer'), disc, el('span', 'fortune-hub', 'N'));

    const button = el('button', 'btn primary', wheelReady() ? 'Крутить колесо' : 'Уже крутили сегодня');
    button.type = 'button';
    button.disabled = !wheelReady();

    const total = WHEEL.reduce((sum, item) => sum + item.weight, 0);
    const odds = el('div', 'fortune-odds');
    odds.appendChild(el('div', 'fortune-odds-title', 'Шансы — открыто'));
    for (const item of WHEEL) {
      const row = el('div', 'fortune-odds-row');
      const dot = el('span', 'fortune-dot');
      dot.style.background = item.color;
      row.append(dot, el('span', null, money(item.value)), el('span', 'num', `${Math.round((item.weight / total) * 100)}%`));
      odds.appendChild(row);
    }
    const average = WHEEL.reduce((sum, item) => sum + item.value * item.weight, 0) / total;
    odds.appendChild(el('p', 'muted', `В среднем ${money(average)} фишек. Раз в сутки, фишки демо без ценности.`));

    const left = el('div', 'fortune-left');
    left.append(stage, button);
    body.append(left, odds);

    let rotation = 0;
    button.addEventListener('click', () => {
      if (!wheelReady()) return;
      button.disabled = true;
      const index = pickSegment();
      // Указатель сверху: доворачиваем так, чтобы середина сектора встала под него.
      const target = 360 - (index * step + step / 2);
      rotation += 360 * 5 + ((target - (rotation % 360)) + 360) % 360;
      disc.style.transform = `rotate(${rotation}deg)`;
      sound.click();
      Store.markBonus();
      const finish = () => {
        const value = WHEEL[index].value;
        Store.credit(value, 'club', 'Колесо дня');
        UI.stamp(stage, { kind: 'win', title: 'Колесо дня', amount: value });
        sound.win();
        button.textContent = 'До завтра';
        if (onDone) onDone();
      };
      // Страховка таймером: в фоновой вкладке transitionend может не прийти.
      let done = false;
      const once = () => { if (!done) { done = true; finish(); } };
      disc.addEventListener('transitionend', once, { once: true });
      setTimeout(once, UI.fast() ? 1700 : 4600);
    });

    Modal.show('Колесо дня', body, { wide: true });
  }

  /* ---------- ответственная игра ---------- */

  const session = {
    started: Date.now(),
    bet: Store.state.totalBet,
    win: Store.state.totalWin,
    reminded: 0,
  };

  function sessionStats() {
    // На реальном счёте ставки и выигрыши сессии — из ленты раундов этой страницы (Wallet).
    if (typeof Engine !== 'undefined' && Engine.mode === 'server') {
      const items = (Wallet.snapshot().history || []).filter((item) => item.at >= session.started);
      const realBet = items.reduce((sum, item) => sum + (item.bet || 0), 0);
      const realWin = items.reduce((sum, item) => sum + (item.win || 0), 0);
      return { minutes: Math.floor((Date.now() - session.started) / 60000), bet: realBet, win: realWin, net: realWin - realBet };
    }
    const bet = Store.state.totalBet - session.bet;
    const win = Store.state.totalWin - session.win;
    return { minutes: Math.floor((Date.now() - session.started) / 60000), bet, win, net: win - bet };
  }

  /** Почему ставка сейчас не принимается (пауза, лимит), или null. */
  function blockReason() {
    const club = Store.state.club;
    if (club.pauseUntil && Date.now() < club.pauseUntil) {
      const until = new Date(club.pauseUntil).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
      return `Пауза до ${until} — вы сами её поставили. Снять досрочно нельзя.`;
    }
    if (club.lossLimit > 0 && -sessionStats().net >= club.lossLimit) {
      return `Достигнут лимит проигрыша за сессию — ${money(club.lossLimit)} фишек. Сделайте перерыв.`;
    }
    return null;
  }

  function pause(minutes) {
    Store.updateClub((club) => { club.pauseUntil = Date.now() + minutes * 60000; });
    Modal.close();
    toast(`Пауза ${minutes >= 60 ? `${minutes / 60} ч` : `${minutes} мин`} включена`, 'success');
    location.hash = '#/';
  }

  function remind() {
    const stats = sessionStats();
    const body = el('div', 'reality');
    body.append(
      el('p', null, `Вы играете ${stats.minutes} мин.`),
      el('p', null, `За это время поставлено ${money(stats.bet)}, выиграно ${money(stats.win)}. Итог: ${stats.net >= 0 ? '+' : '−'}${money(Math.abs(stats.net))} ${UI.currency()}.`),
    );
    const row = el('div', 'control-buttons');
    const go = el('button', 'btn primary', 'Продолжить');
    const rest = el('button', 'btn ghost', 'Пауза 15 мин');
    go.type = rest.type = 'button';
    go.addEventListener('click', () => Modal.close());
    // На реальном счёте пауза ставится на сервере — иначе она жила бы только в этом браузере.
    rest.addEventListener('click', () => {
      if (Engine.mode !== 'server') { pause(15); return; }
      Engine.api('/responsible/pause', { method: 'POST', body: JSON.stringify({ minutes: 15 }) })
        .then(() => { Modal.close(); toast('Пауза 15 мин включена', 'success'); location.hash = '#/'; })
        .catch((error) => toast(error.message, 'error'));
    });
    row.append(go, rest);
    body.appendChild(row);
    Modal.show('Напоминание о времени', body);
  }

  setInterval(() => {
    const minutes = Store.state.club.remindMinutes;
    if (!minutes) return;
    const passed = Math.floor((Date.now() - session.started) / 60000);
    const due = Math.floor(passed / minutes);
    if (due > session.reminded) {
      session.reminded = due;
      if (!document.querySelector('.modal-overlay')) remind();
    }
  }, 20000);

  /** Напоминание о времени игры — и в демо, и на реальном счёте (хранится в этом браузере). */
  function reminderRow() {
    const row = el('label', 'rg-row');
    const input = el('select', 'text-input');
    for (const [value, text] of [[0, 'не напоминать'], [30, 'каждые 30 минут'], [60, 'каждый час']]) {
      const option = el('option', null, text);
      option.value = String(value);
      if (Number(Store.state.club.remindMinutes) === value) option.selected = true;
      input.appendChild(option);
    }
    input.addEventListener('change', () => Store.updateClub((club) => { club.remindMinutes = Number(input.value); }));
    row.append(el('span', null, 'Напоминать о времени'), input);
    return row;
  }

  /** Блок «Ответственная игра» в настройках. */
  function settingsSection() {
    const box = el('div', 'rg-box');
    box.appendChild(el('h3', null, 'Ответственная игра'));

    const select = (label, key, options) => {
      const row = el('label', 'rg-row');
      const input = el('select', 'text-input');
      for (const [value, text] of options) {
        const option = el('option', null, text);
        option.value = String(value);
        if (Number(Store.state.club[key]) === value) option.selected = true;
        input.appendChild(option);
      }
      input.addEventListener('change', () => Store.updateClub((club) => { club[key] = Number(input.value); }));
      row.append(el('span', null, label), input);
      return row;
    };

    box.append(
      select('Напоминать о времени', 'remindMinutes', [[0, 'не напоминать'], [30, 'каждые 30 минут'], [60, 'каждый час']]),
      select('Лимит проигрыша за сессию', 'lossLimit', [[0, 'без лимита'], [1000, '1 000 фишек'], [5000, '5 000 фишек'], [10000, '10 000 фишек']]),
    );

    const stats = sessionStats();
    box.appendChild(el('p', 'muted', `Эта сессия: ${stats.minutes} мин, итог ${stats.net >= 0 ? '+' : '−'}${money(Math.abs(stats.net))} фишек.`));

    const pauses = el('div', 'control-buttons');
    for (const [minutes, text] of [[15, 'Пауза 15 мин'], [60, 'Пауза 1 ч'], [1440, 'Пауза 24 ч']]) {
      const button = el('button', 'btn ghost small', text);
      button.type = 'button';
      button.addEventListener('click', () => pause(minutes));
      pauses.appendChild(button);
    }
    box.append(pauses, el('p', 'muted', 'Пауза закрывает ставки во всех играх до конца срока. Снять её досрочно нельзя — так она и работает.'));
    return box;
  }

  /* ---------- раздел «Клуб» в лобби ---------- */

  function lobbySection(refresh) {
    ensureDay();
    const section = el('section', 'club');
    const head = el('div', 'section-head');
    head.append(el('h2', null, 'Клуб'), el('p', null, 'Награды в демо-фишках — за игру, без денежной ценности.'));

    const grid = el('div', 'club-grid');

    // Уровень и кэшбэк
    const lv = level();
    const levelCard = el('div', 'panel club-level');
    const badge = el('div', 'level-badge', String(lv.index + 1));
    const title = el('div');
    title.append(el('h3', null, lv.current.name), el('p', 'muted',
      lv.next ? `До уровня «${lv.next.name}» — ${money(lv.next.from - lv.wagered)} оборота` : 'Высший уровень'));
    const bar = el('div', 'progress');
    const fill = el('span');
    fill.style.width = `${Math.round(lv.progress * 100)}%`;
    bar.appendChild(fill);
    const cashback = cashbackDue();
    const cbRow = el('div', 'club-row');
    cbRow.append(el('span', null, `Кэшбэк ${Math.round(lv.current.cashback * 100)}% с проигрыша`), el('strong', 'num', money(cashback)));
    const cbButton = el('button', 'btn primary small', 'Забрать кэшбэк');
    cbButton.type = 'button';
    cbButton.disabled = cashback <= 0;
    cbButton.addEventListener('click', () => {
      const sum = claimCashback();
      if (sum) { toast(`Кэшбэк: +${money(sum)} фишек`, 'success'); sound.win(); }
      refresh();
    });
    const top = el('div', 'club-level-top');
    top.append(badge, title);
    levelCard.append(top, bar, cbRow, cbButton);
    const gifts = giftsDue();
    if (gifts > 0) {
      const giftButton = el('button', 'btn small', `Подарок за уровень: ${money(gifts)}`);
      giftButton.type = 'button';
      giftButton.addEventListener('click', () => {
        const sum = claimGifts();
        if (sum) { toast(`Подарок за уровень: +${money(sum)} фишек`, 'success'); sound.bigWin(); }
        refresh();
      });
      levelCard.appendChild(giftButton);
    }

    // Колесо дня
    const wheelCard = el('div', 'panel club-wheel');
    const mini = el('div', 'mini-wheel');
    const step = 360 / WHEEL.length;
    mini.style.background = `conic-gradient(${WHEEL.map((item, i) => `${item.color} ${i * step}deg ${(i + 1) * step}deg`).join(', ')})`;
    const wheelText = el('div');
    const left = Store.bonusAvailableIn();
    wheelText.append(el('h3', null, 'Колесо дня'), el('p', 'muted',
      left > 0 ? `Следующее вращение через ${Math.ceil(left / 3600000)} ч` : 'От 1 000 до 10 000 фишек, шансы открыты'));
    const wheelButton = el('button', 'btn primary small', left > 0 ? 'Посмотреть шансы' : 'Крутить');
    wheelButton.type = 'button';
    wheelButton.addEventListener('click', () => openWheel(refresh));
    wheelCard.append(mini, wheelText, wheelButton);

    // Задания дня
    const tasksCard = el('div', 'panel club-tasks');
    tasksCard.appendChild(el('h3', null, 'Задания дня'));
    for (const task of todaysTasks()) {
      const state = taskState(task);
      const row = el('div', `task${state.claimed ? ' claimed' : ''}`);
      const info = el('div', 'task-info');
      info.append(el('span', 'task-title', task.title), el('span', 'task-reward', `+${money(task.reward)}`));
      const tbar = el('div', 'progress small');
      const tfill = el('span');
      tfill.style.width = `${Math.round((state.progress / task.need) * 100)}%`;
      tbar.appendChild(tfill);
      row.append(info, tbar);
      if (state.claimed) {
        row.appendChild(el('span', 'task-status', 'Получено'));
      } else if (state.progress >= task.need) {
        const claim = el('button', 'btn primary small', 'Забрать');
        claim.type = 'button';
        claim.addEventListener('click', () => {
          const sum = claimTask(task);
          if (sum) { toast(`Задание: +${money(sum)} фишек`, 'success'); sound.win(); }
          refresh();
        });
        row.appendChild(claim);
      } else {
        row.appendChild(el('span', 'task-status', `${state.progress} из ${task.need}`));
      }
      tasksCard.appendChild(row);
    }
    tasksCard.appendChild(el('p', 'muted', 'Новые задания — каждый день в полночь.'));

    grid.append(levelCard, wheelCard, tasksCard);
    section.append(head, grid);
    return section;
  }

  /* ---------- слежение за раундами ---------- */

  let lastSeen = (Store.state.history[0] && Store.state.history[0].at) || 0;
  Store.subscribe((state) => {
    const fresh = [];
    for (const item of state.history) {
      if (item.at <= lastSeen) break;
      fresh.push(item);
    }
    if (!fresh.length) return;
    lastSeen = state.history[0].at;
    for (const item of fresh.reverse()) {
      if (window.Games && window.Games[item.game]) onRound(item);
    }
  });

  return { LEVELS, WHEEL, level, cashbackDue, claimCashback, giftsDue, claimGifts, todaysTasks, claimTask, openWheel, blockReason, settingsSection, lobbySection, sessionStats, reminderRow };
})();

if (typeof window !== 'undefined') window.Club = Club;
