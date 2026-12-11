// 에이전트가 쓰는 읽기 전용 도구. 실제 운영에서는 예약 조회 API·규정 DB로 교체.
// 쓰기(변경·환불 실행) 도구는 의도적으로 제공하지 않는다.

const DEFS = {
  lookup_record: {
    name: 'lookup_record',
    description: '예약번호(또는 고객/파트너 ID)로 결제·발권·정산 상태 등 원천 기록을 조회한다.',
    input_schema: { type: 'object', properties: { record_id: { type: 'string' } }, required: ['record_id'] },
  },
  search_policy: {
    name: 'search_policy',
    description: '운임 규정·회사 SOP를 검색한다. 항공사/회사명과 상황 키워드를 넣는다.',
    input_schema: { type: 'object', properties: {
      query: { type: 'string', description: '예: 날짜 변경 수수료, 결항 환불, 결제 발권' },
      carrier: { type: 'string', description: '항공사/회사명(선택)' },
      fare: { type: 'string', description: '운임 종류(선택)' },
    }, required: ['query'] },
  },
  search_flights: {
    name: 'search_flights',
    description: '노선의 날짜별 좌석과 운임 차액을 조회한다. flex_days 만큼 앞뒤 날짜도 함께 조회한다.',
    input_schema: { type: 'object', properties: {
      route: { type: 'string', description: '예: ICN→CJU' },
      date: { type: 'string', description: 'YYYY-MM-DD' },
      flex_days: { type: 'integer', description: '앞뒤로 함께 볼 일수(0~2)' },
    }, required: ['route', 'date'] },
  },
  get_flight_status: {
    name: 'get_flight_status',
    description: '항공사 공식 운항 상태(정상/지연/결항)를 조회한다. flight에는 편명(예: SB204)을 넣는다. 예약번호(TW-...)가 아니다. 편명은 lookup_record 결과의 flight 필드에 있다.',
    input_schema: { type: 'object', properties: {
      flight: { type: 'string' }, date: { type: 'string', description: 'YYYY-MM-DD' },
    }, required: ['flight', 'date'] },
  },
};

export const SUBMIT_FINDINGS = {
  name: 'submit_findings',
  description: '조사를 마치고 확인된 사실·체크리스트·미확인 사항을 제출한다. 반드시 마지막에 한 번 호출.',
  input_schema: {
    type: 'object',
    properties: {
      facts: { type: 'array', items: { type: 'object', properties: {
        text: { type: 'string' }, source: { type: 'string', description: '도구 결과의 출처 ID(예: POL-HB-STD, TW-24B3302)' },
      }, required: ['text', 'source'] } },
      checklist: { type: 'array', items: { type: 'object', properties: {
        item: { type: 'string' }, status: { type: 'string', enum: ['done', 'todo', 'blocked'] },
      }, required: ['item', 'status'] } },
      unknowns: { type: 'array', items: { type: 'string' } },
    },
    required: ['facts', 'checklist'],
  },
};

export function toolDefs(domain) {
  return domain.enabledTools.map(n => DEFS[n]).filter(Boolean);
}

function norm(s) { return String(s || '').replace(/\s|->|→|-/g, '').toUpperCase(); }

function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function runTool(domain, name, input) {
  switch (name) {
    case 'lookup_record': {
      const id = String(input.record_id || '').trim().toUpperCase();
      const rec = domain.records?.[id];
      return rec ? { found: true, source: id, ...rec } : { found: false, record_id: id, note: '해당 ID의 기록이 없습니다. 고객에게 번호를 다시 확인해야 합니다.' };
    }
    case 'search_policy': {
      const q = `${input.query || ''} ${input.carrier || ''} ${input.fare || ''}`.toLowerCase();
      const words = q.split(/[\s,·/]+/).filter(w => w.length >= 2);
      const scored = domain.policies.map(p => {
        const hay = `${p.carrier} ${p.fare} ${p.type} ${p.text}`.toLowerCase();
        let score = words.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0);
        if (input.carrier && hay.includes(String(input.carrier).toLowerCase())) score += 2;
        if (input.fare && hay.includes(String(input.fare).toLowerCase())) score += 2;
        return { p, score };
      }).filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
      return { results: scored.map(x => ({ source: x.p.id, carrier: x.p.carrier, fare: x.p.fare, type: x.p.type, text: x.p.text })) };
    }
    case 'search_flights': {
      const routeKey = Object.keys(domain.inventory || {}).find(k => norm(k) === norm(input.route));
      if (!routeKey) return { route: input.route, error: '노선 재고 정보 없음' };
      const flex = Math.max(0, Math.min(2, Number(input.flex_days ?? 1)));
      const days = [];
      for (let i = -flex; i <= flex; i++) {
        const d = addDays(input.date, i);
        days.push({ date: d, flights: domain.inventory[routeKey][d] || [] });
      }
      return { route: routeKey, source: `INVENTORY:${routeKey}`, days };
    }
    case 'get_flight_status': {
      const key = `${String(input.flight).toUpperCase()}@${input.date}`;
      const st = domain.flightStatus?.[key];
      if (st) return { flight: input.flight, date: input.date, source: st.source, ...st };
      if (/^[A-Z]{2}-/.test(String(input.flight).toUpperCase())) {
        return { flight: input.flight, status: 'INPUT_ERROR', note: '예약번호가 입력되었습니다. lookup_record 결과의 편명(flight)과 날짜로 다시 조회하세요.' };
      }
      return { flight: input.flight, date: input.date, status: 'UNKNOWN', note: '공식 운항 정보 없음 — 결항/정상 운항 어느 쪽도 확정 불가(정상 운항이라고 안내하면 안 됨)' };
    }
    default:
      return { error: `허용되지 않은 도구: ${name}` };
  }
}
