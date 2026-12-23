'use strict';

/*
  Касса реального режима: пополнение, вывод, история операций.

  Все суммы приходят с сервера — клиент ничего не считает сам.
  Пополнение создаёт инвойс у платёжного провайдера, зачисление происходит
  только по вебхуку от него (см. server/payments.js).
*/

const Cashier = (() => {
  const { el, money, toast } = UI;

  function open() {
    const body = el('div', 'cashier');

    const tabs = el('div', 'tabs');
    const panes = el('div', 'tab-panes');

    const definitions = [
      { id: 'deposit', title: 'Пополнить', render: renderDeposit },
      { id: 'withdraw', title: 'Вывести', render: renderWithdraw },
      { id: 'history', title: 'История', render: renderHistory },
    ];

    let activeButton = null;

    for (const definition of definitions) {
      const button = el('button', 'tab', definition.title);
      button.type = 'button';
      button.addEventListener('click', async () => {
        if (activeButton) activeButton.classList.remove('active');
        button.classList.add('active');
        activeButton = button;
        panes.innerHTML = '';
        panes.appendChild(el('p', 'muted', 'Загрузка…'));
        const content = await definition.render();
        panes.innerHTML = '';
        panes.appendChild(content);
      });
      tabs.appendChild(button);
      if (!activeButton) {
        activeButton = button;
        button.classList.add('active');
      }
    }

    body.append(tabs, panes);
    Modal.show('Касса', body, { wide: true });

    renderDeposit().then((content) => {
      panes.innerHTML = '';
      panes.appendChild(content);
    });
  }

  /* ---------- пополнение ---------- */

  async function renderDeposit() {
    const wrap = el('div', 'cashier-pane');

    let methods = [];
    try {
      const data = await Engine.api('/payments/methods');
      methods = data.methods || [];
    } catch (error) {
      wrap.appendChild(el('p', 'warn', error.message));
      return wrap;
    }

    const available = methods.filter((method) => method.deposit);
    if (!available.length) {
      wrap.appendChild(el('p', 'warn', 'Платёжные методы не настроены. См. server/.env.example.'));
      return wrap;
    }

    let selected = available[0];

    const methodList = el('div', 'method-list');
    const cards = available.map((method) => {
      const card = el('button', `method-card${method === selected ? ' active' : ''}`);
      card.type = 'button';
      const methodIcon = el('span', 'method-icon');
      methodIcon.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-cash"/></svg>';
      card.append(
        methodIcon,
        el('span', 'method-title', method.title),
        el('span', 'method-note', `от ${money(method.min)} ₽`),
      );
      card.addEventListener('click', () => {
        selected = method;
        for (const other of cards) other.classList.remove('active');
        card.classList.add('active');
        hint.textContent = method.hint || '';
      });
      methodList.appendChild(card);
      return card;
    });

    const amount = el('input', 'text-input');
    amount.type = 'number';
    amount.min = String(selected.min);
    amount.placeholder = 'Сумма в рублях';
    amount.value = String(selected.min);

    const hint = el('p', 'muted', selected.hint || '');
    const status = el('div', 'cashier-status');

    const submit = el('button', 'btn primary', 'Получить реквизиты');
    submit.type = 'button';
    submit.addEventListener('click', async () => {
      const value = Math.round(Number(amount.value));
      if (!(value >= selected.min)) {
        toast(`Минимальная сумма — ${money(selected.min)} ₽`, 'error');
        return;
      }
      submit.disabled = true;
      status.innerHTML = '';
      status.appendChild(el('p', 'muted', 'Создаём счёт…'));
      try {
        const data = await Engine.api('/payments/deposit', {
          method: 'POST',
          body: JSON.stringify({ amount: value, method: selected.id }),
        });
        status.innerHTML = '';
        status.appendChild(invoiceView(data.invoice));
      } catch (error) {
        status.innerHTML = '';
        status.appendChild(el('p', 'warn', error.message));
      }
      submit.disabled = false;
    });

    wrap.append(
      el('h3', null, 'Пополнение счёта'),
      methodList,
      amount,
      hint,
      submit,
      status,
    );
    return wrap;
  }

  function invoiceView(invoice) {
    const box = el('div', 'invoice');
    box.append(el('h4', null, 'Счёт на оплату'));

    // Ссылка на оплату — только защищённая https: иная ссылка от шлюза не открывается вовсе.
    if (invoice.payUrl && /^https:\/\//i.test(invoice.payUrl)) {
      const link = el('a', 'btn primary', 'Перейти к оплате');
      link.href = invoice.payUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      box.appendChild(link);
    }

    if (invoice.address) {
      box.append(
        row('Сеть', invoice.network || invoice.currency),
        row('Адрес', invoice.address, true),
        row('Сумма', `${invoice.payAmount} ${invoice.currency}`, true),
      );
    }

    box.append(
      row('Зачислится', `${money(invoice.amount)} ₽`),
      el('p', 'muted', 'Средства зачисляются автоматически после подтверждения платежа. ' +
        'Обычно это занимает несколько минут.'),
    );
    return box;
  }

  function row(label, value, copyable) {
    const node = el('div', 'invoice-row');
    node.append(el('span', 'invoice-label', label));
    const valueNode = el('code', 'invoice-value', String(value));
    node.appendChild(valueNode);
    if (copyable) {
      const copy = el('button', 'btn ghost small', 'Копировать');
      copy.type = 'button';
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(String(value));
          toast('Скопировано', 'success');
        } catch (error) {
          toast('Не удалось скопировать', 'error');
        }
      });
      node.appendChild(copy);
    }
    return node;
  }

  /* ---------- вывод ---------- */

  async function renderWithdraw() {
    const wrap = el('div', 'cashier-pane');
    wrap.appendChild(el('h3', null, 'Вывод средств'));

    let info = null;
    try {
      info = await Engine.api('/payments/withdraw-info');
    } catch (error) {
      wrap.appendChild(el('p', 'warn', error.message));
      return wrap;
    }

    const available = info.available || 0;
    wrap.append(
      el('p', 'muted', `Доступно к выводу: ${money(available)} ₽`),
    );

    if (info.wagerLeft > 0) {
      wrap.appendChild(el('p', 'warn',
        `Нужно отыграть ещё ${money(info.wagerLeft)} ₽ по бонусным условиям.`));
    }

    if (info.kycRequired) {
      wrap.appendChild(el('p', 'warn',
        'Для вывода нужна проверка личности. Отправьте документы через поддержку — ' +
        'это требование законодательства о противодействии отмыванию средств.'));
    }

    const amount = el('input', 'text-input');
    amount.type = 'number';
    amount.min = String(info.min || 1000);
    amount.placeholder = 'Сумма в рублях';

    const address = el('input', 'text-input');
    address.type = 'text';
    address.placeholder = info.addressPlaceholder || 'Адрес кошелька';

    const status = el('div', 'cashier-status');

    const submit = el('button', 'btn primary', 'Отправить заявку');
    submit.type = 'button';
    submit.addEventListener('click', async () => {
      const value = Math.round(Number(amount.value));
      if (!(value >= (info.min || 1000))) {
        toast(`Минимум для вывода — ${money(info.min || 1000)} ₽`, 'error');
        return;
      }
      if (!address.value.trim()) {
        toast('Укажите адрес кошелька', 'error');
        return;
      }
      submit.disabled = true;
      try {
        await Engine.api('/payments/withdraw', {
          method: 'POST',
          body: JSON.stringify({ amount: value, address: address.value.trim() }),
        });
        status.innerHTML = '';
        status.appendChild(el('p', 'success-text', 'Заявка принята. Обычно выплата уходит в течение суток.'));
        await Wallet.refresh();
      } catch (error) {
        status.innerHTML = '';
        status.appendChild(el('p', 'warn', error.message));
      }
      submit.disabled = false;
    });

    wrap.append(amount, address, submit, status);
    return wrap;
  }

  /* ---------- история ---------- */

  async function renderHistory() {
    const wrap = el('div', 'cashier-pane');
    wrap.appendChild(el('h3', null, 'Операции'));

    let items = [];
    try {
      const data = await Engine.api('/payments/transactions');
      items = data.transactions || [];
    } catch (error) {
      wrap.appendChild(el('p', 'warn', error.message));
      return wrap;
    }

    if (!items.length) {
      wrap.appendChild(el('p', 'muted', 'Операций пока не было.'));
      return wrap;
    }

    const table = el('div', 'tx-list');
    for (const item of items) {
      const node = el('div', `tx-row ${item.type}`);
      node.append(
        el('span', 'tx-type', item.type === 'deposit' ? 'Пополнение' : 'Вывод'),
        el('span', 'tx-amount', `${item.type === 'deposit' ? '+' : '−'}${money(item.amount)} ₽`),
        el('span', `tx-status ${item.status}`, statusLabel(item.status)),
        el('span', 'tx-date', new Date(item.createdAt).toLocaleString('ru-RU')),
      );
      table.appendChild(node);
    }
    wrap.appendChild(table);
    return wrap;
  }

  function statusLabel(status) {
    switch (status) {
      case 'pending': return 'В обработке';
      case 'paid': return 'Зачислено';
      case 'sent': return 'Выплачено';
      case 'rejected': return 'Отклонено';
      default: return status;
    }
  }

  return { open };
})();

if (typeof window !== 'undefined') window.Cashier = Cashier;
