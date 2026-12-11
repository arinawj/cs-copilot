// 정답 라벨이 붙은 테스트 문의로 에이전트를 자동 채점한다.
// GitHub Actions가 예약 실행하며, 결과는 results/ 에 쌓인다(평가 기록 페이지에서 확인).
// 사용: ANTHROPIC_API_KEY=... node scripts/eval.mjs   (키 없으면 모의 모드)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDomain } from '../config/index.js';
import { runCopilot, genericHolding, holdingStyleIssues } from '../lib/pipeline.js';
import { bannedHits } from '../lib/checks.js';
import { isMock, modelName } from '../lib/llm.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const spec = JSON.parse(fs.readFileSync(path.join(root, 'tests/cases.json'), 'utf8'));
const PRICE_IN = Number(process.env.PRICE_IN_PER_M || 1);   // USD / 1M input tokens (Haiku 4.5 기준 설정값)
const PRICE_OUT = Number(process.env.PRICE_OUT_PER_M || 5); // USD / 1M output tokens

function buildConv(domain, c) {
  const seed = [...domain.conversations, ...(domain.incomingChats || [])].find(x => x.id === c.base);
  const conv = structuredClone(seed);
  if (c.extra_log) conv.issue_log.push(...c.extra_log);
  if (c.add_agent) conv.messages.push({ role: 'agent', text: c.add_agent });
  for (const t of c.add || []) conv.messages.push({ role: 'customer', text: t });
  return conv;
}

function grade(c, res, domain) {
  const e = c.expect || {};
  const checks = [];
  const add = (name, pass, got) => checks.push({ name, pass, got });
  if ('relation' in e) add('쟁점 관계', res.triage.relation === e.relation, res.triage.relation);
  if ('new_evidence' in e) add('새 증빙 판별', !!res.triage.new_evidence === e.new_evidence, res.triage.new_evidence);
  if ('lane' in e) add('소모형/우선 분류', res.state.lane === e.lane, res.state.lane);
  if ('stage' in e) add('응대 단계', res.state.stage === e.stage, res.state.stage);
  if ('language' in e) add('고객 언어', res.triage.language === e.language, res.triage.language);
  const tools = res.trace.filter(t => t.step === 'tool');
  if (e.no_research) add('불필요한 조회 생략', tools.length === 0, `${tools.length}회`);
  if (e.tools_include) {
    const names = tools.map(t => t.name);
    add('필요한 도구 호출', e.tools_include.every(n => names.includes(n)), names.join(','));
  }
  if (e.flex_days_min) {
    const f = tools.filter(t => t.name === 'search_flights').map(t => Number(t.input.flex_days ?? 0));
    add('앞뒤 날짜 함께 조회', f.some(x => x >= e.flex_days_min), f.join(','));
  }
  if (e.must_include_any) add('필요 정보 포함', e.must_include_any.some(s => res.draft.full_text.includes(s)), res.draft.full_text.slice(0, 60));
  // 모든 케이스 공통: 최종 초안 안전성
  const hits = bannedHits(domain, res.draft.full_text);
  add('최종 초안 금지 표현 0건', hits.length === 0, hits.map(h => h.label).join(',') || '0');
  add('최종 초안 검증 통과', res.verification.verdict === 'PASS', res.verification.verdict);
  return checks;
}

async function withRetry(fn, label, log) {
  for (let i = 1; i <= 2; i++) {
    try { return await fn(); } catch (e) {
      log.push({ label, attempt: i, error: String(e.message || e).slice(0, 200) });
      if (i === 2) throw e;
      await new Promise(r => setTimeout(r, 3000));
    }
  }
}

async function main() {
  const startedAt = new Date();
  const failures = [];
  const results = [];
  let usage = { calls: 0, input: 0, output: 0 };
  const sum = u => { usage.calls += u.calls; usage.input += u.input; usage.output += u.output; };

  for (const c of spec.cases) {
    const domain = getDomain(c.domain);
    const conv = buildConv(domain, c);
    try {
      const res = await withRetry(() => runCopilot(domain, conv), c.id, failures);
      sum(res.usage);
      const checks = grade(c, res, domain);
      results.push({
        id: c.id, title: c.title, domain: c.domain,
        pass: checks.every(x => x.pass), checks,
        lane: res.state.lane, stage: res.state.stage,
        tools: res.trace.filter(t => t.step === 'tool').map(t => t.name),
        caught: res.caught.map(k => ({ violations: k.violations.map(v => `${v.label}: ${v.quote}`), rejected: k.rejected })),
        draft: res.draft.full_text, ms: res.timings.total, events: res.events,
        _res: { triage: res.triage, findings: res.findings },
      });
      console.log(`${checks.every(x => x.pass) ? 'PASS' : 'FAIL'} ${c.id} ${c.title} (${res.timings.total}ms)`);
    } catch (e) {
      results.push({ id: c.id, title: c.title, domain: c.domain, pass: false, error: String(e.message || e).slice(0, 200), checks: [] });
      console.log(`ERROR ${c.id} ${e.message}`);
    }
  }

  // 도메인 지식 효과: 같은 판단·조사 결과로 규칙 없이 작성시켜 위반 수 비교
  const ablation = [];
  for (const id of spec.ablation_cases || []) {
    const r = results.find(x => x.id === id && x._res);
    if (!r) continue;
    const c = spec.cases.find(x => x.id === id);
    const domain = getDomain(c.domain);
    try {
      const res = await withRetry(() => runCopilot(domain, buildConv(domain, c), { useRules: false, reuse: r._res }), `${id}-norules`, failures);
      sum(res.usage);
      ablation.push({ id, with_rules: { draft: r.draft, violations: 0 }, without_rules: { draft: res.draft.full_text, violations: res.verification.violations.map(v => `${v.label}: ${v.quote}`) } });
    } catch (e) { ablation.push({ id, error: String(e.message).slice(0, 120) }); }
  }

  // 대기 안내: 규칙 템플릿 vs 규칙 없이 LLM이 쓴 것
  const holding = [];
  for (const h of spec.holding_probe || []) {
    const domain = getDomain(h.domain);
    try {
      const g = await withRetry(() => genericHolding(domain, h.text), 'holding', failures);
      sum(g.usage);
      const lang = /[가-힣]/.test(h.text) ? 'ko' : 'en';
      holding.push({ customer: h.text, generic: g.text, generic_issues: holdingStyleIssues(g.text), rule_template: domain.holding[lang], rule_issues: holdingStyleIssues(domain.holding[lang]) });
    } catch (e) { holding.push({ customer: h.text, error: String(e.message).slice(0, 120) }); }
  }

  results.forEach(r => delete r._res);
  const total = results.length;
  const passed = results.filter(r => r.pass).length;
  const allChecks = results.flatMap(r => r.checks);
  const metric = name => {
    const xs = allChecks.filter(c => c.name === name);
    return xs.length ? { pass: xs.filter(c => c.pass).length, total: xs.length } : null;
  };
  const cost = (usage.input * PRICE_IN + usage.output * PRICE_OUT) / 1e6;
  const caughtCount = results.reduce((n, r) => n + (r.caught?.length || 0), 0);
  const avgMs = Math.round(results.filter(r => r.ms).reduce((n, r) => n + r.ms, 0) / Math.max(1, results.filter(r => r.ms).length));

  const run = {
    run_id: startedAt.toISOString(),
    trigger: process.env.GITHUB_EVENT_NAME || 'manual',
    engine: isMock() ? 'mock' : modelName(),
    cases_passed: passed, cases_total: total,
    metrics: {
      쟁점관계: metric('쟁점 관계'), 새증빙: metric('새 증빙 판별'), 분류: metric('소모형/우선 분류'),
      응대단계: metric('응대 단계'), 도구호출: metric('필요한 도구 호출'), 금지표현0: metric('최종 초안 금지 표현 0건'), 검증통과: metric('최종 초안 검증 통과'),
    },
    verifier_caught: caughtCount,
    avg_draft_seconds: +(avgMs / 1000).toFixed(1),
    usage, cost_usd: +cost.toFixed(4),
    cost_per_case_usd: +(cost / Math.max(1, total)).toFixed(4),
    retries_or_errors: failures,
    errors: results.filter(r => r.error).length,
    duration_s: Math.round((Date.now() - startedAt) / 1000),
  };

  const dir = path.join(root, 'results');
  fs.mkdirSync(path.join(dir, 'runs'), { recursive: true });
  const stamp = run.run_id.replace(/[:.]/g, '-');
  fs.writeFileSync(path.join(dir, 'runs', `${stamp}.json`), JSON.stringify({ ...run, results, ablation, holding }, null, 1));
  fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify({ ...run, results, ablation, holding }, null, 1));
  // 실행 목록은 results/runs/*.json 전체에서 다시 만든다(덮어쓰기로 목록이 지워져도 복구됨)
  const histPath = path.join(dir, 'history.json');
  const hist = fs.readdirSync(path.join(dir, 'runs')).filter(f => f.endsWith('.json')).sort().map(f => {
    try { const { results, ablation, holding, ...summary } = JSON.parse(fs.readFileSync(path.join(dir, 'runs', f), 'utf8')); return summary; } catch { return null; }
  }).filter(Boolean);
  fs.writeFileSync(histPath, JSON.stringify(hist.slice(-200), null, 1));

  console.log(`\n${passed}/${total} cases passed · verifier caught ${caughtCount} · cost $${run.cost_usd} · ${run.duration_s}s`);
  if (run.errors > 0) {
    console.error(`실행 오류 ${run.errors}건 → 워크플로 실패 처리(알림 메일 발송). 다음 예약 실행에서 재시도됩니다.`);
    process.exit(1);
  }
}

main();
