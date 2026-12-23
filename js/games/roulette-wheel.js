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
      this.setResolution(Math.max(this.minResolution || 0, rect.width || 320));
    }

    /**
     * Сколько точек рисовать. Холст рисуется в этом размере, а на экране
     * сжимается до своего места — поэтому при увеличении колеса картинка
     * остаётся чёткой, если заранее поднять разрешение.
     */
    setResolution(pixels) {
      const size = Math.round(Math.max(220, Math.min(pixels, 1000)));
      if (size === this.size) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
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
      const numberOuter = outer * 0.74;  // кольцо с числами
      const pocketOuter = outer * 0.62;  // карманы — глубже, под числами
      const pocketInner = outer * 0.44;
      const hub = outer * 0.30;

      this.geometry = { trackInner, pocketOuter, pocketInner };

      const ring = (r1, r2, fill) => {
        context.beginPath();
        context.arc(0, 0, r1, 0, TAU);
        context.arc(0, 0, r2, 0, TAU, true);
        context.fillStyle = fill;
        context.fill();
      };
      const circle = (r, stroke, width) => {
        context.beginPath();
        context.arc(0, 0, r, 0, TAU);
        context.strokeStyle = stroke;
        context.lineWidth = width;
        context.stroke();
      };

      // Деревянный обод: орех с годичными кольцами
      const wood = context.createRadialGradient(0, 0, outer * 0.78, 0, 0, outer);
      wood.addColorStop(0, '#1c120a');
      wood.addColorStop(0.35, '#4a2c16');
      wood.addColorStop(0.7, '#6b4122');
      wood.addColorStop(0.92, '#3a2312');
      wood.addColorStop(1, '#1a0f07');
      context.beginPath();
      context.arc(0, 0, outer, 0, TAU);
      context.fillStyle = wood;
      context.fill();
      for (let i = 0; i < 6; i++) circle(outer * (0.86 + i * 0.022), 'rgba(0,0,0,0.13)', 1);
      circle(outer * 0.994, '#c9a35b', Math.max(1.5, outer * 0.012));

      // Жёлоб для шарика — полированное тёмное дерево
      const track = context.createRadialGradient(0, 0, trackInner, 0, 0, trackOuter);
      track.addColorStop(0, '#0d0a07');
      track.addColorStop(0.55, '#2c1e12');
      track.addColorStop(1, '#100b06');
      ring(trackOuter, trackInner, track);
      circle(trackInner, '#b8924a', Math.max(1, outer * 0.008));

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
        const brass = context.createLinearGradient(-d, -d, d, d);
        brass.addColorStop(0, '#f3dc9c');
        brass.addColorStop(1, '#8c6a2c');
        context.fillStyle = brass;
        context.fill();
        context.strokeStyle = '#5e4519';
        context.lineWidth = 1;
        context.stroke();
        context.restore();
      }

      // Вращающаяся часть: кольцо чисел, карманы, перегородки, ступица
      context.save();
      context.rotate(this.wheelAngle);

      const cone = context.createRadialGradient(0, 0, hub, 0, 0, rimOuter);
      cone.addColorStop(0, '#120b06');
      cone.addColorStop(1, '#2e1d0f');
      context.beginPath();
      context.arc(0, 0, rimOuter, 0, TAU);
      context.fillStyle = cone;
      context.fill();

      for (let i = 0; i < this.order.length; i++) {
        const number = this.order[i];
        const middle = i * this.sector - Math.PI / 2; // 0 — вверх
        const from = middle - this.sector / 2;
        const to = middle + this.sector / 2;
        const color = COLORS[ROULETTE_MATH.colorOf(number)];

        // Кольцо с числом
        context.beginPath();
        context.arc(0, 0, numberOuter, from, to);
        context.arc(0, 0, pocketOuter, to, from, true);
        context.closePath();
        context.fillStyle = color;
        context.fill();
        const sheen = context.createRadialGradient(0, 0, pocketOuter, 0, 0, numberOuter);
        sheen.addColorStop(0, 'rgba(0,0,0,0.25)');
        sheen.addColorStop(0.6, 'rgba(255,255,255,0.08)');
        sheen.addColorStop(1, 'rgba(0,0,0,0.2)');
        context.fillStyle = sheen;
        context.fill();

        // Число, на которое стоит ставка, обведено латунью — видно, пока колесо крутится.
        if (this.marks.has(number)) {
          context.save();
          context.strokeStyle = '#ffe9a8';
          context.lineWidth = Math.max(2, outer * 0.018);
          context.shadowColor = 'rgba(236, 209, 148, 0.9)';
          context.shadowBlur = outer * 0.05;
          context.stroke();
          context.restore();
        }

        // Карман — того же цвета, но глубже и темнее
        context.beginPath();
        context.arc(0, 0, pocketOuter, from, to);
        context.arc(0, 0, pocketInner, to, from, true);
        context.closePath();
        context.fillStyle = color;
        context.fill();
        const depth = context.createRadialGradient(0, 0, pocketInner, 0, 0, pocketOuter);
        depth.addColorStop(0, 'rgba(0,0,0,0.62)');
        depth.addColorStop(0.55, 'rgba(0,0,0,0.38)');
        depth.addColorStop(1, 'rgba(0,0,0,0.18)');
        context.fillStyle = depth;
        context.fill();

        // Цифра
        context.save();
        context.rotate(middle);
        context.translate((numberOuter + pocketOuter) / 2, 0);
        context.rotate(Math.PI / 2);
        context.fillStyle = '#fbf6ea';
        context.font = `700 ${Math.max(10, outer * 0.078)}px "Old Standard", Georgia, serif`;
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText(String(number), 0, 1);
        context.restore();
      }

      // Латунные канты колец
      circle(numberOuter, '#c9a35b', Math.max(1, outer * 0.01));
      circle(pocketOuter, 'rgba(216, 200, 160, 0.85)', Math.max(1, outer * 0.007));
      circle(pocketInner, '#a8843f', Math.max(1.5, outer * 0.012));

      // Перегородки между карманами — металл с бликом
      for (let i = 0; i < this.order.length; i++) {
        const edge = i * this.sector - Math.PI / 2 - this.sector / 2;
        context.save();
        context.rotate(edge);
        const fret = context.createLinearGradient(pocketInner, 0, pocketOuter, 0);
        fret.addColorStop(0, '#8f8aa0');
        fret.addColorStop(0.5, '#f1ecfa');
        fret.addColorStop(1, '#9a94ab');
        context.strokeStyle = fret;
        context.lineWidth = Math.max(1.5, outer * 0.013);
        context.lineCap = 'round';
        context.beginPath();
        context.moveTo(pocketInner, 0);
        context.lineTo(numberOuter, 0);
        context.stroke();
        context.restore();
      }

      // Ступица — конус с крестовиной и шарами на концах
      const hubGradient = context.createRadialGradient(-hub * 0.35, -hub * 0.35, hub * 0.05, 0, 0, hub);
      hubGradient.addColorStop(0, '#fbe6a8');
      hubGradient.addColorStop(0.5, '#c99a45');
      hubGradient.addColorStop(1, '#5e4218');
      context.beginPath();
      context.arc(0, 0, hub, 0, TAU);
      context.fillStyle = hubGradient;
      context.fill();
      circle(hub, '#3e2b10', Math.max(1, outer * 0.008));

      for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * TAU + Math.PI / 4;
        const x = Math.cos(angle) * hub * 0.82;
        const y = Math.sin(angle) * hub * 0.82;
        context.strokeStyle = '#e8d29a';
        context.lineWidth = Math.max(2, outer * 0.024);
        context.lineCap = 'round';
        context.beginPath();
        context.moveTo(0, 0);
        context.lineTo(x, y);
        context.stroke();
        const knob = context.createRadialGradient(x - outer * 0.01, y - outer * 0.01, 0, x, y, outer * 0.032);
        knob.addColorStop(0, '#fff6d6');
        knob.addColorStop(1, '#a37b32');
        context.beginPath();
        context.arc(x, y, outer * 0.032, 0, TAU);
        context.fillStyle = knob;
        context.fill();
      }
      const cap = context.createRadialGradient(-outer * 0.015, -outer * 0.015, 0, 0, 0, hub * 0.24);
      cap.addColorStop(0, '#fffbe8');
      cap.addColorStop(1, '#b38a3d');
      context.beginPath();
      context.arc(0, 0, hub * 0.22, 0, TAU);
      context.fillStyle = cap;
      context.fill();

      context.restore(); // конец вращающейся части

      // Блик от лампы над столом — неподвижный, колесо крутится под ним
      const glare = context.createRadialGradient(-outer * 0.38, -outer * 0.5, outer * 0.02, -outer * 0.2, -outer * 0.3, outer * 0.95);
      glare.addColorStop(0, 'rgba(255, 248, 225, 0.2)');
      glare.addColorStop(0.5, 'rgba(255, 248, 225, 0.05)');
      glare.addColorStop(1, 'rgba(255, 248, 225, 0)');
      context.beginPath();
      context.arc(0, 0, outer, 0, TAU);
      context.fillStyle = glare;
      context.fill();

      // Шарик
      if (this.ballVisible) {
        const radius = trackInner * this.ballRadius;
        const x = Math.cos(this.ballAngle - Math.PI / 2) * radius;
        const y = Math.sin(this.ballAngle - Math.PI / 2) * radius;
        const hop = this.ballHop || 0;
        // На скачке шарик ближе к камере: крупнее, а тень отстаёт и бледнеет.
        const ballSize = Math.max(6, outer * 0.05) * (1 + 0.45 * hop);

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
        context.arc(x + ballSize * 0.25 * (1 + hop), y + ballSize * (0.4 + 1.1 * hop), ballSize * 0.95, 0, TAU);
        context.fillStyle = `rgba(0,0,0,${0.5 - 0.28 * hop})`;
        context.fill();

        const ballGradient = context.createRadialGradient(
          x - ballSize * 0.35, y - ballSize * 0.4, ballSize * 0.08, x, y, ballSize
        );
        ballGradient.addColorStop(0, '#ffffff');
        ballGradient.addColorStop(0.55, '#ece8f2');
        ballGradient.addColorStop(1, '#9f99ad');
        context.beginPath();
        context.arc(x, y, ballSize, 0, TAU);
        context.fillStyle = ballGradient;
        context.fill();
        // Отражение лампы на шарике
        context.beginPath();
        context.arc(x - ballSize * 0.32, y - ballSize * 0.38, ballSize * 0.22, 0, TAU);
        context.fillStyle = 'rgba(255,255,255,0.9)';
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
