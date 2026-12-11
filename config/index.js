import ota from './ota.js';
import moad from './moad.js';

export const DOMAINS = { ota, moad };

export function getDomain(id) {
  return DOMAINS[id] || DOMAINS.ota;
}

// 화면에 내려 줄 공개 정보(정책 원문 등 내부 데이터는 제외)
export function publicDomain(d) {
  return {
    id: d.id, name: d.name, brand: d.brand, scenarioNow: d.scenarioNow,
    slaSeconds: d.slaSeconds, congestionThreshold: d.congestionThreshold,
    holding: d.holding, congestion: d.congestion,
    conversations: d.conversations, incomingChats: d.incomingChats,
    rules: d.rules, enabledTools: d.enabledTools,
    domains: Object.values(DOMAINS).map(x => ({ id: x.id, name: x.name, brand: x.brand })),
  };
}
