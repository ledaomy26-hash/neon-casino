'use strict';

/*
  Окно оператора (23.12.2026).

  Разделы: Поддержка, Выводы, Пополнения, Игроки, Касса, Статистика, Операторы, Журнал.
  Какие видны — решает роль ключа (поддержка / оператор / владелец, server/operators.js).
  Данные — js/admin-api.js: с сервером настоящие, без сервера — демо с примерами.

  С сервером ключ живёт в sessionStorage этой вкладки и стирается вместе с ней.
*/

(function () {
  const TOKEN_KEY = 'casino.ops.token';
  const SOUND_KEY = 'casino.ops.sound';
  const LIST_POLL = 4000;
  const THREAD_POLL = 3000;
  const BADGE_POLL = 15000;

  const $ = (id) => document.getElementById(id);
  const ui = {
    mode: $('opsMode'),
    whoami: $('opsWhoAmI'),
    unread: $('opsUnread'),
    sound: $('opsSound'),
    logout: $('opsLogout'),
    tabs: $('opsTabs'),
    login: $('opsLogin'),
    loginForm: $('opsLoginForm'),
    token: $('opsToken'),
    loginStatus: $('opsLoginStatus'),
    pages: $('opsPages'),
    pagesDemo: $('opsPagesDemo'),
    demoAll: $('opsDemoAll'),
    page: $('opsPage'),
    desk: $('opsDesk'),
    demo: $('opsDemo'),
    demoReset: $('opsDemoReset'),
    threads: $('opsThreads'),
    pick: $('opsPick'),
    open: $('opsOpen'),
    back: $('opsBack'),
    who: $('opsWho'),
    meta: $('opsMeta'),
    status: $('opsStatus'),
    log: $('opsLog'),
    form: $('opsForm'),
    input: $('opsInput'),
    send: $('opsSend'),
  };

  let api = AdminApi.local;
  let channel = SupportChannel.local;
  let me = null;                 // { name, role, roleTitle, can }
  let tab = 'support';
  let filter = 'open';
  let current = null;            // открытое обращение
  let lastId = 0;
  let listTimer = null;
  let threadTimer = null;
  let badgeTimer = null;
  let knownUnread = null;        // для звука: сколько непрочитанных было в прошлый раз
  let knownMoney = null;         // для звука: сколько заявок и счетов ждали в прошлый раз
  const badges = { support: 0, withdrawals: 0, deposits: 0 };

  /* ---------- мелочи ---------- */

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function money(value) {
    return `${Number(value || 0).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ${api.currency}`;
  }

  function when(at) {
    if (!at) return '—';
    const date = new Date(at);
    return `${date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' })} ${date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
  }

  function percent(value) {
    return value == null ? '—' : `${(value * 100).toFixed(1).replace('.', ',')} %`;
  }

  function button(text, className, onClick) {
    const node = el('button', `btn ${className || 'ghost small'}`, text);
    node.type = 'button';
    if (onClick) node.addEventListener('click', onClick);
    return node;
  }

  function chip(text, kind) {
    return el('span', `ops-chip${kind ? ` ${kind}` : ''}`, text);
  }

  function kv(label, value, strong) {
    const row = el('div', 'ops-kv');
    row.append(el('span', 'ops-kv-label', label), el(strong ? 'strong' : 'span', 'ops-kv-value', value));
    return row;
  }

  function empty(title, text) {
    const box = el('div', 'ops-empty');
    box.append(el('strong', null, title));
    if (text) box.appendChild(el('p', null, text));
    return box;
  }

  let toastHost = null;
  function toast(message, kind) {
    if (!toastHost) {
      toastHost = el('div', 'toast-host');
      toastHost.setAttribute('role', 'status');
      document.body.appendChild(toastHost);
    }
    const item = el('div', `toast ${kind || ''}`.trim(), message);
    toastHost.appendChild(item);
    setTimeout(() => item.classList.add('leaving'), 3400);
    setTimeout(() => item.remove(), 3900);
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('Скопировано', 'success');
    } catch (error) {
      toast('Не скопировалось — выделите и скопируйте вручную', 'error');
    }
  }

  let audio = null;
  function ping() {
    if (!ui.sound.checked) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const now = audio.currentTime;
      // Два коротких «динь» — как звонок на стойке кассы.
      [0, 0.16].forEach((offset, index) => {
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = 'sine';
        osc.frequency.value = index ? 1318 : 988;
        gain.gain.setValueAtTime(0.0001, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.18, now + offset + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.5);
        osc.connect(gain).connect(audio.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.55);
      });
    } catch (error) { /* звук недоступен — не беда */ }
  }

  const can = (permission) => !!me && me.can.includes(permission);

  /** Ошибка запроса: ключ отозван — на вход; нет права или неверные данные — сказать. */
  async function failed(error) {
    if (error && error.status === 403 && api.kind === 'server') {
      try {
        await api.me();
      } catch (again) {
        logout('Ключ больше не действует — войдите снова');
        return;
      }
    }
    toast((error && error.message) || 'Не получилось', 'error');
  }

  /* ---------- разделы ---------- */

  const TABS = [
    { id: 'support', title: 'Поддержка', need: 'support' },
    { id: 'withdrawals', title: 'Выводы', need: 'money' },
    { id: 'deposits', title: 'Пополнения', need: 'money' },
    { id: 'players', title: 'Игроки', need: 'players' },
    { id: 'bank', title: 'Касса', need: 'bank.view' },
    { id: 'stats', title: 'Статистика', need: 'stats' },
    { id: 'operators', title: 'Операторы', need: 'operators' },
    { id: 'log', title: 'Журнал', need: 'log' },
  ];

  function renderTabs() {
    ui.tabs.innerHTML = '';
    for (const item of TABS) {
      if (!can(item.need)) continue;
      const node = el('button', `ops-tab${tab === item.id ? ' active' : ''}`);
      node.type = 'button';
      node.dataset.tab = item.id;
      node.append(el('span', null, item.title));
      const count = badges[item.id] || 0;
      if (count) {
        const badge = el('span', 'ops-tab-badge', count > 99 ? '99+' : String(count));
        badge.setAttribute('aria-label', `ждут: ${count}`);
        node.appendChild(badge);
      }
      if (tab === item.id) node.setAttribute('aria-current', 'page');
      node.addEventListener('click', () => showTab(item.id));
      ui.tabs.appendChild(node);
    }
    // На телефоне полоса вкладок листается: выбранная всегда должна быть видна.
    const active = ui.tabs.querySelector('.ops-tab.active');
    if (active && ui.tabs.scrollWidth > ui.tabs.clientWidth) {
      const left = active.offsetLeft - (ui.tabs.clientWidth - active.offsetWidth) / 2;
      ui.tabs.scrollLeft = Math.max(0, left);
    }
  }

  function showTab(id, options) {
    const allowed = TABS.find((item) => item.id === id && can(item.need)) || TABS.find((item) => can(item.need));
    tab = allowed ? allowed.id : 'support';
    if (location.hash !== `#${tab}`) history.replaceState(null, '', `#${tab}`);
    renderTabs();
    const support = tab === 'support';
    ui.desk.hidden = !support;
    ui.pages.hidden = support;
    document.body.classList.toggle('ops-paged', !support);
    if (support) {
      refreshList();
      return;
    }
    ui.pagesDemo.hidden = api.kind !== 'local';
    renderPage(options || {});
  }

  /** Число ждущих заявок и счетов на вкладках — раз в 15 секунд. */
  async function refreshBadges() {
    clearTimeout(badgeTimer);
    if (!me) return;
    if (can('money')) {
      try {
        const [w, d] = await Promise.all([api.withdrawals('pending'), api.deposits('pending')]);
        badges.withdrawals = w.withdrawals.length;
        badges.deposits = d.deposits.length;
        const total = badges.withdrawals + badges.deposits;
        if (knownMoney != null && total > knownMoney) ping();
        knownMoney = total;
        renderTabs();
      } catch (error) { /* сеть моргнула — в следующий раз */ }
    }
    badgeTimer = setTimeout(refreshBadges, BADGE_POLL);
  }

  /* ---------- общий вид страницы раздела ---------- */

  function pageHead(title, text, tools) {
    const head = el('header', 'ops-page-head');
    const left = el('div');
    left.appendChild(el('h1', null, title));
    if (text) left.appendChild(el('p', 'muted', text));
    head.appendChild(left);
    if (tools) head.appendChild(tools);
    return head;
  }

  function filterBar(options, value, onPick) {
    const bar = el('div', 'ops-filter');
    bar.setAttribute('role', 'group');
    for (const [id, title] of options) {
      const node = el('button', `ops-filter-btn${id === value ? ' active' : ''}`, title);
      node.type = 'button';
      node.addEventListener('click', () => onPick(id));
      bar.appendChild(node);
    }
    return bar;
  }

  function refreshButton() {
    const node = el('button', 'btn ghost small icon-btn');
    node.type = 'button';
    node.setAttribute('aria-label', 'Обновить');
    node.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-refresh"/></svg>';
    node.addEventListener('click', () => renderPage());
    return node;
  }

  /** Небольшая форма, раскрывающаяся под кнопкой: поле + «подтвердить». */
  function inlineAsk(host, placeholder, confirmText, onConfirm, kind) {
    const old = host.querySelector('.ops-ask');
    if (old) { old.remove(); return; }
    const form = el('form', 'ops-ask');
    const input = el('input', 'text-input');
    input.placeholder = placeholder;
    input.maxLength = 200;
    const ok = el('button', `btn ${kind || 'primary'} small`, confirmText);
    ok.type = 'submit';
    const cancel = button('Отмена', 'ghost small', () => form.remove());
    form.append(input, ok, cancel);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      ok.disabled = true;
      try {
        await onConfirm(input.value.trim());
      } catch (error) {
        ok.disabled = false;
        failed(error);
      }
    });
    host.appendChild(form);
    input.focus();
  }

  const view = { withdrawals: 'pending', deposits: 'pending', stats: 'day', players: '', player: null, newKey: null };
  let renderToken = 0;

  async function renderPage(options) {
    const token = ++renderToken;
    const root = el('div');
    try {
      await PAGES[tab](root, options || {});
    } catch (error) {
      root.appendChild(empty('Раздел не загрузился', error.message));
      if (error.status === 403) failed(error);
    }
    if (token !== renderToken) return;   // пока грузилось, оператор ушёл в другой раздел
    ui.page.innerHTML = '';
    ui.page.appendChild(root);
    if (options && options.focusSearch) {
      const search = ui.page.querySelector('.ops-search input');
      if (search) search.focus();
    }
  }

  /* ---------- выводы и пополнения ---------- */

  const KYC_TITLES = { none: 'не проходил', pending: 'ждёт проверки', approved: 'подтверждена', rejected: 'отказано' };
  const STATUS_TITLES = { pending: 'ждёт', sent: 'выплачено', rejected: 'отклонено', paid: 'зачислено' };

  function playerLine(item) {
    const line = el('p', 'ops-card-player');
    const who = el('button', 'ops-link', item.email);
    who.type = 'button';
    who.addEventListener('click', () => { view.player = item.userId; showTab('players'); });
    line.append(who, ` · баланс ${money(item.player.balance)} · пополнил ${money(item.player.deposited)} · вывел ${money(item.player.withdrawn)} · проверка: ${KYC_TITLES[item.player.kyc] || item.player.kyc}`);
    if (item.player.banned) line.append(' · ', chip('заблокирован', 'bad'));
    return line;
  }

  function copyButton(text, label) {
    const node = el('button', 'btn ghost small icon-btn');
    node.type = 'button';
    node.setAttribute('aria-label', label);
    node.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-copy"/></svg>';
    node.addEventListener('click', () => copy(text));
    return node;
  }

  function moneyCard(item, kind) {
    const card = el('article', `ops-card${item.status === 'pending' ? ' pending' : ''}`);
    const top = el('div', 'ops-card-top');
    top.append(
      el('strong', 'ops-amount', money(item.amount)),
      chip(STATUS_TITLES[item.status] || item.status, item.status === 'pending' ? 'wait' : (item.status === 'rejected' ? 'bad' : 'good')),
    );
    if (item.example) top.appendChild(chip('пример', 'demo'));
    card.appendChild(top);

    card.appendChild(el('p', 'ops-card-meta', `${kind === 'withdraw' ? 'Заявка на вывод' : 'Счёт на пополнение'} #${item.id} · ${when(item.createdAt)}` +
      (kind === 'deposit' ? ` · ${item.provider === 'nowpayments' ? 'криптошлюз' : 'ручной перевод'}` : '')));
    card.appendChild(playerLine(item));

    if (item.address) {
      const addressRow = el('div', 'ops-address');
      addressRow.append(el('span', 'ops-kv-label', kind === 'withdraw' ? 'Куда' : 'Наш кошелёк'), el('code', null, item.address),
        copyButton(item.address, 'Скопировать адрес'));
      card.appendChild(addressRow);
    }
    if (kind === 'deposit' && item.externalId) {
      card.appendChild(el('p', 'ops-card-meta', `Метка платежа: ${item.externalId}`));
    }
    if (item.status !== 'pending' && item.note) card.appendChild(el('p', 'ops-card-note', `${when(item.updatedAt)} · ${item.note}`));

    if (item.status === 'pending') {
      const actions = el('div', 'ops-actions');
      const host = el('div', 'ops-ask-host');
      if (kind === 'withdraw') {
        actions.append(
          button('Выплачено', 'primary small', () => inlineAsk(host, 'Хеш перевода или заметка', 'Подтвердить выплату', async (note) => {
            await api.approveWithdrawal(item.id, note);
            toast(`Вывод #${item.id} отмечен выплаченным`, 'success');
            refreshBadges();
            renderPage();
          })),
          button('Отклонить', 'ghost small', () => inlineAsk(host, 'Причина (для журнала)', 'Отклонить и вернуть деньги', async (reason) => {
            await api.rejectWithdrawal(item.id, reason);
            toast(`Вывод #${item.id} отклонён, деньги вернулись игроку`, 'success');
            refreshBadges();
            renderPage();
          }, 'danger')),
        );
        card.appendChild(el('p', 'ops-card-hint', 'Сначала отправьте перевод с кошелька казино, потом нажмите «Выплачено». Сумма уже снята с баланса игрока — проиграть её он не может.'));
      } else {
        actions.append(
          button('Зачислить', 'primary small', () => inlineAsk(host, 'Заметка: сумма и время перевода в кошельке', 'Зачислить игроку', async (note) => {
            await api.confirmDeposit(item.id, note);
            toast(`Пополнение #${item.id} зачислено`, 'success');
            refreshBadges();
            renderPage();
          })),
          button('Закрыть без оплаты', 'ghost small', () => inlineAsk(host, 'Почему (для журнала)', 'Закрыть счёт', async (note) => {
            await api.rejectDeposit(item.id, note);
            toast(`Счёт #${item.id} закрыт`, 'success');
            refreshBadges();
            renderPage();
          }, 'danger')),
        );
        card.appendChild(el('p', 'ops-card-hint', 'Зачисляйте, только когда перевод виден в кошельке казино и сумма совпадает до копеек.'));
      }
      card.append(actions, host);
    }
    return card;
  }

  const PAGES = {};

  PAGES.withdrawals = async (root) => {
    const data = await api.withdrawals(view.withdrawals);
    root.appendChild(pageHead('Выводы', 'Заявки игроков на вывод. Сумма уже снята с баланса и ждёт вашего решения.', refreshButton()));
    root.appendChild(filterBar([['pending', 'Ждут'], ['done', 'Обработанные'], ['all', 'Все']], view.withdrawals, (value) => { view.withdrawals = value; renderPage(); }));
    if (!data.withdrawals.length) {
      root.appendChild(empty(view.withdrawals === 'pending' ? 'Заявок нет' : 'Пусто',
        view.withdrawals === 'pending' ? 'Новая заявка появится здесь сама, на вкладке загорится число.' : null));
      return;
    }
    const list = el('div', 'ops-cards');
    for (const item of data.withdrawals) list.appendChild(moneyCard(item, 'withdraw'));
    root.appendChild(list);
  };

  PAGES.deposits = async (root) => {
    const data = await api.deposits(view.deposits);
    root.appendChild(pageHead('Пополнения', 'Счета на пополнение. Криптошлюз зачисляет сам, ручные переводы — вы, когда деньги пришли.', refreshButton()));
    root.appendChild(filterBar([['pending', 'Ждут'], ['done', 'Обработанные'], ['all', 'Все']], view.deposits, (value) => { view.deposits = value; renderPage(); }));
    if (!data.deposits.length) {
      root.appendChild(empty(view.deposits === 'pending' ? 'Неоплаченных счетов нет' : 'Пусто'));
      return;
    }
    const list = el('div', 'ops-cards');
    for (const item of data.deposits) list.appendChild(moneyCard(item, 'deposit'));
    root.appendChild(list);
  };

  /* ---------- игроки ---------- */

  function playerChips(player) {
    const box = el('span', 'ops-chips');
    if (player.example) box.appendChild(chip('пример', 'demo'));
    if (player.banned) box.appendChild(chip('заблокирован', 'bad'));
    if (player.excluded) box.appendChild(chip('самоисключение', 'bad'));
    else if (player.paused) box.appendChild(chip('пауза', 'wait'));
    if (player.kyc === 'approved') box.appendChild(chip('личность подтверждена', 'good'));
    return box;
  }

  PAGES.players = async (root) => {
    if (view.player != null) return playerPage(root, view.player);
    root.appendChild(pageHead('Игроки', 'Поиск по почте или номеру (#12). Нажмите на игрока — карточка с деньгами, ограничениями и историей.'));
    const search = el('form', 'ops-search');
    const input = el('input', 'text-input');
    input.type = 'search';
    input.placeholder = 'Почта или #номер';
    input.value = view.players;
    input.setAttribute('aria-label', 'Поиск игрока');
    const find = el('button', 'btn primary small', 'Найти');
    find.type = 'submit';
    search.append(input, find);
    search.addEventListener('submit', (event) => { event.preventDefault(); view.players = input.value.trim(); renderPage({ focusSearch: true }); });
    root.appendChild(search);

    const data = await api.players(view.players);
    if (!data.players.length) {
      root.appendChild(empty('Никого не нашлось', view.players ? 'Проверьте почту или номер.' : 'Игроки появятся после первой регистрации.'));
      return;
    }
    const list = el('div', 'ops-rows');
    for (const player of data.players) {
      const row = el('button', 'ops-row');
      row.type = 'button';
      const main = el('span', 'ops-row-main');
      main.append(el('strong', null, player.email), el('span', 'muted', ` #${player.id}`));
      const side = el('span', 'ops-row-side');
      side.append(el('span', 'ops-mono', money(player.balance)), playerChips(player));
      const last = el('span', 'ops-row-meta', player.lastPlayedAt ? `играл ${when(player.lastPlayedAt)}` : 'ещё не играл');
      row.append(main, side, last);
      row.addEventListener('click', () => { view.player = player.id; renderPage(); });
      list.appendChild(row);
    }
    root.appendChild(list);
  };

  const LIMIT_KIND = { deposit: 'Пополнения', loss: 'Проигрыш' };
  const LIMIT_PERIOD = { day: 'за сутки', week: 'за неделю', month: 'за 30 дней' };

  async function playerPage(root, id) {
    const data = await api.player(id);
    const p = data.player;
    const rgState = data.responsible;

    root.appendChild(button('← Все игроки', 'ghost small ops-back-link', () => { view.player = null; renderPage(); }));
    const head = pageHead(p.email, `Игрок #${p.id}${p.createdAt ? ` · с ${when(p.createdAt)}` : ''}`);
    head.appendChild(playerChips(p));
    root.appendChild(head);

    const grid = el('div', 'ops-grid');
    const moneyBox = el('section', 'ops-box');
    moneyBox.appendChild(el('h2', null, 'Деньги'));
    moneyBox.append(
      kv('Баланс', money(p.balance), true),
      kv('Пополнил всего', money(p.deposited)),
      kv('Вывел всего', money(p.withdrawn)),
      kv('Осталось отыграть', money(p.wagerLeft)),
      kv('Проверка личности', KYC_TITLES[p.kyc] || p.kyc),
    );
    const playBox = el('section', 'ops-box');
    playBox.appendChild(el('h2', null, 'Игра'));
    playBox.append(
      kv('Раундов', String(p.rounds)),
      kv('Поставил', money(p.bets)),
      kv('Выиграл', money(p.wins)),
      kv('Итог игрока', `${p.result >= 0 ? '+' : '−'}${money(Math.abs(p.result))}`, true),
      kv('Проигрыш за сутки', money(p.lossDay)),
      kv('Последний раунд', when(p.lastPlayedAt)),
    );

    // Ограничения, которые поставил себе игрок (ответственная игра).
    const rgBox = el('section', 'ops-box');
    rgBox.appendChild(el('h2', null, 'Ответственная игра'));
    const now = Date.now();
    if (rgState.excludedUntil > now) rgBox.appendChild(kv('Самоисключение', rgState.forever ? 'без срока' : `до ${when(rgState.excludedUntil)}`, true));
    if (rgState.pauseUntil > now) rgBox.appendChild(kv('Пауза', `до ${when(rgState.pauseUntil)}`, true));
    const set = (rgState.limits || []).filter((item) => item.amount != null || item.pending);
    for (const item of set) {
      let text = item.amount != null ? `${money(item.amount)} (за срок ${money(item.used)})` : 'нет';
      if (item.pending) text += ` → ${item.pending.amount == null ? 'снять' : money(item.pending.amount)} с ${when(item.pending.at)}`;
      rgBox.appendChild(kv(`${LIMIT_KIND[item.kind]} ${LIMIT_PERIOD[item.period]}`, text));
    }
    if (!set.length && !(rgState.excludedUntil > now) && !(rgState.pauseUntil > now)) {
      rgBox.appendChild(el('p', 'muted', 'Игрок не ставил себе ограничений.'));
    }
    grid.append(moneyBox, playBox, rgBox);
    root.appendChild(grid);

    // Действия оператора.
    const actions = el('section', 'ops-box');
    actions.appendChild(el('h2', null, 'Действия'));

    const kycRow = el('div', 'ops-inline');
    const kycSelect = el('select', 'text-input');
    kycSelect.setAttribute('aria-label', 'Проверка личности');
    for (const [value, title] of Object.entries(KYC_TITLES)) {
      const option = el('option', null, `Проверка личности: ${title}`);
      option.value = value;
      if (value === p.kyc) option.selected = true;
      kycSelect.appendChild(option);
    }
    kycRow.append(kycSelect, button('Сохранить', 'ghost small', async () => {
      try {
        await api.setKyc(p.id, kycSelect.value);
        toast('Статус проверки сохранён', 'success');
        renderPage();
      } catch (error) { failed(error); }
    }));
    actions.appendChild(kycRow);

    const banHost = el('div', 'ops-ask-host');
    const banRow = el('div', 'ops-actions');
    banRow.appendChild(button(p.banned ? 'Разблокировать' : 'Заблокировать', p.banned ? 'ghost small' : 'danger small', () => {
      inlineAsk(banHost, p.banned ? 'Почему разблокировали (для журнала)' : 'Причина блокировки (для журнала)',
        p.banned ? 'Разблокировать' : 'Заблокировать', async (reason) => {
          await api.setBan(p.id, !p.banned, reason);
          toast(p.banned ? 'Игрок разблокирован' : 'Игрок заблокирован: войти не сможет, деньги на счёте остаются его', 'success');
          renderPage();
        }, p.banned ? 'primary' : 'danger');
    }));
    if (p.supportThread) {
      banRow.appendChild(button('Его переписка в поддержке', 'ghost small', () => {
        showTab('support');
        openThread({ id: p.supportThread.id, status: p.supportThread.status, operator: true, who: { name: p.email, kind: 'user' } });
      }));
    }
    actions.append(banRow, banHost);

    actions.appendChild(el('p', 'ops-card-hint', 'По просьбе игрока (через поддержку) можно закрыть ему игру. Снять паузу или самоисключение раньше срока не может никто — так и задумано.'));
    const restrictRow = el('div', 'ops-actions');
    const restrict = async (what, text) => {
      if (!confirm(`${text}. Отменить раньше срока будет нельзя. Продолжить?`)) return;
      try {
        await api.restrict(p.id, what);
        toast(`${text} — готово`, 'success');
        renderPage();
      } catch (error) { failed(error); }
    };
    restrictRow.append(
      button('Пауза 24 ч', 'ghost small', () => restrict({ pause: 1440 }, 'Пауза на 24 часа')),
      button('Пауза 7 дней', 'ghost small', () => restrict({ pause: 10080 }, 'Пауза на 7 дней')),
      button('Самоисключение 6 мес.', 'ghost small', () => restrict({ exclude: 6 }, 'Самоисключение на 6 месяцев')),
      button('Самоисключение навсегда', 'danger small', () => restrict({ exclude: 0 }, 'Самоисключение без срока')),
    );
    actions.appendChild(restrictRow);
    root.appendChild(actions);

    // История.
    const history = el('div', 'ops-grid two');
    const txBox = el('section', 'ops-box');
    txBox.appendChild(el('h2', null, 'Пополнения и выводы'));
    if (!data.transactions.length) txBox.appendChild(el('p', 'muted', 'Пока не было.'));
    for (const item of data.transactions) {
      txBox.appendChild(kv(`${item.type === 'deposit' ? 'Пополнение' : 'Вывод'} #${item.id} · ${when(item.createdAt)}`,
        `${money(item.amount)} · ${STATUS_TITLES[item.status] || item.status}`));
    }
    const roundBox = el('section', 'ops-box');
    roundBox.appendChild(el('h2', null, 'Последние раунды'));
    if (!data.rounds.length) roundBox.appendChild(el('p', 'muted', 'Пока не было.'));
    for (const item of data.rounds) {
      const net = item.win - item.bet;
      roundBox.appendChild(kv(`${item.title} · ${when(item.at)}`, `ставка ${money(item.bet)} · ${net >= 0 ? '+' : '−'}${money(Math.abs(net))}`));
    }
    history.append(txBox, roundBox);
    root.appendChild(history);
  }

  /* ---------- касса ---------- */

  function tile(label, value, note, big) {
    const box = el('div', `ops-tile${big ? ' big' : ''}`);
    box.append(el('span', 'ops-tile-label', label), el('strong', 'ops-tile-value', value));
    if (note) box.appendChild(el('span', 'ops-tile-note', note));
    return box;
  }

  PAGES.bank = async (root) => {
    const data = await api.bank();
    root.appendChild(pageHead('Касса', 'Деньги казино на выплаты выигрышей. Балансы игроков — не касса: это долг им.', refreshButton()));

    const tiles = el('div', 'ops-tiles');
    tiles.append(
      tile('Касса', money(data.bankroll), 'растёт на проигрышах игроков, уменьшается на выигрышах', true),
      tile('Потолок выигрыша за раунд', money(data.maxProfit), '0,75 % кассы — больше игрок за раунд не выиграет'),
      tile('Долг игрокам', money(data.playerBalance), 'их балансы — эти деньги не трогать'),
      tile('В кошельке должно лежать', money(data.playerBalance + data.bankroll), 'долг игрокам + касса'),
    );
    root.appendChild(tiles);

    if (can('bank.edit')) {
      const form = el('form', 'ops-box ops-bank-form');
      form.appendChild(el('h2', null, 'Положить, забрать, сверить'));
      const action = el('select', 'text-input');
      action.setAttribute('aria-label', 'Что сделать');
      for (const [value, title] of [['add', 'Положил в кассу'], ['take', 'Забрал из кассы'], ['set', 'Выставить по кошельку']]) {
        const option = el('option', null, title);
        option.value = value;
        action.appendChild(option);
      }
      const amount = el('input', 'text-input');
      amount.type = 'number';
      amount.min = '0';
      amount.step = '1';
      amount.inputMode = 'numeric';
      amount.placeholder = 'Сумма';
      amount.required = true;
      amount.setAttribute('aria-label', 'Сумма');
      const note = el('input', 'text-input');
      note.placeholder = 'Заметка (видна в журнале)';
      note.maxLength = 200;
      note.setAttribute('aria-label', 'Заметка');
      const go = el('button', 'btn primary', 'Провести');
      go.type = 'submit';
      const row = el('div', 'ops-inline');
      row.append(action, amount, note, go);
      form.append(row, el('p', 'ops-card-hint', '«Выставить по кошельку» — после сверки: касса = в кошельке − долг игрокам. Забирайте только прибыль: меньше касса — меньше потолок выигрыша.'));
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const titles = { add: 'Положить в кассу', take: 'Забрать из кассы', set: 'Выставить кассу' };
        if (!confirm(`${titles[action.value]}: ${money(amount.value)}?`)) return;
        go.disabled = true;
        try {
          await api.bankMove(action.value, Number(amount.value), note.value.trim());
          toast('Касса обновлена', 'success');
          renderPage();
        } catch (error) {
          go.disabled = false;
          failed(error);
        }
      });
      root.appendChild(form);
    } else {
      root.appendChild(el('p', 'muted', 'Менять кассу может только владелец.'));
    }

    const logBox = el('section', 'ops-box');
    logBox.appendChild(el('h2', null, 'Кто клал и забирал'));
    if (!data.log.length) logBox.appendChild(el('p', 'muted', 'Пока ничего.'));
    for (const row of data.log) {
      logBox.appendChild(kv(`${row.at ? when(row.at) : 'старт'} · ${row.note || ''}`,
        `${row.delta >= 0 ? '+' : '−'}${money(Math.abs(row.delta))} → ${money(row.balanceAfter)}`));
    }
    root.appendChild(logBox);
  };

  /* ---------- статистика ---------- */

  PAGES.stats = async (root) => {
    const data = await api.stats(view.stats);
    root.appendChild(pageHead('Статистика', 'Деньги и игры за выбранный срок. Отдача — сколько из поставленного вернулось игрокам.', refreshButton()));
    root.appendChild(filterBar([['day', 'Сутки'], ['week', 'Неделя'], ['month', '30 дней'], ['all', 'Всё время']], view.stats, (value) => { view.stats = value; renderPage(); }));
    if (data.allTime) root.appendChild(el('p', 'muted ops-note', 'В демо — цифры игры этого браузера за всё время, срок не выбирается.'));

    const tiles = el('div', 'ops-tiles');
    tiles.append(
      tile('Прибыль казино', `${data.profit >= 0 ? '+' : '−'}${money(Math.abs(data.profit))}`, `оборот ${money(data.bets)}`, true),
      tile('Отдача игрокам', percent(data.rtp), `${data.rounds.toLocaleString('ru-RU')} раундов`),
      tile('Игроки', String(data.players), `новых ${data.newPlayers}, играли ${data.activePlayers}`),
      tile('Пополнено', money(data.deposits), `выплачено ${money(data.withdrawals)}`),
      tile('Ждут вывода', money(data.pendingWithdrawals)),
      tile('Долг игрокам', money(data.playerBalance), 'сумма их балансов сейчас'),
      tile('Касса', money(data.bankroll), `потолок ${money(data.maxProfit)}`),
    );
    root.appendChild(tiles);

    const table = el('table', 'ops-table');
    const headRow = el('tr');
    for (const title of ['Игра', 'Раундов', 'Оборот', 'Выигрыши', 'Прибыль', 'Отдача', 'Расчётная']) headRow.appendChild(el('th', null, title));
    const thead = el('thead');
    thead.appendChild(headRow);
    const tbody = el('tbody');
    for (const game of data.games) {
      const row = el('tr');
      row.append(
        el('td', null, game.title),
        el('td', 'num', game.rounds.toLocaleString('ru-RU')),
        el('td', 'num', money(game.bets)),
        el('td', 'num', money(game.wins)),
        el('td', `num${game.profit < 0 ? ' minus' : ''}`, `${game.profit >= 0 ? '+' : '−'}${money(Math.abs(game.profit))}`),
        el('td', 'num', percent(game.rtp)),
        el('td', 'num muted', percent(game.theory)),
      );
      tbody.appendChild(row);
    }
    table.append(thead, tbody);
    const wrap = el('div', 'ops-table-wrap');
    wrap.appendChild(table);
    root.appendChild(wrap);
    root.appendChild(el('p', 'ops-card-hint', 'На малом числе раундов отдача скачет в обе стороны — это нормально. Если на тысячах раундов она заметно выше расчётной, ищите ошибку или злоупотребление.'));
  };

  /* ---------- операторы ---------- */

  PAGES.operators = async (root) => {
    const data = await api.operators();
    root.appendChild(pageHead('Операторы', 'Каждому — свой ключ: видно, кто что сделал, а ушедшему ключ отзывается одной кнопкой.'));

    if (view.newKey) {
      const box = el('section', 'ops-box ops-key');
      box.appendChild(el('h2', null, `Ключ для «${view.newKey.name}»`));
      const row = el('div', 'ops-address');
      row.append(el('code', null, view.newKey.token), copyButton(view.newKey.token, 'Скопировать ключ'));
      box.append(row, el('p', 'ops-card-hint', view.newKey.demo
        ? 'Демо-ключ: на сервере он не действует.'
        : 'Ключ показывается один раз — в базе лежит только его отпечаток. Передайте его лично, не в общий чат. Потеряли — отзовите и выдайте новый.'));
      box.appendChild(button('Ключ передал — скрыть', 'ghost small', () => { view.newKey = null; renderPage(); }));
      root.appendChild(box);
    }

    const form = el('form', 'ops-box');
    form.appendChild(el('h2', null, 'Выдать ключ'));
    const name = el('input', 'text-input');
    name.placeholder = 'Имя, например: Санёк';
    name.maxLength = 60;
    name.required = true;
    name.setAttribute('aria-label', 'Имя оператора');
    const role = el('select', 'text-input');
    role.setAttribute('aria-label', 'Роль');
    for (const [value, title] of [['support', 'Поддержка — только переписка'], ['operator', 'Оператор — переписка, выводы, пополнения, игроки']]) {
      const option = el('option', null, title);
      option.value = value;
      role.appendChild(option);
    }
    const go = el('button', 'btn primary', 'Выдать ключ');
    go.type = 'submit';
    const row = el('div', 'ops-inline');
    row.append(name, role, go);
    form.appendChild(row);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      go.disabled = true;
      try {
        view.newKey = await api.createOperator(name.value.trim(), role.value);
        renderPage();
      } catch (error) {
        go.disabled = false;
        failed(error);
      }
    });
    root.appendChild(form);

    if (!data.operators.length) {
      root.appendChild(empty('Ключей пока не выдавали', 'Сейчас вы входите главным ключом владельца.'));
      return;
    }
    const list = el('div', 'ops-rows');
    for (const item of data.operators) {
      const card = el('div', `ops-row static${item.revokedAt ? ' revoked' : ''}`);
      const main = el('span', 'ops-row-main');
      main.append(el('strong', null, item.name), el('span', 'muted', ` · ${item.roleTitle}`));
      const side = el('span', 'ops-row-side');
      if (item.revokedAt) side.appendChild(chip(`отозван ${when(item.revokedAt)}`, 'bad'));
      else {
        side.appendChild(button('Отозвать', 'ghost small', async () => {
          if (!confirm(`Отозвать ключ «${item.name}»? Он перестанет работать сразу.`)) return;
          try {
            await api.revokeOperator(item.id);
            toast('Ключ отозван', 'success');
            renderPage();
          } catch (error) { failed(error); }
        }));
      }
      const meta = el('span', 'ops-row-meta', `выдан ${when(item.createdAt)}${item.lastSeenAt ? ` · был ${when(item.lastSeenAt)}` : ' · ещё не входил'}`);
      card.append(main, side, meta);
      list.appendChild(card);
    }
    root.appendChild(list);
  };

  /* ---------- журнал ---------- */

  const ACTIONS = {
    'bank.add': 'Касса: положил', 'bank.take': 'Касса: забрал', 'bank.set': 'Касса: выставил по кошельку',
    'withdraw.approve': 'Вывод выплачен', 'withdraw.reject': 'Вывод отклонён',
    'deposit.confirm': 'Пополнение зачислено', 'deposit.reject': 'Счёт закрыт без оплаты',
    'player.kyc': 'Проверка личности', 'player.ban': 'Игрок заблокирован', 'player.unban': 'Игрок разблокирован',
    'player.pause': 'Пауза игроку', 'player.exclude': 'Самоисключение игроку',
    'operator.create': 'Выдан ключ', 'operator.revoke': 'Ключ отозван',
    'support.close': 'Обращение решено', 'support.reopen': 'Обращение открыто снова',
  };

  PAGES.log = async (root) => {
    const data = await api.log();
    root.appendChild(pageHead('Журнал', 'Кто что сделал с деньгами, игроками, кассой и ключами. Записи не удаляются.', refreshButton()));
    if (!data.log.length) {
      root.appendChild(empty('Пока пусто', 'Здесь появится каждое действие операторов.'));
      return;
    }
    const list = el('div', 'ops-rows');
    for (const row of data.log) {
      const item = el('div', 'ops-row static');
      const main = el('span', 'ops-row-main');
      main.append(el('strong', null, ACTIONS[row.action] || row.action), el('span', 'muted', row.target ? ` · ${row.target}` : ''));
      const side = el('span', 'ops-row-side', row.operator);
      const meta = el('span', 'ops-row-meta', `${when(row.at)}${row.details ? ` · ${row.details}` : ''}`);
      item.append(main, side, meta);
      list.appendChild(item);
    }
    root.appendChild(list);
  };

  /* ========== поддержка: список и переписка ========== */

  function names() {
    return { player: current && current.who ? current.who.name : 'Игрок', admin: 'Оператор', bot: 'Робот поддержки', self: me ? me.name : '' };
  }

  function autosize() {
    ui.input.style.height = 'auto';
    ui.input.style.height = `${Math.min(ui.input.scrollHeight, 180)}px`;
    ui.input.style.overflowY = ui.input.scrollHeight > 180 ? 'auto' : 'hidden';
  }

  function renderList(data) {
    ui.threads.innerHTML = '';
    if (!data.threads.length) {
      ui.threads.appendChild(el('p', 'muted ops-none', filter === 'open' ? 'Открытых обращений нет.' : 'Здесь пока пусто.'));
    }
    for (const thread of data.threads) {
      const item = el('button', 'ops-item');
      item.type = 'button';
      if (thread.unread) item.classList.add('unread');
      if (current && current.id === thread.id) item.classList.add('active');
      if (thread.status === 'closed') item.classList.add('closed');
      if (thread.operator && thread.status === 'open') item.classList.add('waiting');

      const head = el('span', 'ops-item-head');
      head.append(el('span', 'ops-item-who', thread.who.name), el('time', 'ops-item-time', SupportChannel.time(thread.updatedAt)));

      const last = el('span', 'ops-item-last');
      if (thread.last) {
        const prefix = thread.last.author === 'admin' ? 'Оператор: ' : thread.last.author === 'bot' ? 'Робот: ' : '';
        last.textContent = prefix + thread.last.text.replace(/\s+/g, ' ');
      }
      item.append(head, last);
      if (thread.unread) {
        const badge = el('span', 'ops-item-badge', thread.unread > 99 ? '99+' : String(thread.unread));
        badge.setAttribute('aria-label', `новых: ${thread.unread}`);
        item.appendChild(badge);
      }
      // Метка состояния: решено / ведёт робот (оператор не нужен, пока игрок не позовёт).
      const state = thread.status === 'closed' ? 'решено' : (!thread.operator ? 'робот' : '');
      if (state) item.appendChild(el('span', `ops-item-done${state === 'робот' ? ' bot' : ''}`, state));
      item.addEventListener('click', () => openThread(thread));
      ui.threads.appendChild(item);
    }

    const total = data.unreadTotal || 0;
    ui.unread.hidden = total === 0;
    ui.unread.textContent = `Новых: ${total}`;
    document.title = `${total ? `(${total}) ` : ''}Окно оператора — Neon Casino`;
    if (knownUnread != null && total > knownUnread) ping();
    knownUnread = total;
    if (badges.support !== total) {
      badges.support = total;
      renderTabs();
    }
  }

  async function refreshList() {
    clearTimeout(listTimer);
    if (!me || !can('support')) return;
    try {
      renderList(await channel.adminList(filter));
    } catch (error) {
      if (error.status === 403) { failed(error); return; }
    }
    listTimer = setTimeout(refreshList, LIST_POLL);
  }

  function renderStatus() {
    const closed = current.status === 'closed';
    ui.status.textContent = closed ? 'Открыть снова' : 'Решено';
    const state = closed ? ' · решено' : (current.operator ? ' · ждёт оператора' : ' · ведёт робот (ответьте — и робот замолчит)');
    ui.meta.textContent = `${current.who.kind === 'user' ? 'Игрок с аккаунтом' : 'Без аккаунта'}${current.createdAt ? ` · начато ${SupportChannel.time(current.createdAt)}` : ''}${state}`;
  }

  function append(messages) {
    const nearBottom = ui.log.scrollHeight - ui.log.scrollTop - ui.log.clientHeight < 120;
    for (const message of messages) {
      if (message.id <= lastId) continue;
      ui.log.appendChild(SupportChannel.bubble(message, 'admin', names()));
      lastId = message.id;
    }
    if (nearBottom) ui.log.scrollTop = ui.log.scrollHeight;
  }

  async function openThread(thread) {
    current = { id: thread.id, status: thread.status, operator: thread.operator, who: thread.who, createdAt: thread.createdAt };
    lastId = 0;
    ui.log.innerHTML = '';
    ui.pick.hidden = true;
    ui.open.hidden = false;
    document.body.classList.add('ops-reading');
    ui.who.textContent = thread.who.name;
    renderStatus();
    await refreshThread();
    ui.log.scrollTop = ui.log.scrollHeight;
    ui.input.focus({ preventScroll: true });
    refreshList();
  }

  async function refreshThread() {
    clearTimeout(threadTimer);
    if (!current) return;
    const id = current.id;
    try {
      const data = await channel.adminThread(id, lastId);
      if (!current || current.id !== id) return;
      current.status = data.thread.status;
      current.operator = data.thread.operator;
      current.createdAt = data.thread.createdAt;
      renderStatus();
      append(data.messages);
    } catch (error) {
      if (error.status === 403) { failed(error); return; }
    }
    threadTimer = setTimeout(refreshThread, THREAD_POLL);
  }

  function closeThread() {
    current = null;
    clearTimeout(threadTimer);
    ui.open.hidden = true;
    ui.pick.hidden = false;
    document.body.classList.remove('ops-reading');
    refreshList();
  }

  async function reply() {
    if (!current || !ui.input.value.trim() || ui.send.disabled) return;
    ui.send.disabled = true;
    try {
      const data = await channel.adminReply(current.id, ui.input.value);
      append([data.message]);
      ui.input.value = '';
      autosize();
      ui.log.scrollTop = ui.log.scrollHeight;
      refreshList();
    } catch (error) {
      failed(error);
    } finally {
      ui.send.disabled = false;
      ui.input.focus();
    }
  }

  async function toggleStatus() {
    if (!current) return;
    const next = current.status === 'closed' ? 'open' : 'closed';
    ui.status.disabled = true;
    try {
      await channel.adminStatus(current.id, next);
      current.status = next;
      renderStatus();
      await refreshThread();
      refreshList();
      toast(next === 'closed' ? 'Отмечено как решённое' : 'Обращение снова открыто', 'success');
    } catch (error) {
      failed(error);
    } finally {
      ui.status.disabled = false;
    }
  }

  /* ---------- вход ---------- */

  async function enter() {
    me = await api.me();
    ui.whoami.hidden = false;
    ui.whoami.textContent = me.name === me.roleTitle ? me.name : `${me.name} · ${me.roleTitle}`;
    ui.login.hidden = true;
    ui.tabs.hidden = false;
    showTab(location.hash.replace('#', '') || 'support');
    refreshBadges();
    if (can('support')) refreshList();
  }

  function logout(message) {
    sessionStorage.removeItem(TOKEN_KEY);
    if (channel.setAdminToken) channel.setAdminToken('');
    api.setToken('');
    clearTimeout(listTimer);
    clearTimeout(threadTimer);
    clearTimeout(badgeTimer);
    me = null;
    current = null;
    ui.desk.hidden = true;
    ui.pages.hidden = true;
    ui.tabs.hidden = true;
    ui.whoami.hidden = true;
    ui.unread.hidden = true;
    ui.login.hidden = false;
    ui.loginStatus.textContent = message || '';
    ui.token.value = '';
    ui.token.focus();
  }

  async function tryLogin(token) {
    SupportChannel.server.setAdminToken(token);
    AdminApi.server.setToken(token);
    try {
      await AdminApi.server.me();
      sessionStorage.setItem(TOKEN_KEY, token);
      ui.loginStatus.textContent = '';
      return true;
    } catch (error) {
      ui.loginStatus.textContent = error.status === 403 ? 'Неверный ключ' : error.message;
      return false;
    }
  }

  /* ---------- запуск ---------- */

  ui.sound.checked = localStorage.getItem(SOUND_KEY) !== '0';
  ui.sound.addEventListener('change', () => {
    localStorage.setItem(SOUND_KEY, ui.sound.checked ? '1' : '0');
    if (ui.sound.checked) ping();
  });

  document.querySelectorAll('.ops-list .ops-filter-btn').forEach((node) => {
    node.addEventListener('click', () => {
      filter = node.dataset.status;
      document.querySelectorAll('.ops-list .ops-filter-btn').forEach((b) => b.classList.toggle('active', b === node));
      refreshList();
    });
  });

  ui.form.addEventListener('submit', (event) => { event.preventDefault(); reply(); });
  ui.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); reply(); }
  });
  ui.input.addEventListener('input', autosize);
  ui.status.addEventListener('click', toggleStatus);
  ui.back.addEventListener('click', closeThread);
  ui.logout.addEventListener('click', () => logout('Вы вышли'));
  ui.demoReset.addEventListener('click', () => {
    SupportChannel.local.reset();
    closeThread();
    toast('Демо-переписка очищена', 'success');
  });
  ui.demoAll.addEventListener('click', () => {
    if (!confirm('Вернуть примеры и стартовую кассу демо?')) return;
    AdminApi.local.reset();
    view.player = null;
    view.newKey = null;
    toast('Демо начато заново', 'success');
    refreshBadges();
    renderPage();
  });
  ui.loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const token = ui.token.value.trim();
    if (!token) return;
    if (await tryLogin(token)) {
      try { await enter(); } catch (error) { failed(error); }
    }
  });
  window.addEventListener('hashchange', () => {
    const wanted = location.hash.replace('#', '');
    if (me && wanted && wanted !== tab) showTab(wanted);
  });

  window.addEventListener('storage', (event) => {
    if (channel.kind !== 'local') return;
    if (event.key === SupportChannel.LOCAL_KEY) {
      refreshList();
      if (current) refreshThread();
    }
  });

  (async () => {
    let server = false;
    try {
      const response = await fetch('/api/health', { cache: 'no-store' });
      const data = await response.json();
      server = !!(response.ok && data && data.ok);
    } catch (error) { server = false; }

    if (server) {
      channel = SupportChannel.server;
      api = AdminApi.server;
      ui.mode.textContent = 'Сервер';
      ui.mode.className = 'mode-badge real';
      ui.logout.hidden = false;
      const saved = sessionStorage.getItem(TOKEN_KEY);
      if (saved && await tryLogin(saved)) {
        try { await enter(); } catch (error) { logout(error.message); }
      } else {
        ui.login.hidden = false;
        ui.token.focus();
      }
    } else {
      channel = SupportChannel.local;
      api = AdminApi.local;
      ui.demo.hidden = false;
      await enter();
    }
  })();
})();
