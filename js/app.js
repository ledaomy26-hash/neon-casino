'use strict';

/*
  Оболочка казино: шапка, лобби, роутинг, касса, честность, аккаунт.

  Переделано 23.12.2026 (облик «Касса»): первый экран — обещание и чек серии
  с отпечатком, который опубликован до игры; ниже витрина игр, книга учёта
  «обычно / здесь» вместо одинаковых карточек и талон ежедневного бонуса.
*/

(function () {
  const { el, money, toast } = UI;
  const GAMES = ['slots', 'roulette', 'blackjack', 'poker', 'dice'];
  const SESSION_KEY = 'casino.session.v1';

  let current = null; // { id, instance }
  let lastBalance = null;

  const app = document.getElementById('app');
  const balanceValue = document.getElementById('balanceValue');
  const balanceUnit = document.getElementById('balanceUnit');
  const modeBadge = document.getElementById('modeBadge');
  const accountButton = document.getElementById('accountButton');
  const cashierButton = document.getElementById('cashierButton');
  const fairButton = document.getElementById('fairButton');
  const settingsButton = document.getElementById('settingsButton');
  const brand = document.getElementById('brand');

  function icon(name) {
    const span = document.createElement('span');
    span.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
    return span.firstChild;
  }

  /* ---------- сессия ---------- */

  function saveSession(session) {
    Engine.session = session;
    try {
      if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      else localStorage.removeItem(SESSION_KEY);
    } catch (error) { /* приватный режим */ }
    // Вошёл или вышел — у игрока своё обращение в поддержку.
    if (window.Support) Support.identityChanged();
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) Engine.session = JSON.parse(raw);
    } catch (error) { /* игнорируем битую сессию */ }
  }

  /* ---------- шапка ---------- */

  Wallet.subscribe((state) => {
    balanceValue.textContent = money(state.balance);
    balanceUnit.textContent = state.currency;
    document.body.classList.toggle('real-money', state.real);
    // Выигрыш подсвечивает окошко кассы — коротко, без мигания.
    if (lastBalance != null && state.balance > lastBalance) {
      balanceValue.classList.remove('bump');
      void balanceValue.offsetWidth;
      balanceValue.classList.add('bump');
    }
    lastBalance = state.balance;
  });

  function renderHeader() {
    const server = Engine.mode === 'server';
    modeBadge.textContent = server ? 'Реальный счёт' : 'Демо';
    modeBadge.className = `mode-badge ${server ? 'real' : 'demo'}`;
    accountButton.hidden = !server;
    // Значок и подпись: на узком телефоне остаётся один значок, почта не распирает шапку.
    const accountText = Engine.session ? Engine.session.user.email : 'Войти';
    accountButton.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-user"/></svg>';
    const accountLabel = document.createElement('span');
    accountLabel.className = 'account-label';
    accountLabel.textContent = accountText;
    accountButton.appendChild(accountLabel);
    accountButton.title = Engine.session ? `Профиль: ${accountText}` : 'Войти';
    accountButton.setAttribute('aria-label', accountButton.title);
  }

  /* ---------- роутинг ---------- */

  function route() {
    const hash = location.hash.replace(/^#\/?/, '');
    const [screen, param] = hash.split('/');
    if (screen === 'game' && GAMES.includes(param)) showGame(param);
    else if (screen === 'reset' && param) { showLobby(); showReset(param); }
    else showLobby();
  }

  function clearScreen() {
    if (current && current.instance && current.instance.destroy) current.instance.destroy();
    current = null;
    app.innerHTML = '';
  }

  /* ---------- лобби ---------- */

  function showLobby() {
    clearScreen();

    const layout = el('div', 'lobby');
    layout.append(hero(), winFeed(), gamesSection(), honestySection(), lobbySide());
    app.appendChild(layout);
  }

  function hero() {
    const section = el('section', 'hero');

    const text = el('div', 'hero-text');
    const title = el('h1');
    title.append('Не верьте нам ', el('em', null, 'на слово'));
    const actions = el('div', 'hero-actions');
    const playButton = el('button', 'btn primary', 'Играть');
    playButton.type = 'button';
    playButton.addEventListener('click', () => {
      const grid = document.querySelector('.game-grid');
      if (grid) grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    const fairLink = el('button', 'btn ghost', 'Как это проверить');
    fairLink.type = 'button';
    fairLink.addEventListener('click', showFairness);
    actions.append(playButton, fairLink);

    const facts = el('div', 'hero-facts');
    for (const [strong, rest] of [['5 игр', ' — слот, рулетка, блэкджек, холдем, кости'], ['RTP 95,8–99,4%', ' — подтверждено прогонами']]) {
      const item = el('span');
      item.append(el('b', null, strong), rest);
      facts.appendChild(item);
    }

    text.append(
      title,
      el('p', 'hero-lead', 'Отпечаток случайности печатается до вашей ставки, ключ раскрывается после игры. ' +
        'Любой раунд пересчитывается вручную — подкрутить результат задним числом нельзя.'),
      actions,
      facts,
    );

    section.append(text, receipt());
    return section;
  }

  /*
    Чек серии: настоящий отпечаток текущей серии и настоящие последние раунды.
    Обещаниям про честность не верят — и правильно делают. Отпечаток можно
    записать сейчас, сыграть, раскрыть ключ и убедиться, что он не менялся.
  */
  function receipt() {
    const wrap = el('div', 'receipt-wrap');
    const paper = el('div', 'receipt printing');

    const now = new Date();
    const stamp = now.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const head = el('div', 'receipt-head');
    head.append(el('strong', null, 'Neon Casino'), el('span', null, stamp));

    const hash = el('div', 'receipt-hash');
    hash.appendChild(el('span', 'hash-line', 'загружаем…'));

    const copy = el('button', 'receipt-link', 'Скопировать');
    copy.type = 'button';
    copy.disabled = true;
    const how = el('button', 'receipt-link', 'Как проверить');
    how.type = 'button';
    how.addEventListener('click', showFairness);
    const actions = el('div', 'receipt-actions');
    actions.append(copy, how);

    const rows = el('div', 'receipt-rows');
    const state = Wallet.snapshot();
    const items = (state.history || []).filter((item) => window.Games[item.game]).slice(0, 6);
    if (!items.length) {
      rows.appendChild(el('div', 'receipt-empty', 'Пока пусто — первый раунд появится здесь.'));
    }
    for (const item of items) {
      const game = window.Games[item.game];
      const row = el('div', `receipt-row${item.win > 0 ? ' win' : ''}`);
      row.append(
        el('span', 'row-name', game.title),
        el('span', 'row-dots'),
        el('span', 'row-sum', item.win > 0 ? `+${money(item.win)}` : `−${money(item.bet)}`),
      );
      rows.appendChild(row);
    }

    paper.append(
      head,
      el('hr', 'receipt-rule'),
      el('div', 'receipt-label', 'Отпечаток серии · SHA-256'),
      hash,
      actions,
      el('hr', 'receipt-rule'),
      el('div', 'receipt-label', 'Последние раунды'),
      rows,
      el('p', 'receipt-foot', 'Проверка: «Честность» → «Раскрыть серверный сид» — отпечаток ключа совпадёт с напечатанным.'),
    );

    const seal = el('div', 'receipt-stamp');
    seal.innerHTML = 'Опубликован<br>до игры';

    wrap.append(paper, seal);

    Engine.fairness.snapshot().then((snapshot) => {
      const value = snapshot.serverSeedHash || '';
      hash.innerHTML = '';
      if (!value) {
        hash.appendChild(el('span', 'hash-line', 'недоступен'));
        return;
      }
      // По 16 знаков в строке — так отпечаток удобно сверять глазами.
      for (let i = 0; i < value.length; i += 16) {
        hash.appendChild(el('span', 'hash-line', value.slice(i, i + 16).replace(/(.{4})/g, '$1 ').trim()));
      }
      copy.disabled = false;
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast('Отпечаток скопирован', 'success');
        } catch (error) {
          toast('Не удалось скопировать — выделите вручную', 'error');
        }
      });
    }).catch(() => {
      hash.innerHTML = '';
      hash.appendChild(el('span', 'hash-line', 'недоступен'));
    });

    return wrap;
  }

  /* ---------- лента выигрышей ---------- */

  /*
    Показываем настоящие раунды из журнала, а не выдуманные имена с суммами:
    подделка чужих выигрышей — обман игрока, и вскрывается она мгновенно.
    Пока играть не начали, ленты просто нет.
  */
  function winFeed() {
    const state = Wallet.snapshot();
    const wins = (state.history || []).filter((item) => item.win > 0 && window.Games[item.game]).slice(0, 12);
    if (wins.length < 3) return el('span', 'feed-empty');

    const feed = el('section', 'win-feed');
    feed.setAttribute('aria-label', 'Ваши выигрыши');
    feed.append(el('span', 'feed-label', 'Ваши выигрыши'));

    const track = el('div', 'feed-track');
    // Дублируем список, чтобы лента прокручивалась без разрыва.
    for (const pass of [0, 1]) {
      for (const item of wins) {
        const game = window.Games[item.game];
        const chip = el('div', 'feed-item');
        chip.setAttribute('aria-hidden', pass === 1 ? 'true' : 'false');
        chip.append(
          el('span', 'feed-game', game.title),
          el('span', 'feed-sum', `+${money(item.win)}`),
        );
        track.appendChild(chip);
      }
    }

    const window_ = el('div', 'feed-window');
    window_.appendChild(track);
    feed.appendChild(window_);
    return feed;
  }

  /* ---------- витрина игр ---------- */

  function gamesSection() {
    const section = el('section', 'games');
    const head = el('div', 'section-head');
    head.append(el('h2', null, 'Столы'), el('p', null, 'Отдача каждой игры — на её табличке.'));

    const grid = el('div', 'game-grid');
    GAMES.forEach((id, index) => {
      const game = window.Games[id];
      if (!game) return;
      const card = el('button', 'game-card');
      card.type = 'button';
      card.style.setProperty('--enter-delay', `${index * 70}ms`);

      const body = el('div', 'game-body');
      body.append(
        el('div', 'game-title', game.title),
        el('div', 'game-subtitle', game.subtitle),
        el('span', 'game-play', 'Играть'),
      );

      card.append(gameCover(id), body);
      card.addEventListener('click', () => { location.hash = `#/game/${id}`; });
      grid.appendChild(card);
    });

    section.append(head, grid);
    return section;
  }

  /*
    Обложки рисуются кодом: каждая показывает саму игру — барабаны с теми же
    символами, колесо, карты, кубики.
  */
  function gameCover(id) {
    const cover = el('div', `game-cover cover-${id}`);

    if (id === 'slots') {
      if (window.SlotSymbols) window.SlotSymbols.ensureSprite();
      const reels = el('div', 'cover-reels');
      for (const [top, face, bottom] of [[1, 0, 5], [3, 4, 2], [0, 3, 1]]) {
        const reel = el('div', 'cover-reel');
        reel.innerHTML = window.SlotSymbols
          ? window.SlotSymbols.svg(top, 'cover-sym dim') + window.SlotSymbols.svg(face, 'cover-sym') + window.SlotSymbols.svg(bottom, 'cover-sym dim')
          : '';
        reels.appendChild(reel);
      }
      cover.append(reels);
      return cover;
    }

    if (id === 'roulette') {
      // Секторы колеса собираем в conic-gradient — 37 клиньев без единой картинки.
      const wheel = el('div', 'cover-wheel');
      const step = 360 / 37;
      const stops = ROULETTE_MATH.WHEEL.map((number, index) => {
        const color = ROULETTE_MATH.colorOf(number);
        const shade = color === 'red' ? '#b92f32' : color === 'black' ? '#18161b' : '#13785a';
        return `${shade} ${(index * step).toFixed(2)}deg ${((index + 1) * step).toFixed(2)}deg`;
      }).join(', ');
      wheel.style.background = `conic-gradient(${stops})`;
      wheel.append(el('span', 'cover-hub'), el('span', 'cover-ball'));
      cover.append(wheel);
      return cover;
    }

    if (id === 'blackjack') {
      const fan = el('div', 'cover-fan');
      [['A', '♠', false], ['K', '♦', true], ['10', '♣', false]].forEach((card, index) => {
        const node = el('div', `cover-card${card[2] ? ' red' : ''}`);
        node.style.setProperty('--tilt', `${(index - 1) * 13}deg`);
        node.append(el('span', 'cover-rank', card[0]), el('span', 'cover-suit', card[1]));
        fan.appendChild(node);
      });
      cover.append(fan);
      return cover;
    }

    if (id === 'poker') {
      // Карманная пара поверх флопа — узнаваемая картинка холдема.
      const hole = el('div', 'cover-hole');
      [['A', '♠', false], ['K', '♥', true]].forEach((card, index) => {
        const node = el('div', `cover-card${card[2] ? ' red' : ''}`);
        node.style.setProperty('--tilt', `${index * 16 - 8}deg`);
        node.append(el('span', 'cover-rank', card[0]), el('span', 'cover-suit', card[1]));
        hole.appendChild(node);
      });

      const flop = el('div', 'cover-flop');
      [['Q', '♠'], ['J', '♦'], ['10', '♣']].forEach((card) => {
        const node = el('div', `cover-mini${card[1] === '♥' || card[1] === '♦' ? ' red' : ''}`);
        node.append(el('span', null, card[0]), el('span', null, card[1]));
        flop.appendChild(node);
      });

      cover.append(flop, hole);
      return cover;
    }

    // Имя отличается от класса самой обложки (cover-dice), иначе стили конфликтуют.
    const pair = el('div', 'cover-dice-pair');
    for (const value of ['4', '7']) {
      pair.appendChild(el('div', 'cover-die', value));
    }
    cover.append(pair);
    return cover;
  }

  /* ---------- честность: книга учёта ---------- */

  function honestySection() {
    const section = el('section', 'honesty');
    const head = el('div', 'section-head');
    head.append(el('h2', null, 'Почему здесь честнее'), el('p', null, 'Только то, что можно проверить.'));

    const ledger = el('div', 'ledger');
    const header = el('div', 'ledger-row head');
    header.append(el('span', null, 'Что'), el('span', null, 'Обычно'), el('span', null, 'Здесь'));
    ledger.appendChild(header);

    const rows = [
      ['Проверка раунда',
        'Раунд считается из ключа, отпечаток которого опубликован до вашей ставки. Подменить ключ незаметно нельзя — отпечаток перестанет сходиться.',
        'сертификат лаборатории — ему надо верить', 'пересчитываете сами'],
      ['Отдача видна до игры',
        'Процент возврата указан на каждой игре и подтверждён миллионом смоделированных раундов, а не рекламным обещанием.',
        'в описании провайдера', 'на табличке игры'],
      ['История операций',
        'Ставки, выигрыши, пополнения и выводы пишутся в журнал. В любом споре есть построчная история, а не «система так решила».',
        'по запросу в поддержку', 'открыта в кассе'],
      ['Адрес сайта',
        'Никаких «актуальных ссылок» в мессенджерах и клонов сайта, среди которых легко нарваться на подделку.',
        'десятки зеркал', 'один'],
    ];
    for (const [what, why, them, us] of rows) {
      const row = el('div', 'ledger-row');
      const whatCell = el('div', 'ledger-what');
      whatCell.append(el('strong', null, what), el('span', null, why));
      row.append(whatCell, el('span', 'ledger-them', them), el('span', 'ledger-us', us));
      ledger.appendChild(row);
    }

    section.append(head, ledger);
    return section;
  }

  /* ---------- талон бонуса и итоги серии ---------- */

  function lobbySide() {
    // Демо: раздел «Клуб» (уровни, кэшбэк, колесо дня, задания) и итоги серии.
    // Боевой режим: касса и итоги — клуб за демо-фишки там не к месту.
    const wrap = el('div', 'lobby-bottom');
    if (Engine.mode !== 'server' && window.Club) wrap.appendChild(Club.lobbySection(showLobby));
    const side = el('section', 'lobby-side');
    if (Engine.mode === 'server' || !window.Club) side.appendChild(bonusCard());
    side.appendChild(statsCard());
    wrap.appendChild(side);
    return wrap;
  }

  function bonusCard() {
    const card = el('div', 'panel bonus-card');

    if (Engine.mode === 'server') {
      const text = el('div');
      text.append(el('h3', null, 'Касса'), el('p', 'muted', 'Пополнение и вывод средств — в кассе.'));
      const button = el('button', 'btn primary', 'Открыть кассу');
      button.type = 'button';
      button.addEventListener('click', showCashier);
      card.append(el('div', 'bonus-amount', '₽'), text, button);
      return card;
    }

    const left = Store.bonusAvailableIn();
    const amount = el('div', 'bonus-amount', money(Store.DAILY_BONUS));
    amount.appendChild(el('small', null, 'фишек в сутки'));

    const text = el('div');
    const hint = left > 0
      ? `Следующий талон через ${Math.ceil(left / 3600000)} ч`
      : 'Отрывается раз в сутки';
    text.append(el('h3', null, 'Ежедневный талон'), el('p', 'muted', hint));

    const button = el('button', 'btn primary', left > 0 ? 'Уже получен' : 'Забрать');
    button.type = 'button';
    button.disabled = left > 0;
    button.addEventListener('click', () => {
      const credited = Store.claimBonus();
      if (credited) {
        toast(`Начислено ${money(credited)} фишек`, 'success');
        UI.sound.win();
        showLobby();
      }
    });

    card.append(amount, text, button);
    return card;
  }

  /** Итоги серии игрока — только настоящие цифры из журнала. */
  function statsCard() {
    const card = el('div', 'panel stats-card');
    card.appendChild(el('h3', null, 'Ваша серия'));

    if (Engine.mode === 'server') {
      card.appendChild(el('p', 'muted', 'Обороты и выплаты по счёту — в кассе, во вкладке истории.'));
      return card;
    }

    const state = Store.state;
    if (!state.rounds) {
      card.appendChild(el('p', 'muted', 'Пока ни одного раунда. Итоги появятся здесь после первой игры.'));
      return card;
    }
    const list = el('dl');
    const rtp = state.totalBet ? (state.totalWin / state.totalBet) * 100 : 0;
    for (const [label, value] of [
      ['Раундов сыграно', money(state.rounds)],
      ['Поставлено', money(state.totalBet)],
      ['Выплачено', money(state.totalWin)],
      ['Крупнейший выигрыш', money(state.biggestWin)],
      ['Ваша отдача', `${rtp.toFixed(1).replace('.', ',')}%`],
    ]) {
      list.append(el('dt', null, label), el('dd', null, value));
    }
    card.appendChild(list);
    return card;
  }

  /* ---------- игра ---------- */

  function showGame(id) {
    clearScreen();
    const game = window.Games[id];
    if (!game) { showLobby(); return; }

    const header = el('div', 'game-header');
    const back = el('button', 'btn ghost small');
    back.type = 'button';
    back.append(icon('back'), 'Лобби');
    back.addEventListener('click', () => { location.hash = '#/'; });
    const rulesButton = el('button', 'btn ghost small rules-btn', 'Правила');
    rulesButton.type = 'button';
    rulesButton.addEventListener('click', () => {
      if (window.GameRules && GameRules[id]) Modal.show(`Правила: ${game.title}`, GameRules[id](), { wide: true });
    });
    header.append(back, el('h2', null, game.title), el('span', 'game-header-note', game.subtitle), rulesButton);

    const holder = el('div', 'game-holder');
    app.append(header, holder);

    current = { id, instance: game.mount(holder) };
    window.scrollTo({ top: 0 });
  }

  /* ---------- честность ---------- */

  async function showFairness() {
    let snapshot;
    try {
      snapshot = await Engine.fairness.snapshot();
    } catch (error) {
      toast(error.message || 'Не удалось получить данные о честности', 'error');
      return;
    }
    const body = el('div', 'fair-box');

    body.appendChild(el('p', null,
      'Результат раунда получается из HMAC-SHA256(серверный сид, клиентский сид : номер раунда). ' +
      'Хеш серверного сида публикуется до игры, поэтому подменить результат задним числом нельзя.'));

    body.append(
      field('Хеш серверного сида', snapshot.serverSeedHash),
      field('Клиентский сид', snapshot.clientSeed),
      field('Сыграно раундов', String(snapshot.nonce)),
    );

    const input = el('input', 'text-input');
    input.type = 'text';
    input.placeholder = 'Свой клиентский сид';
    input.setAttribute('aria-label', 'Свой клиентский сид');
    const apply = el('button', 'btn', 'Сменить сид');
    apply.type = 'button';
    apply.addEventListener('click', async () => {
      try {
        await Engine.fairness.setClientSeed(input.value);
        toast('Клиентский сид обновлён', 'success');
        Modal.close();
      } catch (error) {
        toast(error.message || 'Сид не принят', 'error');
      }
    });

    const rotate = el('button', 'btn ghost', 'Раскрыть серверный сид');
    rotate.type = 'button';
    rotate.addEventListener('click', async () => {
      let previous;
      try {
        previous = await Engine.fairness.rotate();
      } catch (error) {
        toast(error.message || 'Не удалось раскрыть сид', 'error');
        return;
      }
      Modal.close();
      const box = el('div', 'fair-box');
      box.append(
        el('p', null, 'Серия закрыта. Теперь можно проверить каждый её раунд.'),
        field('Раскрытый серверный сид', previous.serverSeed),
        field('Его хеш', previous.serverSeedHash),
        field('Клиентский сид', previous.clientSeed),
        field('Раундов в серии', String(previous.rounds)),
      );
      Modal.show('Проверка серии', box);
    });

    const row = el('div', 'fair-actions');
    row.append(input, apply, rotate);
    body.appendChild(row);

    if (Engine.mode === 'local') {
      body.appendChild(el('p', 'warn',
        'Демо-режим: сервера нет, сид генерируется в браузере. Это показывает саму схему, ' +
        'но настоящая проверка возможна только с серверной генерацией.'));
    }

    Modal.show('Честность раундов', body, { wide: true });
  }

  function field(label, value) {
    const node = el('div', 'fair-field');
    node.append(el('span', 'fair-label', label), el('code', 'fair-value', value || '—'));
    return node;
  }

  /* ---------- касса ---------- */

  function showCashier() {
    if (Engine.mode !== 'server') {
      const body = el('div');
      body.append(
        el('p', null, 'Сейчас открыт демо-режим: фишки виртуальные, вывести их нельзя.'),
        el('p', 'muted', 'Реальная касса появляется, когда сайт работает вместе с бэкендом ' +
          '(server/) — там подключаются платежи и выводы.'),
      );
      const button = el('button', 'btn primary', `Добавить ${money(5000)} демо-фишек`);
      button.type = 'button';
      button.addEventListener('click', () => {
        Store.credit(5000, 'demo');
        toast('Начислено 5 000 демо-фишек', 'success');
        Modal.close();
      });
      body.appendChild(button);
      Modal.show('Касса', body);
      return;
    }

    if (!Engine.session) { showAuth(); return; }
    Cashier.open();
  }

  /* ---------- аккаунт ---------- */

  function showAuth() {
    const body = el('div', 'auth-box');
    const email = el('input', 'text-input');
    email.type = 'email';
    email.placeholder = 'Электронная почта';
    email.setAttribute('aria-label', 'Электронная почта');
    const password = el('input', 'text-input');
    password.type = 'password';
    password.placeholder = 'Пароль (минимум 8 символов)';
    password.setAttribute('aria-label', 'Пароль');

    const status = el('p', 'muted', '');

    async function submit(path) {
      status.textContent = 'Отправляем…';
      try {
        const data = await Engine.api(path, {
          method: 'POST',
          body: JSON.stringify({ email: email.value.trim(), password: password.value }),
        });
        saveSession({ token: data.token, user: data.user });
        await Wallet.refresh();
        renderHeader();
        Modal.close();
        toast('Вы вошли', 'success');
      } catch (error) {
        status.textContent = error.message;
      }
    }

    const login = el('button', 'btn primary', 'Войти');
    const register = el('button', 'btn ghost', 'Создать аккаунт');
    login.type = register.type = 'button';
    login.addEventListener('click', () => submit('/auth/login'));
    register.addEventListener('click', () => submit('/auth/register'));

    const row = el('div', 'control-buttons');
    row.append(login, register);
    const forgot = el('button', 'link-btn', 'Забыли пароль?');
    forgot.type = 'button';
    forgot.addEventListener('click', () => showForgot(email.value.trim()));
    body.append(email, password, row, forgot, status,
      el('p', 'muted', 'Играя на реальные деньги, вы подтверждаете совершеннолетие ' +
        'и согласие с правилами площадки.'));

    Modal.show('Вход в казино', body);
  }

  /* ---------- восстановление пароля ---------- */

  function showForgot(prefill) {
    const body = el('div', 'auth-box');
    body.appendChild(el('p', null, 'Пришлём на почту ссылку, по которой можно задать новый пароль.'));
    const email = el('input', 'text-input');
    email.type = 'email';
    email.placeholder = 'Электронная почта';
    email.setAttribute('aria-label', 'Электронная почта');
    email.value = prefill || '';
    const status = el('p', 'muted', '');
    const send = el('button', 'btn primary', 'Прислать ссылку');
    send.type = 'button';
    send.addEventListener('click', async () => {
      send.disabled = true;
      status.textContent = 'Отправляем…';
      try {
        const data = await Engine.api('/auth/forgot', { method: 'POST', body: JSON.stringify({ email: email.value.trim() }) });
        status.textContent = `Если такой аккаунт есть, письмо со ссылкой уже в пути. Ссылка действует ${data.minutes || 30} минут. ` +
          'Не пришло за 5 минут — загляните в «Спам» или напишите в поддержку.';
      } catch (error) {
        send.disabled = false;
        status.textContent = error.message;
      }
    });
    const back = el('button', 'link-btn', 'Вспомнил пароль — войти');
    back.type = 'button';
    back.addEventListener('click', showAuth);
    body.append(email, send, status, back);
    Modal.show('Новый пароль', body);
  }

  /** Страница из письма: #/reset/<ключ ссылки>. */
  function showReset(token) {
    const body = el('div', 'auth-box');
    if (Engine.mode !== 'server') {
      body.appendChild(el('p', null, 'Восстановление пароля работает на сайте с сервером. В демо входить не нужно.'));
      Modal.show('Новый пароль', body);
      return;
    }
    const first = el('input', 'text-input');
    first.type = 'password';
    first.autocomplete = 'new-password';
    first.placeholder = 'Новый пароль (минимум 8 символов)';
    first.setAttribute('aria-label', 'Новый пароль');
    const second = el('input', 'text-input');
    second.type = 'password';
    second.autocomplete = 'new-password';
    second.placeholder = 'Ещё раз';
    second.setAttribute('aria-label', 'Новый пароль ещё раз');
    const status = el('p', 'muted', '');
    const save = el('button', 'btn primary', 'Сохранить и войти');
    save.type = 'button';
    save.addEventListener('click', async () => {
      if (first.value.length < 8) { status.textContent = 'Пароль — не короче 8 символов'; return; }
      if (first.value !== second.value) { status.textContent = 'Пароли не совпадают'; return; }
      save.disabled = true;
      status.textContent = 'Сохраняем…';
      try {
        const data = await Engine.api('/auth/reset', { method: 'POST', body: JSON.stringify({ token, password: first.value }) });
        saveSession({ token: data.token, user: data.user });
        await Wallet.refresh();
        renderHeader();
        Modal.close();
        history.replaceState(null, '', '#/');
        toast('Пароль изменён, вы вошли. На других устройствах войдите заново.', 'success');
      } catch (error) {
        save.disabled = false;
        status.textContent = error.message;
      }
    });
    body.append(el('p', null, 'Придумайте новый пароль. После сохранения на других устройствах аккаунт выйдет.'), first, second, save, status);
    Modal.show('Новый пароль', body);
  }

  function showAccount() {
    if (!Engine.session) { showAuth(); return; }
    const body = el('div');
    const user = Engine.session.user;
    body.append(
      field('Аккаунт', user.email),
      field('Баланс', `${money(user.balance)} ₽`),
      field('Статус проверки', user.kycStatus === 'approved' ? 'Подтверждён' : 'Не пройдена'),
    );
    const exit = el('button', 'btn ghost', 'Выйти');
    exit.type = 'button';
    exit.addEventListener('click', () => {
      saveSession(null);
      renderHeader();
      Wallet.emit();
      Modal.close();
      toast('Вы вышли из аккаунта');
    });
    body.appendChild(exit);
    Modal.show('Профиль', body);
  }

  /* ---------- настройки ---------- */

  function showSettings() {
    const body = el('div', 'settings-box');
    body.append(
      toggle('Звук', 'sound', false),
      toggle('Быстрые анимации', 'fastMode', false),
      toggle('Подсказка хода в блэкджеке', 'hints', true),
    );

    if (Engine.mode === 'local') {
      const reset = el('button', 'btn ghost', 'Сбросить демо-баланс');
      reset.type = 'button';
      reset.addEventListener('click', () => {
        Store.reset();
        toast('Демо-счёт сброшен', 'success');
        Modal.close();
        route();
      });
      body.appendChild(reset);
    }

    if (Engine.mode === 'local' && window.Club) body.appendChild(Club.settingsSection());
    // Реальный счёт: лимиты, пауза и самоисключение хранит и соблюдает сервер.
    if (Engine.mode === 'server' && window.Responsible) body.appendChild(Responsible.section());

    body.appendChild(el('p', 'muted', 'Азартные игры не способ заработка. Играйте на суммы, ' +
      'потеря которых для вас безболезненна.'));

    Modal.show('Настройки', body, { wide: true });
  }

  /** Переключатель настройки. onByDefault — включена, пока игрок её не трогал. */
  function toggle(label, key, onByDefault) {
    const row = el('label', 'toggle-row');
    const input = el('input');
    input.type = 'checkbox';
    const value = Store.state.settings[key];
    input.checked = value == null ? onByDefault : !!value;
    input.addEventListener('change', () => Store.setSetting(key, input.checked));
    row.append(input, el('span', null, label));
    return row;
  }

  /* ---------- запуск ---------- */

  // Нижнее меню телефона
  const tabbar = document.getElementById('tabbar');
  if (tabbar) {
    tabbar.addEventListener('click', (event) => {
      const button = event.target.closest('.tab-item');
      if (!button) return;
      const action = button.dataset.action;
      if (action === 'lobby') location.hash = '#/';
      else if (action === 'games') {
        location.hash = '#/';
        setTimeout(() => {
          const grid = document.querySelector('.game-grid');
          if (grid) grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      } else if (action === 'cashier') showCashier();
      else if (action === 'fair') showFairness();
    });
  }

  brand.addEventListener('click', () => { location.hash = '#/'; });
  cashierButton.addEventListener('click', showCashier);
  fairButton.addEventListener('click', showFairness);
  settingsButton.addEventListener('click', showSettings);
  accountButton.addEventListener('click', showAccount);
  window.addEventListener('hashchange', route);

  loadSession();
  Engine.detect().then(async () => {
    renderHeader();
    if (Engine.mode === 'server') await Wallet.refresh();
    if (window.Limits) await Limits.refresh();
    route();
    if (window.Support) Support.start(Engine.mode);
  });

  window.Casino = { showAuth, showCashier, showFairness, route, renderHeader, saveSession };
})();
