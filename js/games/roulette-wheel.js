'use strict';

/*
  Колесо рулетки на canvas: карманы с перегородками, дефлекторы и шарик,
  который скачет по треку, срывается внутрь и оседает в кармане.

  Результат раунда известен заранее (его считает движок), поэтому анимация
  обязана в него прийти: полное число оборотов шарика подбирается так, чтобы
  финальный угол точно совпал с карманом выпавшего числа.
*/

const RouletteWheel = (() => {
  const TAU = Math.PI * 2;

  const COLORS = {
    red: '#c0392f',
    black: '#1b1a22',
    green: '#12855c',
    fret: '#d8d3e6',
    rim: '#3a2a18',
    rimLight: '#b98b46',
  };

  class Wheel {
    constructor(container) {
      this.canvas = document.createElement('canvas');
      this.canvas.className = 'wheel-canvas';
      container.appendChild(this.canvas);
      this.context = this.canvas.getContext('2d');

      this.order = ROULETTE_MATH.WHEEL;
      this.sector = TAU / this.order.length;

      this.wheelAngle = 0;
      this.ballAngle = 0;
      this.ballRadius = 1;      // доля от радиуса трека
      this.ballVisible = false;
      this.idleSpeed = 0.12;    // медленное вращение в покое, рад/с
      this.marks = new Set();   // числа со ставками — обводятся на колесе
      this.onEvent = null;      // (тип, сила) — для звука: speed, deflector, fret, settle
      this.ballHop = 0;         // насколько шарик подлетел на скачке, 0..1
      this.trail = [];          // след шарика на большой скорости
      this.running = true;
      this.lastFrame = performance.now();

      this.resize = this.resize.bind(this);
      window.addEventListener('resize', this.resize);
      this.resize();
      this.loop();
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      const size = Math.max(220, Math.min(rect.width || 320, 460));
      const ratio = window.devicePixelRatio || 1;
      this.canvas.width = size * ratio;
      this.canvas.height = size * ratio;
      this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
      this.size = size;
    }

    /** Числа, на которые стоят ставки: их карманы обводятся на колесе. */
    setMarks(numbers) {
      this.marks = new Set(numbers || []);
    }

    destroy() {
      this.running = false;
      window.removeEventListener('resize', this.resize);
      this.canvas.remove();
    }

    /* ---------- отрисовка ---------- */

    loop() {
      if (!this.running) return;
      const now = performance.now();
      const delta = (now - this.lastFrame) / 1000;
      this.lastFrame = now;

      if (!this.spinning) {
        // В покое колесо медленно крутится, шарик едет вместе с ним.
        this.wheelAngle += this.idleSpeed * delta;
        if (this.ballVisible && this.settledIndex != null) {
          this.ballAngle = this.wheelAngle + this.settledIndex * this.sector;
        }
      }

      this.draw();
      requestAnimationFrame(() => this.loop());
    }

    draw() {
      const context = this.context;
      const size = this.size;
      const center = size / 2;
      const outer = center - 2;

      context.clearRect(0, 0, size, size);
      context.save();
      context.translate(center, center);

      const trackOuter = outer * 0.99;
      const trackInner = outer * 0.80;   // жёлоб, по которому летит шарик
      const rimOuter = outer * 0.79;
      const pocketOuter = outer * 0.74;  // внешний край карманов
      const pocketInner = outer * 0.44;
      const hub = outer * 0.30;

      this.geometry = { trackInner, pocketOuter, pocketInner };

      // Внешний обод
      const rimGradient = context.createRadialGradient(0, 0, outer * 0.7, 0, 0, outer);
      rimGradient.addColorStop(0, '#2a1c0f');
      rimGradient.addColorStop(0.55, COLORS.rim);
      rimGradient.addColorStop(0.85, COLORS.rimLight);
      rimGradient.addColorStop(1, '#4a3418');
      context.beginPath();
      context.arc(0, 0, outer, 0, TAU);
      context.fillStyle = rimGradient;
      context.fill();

      // Жёлоб для шарика
      context.beginPath();
      context.arc(0, 0, trackOuter, 0, TAU);
      context.arc(0, 0, trackInner, 0, TAU, true);
      context.fillStyle = '#17121f';
      context.fill();

      // Дефлекторы (ромбы) — неподвижны относительно корпуса
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * TAU + 0.2;
        const radius = (trackInner + rimOuter) / 2 + outer * 0.02;
        context.save();
        context.translate(Math.cos(angle) * radius, Math.sin(angle) * radius);
        context.rotate(angle);
        context.beginPath();
        const d = outer * 0.035;
        context.moveTo(-d, 0);
        context.lineTo(0, -d * 0.6);
        context.lineTo(d, 0);
        context.lineTo(0, d * 0.6);
        context.closePath();
        context.fillStyle = '#cdb27a';
        context.fill();
        context.strokeStyle = '#7a5f2e';
        context.lineWidth = 1;
        context.stroke();
        context.restore();
      }

      // Вращающаяся часть: карманы, перегородки, цифры
      context.save();
      context.rotate(this.wheelAngle);

      context.beginPath();
      context.arc(0, 0, rimOuter, 0, TAU);
      context.fillStyle = '#241a2e';
      context.fill();

      for (let i = 0; i < this.order.length; i++) {
        const number = this.order[i];
        const middle = i * this.sector - Math.PI / 2; // 0 — вверх
        const from = middle - this.sector / 2;
        const to = middle + this.sector / 2;

        context.beginPath();
        context.arc(0, 0, pocketOuter, from, to);
        context.arc(0, 0, pocketInner, to, from, true);
        context.closePath();
        const color = ROULETTE_MATH.colorOf(number);
        context.fillStyle = COLORS[color];
        context.fill();

        // Тень в глубине кармана — так видно, что это углубление
        const shade = context.createRadialGradient(0, 0, pocketInner, 0, 0, pocketOuter);
        shade.addColorStop(0, 'rgba(0,0,0,0.45)');
        shade.addColorStop(1, 'rgba(255,255,255,0.06)');
        context.fillStyle = shade;
        context.fill();

        // Карман, на который стоит ставка игрока, обведён латунью — пока
        // колесо крутится, видно, где «твои» числа.
        if (this.marks.has(number)) {
          context.save();
          context.strokeStyle = '#ecd194';
          context.lineWidth = Math.max(2, outer * 0.018);
          context.shadowColor = 'rgba(236, 209, 148, 0.9)';
          context.shadowBlur = outer * 0.05;
          context.stroke();
          context.restore();
        }

        // Цифра
        context.save();
        context.rotate(middle);
        context.translate((pocketOuter + pocketInner) / 2 + outer * 0.06, 0);
        context.rotate(Math.PI / 2);
        context.fillStyle = '#f7f3ff';
        context.font = `700 ${Math.max(10, outer * 0.08)}px "Old Standard", Georgia, serif`;
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText(String(number), 0, 0);
        context.restore();
      }

      // Перегородки между карманами
      for (let i = 0; i < this.order.length; i++) {
        const edge = i * this.sector - Math.PI / 2 - this.sector / 2;
        context.save();
        context.rotate(edge);
        const gradient = context.createLinearGradient(pocketInner, 0, pocketOuter, 0);
        gradient.addColorStop(0, '#8f8aa0');
        gradient.addColorStop(0.5, COLORS.fret);
        gradient.addColorStop(1, '#9a94ab');
        context.strokeStyle = gradient;
        context.lineWidth = Math.max(1.5, outer * 0.012);
        context.lineCap = 'round';
        context.beginPath();
        context.moveTo(pocketInner, 0);
        context.lineTo(pocketOuter + outer * 0.01, 0);
        context.stroke();
        context.restore();
      }

      // Ступица с крестовиной
      const hubGradient = context.createRadialGradient(-hub * 0.3, -hub * 0.3, hub * 0.1, 0, 0, hub);
      hubGradient.addColorStop(0, '#f4d98c');
      hubGradient.addColorStop(0.6, '#c69a45');
      hubGradient.addColorStop(1, '#6d4f1e');
      context.beginPath();
      context.arc(0, 0, hub, 0, TAU);
      context.fillStyle = hubGradient;
      context.fill();

      context.strokeStyle = 'rgba(255,255,255,0.35)';
      context.lineWidth = Math.max(2, outer * 0.02);
      for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * TAU;
        context.beginPath();
        context.moveTo(Math.cos(angle) * hub * 0.15, Math.sin(angle) * hub * 0.15);
        context.lineTo(Math.cos(angle) * hub * 0.92, Math.sin(angle) * hub * 0.92);
        context.stroke();
      }

      context.beginPath();
      context.arc(0, 0, hub * 0.22, 0, TAU);
      context.fillStyle = '#f7e6b5';
      context.fill();

      context.restore(); // конец вращающейся части

      // Шарик
      if (this.ballVisible) {
        const radius = trackInner * this.ballRadius;
        const x = Math.cos(this.ballAngle - Math.PI / 2) * radius;
        const y = Math.sin(this.ballAngle - Math.PI / 2) * radius;
        const hop = this.ballHop || 0;
        // На скачке шарик ближе к камере: крупнее, а тень отстаёт и бледнеет.
        const ballSize = Math.max(6, outer * 0.052) * (1 + 0.45 * hop);

        // След на большой скорости — шарик «смазан» по ходу движения.
        for (let i = 0; i < this.trail.length; i++) {
          const point = this.trail[i];
          const tx = Math.cos(point.angle - Math.PI / 2) * trackInner * point.radius;
          const ty = Math.sin(point.angle - Math.PI / 2) * trackInner * point.radius;
          context.beginPath();
          context.arc(tx, ty, ballSize * (0.55 + 0.05 * i), 0, TAU);
          context.fillStyle = `rgba(240, 236, 250, ${0.05 + 0.04 * i})`;
          context.fill();
        }

        context.beginPath();
        context.arc(x + ballSize * 0.2 * hop, y + ballSize * (0.35 + 0.9 * hop), ballSize * 0.9, 0, TAU);
        context.fillStyle = `rgba(0,0,0,${0.45 - 0.25 * hop})`;
        context.fill();

        const ballGradient = context.createRadialGradient(
          x - ballSize * 0.35, y - ballSize * 0.35, ballSize * 0.1, x, y, ballSize
        );
        ballGradient.addColorStop(0, '#ffffff');
        ballGradient.addColorStop(0.6, '#e6e2ef');
        ballGradient.addColorStop(1, '#a8a2b8');
        context.beginPath();
        context.arc(x, y, ballSize, 0, TAU);
        context.fillStyle = ballGradient;
        context.fill();
      }

      context.restore();
    }

    /* ---------- анимация раунда ---------- */

    /**
     * Крутит колесо и приводит шарик в карман нужного числа.
     * Возвращает промис, который разрешается по остановке шарика.
     */
    spinTo(number, options) {
      const fast = !!(options && options.fast);
      const index = this.order.indexOf(number);
      if (index < 0) return Promise.resolve();

      const duration = fast ? 2800 : 6400;
      const wheelTurns = fast ? 2.5 : 5;
      const ballTurns = fast ? 7 : 14;

      const startWheel = this.wheelAngle;
      const endWheel = startWheel + wheelTurns * TAU;
      const startBall = this.ballAngle;

      // Куда шарик обязан прийти: карман числа в системе координат колеса.
      const finalBall = endWheel + index * this.sector;

      // Шарик летит в обратную сторону; подбираем целое число оборотов так,
      // чтобы за ballTurns он ровно попал в нужный карман.
      let rotation = startBall - finalBall;
      const turns = Math.round((ballTurns * TAU - rotation) / TAU);
      rotation += turns * TAU;

      this.ballVisible = true;
      this.settledIndex = null;
      this.spinning = true;

      const started = performance.now();

      return new Promise((resolve) => {
        let done = false;

        // requestAnimationFrame не работает в фоновой вкладке: без страховки
        // раунд не завершился бы, пока игрок не вернётся на страницу.
        const emit = (type, value) => {
          if (this.onEvent) {
            try { this.onEvent(type, value); } catch (error) { /* звук не должен ломать раунд */ }
          }
        };
        let fell = false;
        let lastPocket = null;
        let lastKnock = 0;

        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(guard);
          emit('settle', 1);
          this.wheelAngle = endWheel;
          this.ballAngle = finalBall;
          this.ballRadius = 0.72;
          this.ballHop = 0;
          this.trail = [];
          this.settledIndex = index;
          this.spinning = false;
          resolve();
        };

        const guard = setTimeout(finish, duration + 400);

        const step = (now) => {
          if (done) return;
          const t = Math.min(1, (now - started) / duration);

          // Колесо: равномерное вращение с мягким торможением к концу.
          this.wheelAngle = startWheel + (endWheel - startWheel) * easeOutSine(t);

          // Шарик: быстрый старт, долгое затухание.
          let angle = startBall - rotation * easeOutQuart(t);

          // Радиус: сначала внешний жёлоб, затем срыв внутрь к карманам.
          let radius;
          if (t < 0.45) {
            radius = 0.97;
            // Скорость шарика по ободу: производная easeOutQuart, к началу — 1.
            emit('speed', Math.pow(1 - t, 3));
          } else {
            const fall = (t - 0.45) / 0.55;
            if (!fell) { fell = true; emit('deflector', 1); }
            emit('speed', 0.35 * Math.pow(1 - fall, 2));
            const target = 0.72;
            radius = 0.97 - (0.97 - target) * easeInOutCubic(fall);

            // Отскоки: удары о дефлекторы и перегородки, затухающие к концу.
            const bounce = Math.abs(Math.sin(fall * Math.PI * 5.5)) * (1 - fall) ** 1.6;
            radius += bounce * 0.10;

            // Мелкое дрожание по углу — шарик прыгает между ладками.
            angle += Math.sin(fall * Math.PI * 7) * 0.06 * (1 - fall) ** 2;
          }

          this.ballRadius = radius;
          this.ballAngle = angle;

          // Подлёт шарика на скачке и след на большой скорости.
          if (t >= 0.45) {
            const fall = (t - 0.45) / 0.55;
            this.ballHop = Math.min(1, Math.abs(Math.sin(fall * Math.PI * 5.5)) * Math.pow(1 - fall, 1.6) * 1.4);
          } else {
            this.ballHop = 0;
          }
          const fastBall = t < 0.5;
          if (fastBall) {
            this.trail.push({ angle, radius });
            if (this.trail.length > 6) this.trail.shift();
          } else if (this.trail.length) {
            this.trail.shift();
          }

          // Шарик среди перегородок: каждый переход в соседний карман — удар.
          if (fell && radius < 0.86) {
            const relative = ((angle - this.wheelAngle) % TAU + TAU) % TAU;
            const pocket = Math.floor(relative / this.sector + 0.5) % this.order.length;
            if (lastPocket !== null && pocket !== lastPocket && now - lastKnock > 28) {
              const fall = (t - 0.45) / 0.55;
              emit('fret', Math.max(0.08, (1 - fall) * 0.9));
              lastKnock = now;
            }
            lastPocket = pocket;
          }

          if (t < 1) requestAnimationFrame(step);
          else finish();
        };
        requestAnimationFrame(step);
      });
    }
  }

  const easeOutSine = (t) => Math.sin((t * Math.PI) / 2);
  const easeOutQuart = (t) => 1 - Math.pow(1 - t, 4);
  const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  return { create: (container) => new Wheel(container) };
})();

if (typeof window !== 'undefined') window.RouletteWheel = RouletteWheel;
