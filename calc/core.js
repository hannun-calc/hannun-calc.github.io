/* ==========================================================================
   한눈계산 — core.js (순수 계산 로직)
   2026–2027년 공개 법령·고시를 반영한 한국형 생활 계산기 16종.
   계산 로직은 window.CALC 에 순수 함수로 노출되어 자동 테스트에서 직접 검증합니다.
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------ 상수 ------------------------------ */
  // 4대보험 근로자 부담 요율(%), 최저임금, 실업급여 상·하한
  const RATES = {
    2026: {
      pension: 4.75,        // 국민연금 근로자 4.75% (전체 9.5%)
      healthTotal: 7.19,    // 건강보험 전체 요율
      ltcIncome: 0.9448,    // 장기요양 소득 대비 요율
      emp: 0.9,             // 고용보험 실업급여 근로자 0.9%
      pensionMin: 410000, pensionMax: 6590000,   // 기준소득월액 상·하한 (2026.7~2027.6)
      healthMin: 10080, healthMax: 4591740,      // 근로자 몫 건강보험료 상·하한
      minWage: 10320,
      benefitCap: 68100, benefitLowerRate: 0.8, baseCap: 113500,
      label: '2026년'
    },
    2027: {
      pension: 5.0,         // 국민연금 근로자 5.0% (전체 10%) — 국민연금법 부칙(법률 제20903호) 확정
      healthTotal: 7.19,    // 동결 확정 (건정심 2026-09-08)
      ltcIncome: 0.9994,    // 확정 — 노인장기요양보험법 시행령 대통령령 제37003호(2026-12-29 공포, 2027-01-01 시행), 건보료의 13.90%
      emp: 1.0,             // 확정 — 고용산재보험료징수법 시행령 대통령령 제37053호(2026-12-31 공포, 2027-01-01 시행), 전체 2.0%
      pensionMin: 410000, pensionMax: 6590000,   // 2026.7~2027.6 고시(제2026-31호). 2027.7~2028.6은 시한 2027-03-31 재고시 전
      healthMin: 10080, healthMax: 4715790,      // 근로자 몫 상·하한 — 보건복지부고시 제2026-280호(2026-12-28 발령, 2027-01-01 시행)
      minWage: 10700,
      benefitCap: 70568, benefitLowerRate: 0.8, baseCap: 117614.4, // 고용보험법 시행령 대통령령 제37052호(2026-12-31 공포, 2027-01-01 시행)
      label: '2027년'
    }
  };

  const TAX_BRACKETS = [
    [14000000, 0.06, 0],
    [50000000, 0.15, 1260000],
    [88000000, 0.24, 5760000],
    [150000000, 0.35, 15440000],
    [300000000, 0.38, 19940000],
    [500000000, 0.40, 25940000],
    [1000000000, 0.42, 35940000],
    [Infinity, 0.45, 65940000]
  ];

  /* ------------------------------ 유틸 ------------------------------ */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.prototype.slice.call(r.querySelectorAll(s));
  const f10 = (n) => Math.floor(n / 10) * 10;                 // 10원 미만 절사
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
    const v = Math.round(n * Math.pow(10, d)) / Math.pow(10, d);
    return (v % 1 === 0 ? String(v) : v.toFixed(d).replace(/0+$/, '').replace(/\.$/, '')) + '%';
  };
  // 억/만 단위 요약
  const eok = (n) => {
    if (n >= 100000000) {
      const v = Math.round(n / 1000000) / 100;
      return v.toLocaleString('ko-KR') + '억원';
    }
    if (n >= 10000) return fmt(n / 10000) + '만원';
    return won(n);
  };

  /* --------------------------- 순수 계산 함수 --------------------------- */
  const CALC = {};

  // 근로소득공제 (소득세법 제47조①)
  CALC.laborIncomeDeduction = function (gross) {
    if (gross <= 0) return 0;
    let d;
    if (gross <= 5000000) d = gross * 0.7;
    else if (gross <= 15000000) d = 3500000 + (gross - 5000000) * 0.4;
    else if (gross <= 45000000) d = 7500000 + (gross - 15000000) * 0.15;
    else if (gross <= 100000000) d = 12000000 + (gross - 45000000) * 0.05;
    else d = 14750000 + (gross - 100000000) * 0.02;
    return Math.min(d, 20000000);
  };

  // 종합소득 기본세율 (소득세법 제55조①)
  CALC.incomeTax = function (base) {
    if (base <= 0) return 0;
    for (const [cap, rate, prog] of TAX_BRACKETS) {
      if (base <= cap) return Math.max(0, base * rate - prog);
    }
    return 0;
  };

  // 근로소득세액공제 한도 (소득세법 제59조②)
  CALC.earnedCreditLimit = function (gross) {
    if (gross <= 33000000) return 740000;
    if (gross <= 70000000) return Math.max(660000, 740000 - (gross - 33000000) * 0.008);
    if (gross <= 120000000) return Math.max(500000, 660000 - (gross - 70000000) * 0.5);
    return Math.max(200000, 500000 - (gross - 120000000) * 0.5);
  };

  // 자녀세액공제 (소득세법 제59조의2①) — 1명 25만, 2명 55만, 3명 이상 55만+40만/명
  CALC.childCredit = function (n) {
    n = Math.max(0, Math.round(n));
    if (n <= 0) return 0;
    if (n === 1) return 250000;
    if (n === 2) return 550000;
    return 550000 + (n - 2) * 400000;
  };

  // 실수령액
  CALC.netPay = function (o) {
    const R = RATES[String(o.year)] || RATES[2027];
    const annual = o.mode === 'annual' ? o.amount : o.amount * 12;
    const monthGross = annual / 12;
    const exempt = Math.min(o.exemption || 0, monthGross);
    const monthTaxable = Math.max(0, monthGross - exempt);

    const pension = f10(clamp(monthTaxable, R.pensionMin, R.pensionMax) * R.pension / 100);
    const health = clamp(f10(monthTaxable * R.healthTotal / 100 / 2), R.healthMin, R.healthMax);
    const ltc = Math.floor(health * (R.ltcIncome / R.healthTotal));
    const emp = f10(monthTaxable * R.emp / 100);
    const insurance = pension + health + ltc + emp;

    const annualTaxable = Math.max(0, annual - exempt * 12);
    const laborDed = CALC.laborIncomeDeduction(annualTaxable);
    const laborIncome = Math.max(0, annualTaxable - laborDed);
    const socialDed = insurance * 12;
    const personal = 1500000 * Math.max(1, Math.round(o.dependents || 1));
    const base = Math.max(0, laborIncome - socialDed - personal);

    const calcTax = CALC.incomeTax(base);
    let earned = calcTax <= 1300000 ? calcTax * 0.55 : 715000 + (calcTax - 1300000) * 0.3;
    earned = Math.min(earned, CALC.earnedCreditLimit(annualTaxable));
    const credits = earned + CALC.childCredit(o.children || 0) + 130000; // 표준세액공제 13만
    const incomeTax = Math.max(0, Math.round(calcTax - credits));
    const localTax = Math.round(incomeTax * 0.1);

    const monthTax = incomeTax / 12;
    const monthLocal = localTax / 12;
    const deduction = insurance + monthTax + monthLocal;
    const net = monthGross - deduction;

    return {
      annual, monthGross, exempt, monthTaxable,
      pension, health, ltc, emp, insurance,
      laborDed, base, calcTax, earned, incomeTax, localTax,
      monthTax, monthLocal, deduction, net,
      netAnnual: net * 12,
      deductRate: monthGross > 0 ? (deduction / monthGross) * 100 : 0,
      rates: R
    };
  };

  // 카드 소득공제 (조세특례제한법 제126조의2, 시행령 제121조의2)
  // year: '2026'(2027년 1~2월 연말정산, 부칙 제68조로 종전 규칙 유지) / '2027'(법률 제22152호, 2026-12-22)
  CALC.cardLimit = function (gross, children) {
    const n = Math.max(0, Math.round(children || 0));
    if (gross <= 70000000) return n >= 2 ? 4000000 : n === 1 ? 3500000 : 3000000;
    return n >= 2 ? 3000000 : n === 1 ? 2750000 : 2500000;
  };

  CALC.cardDeduction = function (o) {
    const year = String(o.year || '2026') === '2027' ? '2027' : '2026';
    const gross = Math.max(0, o.gross);
    const credit = Math.max(0, o.credit);
    const debit = Math.max(0, o.debit);
    // 2027년 사용분부터 대중교통 40% 별도공제는 폐지(신용 15%·체크 30%로 통합)되어 계산에서 제외합니다.
    const transit = year === '2026' ? Math.max(0, o.transit || 0) : 0;
    const market = Math.max(0, o.market || 0);
    const cultural = Math.max(0, o.cultural || 0);
    const total = credit + debit + transit + market + cultural;
    const threshold = gross * 0.25;
    const creditUse = Math.max(0, total - debit - transit - market - cultural);

    // 문화체육관광 30%: 2026년 사용분은 총급여 7천만원 이하만, 2027년 사용분은 총급여 제한 없음
    const culturalOK = year === '2027' ? true : gross <= 70000000;
    const soft = debit + (culturalOK ? cultural : 0);

    const dedRaw = creditUse * 0.15 + debit * 0.30 + transit * 0.40 + market * 0.40
      + (culturalOK ? cultural * 0.30 : 0);

    let orderDed;
    if (threshold <= creditUse) orderDed = threshold * 0.15;
    else if (threshold <= creditUse + soft) {
      orderDed = creditUse * 0.15 + (threshold - creditUse) * 0.30;
    } else {
      orderDed = creditUse * 0.15 + soft * 0.30 + (threshold - creditUse - soft) * 0.40;
    }

    const baseDed = Math.max(0, dedRaw - orderDed);
    const limit = CALC.cardLimit(gross, o.children);
    let deduction = Math.min(baseDed, limit);
    let extra = 0;
    let capped = false;

    if (baseDed > limit) {
      const extraAvailable = (transit + market) * 0.40;
      // 추가한도: 2026년 사용분 300/200만원 → 2027년 사용분 200/100만원
      const extraLimit = year === '2027'
        ? (gross <= 70000000 ? 2000000 : 1000000)
        : (gross <= 70000000 ? 3000000 : 2000000);
      extra = Math.min(baseDed - limit, extraAvailable, extraLimit);
      deduction = limit + extra;
      capped = true;
    }

    const shortfall = Math.max(0, threshold - total);
    // 체크카드로 100만원 전환 시 증가분
    const shift = 1000000;
    let shiftGain = 0;
    if (!o._noShift && credit > 0) {
      const alt = CALC.cardDeduction(Object.assign({}, o, {
        credit: Math.max(0, credit - shift),
        debit: debit + shift,
        _noShift: true
      }));
      shiftGain = Math.max(0, alt.deduction - deduction);
    }

    return {
      year, gross, total, threshold, creditUse, baseDed, limit, extra, deduction,
      capped, shortfall, progress: threshold > 0 ? Math.min(100, (total / threshold) * 100) : 0,
      shiftGain, culturalOK,
      transitIgnored: year === '2027' && Math.max(0, o.transit || 0) > 0,
      saving: Math.round(deduction * 0.165) // 소득세 15% + 지방세 가정
    };
  };

  // 퇴직금
  CALC.severance = function (o) {
    const join = new Date(o.join + 'T00:00:00+09:00');
    const leave = new Date(o.leave + 'T00:00:00+09:00');
    const workDays = Math.floor((leave - join) / 86400000) + 1;
    const total = Math.max(0, o.total);
    const days3 = Math.max(1, o.days3 || 92);
    const avgDaily = total / days3;
    const months = workDays / 30.4375;
    const eligible = workDays >= 365;
    const pay = eligible ? avgDaily * 30 * (workDays / 365) : 0;
    return { workDays, workYears: workDays / 365, avgDaily, months, eligible, pay };
  };

  // 실업급여 (구직급여)
  CALC.jobSeek = function (o) {
    const R = RATES[String(o.year)] || RATES[2026];
    const hours = Math.max(1, o.hours || 8);
    const baseDay = Math.min(Math.max(0, o.avgDaily), R.baseCap);
    const lower = R.minWage * hours * R.benefitLowerRate;
    const upper = R.benefitCap;
    let daily = baseDay * 0.6;
    if (daily > upper) daily = upper;
    if (daily < lower) daily = lower;

    const m = Math.max(0, Math.round(o.insuredMonths || 0));
    const aged = (o.age || 0) >= 50 || !!o.disabled;
    let days;
    if (m < 12) days = 120;
    else if (m < 36) days = aged ? 180 : 150;
    else if (m < 60) days = aged ? 210 : 180;
    else if (m < 120) days = aged ? 240 : 210;
    else days = aged ? 270 : 240;

    return {
      daily: Math.floor(daily), lower, upper, days,
      total: Math.floor(daily) * days,
      monthly: Math.floor(daily) * 30,
      aged, hours, minWage: R.minWage, baseDay
    };
  };

  // 대출 상환
  CALC.loan = function (o) {
    const P = Math.max(0, o.principal);
    const n = Math.max(1, Math.round(o.months));
    const r = (o.ratePct || 0) / 100 / 12;
    const type = o.type || 'equal';

    if (type === 'equal') {
      const pay = r === 0 ? P / n : P * r / (1 - Math.pow(1 + r, -n));
      const total = pay * n;
      return { type, first: pay, last: pay, monthlyAvg: pay, total, interest: total - P };
    }
    if (type === 'principal') {
      const part = P / n;
      let interest = 0;
      for (let i = 0; i < n; i++) interest += (P - part * i) * r;
      const first = part + P * r;
      return { type, first, last: part + part * r, monthlyAvg: (P + interest) / n, total: P + interest, interest };
    }
    const monthly = P * r;
    const interest = monthly * n;
    return { type, first: monthly, last: monthly + P, monthlyAvg: monthly, total: P + interest, interest };
  };

  // 전월세 전환
  CALC.rentConvert = function (o) {
    const rate = Math.max(0, o.ratePct) / 100;
    const yearly = Math.max(0, o.ratePct);
    if (o.dir === 'toJeonse') {
      const deposit = Math.max(0, o.deposit);
      const monthly = Math.max(0, o.monthly);
      const needed = rate > 0 ? monthly * 12 / rate : 0;
      return { dir: o.dir, jeonse: deposit + needed, needed, monthly, rate: yearly, deposit };
    }
    const deposit = Math.max(0, o.deposit);
    const keep = Math.min(Math.max(0, o.keep || 0), deposit);
    const convert = deposit - keep;
    const monthly = rate > 0 ? convert * rate / 12 : 0;
    return { dir: o.dir, convert, keep, deposit, monthly, yearly: convert * rate, rate: yearly, maxRate: 0 };
  };

  // 중개보수 상한 (공인중개사법 시행규칙 별표 1)
  CALC.brokerFee = function (o) {
    const type = o.type || 'sale';
    const target = o.target || 'house';
    const price = Math.max(0, o.price);
    const monthly = Math.max(0, o.monthly || 0);

    let deal = price;
    let dealNote = '';
    if (type === 'lease' && monthly > 0) {
      const by100 = price + monthly * 100;
      if (by100 < 50000000) {
        deal = price + monthly * 70;
        dealNote = '보증금 + 월세×70 (×100 합계가 5천만원 미만)';
      } else {
        deal = by100;
        dealNote = '보증금 + 월세×100';
      }
    }

    let rate, cap = Infinity;
    if (target === 'other') {
      rate = o.otherRate ? clamp(o.otherRate, 0, 0.9) : 0.9;
    } else if (target === 'officetel') {
      rate = type === 'sale' ? 0.5 : 0.4;
    } else if (type === 'sale') {
      if (deal < 50000000) { rate = 0.6; cap = 250000; }
      else if (deal < 200000000) { rate = 0.5; cap = 800000; }
      else if (deal < 900000000) { rate = 0.4; }
      else if (deal < 1200000000) { rate = 0.5; }
      else if (deal < 1500000000) { rate = 0.6; }
      else { rate = 0.7; }
    } else {
      if (deal < 50000000) { rate = 0.5; cap = 200000; }
      else if (deal < 100000000) { rate = 0.4; cap = 300000; }
      else if (deal < 600000000) { rate = 0.3; }
      else if (deal < 1200000000) { rate = 0.4; }
      else if (deal < 1500000000) { rate = 0.5; }
      else { rate = 0.6; }
    }

    const raw = deal * rate / 100;
    const fee = Math.floor(Math.min(raw, cap));
    const vat = o.vat ? Math.floor(fee * 0.1) : 0;
    return { deal, dealNote, rate, cap, raw, fee, vat, total: fee + vat, type, target };
  };

  // 주택 취득세 (지방세법)
  CALC.basicAcqRate = function (price) {
    if (price <= 600000000) return 1;
    if (price > 900000000) return 3;
    const r = (price / 100000000) * 2 / 3 - 3;
    return Math.round(r * 10000) / 10000;
  };

  CALC.acqTax = function (o) {
    const price = Math.max(0, o.price);
    const count = Math.max(1, Math.round(o.count || 1));
    const region = !!o.region;
    const over85 = !!o.over85;

    let rate, basic = true, tier;
    if (count >= 4) { rate = 12; basic = false; tier = '4주택 이상·법인 (12%)'; }
    else if (count === 3) {
      if (region) { rate = 12; basic = false; tier = '조정대상지역 3주택 (12%)'; }
      else { rate = 8; basic = false; tier = '비조정지역 3주택 (8%)'; }
    } else if (count === 2) {
      if (region) { rate = 8; basic = false; tier = '조정대상지역 2주택 (8% 중과)'; }
      else { rate = CALC.basicAcqRate(price); tier = '비조정지역 2주택 (기본세율 1~3%)'; }
    } else {
      rate = CALC.basicAcqRate(price);
      tier = '1주택 기본세율 (1~3%)';
    }

    const tax = Math.floor(price * rate / 100);
    const eduRate = basic ? rate * 0.1 : 0.4;
    const edu = Math.floor(price * eduRate / 100);
    let farmRate = 0;
    if (over85) farmRate = basic ? 0.2 : (rate === 8 ? 0.6 : 1.0);
    const farm = Math.floor(price * farmRate / 100);

    // 생애최초 취득세 감면 (지방세특례제한법 제36조의3) — 취득가액 12억원 이하·거주 목적
    // firstKind: 'none' | '300'(300만원: 60㎡ 이하·3억/수도권 6억 이하 비아파트·도시형·다가구·인구감소지역) | '200'(그 외)
    const kindRaw = o.firstKind != null ? String(o.firstKind) : (o.first ? '200' : 'none');
    const firstKind = kindRaw === '300' ? '300' : (kindRaw === '200' || kindRaw === 'true') ? '200' : 'none';
    const reliefOK = firstKind !== 'none' && price <= 1200000000;
    const reliefCap = firstKind === '300' ? 3000000 : 2000000;
    const relief = reliefOK ? Math.min(tax, reliefCap) : 0;
    const taxFinal = tax - relief;
    const total = taxFinal + edu + farm;

    return {
      price, rate, basic, tier, tax, edu, farm, eduRate, farmRate,
      relief, reliefOK, reliefCap, firstKind, taxFinal, total,
      effRate: price > 0 ? (total / price) * 100 : 0
    };
  };

  // 주식 물타기
  CALC.avgPrice = function (o) {
    const price = Math.max(0, o.price), qty = Math.max(0, o.qty);
    const addPrice = Math.max(0, o.addPrice), addQty = Math.max(0, o.addQty);
    const q = qty + addQty;
    const cost = price * qty + addPrice * addQty;
    const avg = q > 0 ? cost / q : 0;
    const target = (o.target || 0) / 100;
    return {
      avg, cost, qty: q, oldCost: price * qty, addCost: addPrice * addQty,
      targetPrice: avg * (1 + target),
      dropPct: price > 0 ? (avg / price - 1) * 100 : 0,
      risePct: addPrice > 0 ? (avg * (1 + target) / addPrice - 1) * 100 : 0,
      breakEven: avg
    };
  };

  // 예적금
  CALC.savings = function (o) {
    const amount = Math.max(0, o.amount);
    const n = Math.max(1, Math.round(o.months));
    const mr = (o.ratePct || 0) / 100 / 12;
    const compound = !!o.compound;
    const taxRate = (o.taxPct || 0) / 100;

    let principal, interest;
    if (o.kind === 'deposit') {
      principal = amount;
      interest = compound ? amount * (Math.pow(1 + mr, n) - 1) : amount * (o.ratePct / 100) * n / 12;
    } else {
      principal = amount * n;
      // 적금은 매달 초에 납입한다고 보고 계산합니다(단리 n(n+1)/2, 월복리는 연금현가식×（1+r)）
      interest = compound
        ? (mr === 0 ? 0 : amount * ((Math.pow(1 + mr, n) - 1) / mr) * (1 + mr)) - principal
        : amount * mr * (n * (n + 1) / 2);
    }
    const tax = interest * taxRate;
    const net = principal + interest - tax;
    return {
      principal, interest, tax, net,
      netInterest: interest - tax,
      retRate: principal > 0 ? ((interest - tax) / principal) * 100 : 0,
      annualRate: o.ratePct
    };
  };

  // 단가 비교
  CALC.unitPrice = function (o) {
    const unit = o.unit || 'g';
    const base = unit === 'ea' ? 1 : 100;
    const pa = (o.aqty > 0) ? o.aprice / (o.aqty / base) : 0;
    const pb = (o.bqty > 0) ? o.bprice / (o.bqty / base) : 0;
    let winner = null, diff = 0;
    if (pa > 0 && pb > 0) {
      winner = pa < pb ? 'A' : pa > pb ? 'B' : 'same';
      const low = Math.min(pa, pb), high = Math.max(pa, pb);
      diff = high > 0 ? ((high - low) / high) * 100 : 0;
    }
    return { pa, pb, winner, diff, unit, base };
  };

  // 부가세
  CALC.vat = function (o) {
    const amount = Math.max(0, o.amount);
    if (o.mode === 'inclusive') {
      const supply = Math.round(amount / 1.1);
      return { supply, vat: amount - supply, total: amount };
    }
    const vat = Math.round(amount * 0.1);
    return { supply: amount, vat, total: amount + vat };
  };

  // D-Day / 날짜
  CALC.dday = function (o) {
    const a = new Date(o.base + 'T00:00:00+09:00');
    const b = new Date(o.target + 'T00:00:00+09:00');
    if (isNaN(a) || isNaN(b)) return null;
    const days = Math.round((b - a) / 86400000);
    const label = days === 0 ? 'D-DAY' : days > 0 ? 'D-' + days : 'D+' + Math.abs(days);
    return {
      days, label, weeks: Math.floor(Math.abs(days) / 7),
      rest: Math.abs(days) % 7, abs: Math.abs(days),
      targetYear: b.getFullYear()
    };
  };

  // 만 나이 / 연 나이
  CALC.age = function (o) {
    const birth = new Date(o.birth + 'T00:00:00+09:00');
    const base = new Date(o.base + 'T00:00:00+09:00');
    if (isNaN(birth) || isNaN(base)) return null;
    let full = base.getFullYear() - birth.getFullYear();
    const passed = (base.getMonth() > birth.getMonth()) ||
      (base.getMonth() === birth.getMonth() && base.getDate() >= birth.getDate());
    if (!passed) full -= 1;
    const next = new Date(base.getFullYear(), birth.getMonth(), birth.getDate());
    if (next < base) next.setFullYear(base.getFullYear() + 1);
    const untilNext = Math.round((next - base) / 86400000);
    const daysAlive = Math.floor((base - birth) / 86400000);
    return {
      full, korean: base.getFullYear() - birth.getFullYear() + 1,
      untilNext, daysAlive, bornYear: birth.getFullYear(),
      zodiac: ['쥐','소','호랑이','토끼','용','뱀','말','양','원숭이','닭','개','돼지'][((birth.getFullYear() - 1900) % 12 + 12) % 12]
    };
  };

  // 글자수·바이트
  CALC.textStats = function (str) {
    const s = String(str || '');
    const chars = Array.from(s);
    const noSpace = chars.filter((c) => c !== ' ' && c !== '\n' && c !== '\t' && c !== '\u00a0').length;
    const words = s.trim() ? s.trim().split(/\s+/).filter(Boolean).length : 0;
    const lines = s === '' ? 0 : s.split(/\n/).length;
    const utf8 = typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(s).length
      : unescape(encodeURIComponent(s)).length;
    let euckr = 0;
    for (const ch of chars) {
      const cp = ch.codePointAt(0);
      euckr += cp < 128 ? 1 : 2;
    }
    return { chars: chars.length, noSpace, words, lines, utf8, euckr, bytes16: chars.length * 2 };
  };

  // BMI · BMR · 권장 칼로리
  CALC.bmi = function (o) {
    const h = Math.max(0, o.height) / 100;
    const w = Math.max(0, o.weight);
    const age = Math.max(0, o.age);
    const bmi = h > 0 ? w / (h * h) : 0;
    let grade, tone;
    if (bmi <= 0) { grade = '—'; tone = ''; }
    else if (bmi < 18.5) { grade = '저체중'; tone = 'warn'; }
    else if (bmi < 23) { grade = '정상'; tone = 'good'; }
    else if (bmi < 25) { grade = '비만 전단계'; tone = 'warn'; }
    else if (bmi < 30) { grade = '1단계 비만'; tone = 'warn'; }
    else if (bmi < 35) { grade = '2단계 비만'; tone = 'warn'; }
    else { grade = '3단계 비만'; tone = 'warn'; }

    const bmr = o.sex === 'f'
      ? 10 * w + 6.25 * o.height - 5 * age - 161
      : 10 * w + 6.25 * o.height - 5 * age + 5;
    const act = o.activity || 1.2;
    const tdee = bmr * act;
    const stdWeight = 22 * h * h;
    const diff = w - stdWeight;
    return {
      bmi, grade, tone, bmr, tdee, act, stdWeight, diff,
      lose: tdee - 500, keep: tdee, gain: tdee + 300,
      healthyMin: 18.5 * h * h, healthyMax: 22.9 * h * h
    };
  };

  // 주행 유류비
  CALC.fuel = function (o) {
    const distance = Math.max(0, o.distance);
    const mileage = Math.max(0, o.mileage);
    const price = Math.max(0, o.price);
    const month = Math.max(0, o.month);
    const liters = mileage > 0 ? distance / mileage : 0;
    const monthLiters = mileage > 0 ? month / mileage : 0;
    return {
      liters, cost: liters * price,
      monthLiters, monthCost: monthLiters * price,
      perKm: mileage > 0 ? price / mileage : 0,
      altCost: mileage > 0 ? monthLiters * Math.max(0, o.price2 || 0) : 0,
      diff: mileage > 0 ? monthLiters * (price - Math.max(0, o.price2 || 0)) : 0
    };
  };

  // 시급·주휴수당
  CALC.wage = function (o) {
    const hourly = Math.max(0, o.hourly);
    const hours = Math.max(0, o.hours);
    const days = Math.max(0, o.days);
    const weekHours = hours * days;
    const holidayHours = weekHours >= 15 ? Math.min(weekHours / 40, 1) * 8 : 0;
    const weekPay = weekHours * hourly;
    const holidayPay = holidayHours * hourly;
    const monthHours = Math.round((weekHours + holidayHours) * 4.345 * 10) / 10;
    const monthPay = hourly * monthHours;
    return {
      weekHours, holidayHours, weekPay, holidayPay, monthHours, monthPay,
      monthBase: hourly * weekHours * 4.345, eligible: weekHours >= 15
    };
  };

  // 로또 실수령액 — 200만원 이하 비과세 / 2백만 초과~3억 22% / 3억 초과분만 33%(누진・구간과세)
  CALC.lotto = function (o) {
    const prize = Math.max(0, o.prize);
    let tax, rate, bracket, label;
    if (prize <= 2000000) {
      tax = 0; rate = 0; bracket = 'exempt'; label = '비과세(200만원 이하)';
    } else if (prize <= 300000000) {
      tax = Math.round(prize * 0.22); rate = 0.22; bracket = '22';
      label = '200만원 초과 3억원 이하 · 22%(소득세 20% + 지방세 2%)';
    } else {
      tax = Math.round(300000000 * 0.22 + (prize - 300000000) * 0.33);
      rate = 0.33; bracket = '33';
      label = '3억원까지 22% + 3억원 초과분만 33%(소득세 30% + 지방세 3%)';
    }
    return {
      prize, rate, bracket, label, tax, net: prize - tax,
      effectiveRate: prize > 0 ? (tax / prize) * 100 : 0
    };
  };

  window.CALC = CALC;
  window.HANNUN_RATES = RATES;

  window.HANNUN = window.HANNUN || {};
  window.HANNUN.core = { RATES, TAX_BRACKETS };
})();
