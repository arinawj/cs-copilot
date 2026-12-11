// LLM이 아닌 '코드'가 결정하는 부분: 횟수 계산, 단계 결정, 금지 표현, 중복 표현 검사

export function bannedHits(domain, text) {
  const hits = [];
  for (const b of domain.bannedPatterns || []) {
    const m = new RegExp(b.re, 'i').exec(text || '');
    if (m) hits.push({ type: 'BANNED_PHRASE', label: b.label, quote: m[0] });
  }
  return hits;
}

function bigrams(s) {
  const t = String(s || '').replace(/\s+/g, '');
  const set = new Set();
  for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2));
  return set;
}

export function similarity(a, b) {
  const A = bigrams(a), B = bigrams(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

// 최근 보낸 답변과 너무 비슷하면 '같은 말 반복'으로 본다
export function repeatHits(text, sentTexts, threshold = 0.5) {
  const recent = sentTexts.slice(-3);
  const hits = [];
  recent.forEach((s, i) => {
    const sim = similarity(text, s);
    if (sim >= threshold) hits.push({ type: 'REPEATED_WORDING', label: `최근 보낸 답변과 표현 유사도 ${(sim * 100).toFixed(0)}%`, quote: s.slice(0, 40) + '…' });
  });
  return hits;
}

/**
 * issue_log(지금 메시지의 판정 포함)로 반복 횟수와 응대 단계를 계산
 */
export function computeState(issueLog, triage, depart) {
  const key = triage.issue_key;
  const same = issueLog.filter(x => x.issue_key === key);
  const claimCount = same.length;                          // 이 쟁점을 고객이 꺼낸 횟수(현재 포함)
  const evidenceSinceLast = triage.new_evidence;

  let stage = 'EXPLAIN';
  if (evidenceSinceLast) stage = 'REVIEW_NEW_EVIDENCE';
  else if (claimCount >= 4) stage = 'CLOSE_GENTLY';
  else if (claimCount === 3) stage = 'RESTATE_WITH_EVIDENCE_PATH';
  else if (claimCount === 2) stage = 'RESTATE_WITH_EVIDENCE_PATH';

  let lane = 'NORMAL';
  if (triage.relation === 'SAME_ISSUE' && !triage.new_evidence && claimCount >= 2) lane = 'DRAINING';
  if (['CHANGE_REQUEST', 'FLIGHT_DISRUPTION'].includes(triage.intent) && depart) {
    const hours = (new Date(depart.replace(' ', 'T') + ':00+09:00') - new Date(triage._now)) / 36e5;
    if (hours <= 24) lane = 'PRIORITY';
  }
  if (triage.new_evidence) lane = 'PRIORITY';
  return { claimCount, stage, lane };
}

export const STAGE_GUIDE = {
  EXPLAIN: '처음 설명하는 단계: 확인된 사실과 이유를 구체적으로 설명한다.',
  RESTATE_WITH_EVIDENCE_PATH: '반복 2~3회차: 같은 결론을 더 짧고 다른 표현으로 재안내하고, 추가 자료(승인번호·결제 내역·누락 서류 등)를 보내 주면 다시 확인하겠다는 경로를 안내한다.',
  CLOSE_GENTLY: '반복 4회차 이상: 길게 설명하지 말고, 도움을 드리기 어려운 점을 정중히 말한 뒤 다른 문의로 화제를 돌려 고객이 스스로 상담을 마칠 수 있게 한다. 상담원이 종료한다는 말은 하지 않는다.',
  REVIEW_NEW_EVIDENCE: '새 증빙 접수: 기존 결론을 반복하지 말고, 보내 준 자료로 재확인하겠다고 안내한다. 결과를 미리 약속하지 않는다.',
};
