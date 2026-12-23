'use strict';

/*
  Кошелёк, одинаковый для обоих режимов.

  local  — деньги виртуальные, всё считает Store;
  server — деньги настоящие, единственный источник правды — бэкенд, здесь только
           кэш баланса и локальная лента истории для интерфейса.
*/

const Wallet = (() => {
  const listeners = new Set();
  let history = [];

  function emit() {
    for (const listener of listeners) listener(snapshot());
  }

  function snapshot() {
    return {
      balance: balanceOf(),
      currency: Engine.mode === 'server' ? '₽' : 'фишек',
      real: Engine.mode === 'server',
      history: Engine.mode === 'server' ? history : Store.state.history,
    };
  }

  function balanceOf() {
    if (Engine.mode === 'server') {
      return Engine.session ? Engine.session.user.balance : 0;
    }
    return Store.balance;
  }

  function subscribe(listener) {
    listeners.add(listener);
    listener(snapshot());
    return () => listeners.delete(listener);
  }

  /** Проверка и (в локальном режиме) списание ставки. */
  function bet(amount, game) {
    const value = Math.round(amount);
    if (!(value > 0) || value > balanceOf()) return false;
    // Пауза и лимит проигрыша, которые игрок поставил себе сам (демо-режим).
    if (Engine.mode !== 'server' && typeof Club !== 'undefined' && Club.blockReason()) return false;
    if (Engine.mode === 'server') return true; // спишет бэкенд в том же запросе
    const ok = Store.placeBet(value, game);
    if (ok) emit();
    return ok;
  }

  /** Итог раунда. На сервере баланс уже пришёл в ответе — сюда только для истории. */
  function settle(win, game, meta) {
    if (Engine.mode === 'server') {
      history.unshift({ game, win: Math.round(win), bet: (meta && meta.bet) || 0, label: (meta && meta.label) || '', at: Date.now() });
      if (history.length > 60) history.length = 60;
      emit();
      return win;
    }
    const result = Store.settle(win, game, meta);
    emit();
    return result;
  }

  /** Довзнос внутри раунда (удвоение, разделение). */
  function adjust(delta, game) {
    if (Engine.mode === 'server') return true;
    const ok = Store.adjust(delta, game);
    if (ok) emit();
    return ok;
  }

  async function refresh() {
    if (Engine.mode !== 'server' || !Engine.session) { emit(); return; }
    try {
      const data = await Engine.api('/me');
      Engine.session.user = data.user;
      history = data.history || history;
    } catch (error) {
      /* сеть моргнула — покажем последний известный баланс */
    }
    emit();
  }

  if (typeof Store !== 'undefined') Store.subscribe(() => { if (Engine.mode !== 'server') emit(); });

  /** Текст отказа: пауза или лимит, если они действуют, иначе — fallback. */
  function refusal(fallback) {
    const reason = Engine.mode !== 'server' && typeof Club !== 'undefined' ? Club.blockReason() : null;
    return reason || fallback;
  }

  return { subscribe, bet, settle, adjust, refresh, emit, snapshot, refusal, get balance() { return balanceOf(); } };
})();

if (typeof window !== 'undefined') window.Wallet = Wallet;
