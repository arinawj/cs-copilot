// 공개 링크 비용 보호: IP당 시간당 호출 수 + 인스턴스당 하루 상한 (환경변수로 조정)
const perIp = new Map();
let day = new Date().toISOString().slice(0, 10);
let dayCount = 0;

export function allow(ip) {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) { day = today; dayCount = 0; perIp.clear(); }
  const dailyCap = Number(process.env.DAILY_CAP || 400);
  const ipCap = Number(process.env.IP_HOURLY_CAP || 40);
  if (dayCount >= dailyCap) return { ok: false, reason: '오늘 시연 호출 한도를 넘었습니다. 내일 다시 시도해 주세요.' };
  const now = Date.now();
  const arr = (perIp.get(ip) || []).filter(t => now - t < 3600e3);
  if (arr.length >= ipCap) return { ok: false, reason: '호출이 너무 잦습니다. 잠시 후 다시 시도해 주세요.' };
  arr.push(now); perIp.set(ip, arr); dayCount++;
  return { ok: true };
}
