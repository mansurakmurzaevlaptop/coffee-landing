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

/* ===== Форма бронирования ===== */
const form = document.getElementById('bookingForm');
const success = document.getElementById('formSuccess');
const dateInput = form.elements.date;

// Нельзя выбрать прошедшую дату
const today = new Date();
const todayStr = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().split('T')[0];
dateInput.min = todayStr;

function setError(input, message) {
  const field = input.closest('.field');
  field.classList.toggle('has-error', Boolean(message));
  field.querySelector('.error').textContent = message || '';
  return !message;
}

// Правила проверки каждого поля
const validators = {
  name(v) {
    if (!v.trim()) return 'Введите имя';
    if (v.trim().length < 2) return 'Имя слишком короткое';
    if (!/^[A-Za-zА-Яа-яЁёӘәІіҢңҒғҮүҰұҚқӨөҺһ\s-]+$/.test(v)) return 'Только буквы';
    return '';
  },
  phone(v) {
    const digits = v.replace(/\D/g, '');
    if (!v.trim()) return 'Введите телефон';
    if (!/^[78]\d{10}$/.test(digits)) return 'Формат: +7 700 123 45 67';
    return '';
  },
  date(v) {
    if (!v) return 'Выберите дату';
    if (v < todayStr) return 'Дата уже прошла';
    return '';
  },
  time(v) {
    if (!v) return 'Выберите время';
    if (v < '08:00' || v > '21:30') return 'Мы работаем с 08:00 до 22:00';
    if (form.elements.date.value === todayStr) {
      const now = String(today.getHours()).padStart(2, '0') + ':' + String(today.getMinutes()).padStart(2, '0');
      if (v <= now) return 'Это время уже прошло';
    }
    return '';
  }
};

function validateField(input) {
  return setError(input, validators[input.name](input.value));
}

// Проверка «на лету» после ухода с поля
Object.keys(validators).forEach(name => {
  const input = form.elements[name];
  input.addEventListener('blur', () => validateField(input));
  input.addEventListener('input', () => {
    if (input.closest('.field').classList.contains('has-error')) validateField(input);
  });
});

form.addEventListener('submit', e => {
  e.preventDefault();
  success.hidden = true;

  const results = Object.keys(validators).map(name => validateField(form.elements[name]));
  if (results.includes(false)) return;

  // Здесь можно отправить данные на сервер через fetch()
  const { name, date, time } = form.elements;
  success.textContent = `Спасибо, ${name.value.trim()}! Столик на ${date.value} в ${time.value} забронирован. Мы вам перезвоним.`;
  success.hidden = false;
  form.reset();
});

/* ===== Год в футере ===== */
document.getElementById('year').textContent = new Date().getFullYear();
