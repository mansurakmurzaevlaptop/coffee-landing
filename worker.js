/**
 * Cloudflare Worker Brew Point: брони в D1, уведомления и кнопки подтверждения в Telegram.
 * Привязка: DB — база D1 (schema.sql). Переменные: ALLOWED_ORIGIN, BOT_TOKEN (Secret), CHAT_ID (Secret), WEBHOOK_SECRET (Secret)
 *
 * GET  /busy?date=YYYY-MM-DD                                       → { busy: { "19:00": [1, 5] } }
 * POST { action: 'book', name, phone, date, time, guests, table }  → { ok, token }  (409 — столик занят)
 * POST { action: 'cancel', date, time, table, token }              → { ok }
 * POST { action: 'status', tokens: [...] }                         → { statuses: { token: pending|confirmed|rejected|gone } }
 * POST /telegram                                                   → вебхук Telegram (нажатия кнопок)
 */
const TABLES = {
  1: { seats: 2, place: 'у окна' },        2: { seats: 2, place: 'у окна' },
  3: { seats: 2, place: 'у окна' },        4: { seats: 2, place: 'у окна' },
  5: { seats: 4, place: 'в центре зала' }, 6: { seats: 4, place: 'в центре зала' },
  7: { seats: 4, place: 'у входа' },       8: { seats: 4, place: 'у бара' },
  9: { seats: 6, place: 'у окна' },        10: { seats: 2, place: 'у бара' }
};
const MAX_ACTIVE_PER_PHONE = 3; // сколько будущих броней можно держать на один номер
const TITLES = {
  book: '☕ <b>Новая бронь Brew Point</b>',
  cancel: '❌ <b>Бронь отменена — Brew Point</b>',
  confirmed: '✅ <b>Бронь подтверждена — Brew Point</b>',
  rejected: '🚫 <b>Бронь отклонена — Brew Point</b>'
};

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const almatyNow = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString(); // «настенное» время Алматы (UTC+5)
const details = (b, t) =>
  `👤 ${esc(b.name)}\n📞 ${esc(b.phone)}\n📅 ${esc(b.date)}, ${esc(b.time)}\n` +
  `🪑 Столик №${b.table} (мест: ${t.seats}, ${t.place})\n👥 Гостей: ${b.guests}`;

async function tg(env, method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
  });
  return res.ok;
}
const notify = (env, text, markup) =>
  tg(env, 'sendMessage', { chat_id: env.CHAT_ID, text, parse_mode: 'HTML', ...(markup && { reply_markup: markup }) });

// Нажатия кнопок «Подтвердить» / «Отклонить» приходят сюда от Telegram
async function handleTelegram(request, env) {
  if (!env.WEBHOOK_SECRET || request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.WEBHOOK_SECRET) {
    return new Response('Forbidden', { status: 403 });
  }
  const update = await request.json().catch(() => ({}));
  const cb = update.callback_query;
  if (cb && String(cb.message?.chat?.id) === String(env.CHAT_ID)) { // реагируем только на твой чат
    const [kind, idStr] = String(cb.data).split(':');
    const status = { ok: 'confirmed', no: 'rejected' }[kind];
    const id = Number(idStr);
    const chat = { chat_id: cb.message.chat.id, message_id: cb.message.message_id };
    if (status && Number.isInteger(id)) {
      const row = await env.DB
        .prepare("UPDATE bookings SET status = ? WHERE id = ? AND status = 'pending' RETURNING date, time, table_id, name, phone, guests")
        .bind(status, id).first();
      if (row) {
        const text = `${TITLES[status]}\n\n${details({ ...row, table: row.table_id }, TABLES[row.table_id])}`;
        await tg(env, 'editMessageText', { ...chat, text, parse_mode: 'HTML', reply_markup: { inline_keyboard: [] } });
        await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: status === 'confirmed' ? 'Бронь подтверждена' : 'Бронь отклонена' });
      } else { // бронь уже обработана или отменена гостем
        await tg(env, 'editMessageReplyMarkup', { ...chat, reply_markup: { inline_keyboard: [] } });
        await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'Эта бронь уже обработана или отменена', show_alert: true });
      }
    }
  }
  return new Response('ok'); // Telegram повторяет запрос, если ответ не 200
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/telegram') return handleTelegram(request, env);

    const cors = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin'
    };
    const reply = (data, status = 200) => new Response(JSON.stringify(data), {
      status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.headers.get('Origin') !== env.ALLOWED_ORIGIN) return reply({ ok: false }, 403);

    // Занятые столики на выбранный день (отклонённые брони столик не занимают)
    if (request.method === 'GET' && url.pathname === '/busy') {
      const date = url.searchParams.get('date') || '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return reply({ ok: false }, 400);
      const { results } = await env.DB.prepare("SELECT time, table_id FROM bookings WHERE date = ? AND status != 'rejected'").bind(date).all();
      const busy = {};
      results.forEach(r => (busy[r.time] = busy[r.time] || []).push(r.table_id));
      return reply({ ok: true, busy });
    }
    if (request.method !== 'POST') return reply({ ok: false }, 405);

    let d;
    try { d = await request.json(); } catch (e) { return reply({ ok: false }, 400); }
    const action = d.action || 'book';

    // Статусы броней гостя (по его секретным токенам)
    if (action === 'status') {
      const tokens = (Array.isArray(d.tokens) ? d.tokens : []).filter(t => typeof t === 'string' && t.length >= 8 && t.length <= 64).slice(0, 20);
      const statuses = {};
      tokens.forEach(t => (statuses[t] = 'gone'));
      if (tokens.length) {
        const { results } = await env.DB
          .prepare(`SELECT token, status FROM bookings WHERE token IN (${tokens.map(() => '?').join(',')})`).bind(...tokens).all();
        results.forEach(r => (statuses[r.token] = r.status));
      }
      return reply({ ok: true, statuses });
    }

    // Проверка данных на сервере: фронтенду доверять нельзя
    const table = TABLES[d.table];
    const hour = Number(String(d.time).slice(0, 2));
    if (!table || !/^\d{4}-\d{2}-\d{2}$/.test(d.date) || !/^\d{2}:00$/.test(d.time) || hour < 9 || hour > 21) return reply({ ok: false }, 400);

    // Отмена брони: нужен токен, который получил тот, кто бронировал
    if (action === 'cancel') {
      if (typeof d.token !== 'string' || d.token.length < 8 || d.token.length > 64) return reply({ ok: false }, 400);
      const row = await env.DB
        .prepare('DELETE FROM bookings WHERE date = ? AND time = ? AND table_id = ? AND token = ? RETURNING name, phone, guests')
        .bind(d.date, d.time, d.table, d.token).first();
      if (!row) return reply({ ok: false }, 404);
      await notify(env, `${TITLES.cancel}\n\n${details({ ...row, date: d.date, time: d.time, table: d.table }, table)}`);
      return reply({ ok: true });
    }
    if (action !== 'book') return reply({ ok: false }, 400);

    const now = almatyNow(), today = now.slice(0, 10);
    const lastDay = new Date(Date.parse(today) + 61 * 86400000).toISOString().slice(0, 10);
    const valid =
      typeof d.name === 'string' && d.name.trim().length >= 2 && d.name.length <= 60 &&
      typeof d.phone === 'string' && d.phone.replace(/\D/g, '').length === 11 && d.phone.length <= 25 &&
      Number.isInteger(d.guests) && d.guests >= 1 && d.guests <= table.seats &&
      `${d.date}T${d.time}` > now.slice(0, 16) && d.date <= lastDay;
    if (!valid) return reply({ ok: false }, 400);

    const { n } = await env.DB
      .prepare("SELECT COUNT(*) AS n FROM bookings WHERE phone = ? AND date >= ? AND status != 'rejected'").bind(d.phone, today).first();
    if (n >= MAX_ACTIVE_PER_PHONE) return reply({ ok: false, error: 'limit' }, 429);

    // Бронируем: уникальный индекс не даст занять столик дважды
    const token = crypto.randomUUID();
    let id;
    try {
      ({ id } = await env.DB
        .prepare('INSERT INTO bookings (date, time, table_id, name, phone, guests, token) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
        .bind(d.date, d.time, d.table, d.name.trim(), d.phone, d.guests, token).first());
    } catch (e) {
      return String(e.message).includes('UNIQUE') ? reply({ ok: false, error: 'taken' }, 409) : reply({ ok: false }, 500);
    }

    // Заявка уходит в Telegram с кнопками; без уведомления бронь не принимается
    const markup = { inline_keyboard: [[
      { text: '✅ Подтвердить', callback_data: `ok:${id}` },
      { text: '❌ Отклонить', callback_data: `no:${id}` }
    ]] };
    const sent = await notify(env, `${TITLES.book}\n\n${details({ ...d, name: d.name.trim() }, table)}`, markup);
    if (!sent) {
      await env.DB.prepare('DELETE FROM bookings WHERE id = ?').bind(id).run();
      return reply({ ok: false }, 502);
    }
    return reply({ ok: true, token });
  }
};
