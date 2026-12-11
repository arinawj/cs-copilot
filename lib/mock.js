// API 키 없이 흐름을 점검하기 위한 가짜 LLM 응답 (실제 서비스에서는 사용하지 않음)
let seq = 0;
const tu = (name, input) => ({ content: [{ type: 'tool_use', id: `mock_${++seq}`, name, input }], usage: {} });

function lastCustomer(text) {
  const lines = String(text).split('\n').filter(l => l.startsWith('[고객]'));
  return (lines[lines.length - 1] || '').replace('[고객] ', '');
}

function userText(p) {
  const m = p.messages[0];
  return typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
}

export function mockRespond(p) {
  const forced = p.toolChoice?.name;
  const toolNames = (p.tools || []).map(t => t.name);
  const u = userText(p);

  if (forced === 'report_triage') {
    const msg = lastCustomer(u);
    const prev = (u.match(/\[기존 쟁점 키\] (.*)/) || [])[1] || '';
    let intent = 'OTHER', key = 'GENERAL';
    if (/결제|발권|항공권이 안|돈|카드/.test(msg)) { intent = 'PAYMENT_DISPUTE'; key = 'PAYMENT_DISPUTE'; }
    if (/바꾸|변경|내일로|다음 ?날/.test(msg)) { intent = 'CHANGE_REQUEST'; key = 'DATE_CHANGE'; }
    if (/cancel|결항|취소됐/i.test(msg)) { intent = 'FLIGHT_DISRUPTION'; key = 'FLIGHT_CANCELLED'; }
    if (/광고비|정산|사진/.test(msg)) { intent = 'SETTLEMENT_DISPUTE'; key = 'SETTLEMENT_DISPUTE'; }
    if (/등록|가입/.test(msg)) { intent = 'REGISTRATION'; key = 'REGISTRATION'; }
    if (/견적|광고하면/.test(msg)) { intent = 'ADVERTISER_INQUIRY'; key = 'AD_INQUIRY'; }
    if (/^(네|넵|알겠|ok|okay)[\s.!~]*(기다릴게요|알겠습니다)?[.!~]*$/i.test(msg.trim())) { intent = 'ACK_ONLY'; }
    const newEv = /승인번호\s?\d{4,}|영수증|캡처|내역 첨부/.test(msg);
    return tu('report_triage', {
      language: /[a-zA-Z]{4,}/.test(msg) && !/[가-힣]/.test(msg) ? 'en' : 'ko',
      intent, issue_key: key,
      relation: prev.includes(key) ? 'SAME_ISSUE' : 'NEW_ISSUE',
      new_evidence: newEv, evidence_detail: newEv ? '승인번호/자료 제시' : '',
      emotion_cues: (msg.match(/왜|몇 번|진짜|아니|\?\?/g) || []),
      customer_claim: msg.slice(0, 40), customer_message_ko: /[가-힣]/.test(msg) ? '' : '(모의 번역) ' + msg.slice(0, 30), reason: '(모의 판단) 키워드 기반',
    });
  }

  if (toolNames.includes('submit_findings')) {
    const turns = p.messages.filter(m => m.role === 'assistant').length;
    const id = (u.match(/\[예약\/ID\] ([A-Z]{2}-[A-Z0-9]+)/) || [])[1];
    const intent = (u.match(/의도=(\w+)/) || [])[1];
    if (forced === 'submit_findings' || turns >= 2) {
      const results = p.messages.filter(m => m.role === 'user' && Array.isArray(m.content)).flatMap(m => m.content).map(c => c.content).join(' ');
      const sources = [...new Set((results.match(/"source":"([^"]+)"/g) || []).map(s => s.split(':"')[1].replace('"', '')))];
      return tu('submit_findings', {
        facts: sources.map(s => ({ text: `(모의) ${s} 조회 결과 확인`, source: s })),
        checklist: [{ item: '예약 상태 조회', status: 'done' }, { item: '규정 확인', status: 'done' }, { item: '상담원 최종 확인', status: 'todo' }],
        unknowns: [],
      });
    }
    if (turns === 0) return tu(id ? 'lookup_record' : 'search_policy', id ? { record_id: id } : { query: '안내' });
    if (intent === 'CHANGE_REQUEST') return { content: [
      { type: 'tool_use', id: `mock_${++seq}`, name: 'search_flights', input: { route: 'ICN→CJU', date: '2026-12-13', flex_days: 1 } },
      { type: 'tool_use', id: `mock_${++seq}`, name: 'search_policy', input: { query: '날짜 변경 수수료', carrier: '한빛항공', fare: '이코노미 스탠다드' } },
    ] };
    if (intent === 'FLIGHT_DISRUPTION') return { content: [
      { type: 'tool_use', id: `mock_${++seq}`, name: 'get_flight_status', input: { flight: 'SB204', date: '2026-12-12' } },
      { type: 'tool_use', id: `mock_${++seq}`, name: 'search_policy', input: { query: '결항 환불', carrier: '스카이브릿지' } },
    ] };
    return tu('search_policy', { query: '결제 발권' });
  }

  if (forced === 'write_draft') {
    const hasFeedback = u.includes('[검증 담당의 수정 요구');
    const variants = [
      ['기다리시게 해 드려 죄송합니다.', '여러 번 확인하시느라 많이 답답하셨을 것 같습니다.', '확인된 기록상 해당 예약은 최종 결제 승인이 완료되지 않아 발권되지 않았습니다. 다른 결제 승인번호가 있으시면 전달해 주세요. 다시 확인해 보겠습니다.'],
      ['번거롭게 해 드려 죄송합니다.', '불편하신 마음 충분히 이해합니다.', '현재 조회되는 결제 기록으로는 승인 완료 내역이 확인되지 않습니다. 카드사 승인번호를 보내 주시면 결제팀과 재확인하겠습니다. 추가로 다른 문의가 있으시면 말씀해 주세요.'],
    ];
    const v = variants[seq++ % 2];
    let defense = v[2];
    if (!hasFeedback) defense += ' 보상 방법을 알아보겠습니다.';
    const full = `${v[0]} ${v[1]} ${defense}`;
    return tu('write_draft', { cushion: v[0], empathy: v[1], defense, full_text: full, korean_translation: '', fact_refs: ['F-PAY-01'] });
  }

  if (forced === 'report_verification') {
    const draft = u.split('[검증할 초안]')[1] || '';
    if (/보상/.test(draft)) return tu('report_verification', { verdict: 'REVISE', violations: [{ type: 'FALSE_PROMISE', quote: '보상 방법을 알아보겠습니다', fix: '보상 언급 삭제, 추가 자료 경로만 안내' }] });
    return tu('report_verification', { verdict: 'PASS', violations: [] });
  }

  return { content: [{ type: 'text', text: '확인 후 바로 안내드릴게요! 잠시만 기다려 주세요 😊' }], usage: {} };
}
