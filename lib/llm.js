// Claude Messages API 호출 (재시도·타임아웃·호출 기록 포함)
// MOCK_LLM=1 이면 API 없이 규칙 기반 가짜 응답으로 동작(로컬 개발·테스트용)
import { mockRespond } from './mock.js';

const API_URL = 'https://api.anthropic.com/v1/messages';

export function modelName() {
  return process.env.CLAUDE_MODEL || 'claude-haiku-4-5';
}

export function isMock() {
  return process.env.MOCK_LLM === '1' || !process.env.ANTHROPIC_API_KEY;
}

/**
 * @param {object} p
 * @param {string} p.system
 * @param {Array} p.messages
 * @param {Array} [p.tools]
 * @param {object} [p.toolChoice]
 * @param {number} [p.maxTokens]
 * @param {object} ctx  { events: [], usage: {input,output,calls} }
 */
export async function callClaude(p, ctx) {
  if (isMock()) {
    ctx.usage.calls += 1;
    return mockRespond(p);
  }
  const body = {
    model: modelName(),
    max_tokens: p.maxTokens || 900,
    system: p.system,
    messages: p.messages,
    temperature: p.temperature ?? 0.4,
  };
  if (p.tools) body.tools = p.tools;
  if (p.toolChoice) body.tool_choice = p.toolChoice;

  const maxAttempts = 3;
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 25000);
    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': process.env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify(body),
        signal: ac.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = await res.json();
        ctx.usage.calls += 1;
        ctx.usage.input += json.usage?.input_tokens || 0;
        ctx.usage.output += json.usage?.output_tokens || 0;
        if (attempt > 1) ctx.events.push({ type: 'recovered', attempt, note: `재시도 ${attempt - 1}회 후 복구` });
        return json;
      }
      const text = await res.text();
      lastErr = new Error(`Claude API ${res.status}: ${text.slice(0, 200)}`);
      const retryable = [408, 429, 500, 502, 503, 529].includes(res.status);
      ctx.events.push({ type: 'api_error', attempt, status: res.status, retryable });
      if (!retryable) break;
    } catch (e) {
      clearTimeout(timer);
      lastErr = e;
      ctx.events.push({ type: 'api_error', attempt, status: e.name === 'AbortError' ? 'timeout' : 'network', retryable: true });
    }
    await new Promise(r => setTimeout(r, 800 * attempt));
  }
  throw lastErr;
}

export function toolInput(resp, name) {
  const block = (resp.content || []).find(b => b.type === 'tool_use' && (!name || b.name === name));
  return block ? block.input : null;
}
