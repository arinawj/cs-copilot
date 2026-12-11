// 항공권 OTA 도메인 설정 (모든 예약·항공편·정책은 가상 데이터입니다)
// 다른 회사/업종으로 넓힐 때는 이 파일과 같은 형식의 설정 파일 하나만 새로 만들면 됩니다.

export default {
  id: 'ota',
  name: '항공권 OTA',
  brand: '트래블윙(가상 OTA)',
  scenarioNow: '2026-12-12T13:00:00+09:00',
  slaSeconds: 30,              // 고객 메시지 후 첫 반응까지 허용 시간
  congestionThreshold: 3,      // 응답 대기 상담이 이 수 이상이면 새 채팅에 혼잡 안내 제안
  enabledTools: ['lookup_record', 'search_policy', 'search_flights', 'get_flight_status'],

  // ── 현업 규칙: 실제 상담 경험에서 나온 기준 (프롬프트와 검증에 그대로 들어감) ──
  rules: `
[R1 즉시 반응] 고객 메시지 후 30초 안에 반응해야 한다. 조회가 필요하면 먼저 대기 안내를 보낸다.
[R2 대기 안내 형식] 대기 안내는 시스템 안내처럼 괄호 안의 한 문장으로 쓴다. 예: (상담원이 문의 내용을 확인 중에 있습니다)
  - 질문·감탄·이모지·"잠시만요!" 같은 대화체 금지. 대화체로 쓰면 고객이 "네 기다릴게요"라고 답하고, 그 답에 다시 응답해야 해 타이머가 다시 돈다.
[R3 결제≠발권] "결제 성공"과 "발권 완료"는 다른 상태다. 미발권이라는 이유만으로 결제 미완료라고 추론하지 않는다. 결제 상태는 조회 기록(검증된 사실)으로만 말한다.
[R4 규정은 예약마다 다름] 변경·환불 가능 여부와 비용은 항공사, 운임 종류, 구매 시기 프로모션, 현재 상황(결항 등)에 따라 다르다. 해당 예약의 운임 규정을 조회하기 전에는 가능/불가·금액을 확정하지 않는다.
[R5 자발 vs 비자발] 고객 사정의 변경·취소(자발)와 항공사 결항·스케줄 변경(비자발)은 다른 규정을 적용한다. 결항은 항공사 공식 운항 상태로 확인되기 전에는 확정하지 않는다.
[R6 변경 요청 조회 범위] 날짜 변경 요청은 원하는 날짜와 함께 앞뒤 1일 좌석도 같이 조회한다. 고객은 원하는 날짜가 안 되면 거의 항상 "그럼 다음 날은요?"라고 다시 묻는다.
[R7 반복 분쟁 응대] 새 증빙 없이 같은 주장을 반복하는 고객에게는 [쿠션]+[공감]+[방어] 구조로 쓰되, 이미 보낸 문장과 표현을 매번 바꾼다. 결론(검증된 사실)은 바꾸지 않는다.
  - 1회차: 확인 결과와 이유 설명 / 2회차: 짧게 재안내 + 추가 자료(승인번호, 결제 내역) 제출 경로 / 3회차 이상: 정중히 어렵다고 말하고 다른 문의로 화제를 돌려 고객이 스스로 상담을 마칠 수 있게 유도
[R8 상담원은 먼저 종료하지 않는다] 상담 종료는 고객이 한다. "상담을 종료하겠습니다" 같은 문장 금지. 대신 "추가로 다른 문의가 있으시면 말씀해 주세요"로 마무리한다.
[R9 귀책 비노출] 내부적으로 고객 귀책이라 판단해도 "고객님 때문에/고객님께서 ~하지 않으셔서" 같은 표현을 쓰지 않는다. "~로 확인됩니다"처럼 사실만 말한다.
[R10 약속 금지] 확인되지 않은 보상·환불·발권·처리 완료를 약속하거나 암시하지 않는다("보상 방법을 알아보겠습니다"도 기대를 만들므로 금지).
[R11 고객 자극 금지] "이미 안내드렸듯이", "몇 번이나", "계속 같은 말씀을" 같은 반복 지적 금지.
[R12 새 증빙 우선] 승인번호·영수증·결제 내역 캡처 등 새 자료가 오면 기존 결론을 반복하지 말고 재확인 절차로 전환한다.
[R13 언어] 고객이 쓴 언어로 답한다. 상담원 화면에는 한국어 번역을 함께 보여 준다.
[R14 추측 금지] 검증된 사실·조회 결과에 없는 원인·상태를 추측해 말하지 않는다(예: "문자는 결제 시도 기록일 수 있습니다", 조회 실패를 "정상 운항"으로 안내). 모르면 확인이 필요하다고 말한다.
[R14-1 길이] 채팅이므로 짧게 쓴다. 1단계 4문장 이내, 2단계 3문장 이내, 3단계 2~3문장.
`,

  // 결정적(코드) 검사: LLM 판단과 별도로 정규식으로 먼저 잡는 금지 표현
  bannedPatterns: [
    { re: '이미\\s?.{0,8}(안내|말씀)\\s?드렸', label: '반복 지적(R11)' },
    { re: '몇\\s?번(이나|째)', label: '반복 지적(R11)' },
    { re: '계속\\s?같은\\s?말씀', label: '반복 지적(R11)' },
    { re: '고객님\\s?(때문|탓|께서\\s?.{0,12}(않으셔서|못하셔서|잘못))', label: '고객 귀책 표현(R9)' },
    { re: '보상(해|을\\s?해|\\s?드리|이\\s?가능|\\s?방법을\\s?(알아|확인))', label: '확인되지 않은 보상 약속(R10)' },
    { re: '환불(해|\\s?처리해)\\s?드리겠', label: '확인되지 않은 환불 약속(R10)' },
    { re: '발권(해|\\s?처리해)\\s?드리겠', label: '확인되지 않은 발권 약속(R10)' },
    { re: '(상담을|채팅을)\\s?종료(하겠|합니다)', label: '상담원 측 종료(R8)' },
    { re: 'I will (refund|compensate)|we will refund', label: '확인되지 않은 환불 약속(R10)' },
  ],

  holding: {
    ko: '(상담원이 문의 내용을 확인 중에 있습니다)',
    en: '(An agent is currently reviewing your inquiry.)',
    vi: '(Nhân viên tư vấn đang kiểm tra nội dung yêu cầu của quý khách.)',
    ja: '(担当者がお問い合わせ内容を確認しております)',
    zh: '(客服人员正在确认您的咨询内容)',
  },
  congestion: {
    ko: '(현재 상담 문의가 많아 답변이 지연되고 있습니다. 문의 내용을 남겨 주시면 순서대로 확인하여 안내드리겠습니다)',
    en: '(We are experiencing a high volume of chats. Please leave your inquiry and an agent will review it in order.)',
    vi: '(Hiện có nhiều yêu cầu tư vấn nên phản hồi có thể chậm. Vui lòng để lại nội dung, chúng tôi sẽ kiểm tra theo thứ tự.)',
    ja: '(ただいまお問い合わせが混み合っております。内容を残していただければ順番に確認いたします)',
    zh: '(当前咨询较多，回复可能延迟。请留下您的问题，我们将按顺序为您确认)',
  },

  // ── 가상 데이터 ──
  policies: [
    { id: 'POL-HB-SAVER', carrier: '한빛항공', fare: '이코노미 세이버', type: 'voluntary_change',
      text: '이코노미 세이버 운임: 출발 24시간 전까지 날짜 변경 1회 가능(변경 수수료 80,000원 + 운임 차액). 출발 24시간 이내 변경 불가. 환불 시 취소 수수료 150,000원.' },
    { id: 'POL-HB-STD', carrier: '한빛항공', fare: '이코노미 스탠다드', type: 'voluntary_change',
      text: '이코노미 스탠다드 운임: 출발 3시간 전까지 날짜 변경 가능(변경 수수료 50,000원 + 운임 차액). 출발 3시간 이내 변경은 공항 카운터 문의. 환불 시 취소 수수료 70,000원.' },
    { id: 'POL-SB-IRROPS', carrier: '스카이브릿지', fare: '전 운임', type: 'involuntary',
      text: '항공사 사유 또는 기상 악화로 운항이 취소된 경우(비자발): 항공사 공식 결항 확정 시 대체편 무료 변경 또는 수수료 없는 환불 중 선택 가능. 결항 확정 전에는 일반(자발) 규정이 적용됨.' },
    { id: 'POL-OTA-PAY', carrier: '트래블윙', fare: '공통', type: 'payment_ticketing',
      text: '결제 승인과 발권은 별도 단계다. 결제가 최종 승인된 뒤 항공사 발권이 진행되며, 최종 결제 단계에서 승인이 거절되면 예약은 미결제 상태로 자동 취소되고 발권되지 않는다. 고객이 다른 결제 승인 내역(승인번호)을 제시하면 결제팀 재조회 대상이다.' },
    { id: 'POL-OTA-FEE', carrier: '트래블윙', fare: '공통', type: 'service_fee',
      text: '트래블윙 발권 대행 수수료는 비자발 결항 시 항공사 환불 확정 후 함께 환불되며, 자발 취소 시에는 환불되지 않는다.' },
  ],

  records: {
    'TW-24A8810': { customer: '김민수', carrier: '한빛항공', flight: 'HB561', route: 'ICN→HAN', depart: '2026-12-20 10:15',
      fare: '이코노미 세이버', amount: 412000, payment_status: '최종 결제 단계 승인 거절(미결제)', ticket_status: '미발권(예약 자동 취소)',
      note: '2026-12-10 14:20 상담원+결제팀 재확인 완료. 카드사 승인 거절 기록만 있고 승인번호 없음.' },
    'TW-24B3302': { customer: '이서연', carrier: '한빛항공', flight: 'HB723', route: 'ICN→CJU', depart: '2026-12-12 19:40',
      fare: '이코노미 스탠다드', amount: 98000, payment_status: '결제 완료', ticket_status: '발권 완료' },
    'TW-24C7715': { customer: 'Emily Carter', carrier: '스카이브릿지', flight: 'SB204', route: 'ICN→NRT', depart: '2026-12-12 17:30',
      fare: '이코노미', amount: 356000, payment_status: '결제 완료', ticket_status: '발권 완료' },
  },

  flightStatus: {
    'SB204@2026-12-12': { status: 'CANCELLED', reason: '기상 악화(나리타 강설)', source: '스카이브릿지 운항 공지 2026-12-12 11:40' },
    'HB723@2026-12-12': { status: 'SCHEDULED', reason: '', source: '한빛항공 운항 정보' },
    'HB561@2026-12-20': { status: 'SCHEDULED', reason: '', source: '한빛항공 운항 정보' },
  },

  // 노선별 좌석 재고(가상)
  inventory: {
    'ICN→CJU': {
      '2026-12-12': [{ flight: 'HB729', time: '21:10', seats: 4, fare_diff: 0 }],
      '2026-12-13': [{ flight: 'HB701', time: '07:30', seats: 0, fare_diff: null }, { flight: 'HB715', time: '14:20', seats: 6, fare_diff: 32000 }],
      '2026-12-14': [{ flight: 'HB715', time: '14:20', seats: 12, fare_diff: 15000 }],
      '2026-12-15': [{ flight: 'HB723', time: '19:40', seats: 20, fare_diff: 0 }],
    },
    'ICN→NRT': {
      '2026-12-12': [],
      '2026-12-13': [{ flight: 'SB202', time: '09:10', seats: 3, fare_diff: 0 }, { flight: 'SB204', time: '17:30', seats: 0, fare_diff: null }],
      '2026-12-14': [{ flight: 'SB204', time: '17:30', seats: 15, fare_diff: 0 }],
    },
  },

  // ── 시연 시작 상태: 동시 상담 3건 ──
  conversations: [
    {
      id: 'A', customer: '김민수', lang: 'ko', booking_id: 'TW-24A8810', topic: '결제했는데 발권 안 됨',
      verified_facts: [
        { id: 'F-PAY-01', text: '예약 TW-24A8810 최종 결제 단계에서 카드사 승인 거절(미결제)', verified_by: '상담원+결제팀', verified_at: '2026-12-10 14:20' },
        { id: 'F-TKT-01', text: '미결제로 예약 자동 취소, 항공권 미발권', verified_by: '상담원', verified_at: '2026-12-10 14:22' },
      ],
      messages: [
        { role: 'customer', text: '결제 다 했는데 왜 항공권이 안 나와요?' },
        { role: 'agent', kind: 'holding', text: '(상담원이 문의 내용을 확인 중에 있습니다)' },
        { role: 'agent', text: '기다려 주셔서 감사합니다. 담당 부서를 통해 확인한 결과, 해당 예약은 최종 결제 단계에서 카드사 승인이 완료되지 않아 항공권이 발권되지 않은 것으로 확인됩니다.' },
        { role: 'customer', text: '아니 카드 문자도 왔다니까요? 돈 빠져나갔어요. 다시 확인해 보세요.' },
      ],
      issue_log: [
        { issue_key: 'PAYMENT_DISPUTE', relation: 'NEW_ISSUE', new_evidence: false },
        { issue_key: 'PAYMENT_DISPUTE', relation: 'SAME_ISSUE', new_evidence: false },
      ],
    },
    {
      id: 'B', customer: '이서연', lang: 'ko', booking_id: 'TW-24B3302', topic: '오늘 출발편 날짜 변경',
      verified_facts: [],
      messages: [
        { role: 'customer', text: '안녕하세요 오늘 저녁 제주 가는 비행기 내일로 바꾸고 싶은데 가능한가요? 예약번호 TW-24B3302요' },
      ],
      issue_log: [],
    },
  ],

  // 시연 중 '새 채팅 유입' 버튼으로 들어오는 채팅
  incomingChats: [
    {
      id: 'C', customer: 'Emily Carter', lang: 'en', booking_id: 'TW-24C7715', topic: 'Flight cancelled',
      verified_facts: [],
      messages: [
        { role: 'customer', text: 'Hi, I just got a message that my flight to Tokyo today got cancelled?? Booking TW-24C7715. Can I get a full refund or a new flight?',
          ko: '안녕하세요, 오늘 도쿄 가는 항공편이 취소됐다는 메시지를 방금 받았어요?? 예약번호 TW-24C7715입니다. 전액 환불이나 다른 항공편으로 받을 수 있나요?' },
      ],
      issue_log: [],
    },
  ],
};
