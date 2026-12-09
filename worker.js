/**
 * Cloudflare Worker: принимает заявку с сайта Brew Point и отправляет её в Telegram.
 * Переменные (Settings → Variables and Secrets):
 *   ALLOWED_ORIGIN — https://mansurakmurzaevlaptop.github.io  (обычная переменная)
 *   BOT_TOKEN      — токен бота от @BotFather                 (Secret)
 *   CHAT_ID        — id чата, куда слать заявки               (Secret)
 */
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin'
    };
    const reply = (ok, status) => new Response(JSON.stringify({ ok }), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST' || request.headers.get('Origin') !== env.ALLOWED_ORIGIN) return reply(false, 403);

    let d;
    try { d = await request.json(); } catch (e) { return reply(false, 400); }

    // Проверка данных на сервере: фронтенду доверять нельзя
    const action = d.action || 'book';
    const hour = Number(String(d.time).slice(0, 2));
    const valid =
      (action === 'book' || action === 'cancel') &&
      typeof d.name === 'string' && d.name.trim().length >= 2 && d.name.length <= 60 &&
      typeof d.phone === 'string' && d.phone.replace(/\D/g, '').length === 11 &&
      /^\d{4}-\d{2}-\d{2}$/.test(d.date) &&
      /^\d{2}:00$/.test(d.time) && hour >= 9 && hour <= 21 &&
      Number.isInteger(d.guests) && d.guests >= 1 && d.guests <= 6 &&
      Number.isInteger(d.table) && d.table >= 1 && d.table <= 10;
    if (!valid) return reply(false, 400);

    const title = action === 'cancel' ? '❌ <b>Бронь отменена — Brew Point</b>' : '☕ <b>Новая бронь Brew Point</b>';
    const text =
      `${title}\n\n` +
      `👤 ${esc(d.name.trim())}\n📞 ${esc(d.phone)}\n` +
      `📅 ${esc(d.date)}, ${esc(d.time)}\n` +
      `🪑 Столик №${d.table} (мест: ${esc(d.seats)}, ${esc(d.place)})\n` +
      `👥 Гостей: ${d.guests}`;

    const tg = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: env.CHAT_ID, text, parse_mode: 'HTML' })
    });
    return reply(tg.ok, tg.ok ? 200 : 502);
  }
};
