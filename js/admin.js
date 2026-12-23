'use strict';

/*
  Окно оператора (23.12.2026): список обращений игроков, переписка, ответ, «Решено».

  С сервером — вход по ключу ADMIN_TOKEN, ключ живёт в sessionStorage этой вкладки.
  Без сервера — демо-канал из localStorage: переписка этого браузера.
*/

(function () {
  const TOKEN_KEY = 'casino.ops.token';
  const SOUND_KEY = 'casino.ops.sound';
  const LIST_POLL = 4000;
  const THREAD_POLL = 3000;

  const $ = (id) => document.getElementById(id);
  const ui = {
    mode: $('opsMode'),
    unread: $('opsUnread'),
    sound: $('opsSound'),
    logout: $('opsLogout'),
    login: $('opsLogin'),
    loginForm: $('opsLoginForm'),
    token: $('opsToken'),
    loginStatus: $('opsLoginStatus'),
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

  let channel = SupportChannel.local;
  let filter = 'open';
  let current = null;     // { id, status, who }
  let lastId = 0;
  let listTimer = null;
  let threadTimer = null;
  let knownUnread = null; // для звука: сколько непрочитанных было в прошлый раз

  /* ---------- мелочи ---------- */

  let toastHost = null;
  function toast(message, kind) {
    if (!toastHost) {
      toastHost = document.createElement('div');
      toastHost.className = 'toast-host';
      toastHost.setAttribute('role', 'status');
      document.body.appendChild(toastHost);
    }
    const item = document.createElement('div');
    item.className = `toast ${kind || ''}`.trim();
    item.textContent = message;
    toastHost.appendChild(item);
    setTimeout(() => item.classList.add('leaving'), 2600);
    setTimeout(() => item.remove(), 3100);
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

  function names() {
    return { player: current && current.who ? current.who.name : 'Игрок', admin: 'Оператор', bot: 'Робот поддержки' };
  }

  function autosize() {
    ui.input.style.height = 'auto';
    ui.input.style.height = `${Math.min(ui.input.scrollHeight, 180)}px`;
    ui.input.style.overflowY = ui.input.scrollHeight > 180 ? 'auto' : 'hidden';
  }

  /* ---------- список обращений ---------- */

  function renderList(data) {
    ui.threads.innerHTML = '';
    if (!data.threads.length) {
      const empty = document.createElement('p');
      empty.className = 'muted ops-none';
      empty.textContent = filter === 'open' ? 'Открытых обращений нет.' : 'Здесь пока пусто.';
      ui.threads.appendChild(empty);
    }
    for (const thread of data.threads) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'ops-item';
      if (thread.unread) item.classList.add('unread');
      if (current && current.id === thread.id) item.classList.add('active');
      if (thread.status === 'closed') item.classList.add('closed');
      if (thread.operator && thread.status === 'open') item.classList.add('waiting');

      const head = document.createElement('span');
      head.className = 'ops-item-head';
      const who = document.createElement('span');
      who.className = 'ops-item-who';
      who.textContent = thread.who.name;
      const at = document.createElement('time');
      at.className = 'ops-item-time';
      at.textContent = SupportChannel.time(thread.updatedAt);
      head.append(who, at);

      const last = document.createElement('span');
      last.className = 'ops-item-last';
      if (thread.last) {
        const prefix = thread.last.author === 'admin' ? 'Вы: ' : thread.last.author === 'bot' ? 'Робот: ' : '';
        last.textContent = prefix + thread.last.text.replace(/\s+/g, ' ');
      }

      item.append(head, last);
      if (thread.unread) {
        const badge = document.createElement('span');
        badge.className = 'ops-item-badge';
        badge.textContent = thread.unread > 99 ? '99+' : String(thread.unread);
        badge.setAttribute('aria-label', `новых: ${thread.unread}`);
        item.appendChild(badge);
      }
      // Метка состояния: решено / ведёт робот (оператор не нужен, пока игрок не позовёт).
      const state = thread.status === 'closed' ? 'решено' : (!thread.operator ? 'робот' : '');
      if (state) {
        const done = document.createElement('span');
        done.className = `ops-item-done${state === 'робот' ? ' bot' : ''}`;
        done.textContent = state;
        item.appendChild(done);
      }
      item.addEventListener('click', () => openThread(thread));
      ui.threads.appendChild(item);
    }

    const total = data.unreadTotal || 0;
    ui.unread.hidden = total === 0;
    ui.unread.textContent = `Новых: ${total}`;
    document.title = `${total ? `(${total}) ` : ''}Окно оператора — Neon Casino`;
    if (knownUnread != null && total > knownUnread) ping();
    knownUnread = total;
  }

  async function refreshList() {
    clearTimeout(listTimer);
    try {
      renderList(await channel.adminList(filter));
    } catch (error) {
      if (error.status === 403) { logout('Ключ больше не подходит — войдите снова'); return; }
    }
    listTimer = setTimeout(refreshList, LIST_POLL);
  }

  /* ---------- открытое обращение ---------- */

  function renderStatus() {
    const closed = current.status === 'closed';
    ui.status.textContent = closed ? 'Открыть снова' : 'Решено';
    const state = closed ? ' · решено' : (current.operator ? ' · ждёт оператора' : ' · ведёт робот (ответьте — и робот замолчит)');
    ui.meta.textContent = `${current.who.kind === 'user' ? 'Игрок с аккаунтом' : 'Без аккаунта'} · начато ${SupportChannel.time(current.createdAt)}${state}`;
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
      if (error.status === 403) { logout('Ключ больше не подходит — войдите снова'); return; }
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
      toast(error.message, 'error');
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
      toast(error.message, 'error');
    } finally {
      ui.status.disabled = false;
    }
  }

  /* ---------- вход ---------- */

  function showDesk() {
    ui.login.hidden = true;
    ui.desk.hidden = false;
    refreshList();
  }

  function logout(message) {
    sessionStorage.removeItem(TOKEN_KEY);
    channel.setAdminToken && channel.setAdminToken('');
    clearTimeout(listTimer);
    clearTimeout(threadTimer);
    current = null;
    ui.desk.hidden = true;
    ui.login.hidden = false;
    ui.loginStatus.textContent = message || '';
    ui.token.value = '';
    ui.token.focus();
  }

  async function tryLogin(token) {
    SupportChannel.server.setAdminToken(token);
    try {
      await SupportChannel.server.adminList('open');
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

  document.querySelectorAll('.ops-filter-btn').forEach((button) => {
    button.addEventListener('click', () => {
      filter = button.dataset.status;
      document.querySelectorAll('.ops-filter-btn').forEach((b) => b.classList.toggle('active', b === button));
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
  ui.loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const token = ui.token.value.trim();
    if (!token) return;
    if (await tryLogin(token)) showDesk();
  });

  window.addEventListener('storage', (event) => {
    if (channel.kind !== 'local' || event.key !== SupportChannel.LOCAL_KEY) return;
    refreshList();
    if (current) refreshThread();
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
      ui.mode.textContent = 'Сервер';
      ui.mode.className = 'mode-badge real';
      ui.logout.hidden = false;
      const saved = sessionStorage.getItem(TOKEN_KEY);
      if (saved && await tryLogin(saved)) showDesk();
      else { ui.login.hidden = false; ui.token.focus(); }
    } else {
      channel = SupportChannel.local;
      ui.demo.hidden = false;
      showDesk();
    }
  })();
})();
