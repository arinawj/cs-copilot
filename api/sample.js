// 상담 기록 저장/불러오기 — 시연·실사용 기록을 고정 링크로 보관
// POST {action:'save', title, data} → {id}
// GET  ?id=XXXXXXXX → {data}
// GET  ?list=1 → {items:[{id,title,ts,convs,drafts}]}
import { storeEnabled, redis } from '../lib/store.js';

const MAX_BYTES = 900_000;
const saveLog = new Map();

export default async function handler(req, res) {
  if (!storeEnabled()) return res.status(200).json({ ok: false, error: 'storage_not_configured' });
  try {
    if (req.method === 'GET') {
      const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
      res.setHeader('Cache-Control', 'no-store');
      if (q.list) {
        const items = await redis('LRANGE', 'samples:index', '0', '49');
        return res.status(200).json({ ok: true, items: items.map(s => JSON.parse(s)) });
      }
      const id = String(q.id || '');
      if (!/^[a-z0-9]{8}$/.test(id)) return res.status(400).json({ ok: false, error: 'bad id' });
      const raw = await redis('GET', `sample:${id}`);
      if (!raw) return res.status(404).json({ ok: false, error: '저장된 기록이 없습니다' });
      return res.status(200).json({ ok: true, data: JSON.parse(raw) });
    }
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    if (body.action !== 'save') return res.status(400).json({ ok: false, error: 'unknown action' });
    const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'local';
    const now = Date.now();
    const arr = (saveLog.get(ip) || []).filter(t => now - t < 3600e3);
    if (arr.length >= 30) return res.status(429).json({ ok: false, error: '저장이 너무 잦습니다' });
    arr.push(now); saveLog.set(ip, arr);

    const json = JSON.stringify(body.data || {});
    if (json.length > MAX_BYTES) return res.status(413).json({ ok: false, error: '기록이 너무 큽니다' });
    const id = Array.from({ length: 8 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 31)]).join('');
    await redis('SET', `sample:${id}`, json);
    const meta = {
      id, ts: now, title: String(body.title || '').slice(0, 80) || '상담 기록',
      convs: Number(body.data?.convs?.length || 0), drafts: Number(body.data?.stats?.drafts || 0), sent: Number(body.data?.stats?.sent || 0),
    };
    await redis('LPUSH', 'samples:index', JSON.stringify(meta));
    return res.status(200).json({ ok: true, id });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, error: String(e.message || e).slice(0, 160) });
  }
}
