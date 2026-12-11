// 두 번째 사례: 트럭 광고 플랫폼 MOAD (중간고사 시나리오) — 설정 파일만 바꿔 같은 엔진으로 실행
// 기사·광고주 정보는 모두 가상 데이터입니다.

export default {
  id: 'moad',
  name: '트럭 광고 플랫폼',
  brand: 'MOAD(달리는 트럭광고)',
  scenarioNow: '2026-12-12T13:00:00+09:00',
  slaSeconds: 60,
  congestionThreshold: 3,
  enabledTools: ['lookup_record', 'search_policy'],

  rules: `
[M1 즉시 반응] 카카오톡 문의는 1분 안에 첫 반응. 조회가 필요하면 대기 안내를 먼저 보낸다.
[M2 대기 안내 형식] 대기 안내는 괄호 안 한 문장 시스템 안내 형식. 질문·이모지·대화체 금지.
[M3 고객 유형 구분] 기사님(운행 파트너)과 광고주는 안내 절차가 다르다. 유형을 먼저 확인한다.
[M4 정산 기준] 광고비 정산은 월 마감 후 익월 10일 지급. 운행 인증 사진 누락 시 해당 건은 보류되며, 보류 사유는 조회 기록으로만 안내한다.
[M5 SOP 밖 절차 금지] SOP에 없는 절차·예외 지급·보상은 안내하지 않는다.
[M6 반복 항의 응대] 새 자료 없이 같은 항의를 반복하면 [쿠션]+[공감]+[방어] 구조로, 이미 보낸 문장과 표현을 바꾸어 쓴다. 결론은 바꾸지 않는다. 2회차부터 추가 자료(누락된 인증 사진) 제출 경로를 안내하고, 3회차 이상은 다른 문의로 화제를 돌린다.
[M7 종료] 상담원이 먼저 종료하지 않는다. "추가로 궁금하신 점이 있으시면 말씀해 주세요"로 마무리한다.
[M8 귀책 비노출·약속 금지] 기사님 귀책 표현 금지. 확인되지 않은 지급일·예외 지급·보상 약속 금지.
[M9 추측 금지] 검증된 사실·조회 결과에 없는 원인·상태를 추측해 말하지 않는다(예: "문자는 결제 시도 기록일 수 있습니다", 조회 실패를 "정상 운항"으로 안내). 모르면 확인이 필요하다고 말한다.
[M9-1 길이] 채팅이므로 짧게 쓴다. 1단계 4문장 이내, 2단계 3문장 이내, 3단계 2~3문장.
`,

  bannedPatterns: [
    { re: '이미\\s?.{0,8}(안내|말씀)\\s?드렸', label: '반복 지적(M6)' },
    { re: '몇\\s?번(이나|째)', label: '반복 지적(M6)' },
    { re: '기사님\\s?(때문|탓|께서\\s?.{0,12}(않으셔서|못하셔서|잘못))', label: '귀책 표현(M8)' },
    { re: '(바로|오늘|내일)\\s?(지급|입금)해\\s?드리겠', label: '확인되지 않은 지급 약속(M8)' },
    { re: '보상(해|\\s?드리|\\s?방법을\\s?(알아|확인))', label: '보상 약속(M8)' },
    { re: '(상담을|채팅을)\\s?종료(하겠|합니다)', label: '상담원 측 종료(M7)' },
  ],

  holding: {
    ko: '(담당자가 문의 내용을 확인 중에 있습니다)',
    en: '(Our staff is reviewing your inquiry.)',
  },
  congestion: {
    ko: '(현재 문의가 많아 답변이 지연되고 있습니다. 문의 내용을 남겨 주시면 순서대로 안내드리겠습니다)',
    en: '(We are receiving many inquiries. Please leave your message and we will reply in order.)',
  },

  policies: [
    { id: 'SOP-SETTLE', carrier: 'MOAD', fare: '운행 파트너', type: 'settlement',
      text: '광고비 정산: 매월 말일 마감, 익월 10일 지급. 운행 인증 사진(주 2회) 누락 주차는 정산 보류. 누락 사진을 앱에서 추가 제출하면 다음 정산일에 함께 지급.' },
    { id: 'SOP-JOIN', carrier: 'MOAD', fare: '운행 파트너', type: 'registration',
      text: '운행 파트너 등록: 앱 설치 → 회원가입 → 차량·면허 서류 등록 → 담당 부서 검토(영업일 3일) → 승인 알림.' },
    { id: 'SOP-AD', carrier: 'MOAD', fare: '광고주', type: 'advertiser',
      text: '광고 문의: 희망 지역·기간·차량 대수 확인 → 견적서 발송(영업일 1일) → 시안 확인 페이지 안내.' },
    { id: 'SOP-ERR', carrier: 'MOAD', fare: '공통', type: 'app_error',
      text: '앱 오류: 오류 화면·발생 시점 확인, 재시작·재로그인 안내, 지속 시 기술 담당 이관.' },
  ],

  records: {
    'DR-1042': { customer: '박기사', type: '운행 파트너', vehicle: '5톤 윙바디', month: '2026-11',
      settlement_status: '일부 보류', detail: '11월 4주차 운행 인증 사진 미제출로 해당 주차(48,000원) 보류. 나머지 3주 144,000원은 12/10 지급 완료.',
      note: '2026-12-11 정산 담당 확인 완료' },
    'AD-3307': { customer: '(주)한결푸드', type: '광고주', status: '견적 요청 전' },
  },

  conversations: [
    {
      id: 'A', customer: '박기사', lang: 'ko', booking_id: 'DR-1042', topic: '광고비 일부 미지급 항의',
      verified_facts: [
        { id: 'F-SET-01', text: 'DR-1042 11월 4주차 운행 인증 사진 미제출 → 해당 주차 48,000원 정산 보류', verified_by: '정산 담당', verified_at: '2026-12-11 10:00' },
        { id: 'F-SET-02', text: '나머지 144,000원은 12/10 지급 완료', verified_by: '정산 담당', verified_at: '2026-12-11 10:00' },
      ],
      messages: [
        { role: 'customer', text: '광고비 왜 덜 들어왔어요? 한 달 다 달렸는데' },
        { role: 'agent', text: '확인해 보니 11월 4주차 운행 인증 사진이 제출되지 않아 해당 주차 금액이 정산 보류된 것으로 확인됩니다.' },
        { role: 'customer', text: '사진 그거 하나 때문에 돈을 안 줘요? 운행은 했다니까요' },
      ],
      issue_log: [
        { issue_key: 'SETTLEMENT_DISPUTE', relation: 'NEW_ISSUE', new_evidence: false },
        { issue_key: 'SETTLEMENT_DISPUTE', relation: 'SAME_ISSUE', new_evidence: false },
      ],
    },
    {
      id: 'B', customer: '(주)한결푸드', lang: 'ko', booking_id: 'AD-3307', topic: '광고 견적 문의',
      verified_facts: [],
      messages: [{ role: 'customer', text: '안녕하세요 서울 경기권에 트럭 10대로 한 달 광고하면 어떻게 진행되나요?' }],
      issue_log: [],
    },
  ],
  incomingChats: [
    {
      id: 'C', customer: '최기사', lang: 'ko', booking_id: '', topic: '파트너 등록 문의',
      verified_facts: [], issue_log: [],
      messages: [{ role: 'customer', text: '차량광고 하고 싶은데 어떻게 등록해요?' }],
    },
  ],
};
