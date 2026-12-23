'use strict';

/* Простые модальные окна: заголовок, произвольное содержимое, закрытие по Esc и фону. */

const Modal = (() => {
  let overlay = null;

  function close() {
    if (!overlay) return;
    overlay.classList.add('closing');
    const node = overlay;
    overlay = null;
    setTimeout(() => node.remove(), 180);
    document.removeEventListener('keydown', onKey);
  }

  function onKey(event) {
    if (event.key === 'Escape') close();
  }

  function show(title, content, options) {
    close();

    overlay = document.createElement('div');
    overlay.className = 'modal-overlay';

    const box = document.createElement('div');
    box.className = `modal${options && options.wide ? ' wide' : ''}`;

    const header = document.createElement('div');
    header.className = 'modal-header';

    const heading = document.createElement('h2');
    heading.textContent = title;

    const closeButton = document.createElement('button');
    closeButton.className = 'modal-close';
    closeButton.type = 'button';
    closeButton.setAttribute('aria-label', 'Закрыть');
    closeButton.innerHTML = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    closeButton.addEventListener('click', close);

    header.append(heading, closeButton);

    const body = document.createElement('div');
    body.className = 'modal-body';
    if (typeof content === 'string') body.innerHTML = content;
    else body.appendChild(content);

    box.append(header, body);
    overlay.appendChild(box);
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close();
    });

    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey);
    return { close, body };
  }

  return { show, close };
})();

if (typeof window !== 'undefined') window.Modal = Modal;
