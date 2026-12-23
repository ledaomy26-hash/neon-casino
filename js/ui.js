'use strict';

/*
  Мелкие помощники интерфейса: разметка, форматирование, звук, уведомления,
  фишки, штамп итога раунда и главная клавиша.

  Переделано 23.12.2026: панель ставки собрана из настоящих фишек (цвет по
  номиналу, как в зале), итог раунда ставится штампом прямо на стол, пробел
  запускает главное действие игры.
*/

const UI = (() => {
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function money(value) {
    const rounded = Math.round(value);
    return rounded.toLocaleString('ru-RU');
  }

  function multiplier(value) {
    return `${value.toFixed(2)}×`.replace('.', ',');
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** Быстрые анимации включены в настройках. */
  function fast() {
    return !!(Store.state.settings && Store.state.settings.fastMode);
  }

  /** Пауза, которая в быстром режиме сокращается. */
  function pause(ms) {
    return sleep(fast() ? Math.round(ms * 0.35) : ms);
  }

  /** Подпись валюты: в демо фишки, в боевом режиме рубли. */
  function currency() {
    return typeof Wallet !== 'undefined' ? Wallet.snapshot().currency : 'фишек';
  }

  function amount(value) {
    return `${money(value)} ${currency()}`;
  }

  /*
    Кадр анимации со страховкой: requestAnimationFrame не работает в фоновой
    вкладке, и без таймера раунд завис бы до возвращения игрока.
  */
  function frame(callback) {
    let done = false;
    const run = (time) => {
      if (done) return;
      done = true;
      callback(typeof time === 'number' ? time : performance.now());
    };
    requestAnimationFrame(run);
    setTimeout(run, 50);
  }

  /* ---------- уведомления ---------- */

  let toastHost = null;

  function toast(message, kind) {
    if (!toastHost) {
      toastHost = el('div', 'toast-host');
      toastHost.setAttribute('role', 'status');
      document.body.appendChild(toastHost);
    }
    const item = el('div', `toast ${kind || ''}`.trim(), message);
    toastHost.appendChild(item);
    setTimeout(() => item.classList.add('leaving'), 2600);
    setTimeout(() => item.remove(), 3100);
  }

  /* ---------- звук ---------- */

  let audio = null;

  function context() {
    if (!Store.state.settings.sound) return null;
    if (!audio) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audio = new Ctx();
    }
    if (audio.state === 'suspended') audio.resume();
    return audio;
  }

  function tone(frequency, duration, type, volume) {
    const ctx = context();
    if (!ctx) return;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type || 'sine';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(volume || 0.08, ctx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start();
    oscillator.stop(ctx.currentTime + duration + 0.02);
  }

  const sound = {
    click: () => tone(420, 0.06, 'triangle', 0.05),
    chip: () => {
      if (playSample('chip', 0.7)) return;
      loadSamples();
      tone(1500, 0.025, 'triangle', 0.04);
      setTimeout(() => tone(1100, 0.03, 'triangle', 0.03), 28);
    },
    stop: () => tone(260, 0.08, 'square', 0.04),
    reel: () => tone(180, 0.05, 'square', 0.035),
    win: () => {
      [523, 659, 784].forEach((frequency, index) => setTimeout(() => tone(frequency, 0.16, 'triangle', 0.07), index * 90));
    },
    bigWin: () => {
      [523, 659, 784, 1046, 1318].forEach((frequency, index) => setTimeout(() => tone(frequency, 0.22, 'sawtooth', 0.06), index * 110));
    },
    lose: () => tone(180, 0.22, 'sine', 0.05),
    card: () => tone(900, 0.04, 'square', 0.03),
    stamp: () => { tone(95, 0.14, 'sine', 0.12); tone(60, 0.18, 'triangle', 0.08); },
    wheel: null, // заполняется ниже: звук колеса рулетки
  };

  /*
    Звук колеса рулетки — из шума, а не из писков: шорох шарика по ободу,
    металлические стуки о перегородки и затухающий стук в кармане. Стуки
    вызывает само колесо в момент, когда шарик на рисунке пересекает
    перегородку, — звук и картинка совпадают.
  */
  let noiseBuffer = null;

  function noise(ctx) {
    if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
    const length = ctx.sampleRate * 2;
    noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return noiseBuffer;
  }

  /** Короткий удар: шум через полосовой фильтр + звон металла. */
  function knock(intensity, pitch) {
    const ctx = context();
    if (!ctx) return;
    const now = ctx.currentTime;
    const level = Math.max(0.02, Math.min(1, intensity));

    const source = ctx.createBufferSource();
    source.buffer = noise(ctx);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = (pitch || 3200) * (0.9 + Math.random() * 0.2);
    band.Q.value = 6;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.35 * level, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    source.connect(band).connect(gain).connect(ctx.destination);
    source.start(now, Math.random() * 1.5, 0.06);

    const ring = ctx.createOscillator();
    ring.type = 'sine';
    ring.frequency.value = (pitch || 3200) * 0.82;
    const ringGain = ctx.createGain();
    ringGain.gain.setValueAtTime(0.0001, now);
    ringGain.gain.exponentialRampToValueAtTime(0.05 * level, now + 0.002);
    ringGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    ring.connect(ringGain).connect(ctx.destination);
    ring.start(now);
    ring.stop(now + 0.1);
  }

  /*
    Записанные звуки (sounds/): шум колеса, шарик в карманах, щелчок фишки.
    Грузятся один раз; пока не загрузились или звук выключен — работает
    синтезированная замена, игра от этого не зависит.
  */
  const SAMPLE_FILES = { roll: 'sounds/roulette-roll.mp3', ball: 'sounds/roulette-ball.mp3', chip: 'sounds/chip.mp3' };
  const samples = {};
  let samplesRequested = false;

  function loadSamples() {
    const ctx = context();
    if (!ctx || samplesRequested) return;
    samplesRequested = true;
    for (const [name, url] of Object.entries(SAMPLE_FILES)) {
      fetch(url)
        .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(response.status)))
        .then((data) => ctx.decodeAudioData(data))
        .then((buffer) => { samples[name] = buffer; })
        .catch(() => { /* нет файла — останется синтезированный звук */ });
    }
  }

  function playSample(name, volume, offset) {
    const ctx = context();
    if (!ctx || !samples[name]) return null;
    const source = ctx.createBufferSource();
    source.buffer = samples[name];
    const gain = ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(ctx.destination);
    source.start(ctx.currentTime, offset || 0);
    return { source, gain, ctx };
  }

  const wheelSound = {
    roll: null,
    recorded: null,
    /** Шарик пущен по ободу: шорох, который следует за скоростью. */
    start(fast) {
      const ctx = context();
      if (!ctx) return;
      this.stop();
      loadSamples();
      // Есть запись и обычная скорость — играет настоящий шум колеса.
      if (!fast && samples.roll) {
        this.recorded = playSample('roll', 0.0001);
        if (this.recorded) {
          this.recorded.gain.gain.setTargetAtTime(0.55, ctx.currentTime, 0.08);
          this.useBall = !!samples.ball;
          return;
        }
      }
      this.useBall = false;
      const source = ctx.createBufferSource();
      source.buffer = noise(ctx);
      source.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 1800;
      band.Q.value = 1.4;
      const low = ctx.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.value = 5000;
      const gain = ctx.createGain();
      gain.gain.value = 0.0001;
      source.connect(band).connect(low).connect(gain).connect(ctx.destination);
      source.start();
      this.roll = { source, band, gain, ctx };
    },
    /** speed 0..1 — шорох громче и выше, пока шарик быстрый. */
    speed(value) {
      if (this.recorded) {
        const v = Math.max(0, Math.min(1, value));
        this.recorded.gain.gain.setTargetAtTime(0.12 + 0.55 * v, this.recorded.ctx.currentTime, 0.1);
        return;
      }
      if (!this.roll) return;
      const { band, gain, ctx } = this.roll;
      const v = Math.max(0, Math.min(1, value));
      const t = ctx.currentTime;
      gain.gain.setTargetAtTime(0.0001 + 0.11 * v * v, t, 0.05);
      band.frequency.setTargetAtTime(700 + 2300 * v, t, 0.05);
      // Мелкое «дребезжание» шарика по ободу.
      if (v > 0.15 && Math.random() < 0.18 * v) knock(0.12 * v, 2400);
    },
    stop() {
      if (this.recorded) {
        const { source, gain, ctx } = this.recorded;
        gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.15);
        try { source.stop(ctx.currentTime + 0.8); } catch (error) { /* уже остановлен */ }
        this.recorded = null;
      }
      if (!this.roll) return;
      const { source, gain, ctx } = this.roll;
      gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.03);
      try { source.stop(ctx.currentTime + 0.2); } catch (error) { /* уже остановлен */ }
      this.roll = null;
    },
    /** Удар о перегородку между карманами. */
    fret(intensity) { knock(this.ballPlaying ? intensity * 0.3 : intensity, 3300); },
    /** Удар о ромб-дефлектор — глуше и сильнее; дальше звучит запись шарика в карманах. */
    deflector() {
      knock(0.9, 1500);
      setTimeout(() => knock(0.4, 2600), 40);
      if (this.useBall) {
        this.ballPlaying = playSample('ball', 0.9);
        if (this.recorded) this.recorded.gain.gain.setTargetAtTime(0.12, this.recorded.ctx.currentTime, 0.3);
      }
    },
    /** Шарик лёг в карман: несколько затухающих стуков. */
    settle() {
      const scale = this.ballPlaying ? 0.4 : 1;
      this.ballPlaying = null;
      [0.55 * scale, 0.3 * scale, 0.16 * scale].forEach((level, index) => setTimeout(() => knock(level, 2900), index * 85 + index * index * 20));
    },
  };

  sound.wheel = wheelSound;
  sound.preload = loadSamples;

  /* ---------- анимация чисел ---------- */

  function countUp(node, from, to, duration, format) {
    const started = performance.now();
    const total = duration || 700;
    const show = format || money;
    let finished = false;
    function step() {
      if (finished) return;
      const progress = Math.min(1, (performance.now() - started) / total);
      const eased = 1 - Math.pow(1 - progress, 3);
      node.textContent = show(from + (to - from) * eased);
      if (progress < 1) frame(step);
      else finished = true;
    }
    frame(step);
    // Страховка: даже без кадров итоговое число окажется на месте.
    setTimeout(() => { if (!finished) { finished = true; node.textContent = show(to); } }, total + 120);
  }

  /* ---------- фишки ---------- */

  // Цвета номиналов — как в зале: зелёная 25, чёрная 100, фиолетовая 500, жёлтая 1000.
  const CHIP_COLORS = [
    [10, '#d9d2c2', '#2c4f8f'],
    [25, '#1d7a4b', '#f1ead9'],
    [50, '#2453a3', '#f1ead9'],
    [100, '#1c1b20', '#f1ead9'],
    [250, '#b33a6e', '#f1ead9'],
    [500, '#55379c', '#f1ead9'],
    [1000, '#d2a338', '#2a1d07'],
    [2500, '#c95b26', '#f1ead9'],
    [5000, '#6d4425', '#f1ead9'],
    [Infinity, '#3c6f7a', '#f1ead9'],
  ];

  function chipStyle(value) {
    for (const [limit, color, ink] of CHIP_COLORS) {
      if (value <= limit) return { color, ink };
    }
    return { color: '#3c6f7a', ink: '#f1ead9' };
  }

  /** Короткая надпись на фишке: 1 000 → «1К», 2 500 → «2,5К». */
  function chipLabel(value) {
    if (value >= 1000) {
      const thousands = value / 1000;
      return `${String(Math.round(thousands * 10) / 10).replace('.', ',')}К`;
    }
    return String(value);
  }

  /** Фишка: диск цвета номинала с насечками по краю и кольцом-вкладкой. */
  function chip(value, className) {
    const style = chipStyle(value);
    const node = el('span', `chip-token${className ? ` ${className}` : ''}`);
    node.style.setProperty('--chip', style.color);
    node.style.setProperty('--chip-ink', style.ink);
    node.append(el('span', 'chip-face', chipLabel(value)));
    return node;
  }

  /* ---------- панель ставки ---------- */

  /**
   * Общий блок управления ставкой: ряд фишек и кнопки ½, ×2, Макс.
   * onChange получает новое значение. Возвращает { root, value, set, setEnabled, refreshLimit }.
   *
   * options.limit — потолок выигрыша (Limits.panel): функция, отдающая
   * { max, note, closed }. Строка note видна под панелью, ставка выше max не ставится.
   * Игра зовёт refreshLimit(), когда меняется то, от чего зависит max (шанс в костях).
   */
  function betPanel(options) {
    const steps = options.steps || [50, 100, 250, 500, 1000, 2500];
    let value = options.initial || steps[1];
    let enabled = true;

    const root = el('div', 'bet-panel');
    const head = el('div', 'bet-head');
    const label = el('span', 'bet-label', options.label || 'Ставка');
    const display = el('span', 'bet-value', money(value));
    const unit = el('span', 'bet-unit', currency());
    head.append(label, display, unit);

    const chips = el('div', 'chip-rack');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', 'Номинал ставки');

    const buttons = steps.map((step) => {
      const button = el('button', 'chip-btn');
      button.type = 'button';
      button.setAttribute('aria-label', `Ставка ${money(step)}`);
      button.appendChild(chip(step));
      button.addEventListener('click', () => {
        set(step, true);
        sound.chip();
      });
      chips.appendChild(button);
      return { button, step };
    });

    const tools = el('div', 'bet-tools');
    const half = el('button', 'tool-btn', '½');
    const double = el('button', 'tool-btn', '×2');
    const max = el('button', 'tool-btn', 'Макс');
    half.type = double.type = max.type = 'button';
    half.title = 'Половина ставки';
    double.title = 'Удвоить ставку';
    max.title = 'Максимальная ставка';
    half.addEventListener('click', () => set(Math.max(10, Math.floor(value / 2))));
    double.addEventListener('click', () => set(Math.min(Wallet.balance || value * 2, value * 2), true));
    // «Макс» — наибольшее из того, что позволяют баланс и потолок выигрыша.
    max.addEventListener('click', () => set(Math.max(10, Math.min(50000, Wallet.balance))));
    tools.append(half, double, max);

    root.append(head, chips, tools);

    // Строка потолка выигрыша: «Потолок выигрыша 2 250 · ставка до 11».
    const capLine = el('div', 'bet-cap');
    capLine.title = 'Чистый выигрыш за один раунд не больше 0,75 % кассы казино';
    if (options.limit) root.appendChild(capLine);

    function limitInfo() {
      return options.limit ? options.limit() : null;
    }

    function renderLimit(info) {
      if (!info) return;
      capLine.textContent = info.note;
      capLine.classList.toggle('closed', !!info.closed);
    }

    /** Ставка не выше наибольшей по потолку. manual — игрок сам выбрал больше: сказать почему. */
    function clampToLimit(next, info, manual) {
      if (!info || info.max == null || info.max < 10 || next <= info.max) return next;
      if (manual) toast(`Наибольшая ставка сейчас — ${money(info.max)}: выигрыш за раунд не больше 0,75 % кассы`, 'info');
      return info.max;
    }

    function set(next, manual) {
      const info = limitInfo();
      value = clampToLimit(Math.max(10, Math.round(next)), info, manual);
      renderLimit(info);
      display.textContent = money(value);
      unit.textContent = currency();
      for (const { button, step } of buttons) {
        const active = step === value;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      if (options.onChange) options.onChange(value);
    }

    function setEnabled(next) {
      enabled = !!next;
      root.classList.toggle('disabled', !enabled);
      for (const { button } of buttons) button.disabled = !enabled;
      half.disabled = double.disabled = max.disabled = !enabled;
      if (enabled) refreshLimit();
    }

    /*
      Потолок изменился (касса, шанс). Во время раунда только обновляем строку: ставка
      уже сделана, а onChange посреди раздачи перерисовал бы сумму на столе.
    */
    function refreshLimit() {
      if (!options.limit) return;
      const info = limitInfo();
      if (!enabled) { renderLimit(info); return; }
      if (clampToLimit(value, info, false) !== value) set(value);
      else renderLimit(info);
    }

    // Касса меняется с каждым раундом — строка и наибольшая ставка следуют за ней.
    // Панель живёт, пока она на экране: ушла с экрана — отписываемся сами.
    if (options.limit && typeof Limits !== 'undefined') {
      let seen = false;
      const unsubscribe = Limits.subscribe(() => {
        if (root.isConnected) seen = true;
        else if (seen) { unsubscribe(); return; }
        refreshLimit();
      });
    }

    set(value);
    return { root, get value() { return value; }, set, setEnabled, refreshLimit };
  }

  /* ---------- штамп итога раунда ---------- */

  /**
   * Итог раунда ставится штампом прямо на стол, как печать кассира на чеке.
   * kind: win | lose | push | info. amount — выигрыш, считается с нуля.
   * Штамп висит до следующего раунда: clearStamp(host).
   */
  function stamp(host, options) {
    clearStamp(host);
    const settings = options || {};
    const kind = settings.kind || 'info';
    const node = el('div', `stamp stamp-${kind}${settings.big ? ' stamp-big' : ''}`);
    node.setAttribute('role', 'status');
    node.append(el('span', 'stamp-title', settings.title || ''));
    if (settings.amount != null) {
      const value = el('span', 'stamp-amount', `+${money(0)}`);
      node.appendChild(value);
      countUp(value, 0, settings.amount, fast() ? 260 : 700, (n) => `+${money(n)}`);
    }
    if (settings.note) node.appendChild(el('span', 'stamp-note', settings.note));
    host.appendChild(node);
    sound.stamp();
    // Удар штампа: стол чуть проседает и сразу возвращается — коротко, без тряски.
    // У выехавшего колеса рулетки свой transform — его не трогаем.
    if (!host.classList.contains('spotlight')) {
      host.classList.remove('thud');
      void host.offsetWidth;
      host.classList.add('thud');
      setTimeout(() => host.classList.remove('thud'), 280);
    }
    // Там, где штамп закрывал бы сам выигрыш (барабаны слота), он уходит сам.
    if (settings.fadeAfter) {
      setTimeout(() => node.classList.add('stamp-out'), settings.fadeAfter);
      setTimeout(() => node.remove(), settings.fadeAfter + 450);
    }
    return node;
  }

  function clearStamp(host) {
    if (!host) return;
    for (const old of host.querySelectorAll(':scope > .stamp')) old.remove();
  }

  /* ---------- главная клавиша ---------- */

  /**
   * Пробел и Enter запускают главное действие игры — как у крупных
   * разработчиков. Не мешаем полям ввода и кнопкам под фокусом: у них
   * пробел и так нажимает саму кнопку.
   */
  function bindMainKey(handler) {
    function onKey(event) {
      if (event.code !== 'Space' && event.key !== ' ' && event.key !== 'Enter') return;
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      if (document.querySelector('.modal-overlay')) return;
      const target = event.target;
      if (target && target.closest && target.closest('input, textarea, select, button, a, [contenteditable="true"]')) return;
      event.preventDefault();
      handler();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }

  return {
    el, money, multiplier, sleep, pause, fast, currency, amount, frame, toast, sound,
    countUp, chip, chipStyle, chipLabel, betPanel, stamp, clearStamp, bindMainKey,
  };
})();

if (typeof window !== 'undefined') window.UI = UI;
