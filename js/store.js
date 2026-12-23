'use strict';

/*
  Кошелёк и статистика игрока.

  Хранится в localStorage — этого достаточно для витрины и социального режима.
  Все изменения баланса проходят через placeBet/settle, поэтому при переезде на
  сервер достаточно подменить реализацию этих двух методов на вызовы API.
*/

const Store = (() => {
  const KEY = 'casino.state.v1';
  const START_BALANCE = 10000;
  const DAILY_BONUS = 2500;
  const DAY_MS = 24 * 60 * 60 * 1000;

  const listeners = new Set();

  const defaults = () => ({
    balance: START_BALANCE,
    totalBet: 0,
    totalWin: 0,
    rounds: 0,
    biggestWin: 0,
    lastBonusAt: 0,
    history: [],
    perGame: {},
    settings: { sound: true, fastMode: false, clientSeed: '' },
    // Клуб (с 23.12.2026): уровни, кэшбэк, задания дня, колесо, ответственная игра.
    // Всё в демо-фишках и без денежной ценности.
    club: {
      levelRewarded: 0,      // за какой уровень уже выдан подарок
      cashbackBet: 0,        // оборот и выплаты на момент последнего кэшбэка
      cashbackWin: 0,
      tasksDay: '',          // день, к которому относятся задания (ГГГГ-ММ-ДД)
      tasks: {},             // id → { progress, done, claimed }
      pauseUntil: 0,         // пауза в игре до этого времени
      remindMinutes: 0,      // напоминание о времени игры, минут (0 — выкл.)
      lossLimit: 0,          // лимит проигрыша за сессию, фишек (0 — выкл.)
    },
  });

  let state = load();

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return defaults();
      const parsed = JSON.parse(raw);
      return Object.assign(defaults(), parsed, {
        settings: Object.assign(defaults().settings, parsed.settings || {}),
        club: Object.assign(defaults().club, parsed.club || {}),
      });
    } catch (error) {
      return defaults();
    }
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (error) {
      /* приватный режим браузера — играем без сохранения */
    }
  }

  function emit() {
    save();
    for (const listener of listeners) listener(state);
  }

  function subscribe(listener) {
    listeners.add(listener);
    listener(state);
    return () => listeners.delete(listener);
  }

  /** Снять ставку. Возвращает false, если денег не хватает. */
  function placeBet(amount, game) {
    const bet = Math.round(amount);
    if (!(bet > 0) || bet > state.balance) return false;
    state.balance -= bet;
    state.totalBet += bet;
    state.rounds += 1;
    const stats = gameStats(game);
    stats.bet += bet;
    stats.rounds += 1;
    emit();
    return true;
  }

  /** Начислить выигрыш раунда (0 — проигрыш, ставка уже списана). */
  function settle(amount, game, meta) {
    const win = Math.max(0, Math.round(amount));
    if (win > 0) {
      state.balance += win;
      state.totalWin += win;
      if (win > state.biggestWin) state.biggestWin = win;
      gameStats(game).win += win;
    }
    state.history.unshift({
      game,
      win,
      bet: meta && meta.bet ? Math.round(meta.bet) : 0,
      label: (meta && meta.label) || '',
      at: Date.now(),
    });
    if (state.history.length > 60) state.history.length = 60;
    emit();
    return win;
  }

  /** Мгновенное изменение баланса внутри раунда (например, double в блэкджеке). */
  function adjust(delta, game) {
    const value = Math.round(delta);
    if (value < 0 && state.balance + value < 0) return false;
    state.balance += value;
    if (value < 0) {
      state.totalBet += -value;
      gameStats(game).bet += -value;
    }
    emit();
    return true;
  }

  function gameStats(game) {
    const key = game || 'other';
    if (!state.perGame[key]) state.perGame[key] = { bet: 0, win: 0, rounds: 0 };
    return state.perGame[key];
  }

  function bonusAvailableIn() {
    const passed = Date.now() - (state.lastBonusAt || 0);
    return Math.max(0, DAY_MS - passed);
  }

  function claimBonus() {
    if (bonusAvailableIn() > 0) return 0;
    state.lastBonusAt = Date.now();
    state.balance += DAILY_BONUS;
    emit();
    return DAILY_BONUS;
  }

  /** Пополнение из магазина фишек. В боевом режиме вызывается после оплаты. */
  function credit(amount, reason, label) {
    const value = Math.max(0, Math.round(amount));
    if (!value) return 0;
    state.balance += value;
    state.history.unshift({ game: reason || 'shop', win: value, bet: 0, label: label || 'Пополнение', at: Date.now() });
    if (state.history.length > 60) state.history.length = 60;
    emit();
    return value;
  }

  /** Изменить данные клуба и сохранить. */
  function updateClub(mutate) {
    mutate(state.club);
    emit();
  }

  /** Отметить, что ежедневная награда получена (колесо дня). */
  function markBonus() {
    state.lastBonusAt = Date.now();
    emit();
  }

  function setSetting(key, value) {
    state.settings[key] = value;
    emit();
  }

  function reset() {
    state = defaults();
    emit();
  }

  function rtp(game) {
    const stats = game ? state.perGame[game] : { bet: state.totalBet, win: state.totalWin };
    if (!stats || !stats.bet) return null;
    return stats.win / stats.bet;
  }

  return {
    get state() { return state; },
    get balance() { return state.balance; },
    subscribe, placeBet, settle, adjust, claimBonus, bonusAvailableIn,
    credit, setSetting, reset, rtp, updateClub, markBonus,
    DAILY_BONUS, START_BALANCE,
  };
})();

if (typeof window !== 'undefined') window.Store = Store;
