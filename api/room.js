// 상담방: 고객(휴대폰) ↔ 상담원 화면 사이 메시지 전달
// POST {action:'create'} → {room}
// POST {action:'send', room, from:'customer'|'agent', text, kind?} → {ok, n}
// GET  ?room=XXXXXX&since=N → {events, n}
import { storeEnabled, redis } from '../lib/store.js';

const TTL = 60 * 60 * 24; // 하루 뒤 자동 삭제
const sendLog = new Map();

function okRoom(r) { return /^[A-Z0-9]{6}$/.test(String(r || '')); }

function sendAllowed(ip) {
  const now = Date.now();
  const arr = (sendLog.get(ip) || []).filter(t => now - t < 3600e3);
  if (arr.length >= 150) return false;
  arr.push(now); sendLog.set(ip, arr);
  return true;
}

export default async function handler(req, res) {
  if (!storeEnabled()) return res.status(200).json({ ok: false, error: 'storage_not_configured' });
  try {
    if (req.method === 'GET') {
      const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
      const room = String(q.room || '').toUpperCase();
      if (!okRoom(room)) return res.status(400).json({ ok: false, error: 'bad room' });
      const since = Math.max(0, Number(q.since || 0));
      const exists = await redis('EXISTS', `room:${room}:meta`);
      if (!exists) return res.status(404).json({ ok: false, error: '상담방이 없거나 만료되었습니다' });
      const items = await redis('LRANGE', `room:${room}:msgs`, String(since), '-1');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ ok: true, events: items.map(s => JSON.parse(s)), n: since + items.length });
    }
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'local';
    if (body.action === 'create') {
      const room = Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
      await redis('SET', `room:${room}:meta`, JSON.stringify({ created: Date.now() }), 'EX', String(TTL));
      return res.status(200).json({ ok: true, room });
    }
    if (body.action === 'send') {
      const room = String(body.room || '').toUpperCase();
      if (!okRoom(room)) return res.status(400).json({ ok: false, error: 'bad room' });
      if (!['customer', 'agent'].includes(body.from)) return res.status(400).json({ ok: false, error: 'bad from' });
      const text = String(body.text || '').trim().slice(0, 600);
      if (!text) return res.status(400).json({ ok: false, error: 'empty' });
      if (!sendAllowed(ip)) return res.status(429).json({ ok: false, error: '메시지를 너무 자주 보냈습니다' });
      const exists = await redis('EXISTS', `room:${room}:meta`);
      if (!exists) return res.status(404).json({ ok: false, error: '상담방이 없거나 만료되었습니다' });
      const ev = { from: body.from, text, kind: String(body.kind || '').slice(0, 20), ts: Date.now() };
      const n = await redis('RPUSH', `room:${room}:msgs`, JSON.stringify(ev));
      await redis('EXPIRE', `room:${room}:msgs`, String(TTL));
      return res.status(200).json({ ok: true, n });
    }
    return res.status(400).json({ ok: false, error: 'unknown action' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, error: String(e.message || e).slice(0, 160) });
  }
}
