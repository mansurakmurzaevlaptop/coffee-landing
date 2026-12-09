'use strict';

/* ===== Шапка: фон при прокрутке ===== */
const header = document.getElementById('header');
const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 40);
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

/* ===== Бургер-меню ===== */
const burger = document.getElementById('burger');
const nav = document.getElementById('nav');

function toggleMenu(open) {
  nav.classList.toggle('is-open', open);
  burger.classList.toggle('is-open', open);
  header.classList.toggle('menu-open', open);
  burger.setAttribute('aria-expanded', open);
}
burger.addEventListener('click', () => toggleMenu(!nav.classList.contains('is-open')));
nav.querySelectorAll('a').forEach(a => a.addEventListener('click', () => toggleMenu(false)));

/* ===== Вкладки меню ===== */
const tabs = document.querySelectorAll('.tab');
const panels = document.querySelectorAll('.panel');

tabs.forEach(tab => {
  tab.addEventListener('click', () => {
    tabs.forEach(t => {
      t.classList.remove('is-active');
      t.setAttribute('aria-selected', 'false');
    });
    panels.forEach(p => p.classList.remove('is-active'));
    tab.classList.add('is-active');
    tab.setAttribute('aria-selected', 'true');
    document.getElementById(tab.dataset.tab).classList.add('is-active');
  });
});

/* ===== Появление блоков при прокрутке ===== */
const revealObserver = new IntersectionObserver((entries, obs) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.classList.add('is-visible');
      obs.unobserve(entry.target);
    }
  });
}, { threshold: 0.12 });
document.querySelectorAll('.reveal').forEach(el => revealObserver.observe(el));

/* ===== Бронирование: интерактивная схема зала ===== */
(() => {
  const HOURS = Array.from({ length: 13 }, (_, i) => `${String(9 + i).padStart(2, '0')}:00`); // слоты 09:00–21:00
  const MAX_GUESTS = 6;
  const STORAGE_KEY = 'brewpoint:bookings';
  // Адрес Cloudflare Worker, который пересылает брони в Telegram (см. worker.js).
  // Пока строка пустая, бронь сохраняется только в браузере гостя.
  const BOOKING_ENDPOINT = 'https://brewpoint.mansurakmurzaevlaptop.workers.dev';
  // Демо-режим: часть столиков «занята» случайно (по сиду от даты и времени). На боевом сайте поставь false
  const SIMULATE_BUSY = true;

  // Столики: форма, число мест, расположение; x/y — координаты в системе viewBox схемы (800×560)
  const TABLES = [
    { id: 1,  shape: 'round',  seats: 2, x: 110, y: 110, place: 'у окна' },
    { id: 2,  shape: 'round',  seats: 2, x: 270, y: 110, place: 'у окна' },
    { id: 3,  shape: 'round',  seats: 2, x: 430, y: 110, place: 'у окна' },
    { id: 4,  shape: 'round',  seats: 2, x: 85,  y: 270, place: 'у окна' },
    { id: 5,  shape: 'square', seats: 4, x: 250, y: 270, place: 'в центре зала' },
    { id: 6,  shape: 'square', seats: 4, x: 420, y: 270, place: 'в центре зала' },
    { id: 7,  shape: 'square', seats: 4, x: 270, y: 430, place: 'у входа' },
    { id: 8,  shape: 'square', seats: 4, x: 580, y: 430, place: 'у бара' },
    { id: 9,  shape: 'sofa',   seats: 6, x: 610, y: 105, place: 'у окна' },
    { id: 10, shape: 'round',  seats: 2, x: 610, y: 300, place: 'у бара' }
  ];

  const $ = id => document.getElementById(id);
  const dateInput = $('bkDate'), slotsEl = $('bkSlots'), guestsOut = $('guestsOut'),
        minusBtn = $('guestsMinus'), plusBtn = $('guestsPlus'), svgEl = $('hallSvg'),
        layer = $('tablesLayer'), hall = $('hall'), tip = $('tooltip'), statusEl = $('bkStatus'),
        continueBtn = $('bkContinue'), cancelBtn = $('bkCancel'), modal = $('bookModal'),
        modalForm = $('modalForm'), modalTitle = $('modalTitle'), modalMeta = $('modalMeta'),
        modalDone = $('modalDone'), modalDoneText = $('modalDoneText'),
        nameInput = $('bkName'), phoneInput = $('bkPhone'), modalError = $('modalError');
  if (!svgEl) return;

  /* ---------- Утилиты ---------- */
  const pad = n => String(n).padStart(2, '0');
  const toISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const toMinutes = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const plural = (n, [one, few, many]) => {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    return m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? few : many;
  };
  const guestsText = n => `${n} ${plural(n, ['гость', 'гостя', 'гостей'])}`;
  const seatsText = n => `${n} ${plural(n, ['место', 'места', 'мест'])}`;
  const prettyDate = iso => new Date(`${iso}T00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', weekday: 'short' });

  // Детерминированный генератор случайных чисел: одна строка-сид даёт одну и ту же последовательность
  function xmur3(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return (h ^= h >>> 16) >>> 0; };
  }
  function mulberry32(a) {
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------- Хранилище броней: { "дата|время": { id стола: {...} } } ---------- */
  let bookings = {};
  try { bookings = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch (e) { bookings = {}; }
  const saveBookings = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(bookings)); } catch (e) { /* хранилище недоступно: брони живут до перезагрузки */ }
  };

  /* ---------- Состояние ---------- */
  const nowMinutes = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };
  const isPast = (date, time) => date === toISO(new Date()) && toMinutes(time) <= nowMinutes();

  const start = new Date();
  if (nowMinutes() >= toMinutes(HOURS[HOURS.length - 1])) start.setDate(start.getDate() + 1); // сегодня слотов уже нет
  const minDate = toISO(start);
  const end = new Date(start); end.setDate(end.getDate() + 60);
  const maxDate = toISO(end);

  const state = { date: minDate, time: null, guests: 2, selected: null };
  let notice = ''; // временное сообщение о решении администратора
  const serverBusy = {}; // реальные брони с сервера: { "дата|время": [номера столиков] }
  const firstFreeSlot = () => HOURS.find(h => !isPast(state.date, h)) || HOURS[0];
  state.time = firstFreeSlot();
  const slotKey = () => `${state.date}|${state.time}`;

  // Занятые «случайно» столики: сид зависит только от даты и времени, поэтому результат всегда одинаков
  function seededBusy() {
    const rand = mulberry32(xmur3(slotKey())());
    const hour = Number(state.time.slice(0, 2));
    const peak = (hour >= 12 && hour <= 14) || (hour >= 18 && hour <= 20);
    const chance = peak ? 0.6 : 0.35;
    const busy = TABLES.map(t => ({ id: t.id, roll: rand() })).filter(r => r.roll < chance);
    busy.sort((a, b) => b.roll - a.roll);
    while (TABLES.length - busy.length < 2) busy.shift(); // всегда оставляем минимум 2 свободных
    return new Set(busy.map(r => r.id));
  }

  /* ---------- Отрисовка схемы ---------- */
  const NS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs, parent) {
    const node = document.createElementNS(NS, tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
    if (parent) parent.appendChild(node);
    return node;
  }
  const chair = (p, x, y) => svg('rect', { class: 't-chair', x: x - 8, y: y - 8, width: 16, height: 16, rx: 5 }, p);

  function buildTable(t) {
    const g = svg('g', { class: 'table', transform: `translate(${t.x} ${t.y})`, tabindex: '0', role: 'button' }, layer);
    const hit = t.shape === 'sofa' ? [-105, -62, 210, 124] : [-52, -52, 104, 104]; // увеличенная зона нажатия для тапа
    svg('rect', { class: 't-hit', x: hit[0], y: hit[1], width: hit[2], height: hit[3] }, g);
    const body = svg('g', { class: 'table__body' }, g);

    if (t.shape === 'round') {
      chair(body, -40, 0); chair(body, 40, 0);
      svg('circle', { class: 't-top', r: 26 }, body);
    } else if (t.shape === 'square') {
      [[0, -42], [42, 0], [0, 42], [-42, 0]].forEach(([x, y]) => chair(body, x, y));
      svg('rect', { class: 't-top', x: -30, y: -30, width: 60, height: 60, rx: 10 }, body);
    } else { // диван на 6 мест: три подушки сверху, три снизу, стол между ними
      svg('rect', { class: 't-sofa', x: -95, y: -55, width: 190, height: 110, rx: 20 }, body);
      [-60, 0, 60].forEach(x => [-34, 34].forEach(y => svg('rect', { class: 't-chair', x: x - 25, y: y - 13, width: 50, height: 26, rx: 8 }, body)));
      svg('rect', { class: 't-top', x: -45, y: -13, width: 90, height: 26, rx: 9 }, body);
    }
    svg('text', { class: 't-label' }, body).textContent = t.id;
    t.el = g; t.body = body;
  }
  TABLES.forEach(buildTable);
  const byEl = g => TABLES.find(t => t.el === g);

  /* ---------- Рендер состояния ---------- */
  function render() {
    const busy = SIMULATE_BUSY ? seededBusy() : new Set();
    (serverBusy[slotKey()] || []).forEach(id => busy.add(id));
    const mine = bookings[slotKey()] || {};
    Object.keys(mine).forEach(id => busy.add(Number(id)));

    const sel = TABLES.find(t => t.id === state.selected);
    if (sel && (busy.has(sel.id) || sel.seats < state.guests)) state.selected = null;

    let free = 0, fit = 0;
    TABLES.forEach(t => {
      const isBusy = busy.has(t.id);
      t.mine = Boolean(mine[t.id]);
      t.status = isBusy ? 'busy' : t.seats < state.guests ? 'disabled' : state.selected === t.id ? 'selected' : 'free';
      t.el.setAttribute('class', `table is-${t.status}${t.mine ? ' is-mine' : ''}`);
      t.el.setAttribute('aria-disabled', t.status === 'busy' || t.status === 'disabled');
      t.el.setAttribute('aria-pressed', t.status === 'selected');
      const label = { free: 'свободен', busy: 'занят', selected: 'выбран', disabled: 'не подходит по числу мест' }[t.status];
      t.el.setAttribute('aria-label', `Столик ${t.id}, ${seatsText(t.seats)}, ${t.place}, ${label}`);
      if (!isBusy) free++;
      if (t.status === 'free' || t.status === 'selected') fit++;
    });

    const picked = TABLES.find(t => t.id === state.selected);
    const myIds = Object.keys(mine);
    let text;
    if (picked) text = `Выбран столик №${picked.id} (${seatsText(picked.seats)}, ${picked.place}) на ${prettyDate(state.date)}, ${state.time}.`;
    else if (myIds.length) text = myIds.map(id => `Ваша бронь: столик №${id} — ${mine[id].status === 'confirmed' ? 'подтверждена ✅' : 'ждёт подтверждения ⏳'}.`).join(' ');
    else if (!free) text = 'На это время все столики заняты — выберите другое время.';
    else if (!fit) text = `Для ${guestsText(state.guests)} свободных столиков нет — попробуйте другое время.`;
    else text = `Подходящих столиков: ${fit}. Выберите свободный на схеме.`;
    statusEl.textContent = (notice ? `${notice} ` : '') + text;

    continueBtn.hidden = !picked;
    cancelBtn.hidden = !Object.keys(mine).length;
  }

  function renderSlots() {
    slotsEl.innerHTML = '';
    HOURS.forEach(time => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = time;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', time === state.time);
      b.className = `chip${time === state.time ? ' is-active' : ''}`;
      b.disabled = isPast(state.date, time);
      b.addEventListener('click', () => { state.time = time; state.selected = null; renderSlots(); render(); });
      slotsEl.appendChild(b);
    });
  }

  /* ---------- Параметры: дата и гости ---------- */
  dateInput.min = minDate; dateInput.max = maxDate; dateInput.value = state.date;
  dateInput.addEventListener('change', () => {
    const v = dateInput.value;
    if (!v || v < minDate || v > maxDate) { dateInput.value = state.date; return; }
    state.date = v;
    if (isPast(state.date, state.time)) state.time = firstFreeSlot();
    state.selected = null;
    renderSlots(); render(); fetchBusy();
  });

  function setGuests(n) {
    state.guests = Math.min(MAX_GUESTS, Math.max(1, n));
    guestsOut.textContent = state.guests;
    minusBtn.disabled = state.guests === 1;
    plusBtn.disabled = state.guests === MAX_GUESTS;
    render();
  }
  minusBtn.addEventListener('click', () => setGuests(state.guests - 1));
  plusBtn.addEventListener('click', () => setGuests(state.guests + 1));

  /* ---------- Подсказка ---------- */
  let tipTimer;
  function showTip(t, autoHide) {
    const text = { free: 'Свободен', selected: 'Выбран', busy: t.mine ? 'Занят — ваша бронь' : 'Занят', disabled: `Не подходит для ${guestsText(state.guests)}` }[t.status];
    tip.innerHTML = `<strong>Столик №${t.id}</strong>${seatsText(t.seats)} · ${t.place}<em>${text}</em>`;
    const box = hall.getBoundingClientRect(), r = t.body.getBoundingClientRect();
    const half = tip.offsetWidth / 2;
    const x = Math.max(half + 4, Math.min(r.left + r.width / 2 - box.left, box.width - half - 4));
    const below = r.top - box.top < tip.offsetHeight + 20; // у верхнего края показываем подсказку под столиком
    tip.style.left = `${x}px`;
    tip.style.top = `${(below ? r.bottom : r.top) - box.top}px`;
    tip.classList.toggle('is-below', below);
    tip.classList.add('is-visible');
    clearTimeout(tipTimer);
    if (autoHide) tipTimer = setTimeout(hideTip, 2600);
  }
  function hideTip() { clearTimeout(tipTimer); tip.classList.remove('is-visible'); }
  window.addEventListener('resize', hideTip); // позиция подсказки зависит от ширины схемы

  /* ---------- Взаимодействие со схемой (мышь, тап, клавиатура) ---------- */
  function activate(t) {
    if (t.status === 'busy' || t.status === 'disabled') { showTip(t, true); return; } // на телефоне тап показывает подсказку
    state.selected = t.id;
    render();
    openModal(t);
  }
  svgEl.addEventListener('click', e => { const g = e.target.closest('.table'); if (g) activate(byEl(g)); });
  svgEl.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const g = e.target.closest('.table');
    if (g) { e.preventDefault(); activate(byEl(g)); }
  });
  svgEl.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch') return;
    const g = e.target.closest('.table');
    if (g) showTip(byEl(g));
  });
  svgEl.addEventListener('pointerout', e => {
    if (e.pointerType === 'touch') return;
    const g = e.target.closest('.table');
    if (g && !g.contains(e.relatedTarget)) hideTip();
  });
  svgEl.addEventListener('focusin', e => { const g = e.target.closest('.table'); if (g) showTip(byEl(g)); });
  svgEl.addEventListener('focusout', hideTip);

  continueBtn.addEventListener('click', () => {
    const t = TABLES.find(x => x.id === state.selected);
    if (t) openModal(t);
  });
  // Отмена своих броней на выбранный слот: сначала уведомляем сервер, затем освобождаем столики
  cancelBtn.addEventListener('click', async () => {
    const key = slotKey(), { date, time } = state;
    cancelBtn.disabled = true;
    cancelBtn.textContent = 'Отменяем…';
    try {
      for (const [id, b] of Object.entries(bookings[key] || {})) {
        const t = TABLES.find(x => x.id === Number(id));
        if (BOOKING_ENDPOINT && b.token) { // старые брони без токена снимаются только локально
          try { await sendBooking({ action: 'cancel', date, time, table: t.id, token: b.token }); }
          catch (err) { if (err.status !== 404) throw err; } // 404: на сервере бронь уже снята
        }
        delete bookings[key][id]; // убираем только те брони, отмена которых дошла до сервера
        saveBookings();
      }
      delete bookings[key];
      saveBookings();
      render();
      fetchBusy(date);
    } catch (err) {
      render();
      statusEl.textContent = 'Не удалось отменить бронь. Проверьте интернет и попробуйте ещё раз.';
    } finally {
      cancelBtn.disabled = false;
      cancelBtn.textContent = 'Отменить мои брони';
    }
  });

  /* ---------- Модальное окно ---------- */
  let modalTable = null;

  function setError(input, message) {
    const field = input.closest('.field');
    field.classList.toggle('has-error', Boolean(message));
    field.querySelector('.error').textContent = message || '';
    return !message;
  }

  function openModal(t) {
    modalTable = t;
    modalForm.reset();
    [nameInput, phoneInput].forEach(i => setError(i, ''));
    modalForm.hidden = false;
    modalDone.hidden = true;
    modalError.hidden = true;
    modalTitle.textContent = `Столик №${t.id}`;
    modalMeta.textContent = `${prettyDate(state.date)}, ${state.time} · ${guestsText(state.guests)}\n${seatsText(t.seats)}, ${t.place}`;
    modal.showModal();
    nameInput.focus();
  }

  modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.close()));
  modal.addEventListener('click', e => { if (e.target === modal) modal.close(); }); // клик по затемнению
  modal.addEventListener('close', () => { modalTable = null; hideTip(); });

  // Маска телефона: +7 (700) 123-45-67
  function formatPhone(raw) {
    let d = raw.replace(/\D/g, '');
    const hasPlus = raw.trim().startsWith('+');
    let prefixOnly = false;
    if (hasPlus) d = d.slice(1);                                  // код страны +7
    else if (d.length === 11 && /^[78]/.test(d)) d = d.slice(1);  // 8… или 7… при вставке полного номера
    else if (d.length === 1 && /[78]/.test(d)) { d = ''; prefixOnly = true; } // первая 7 или 8 — это код страны
    d = d.slice(0, 10);
    if (!d) return prefixOnly ? '+7 (' : '';
    let out = `+7 (${d.slice(0, 3)}`;
    if (d.length > 3) out += `) ${d.slice(3, 6)}`;
    if (d.length > 6) out += `-${d.slice(6, 8)}`;
    if (d.length > 8) out += `-${d.slice(8, 10)}`;
    return out;
  }
  phoneInput.addEventListener('input', () => { phoneInput.value = formatPhone(phoneInput.value); });

  const validateName = v => {
    if (!v.trim()) return 'Введите имя';
    if (v.trim().length < 2) return 'Имя слишком короткое';
    return /^[A-Za-zА-Яа-яЁёӘәІіҢңҒғҮүҰұҚқӨөҺһ\s-]+$/.test(v) ? '' : 'Только буквы';
  };
  const validatePhone = v => {
    if (!v.trim()) return 'Введите телефон';
    return v.replace(/\D/g, '').length === 11 ? '' : 'Введите номер полностью: +7 (700) 123-45-67';
  };
  nameInput.addEventListener('input', () => { if (nameInput.closest('.field').classList.contains('has-error')) setError(nameInput, validateName(nameInput.value)); });
  phoneInput.addEventListener('input', () => { if (phoneInput.closest('.field').classList.contains('has-error')) setError(phoneInput, validatePhone(phoneInput.value)); });

  // Отправка заявки на сервер; при ошибке выбрасывает исключение
  async function sendBooking(payload) {
    if (!BOOKING_ENDPOINT) return {};
    const res = await fetch(BOOKING_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const err = new Error(`HTTP ${res.status}`); err.status = res.status; throw err; }
    return data;
  }

  function showNotice(msg) {
    notice = msg;
    render();
    setTimeout(() => { if (notice === msg) { notice = ''; render(); } }, 12000);
  }

  // Узнаём, что решил администратор по броням этого гостя (кнопки в Telegram)
  async function syncStatuses() {
    if (!BOOKING_ENDPOINT) return;
    const open = [];
    Object.entries(bookings).forEach(([key, tables]) => Object.entries(tables).forEach(([id, b]) => {
      if (b.token && b.status !== 'confirmed') open.push({ key, id, b });
    }));
    if (!open.length) return;
    try {
      const { statuses } = await sendBooking({ action: 'status', tokens: open.map(o => o.b.token) });
      const news = [];
      open.forEach(({ key, id, b }) => {
        const st = statuses[b.token], [date, time] = key.split('|');
        if (st === 'confirmed') { b.status = 'confirmed'; news.push(`Бронь на столик №${id} подтверждена ✅`); }
        else if (st === 'rejected' || st === 'gone') {
          delete bookings[key][id];
          if (!Object.keys(bookings[key]).length) delete bookings[key];
          if (st === 'rejected') news.push(`Бронь на столик №${id} (${prettyDate(date)}, ${time}) отклонена.`);
        }
      });
      if (news.length || open.some(o => statuses[o.b.token] === 'gone')) { saveBookings(); news.length ? showNotice(news.join(' ')) : render(); }
    } catch (e) { /* нет связи: проверим при следующем обновлении */ }
  }

  // Реальные брони с сервера (Cloudflare D1) за выбранный день
  async function fetchBusy(date = state.date) {
    if (!BOOKING_ENDPOINT) return;
    try {
      const res = await fetch(`${BOOKING_ENDPOINT}/busy?date=${date}`, { cache: 'no-store' });
      if (!res.ok) return;
      const { busy } = await res.json();
      Object.keys(serverBusy).filter(k => k.startsWith(`${date}|`)).forEach(k => delete serverBusy[k]);
      Object.entries(busy || {}).forEach(([time, ids]) => { serverBusy[`${date}|${time}`] = ids; });
      if (date === state.date) render();
    } catch (e) { /* нет связи: показываем то, что известно локально */ }
  }

  const submitBtn = modalForm.querySelector('[type="submit"]');
  modalForm.addEventListener('submit', async e => {
    e.preventDefault();
    const okName = setError(nameInput, validateName(nameInput.value));
    const okPhone = setError(phoneInput, validatePhone(phoneInput.value));
    if (!okName || !okPhone || !modalTable) return;

    // Фиксируем данные брони до запроса
    const t = modalTable, key = slotKey(), { date, time, guests } = state;
    const name = nameInput.value.trim(), phone = phoneInput.value;

    modalError.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Отправляем…';
    let token = '';
    try {
      ({ token = '' } = await sendBooking({ action: 'book', name, phone, date, time, guests, table: t.id }));
    } catch (err) {
      if (err.status === 409) { // столик успел занять кто-то другой
        modal.close();
        fetchBusy(date).then(() => { statusEl.textContent = `Столик №${t.id} только что заняли. Выберите другой.`; });
        return;
      }
      modalError.textContent = err.status === 429
        ? 'На этот номер уже много активных броней. Позвоните нам.'
        : 'Не удалось отправить бронь. Проверьте интернет и попробуйте ещё раз или позвоните нам.';
      modalError.hidden = false;
      return;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Подтвердить бронь';
    }

    // Успех: столик становится занятым для этого слота
    bookings[key] = bookings[key] || {};
    bookings[key][t.id] = { name, phone, guests, token, status: 'pending', createdAt: Date.now() };
    saveBookings();

    modalDoneText.textContent = `${name}, заявка на столик №${t.id} (${prettyDate(date)}, ${time}) отправлена. Администратор подтвердит её, статус виден под схемой зала.`;
    modalForm.hidden = true;
    modalDone.hidden = false;
    state.selected = null;
    render();
    fetchBusy(date);
  });

  /* ---------- Старт ---------- */
  renderSlots();
  setGuests(2);
  const refresh = () => { fetchBusy(); syncStatuses(); };
  refresh();
  setInterval(refresh, 30000);               // подтягиваем чужие брони и решения администратора
  window.addEventListener('focus', refresh); // и при возврате на вкладку
})();

/* ===== Год в футере ===== */
document.getElementById('year').textContent = new Date().getFullYear();
