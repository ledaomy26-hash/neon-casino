'use strict';

/*
  Ответственная игра на реальном счёте — блок в «Настройках» (23.12.2026).
  Правила и проверки — на сервере (server/responsible.js), здесь только вид:
    • лимиты пополнений и проигрыша за сутки, неделю, 30 дней;
    • пауза от 15 минут до 30 дней;
    • самоисключение на 6 месяцев, год или навсегда;
    • напоминание о времени игры (живёт в этом браузере, js/club.js).
  Строже — сразу, мягче или снять — через 24 часа. Паузу и самоисключение досрочно не снять.
*/

const Responsible = (() => {
  const { el, money, toast } = UI;

  const KINDS = [['loss', 'Проигрыш'], ['deposit', 'Пополнения']];
  const PERIODS = [['day', 'за сутки'], ['week', 'за неделю'], ['month', 'за 30 дней']];
  const PAUSES = [[15, '15 мин'], [60, '1 час'], [1440, '24 часа'], [10080, '7 дней'], [43200, '30 дней']];
  const EXCLUSIONS = [[6, 'на 6 месяцев'], [12, 'на год'], [0, 'навсегда']];

  function when(at) {
    const date = new Date(at);
    return `${date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })} в ${date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
  }

  function rub(value) {
    return `${money(value)} ₽`;
  }

  function render(box, state) {
    box.innerHTML = '';
    box.appendChild(el('h3', null, 'Ответственная игра'));
    const now = Date.now();

    if (state.excludedUntil > now) {
      box.appendChild(el('p', 'rg-status bad', state.forever
        ? 'Вы закрыли себе игру без срока. Ставки и пополнения недоступны, вывести остаток можно в «Кассе».'
        : `Самоисключение до ${when(state.excludedUntil)}. Ставки и пополнения недоступны, вывести остаток можно в «Кассе».`));
    } else if (state.pauseUntil > now) {
      box.appendChild(el('p', 'rg-status', `Пауза до ${when(state.pauseUntil)} — ставки и пополнения закрыты.`));
    }

    box.appendChild(el('p', 'muted', 'Лимит строже — действует сразу. Поднять или снять — через 24 часа, чтобы решение не принималось на горячую голову.'));

    for (const [kind, kindTitle] of KINDS) {
      const group = el('div', 'rg-limits');
      group.appendChild(el('h4', null, kind === 'loss' ? 'Лимит проигрыша' : 'Лимит пополнений'));
      for (const [period, periodTitle] of PERIODS) {
        const item = state.limits.find((limit) => limit.kind === kind && limit.period === period);
        const row = el('form', 'rg-limit');
        const label = el('label', 'rg-limit-label', `${kindTitle} ${periodTitle}`);
        const input = el('input', 'text-input');
        input.type = 'number';
        input.min = '100';
        input.step = '100';
        input.inputMode = 'numeric';
        input.placeholder = 'без лимита';
        input.value = item.amount != null ? String(item.amount) : '';
        input.id = `rg-${kind}-${period}`;
        label.htmlFor = input.id;
        const save = el('button', 'btn ghost small', 'Сохранить');
        save.type = 'submit';
        const note = el('span', 'rg-limit-note');
        const parts = [];
        if (item.amount != null) parts.push(`${kind === 'loss' ? 'проиграно' : 'пополнено'} ${rub(item.used)} из ${rub(item.amount)}`);
        if (item.pending) {
          parts.push(item.pending.amount == null
            ? `снимется ${when(item.pending.at)}`
            : `станет ${rub(item.pending.amount)} ${when(item.pending.at)}`);
        }
        note.textContent = parts.join(' · ');
        row.append(label, input, save, note);
        row.addEventListener('submit', async (event) => {
          event.preventDefault();
          save.disabled = true;
          try {
            const value = input.value.trim() === '' ? null : Number(input.value);
            const next = await Engine.api('/responsible/limit', { method: 'POST', body: JSON.stringify({ kind, period, amount: value }) });
            const fresh = next.limits.find((limit) => limit.kind === kind && limit.period === period);
            toast(fresh.pending ? 'Сохранено: мягче станет через 24 часа' : 'Лимит действует', 'success');
            render(box, next);
          } catch (error) {
            save.disabled = false;
            toast(error.message, 'error');
          }
        });
        group.appendChild(row);
      }
      box.appendChild(group);
    }

    if (window.Club && Club.reminderRow) box.appendChild(Club.reminderRow());

    const pauseBox = el('div', 'rg-limits');
    pauseBox.appendChild(el('h4', null, 'Пауза'));
    pauseBox.appendChild(el('p', 'muted', 'Закрывает ставки и пополнения до конца срока. Снять досрочно нельзя — так она и работает. Вывод остаётся.'));
    const pauses = el('div', 'control-buttons');
    for (const [minutes, title] of PAUSES) {
      const button = el('button', 'btn ghost small', title);
      button.type = 'button';
      button.addEventListener('click', async () => {
        if (!confirm(`Пауза на ${title}: ставки и пополнения закроются, снять раньше срока будет нельзя. Включить?`)) return;
        try {
          render(box, await Engine.api('/responsible/pause', { method: 'POST', body: JSON.stringify({ minutes }) }));
          toast(`Пауза на ${title} включена`, 'success');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
      pauses.appendChild(button);
    }
    pauseBox.appendChild(pauses);
    box.appendChild(pauseBox);

    const excludeBox = el('div', 'rg-limits');
    excludeBox.appendChild(el('h4', null, 'Самоисключение'));
    excludeBox.appendChild(el('p', 'muted', 'Если игра перестала быть развлечением. Закрывает игру на долгий срок или навсегда — отменить нельзя ни вам, ни оператору. Остаток можно вывести.'));
    const excludeRow = el('div', 'control-buttons');
    for (const [months, title] of EXCLUSIONS) {
      const button = el('button', `btn small ${months === 0 ? 'danger' : 'ghost'}`, `Закрыть ${title}`);
      button.type = 'button';
      button.addEventListener('click', async () => {
        if (!confirm(`Закрыть себе игру ${title}? Отменить будет нельзя — ни вам, ни оператору.`)) return;
        try {
          render(box, await Engine.api('/responsible/exclude', { method: 'POST', body: JSON.stringify({ months, confirm: true }) }));
          toast('Самоисключение включено. Берегите себя.', 'success');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
      excludeRow.appendChild(button);
    }
    excludeBox.appendChild(excludeRow);
    box.appendChild(excludeBox);
  }

  /** Блок для «Настроек» на реальном счёте. Заполняется, когда ответит сервер. */
  function section() {
    const box = el('div', 'rg-box');
    box.appendChild(el('h3', null, 'Ответственная игра'));
    if (!Engine.session) {
      box.appendChild(el('p', 'muted', 'Войдите в аккаунт — лимиты, пауза и самоисключение привязаны к нему.'));
      return box;
    }
    box.appendChild(el('p', 'muted', 'Загружаем…'));
    Engine.api('/responsible')
      .then((state) => render(box, state))
      .catch((error) => {
        box.lastChild.textContent = `Не загрузилось: ${error.message}`;
      });
    return box;
  }

  return { section };
})();

if (typeof window !== 'undefined') window.Responsible = Responsible;
