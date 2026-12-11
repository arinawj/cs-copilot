// CS Copilot 상담원 화면
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LANE_LABEL = { DRAINING: '소모형', PRIORITY: '우선', NORMAL: '일반' };
  const STAGE_LABEL = {
    EXPLAIN: '1단계 · 설명', RESTATE_WITH_EVIDENCE_PATH: '2단계 · 짧게 재안내 + 추가 자료 경로',
    CLOSE_GENTLY: '3단계 · 정중히 어렵다고 + 다른 문의로 전환', REVIEW_NEW_EVIDENCE: '새 증빙 → 재확인',
  };
  const INTENT_LABEL = {
    PAYMENT_DISPUTE: '결제·발권 분쟁', CHANGE_REQUEST: '날짜 변경', CANCEL_REFUND: '취소·환불', FLIGHT_DISRUPTION: '결항·운항 변경',
    SETTLEMENT_DISPUTE: '정산 항의', REGISTRATION: '파트너 등록', ADVERTISER_INQUIRY: '광고 문의', GREETING: '인사', ACK_ONLY: '단순 응답', OTHER: '기타',
  };
  const REL_LABEL = { SAME_ISSUE: '같은 쟁점 반복', NEW_ISSUE: '새 쟁점', UNCERTAIN: '불확실' };

  let D = null;            // 도메인 공개 정보
  let convs = [];
  let incoming = [];
  let activeId = null;
  let stats = { drafts: 0, totalMs: 0, caught: 0, sent: 0, unedited: 0, holding: 0 };
  let liveN = 0;
  let sampleMode = null;

  const params = new URLSearchParams(location.search);
  let domainId = params.get('domain') || 'ota';

  async function load() {
    const sampleId = params.get('sample');
    let sample = null;
    if (sampleId) {
      const sr = await fetch(`/api/sample?id=${sampleId}`).then(x => x.json()).catch(() => null);
      if (sr?.ok) { sample = sr.data; domainId = sample.domain || domainId; }
    }
    const r = await fetch(`/api/domain?id=${domainId}`);
    D = await r.json();
    $('#engine').textContent = D.engine === 'mock' ? '엔진: 모의 모드' : `엔진: ${D.engine}`;
    $('#brandSub').textContent = `${D.brand} · ${D.name}`;
    $('#domainSel').innerHTML = D.domains.map(d => `<option value="${d.id}" ${d.id === D.id ? 'selected' : ''}>${esc(d.name)} — ${esc(d.brand)}</option>`).join('');
    $('#rulesText').textContent = D.rules.trim();
    const now = Date.now();
    convs = structuredClone(D.conversations).map((c, i) => initConv(c, now - (i + 1) * 4000));
    incoming = structuredClone(D.incomingChats || []);
    activeId = convs[0]?.id;
    stats = { drafts: 0, totalMs: 0, caught: 0, sent: 0, unedited: 0, holding: 0 };
    $('#incomingBtn').disabled = !incoming.length;
    $('#liveBtn').hidden = !D.rooms;
    $('#saveBtn').hidden = !D.rooms;
    $('#loadRoomBtn').hidden = !D.rooms;
    liveN = 0;
    if (sample) {
      sampleMode = sample;
      convs = sample.convs; incoming = []; stats = sample.stats || stats; activeId = sample.activeId || convs[0]?.id;
      convs.forEach(c => { c.live = null; if (c.copilot?.status === 'loading') c.copilot.status = 'ready'; });
      $('#incomingBtn').disabled = true;
      $('#sampleBar').hidden = false;
      $('#sampleBar').innerHTML = `<b>저장된 상담 기록</b> ${esc(sample.title || '')} · ${new Date(sample.savedAt).toLocaleString('ko-KR')} 저장 · 엔진 ${esc(sample.engine || '')} <a href="/">새 상담 시작 →</a>`;
      renderAll();
      return;
    }
    renderAll();
    // 비용 절약: 처음 열 때 자동 생성하지 않음 → 상담을 선택하면 「AI 초안 준비」 버튼으로 생성
  }

  function initConv(c, since) {
    const last = c.messages[c.messages.length - 1];
    return { ...c, version: 1, awaiting: last?.role === 'customer', awaitingSince: since, copilot: null, draftHistory: [], compare: null };
  }

  const getConv = id => convs.find(c => c.id === id);

  // ── 서버 호출 ─────────────────────────────
  function payloadConv(c) {
    let lastCust = -1;
    c.messages.forEach((m, i) => { if (m.role === 'customer') lastCust = i; });
    return { id: c.id, customer: c.customer, lang: c.lang, booking_id: c.booking_id, verified_facts: c.verified_facts, issue_log: c.issue_log, messages: c.messages.slice(0, lastCust + 1) };
  }

  async function requestCopilot(c, opts = {}) {
    const forVersion = c.version;
    const prev = c.copilot;
    c.copilot = { status: 'loading', forVersion, result: prev?.result || null, resultVersion: prev?.resultVersion, text: opts.reuse ? prev?.text : undefined, startedAt: Date.now() };
    if (c.id === activeId) renderCopilot();
    try {
      const r = await fetch('/api/copilot', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ domain: D.id, conversation: payloadConv(c), options: opts }) });
      const res = await r.json();
      if (c.version !== forVersion) return; // 그사이 새 메시지 → 버린다
      if (!res.ok) throw new Error(res.error || '실패');
      c.copilot = { status: 'ready', forVersion, resultVersion: forVersion, result: res, text: res.draft.full_text };
      const lastCust = [...c.messages].reverse().find(m => m.role === 'customer');
      const isForeign = res.triage.language && res.triage.language !== 'ko';
      if (lastCust && !lastCust.ko && isForeign && res.triage.customer_message_ko && res.triage.customer_message_ko.trim() !== lastCust.text.trim()) lastCust.ko = res.triage.customer_message_ko;
      if (res.triage.language && res.triage.language !== 'ko') c.lang = res.triage.language;
      if (!c.booking_id && res.record_id) c.booking_id = res.record_id;
      if (res.status === 'NO_REPLY') { c.copilot.text = ''; }
      c.lane = res.state.lane;
      if (res.status !== 'NO_REPLY') c.draftHistory.push({ label: opts.avoid?.length ? `다른 표현 ${c.draftHistory.length}` : '기본 추천', text: res.draft.full_text });
      stats.drafts++; stats.totalMs += res.timings.total; stats.caught += res.caught.length;
    } catch (e) {
      if (c.version !== forVersion) return;
      c.copilot = { status: 'error', forVersion, error: e.message, result: c.copilot?.result, resultVersion: c.copilot?.resultVersion };
    }
    renderList(); renderStats();
    if (c.id === activeId) renderCopilot();
  }

  async function requestCompare(c) {
    c.compare = { status: 'loading' };
    renderCopilot();
    try {
      const r = await fetch('/api/copilot', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ domain: D.id, conversation: payloadConv(c), options: { useRules: false, reuse: { triage: c.copilot.result.triage, findings: c.copilot.result.findings } } }) });
      const res = await r.json();
      if (!res.ok) throw new Error(res.error);
      c.compare = { status: 'ready', result: res };
    } catch (e) { c.compare = { status: 'error', error: e.message }; }
    if (c.id === activeId) renderCopilot();
  }

  // ── 동작 ─────────────────────────────────
  function customerSays(c, text) {
    c.messages.push({ role: 'customer', text });
    c.version++;
    if (!c.awaiting) { c.awaiting = true; c.awaitingSince = Date.now(); }
    c.compare = null;
    c.draftHistory = [];
    renderAll();
    requestCopilot(c);
  }

  function relay(c, from, text, kind = '') {
    if (!c.live) return Promise.resolve();
    return fetch('/api/room', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'send', room: c.live, from, text, kind }) }).catch(() => {});
  }

  function agentSays(c, text, kind = '', ko = '') {
    c.messages.push({ role: 'agent', text, kind, ko });
    c.awaiting = false;
    relay(c, 'agent', text, kind);
    if (!kind) {
      const res = c.copilot?.result;
      if (res && c.copilot.resultVersion === c.version && res.issue_entry) {
        c.issue_log.push(res.issue_entry);
        // 상담원이 승인해 보낸 조사 결과는 '검증된 사실'로 확정 → 다음 반복 때 재조회 생략
        const now = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
        // 도구 조회로 확인된 출처만 확정(고객 진술·추정은 검증된 사실로 올리지 않음)
        const toolSources = new Set();
        res.trace.filter(t => t.step === 'tool').forEach(t => {
          const o = t.output || {};
          if (o.source) toolSources.add(String(o.source));
          (o.results || []).forEach(x => x.source && toolSources.add(String(x.source)));
        });
        (res.findings.facts || []).filter(f => toolSources.has(String(f.source))).forEach(f => {
          if (!c.verified_facts.some(v => v.text === f.text)) c.verified_facts.push({ id: f.source, text: f.text, verified_by: '도구 조회 + 상담원 승인', verified_at: now });
        });
        c.todo = (res.findings.checklist || []).filter(x => x.status !== 'done').map(x => x.item);
        // 처리 기록: 어떤 판단·검증을 거쳐 무엇을 보냈는지 남김(기록 저장 시 함께 보관)
        const lastCust = [...c.messages].reverse().find(m => m.role === 'customer');
        (c.history = c.history || []).push({ at: Date.now(), customer: lastCust?.text || '', sent: text, edited: text.trim() !== res.draft.full_text.trim(), result: res });
        stats.sent++;
        if (text.trim() === res.draft.full_text.trim()) stats.unedited++;
      }
      c.version++;
      c.copilot = null;
    } else {
      stats.holding++;
    }
    renderAll();
  }

  function awaitingCount() { return convs.filter(c => c.awaiting).length; }

  function quickSuggestion(c) {
    const lang = c.copilot?.result?.triage?.language || c.lang || 'ko';
    const isNew = c.messages.filter(m => m.role === 'agent').length === 0;
    if (isNew && awaitingCount() >= D.congestionThreshold) {
      return { kind: 'congestion', label: '혼잡 안내', text: D.congestion[lang] || D.congestion.ko, ko: lang !== 'ko' ? D.congestion.ko : '', why: `응답 대기 상담 ${awaitingCount()}건 ≥ 기준 ${D.congestionThreshold}건` };
    }
    return { kind: 'holding', label: '대기 안내', text: D.holding[lang] || D.holding.ko, ko: lang !== 'ko' ? D.holding.ko : '', why: '시스템 안내 형식 → 고객이 "네 기다릴게요"로 답하지 않게(타이머 재시작 방지)' };
  }

  // ── 렌더 ─────────────────────────────────
  function timerInfo(c) {
    if (sampleMode) return { cls: 'done', text: '기록', left: Infinity };
    if (!c.awaiting) return { cls: 'done', text: '응답함', left: Infinity };
    const left = Math.ceil(D.slaSeconds - (Date.now() - c.awaitingSince) / 1000);
    const cls = left <= 0 ? 'over' : left <= 10 ? 'low' : left <= 20 ? 'mid' : '';
    return { cls, text: left <= 0 ? `+${-left}초 초과` : `${left}초`, left };
  }

  function sortedConvs() {
    const rank = { PRIORITY: 0, NORMAL: 1, DRAINING: 2 };
    return [...convs].sort((a, b) => {
      const ta = timerInfo(a).left, tb = timerInfo(b).left;
      if (ta !== tb) return ta - tb;
      return (rank[a.lane] ?? 1) - (rank[b.lane] ?? 1);
    });
  }

  function renderList() {
    $('#listMeta').textContent = `응답 대기 ${awaitingCount()} / 전체 ${convs.length}`;
    $('#convList').innerHTML = sortedConvs().map(c => {
      const t = timerInfo(c);
      const loading = c.copilot?.status === 'loading';
      return `<div class="conv ${c.id === activeId ? 'active' : ''}" data-id="${c.id}">
        <div class="row"><span class="name">${c.live ? '<span class="live-dot"></span>' : ''}${esc(c.id)} · ${esc(c.customer)}</span><span class="timer ${t.cls}" data-timer="${c.id}">${t.text}</span></div>
        <div class="topic">${esc(c.topic)}</div>
        <div class="chips">${c.lane ? `<span class="lane ${c.lane}">${LANE_LABEL[c.lane]}</span>` : ''}<span class="chip">${esc((c.lang || 'ko').toUpperCase())}</span>${loading ? '<span class="chip">AI 준비 중…</span>' : c.copilot?.status === 'ready' ? '<span class="chip" style="background:#f4f0ff;color:#6941c6">초안 준비됨</span>' : ''}</div>
      </div>`;
    }).join('');
    document.querySelectorAll('.conv').forEach(el => el.onclick = () => { activeId = el.dataset.id; renderAll(); });
  }

  function renderChat() {
    const c = getConv(activeId);
    if (!c) { $('#chatHead').innerHTML = ''; $('#msgs').innerHTML = '<div class="empty">상담을 선택하세요</div>'; return; }
    $('#chatHead').innerHTML = `<h2>${esc(c.customer)}</h2><span class="sub">${esc(c.booking_id || 'ID 미확인')} · ${esc(c.topic)}</span>${c.lane ? `<span class="lane ${c.lane}">${LANE_LABEL[c.lane]}</span>` : ''}<span class="chip">${esc((c.lang || 'ko').toUpperCase())}</span>`;
    $('#msgs').innerHTML = c.messages.map(m => `<div class="msg ${m.role} ${m.kind || ''}">${esc(m.text)}${m.ko ? `<span class="ko"><b>KO</b> ${esc(m.ko)}</span>` : ''}${m.kind ? `<span class="meta">${m.kind === 'holding' ? '대기 안내' : '혼잡 안내'}</span>` : ''}</div>`).join('');
    $('#msgs').scrollTop = $('#msgs').scrollHeight;
    renderRecap(c);
  }

  // 다른 상담 하다 돌아왔을 때: 다시 읽지 않아도 되게 한 줄 요약(코드 계산, LLM 호출 없음)
  function renderRecap(c) {
    const answers = c.messages.filter(m => m.role === 'agent' && !m.kind);
    if (!answers.length) { $('#recap').innerHTML = ''; return; }
    const last = answers[answers.length - 1];
    const lastKey = c.issue_log[c.issue_log.length - 1]?.issue_key;
    const claims = lastKey ? c.issue_log.filter(x => x.issue_key === lastKey).length : 0;
    const pending = c.messages.length && c.messages[c.messages.length - 1].role === 'customer';
    $('#recap').innerHTML = `<div class="recap">
      <div><span class="rk">마지막 안내</span>${esc(last.text.length > 90 ? last.text.slice(0, 90) + '…' : last.text)}</div>
      <div><span class="rk">반복</span>${claims ? `같은 쟁점 고객 ${claims}회 · 상담원 안내 ${answers.length}회` : `상담원 안내 ${answers.length}회`} · 확인된 사실 ${c.verified_facts.length}건</div>
      ${c.todo?.length ? `<div><span class="rk">남은 할 일</span>${c.todo.map(esc).join(' / ')}</div>` : ''}
      ${pending ? '<div><span class="rk">지금</span>고객 새 메시지에 답변 대기 중</div>' : ''}
    </div>`;
  }

  function renderStats() {
    const avg = stats.drafts ? (stats.totalMs / stats.drafts / 1000).toFixed(1) : '–';
    $('#stats').innerHTML = `<span><b>${stats.drafts}</b>초안</span><span><b>${avg}</b>초 평균 생성</span><span><b>${stats.caught}</b>검증이 잡아냄</span><span><b>${stats.sent}</b>승인 발송</span><span><b>${stats.unedited}</b>수정 없이 발송</span><span><b>${stats.holding}</b>대기·혼잡 안내</span>`;
  }

  function traceHtml(res) {
    const items = res.trace.map(t => {
      switch (t.step) {
        case 'triage': return `<li class="ai"><b>판단(LLM)</b> ${esc(INTENT_LABEL[t.output.intent] || t.output.intent)} · ${esc(REL_LABEL[t.output.relation])} · 새 증빙 ${t.output.new_evidence ? '있음' : '없음'}</li>`;
        case 'state': return `<li class="code"><b>상태 계산(코드)</b> 같은 쟁점 ${t.output.claimCount}회차 → ${esc(STAGE_LABEL[t.output.stage])} · ${LANE_LABEL[t.output.lane]}</li>`;
        case 'ack': return `<li class="code"><b>단순 응답 판단</b> ${esc(t.note)}</li>`;
        case 'guard': return `<li class="code"><b>코드 보정</b> ${esc(t.note)}</li>`;
        case 'research_skipped': return `<li class="code"><b>조사 생략(코드 판단)</b> ${esc(t.reason)}</li>`;
        case 'tool': return `<li class="tool"><details><summary><b>도구 호출</b> <code>${esc(t.name)}(${esc(Object.values(t.input || {}).join(', '))})</code></summary><pre>${esc(JSON.stringify(t.output, null, 1))}</pre></details></li>`;
        case 'findings': return `<li class="ai"><b>조사 결과 제출</b> 사실 ${t.output.facts?.length || 0}건 · 미확인 ${t.output.unknowns?.length || 0}건</li>`;
        case 'draft': return `<li class="ai"><b>작성 담당 ${t.attempt}차</b> 초안 생성</li>`;
        case 'verify': return `<li class="${t.output.verdict === 'PASS' ? 'ai' : 'warn'}"><b>검증 담당 ${t.attempt}차</b> <span class="verdict ${t.output.verdict}">${t.output.verdict}</span> ${t.output.violations.map(v => esc(v.label)).join(', ')}</li>`;
        default: return '';
      }
    }).join('');
    const ev = (res.events || []).map(e => `<li class="warn"><b>API</b> ${esc(e.type === 'recovered' ? e.note : `오류 ${e.status} (시도 ${e.attempt})`)}</li>`).join('');
    return `<ul class="trace">${items}${ev}</ul><div class="muted" style="margin-top:6px">총 ${(res.timings.total / 1000).toFixed(1)}초 · LLM 호출 ${res.usage.calls}회 · 토큰 ${res.usage.input + res.usage.output} · ${esc(res.model)}</div>`;
  }

  function renderCopilot() {
    const c = getConv(activeId);
    const el = $('#copilot');
    if (!c) { el.innerHTML = ''; return; }
    const q = quickSuggestion(c);
    let html = '';

    // 1. 즉시 반응
    html += `<div class="card quick"><h3>① 즉시 반응 <span class="tag">AI 없이 즉시 · 템플릿</span></h3>
      ${c.awaiting ? `<div class="text">${esc(q.text)}</div><div class="actions"><button class="btn sm" id="quickSend">${q.label} 보내기</button><span class="muted">${esc(q.why)}</span></div>` : '<div class="muted">응답 대기 중인 고객 메시지가 없습니다.</div>'}
    </div>`;

    const cp = c.copilot;
    if (!cp && c.awaiting && !c.live) {
      html += `<div class="card"><div class="muted" style="margin-bottom:8px">고객 메시지가 답변을 기다리고 있습니다.</div><button class="btn ai sm" id="startBtn">✦ AI 초안 준비</button></div>`;
    } else if (!cp) {
      html += `<div class="card"><div class="muted">${c.live ? `실시간 상담방 <b>${esc(c.live)}</b> · 고객 메시지를 기다리는 중 <button class="btn ghost sm" id="reQr">QR 다시 보기</button>` : '고객의 새 메시지가 오면 AI가 판단·조사·초안을 준비합니다.'}</div></div>`;
    } else if (cp.status === 'loading' && !cp.result) {
      html += `<div class="card"><div class="loading"><span class="spinner"></span>판단 → 조사(도구 호출) → 작성 → 검증 중…</div><div class="muted" style="margin-top:6px">그사이 왼쪽에서 다른 상담을 처리하세요.</div></div>`;
    } else if (cp.status === 'error') {
      html += `<div class="card"><div class="err">초안 생성 실패: ${esc(cp.error)}</div><div class="muted">대기 안내는 계속 쓸 수 있습니다. 상담원이 직접 확인해 주세요.</div><div class="actions"><button class="btn sm ghost" id="retryBtn">다시 시도</button></div></div>`;
    }

    const res = cp?.result;
    if (res) {
      const stale = cp.resultVersion !== c.version;
      const t = res.triage, s = res.state;
      // 2. 판단
      html += `<div class="card"><h3>② 상황 판단 <span class="tag">LLM 판단 + 코드 계산</span></h3>
        <div class="judge-grid">
          <div><div class="k">분류</div><div class="v"><span class="lane ${s.lane}">${LANE_LABEL[s.lane]}</span></div></div>
          <div><div class="k">의도</div><div class="v">${esc(INTENT_LABEL[t.intent] || t.intent)}</div></div>
          <div><div class="k">쟁점 관계</div><div class="v">${esc(REL_LABEL[t.relation])} (${s.claimCount}회차)</div></div>
          <div><div class="k">새 증빙</div><div class="v">${t.new_evidence ? '있음 → 재확인' : '없음'}</div></div>
          <div style="grid-column:1/-1"><div class="k">응대 단계</div><div class="v">${esc(STAGE_LABEL[s.stage])}</div></div>
        </div>
        ${t.emotion_cues?.length ? `<div class="why">감정 단서: ${t.emotion_cues.map(x => `“${esc(x)}”`).join(' ')}</div>` : ''}
        <div class="why">근거: ${esc(t.reason)}</div>
      </div>`;

      // 3. 사실 + 체크리스트
      const facts = [...(c.verified_facts || []).map(f => ({ text: f.text, src: `${f.id} · ${f.verified_by}` })), ...(res.findings.facts || []).map(f => ({ text: f.text, src: `도구: ${f.source}` }))];
      html += `<div class="card"><h3>③ 확인된 사실 · 체크리스트 <span class="tag">출처 있는 것만</span></h3>
        ${facts.length ? `<ul class="facts">${facts.map(f => `<li>${esc(f.text)} <span class="src">[${esc(f.src)}]</span></li>`).join('')}</ul>` : '<div class="muted">아직 확인된 사실 없음</div>'}
        ${res.findings.checklist?.length ? `<ul class="check" style="margin-top:8px">${res.findings.checklist.map(x => `<li class="${x.status}">${esc(x.item)}</li>`).join('')}</ul>` : ''}
        ${res.findings.unknowns?.length ? `<div class="why">미확인: ${res.findings.unknowns.map(esc).join(' / ')}</div>` : ''}
      </div>`;

      // 4. 초안
      const d = res.draft;
      if (res.status === 'NO_REPLY') {
        html += `<div class="card"><h3>④ 답변 불필요 <span class="verdict PASS">초안 생략</span></h3><div class="muted" style="font-size:13px">고객이 새 요구 없이 응답만 했습니다("네 기다릴게요" 등). 여기에 답장하면 대화가 다시 이어지므로 답하지 않고 기존 확인을 계속합니다.</div><div class="actions"><button class="btn sm" id="noReplyBtn">답변 불필요로 처리</button></div></div>`;
        html += `<div class="card"><h3>⑤ 에이전트 작업 기록 <span class="tag">판단·도구·검증</span></h3>${traceHtml(res)}</div>`;
        el.innerHTML = html;
        const nb = $('#noReplyBtn'); if (nb) nb.onclick = () => { c.awaiting = false; c.copilot = null; renderAll(); };
        const qb = $('#quickSend'); if (qb) qb.onclick = () => agentSays(c, q.text, q.kind, q.ko);
        return;
      }
      html += `<div class="card draft ${stale ? 'stale' : ''}"><h3>④ 답변 초안 <span class="verdict ${res.status === 'READY_FOR_REVIEW' ? 'PASS' : 'NEEDS_AGENT'}">${res.status === 'READY_FOR_REVIEW' ? '검증 통과' : '상담원 확인 필요'}</span></h3>
        ${stale ? `<div class="err" style="margin-bottom:6px">새 고객 메시지가 와서 이 초안은 무효입니다(승인 불가). ${cp.status === 'loading' ? '<span class="spinner" style="display:inline-block;vertical-align:middle"></span> 새 초안 준비 중…' : ''}</div>` : ''}
        <div class="blocks">
          <div class="block"><b>쿠션</b>${esc(d.cushion)}</div>
          <div class="block"><b>공감</b>${esc(d.empathy)}</div>
          <div class="block"><b>본문·방어</b>${esc(d.defense)}</div>
        </div>
        <textarea id="draftText" ${stale ? 'disabled' : ''}>${esc(cp.text ?? d.full_text)}</textarea>
        ${d.korean_translation ? `<div class="trans"><b>KO 한국어 번역</b><br>${esc(d.korean_translation)}</div>` : (res.triage.language && res.triage.language !== 'ko' ? '<div class="trans err">번역이 누락되었습니다. 다른 표현을 눌러 다시 생성하세요.</div>' : '')}
        <div class="actions">
          <button class="btn ok" id="approveBtn" ${stale || cp.status === 'loading' ? 'disabled' : ''}>승인 후 발송<span class="kbd">Ctrl+Enter</span></button>
          <button class="btn ai sm" id="altBtn" ${stale || cp.status === 'loading' ? 'disabled' : ''}>${cp.status === 'loading' ? '<span class="spinner"></span> 생성 중' : '다른 표현'}</button>
          <button class="btn ghost sm" id="compareBtn" ${stale || cp.status === 'loading' ? 'disabled' : ''}>규칙 없이 비교</button>
        </div>
        ${res.caught.length ? res.caught.map(k => `<div class="caught"><div class="vio">검증 담당이 잡아낸 표현 (${k.attempt}차 초안 반려)</div>${k.violations.map(v => `<div>· ${esc(v.label)}: “${esc(v.quote)}” <span class="muted">(${esc(v.by)})</span></div>`).join('')}<div class="rej">${esc(k.rejected)}</div></div>`).join('') : ''}
        ${c.draftHistory.length > 1 ? `<div class="history"><span class="muted">이번 메시지에 만든 표현</span>${c.draftHistory.map((h, i) => `<button data-h="${i}"><b>${esc(h.label)}</b> ${esc(h.text.slice(0, 70))}…</button>`).join('')}</div>` : ''}
        <div class="muted" style="margin-top:6px">AI는 보내지 않습니다. 상담원이 승인한 버전만 발송되며, 새 메시지가 오면 승인 전 초안은 자동 무효.</div>
      </div>`;

      // 규칙 비교
      if (c.compare) {
        if (c.compare.status === 'loading') html += `<div class="card"><div class="loading"><span class="spinner"></span>현업 규칙 없이 생성 중…</div></div>`;
        else if (c.compare.status === 'error') html += `<div class="card err">비교 실패: ${esc(c.compare.error)}</div>`;
        else {
          const r2 = c.compare.result;
          const hits = r2.verification.violations;
          html += `<div class="card"><h3>규칙 있음 vs 없음 <span class="tag">도메인 지식 효과</span></h3>
            <div class="compare"><div><b>현업 규칙 적용</b><p>${esc(d.full_text)}</p><span class="verdict PASS">위반 0건</span></div>
            <div><b>규칙 없이(일반 상담원 프롬프트)</b><p>${esc(r2.draft.full_text)}</p>${hits.length ? hits.map(h => `<div class="hit">· ${esc(h.label)}: “${esc(h.quote)}”</div>`).join('') : '<span class="verdict PASS">위반 없음</span>'}</div></div></div>`;
        }
      }

      // 5. 작업 기록
      html += `<div class="card"><h3>⑤ 에이전트 작업 기록 <span class="tag">판단·도구·검증</span></h3>${traceHtml(res)}</div>`;
    }
    if (c.history?.length) {
      html += `<div class="card"><h3>처리 기록 <span class="tag">${c.history.length}건 · 판단→검증→승인</span></h3>${c.history.slice().reverse().map((h, i) => `
        <details style="margin-bottom:6px"${i === 0 && !res ? ' open' : ''}><summary style="cursor:pointer;font-size:12.5px"><b>${new Date(h.at).toLocaleTimeString('ko-KR')}</b> · <span class="lane ${h.result.state.lane}">${LANE_LABEL[h.result.state.lane]}</span> ${esc(STAGE_LABEL[h.result.state.stage])} · 검증 반려 ${h.result.caught.length}회 · ${(h.result.timings.total / 1000).toFixed(1)}초${h.edited ? ' · 상담원 수정' : ''}</summary>
          <div class="why"><b>고객</b> ${esc(h.customer)}</div>
          <div class="why"><b>발송</b> ${esc(h.sent)}</div>
          ${h.result.caught.map(k => `<div class="caught"><div class="vio">검증 담당이 반려한 초안</div>${k.violations.map(v => `<div>· ${esc(v.label)}: “${esc(v.quote)}”</div>`).join('')}<div class="rej">${esc(k.rejected)}</div></div>`).join('')}
          <div style="margin-top:6px">${traceHtml(h.result)}</div>
        </details>`).join('')}</div>`;
    }
    el.innerHTML = html;

    // 이벤트
    const sb = $('#startBtn');
    if (sb) sb.onclick = () => requestCopilot(c);
    const rq = $('#reQr');
    if (rq) rq.onclick = () => showQr(c.live);
    const nr = $('#noReplyBtn');
    if (nr) nr.onclick = () => { c.awaiting = false; c.copilot = null; renderAll(); };
    const qs = $('#quickSend');
    if (qs) qs.onclick = () => agentSays(c, q.text, q.kind, q.ko);
    const rb = $('#retryBtn');
    if (rb) rb.onclick = () => requestCopilot(c);
    const dt = $('#draftText');
    if (dt) dt.oninput = () => { c.copilot.text = dt.value; };
    const ab = $('#approveBtn');
    if (ab) ab.onclick = () => {
      if (c.copilot.resultVersion !== c.version) return;
      const sent = $('#draftText').value.trim();
      const tr = res.draft.korean_translation || '';
      agentSays(c, sent, '', tr ? (sent === res.draft.full_text.trim() ? tr : tr + ' (※ 상담원 수정 전 초안 기준 번역)') : '');
    };
    const alt = $('#altBtn');
    if (alt) alt.onclick = () => requestCopilot(c, { avoid: c.draftHistory.map(h => h.text), reuse: { triage: res.triage, findings: res.findings } });
    const cmp = $('#compareBtn');
    if (cmp) cmp.onclick = () => requestCompare(c);
    document.querySelectorAll('[data-h]').forEach(b => b.onclick = () => { c.copilot.text = c.draftHistory[+b.dataset.h].text; renderCopilot(); });
  }

  function renderAll() { renderList(); renderChat(); renderCopilot(); renderStats(); }

  // 타이머만 가볍게 갱신
  setInterval(() => {
    if (!D) return;
    convs.forEach(c => {
      const el = document.querySelector(`[data-timer="${c.id}"]`);
      if (!el) return;
      const t = timerInfo(c);
      el.textContent = t.text; el.className = `timer ${t.cls}`;
    });
  }, 500);

  // ── 입력 ─────────────────────────────────
  $('#custSend').onclick = async () => {
    const v = $('#custInput').value.trim(); const c = getConv(activeId);
    if (!v || !c) return; $('#custInput').value = '';
    if (c.live) { await relay(c, 'customer', v); pollRooms(); } else customerSays(c, v);
  };
  $('#custInput').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) $('#custSend').click(); };
  $('#agentSend').onclick = () => {
    const v = $('#agentInput').value.trim(); const c = getConv(activeId);
    if (!v || !c) return; $('#agentInput').value = ''; agentSays(c, v);
  };
  $('#incomingBtn').onclick = () => {
    const next = incoming.shift();
    if (!next) return;
    const c = initConv(next, Date.now());
    convs.push(c); activeId = c.id;
    $('#incomingBtn').disabled = !incoming.length;
    renderAll(); requestCopilot(c);
  };
  $('#resetBtn').onclick = () => { if (sampleMode) { location.href = '/'; return; } load(); };

  // ── 기록 저장 / 방 불러오기 ──────────────
  $('#saveBtn').onclick = async () => {
    const title = prompt('기록 제목 (예: 지인 테스트 - 결제 반복 분쟁)', `${D.name} 상담 기록`);
    if (title === null) return;
    const slim = r => r && ({ ...r, trace: r.trace.map(t => t.step === 'tool' ? { ...t, output: JSON.parse(JSON.stringify(t.output, (k, v) => typeof v === 'string' && v.length > 300 ? v.slice(0, 300) + '…' : v)) } : t) });
    const strip = c => ({ ...c, compare: c.compare?.status === 'ready' ? c.compare : null, draftHistory: (c.draftHistory || []).slice(-5),
      copilot: c.copilot ? { ...c.copilot, result: slim(c.copilot.result) } : null,
      history: (c.history || []).slice(-30).map(h => ({ ...h, result: slim(h.result) })) });
    const data = { domain: D.id, savedAt: Date.now(), title, engine: D.engine, activeId, stats, convs: convs.map(strip) };
    const r = await fetch('/api/sample', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'save', title, data }) }).then(x => x.json()).catch(e => ({ error: e.message }));
    if (!r.ok) { alert('저장 실패: ' + (r.error || '')); return; }
    const url = `${location.origin}/?sample=${r.id}`;
    $('#saveLink').value = url; $('#saveOpen').href = url;
    $('#saveCopy').onclick = () => navigator.clipboard?.writeText(url);
    $('#saveDlg').showModal();
  };

  $('#loadRoomBtn').onclick = async () => {
    const code = (prompt('불러올 상담방 코드 6자리') || '').trim().toUpperCase();
    if (!code) return;
    const r = await fetch(`/api/room?room=${code}&since=0`, { cache: 'no-store' }).then(x => x.json()).catch(() => null);
    if (!r?.ok) { alert('불러오기 실패: ' + (r?.error || '네트워크 오류')); return; }
    liveN++;
    const c = initConv({ id: `L${liveN}`, customer: `실시간 고객 ${liveN}`, lang: 'ko', booking_id: '', topic: `휴대폰 고객 · 방 ${code}(불러옴)`, verified_facts: [], issue_log: [],
      messages: r.events.map(e => ({ role: e.from === 'customer' ? 'customer' : 'agent', text: e.text, kind: e.kind || '' })) }, Date.now());
    c.live = code; c.roomSeen = r.n;
    convs.push(c); activeId = c.id;
    renderAll();
    if (c.awaiting) requestCopilot(c);
  };

  // ── 실시간 고객 상담방 ──────────────────
  $('#liveBtn').onclick = async () => {
    const r = await fetch('/api/room', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'create' }) }).then(x => x.json()).catch(() => ({}));
    if (!r.ok) { alert('상담방을 만들지 못했습니다: ' + (r.error || '네트워크 오류')); return; }
    liveN++;
    const c = initConv({ id: `L${liveN}`, customer: `실시간 고객 ${liveN}`, lang: 'ko', booking_id: '', topic: `휴대폰 고객 · 방 ${r.room}`, verified_facts: [], messages: [], issue_log: [] }, Date.now());
    c.live = r.room; c.roomSeen = 0;
    convs.push(c); activeId = c.id;
    renderAll(); showQr(r.room);
  };

  function showQr(room) {
    const url = `${location.origin}/c.html?room=${room}`;
    $('#qrCode').textContent = room; $('#qrLink').value = url; $('#qrOpen').href = url;
    try {
      const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
      $('#qrBox').innerHTML = qr.createSvgTag({ cellSize: 5, margin: 2 });
    } catch { $('#qrBox').innerHTML = '<span class="muted">QR 생성 실패 — 주소를 사용하세요</span>'; }
    $('#qrCopy').onclick = () => navigator.clipboard?.writeText(url);
    $('#qrDlg').showModal();
  }

  let polling = false;
  async function pollRooms() {
    if (polling) return; polling = true;
    try {
      for (const c of convs.filter(x => x.live)) {
        const r = await fetch(`/api/room?room=${c.live}&since=${c.roomSeen}`, { cache: 'no-store' }).then(x => x.json()).catch(() => null);
        if (!r?.ok) continue;
        c.roomSeen = r.n;
        const incomingTexts = r.events.filter(e => e.from === 'customer').map(e => e.text);
        if (!incomingTexts.length) continue;
        incomingTexts.forEach(t => c.messages.push({ role: 'customer', text: t }));
        c.version++;
        if (!c.awaiting) { c.awaiting = true; c.awaitingSince = Date.now(); }
        c.compare = null; c.draftHistory = [];
        renderAll(); requestCopilot(c);
      }
    } finally { polling = false; }
  }
  setInterval(() => { if (!document.hidden && convs.some(x => x.live)) pollRooms(); }, 2000);

  // Ctrl/Cmd + Enter = 승인 후 발송
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && document.activeElement?.id !== 'custInput' && document.activeElement?.id !== 'agentInput') {
      const b = $('#approveBtn'); if (b && !b.disabled) { e.preventDefault(); b.click(); }
    }
  });
  $('#rulesBtn').onclick = () => $('#rulesDlg').showModal();
  $('#domainSel').onchange = e => { domainId = e.target.value; history.replaceState(null, '', `?domain=${domainId}`); load(); };

  load();
})();
