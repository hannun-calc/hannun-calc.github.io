/* ==========================================================================
   한눈계산 — calc/engine.js
   한 페이지에 계산기 패널 하나([data-calc])를 두고 동작시키는 공용 엔진.
   - 결과 출력은 전부 DOM API + textContent (innerHTML에 입력값·문자열 주입 없음)
   - URL 쿼리로 조건 공유 (?salary=50000000&taxfree=200000) — 엄격한 숫자/enum 검증
   - 결과 복사 / 조건 링크 복사 / 초기화 / 최근 사용 기록(localStorage 전용)
   - 모바일 하단 요약 배지, 테마 토글
   ========================================================================== */
(function () {
  'use strict';

  const CALC = window.CALC;
  if (!CALC) return;

  /* ------------------------------ 유틸 ------------------------------ */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.prototype.slice.call(r.querySelectorAll(s));
  const f10 = (n) => Math.floor(n / 10) * 10;
  const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi);
  const num = (v) => {
    const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, ''));
    return isFinite(n) ? n : 0;
  };
  const fmt = (n) => {
    const v = Math.round(isFinite(n) ? n : 0);
    return v.toLocaleString('ko-KR');
  };
  const won = (n) => fmt(n) + '원';
  const pct = (n, d = 2) => {
    if (!isFinite(n)) return '0%';
    const v = Math.round(n * Math.pow(10, d)) / Math.pow(10, d);
    return (v % 1 === 0 ? String(v) : v.toFixed(d).replace(/0+$/, '').replace(/\.$/, '')) + '%';
  };
  const eok = (n) => {
    if (!isFinite(n)) return '0원';
    if (n >= 100000000) {
      const v = Math.round(n / 1000000) / 100;
      return v.toLocaleString('ko-KR') + '억원';
    }
    if (n >= 10000) return fmt(n / 10000) + '만원';
    return won(n);
  };
  const wonSigned = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + won(Math.abs(n));

  /* --------------------------- DOM helpers --------------------------- */
  function setText(sel, txt) { const el = typeof sel === 'string' ? $(sel) : sel; if (el) el.textContent = txt; }
  function setRows(sel, rows) {
    const el = typeof sel === 'string' ? $(sel) : sel;
    if (!el) return;
    el.textContent = '';
    rows.forEach((r) => {
      if (!r) return;
      const row = document.createElement('div');
      row.className = 'row ' + (r[2] || '');
      const k = document.createElement('span');
      k.className = 'k';
      k.textContent = String(r[0]);
      if (r[4]) {
        const b = document.createElement('span');
        b.className = 'badge ' + r[4];
        b.textContent = String(r[5] || '');
        k.appendChild(document.createTextNode(' '));
        k.appendChild(b);
      }
      const v = document.createElement('span');
      v.className = 'v ' + (r[3] || '');
      v.textContent = String(r[1]);
      row.appendChild(k);
      row.appendChild(v);
      el.appendChild(row);
    });
  }
  function setBar(sel, pctVal) {
    const el = $(sel);
    if (el) el.style.width = clamp(isFinite(pctVal) ? pctVal : 0, 0, 100).toFixed(1) + '%';
  }
  function setStack(sel, parts) {
    const el = $(sel);
    if (!el) return;
    const total = parts.reduce((a, p) => a + Math.max(0, p[1] || 0), 0);
    parts.forEach((p, i) => {
      const seg = el.children[i];
      if (!seg) return;
      const w = total > 0 ? (Math.max(0, p[1] || 0) / total) * 100 : 0;
      seg.style.width = w.toFixed(2) + '%';
      seg.setAttribute('title', p[0] + ' ' + pct(w, 1));
    });
  }
  function setCompareBars(sel, items) {
    const el = $(sel);
    if (!el) return;
    const max = Math.max.apply(null, items.map((it) => Math.max(0, it[1] || 0)).concat([1]));
    items.forEach((it, i) => {
      const row = el.children[i];
      if (!row) return;
      const fill = row.querySelector('.cmp-fill');
      const val = row.querySelector('.cmp-val');
      const label = row.querySelector('.cmp-label');
      if (fill) fill.style.width = clamp((Math.max(0, it[1] || 0) / max) * 100, 0, 100).toFixed(1) + '%';
      if (val) val.textContent = it[2] != null ? it[2] : won(it[1]);
      if (label && it[3]) label.textContent = it[3];
      row.classList.toggle('is-best', !!it[4]);
    });
  }

  const PANEL = $('[data-calc]');
  if (!PANEL) return;
  const KEY = PANEL.dataset.calc;
  const RESULT = $('.result-card', PANEL) || $('.result-card');
  const toastEl = $('#toast');
  const SUMS = {};
  let INSIGHT = '';

  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toastEl.classList.remove('on'), 1800);
  }
  function copy(text) {
    const done = () => toast('복사됨!');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(fallback);
    } else fallback();
    function fallback() {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('복사에 실패했어요'); }
      document.body.removeChild(ta);
    }
  }

  function val(sel) { const el = $(sel); return el ? el.value : ''; }
  function nval(sel) { return num(val(sel)); }
  function segVal(name) {
    const seg = $('.seg[data-seg="' + name + '"]');
    if (!seg) return '';
    const on = $('.seg-btn[aria-selected="true"]', seg);
    return on ? on.dataset.v : '';
  }
  function check(sel) { const el = $(sel); return !!(el && el.checked); }

  function moneyFormat(input) {
    const digits = String(input.value).replace(/[^0-9]/g, '').slice(0, 15);
    input.value = digits ? Number(digits).toLocaleString('ko-KR') : '';
  }
  function todayISO() {
    const d = new Date(Date.now() + 9 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  }

  /* --------------------------- 계산 실행 --------------------------- */
  const RUN = {};

  RUN.net = function () {
    const mode = segVal('net-mode') || 'annual';
    const year = segVal('net-year') || '2027';
    const amount = clamp(nval('#net-pay'), 0, 1e12);
    const exempt = clamp(nval('#net-exempt'), 0, 1e9);
    const dependents = clamp(Math.round(nval('#net-dependents')) || 1, 1, 10);
    const children = clamp(Math.round(nval('#net-children')), 0, 10);
    const r = CALC.netPay({ mode, amount, exemption: exempt, dependents, children, year });

    setText('#net-pay-label', mode === 'annual' ? '연봉' : '월급');
    setText('#net-main', won(r.net));
    setText('#net-sub', '연간 ' + won(r.netAnnual) + ' · 공제율 ' + pct(r.deductRate, 1));
    setRows('#net-rows', [
      ['월 급여(세전)', won(r.monthGross)],
      ['국민연금 (' + r.rates.pension + '%)', '−' + won(r.pension)],
      ['건강보험 (3.595%)', '−' + won(r.health)],
      ['장기요양 (' + r.rates.ltcIncome + '% 상당)', '−' + won(r.ltc)],
      ['고용보험 (' + r.rates.emp + '%)', '−' + won(r.emp)],
      ['소득세', '−' + won(r.monthTax)],
      ['지방소득세', '−' + won(r.monthLocal)],
      ['공제 합계', '−' + won(r.deduction), 'total']
    ]);
    const tax = r.monthTax + r.monthLocal;
    setStack('#net-bar', [['실수령', r.net], ['4대보험', r.insurance], ['세금', tax]]);
    setText('#net-bar-net', pct(r.monthGross > 0 ? (r.net / r.monthGross) * 100 : 0, 0));
    setText('#net-bar-ins', pct(r.monthGross > 0 ? (r.insurance / r.monthGross) * 100 : 0, 1));
    setText('#net-bar-tax', pct(r.monthGross > 0 ? (tax / r.monthGross) * 100 : 0, 1));

    const badge = year === '2027' ? '2027년 요율' : '2026년 요율';
    let note = badge + ' 적용 · 4대보험 ' + won(r.insurance) + ', 연간 소득세 ' + won(r.incomeTax)
      + ' + 지방소득세 ' + won(r.localTax) + '의 1/12을 월별로 나눈 근사치입니다.';
    if (year === '2027') note += ' 2027년 요율은 모두 확정입니다 — 국민연금 5.0%(법률 제20903호), 건강보험 7.19% 동결, 장기요양 0.9994%(건보료의 13.90%, 대통령령 제37003호), 고용보험 1.0%(대통령령 제37053호). 건강보험료 상한은 근로자 몫 4,715,790원(보건복지부고시 제2026-280호), 하한 10,080원입니다. 국민연금 기준소득월액 상·하한 41~659만원은 2026.7~2027.6 기준이며 2027년 7월부터는 재고시 전(시한 2027-03-31)입니다.';
    if (year === '2027') note += ' 2027년 귀속 세제: 부양가족 기본공제 소득요건 300만원(총급여 750만원)·월세 세액공제 한도 1,400만원(청년 17%, 2027년 지급분)·자녀세액공제 대상 10세 이상·출산·입양 세액공제 폐지·혼인세액공제 종료. 식대 비과세 25만원 확대는 정부안(국회 미통과)으로 반영하지 않았습니다.';
    note += ' 부양가족 본인 1명당 150만원 기본공제, 표준세액공제 13만원, 자녀세액공제(1명 25만·2명 55만·3명부터 40만 추가)를 반영했습니다.';
    setText('#net-note', note);

    // 한줄 인사이트 (실제 계산값 기반)
    let insight;
    if (amount <= 0) insight = '연봉이나 월급을 입력하면 실수령액과 절세 포인트를 바로 알려 드려요.';
    else if (year === '2027') {
      const prev = CALC.netPay({ mode, amount, exemption: exempt, dependents, children, year: '2026' });
      const diff = Math.round(r.net - prev.net);
      if (diff < 0) insight = '2027년에는 국민연금 5.0%·장기요양 인상으로 같은 조건에서 월 약 ' + won(Math.abs(diff)) + '이 더 빠져요. 연간 ' + won(Math.abs(diff) * 12) + ' 차이예요.';
      else insight = '2027년 요율(국민연금 5.0%·장기요양 13.90%) 기준 월 실수령액은 ' + won(r.net) + ', 연간 ' + won(r.netAnnual) + '이에요.';
      if (children === 0 && dependents === 1) insight += ' 부양가족·자녀를 추가로 등록하면 소득세를 더 줄일 수 있어요.';
    } else {
      insight = '2026년 요율 기준 월 실수령액은 ' + won(r.net) + '이에요. 2027년을 비교하려면 위 ‘적용 요율’에서 2027년을 눌러 보세요.';
    }
    INSIGHT = insight;
    setText('#calc-insight', insight);

    SUMS.net = '[실수령액] ' + (mode === 'annual' ? '연봉 ' : '월급 ') + won(amount) + ' → 월 실수령 ' + won(r.net)
      + ' (월 공제 ' + won(r.deduction) + ', 국민연금 ' + won(r.pension) + ', 건강보험 ' + won(r.health)
      + ', 장기요양 ' + won(r.ltc) + ', 고용보험 ' + won(r.emp) + ', 소득세 ' + won(r.monthTax) + ', 지방세 ' + won(r.monthLocal) + ')';
  };

  RUN.card = function () {
    const year = segVal('card-year') || '2026';
    const gross = clamp(nval('#card-gross'), 0, 1e12);
    const credit = clamp(nval('#card-credit'), 0, 1e12);
    const debit = clamp(nval('#card-debit'), 0, 1e12);
    const transitEl = $('#card-transit');
    const is27 = year === '2027';
    if (transitEl) transitEl.disabled = is27;
    const transitField = $('#card-transit-field');
    if (transitField) transitField.classList.toggle('is-off', is27);
    const transitHint = $('#card-transit-hint');
    if (transitHint) transitHint.textContent = is27
      ? '2027년 사용분부터 40% 별도공제 폐지 — 신용카드·체크카드 사용액에 합산해 입력하세요'
      : '40% 공제 (기본 한도 밖 추가한도) · 2027년 사용분부터 폐지';
    const yearHint = $('#card-year-hint');
    if (yearHint) yearHint.textContent = is27
      ? '2027년 사용분(2028년 연말정산): 대중교통 40% 폐지, 문화체육 총급여 제한 해제, 추가한도 200/100만원 — 조특법 법률 제22152호'
      : '2026년 사용분(2027년 1~2월 연말정산): 종전 규칙 그대로 — 부칙 제68조';
    const transit = is27 ? 0 : clamp(nval('#card-transit'), 0, 1e12);
    const market = clamp(nval('#card-market'), 0, 1e12);
    const children = clamp(Math.round(nval('#card-children')), 0, 10);
    const r = CALC.cardDeduction({ gross, credit, debit, transit, market, children, year });

    setText('#card-main', won(r.deduction));
    setText('#card-sub', r.shortfall > 0
      ? '문턱까지 ' + won(r.shortfall) + ' 남음'
      : '문턱 ' + eok(r.threshold) + ' 통과');
    setBar('#card-bar', r.progress);
    setText('#card-bar-label', '사용 ' + won(r.total) + ' / 문턱 ' + won(r.threshold) + ' (' + pct(r.progress, 0) + ')');

    setRows('#card-rows', [
      ['적용 연도', is27 ? '2027년 사용분' : '2026년 사용분'],
      ['총급여 25% 문턱', won(r.threshold)],
      ['카드 사용액 합계', won(r.total)],
      ['공제 계산액', won(r.baseDed)],
      ['기본 한도', won(r.limit) + (children >= 2 ? ' (자녀 2명 이상)' : children === 1 ? ' (자녀 1명)' : '')],
      ['추가 한도 적용', r.extra > 0 ? '+' + won(r.extra) : '—'],
      ['예상 소득공제액', won(r.deduction), 'total'],
      ['예상 절세액(15% 가정)', won(r.saving), '', 'pos']
    ]);

    // 추천 배지 + 인사이트
    let badge = '', badgeTone = '', insight = '';
    const extraLimitTxt = is27 ? '200만원(총급여 7천만원 초과 시 100만원)' : '300만원(총급여 7천만원 초과 시 200만원)';
    const extraName = is27 ? '전통시장(40%)' : '전통시장·대중교통(40%)';
    if (gross <= 0) {
      badge = '총급여 입력'; badgeTone = 'info';
      insight = '총급여를 입력하면 25% 문턱과 예상 소득공제액을 바로 계산해 드려요.';
    } else if (r.shortfall > 0) {
      badge = '문턱 미달'; badgeTone = 'warn';
      insight = '공제 문턱까지 ' + won(r.shortfall) + '이 남았어요. 아직은 어떤 카드로 써도 공제가 0원이니, 문턱을 넘길 때까지는 혜택 큰 카드를 쓰고 넘는 순간부터 체크카드로 바꾸는 게 유리해요.';
    } else if (r.capped) {
      badge = '한도 도달'; badgeTone = '';
      insight = '기본 한도 ' + won(r.limit) + '을 다 채웠어요.' + (r.extra > 0 ? ' ' + extraName + ' 사용분으로 추가한도 ' + won(r.extra) + '까지 받았습니다.' : ' ' + extraName + '을 늘리면 추가한도 ' + extraLimitTxt + '까지 더 받을 수 있어요.');
      if (r.shiftGain > 0) insight += ' 다만 지금은 한도에 걸려 신용카드 100만원을 체크카드로 옮겨도 공제 증가분이 ' + won(r.shiftGain) + '에 그쳐요.';
    } else if (r.shiftGain > 0) {
      badge = '체크카드 전환 추천'; badgeTone = '';
      insight = '문턱을 이미 넘었어요. 지금은 신용카드(15%)보다 체크카드·현금영수증(30%) 구간이 유리해요. 신용카드 100만원을 체크카드로 옮기면 소득공제가 약 ' + won(r.shiftGain) + ' 늘어요.';
    } else {
      badge = '문턱 통과'; badgeTone = '';
      insight = '문턱 ' + eok(r.threshold) + '을 넘어 예상 소득공제 ' + won(r.deduction) + ', 절세 효과는 약 ' + won(r.saving) + '이에요.';
    }
    setText('#card-badge', badge);
    const bEl = $('#card-badge');
    if (bEl) bEl.className = 'insight-badge ' + badgeTone;
    INSIGHT = insight;
    setText('#calc-insight', insight);

    let note = r.extra > 0
      ? '기본 한도 ' + won(r.limit) + '을 넘어 추가한도로 ' + won(r.extra) + '을 더 인정받았습니다. ' + extraName + ' 사용분은 기본 한도 밖에서 40%가 추가 인정됩니다.'
      : r.capped ? '한도에 걸려 공제액이 제한되었습니다.' : '한도 이내라 계산액이 그대로 공제됩니다.';
    if (r.total <= r.threshold) note = '아직 총급여의 25% 문턱을 넘지 못해 소득공제가 0원입니다. 남은 금액 ' + won(r.shortfall) + '을 더 쓰면 공제가 시작됩니다.';
    if (r.shiftGain > 0) note += ' 신용카드 100만원을 체크카드로 옮기면 공제액이 약 ' + won(r.shiftGain) + ' 늘어납니다.';
    if (is27) note += ' 2027년 사용분은 법률 제22152호(2026-12-22) 적용으로 대중교통 40% 별도공제가 폐지되어 신용 15%·체크 30%로 통합되고, 추가한도는 200/100만원, 문화체육관광 30%는 총급여 제한이 없어졌습니다. 2026년 사용분(2027년 1~2월 연말정산)은 부칙 제68조로 종전 규칙 그대로입니다.';
    else note += ' 2026년 사용분(2027년 1~2월 연말정산)은 종전 규칙 그대로이며, 2027년 사용분부터는 대중교통 40% 폐지·추가한도 200/100만원·문화체육 총급여 제한 해제가 적용됩니다.';
    setText('#card-note', note);

    SUMS.card = '[카드공제 ' + (is27 ? '2027년 사용분' : '2026년 사용분') + '] 총급여 ' + won(gross) + ' · 사용 ' + won(r.total) + ' → 예상 소득공제 ' + won(r.deduction)
      + ' (문턱 ' + won(r.threshold) + ', 예상 절세 ' + won(r.saving) + ')';
  };

  RUN.sever = function () {
    const join = val('#sever-join');
    const leave = val('#sever-leave');
    const wage = clamp(nval('#sever-wage'), 0, 1e12);
    const totalEl = $('#sever-total');
    if (totalEl && !totalEl.dataset.touched) totalEl.value = (wage * 3).toLocaleString('ko-KR');
    const total = clamp(nval('#sever-total'), 0, 1e13);
    const days3 = clamp(nval('#sever-days') || 92, 1, 366);
    const year = segVal('sever-year') || '2026';
    const age = clamp(nval('#sever-age'), 15, 100);
    const insured = clamp(nval('#sever-insured'), 0, 600);
    const hours = clamp(nval('#sever-hours') || 8, 1, 24);
    const disabled = check('#sever-disabled');

    const s = CALC.severance({ join, leave, total, days3 });
    if (!isFinite(s.pay) || !isFinite(s.workDays)) {
      setText('#sever-main', '—');
      setText('#sever-sub', '입사일·퇴사일을 확인해 주세요');
      return;
    }
    const b = CALC.jobSeek({ avgDaily: s.avgDaily, age, insuredMonths: insured, hours, year, disabled });

    setText('#sever-main', won(s.pay));
    setText('#sever-sub', '재직 ' + fmt(s.workDays) + '일 (' + (Math.round(s.workYears * 10) / 10) + '년)');
    setRows('#sever-rows', [
      ['1일 평균임금', won(s.avgDaily)],
      ['3개월 임금총액', won(total) + ' ÷ ' + fmt(days3) + '일'],
      ['재직일수', fmt(s.workDays) + '일'],
      ['퇴직금', won(s.pay), 'total']
    ]);

    setText('#sever-benefit', won(b.total));
    setText('#sever-benefit-sub', '1일 ' + won(b.daily) + ' × ' + b.days + '일');
    setRows('#sever-benefit-rows', [
      ['1일 구직급여', won(b.daily) + (b.daily === Math.floor(b.lower) ? ' (하한액)' : b.daily === b.upper ? ' (상한액)' : ' (평균임금 60%)')],
      ['소정급여일수', b.days + '일 (' + (b.aged ? '50세 이상·장애인' : '50세 미만') + ')'],
      ['월 환산(30일)', won(b.monthly)],
      ['총 예상 수급액', won(b.total), 'total']
    ]);

    let note = year === '2026'
      ? '2026년 이직 기준: 하한 ' + won(b.lower) + '(최저임금 10,320원×' + b.hours + '시간×80%), 상한 ' + won(b.upper) + '(기초일액 상한 113,500원×60%). 2027-01-01 이후 이직자에게는 2027년 기준이 적용됩니다(고용보험법 시행령 부칙 제2조).'
      : '2027년 이직 기준: 하한 ' + won(b.lower) + '(최저임금 10,700원×' + b.hours + '시간×80%), 상한 ' + won(b.upper) + '(기초일액 상한 117,614원×60%) — 대통령령 제37052호(2026-12-31 공포, 2027-01-01 시행)로 상·하한이 나란히 적용됩니다(68,480~70,568원). 2027년 고용보험 가입기준: 월 60시간 미만 → 1개월 보수 80만원 미만 제외(여러 사업 합산 신청 신설). 2028-01-01부터 기초일액 보수기반 산정(확정), 구직급여 주 6일 지급안(의안 2223756, 2027-04-01 예정)은 본회의 계류 중입니다.';
    note += ' 대기기간 7일은 지급되지 않고, 이직일 다음 날부터 12개월 안에 받아야 합니다. 퇴직금은 1년 이상 근무해야 발생합니다.';
    if (!s.eligible) note = '재직기간이 1년 미만이라 퇴직금은 발생하지 않습니다. ' + note;
    setText('#sever-note', note);

    let insight;
    if (total <= 0) insight = '퇴직 전 3개월 임금총액을 입력하면 퇴직금과 실업급여를 함께 계산해 드려요.';
    else if (!s.eligible) insight = '재직 ' + fmt(s.workDays) + '일로 1년 미만이면 퇴직금은 발생하지 않아요. 계속 근로하면 1년을 채우는 날부터 퇴직금이 쌓입니다.';
    else insight = '재직 ' + (Math.round(s.workYears * 10) / 10) + '년이면 예상 퇴직금은 ' + won(s.pay) + ', 실업급여는 1일 ' + won(b.daily) + ' × ' + b.days + '일 = ' + won(b.total) + '이에요.';
    INSIGHT = insight;
    setText('#calc-insight', insight);

    SUMS.sever = '[퇴직금] ' + won(s.pay) + ' (재직 ' + fmt(s.workDays) + '일, 1일 평균임금 ' + won(s.avgDaily) + ') / [실업급여] 1일 '
      + won(b.daily) + ' × ' + b.days + '일 = ' + won(b.total);
  };

  RUN.loan = function () {
    const principal = clamp(nval('#loan-principal'), 0, 1e13);
    const ratePct = clamp(nval('#loan-rate'), 0, 50);
    const years = clamp(nval('#loan-years'), 0, 50);
    const months = Math.max(1, Math.round(years * 12));
    const type = segVal('loan-type') || 'equal';
    const r = CALC.loan({ principal, ratePct, months, type });
    const eq = CALC.loan({ principal, ratePct, months, type: 'equal' });
    const pr = CALC.loan({ principal, ratePct, months, type: 'principal' });
    const bu = CALC.loan({ principal, ratePct, months, type: 'bullet' });

    const capMap = { equal: '월 상환액', principal: '첫 달 상환액', bullet: '월 이자' };
    setText('#loan-first-cap', capMap[type]);
    setText('#loan-main', won(r.first));
    setText('#loan-sub', '총이자 ' + won(r.interest) + ' · 총 상환 ' + won(r.total));
    setRows('#loan-rows', [
      ['월 평균 상환액', won(r.monthlyAvg)],
      ['마지막 달 상환액', won(r.last)],
      ['총 이자', won(r.interest)],
      ['총 상환액', won(r.total)],
      ['기간', fmt(months) + '개월 (' + (Math.round(years * 10) / 10) + '년)']
    ]);
    setRows('#loan-compare', [
      ['원리금균등', won(eq.interest) + (type === 'equal' ? ' (선택)' : '')],
      ['원금균등', won(pr.interest) + (type === 'principal' ? ' (선택)' : '')],
      ['만기일시', won(bu.interest) + (type === 'bullet' ? ' (선택)' : '')]
    ]);
    const bestKey = eq.interest <= pr.interest && eq.interest <= bu.interest ? 'equal' : (pr.interest <= bu.interest ? 'principal' : 'bullet');
    setCompareBars('#loan-bars', [
      [eq.interest, won(eq.interest), '원리금균등', bestKey === 'equal' && principal > 0],
      [pr.interest, won(pr.interest), '원금균등', bestKey === 'principal' && principal > 0],
      [bu.interest, won(bu.interest), '만기일시', bestKey === 'bullet' && principal > 0]
    ]);

    const diff = bu.interest - eq.interest;
    setText('#loan-note', '원리금균등은 매달 같은 금액, 원금균등은 첫 달이 가장 많고 점점 줄어듭니다. 같은 조건에서 만기일시는 원리금균등보다 총이자가 '
      + won(Math.max(0, diff)) + ' 많습니다. 실제 금리는 은행별 인지세·중도상환수수료에 따라 달라집니다.');

    let insight;
    if (principal <= 0) insight = '대출 원금과 금리, 기간을 입력하면 상환 방식별 총이자를 나란히 비교해 드려요.';
    else {
      const minInt = Math.min(eq.interest, pr.interest, bu.interest);
      const maxInt = Math.max(eq.interest, pr.interest, bu.interest);
      const bestName = bestKey === 'equal' ? '원리금균등' : bestKey === 'principal' ? '원금균등' : '만기일시';
      insight = '같은 조건이면 ' + bestName + '이 총이자 ' + won(minInt) + '으로 가장 적어요. 가장 비싼 방식보다 ' + won(maxInt - minInt) + '을 아낄 수 있어요.';
    }
    INSIGHT = insight;
    setText('#calc-insight', insight);

    SUMS.loan = '[대출] 원금 ' + won(principal) + ' · 연 ' + ratePct + '% · ' + fmt(months) + '개월 → 월 '
      + won(r.first) + ', 총이자 ' + won(r.interest) + ', 총상환 ' + won(r.total);
  };

  RUN.rent = function () {
    const dir = segVal('rent-dir') || 'toMonthly';
    const baseRate = clamp(nval('#rent-base'), 0, 20);
    const legal = Math.min(10, baseRate + 2);
    const rateEl = $('#rent-rate');
    if (dir === 'toMonthly' && rateEl && !rateEl.dataset.touched) rateEl.value = (Math.round(legal * 100) / 100);
    const ratePct = clamp(nval('#rent-rate'), 0, 30);
    const deposit = clamp(nval('#rent-deposit'), 0, 1e12);
    const keep = clamp(nval('#rent-keep'), 0, 1e12);
    const monthly = clamp(nval('#rent-monthly'), 0, 1e9);

    $('#rent-keep-field').hidden = dir === 'toJeonse';
    $('#rent-monthly-field').hidden = dir !== 'toJeonse';

    const r = CALC.rentConvert({ dir, deposit, keep, monthly, ratePct });
    setText('#rent-deposit-label', dir === 'toJeonse' ? '현재 보증금' : '전세 보증금');
    setText('#rent-cap', dir === 'toJeonse' ? '환산 전세보증금' : '법정 상한 월세');

    let insight;
    if (dir === 'toJeonse') {
      setText('#rent-main', won(r.jeonse));
      setText('#rent-sub', '월세 ' + won(monthly) + ' · 전환율 ' + pct(ratePct));
      setRows('#rent-rows', [
        ['현재 보증금', won(deposit)],
        ['월세의 보증금 환산액', won(r.needed)],
        ['환산 전세보증금', won(r.jeonse), 'total'],
        ['법정 상한 전환율', pct(legal)]
      ]);
      setText('#rent-note', '월세를 보증금으로 되돌릴 때는 월세 × 12 ÷ 전환율로 계산합니다. 전환율은 당사자 협의로 정하되 법정 상한 ' + pct(legal) + '을 넘을 수 없습니다. 기준금리 3.25%(2026-11-26)이고 다음 금통위는 2027-01-14로 추가 인상(3.5~3.75%)이 시사되어 상한이 달라질 수 있습니다.');
      SUMS.rent = '[전월세] 월세 ' + won(monthly) + ' + 보증금 ' + won(deposit) + ' → 환산 전세 ' + won(r.jeonse);
      insight = monthly > 0 ? '월세 ' + won(monthly) + '은 전환율 ' + pct(ratePct) + ' 기준 전세보증금 ' + won(r.jeonse) + '에 해당해요. 법정 상한 전환율은 ' + pct(legal) + '이에요.' : '월세와 보증금을 입력하면 환산 전세보증금을 계산해 드려요.';
    } else {
      setText('#rent-main', won(r.monthly));
      setText('#rent-sub', '전환 대상 ' + won(r.convert) + ' · 연 환산 ' + won(r.yearly));
      setRows('#rent-rows', [
        ['전세 보증금', won(deposit)],
        ['남길 보증금', won(r.keep)],
        ['월세로 바꾸는 금액', won(r.convert)],
        ['연 임대료 환산', won(r.yearly)],
        ['법정 상한 전환율', pct(legal) + ' (기준금리 ' + pct(baseRate) + ' + 2%)'],
        ['법정 상한 월세', won(r.monthly), 'total']
      ]);
      setText('#rent-note', '월세 = 전환 보증금 × 전환율 ÷ 12입니다. 집주인이 법정 상한보다 높은 전환율을 요구하면 초과분은 효력이 없습니다(주택임대차보호법 제7조의2). 기준금리는 2026년 11월 26일부터 3.25%이고, 다음 금통위는 2027-01-14로 추가 인상(점도표 3.5~3.75%)이 시사되어 상한(기준금리+2%)이 변동될 수 있습니다. HUG 전세보증금반환보증 전월세전환율은 2027-01-01 신규 신청분부터 연 6.7%이며, 1주택자 전세대출 보증비율(70/80%)·DSR 소득 산정(20% 초과 2개년·30% 초과 3개년)은 별개 제도입니다.');
      SUMS.rent = '[전월세] 전세 ' + won(deposit) + ' → 보증금 ' + won(r.keep) + ' + 월세 ' + won(r.monthly) + ' (전환율 ' + pct(ratePct) + ')';
      const over = ratePct > legal + 0.0001;
      insight = deposit > 0 ? (over ? '입력한 전환율 ' + pct(ratePct) + '은 법정 상한 ' + pct(legal) + '을 넘어요. 초과분은 효력이 없으니 상한 ' + pct(legal) + ' 기준 월세 ' + won(Math.round(r.convert * legal / 100 / 12)) + '로 낮춰 요구할 수 있어요.' : '법정 상한 ' + pct(legal) + ' 기준 월세는 ' + won(r.monthly) + '이에요. 상한을 넘기면 초과분은 효력이 없어요.') : '전세 보증금과 남길 보증금을 입력하면 법정 상한 월세를 계산해 드려요.';
    }
    INSIGHT = insight;
    setText('#calc-insight', insight);
  };

  RUN.broker = function () {
    const type = segVal('broker-type') || 'sale';
    const target = segVal('broker-target') || 'house';
    const price = clamp(nval('#broker-price'), 0, 1e13);
    const monthly = clamp(nval('#broker-monthly'), 0, 1e9);
    const vat = check('#broker-vat');
    const otherRate = check('#broker-other-rate') ? 0.9 : 0;
    const r = CALC.brokerFee({ type, target, price, monthly, vat, otherRate });

    $('#broker-monthly-field').hidden = type !== 'lease';
    setText('#broker-price-label', type === 'sale' ? '매매가' : '보증금');
    setText('#broker-main', won(r.total));
    setText('#broker-sub', '상한요율 ' + pct(r.rate) + (r.cap !== Infinity ? ' · 한도 ' + won(r.cap) : ''));

    setRows('#broker-rows', [
      ['거래금액', won(r.deal), '', '', r.dealNote ? 'info' : '', r.dealNote || ''],
      ['상한요율', pct(r.rate)],
      ['요율 계산액', won(r.raw)],
      ['한도 적용', r.cap !== Infinity && r.raw > r.cap ? won(r.cap) + ' (한도)' : '한도 미적용'],
      ['중개보수 상한', won(r.fee)],
      ['부가세 10%', vat ? won(r.vat) : '미포함'],
      ['합계', won(r.total), 'total']
    ]);

    let note = '공인중개사법 시행규칙 별표 1의 상한요율입니다. 실제 보수는 이 안에서 협의해 정하고, 매수인과 매도인(임차인과 임대인)이 각각 부담합니다.';
    if (target === 'officetel') note += ' 오피스텔은 전용 85㎡ 이하이면서 전용 입식 부엌·수세식 화장실·목욕시설을 갖춘 경우에만 이 요율이 적용됩니다.';
    if (target === 'other') note += ' 상가·토지 등은 거래금액의 0.9% 이내에서 중개사무소가 정한 요율을 적용합니다.';
    setText('#broker-note', note);

    let insight;
    if (r.deal <= 0) insight = '매매가(또는 보증금)를 입력하면 법정 상한 중개보수를 바로 계산해 드려요.';
    else insight = '거래금액 ' + eok(r.deal) + '의 ' + (type === 'sale' ? '매매' : '임대차') + ' 상한 중개보수는 한쪽당 ' + won(r.total) + (vat ? ' (부가세 포함)' : ' (부가세 별도)') + '. 이보다 많이 요구하면 상한 초과예요.';
    INSIGHT = insight;
    setText('#calc-insight', insight);

    SUMS.broker = '[중개보수] ' + (type === 'sale' ? '매매 ' : '임대차 ') + won(r.deal) + ' → 상한 ' + won(r.total)
      + ' (요율 ' + pct(r.rate) + ')' + (vat ? ' · 부가세 포함' : '');
  };

  RUN.acq = function () {
    const price = clamp(nval('#acq-price'), 0, 1e13);
    const count = Number(segVal('acq-count') || 1);
    const firstKind = segVal('acq-first') || 'none';
    const r = CALC.acqTax({
      price, count,
      region: check('#acq-region'),
      over85: check('#acq-area'),
      firstKind
    });

    setText('#acq-main', won(r.total));
    setText('#acq-sub', r.tier + ' · 실효 ' + pct(r.effRate));
    const reliefTxt = r.relief > 0
      ? '−' + won(r.relief) + ' (' + (r.firstKind === '300' ? '300만원' : '200만원') + ' 한도)'
      : (r.firstKind !== 'none' && !r.reliefOK ? '12억원 초과로 해당 없음' : '—');
    setRows('#acq-rows', [
      ['취득세율', pct(r.rate, 4)],
      ['취득세', won(r.tax)],
      ['생애최초 감면', reliefTxt],
      ['지방교육세', won(r.edu)],
      ['농어촌특별세', r.farm > 0 ? won(r.farm) + ' (85㎡ 초과)' : '비과세(85㎡ 이하)'],
      ['취득세 합계', won(r.taxFinal)],
      ['총 납부액', won(r.total), 'total']
    ]);
    setStack('#acq-bar', [['취득세', r.taxFinal], ['지방교육세', r.edu], ['농특세', r.farm]]);
    setText('#acq-bar-tax', won(r.taxFinal));
    setText('#acq-bar-edu', won(r.edu));
    setText('#acq-bar-farm', won(r.farm));
    let note = r.basic
      ? '6억원 이하 1%, 9억원 초과 3%, 그 사이는 (취득가액 × 2/3억원 − 3)% 구간식입니다. 지방교육세는 취득세율의 10%, 농어촌특별세는 전용 85㎡ 초과 시 0.2%입니다.'
      : '다주택 중과세율(표준세율 4% + 중과기준세율 2%의 2배 또는 4배)이 적용됩니다. 지방교육세 0.4%, 농어촌특별세는 85㎡ 초과 시 중과 구간별 0.6~1.0%입니다.';
    note += ' 생애최초 감면은 지방세특례제한법 제36조의3에 따라 취득가액 12억원 이하·거주 목적(본인·배우자·세대원 무주택)일 때 300만원(60㎡ 이하·3억원/수도권 6억원 이하 비아파트·도시형·다가구·인구감소지역) 또는 200만원(그 외) 한도로 취득세에서 빠지며, 취득일부터 3년 내 매각·증여·타용도 전환 시 추징됩니다.';
    note += ' 일시적 2주택은 조정대상지역 2년·그 외 3년(지방세법 시행령 제28조의5)입니다. 40세 미만 생애최초 300만원·오피스텔 포함 개정안(의안 2224184)은 2026-12-29 국회 본회의를 통과했지만 공포 전이라 계산에 반영하지 않았습니다.';
    setText('#acq-note', note);

    let insight;
    if (price <= 0) insight = '취득가액을 입력하면 취득세와 지방교육세·농특세를 더한 총 납부액을 계산해 드려요.';
    else insight = '취득가액 ' + eok(price) + ' 기준 ' + r.tier + ' 세율 ' + pct(r.rate, 4) + ', 취득세·지방교육세·농특세를 합치면 ' + won(r.total) + '이에요(실효 ' + pct(r.effRate) + ').'
      + (r.basic && price > 600000000 && price <= 900000000 ? ' 6억~9억 구간은 금액이 오를수록 세율이 1%에서 3%로 올라가요.' : '')
      + (r.basic && price <= 1200000000 && r.firstKind === 'none' ? ' 생애최초라면 300만원(요건 충족 시) 또는 200만원 감면을 받을 수 있어요.' : '');
    INSIGHT = insight;
    setText('#calc-insight', insight);

    SUMS.acq = '[취득세] ' + won(price) + ' · ' + r.tier + ' → 취득세 ' + won(r.taxFinal) + ' + 지방교육세 ' + won(r.edu)
      + ' + 농특세 ' + won(r.farm) + ' = ' + won(r.total);
  };

  RUN.avg = function () {
    const price = clamp(nval('#avg-price'), 0, 1e9);
    const qty = clamp(nval('#avg-qty'), 0, 1e8);
    const addPrice = clamp(nval('#avg-add-price'), 0, 1e9);
    const addQty = clamp(nval('#avg-add-qty'), 0, 1e8);
    const target = clamp(nval('#avg-target'), -100, 1000);
    const r = CALC.avgPrice({ price, qty, addPrice, addQty, target });
    setText('#avg-main', r.avg > 0 ? won(r.avg) : '—');
    setText('#avg-sub', '총 ' + fmt(r.qty) + '주 · ' + won(r.cost) + (r.dropPct < 0 ? ' · 평단 ' + pct(r.dropPct, 1) : ''));
    setRows('#avg-rows', [
      ['기존 매수금', won(r.oldCost)],
      ['추가 매수금', won(r.addCost)],
      ['총 매수금액', won(r.cost)],
      ['총 보유수량', fmt(r.qty) + '주'],
      ['새 평단가', won(r.avg), 'total'],
      ['목표 수익률 도달가', won(r.targetPrice)],
      ['추가 매수 단가 대비 상승률', pct(r.risePct, 1)]
    ]);
    setCompareBars('#avg-bars', [
      [price, won(price), '기존 평단가', false],
      [r.avg, won(r.avg), '새 평단가', r.avg > 0 && r.avg < price]
    ]);
    setText('#avg-note', '평단가는 (기존 매수금 + 추가 매수금) ÷ 총 수량입니다. 목표가 ' + won(r.targetPrice)
      + '는 새 평단가에서 ' + pct(target) + ' 오른 가격이며, 추가 매수 단가 대비로는 ' + pct(r.risePct, 1) + ' 위입니다.'
      + ' 2027년 세금: 증권거래세는 코스피 0.20%(거래세 0.05%+농특세 0.15%)·코스닥 0.20%·코넥스 0.10%, 자기주식 취득 시 의제배당·배당가산율 11%(2026-12-31 이전 지급분 10%), 가상자산 과세는 2029-01-01부터(유예), 1주택 장기거주 기본공제 2,500만원(2027년 양도분, 거주 10년+·30억 이하), 다주택 중과 한시완화는 2027년 +5/+10%p·2028년 +10/+15%p입니다.');
    let insight;
    if (qty <= 0 && addQty <= 0) insight = '보유 수량과 추가 매수 단가·수량을 입력하면 새 평단가와 목표가를 계산해 드려요.';
    else if (r.avg > 0 && r.avg < price) insight = '추가 매수 후 평단가는 ' + won(price) + ' → ' + won(r.avg) + '으로 ' + won(price - r.avg) + ' 내려가요. 목표 수익률 ' + pct(target) + ' 도달가는 ' + won(r.targetPrice) + '이에요.';
    else insight = '새 평단가는 ' + won(r.avg) + ', 목표 수익률 ' + pct(target) + ' 도달가는 ' + won(r.targetPrice) + '이에요.';
    INSIGHT = insight;
    setText('#calc-insight', insight);

    SUMS.avg = '[물타기] 평단 ' + won(price) + ' ' + fmt(qty) + '주 + ' + won(addPrice)
      + ' ' + fmt(addQty) + '주 → 새 평단 ' + won(r.avg) + ', 목표가 ' + won(r.targetPrice);
  };

  RUN.saving = function () {
    const kind = segVal('saving-kind') || 'installment';
    const taxPct = clamp(Number(segVal('saving-tax') || 15.4), 0, 100);
    const amount = clamp(nval('#saving-amount'), 0, 1e12);
    const months = clamp(Math.round(nval('#saving-months')), 1, 600);
    const ratePct = clamp(nval('#saving-rate'), 0, 30);
    const r = CALC.savings({ kind, amount, months, ratePct, compound: segVal('saving-compound') === 'compound', taxPct });
    setText('#saving-amount-label', kind === 'deposit' ? '예치 원금' : '월 납입액');
    setText('#saving-main', won(r.net));
    setText('#saving-sub', '세후 이자 ' + won(r.netInterest) + ' · 수익률 ' + pct(r.retRate, 2));
    setRows('#saving-rows', [
      ['원금 합계', won(r.principal)],
      ['세전 이자', won(r.interest)],
      ['이자 과세(' + (taxPct === 0 ? '비과세' : pct(taxPct, 1)) + ')', taxPct === 0 ? '없음' : '−' + won(r.tax)],
      ['세후 수령액', won(r.net), 'total']
    ]);
    setStack('#saving-bar', [['원금', r.principal], ['세후 이자', Math.max(0, r.netInterest)]]);
    setText('#saving-bar-p', won(r.principal));
    setText('#saving-bar-i', '+' + won(Math.max(0, r.netInterest)));
    setText('#saving-note', kind === 'installment'
      ? (segVal('saving-compound') === 'compound'
        ? '적금 월복리는 매달 납입한 금액에 월 이율(연이율÷12)을 붙여 굴린 값입니다. 납입 시점은 매달 초를 가정했습니다.'
        : '적금 단리는 납입한 달 수에 따라 이자가 붙습니다(1년 만기면 12개월치부터 1개월치까지). 납입 시점은 매달 초를 가정했습니다.')
      : '예금은 목돈을 한 번에 넣고 만기까지 두는 상품입니다. 월복리는 이자에 다시 이자가 붙습니다.');
    let savingNote = $('#saving-note');
    if (savingNote) savingNote.textContent += ' 세제: 생산적금융 ISA(조특법 제91조의29, 2027-01-01 시행·계좌 출시일 미정, 총 2억원·청년 10% 소득공제 연 200만원)·청년미래적금 개편(소득요건 폐지·우대금리 15%)은 제도 소개이며 금액은 시행령에 따릅니다.';
    let insight;
    if (amount <= 0) insight = '납입액과 기간, 금리를 입력하면 세후 이자까지 계산해 드려요.';
    else insight = (kind === 'deposit' ? '예금 ' : '적금 ') + fmt(months) + '개월 · 연 ' + pct(ratePct) + '%면 세전 이자 ' + won(r.interest) + ', 세금 ' + (taxPct === 0 ? '0원(비과세)' : won(r.tax)) + '을 떼고 ' + won(r.net) + '을 받아요.';
    INSIGHT = insight;
    setText('#calc-insight', insight);

    SUMS.saving = '[예적금] ' + (kind === 'deposit' ? '예금 ' : '적금 ') + won(amount)
      + ' · ' + fmt(months) + '개월 · 연 ' + pct(ratePct)
      + ' → 세후 ' + won(r.net) + ' (이자 ' + won(r.netInterest) + ')';
  };

  RUN.unit = function () {
    const unit = segVal('unit-unit') || 'g';
    const aq = clamp(nval('#unit-a-qty'), 0, 1e9);
    const ap = clamp(nval('#unit-a-price'), 0, 1e12);
    const bq = clamp(nval('#unit-b-qty'), 0, 1e9);
    const bp = clamp(nval('#unit-b-price'), 0, 1e12);
    const r = CALC.unitPrice({ aqty: aq, aprice: ap, bqty: bq, bprice: bp, unit });
    const uLabel = unit === 'ea' ? '개' : unit === 'ml' ? '100ml' : '100g';
    const priceStr = (v) => v > 0 ? won(v) : '—';

    if (r.winner === 'same' || !r.winner) {
      setText('#unit-main', r.winner === 'same' ? '같은 단가' : '—');
      setText('#unit-sub', r.winner ? '두 상품의 단가가 같습니다' : '용량과 가격을 입력하세요');
    } else {
      setText('#unit-main', r.winner + '가 더 쌉니다');
      setText('#unit-sub', r.diff > 0 ? '단가 차이 ' + pct(r.diff, 1) + ' 절약' : '');
    }
    setRows('#unit-rows', [
      ['A 단가', priceStr(r.pa) + (unit === 'ea' ? ' / 1개' : ' / ' + uLabel)],
      ['B 단가', priceStr(r.pb) + (unit === 'ea' ? ' / 1개' : ' / ' + uLabel)],
      ['A 총량', fmt(aq) + (unit === 'ea' ? '개' : unit === 'ml' ? 'ml' : 'g')],
      ['B 총량', fmt(bq) + (unit === 'ea' ? '개' : unit === 'ml' ? 'ml' : 'g')]
    ]);

    const listP = clamp(nval('#disc-list'), 0, 1e12);
    const sellP = clamp(nval('#disc-sell'), 0, 1e12);
    const rateIn = clamp(nval('#disc-rate-in'), 0, 100);
    const discRate = listP > 0 ? ((listP - sellP) / listP) * 100 : 0;
    const fromRate = listP * (1 - rateIn / 100);
    setRows('#disc-rows', [
      ['할인율', listP > 0 ? pct(discRate, 1) : '—'],
      ['할인 금액', won(Math.max(0, listP - sellP))],
      ['정가 ' + won(listP) + ' · ' + pct(rateIn) + ' 할인', won(fromRate)]
    ]);
    setText('#unit-note', '단가는 가격 ÷ (용량 ÷ ' + (unit === 'ea' ? '1' : '100') + ')으로 계산합니다. 실제 매장 가격은 배송비·쿠폰에 따라 달라질 수 있습니다.');
    let insight;
    if (!r.winner) insight = '두 상품의 용량과 가격을 입력하면 100g(또는 100ml·1개)당 단가를 비교해 드려요.';
    else if (r.winner === 'same') insight = '두 상품의 단가가 같아요. 배송비나 쿠폰이 있다면 그쪽을 기준으로 골라 보세요.';
    else insight = r.winner + '가 ' + uLabel + '당 ' + pct(r.diff, 1) + ' 더 싸요. A 단가 ' + priceStr(r.pa) + ' vs B 단가 ' + priceStr(r.pb) + '.';
    INSIGHT = insight;
    setText('#calc-insight', insight);
    SUMS.unit = '[단가] A ' + priceStr(r.pa) + '/' + uLabel + ' vs B ' + priceStr(r.pb) + '/' + uLabel
      + ' → ' + (r.winner === 'A' ? 'A' : r.winner === 'B' ? 'B' : '동일') + (r.diff ? ' (' + pct(r.diff, 1) + ' 차이)' : '')
      + ' / 할인율 ' + pct(discRate, 1);
  };

  RUN.vat = function () {
    const mode = segVal('vat-mode') || 'exclusive';
    const amount = clamp(nval('#vat-amount'), 0, 1e13);
    const r = CALC.vat({ amount, mode });
    setText('#vat-main', won(r.total));
    setText('#vat-sub', '부가세 ' + won(r.vat));
    setRows('#vat-rows', [
      ['공급가액', won(r.supply)],
      ['부가세 (10%)', won(r.vat)],
      ['합계 금액', won(r.total), 'total']
    ]);
    let insight;
    if (amount <= 0) insight = '금액을 입력하면 부가세와 공급가액을 바로 분리해 드려요.';
    else insight = mode === 'inclusive'
      ? '부가세 포함 ' + won(amount) + '이면 공급가액 ' + won(r.supply) + ', 부가세는 ' + won(r.vat) + '이에요.'
      : '공급가액 ' + won(amount) + '에 부가세 10% ' + won(r.vat) + '을 더하면 합계 ' + won(r.total) + '이에요.';
    INSIGHT = insight;
    setText('#calc-insight', insight);
    const vatNote = $('#vat-note');
    if (vatNote) vatNote.textContent = '2027-07-01부터 세금계산서 작성 연월일은 공급일 기준입니다(부가가치세법 제32조①4호·제34조③·제54조①3호, 법률 제22149호). 카드발행세액공제 1.3%·연 1,000만원 한도는 2027-12-31까지 연장됐습니다. 간이과세 기준 1억 400만원·납부면제 4,800만원은 그대로입니다.';
    SUMS.vat = '[부가세] ' + (mode === 'inclusive' ? '포함 ' : '별도 ') + won(amount)
      + ' → 공급가 ' + won(r.supply) + ', 부가세 ' + won(r.vat) + ', 합계 ' + won(r.total);
  };

  RUN.date = function () {
    const baseEl = $('#date-base');
    if (baseEl && !baseEl.value) baseEl.value = todayISO();
    const d = CALC.dday({ base: val('#date-base'), target: val('#date-target') });
    if (d) {
      setText('#date-main', d.label);
      setText('#date-sub', d.days > 0 ? d.abs + '일 남음 (' + d.weeks + '주 ' + d.rest + '일)'
        : d.days < 0 ? d.abs + '일 지남 (' + d.weeks + '주 ' + d.rest + '일)' : '오늘이 바로 그 날');
      setRows('#date-rows', [
        ['기준일', val('#date-base')],
        ['목표일', val('#date-target')],
        ['남은 일수', fmt(d.days) + '일']
      ]);
    } else {
      setText('#date-main', '—');
      setText('#date-sub', '날짜를 입력해 주세요');
    }
    const a = CALC.age({ birth: val('#date-birth'), base: val('#date-base') });
    if (a) {
      setText('#age-main', a.full + '세');
      setRows('#age-rows', [
        ['연 나이', a.korean + '세'],
        ['다음 생일까지', a.untilNext + '일'],
        ['태어난 뒤', fmt(a.daysAlive) + '일'],
        ['띠', a.zodiac + '띠']
      ]);
      let insight = d ? d.days === 0 ? '오늘이 바로 그 날이에요!' : d.label + ' — ' + (d.days > 0 ? d.abs + '일 남았어요' : d.abs + '일 지났어요') + '. 만 나이는 ' + a.full + '세, 다음 생일까지 ' + a.untilNext + '일이에요.' : '만 나이는 ' + a.full + '세예요.';
      INSIGHT = insight;
      setText('#calc-insight', insight);
      SUMS.date = '[날짜] ' + (d ? d.label + ' (' + d.abs + '일)' : '') + ' / 만 ' + a.full + '세 (연 나이 ' + a.korean + '세, 다음 생일 ' + a.untilNext + '일 전)';
    }
  };

  RUN.text = function () {
    const s = val('#text-input');
    const t = CALC.textStats(s);
    setText('#text-main', fmt(t.chars) + '자');
    setText('#text-sub', '공백 제외 ' + fmt(t.noSpace) + '자');
    setRows('#text-rows', [
      ['공백 포함', fmt(t.chars) + '자'],
      ['공백 제외', fmt(t.noSpace) + '자'],
      ['단어 수', fmt(t.words) + '개'],
      ['줄 수', fmt(t.lines) + '줄'],
      ['UTF-8 바이트', fmt(t.utf8) + ' byte'],
      ['EUC-KR 바이트', fmt(t.euckr) + ' byte']
    ]);
    let insight = t.chars === 0 ? '글을 붙여넣으면 글자수와 바이트를 실시간으로 세어 드려요.' : '공백 포함 ' + fmt(t.chars) + '자, 공백 제외 ' + fmt(t.noSpace) + '자예요. 한글 2바이트 기준(EUC-KR)으로는 ' + fmt(t.euckr) + '바이트, UTF-8로는 ' + fmt(t.utf8) + '바이트예요.';
    INSIGHT = insight;
    setText('#calc-insight', insight);
    SUMS.text = '[글자수] ' + fmt(t.chars) + '자(공백 포함) / ' + fmt(t.noSpace) + '자(공백 제외) / '
      + fmt(t.words) + '단어 / ' + fmt(t.lines) + '줄 / UTF-8 ' + fmt(t.utf8) + 'B · EUC-KR ' + fmt(t.euckr) + 'B';
  };

  RUN.bmi = function () {
    const height = clamp(nval('#bmi-height'), 50, 250);
    const weight = clamp(nval('#bmi-weight'), 10, 500);
    const age = clamp(nval('#bmi-age'), 1, 120);
    const r = CALC.bmi({
      height, weight, age,
      sex: segVal('bmi-sex') || 'm', activity: Number(segVal('bmi-activity') || 1.2)
    });
    const subEl = $('#bmi-sub');
    if (r.bmi > 0) {
      setText('#bmi-main', (Math.round(r.bmi * 10) / 10).toString());
      if (subEl) {
        subEl.textContent = r.grade + ' ';
        const b = document.createElement('span');
        b.className = 'badge' + (r.tone === 'good' ? '' : ' warn');
        b.textContent = '대한비만학회 기준';
        subEl.appendChild(b);
      }
    } else {
      setText('#bmi-main', '—');
      if (subEl) subEl.textContent = '키와 체중을 입력하세요';
    }
    setRows('#bmi-rows', [
      ['기초대사량(BMR)', won(r.bmr) + ' kcal'],
      ['활동대사량(TDEE)', won(r.tdee) + ' kcal'],
      ['표준체중(22)', (Math.round(r.stdWeight * 10) / 10) + ' kg'],
      ['정상 체중 범위', (Math.round(r.healthyMin * 10) / 10) + '~' + (Math.round(r.healthyMax * 10) / 10) + ' kg'],
      ['감량 목표', won(r.lose) + ' kcal'],
      ['유지', won(r.keep) + ' kcal'],
      ['증량 목표', won(r.gain) + ' kcal']
    ]);
    setText('#bmi-note', '기초대사량은 Mifflin-St Jeor 식(남 10W+6.25H−5A+5, 여 −161)입니다. 대한비만학회 비만 진료지침 개정 10판(2026-12-10) 기준은 18.5 미만 저체중, 18.5~22.9 정상, 23~24.9 비만 전단계, 25 이상 비만입니다. 권장 칼로리는 활동대사량에서 감량 −500kcal, 증량 +300kcal로 계산한 참고값입니다.');
    let insight;
    if (r.bmi <= 0) insight = '키와 체중을 입력하면 BMI와 하루 권장 칼로리를 계산해 드려요.';
    else insight = 'BMI ' + (Math.round(r.bmi * 10) / 10) + '로 ' + r.grade + '이에요. 유지 칼로리는 하루 ' + won(r.tdee) + ' kcal, 감량은 ' + won(r.lose) + ' kcal, 증량은 ' + won(r.gain) + ' kcal예요.';
    INSIGHT = insight;
    setText('#calc-insight', insight);
    SUMS.bmi = '[BMI] ' + (Math.round(r.bmi * 10) / 10) + ' (' + r.grade + ') · BMR ' + won(r.bmr) + 'kcal · TDEE ' + won(r.tdee) + 'kcal';
  };

  RUN.fuel = function () {
    const r = CALC.fuel({
      distance: clamp(nval('#fuel-distance'), 0, 1e6),
      mileage: clamp(nval('#fuel-mileage'), 0, 1e3),
      price: clamp(nval('#fuel-price'), 0, 1e5),
      month: clamp(nval('#fuel-month'), 0, 1e6),
      price2: clamp(nval('#fuel-price2'), 0, 1e5)
    });
    setText('#fuel-main', won(r.cost));
    setText('#fuel-sub', '필요 연료 ' + (Math.round(r.liters * 100) / 100) + 'L');
    setRows('#fuel-rows', [
      ['1회 주행거리', fmt(nval('#fuel-distance')) + ' km'],
      ['필요 연료', (Math.round(r.liters * 100) / 100) + ' L'],
      ['1km당 유류비', won(r.perKm)],
      ['월 주행 연료', (Math.round(r.monthLiters * 100) / 100) + ' L'],
      ['월 주유비', won(r.monthCost), 'total'],
      ['다른 유가 기준 월 비용', won(r.altCost)],
      ['월 차액', (r.diff >= 0 ? '+' : '−') + won(Math.abs(r.diff))]
    ]);
    setText('#fuel-note', '유류비 = 주행거리 ÷ 연비 × 유가입니다. 실제 연비는 도로 상황·공회전·에어컨 사용에 따라 달라지며, 연비는 차량 표시값보다 10~20% 낮게 나오는 경우가 많습니다. 정부 유류세 인하(휘발유 15%·경유/부탄 25%, 대통령령 제36868호)는 2027-01-31까지 한시 적용되며 2월 이후는 미정입니다.');
    let insight = r.mileage <= 0 || r.price <= 0 ? '주행거리·연비·유가를 입력하면 주유비를 계산해 드려요.' : '한 번 ' + fmt(nval('#fuel-distance')) + 'km 주행에 ' + won(r.cost) + ', 월 ' + fmt(nval('#fuel-month')) + 'km 기준 월 주유비는 ' + won(r.monthCost) + '이에요. 1km당 약 ' + won(r.perKm) + '이 들어요.';
    INSIGHT = insight;
    setText('#calc-insight', insight);
    SUMS.fuel = '[유류비] ' + fmt(nval('#fuel-distance')) + 'km ÷ ' + nval('#fuel-mileage') + 'km/L × ' + won(nval('#fuel-price'))
      + ' = ' + won(r.cost) + ' / 월 ' + won(r.monthCost);
  };

  RUN.wage = function () {
    const hourly = clamp(nval('#wage-hourly'), 0, 1e6);
    const hours = clamp(nval('#wage-hours'), 0, 24);
    const days = clamp(nval('#wage-days'), 0, 7);
    const r = CALC.wage({ hourly, hours, days });
    setText('#wage-main', won(r.monthPay));
    setText('#wage-sub', '주휴수당 ' + won(r.holidayPay) + ' · 월 ' + r.monthHours + '시간 환산');
    setRows('#wage-rows', [
      ['주 소정근로시간', r.weekHours + '시간'],
      ['주휴수당(주)', r.eligible ? won(r.holidayPay) + ' (' + r.holidayHours + '시간)' : '주 15시간 미만'],
      ['주급 합계', won(r.weekPay + r.holidayPay)],
      ['월 환산 근로시간', r.monthHours + '시간'],
      ['월급(주휴 포함)', won(r.monthPay), 'total'],
      ['월급(주휴 제외)', won(r.monthBase)]
    ]);

    const l = CALC.lotto({ prize: clamp(nval('#lotto-prize'), 0, 1e13) });
    setText('#lotto-main', won(l.net));
    const lottoRateTxt = l.bracket === 'exempt' ? '비과세(200만원 이하)' : l.bracket === '33' ? '초과분 33% (3억까지 22%)' : '22% (200만원 초과~3억원)';
    setRows('#lotto-rows', [
      ['당첨금', won(l.prize)],
      ['세금', l.tax > 0 ? '−' + won(l.tax) : '없음'],
      ['적용 세율', lottoRateTxt],
      ['실수령액', won(l.net), 'total']
    ]);
    setText('#wage-note', '주휴수당은 1주 소정근로시간이 15시간 이상이고 개근했을 때 발생하며, (주 소정근로시간 ÷ 40) × 8시간 × 시급으로 계산합니다(최대 8시간분). 2027년 최저임금 10,700원의 월 환산액은 월 209시간 기준 2,236,300원이고, 이 계산기는 4.345주 기준(208.6시간)으로 2,232,020원을 보여 줍니다. 로또 당첨금은 200만원 이하 비과세, 200만원 초과~3억원 22%, 3억원 초과분에만 33%(소득세 30% + 지방세 3%)를 원천징수합니다.');
    let insight;
    if (hourly <= 0) insight = '시급과 근로시간을 입력하면 주휴수당을 포함한 월급을 계산해 드려요.';
    else if (!r.eligible) insight = '주 소정근로시간이 ' + r.weekHours + '시간으로 15시간 미만이면 주휴수당은 발생하지 않아요.';
    else insight = '시급 ' + won(hourly) + ' · 주 ' + r.weekHours + '시간이면 주휴수당 ' + won(r.holidayPay) + '을 더해 월 약 ' + won(r.monthPay) + '이에요.' + (l.prize > 0 ? ' 로또 ' + eok(l.prize) + ' 실수령은 ' + won(l.net) + '이에요.' : '');
    INSIGHT = insight;
    setText('#calc-insight', insight);
    SUMS.wage = '[시급] ' + won(hourly) + ' × 주 ' + r.weekHours + '시간 → 월급 ' + won(r.monthPay)
      + ' (주휴 ' + won(r.holidayPay) + ') / [로또] ' + won(l.prize) + ' → 실수령 ' + won(l.net);
  };

  function run() {
    if (RUN[KEY]) {
      try { RUN[KEY](); } catch (err) { console.error(KEY, err); }
    }
    updateSticky();
  }

  /* --------------------------- 이벤트 --------------------------- */
  PANEL.addEventListener('input', (e) => {
    if (e.target.classList.contains('money')) moneyFormat(e.target);
    if (e.target.id === 'sever-total' || e.target.id === 'sever-days') e.target.dataset.touched = '1';
    if (e.target.id === 'rent-rate') e.target.dataset.touched = '1';
    if (e.target.classList.contains('num') && e.target.inputMode !== 'decimal' && /e/i.test(e.target.value)) {
      e.target.value = e.target.value.replace(/[^0-9]/g, '');
    }
    run();
    syncURL();
  });
  PANEL.addEventListener('change', () => { run(); syncURL(); });
  PANEL.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (btn) {
      const seg = btn.closest('.seg');
      Array.prototype.forEach.call(seg.children, (b) => b.setAttribute('aria-selected', String(b === btn)));
      if (btn.closest('#rent-dir')) {
        const rateEl = $('#rent-rate');
        if (rateEl) delete rateEl.dataset.touched;
      }
      run(); syncURL();
      return;
    }
    const chip = e.target.closest('.chip');
    if (chip) {
      const row = chip.closest('.chips');
      const id = row && row.dataset.target;
      if (id) {
        const input = document.getElementById(id);
        if (input) {
          if (chip.dataset.set !== undefined) input.value = Number(chip.dataset.set).toLocaleString('ko-KR');
          else if (chip.dataset.add !== undefined) {
            const next = clamp(num(input.value) + Number(chip.dataset.add), 0, 1e15);
            input.value = next.toLocaleString('ko-KR');
            if (id === 'sever-total') input.dataset.touched = '1';
            if (id === 'rent-rate') input.dataset.touched = '1';
          }
          run(); syncURL();
        }
      }
      return;
    }
    const copyBtn = e.target.closest('[data-copy]');
    if (copyBtn) {
      const key = copyBtn.dataset.copy;
      copy(SUMS[key] || '계산 결과가 없습니다.');
      const orig = copyBtn.textContent;
      copyBtn.textContent = '복사됨!';
      setTimeout(() => { copyBtn.textContent = orig; }, 1400);
    }
  });
  const textCopy = $('#text-copy');
  if (textCopy) textCopy.addEventListener('click', () => { const s = val('#text-input'); copy(s); toast(s ? '복사됨!' : '복사할 내용이 없어요'); });
  const textClear = $('#text-clear');
  if (textClear) textClear.addEventListener('click', () => { const el = $('#text-input'); if (el) { el.value = ''; el.focus(); } run(); });

  /* --------------------------- URL 조건 공유 --------------------------- */
  const SLUG = {
    net: 'salary-2027', card: 'card-deduction', sever: 'severance-unemployment', loan: 'loan-interest',
    rent: 'jeonse-monthly', broker: 'brokerage-fee', acq: 'acquisition-tax', avg: 'stock-average',
    saving: 'deposit-savings', unit: 'unit-price-discount', vat: 'vat', date: 'dday-age',
    text: 'text-bytes', bmi: 'bmi-calorie', fuel: 'fuel-cost', wage: 'hourly-lotto'
  };
  const RE = {
    money: /^\d{1,15}$/,
    num: /^-?\d{1,7}(\.\d{1,4})?$/,
    date: /^\d{4}-\d{2}-\d{2}$/
  };

  function segOptions(name) {
    const seg = $('.seg[data-seg="' + name + '"]');
    return seg ? $$('.seg-btn', seg).map((b) => b.dataset.v) : [];
  }
  function validDate(v) {
    if (!RE.date.test(v)) return false;
    const t = new Date(v + 'T00:00:00Z');
    return !isNaN(t) && t.toISOString().slice(0, 10) === v;
  }

  // 파라미터 하나를 검증해 요소에 적용. 적용했으면 true
  function applyParam(key, value) {
    if (typeof value !== 'string' || value.length > 64) return false;
    // 친근한 별칭(실수령액)
    if (KEY === 'net') {
      const alias = {
        salary: '#net-pay', monthly: '#net-pay', taxfree: '#net-exempt',
        dependents: '#net-dependents', children: '#net-children'
      };
      if (alias[key] && RE.money.test(value)) {
        const el = $(alias[key]);
        if (!el) return false;
        if (key === 'monthly') { setSeg('net-mode', 'monthly'); }
        if (key === 'salary') { setSeg('net-mode', 'annual'); }
        el.value = Number(value).toLocaleString('ko-KR');
        if (key === 'dependents' || key === 'children') el.value = String(Math.min(10, Number(value)));
        return true;
      }
      if (key === 'year' && (value === '2026' || value === '2027')) { setSeg('net-year', value); return true; }
    }
    if (key.indexOf('s_') === 0) {
      const name = key.slice(2);
      if (segOptions(name).indexOf(value) >= 0) { setSeg(name, value); return true; }
      return false;
    }
    if (key.indexOf('c_') === 0) {
      const el = document.getElementById(key.slice(2));
      if (el && el.type === 'checkbox' && (value === '1' || value === '0')) { el.checked = value === '1'; return true; }
      return false;
    }
    if (key.indexOf('f_') === 0) {
      const el = document.getElementById(key.slice(2));
      if (!el || !PANEL.contains(el)) return false;
      if (el.classList.contains('money')) {
        if (!RE.money.test(value)) return false;
        el.value = Number(value).toLocaleString('ko-KR');
        return true;
      }
      if (el.type === 'date') {
        if (!validDate(value)) return false;
        el.value = value;
        return true;
      }
      if (RE.num.test(value)) {
        el.value = value;
        return true;
      }
    }
    return false;
  }
  function setSeg(name, v) {
    const seg = $('.seg[data-seg="' + name + '"]');
    if (!seg) return;
    $$('.seg-btn', seg).forEach((b) => b.setAttribute('aria-selected', String(b.dataset.v === v)));
  }
  function applyQuery() {
    let q;
    try { q = new URLSearchParams(location.search); } catch (e) { return; }
    q.forEach((v, k) => { applyParam(k, v); });
  }
  function buildQuery() {
    const p = new URLSearchParams();
    if (KEY === 'net') {
      const mode = segVal('net-mode') || 'annual';
      p.set(mode === 'annual' ? 'salary' : 'monthly', String(Math.round(nval('#net-pay'))));
      p.set('taxfree', String(Math.round(nval('#net-exempt'))));
      p.set('dependents', String(Math.min(10, Math.round(nval('#net-dependents')) || 1)));
      p.set('children', String(Math.min(10, Math.round(nval('#net-children')))));
      p.set('year', segVal('net-year') || '2027');
      return p.toString();
    }
    $$('.seg[data-seg]', PANEL).forEach((seg) => {
      const on = $('.seg-btn[aria-selected="true"]', seg);
      if (on && on.dataset.v !== '') p.set('s_' + seg.dataset.seg, on.dataset.v);
    });
    $$('input', PANEL).forEach((el) => {
      if (!el.id) return;
      if (el.type === 'checkbox') { if (el.checked) p.set('c_' + el.id, '1'); return; }
      if (el.type === 'date') { if (validDate(el.value)) p.set('f_' + el.id, el.value); return; }
      const raw = String(el.value).replace(/,/g, '').trim();
      if (!raw) return;
      if (el.classList.contains('money')) { if (RE.money.test(raw) && raw !== '0') p.set('f_' + el.id, raw); }
      else if (RE.num.test(raw) && raw !== '0') p.set('f_' + el.id, raw);
    });
    return p.toString();
  }
  let lastQuery = '';
  function syncURL() {
    if (document.body.dataset.share === 'off') return;
    const qs = buildQuery();
    if (qs === lastQuery) return;
    lastQuery = qs;
    try {
      const url = location.pathname + (qs ? '?' + qs : '') + (location.hash || '');
      history.replaceState(null, '', url);
    } catch (e) { /* file:// 등에서는 무시 */ }
  }

  /* --------------------------- 초기화 / 링크 복사 --------------------------- */
  let INITIAL = null;
  function snapshot() {
    const inputs = $$('input', PANEL).map((el) => ({ id: el.id, v: el.value, c: el.checked, t: el.dataset.touched || '' }));
    const segs = $$('.seg[data-seg]', PANEL).map((seg) => ({ name: seg.dataset.seg, v: segVal(seg.dataset.seg) }));
    return { inputs, segs };
  }
  function restore(snap) {
    if (!snap) return;
    snap.segs.forEach((s) => setSeg(s.name, s.v));
    snap.inputs.forEach((it) => {
      const el = it.id ? document.getElementById(it.id) : null;
      if (!el) return;
      el.value = it.v;
      el.checked = it.c;
      if (it.t) el.dataset.touched = it.t; else delete el.dataset.touched;
    });
  }
  const resetBtn = $('#calc-reset');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      restore(INITIAL);
      try { history.replaceState(null, '', location.pathname); } catch (e) {}
      lastQuery = '';
      run();
      toast('초기값으로 되돌렸어요');
    });
  }
  const linkBtn = $('#share-link');
  if (linkBtn) {
    linkBtn.addEventListener('click', () => {
      syncURL();
      copy(location.origin === 'null' ? location.href : location.href);
      const orig = linkBtn.textContent;
      linkBtn.textContent = '링크 복사됨!';
      setTimeout(() => { linkBtn.textContent = orig; }, 1400);
    });
  }

  /* --------------------------- 최근 사용 --------------------------- */
  function recordRecent() {
    if (document.body.dataset.hub === '1') return;
    const slug = SLUG[KEY];
    if (!slug) return;
    try {
      const prev = JSON.parse(localStorage.getItem('hannun-recent') || '[]');
      const list = Array.isArray(prev) ? prev.filter((s) => typeof s === 'string' && s !== slug) : [];
      list.unshift(slug);
      localStorage.setItem('hannun-recent', JSON.stringify(list.slice(0, 6)));
    } catch (e) { /* 저장소를 못 쓰면 무시 */ }
  }

  /* --------------------------- 테마 --------------------------- */
  const root = document.documentElement;
  const toggle = $('#theme-toggle');
  function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(theme === 'dark'));
      toggle.setAttribute('aria-label', theme === 'dark' ? '라이트 모드로 바꾸기' : '다크 모드로 바꾸기');
    }
  }
  let savedTheme = null;
  try { savedTheme = localStorage.getItem('hannun-theme'); } catch (e) { savedTheme = null; }
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : (prefersDark ? 'dark' : 'light'));
  if (toggle) {
    toggle.addEventListener('click', () => {
      const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try { localStorage.setItem('hannun-theme', next); } catch (e) { /* ignore */ }
    });
  }

  /* --------------------------- 모바일 하단 요약 배지 --------------------------- */
  let sticky = null, ssCap = null, ssVal = null;
  function buildSticky() {
    if (!RESULT || document.body.dataset.sticky === 'off') return;
    sticky = document.createElement('button');
    sticky.type = 'button';
    sticky.className = 'sticky-sum';
    sticky.id = 'sticky-sum';
    sticky.hidden = true;
    sticky.setAttribute('aria-label', '계산 결과 보기');
    ssCap = document.createElement('span');
    ssCap.className = 'ss-cap';
    ssVal = document.createElement('strong');
    ssVal.className = 'ss-val';
    const go = document.createElement('span');
    go.className = 'ss-go';
    go.textContent = '결과 보기 ↑';
    sticky.appendChild(ssCap);
    sticky.appendChild(ssVal);
    sticky.appendChild(go);
    sticky.addEventListener('click', () => {
      RESULT.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    document.body.appendChild(sticky);
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        const visible = entries[0] && entries[0].isIntersecting;
        sticky.hidden = !!visible;
      }, { rootMargin: '0px 0px -20% 0px' });
      io.observe(RESULT);
    }
  }
  function updateSticky() {
    if (!sticky || !RESULT) return;
    const cap = RESULT.querySelector('.result-cap');
    const numEl = RESULT.querySelector('.result-num');
    if (ssCap) ssCap.textContent = cap ? cap.textContent : '결과';
    if (ssVal) ssVal.textContent = numEl ? numEl.textContent : '';
  }

  /* --------------------------- 시작 --------------------------- */
  function boot() {
    if (KEY === 'card' && !/[?&]s_card-year=/.test(location.search)) {
      // 기본 연도: 2027년 1~2월 연말정산 시즌엔 2026년 사용분, 2027년 3월 이후엔 2027년 사용분
      const now = new Date(Date.now() + 9 * 3600 * 1000);
      const y = now.getUTCFullYear();
      const m = now.getUTCMonth() + 1;
      setSeg('card-year', (y < 2027 || (y === 2027 && m <= 2)) ? '2026' : '2027');
    }
    INITIAL = snapshot();
    buildSticky();
    applyQuery();
    run();
    lastQuery = '';
    if (location.search) { lastQuery = buildQuery(); }
    recordRecent();
    const base = $('#date-base');
    if (base && !base.value) { base.value = todayISO(); run(); }
    window.HANNUN_READY = true;
  }
  boot();
})();
