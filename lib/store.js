// 상담방 메시지 보관(Upstash Redis REST). 설정이 없으면 상담방 기능만 꺼지고 나머지는 그대로 동작.
const URL_ = () => process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
const TOKEN = () => process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';

// 로컬 개발용 메모리 저장소 (FAKE_STORE=1)
const mem = new Map();
function fake(cmd, key, ...a) {
  switch (cmd) {
    case 'SET': mem.set(key, a[0]); return 'OK';
    case 'EXISTS': return mem.has(key) ? 1 : 0;
    case 'GET': return mem.get(key) ?? null;
    case 'LPUSH': { const l = mem.get(key) || []; l.unshift(...a); mem.set(key, l); return l.length; }
    case 'RPUSH': { const l = mem.get(key) || []; l.push(...a); mem.set(key, l); return l.length; }
    case 'LRANGE': { const l = mem.get(key) || []; const end = Number(a[1]); return l.slice(Number(a[0]), end < 0 ? undefined : end + 1); }
    case 'EXPIRE': return 1;
    default: throw new Error('fake store: ' + cmd);
  }
}

export function storeEnabled() {
  return process.env.FAKE_STORE === '1' || Boolean(URL_() && TOKEN());
}

export async function redis(...cmd) {
  if (process.env.FAKE_STORE === '1') return fake(...cmd);
  const res = await fetch(URL_(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN()}`, 'content-type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const json = await res.json();
  if (json.error) throw new Error(json.error);
  return json.result;
}
