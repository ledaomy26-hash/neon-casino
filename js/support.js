'use strict';

/*
  Поддержка (23.12.2026): окно чата игрока и общий канал для окна оператора (admin.html).

  Два канала с одинаковым интерфейсом:
    server — переписка идёт через бэкенд (/api/support), отвечает живой оператор;
    local  — демо без сервера: переписка лежит в localStorage этого браузера, а окно
             оператора, открытое в соседней вкладке, видит её сразу. Так чат проверяется
             на витрине, и ничего не подделывается: ответы пишет человек, а не скрипт.

  Сообщение: { id, author: 'player' | 'admin' | 'system' | 'bot', text, at }.
  Робот поддержки (js/support-bot.js) отвечает на частые вопросы; не узнал вопрос или
  тема требует человека — обращение «ждёт оператора», и робот в нём молчит до «Решено».
*/

const SupportChannel = (() => {
  const LOCAL_KEY = 'casino.support.demo.v1';
  const GUEST_KEY = 'casino.support.guest.v1';
  const MAX_TEXT = 2000;
  const LOCAL_THREAD = 1;

  function clean(text) {
    const value = String(text == null ? '' : text).replace(/\r\n?/g, '\n').trim();
    if (!value) throw new Error('Пустое сообщение');
    if (value.length > MAX_TEXT) throw new Error(`Сообщение длиннее ${MAX_TEXT} знаков`);
    return value;
  }

  /* ---------- локальный канал (демо, без сервера) ---------- */

  function readLocal() {
    try {
      const raw = localStorage.getItem(LOCAL_KEY);
      if (raw) return JSON.parse(raw);
    } catch (error) { /* битая запись — начинаем заново */ }
    return { seq: 0, threads: {} };
  }

  function writeLocal(data) {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(data)); } catch (error) { /* приватный режим */ }
  }

  function localPush(data, thread, author, text) {
    data.seq += 1;
    const message = { id: data.seq, author, text, at: Date.now() };
    thread.messages.push(message);
    thread.updatedAt = message.at;
    return message;
  }

  function info(thread) {
    return { id: thread.id, status: thread.status, operator: !!thread.needsOperator };
  }

  function after(list, id) {
    const since = Number(id) || 0;
    return (since ? list.filter((item) => item.id > since) : list.slice(-200)).map((item) => Object.assign({}, item));
  }

  const local = {
    kind: 'local',

    playerFetch(afterId) {
      const thread = readLocal().threads[LOCAL_THREAD];
      if (!thread) return Promise.resolve({ thread: null, messages: [], unread: 0 });
      const unread = thread.messages.filter((m) => m.author !== 'player' && m.id > thread.playerSeenId).length;
      return Promise.resolve({ thread: info(thread), messages: after(thread.messages, afterId), unread });
    },

    playerSend(text) {
      const body = clean(text);
      const data = readLocal();
      let thread = data.threads[LOCAL_THREAD];
      if (!thread) {
        thread = { id: LOCAL_THREAD, status: 'open', createdAt: Date.now(), updatedAt: Date.now(), adminSeenId: 0, playerSeenId: 0, messages: [] };
        data.threads[LOCAL_THREAD] = thread;
      }
      const message = localPush(data, thread, 'player', body);
      thread.status = 'open';
      thread.playerSeenId = message.id;
      // Робот отвечает, только пока разговор не передан оператору (как на сервере).
      const replies = [];
      const bot = typeof SUPPORT_BOT !== 'undefined' ? SUPPORT_BOT : null;
      if (!thread.needsOperator && bot) {
        const reply = bot.answer(body, { mode: 'local' });
        const botMessage = localPush(data, thread, 'bot', reply.text);
        replies.push(botMessage);
        thread.playerSeenId = botMessage.id;
        if (reply.escalate) thread.needsOperator = true;
      }
      writeLocal(data);
      return Promise.resolve({ thread: info(thread), message, replies });
    },

    playerSeen(lastId) {
      const data = readLocal();
      const thread = data.threads[LOCAL_THREAD];
      if (thread) {
        thread.playerSeenId = Math.max(thread.playerSeenId, Number(lastId) || 0);
        writeLocal(data);
      }
      return Promise.resolve({ ok: true });
    },

    adminList(status) {
      const data = readLocal();
      let unreadTotal = 0;
      const threads = Object.values(data.threads)
        .filter((thread) => status === 'all' || !status || thread.status === status)
        .sort((a, b) => (Number(!!b.needsOperator && b.status === 'open') - Number(!!a.needsOperator && a.status === 'open'))
          || b.updatedAt - a.updatedAt)
        .map((thread) => {
          // Новым для оператора считается только то, что ждёт его, а не то, на что ответил робот.
          const unread = thread.needsOperator
            ? thread.messages.filter((m) => m.author === 'player' && m.id > thread.adminSeenId).length
            : 0;
          unreadTotal += unread;
          const last = thread.messages[thread.messages.length - 1] || null;
          return {
            id: thread.id,
            who: { kind: 'guest', name: 'Гость (этот браузер)' },
            status: thread.status,
            operator: !!thread.needsOperator,
            updatedAt: thread.updatedAt,
            createdAt: thread.createdAt,
            unread,
            last,
          };
        });
      return Promise.resolve({ threads, unreadTotal });
    },

    adminThread(id, afterId) {
      const data = readLocal();
      const thread = data.threads[id];
      if (!thread) return Promise.reject(new Error('Обращение не найдено'));
      const messages = after(thread.messages, afterId);
      if (messages.length) {
        thread.adminSeenId = Math.max(thread.adminSeenId, messages[messages.length - 1].id);
        writeLocal(data);
      }
      return Promise.resolve({
        thread: Object.assign(info(thread), { who: { kind: 'guest', name: 'Гость (этот браузер)' }, createdAt: thread.createdAt, updatedAt: thread.updatedAt }),
        messages,
      });
    },

    adminReply(id, text) {
      const body = clean(text);
      const data = readLocal();
      const thread = data.threads[id];
      if (!thread) return Promise.reject(new Error('Обращение не найдено'));
      const message = localPush(data, thread, 'admin', body);
      thread.adminSeenId = message.id;
      thread.needsOperator = true; // оператор вступил — робот замолкает
      writeLocal(data);
      return Promise.resolve({ message });
    },

    adminStatus(id, status) {
      const data = readLocal();
      const thread = data.threads[id];
      if (!thread) return Promise.reject(new Error('Обращение не найдено'));
      if (thread.status !== status) {
        thread.status = status;
        thread.needsOperator = status !== 'closed'; // «Решено» возвращает разговор роботу
        const note = status === 'closed'
          ? 'Оператор отметил вопрос решённым. Если что-то ещё — просто напишите сюда.'
          : 'Оператор снова открыл обращение.';
        const message = localPush(data, thread, 'system', note);
        thread.adminSeenId = message.id;
        writeLocal(data);
      }
      return Promise.resolve({ thread: info(thread) });
    },

    reset() {
      try { localStorage.removeItem(LOCAL_KEY); } catch (error) { /* ничего */ }
    },
  };

  /* ---------- серверный канал ---------- */

  function guestKey() {
    try {
      let key = localStorage.getItem(GUEST_KEY);
      if (!key || !/^[a-f0-9]{32}$/.test(key)) {
        const bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);
        key = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
        localStorage.setItem(GUEST_KEY, key);
      }
      return key;
    } catch (error) {
      return null;
    }
  }

  async function request(path, options, headers) {
    const response = await fetch(`/api${path}`, Object.assign({}, options, {
      headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
    }));
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || `Ошибка сервера (${response.status})`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function playerHeaders() {
    const headers = {};
    const session = window.Engine && Engine.session;
    if (session && session.token) headers.Authorization = `Bearer ${session.token}`;
    const key = guestKey();
    if (key) headers['X-Support-Guest'] = key;
    return headers;
  }

  let adminToken = '';

  function adminHeaders() {
    return { 'X-Admin-Token': adminToken };
  }

  const server = {
    kind: 'server',
    playerFetch: (afterId) => request(`/support${afterId ? `?after=${Number(afterId)}` : ''}`, {}, playerHeaders()),
    playerSend: (text) => request('/support', { method: 'POST', body: JSON.stringify({ text: clean(text) }) }, playerHeaders()),
    playerSeen: (lastId) => request('/support/seen', { method: 'POST', body: JSON.stringify({ lastId }) }, playerHeaders()),

    setAdminToken(token) { adminToken = String(token || ''); },
    adminList: (status) => request(`/admin/support?status=${encodeURIComponent(status || 'all')}`, {}, adminHeaders()),
    adminThread: (id, afterId) => request(`/admin/support/${Number(id)}${afterId ? `?after=${Number(afterId)}` : ''}`, {}, adminHeaders()),
    adminReply: (id, text) => request(`/admin/support/${Number(id)}/reply`, { method: 'POST', body: JSON.stringify({ text: clean(text) }) }, adminHeaders()),
    adminStatus: (id, status) => request(`/admin/support/${Number(id)}/status`, { method: 'POST', body: JSON.stringify({ status }) }, adminHeaders()),
  };

  /* ---------- общее: вид сообщения ---------- */

  function time(at) {
    const date = new Date(at);
    const clock = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const today = new Date();
    if (date.toDateString() === today.toDateString()) return clock;
    return `${date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })}, ${clock}`;
  }

  /**
   * Пузырь сообщения. side — чья это сторона экрана: 'player' (окно игрока)
   * или 'admin' (окно оператора). Своё сообщение — справа.
   */
  function bubble(message, side, names) {
    const node = document.createElement('div');
    if (message.author === 'system') {
      node.className = 'chat-msg system';
      node.textContent = message.text;
      return node;
    }
    const mine = message.author === side;
    node.className = `chat-msg ${mine ? 'mine' : 'theirs'} from-${message.author}`;
    node.dataset.id = message.id;

    const who = document.createElement('span');
    who.className = 'chat-who';
    who.textContent = mine ? 'Вы' : (names && names[message.author]) || message.author;
    // Окно оператора: ответ другого оператора подписан его именем, свой — «Вы».
    if (mine && message.operator && names && names.self && message.operator !== names.self) who.textContent = message.operator;

    const text = document.createElement('p');
    text.className = 'chat-text';
    text.textContent = message.text;

    const stamp = document.createElement('time');
    stamp.className = 'chat-time';
    stamp.dateTime = new Date(message.at).toISOString();
    stamp.textContent = time(message.at);

    node.append(who, text, stamp);
    return node;
  }

  return { local, server, bubble, time, MAX_TEXT, LOCAL_KEY };
})();

if (typeof window !== 'undefined') window.SupportChannel = SupportChannel;

/* ========== окно поддержки игрока ========== */

const Support = (() => {
  const NAMES = { admin: 'Оператор', bot: 'Робот поддержки', player: 'Игрок' };
  const CALL_TEXT = 'Позовите, пожалуйста, оператора';
  const POLL_OPEN = 4000;
  const POLL_IDLE = 20000;

  let channel = SupportChannel.local;
  let started = false;
  let isOpen = false;
  let lastId = 0;
  let thread = null;
  let unread = 0;
  let timer = null;
  let busy = false;
  let refs = null;

  /* ---------- разметка ---------- */

  function build() {
    if (refs) return refs;
    const root = document.createElement('aside');
    root.className = 'support';
    root.id = 'supportPanel';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'false');
    root.setAttribute('aria-labelledby', 'supportTitle');
    root.setAttribute('aria-hidden', 'true');
    root.inert = true;

    root.innerHTML = `
      <header class="support-head">
        <div class="support-head-text">
          <h2 id="supportTitle">Поддержка</h2>
          <p class="support-sub">Сначала отвечает робот, на сложное — оператор. Окно можно закрыть и играть дальше:
            значок загорится, когда ответят.</p>
          <button class="support-call" type="button">Позвать оператора</button>
        </div>
        <button class="modal-close support-close" type="button" aria-label="Закрыть поддержку">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </button>
      </header>
      <div class="support-note" hidden></div>
      <div class="support-log" aria-live="polite" aria-relevant="additions"></div>
      <form class="support-form" novalidate>
        <label class="visually-hidden" for="supportInput">Сообщение в поддержку</label>
        <textarea id="supportInput" class="support-input" rows="1" maxlength="${SupportChannel.MAX_TEXT}"
          placeholder="Напишите сообщение…"></textarea>
        <button class="btn primary support-send" type="submit" aria-label="Отправить">
          <svg class="icon" aria-hidden="true"><use href="#i-send"/></svg>
        </button>
        <span class="support-count" aria-live="polite"></span>
        <p class="support-error" role="alert" hidden></p>
      </form>`;

    document.body.appendChild(root);

    refs = {
      root,
      note: root.querySelector('.support-note'),
      log: root.querySelector('.support-log'),
      form: root.querySelector('.support-form'),
      input: root.querySelector('.support-input'),
      send: root.querySelector('.support-send'),
      count: root.querySelector('.support-count'),
      error: root.querySelector('.support-error'),
    };

    root.querySelector('.support-close').addEventListener('click', close);
    root.querySelector('.support-call').addEventListener('click', () => send(CALL_TEXT));
    refs.form.addEventListener('submit', (event) => { event.preventDefault(); send(); });
    refs.input.addEventListener('keydown', (event) => {
      // На компьютере Enter отправляет, Shift+Enter — новая строка. На телефоне Enter — новая строка.
      const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      if (event.key === 'Enter' && !event.shiftKey && !touch && !event.isComposing) {
        event.preventDefault();
        send();
      }
    });
    refs.input.addEventListener('input', () => { autosize(); showError(''); });
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.stopPropagation(); close(); }
    });

    renderNote();
    renderEmpty();
    return refs;
  }

  function renderNote() {
    if (!refs) return;
    const note = refs.note;
    if (channel.kind === 'local') {
      note.hidden = false;
      note.innerHTML = '';
      const strong = document.createElement('strong');
      strong.textContent = 'Демо-версия. ';
      const text = document.createTextNode('Сервер поддержки не подключён: сообщения остаются в этом браузере. ' +
        'Ответить на них можно из окна оператора в соседней вкладке — ');
      const link = document.createElement('a');
      link.href = 'admin.html';
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'открыть окно оператора';
      note.append(strong, text, link, document.createTextNode('.'));
    } else {
      note.hidden = true;
    }
  }

  function renderEmpty() {
    if (!refs || refs.log.childElementCount) return;
    const empty = document.createElement('div');
    empty.className = 'support-empty';
    empty.innerHTML = `
      <svg class="support-empty-mark" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-chat"/></svg>
      <p><strong>Чем помочь?</strong></p>
      <p>Выберите вопрос или напишите свой. Робот ответит сразу, а если не знает ответа — позовёт оператора.</p>
      <div class="support-quick"></div>`;
    const quick = empty.querySelector('.support-quick');
    const list = typeof SUPPORT_BOT !== 'undefined' ? SUPPORT_BOT.QUICK : [];
    for (const item of list) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'support-chip';
      chip.textContent = item.label;
      chip.addEventListener('click', () => send(item.text));
      quick.appendChild(chip);
    }
    refs.log.appendChild(empty);
  }

  /* Ошибка остаётся в окне, пока игрок не начнёт печатать: всплывашка исчезла бы раньше, чем её прочтут. */
  function showError(text) {
    if (!refs) return;
    refs.error.textContent = text;
    refs.error.hidden = !text;
  }

  /* «Позвать оператора» не нужна, когда разговор уже у оператора. */
  function renderCall() {
    if (!refs) return;
    const button = refs.root.querySelector('.support-call');
    const waiting = !!(thread && thread.operator && thread.status === 'open');
    button.disabled = waiting;
    button.textContent = waiting ? 'Оператор подключён — ответит здесь' : 'Позвать оператора';
  }

  function autosize() {
    const input = refs.input;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
    input.style.overflowY = input.scrollHeight > 140 ? 'auto' : 'hidden';
    const left = SupportChannel.MAX_TEXT - input.value.length;
    refs.count.textContent = left < 200 ? `осталось ${left}` : '';
  }

  /* ---------- значки на кнопках ---------- */

  function launchers() {
    return Array.from(document.querySelectorAll('[data-support-launcher]'));
  }

  function renderBadges() {
    for (const button of launchers()) {
      let badge = button.querySelector('.support-badge');
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'support-badge';
        badge.setAttribute('aria-hidden', 'true');
        button.appendChild(badge);
      }
      badge.textContent = unread > 9 ? '9+' : String(unread);
      badge.hidden = unread === 0;
      button.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      const base = button.dataset.supportLabel || 'Поддержка';
      button.setAttribute('aria-label', unread ? `${base}: новых ответов ${unread}` : base);
    }
  }

  /* ---------- переписка ---------- */

  function append(messages) {
    if (!messages.length) return;
    const empty = refs.log.querySelector('.support-empty');
    if (empty) empty.remove();
    const nearBottom = refs.log.scrollHeight - refs.log.scrollTop - refs.log.clientHeight < 80;
    for (const message of messages) {
      if (message.id <= lastId) continue;
      if (refs.log.querySelector(`[data-id="${message.id}"]`)) continue;
      refs.log.appendChild(SupportChannel.bubble(message, 'player', NAMES));
      lastId = Math.max(lastId, message.id);
    }
    if (nearBottom || isOpen) refs.log.scrollTop = refs.log.scrollHeight;
  }

  let again = false;
  let holdUntil = 0; // id ответа робота, который сейчас «печатается»

  async function refresh() {
    if (busy) { again = true; return; }
    busy = true;
    try {
      build();
      const data = await channel.playerFetch(lastId);
      thread = data.thread;
      append((data.messages || []).filter((m) => !holdUntil || m.id < holdUntil));
      renderCall();
      unread = data.unread || 0;
      if (isOpen && !document.hidden && unread > 0) {
        await channel.playerSeen(lastId);
        unread = 0;
      }
      renderBadges();
    } catch (error) {
      // Сеть пропала — попробуем на следующем круге, игрока не дёргаем.
    } finally {
      busy = false;
      if (again) { again = false; refresh(); } else schedule();
    }
  }

  function schedule() {
    clearTimeout(timer);
    // Локальный канал обновляется событием storage; опрос — только страховка.
    const delay = isOpen ? POLL_OPEN : (thread ? POLL_IDLE : POLL_IDLE * 3);
    timer = setTimeout(refresh, delay);
  }

  /* Робот «печатает» мгновенный ответ полсекунды — иначе он выскакивает раньше, чем читается вопрос. */
  function typing(on) {
    let dots = refs.log.querySelector('.chat-typing');
    if (on && !dots) {
      dots = document.createElement('div');
      dots.className = 'chat-typing';
      dots.setAttribute('aria-label', 'Робот печатает');
      dots.innerHTML = '<span></span><span></span><span></span>';
      refs.log.appendChild(dots);
      refs.log.scrollTop = refs.log.scrollHeight;
    } else if (!on && dots) {
      dots.remove();
    }
  }

  async function send(preset) {
    const fromInput = typeof preset !== 'string';
    const text = fromInput ? refs.input.value : preset;
    if (!text.trim() || refs.send.disabled) return;
    refs.send.disabled = true;
    try {
      const data = await channel.playerSend(text);
      thread = data.thread;
      append([data.message]);
      if (fromInput) {
        refs.input.value = '';
        autosize();
      }
      refs.log.scrollTop = refs.log.scrollHeight;
      showError('');
      const replies = data.replies || [];
      if (replies.length) {
        // Пока робот «печатает», опрос не должен вставить его ответ раньше времени.
        const hold = replies[replies.length - 1].id;
        holdUntil = hold;
        typing(true);
        const fast = window.Store && Store.state && Store.state.settings && Store.state.settings.fastMode;
        await new Promise((resolve) => setTimeout(resolve, fast ? 150 : 650));
        typing(false);
        holdUntil = 0;
        append(replies);
        refs.log.scrollTop = refs.log.scrollHeight;
      }
      renderCall();
    } catch (error) {
      showError(error.message || 'Не отправилось. Проверьте интернет и попробуйте ещё раз');
    } finally {
      refs.send.disabled = false;
      refs.input.focus();
    }
  }

  /* ---------- открыть / закрыть ---------- */

  function open() {
    build();
    isOpen = true;
    refs.root.inert = false;
    refs.root.setAttribute('aria-hidden', 'false');
    refs.root.classList.add('open');
    document.body.classList.add('support-open');
    renderBadges();
    refs.log.scrollTop = refs.log.scrollHeight;
    setTimeout(() => refs.input.focus({ preventScroll: true }), 60);
    refresh();
  }

  function close() {
    if (!refs || !isOpen) return;
    isOpen = false;
    refs.root.classList.remove('open');
    refs.root.setAttribute('aria-hidden', 'true');
    refs.root.inert = true;
    document.body.classList.remove('support-open');
    renderBadges();
    schedule();
    const back = launchers().find((button) => button.offsetParent !== null);
    if (back) back.focus({ preventScroll: true });
  }

  function toggle() {
    if (isOpen) close();
    else open();
  }

  /* ---------- запуск ---------- */

  /** Вызывает оболочка после выбора режима: server — чат через бэкенд, иначе демо-канал. */
  function start(mode) {
    channel = mode === 'server' ? SupportChannel.server : SupportChannel.local;
    if (!started) {
      started = true;
      document.addEventListener('click', (event) => {
        const button = event.target.closest('[data-support-launcher]');
        if (button) { event.preventDefault(); toggle(); }
      });
      window.addEventListener('storage', (event) => {
        if (channel.kind === 'local' && event.key === SupportChannel.LOCAL_KEY) refresh();
      });
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refresh();
      });
    }
    build();
    renderNote();
    refresh();
  }

  /** Игрок вошёл или вышел — у него другое обращение, переписку грузим заново. */
  function identityChanged() {
    if (!refs) return;
    lastId = 0;
    thread = null;
    unread = 0;
    refs.log.innerHTML = '';
    renderEmpty();
    renderCall();
    refresh();
  }

  return {
    start, open, close, toggle, identityChanged,
    get isOpen() { return isOpen; },
    get unread() { return unread; },
  };
})();

if (typeof window !== 'undefined') window.Support = Support;
