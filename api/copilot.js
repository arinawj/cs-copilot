// POST /api/copilot  — 상담 1건의 상태를 받아 판단·조사·초안·검증 결과를 돌려준다
import { getDomain } from '../config/index.js';
import { runCopilot } from '../lib/pipeline.js';
import { allow } from '../lib/ratelimit.js';

export const config = { maxDuration: 60 };

function clean(conv) {
  const msgs = Array.isArray(conv?.messages) ? conv.messages.slice(-30) : [];
  return {
    id: String(conv?.id || ''),
    customer: String(conv?.customer || '').slice(0, 40),
    lang: String(conv?.lang || 'ko').slice(0, 5),
    booking_id: String(conv?.booking_id || '').slice(0, 20),
    verified_facts: Array.isArray(conv?.verified_facts) ? conv.verified_facts.slice(0, 10) : [],
    issue_log: Array.isArray(conv?.issue_log) ? conv.issue_log.slice(-30) : [],
    messages: msgs.map(m => ({ role: m.role === 'customer' ? 'customer' : 'agent', kind: m.kind || '', text: String(m.text || '').slice(0, 600) })),
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'local';
  const gate = allow(ip);
  if (!gate.ok) return res.status(429).json({ ok: false, error: gate.reason });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const domain = getDomain(body.domain);
    const conv = clean(body.conversation);
    if (!conv.messages.length || conv.messages[conv.messages.length - 1].role !== 'customer') {
      return res.status(400).json({ ok: false, error: '마지막 메시지가 고객 메시지여야 합니다' });
    }
    const opts = body.options || {};
    const result = await runCopilot(domain, conv, {
      avoid: Array.isArray(opts.avoid) ? opts.avoid.slice(0, 5).map(s => String(s).slice(0, 600)) : [],
      reuse: opts.reuse,
      useRules: opts.useRules !== false,
    });
    res.status(200).json(result);
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, error: '초안 생성 실패: ' + (e.message || e).toString().slice(0, 200), fallback: '상담원이 직접 확인해 주세요. 대기 안내는 계속 사용할 수 있습니다.' });
  }
}
