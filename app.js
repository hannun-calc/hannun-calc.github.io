/* ==========================================================================
   한눈계산 — app.js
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
      pension: 5.0,         // 2027년 근로자 5.0% (전체 10%) — 국민연금법 부칙
      healthTotal: 7.19,    // 동결
      ltcIncome: 0.9994,    // 장기요양위원회 의결 (시행령 개정 전)
      emp: 1.0,             // 개정안 기준 (시행령 개정 전, 미확정)
      pensionMin: 410000, pensionMax: 6590000,
      healthMin: 10080, healthMax: 4591740,
      minWage: 10700,
      benefitCap: 68100, benefitLowerRate: 0.8, baseCap: 113500,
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

  // 카드 소득공제 (조세특례제한법 제126조의2)
  CALC.cardLimit = function (gross, children) {
    const n = Math.max(0, Math.round(children || 0));
    if (gross <= 70000000) return n >= 2 ? 4000000 : n === 1 ? 3500000 : 3000000;
    return n >= 2 ? 3000000 : n === 1 ? 2750000 : 2500000;
  };

  CALC.cardDeduction = function (o) {
    const gross = Math.max(0, o.gross);
    const credit = Math.max(0, o.credit);
    const debit = Math.max(0, o.debit);
    const transit = Math.max(0, o.transit || 0);
    const market = Math.max(0, o.market || 0);
    const cultural = Math.max(0, o.cultural || 0); // 총급여 7천만 이하 문화체육 30%
    const total = credit + debit + transit + market + cultural;
    const threshold = gross * 0.25;
    const creditUse = Math.max(0, total - debit - transit - market - cultural);

    const dedRaw = creditUse * 0.15 + debit * 0.30 + transit * 0.40 + market * 0.40
      + (gross <= 70000000 ? cultural * 0.30 : 0);

    let orderDed;
    if (threshold <= creditUse) orderDed = threshold * 0.15;
    else if (threshold <= creditUse + debit + (gross <= 70000000 ? cultural : 0)) {
      orderDed = creditUse * 0.15 + (threshold - creditUse) * 0.30;
    } else {
      const soft = debit + (gross <= 70000000 ? cultural : 0);
      orderDed = creditUse * 0.15 + soft * 0.30 + (threshold - creditUse - soft) * 0.40;
    }

    const baseDed = Math.max(0, dedRaw - orderDed);
    const limit = CALC.cardLimit(gross, o.children);
    let deduction = Math.min(baseDed, limit);
    let extra = 0;
    let capped = false;

    if (baseDed > limit) {
      const extraAvailable = (transit + market) * 0.40;
      const extraLimit = gross <= 70000000 ? 3000000 : 2000000;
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
      gross, total, threshold, creditUse, baseDed, limit, extra, deduction,
      capped, shortfall, progress: threshold > 0 ? Math.min(100, (total / threshold) * 100) : 0,
      shiftGain,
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

    const reliefOK = !!o.first && price <= 1200000000;
    const relief = reliefOK ? Math.min(tax, 2000000) : 0;
    const taxFinal = tax - relief;
    const total = taxFinal + edu + farm;

    return {
      price, rate, basic, tier, tax, edu, farm, eduRate, farmRate,
      relief, reliefOK, taxFinal, total,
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

  // 로또 실수령액
  CALC.lotto = function (o) {
    const prize = Math.max(0, o.prize);
    let rate = 0, label = '비과세(200만원 이하)';
    if (prize > 300000000) { rate = 0.33; label = '3억원 초과 · 33%(소득세 30% + 지방세 3%)'; }
    else if (prize > 2000000) { rate = 0.22; label = '200만원 초과 3억원 이하 · 22%(소득세 20% + 지방세 2%)'; }
    const tax = Math.round(prize * rate);
    return { prize, rate, label, tax, net: prize - tax };
  };

  window.CALC = CALC;
  window.HANNUN_RATES = RATES;

  /* ------------------------------ DOM ------------------------------ */
  const PANELS = $$('[data-calc]');
  const TABS = $$('.tab');
  const PILLS = $('#pills');
  const toastEl = $('#toast');
  const SUMS = {};

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toastEl.classList.remove('on'), 1800);
  }

  function setRows(sel, rows) {
    const el = typeof sel === 'string' ? $(sel) : sel;
    if (!el) return;
    el.innerHTML = rows.map((r) => {
      const cls = r[2] || '';
      const vCls = r[3] || '';
      return '<div class="row ' + cls + '"><span class="k">' + r[0] + '</span><span class="v ' + vCls + '">' + r[1] + '</span></div>';
    }).join('');
  }
  function setText(sel, txt) { const el = $(sel); if (el) el.textContent = txt; }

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
    const digits = input.value.replace(/[^0-9]/g, '');
    input.value = digits ? Number(digits).toLocaleString('ko-KR') : '';
  }

  function todayISO() {
    const d = new Date(Date.now() + 9 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  }

  /* --------------------------- 라우팅 --------------------------- */
  const calcTab = {};
  PANELS.forEach((p) => { calcTab[p.dataset.calc] = p.dataset.tab; });

  function renderNav(activeCalc) {
    const tab = calcTab[activeCalc] || 'tab1';
    TABS.forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === tab)));
    const list = PANELS.filter((p) => p.dataset.tab === tab);
    if (list.length <= 1) {
      PILLS.hidden = true;
      PILLS.innerHTML = '';
      return;
    }
    PILLS.hidden = false;
    PILLS.innerHTML = list.map((p) => {
      const on = p.dataset.calc === activeCalc;
      return '<button type="button" class="pill" role="tab" data-calc="' + p.dataset.calc + '" aria-selected="' + on + '">'
        + p.dataset.label + '</button>';
    }).join('');
  }

  function show(key, push) {
    const target = PANELS.filter((p) => p.dataset.calc === key)[0] || PANELS[0];
    PANELS.forEach((p) => { p.hidden = p !== target; });
    renderNav(target.dataset.calc);
    if (push && history.replaceState) history.replaceState(null, '', '#' + target.dataset.calc);
    run(target.dataset.calc);
    const tabsEl = $('#tabs');
    if (tabsEl) {
      const top = tabsEl.getBoundingClientRect().top + window.pageYOffset - 68;
      window.scrollTo(0, Math.max(0, top));
    }
  }

  PILLS.addEventListener('click', (e) => {
    const pill = e.target.closest('.pill');
    if (pill) show(pill.dataset.calc, true);
  });

  TABS.forEach((t) => {
    t.addEventListener('click', () => {
      const first = PANELS.filter((p) => p.dataset.tab === t.dataset.tab)[0];
      if (first) show(first.dataset.calc, true);
    });
  });
  window.addEventListener('hashchange', () => {
    const key = (location.hash || '').replace('#', '');
    if (key && calcTab[key]) show(key, false);
  });

  /* --------------------------- 계산 실행 --------------------------- */
  const RUN = {};

  RUN.net = function () {
    const mode = segVal('net-mode') || 'annual';
    const year = segVal('net-year') || '2027';
    const amount = nval('#net-pay');
    const exempt = nval('#net-exempt');
    const dependents = Math.max(1, nval('#net-dependents') || 1);
    const children = Math.max(0, nval('#net-children'));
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
    const badge = year === '2027' ? '2027년 요율' : '2026년 요율';
    let note = badge + ' 적용 · 4대보험 ' + won(r.insurance) + ', 연간 소득세 ' + won(r.incomeTax)
      + ' + 지방소득세 ' + won(r.localTax) + '의 1/12을 월별로 나눈 근사치입니다.';
    if (year === '2027') note += ' 국민연금 5.0%는 법률 확정, 건강보험 7.19%는 동결 확정, 장기요양 0.9994%는 위원회 의결(시행령 개정 전), 고용보험 1.0%는 개정안 기준입니다.';
    note += ' 부양가족 본인 1명당 150만원 기본공제, 표준세액공제 13만원, 자녀세액공제(1명 25만·2명 55만·3명부터 40만 추가)를 반영했습니다.';
    setText('#net-note', note);

    SUMS.net = '[실수령액] ' + (mode === 'annual' ? '연봉 ' : '월급 ') + won(amount) + ' → 월 실수령 ' + won(r.net)
      + ' (월 공제 ' + won(r.deduction) + ', 국민연금 ' + won(r.pension) + ', 건강보험 ' + won(r.health)
      + ', 장기요양 ' + won(r.ltc) + ', 고용보험 ' + won(r.emp) + ', 소득세 ' + won(r.monthTax) + ', 지방세 ' + won(r.monthLocal) + ')';
  };

  RUN.card = function () {
    const gross = nval('#card-gross');
    const credit = nval('#card-credit');
    const debit = nval('#card-debit');
    const transit = nval('#card-transit');
    const market = nval('#card-market');
    const children = Math.max(0, nval('#card-children'));
    const r = CALC.cardDeduction({ gross, credit, debit, transit, market, children });

    setText('#card-main', won(r.deduction));
    setText('#card-sub', r.shortfall > 0
      ? '문턱까지 ' + won(r.shortfall) + ' 남음'
      : '문턱 ' + eok(r.threshold) + ' 통과');
    const bar = $('#card-bar');
    if (bar) bar.style.width = r.progress + '%';
    setText('#card-bar-label', '사용 ' + won(r.total) + ' / 문턱 ' + won(r.threshold) + ' (' + pct(r.progress, 0) + ')');

    setRows('#card-rows', [
      ['총급여 25% 문턱', won(r.threshold)],
      ['카드 사용액 합계', won(r.total)],
      ['공제 계산액', won(r.baseDed)],
      ['기본 한도', won(r.limit) + (children >= 2 ? ' (자녀 2명 이상)' : children === 1 ? ' (자녀 1명)' : '')],
      ['추가 한도 적용', r.extra > 0 ? '+' + won(r.extra) : '—'],
      ['예상 소득공제액', won(r.deduction), 'total'],
      ['예상 절세액(15% 가정)', won(r.saving)]
    ]);

    let note = r.extra > 0
      ? '기본 한도 ' + won(r.limit) + '을 넘어 추가한도로 ' + won(r.extra) + '을 더 인정받았습니다. 전통시장·대중교통 사용분은 기본 한도 밖에서 40%가 추가 인정됩니다.'
      : r.capped ? '한도에 걸려 공제액이 제한되었습니다.' : '한도 이내라 계산액이 그대로 공제됩니다.';
    if (r.total <= r.threshold) note = '아직 총급여의 25% 문턱을 넘지 못해 소득공제가 0원입니다. 남은 금액 ' + won(r.shortfall) + '을 더 쓰면 공제가 시작됩니다.';
    if (r.shiftGain > 0) note += ' 신용카드 100만원을 체크카드로 옮기면 공제액이 약 ' + won(r.shiftGain) + ' 늘어납니다.';
    setText('#card-note', note);

    SUMS.card = '[카드공제] 총급여 ' + won(gross) + ' · 사용 ' + won(r.total) + ' → 예상 소득공제 ' + won(r.deduction)
      + ' (문턱 ' + won(r.threshold) + ', 예상 절세 ' + won(r.saving) + ')';
  };

  RUN.sever = function () {
    const join = val('#sever-join');
    const leave = val('#sever-leave');
    const wage = nval('#sever-wage');
    const totalEl = $('#sever-total');
    // 월급을 바꾸면 3개월 임금총액을 자동 제안(사용자가 직접 고친 값은 유지)
    if (totalEl && !totalEl.dataset.touched) totalEl.value = (wage * 3).toLocaleString('ko-KR');
    const total = nval('#sever-total');
    const days3 = nval('#sever-days') || 92;
    const year = segVal('sever-year') || '2026';
    const age = nval('#sever-age');
    const insured = nval('#sever-insured');
    const hours = nval('#sever-hours') || 8;
    const disabled = check('#sever-disabled');

    const s = CALC.severance({ join, leave, total, days3 });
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
      ? '2026년 이직 기준: 하한 ' + won(b.lower) + '(최저임금 10,320원×' + b.hours + '시간×80%), 상한 ' + won(b.upper) + '.'
      : '2027년 이직 기준: 최저임금 10,700원으로 하한 ' + won(b.lower) + '이 상한 ' + won(b.upper) + '보다 높아 하한액이 적용됩니다(고용보험법 제46조②).';
    note += ' 대기기간 7일은 지급되지 않고, 이직일 다음 날부터 12개월 안에 받아야 합니다. 퇴직금은 1년 이상 근무해야 발생합니다.';
    if (!s.eligible) note = '재직기간이 1년 미만이라 퇴직금은 발생하지 않습니다. ' + note;
    setText('#sever-note', note);

    SUMS.sever = '[퇴직금] ' + won(s.pay) + ' (재직 ' + fmt(s.workDays) + '일, 1일 평균임금 ' + won(s.avgDaily) + ') / [실업급여] 1일 '
      + won(b.daily) + ' × ' + b.days + '일 = ' + won(b.total);
  };

  RUN.loan = function () {
    const principal = nval('#loan-principal');
    const ratePct = nval('#loan-rate');
    const years = nval('#loan-years');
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
      ['기간', fmt(months) + '개월 (' + fmt(years) + '년)']
    ]);
    setRows('#loan-compare', [
      ['원리금균등', won(eq.interest)],
      ['원금균등', won(pr.interest)],
      ['만기일시', won(bu.interest)]
    ].map((row, i) => {
      const key = ['equal', 'principal', 'bullet'][i];
      return [row[0] + (key === type ? ' (선택)' : ''), row[1], key === type ? 'total' : ''];
    }));

    const diff = bu.interest - eq.interest;
    setText('#loan-note', '원리금균등은 매달 같은 금액, 원금균등은 첫 달이 가장 많고 점점 줄어듭니다. 같은 조건에서 만기일시는 원리금균등보다 총이자가 '
      + won(Math.max(0, diff)) + ' 많습니다. 실제 금리는 은행별 인지세·중도상환수수료에 따라 달라집니다.');

    SUMS.loan = '[대출] 원금 ' + won(principal) + ' · 연 ' + ratePct + '% · ' + fmt(months) + '개월 → 월 '
      + won(r.first) + ', 총이자 ' + won(r.interest) + ', 총상환 ' + won(r.total);
  };

  RUN.rent = function () {
    const dir = segVal('rent-dir') || 'toMonthly';
    const baseRate = nval('#rent-base');
    const legal = Math.min(10, baseRate + 2);
    const rateEl = $('#rent-rate');
    if (dir === 'toMonthly' && rateEl && !rateEl.dataset.touched) rateEl.value = (Math.round(legal * 100) / 100);
    const ratePct = nval('#rent-rate');
    const deposit = nval('#rent-deposit');
    const keep = nval('#rent-keep');
    const monthly = nval('#rent-monthly');

    $('#rent-keep-field').hidden = dir === 'toJeonse';
    $('#rent-monthly-field').hidden = dir !== 'toJeonse';

    const r = CALC.rentConvert({ dir, deposit, keep, monthly, ratePct });
    setText('#rent-deposit-label', dir === 'toJeonse' ? '현재 보증금' : '전세 보증금');
    setText('#rent-cap', dir === 'toJeonse' ? '환산 전세보증금' : '법정 상한 월세');

    if (dir === 'toJeonse') {
      setText('#rent-main', won(r.jeonse));
      setText('#rent-sub', '월세 ' + won(monthly) + ' · 전환율 ' + pct(ratePct));
      setRows('#rent-rows', [
        ['현재 보증금', won(deposit)],
        ['월세의 보증금 환산액', won(r.needed)],
        ['환산 전세보증금', won(r.jeonse), 'total'],
        ['법정 상한 전환율', pct(legal)]
      ]);
      setText('#rent-note', '월세를 보증금으로 되돌릴 때는 월세 × 12 ÷ 전환율로 계산합니다. 전환율은 당사자 협의로 정하되 법정 상한 ' + pct(legal) + '을 넘을 수 없습니다.');
      SUMS.rent = '[전월세] 월세 ' + won(monthly) + ' + 보증금 ' + won(deposit) + ' → 환산 전세 ' + won(r.jeonse);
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
      setText('#rent-note', '월세 = 전환 보증금 × 전환율 ÷ 12입니다. 집주인이 법정 상한보다 높은 전환율을 요구하면 초과분은 효력이 없습니다(주택임대차보호법 제7조의2). 기준금리는 2026년 11월 26일부터 3.25%입니다.');
      SUMS.rent = '[전월세] 전세 ' + won(deposit) + ' → 보증금 ' + won(r.keep) + ' + 월세 ' + won(r.monthly) + ' (전환율 ' + pct(ratePct) + ')';
    }
  };

  RUN.broker = function () {
    const type = segVal('broker-type') || 'sale';
    const target = segVal('broker-target') || 'house';
    const price = nval('#broker-price');
    const monthly = nval('#broker-monthly');
    const vat = check('#broker-vat');
    const otherRate = check('#broker-other-rate') ? 0.9 : 0;
    const r = CALC.brokerFee({ type, target, price, monthly, vat, otherRate });

    $('#broker-monthly-field').hidden = type !== 'lease';
    setText('#broker-price-label', type === 'sale' ? '매매가' : '보증금');
    setText('#broker-main', won(r.total));
    setText('#broker-sub', '상한요율 ' + pct(r.rate) + (r.cap !== Infinity ? ' · 한도 ' + won(r.cap) : ''));

    setRows('#broker-rows', [
      ['거래금액', won(r.deal) + (r.dealNote ? ' <span class="badge">' + r.dealNote + '</span>' : '')],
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

    SUMS.broker = '[중개보수] ' + (type === 'sale' ? '매매 ' : '임대차 ') + won(r.deal) + ' → 상한 ' + won(r.total)
      + ' (요율 ' + pct(r.rate) + ')' + (vat ? ' · 부가세 포함' : '');
  };

  RUN.acq = function () {
    const price = nval('#acq-price');
    const count = Number(segVal('acq-count') || 1);
    const r = CALC.acqTax({
      price, count,
      region: check('#acq-region'),
      over85: check('#acq-area'),
      first: check('#acq-first')
    });

    setText('#acq-main', won(r.total));
    setText('#acq-sub', r.tier + ' · 실효 ' + pct(r.effRate));
    setRows('#acq-rows', [
      ['취득세율', pct(r.rate, 4)],
      ['취득세', won(r.tax)],
      ['생애최초 감면', r.relief > 0 ? '−' + won(r.relief) : (check('#acq-first') && !r.reliefOK ? '12억원 초과로 해당 없음' : '—')],
      ['지방교육세', won(r.edu)],
      ['농어촌특별세', r.farm > 0 ? won(r.farm) + ' (85㎡ 초과)' : '비과세(85㎡ 이하)'],
      ['취득세 합계', won(r.taxFinal)],
      ['총 납부액', won(r.total), 'total']
    ]);
    setText('#acq-note', r.basic
      ? '6억원 이하 1%, 9억원 초과 3%, 그 사이는 (취득가액 × 2/3억원 − 3)% 구간식입니다. 지방교육세는 취득세율의 10%, 농어촌특별세는 전용 85㎡ 초과 시 0.2%입니다.'
      : '다주택 중과세율(표준세율 4% + 중과기준세율 2%의 2배 또는 4배)이 적용됩니다. 지방교육세 0.4%, 농어촌특별세는 85㎡ 초과 시 중과 구간별 0.6~1.0%입니다. 일시적 2주택 등 예외는 별도 확인이 필요합니다.');

    SUMS.acq = '[취득세] ' + won(price) + ' · ' + r.tier + ' → 취득세 ' + won(r.taxFinal) + ' + 지방교육세 ' + won(r.edu)
      + ' + 농특세 ' + won(r.farm) + ' = ' + won(r.total);
  };

  RUN.avg = function () {
    const r = CALC.avgPrice({
      price: nval('#avg-price'), qty: nval('#avg-qty'),
      addPrice: nval('#avg-add-price'), addQty: nval('#avg-add-qty'),
      target: nval('#avg-target')
    });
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
    setText('#avg-note', '평단가는 (기존 매수금 + 추가 매수금) ÷ 총 수량입니다. 목표가 ' + won(r.targetPrice)
      + '는 새 평단가에서 ' + pct(nval('#avg-target')) + ' 오른 가격이며, 추가 매수 단가 대비로는 ' + pct(r.risePct, 1) + ' 위입니다.');
    SUMS.avg = '[물타기] 평단 ' + won(nval('#avg-price')) + ' ' + fmt(nval('#avg-qty')) + '주 + ' + won(nval('#avg-add-price'))
      + ' ' + fmt(nval('#avg-add-qty')) + '주 → 새 평단 ' + won(r.avg) + ', 목표가 ' + won(r.targetPrice);
  };

  RUN.saving = function () {
    const kind = segVal('saving-kind') || 'installment';
    const taxPct = Number(segVal('saving-tax') || 15.4);
    const r = CALC.savings({
      kind, amount: nval('#saving-amount'), months: nval('#saving-months'),
      ratePct: nval('#saving-rate'), compound: segVal('saving-compound') === 'compound', taxPct
    });
    setText('#saving-amount-label', kind === 'deposit' ? '예치 원금' : '월 납입액');
    setText('#saving-main', won(r.net));
    setText('#saving-sub', '세후 이자 ' + won(r.netInterest) + ' · 수익률 ' + pct(r.retRate, 2));
    setRows('#saving-rows', [
      ['원금 합계', won(r.principal)],
      ['세전 이자', won(r.interest)],
      ['이자 과세(' + (taxPct === 0 ? '비과세' : pct(taxPct, 1)) + ')', taxPct === 0 ? '없음' : '−' + won(r.tax)],
      ['세후 수령액', won(r.net), 'total']
    ]);
    setText('#saving-note', kind === 'installment'
      ? (segVal('saving-compound') === 'compound'
        ? '적금 월복리는 매달 납입한 금액에 월 이율(연이율÷12)을 붙여 굴린 값입니다. 납입 시점은 매달 초를 가정했습니다.'
        : '적금 단리는 납입한 달 수에 따라 이자가 붙습니다(1년 만기면 12개월치부터 1개월치까지). 납입 시점은 매달 초를 가정했습니다.')
      : '예금은 목돈을 한 번에 넣고 만기까지 두는 상품입니다. 월복리는 이자에 다시 이자가 붙습니다.');
    SUMS.saving = '[예적금] ' + (kind === 'deposit' ? '예금 ' : '적금 ') + won(nval('#saving-amount'))
      + ' · ' + fmt(nval('#saving-months')) + '개월 · 연 ' + pct(nval('#saving-rate'))
      + ' → 세후 ' + won(r.net) + ' (이자 ' + won(r.netInterest) + ')';
  };

  RUN.unit = function () {
    const unit = segVal('unit-unit') || 'g';
    const r = CALC.unitPrice({
      aqty: nval('#unit-a-qty'), aprice: nval('#unit-a-price'),
      bqty: nval('#unit-b-qty'), bprice: nval('#unit-b-price'), unit
    });
    const uLabel = unit === 'ea' ? '개' : unit === 'ml' ? '100ml' : '100g';
    const right = unit === 'ea' ? '' : '당 ';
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
      ['A 총량', fmt(nval('#unit-a-qty')) + (unit === 'ea' ? '개' : unit === 'ml' ? 'ml' : 'g')],
      ['B 총량', fmt(nval('#unit-b-qty')) + (unit === 'ea' ? '개' : unit === 'ml' ? 'ml' : 'g')]
    ]);

    // 할인율
    const listP = nval('#disc-list');
    const sellP = nval('#disc-sell');
    const rateIn = nval('#disc-rate-in');
    const discRate = listP > 0 ? ((listP - sellP) / listP) * 100 : 0;
    const fromRate = listP * (1 - rateIn / 100);
    setRows('#disc-rows', [
      ['할인율', listP > 0 ? pct(discRate, 1) : '—'],
      ['할인 금액', won(Math.max(0, listP - sellP))],
      ['정가 ' + won(listP) + ' · ' + pct(rateIn) + ' 할인', won(fromRate)]
    ]);
    setText('#unit-note', '단가는 가격 ÷ (용량 ÷ ' + (unit === 'ea' ? '1' : '100') + ')으로 계산합니다. 실제 매장 가격은 배송비·쿠폰에 따라 달라질 수 있습니다.');
    SUMS.unit = '[단가] A ' + priceStr(r.pa) + '/' + uLabel + ' vs B ' + priceStr(r.pb) + '/' + uLabel
      + ' → ' + (r.winner === 'A' ? 'A' : r.winner === 'B' ? 'B' : '동일') + (r.diff ? ' (' + pct(r.diff, 1) + ' 차이)' : '')
      + ' / 할인율 ' + pct(discRate, 1);
  };

  RUN.vat = function () {
    const mode = segVal('vat-mode') || 'exclusive';
    const r = CALC.vat({ amount: nval('#vat-amount'), mode });
    setText('#vat-main', won(r.total));
    setText('#vat-sub', '부가세 ' + won(r.vat));
    setRows('#vat-rows', [
      ['공급가액', won(r.supply)],
      ['부가세 (10%)', won(r.vat)],
      ['합계 금액', won(r.total), 'total']
    ]);
    SUMS.vat = '[부가세] ' + (mode === 'inclusive' ? '포함 ' : '별도 ') + won(nval('#vat-amount'))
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
    SUMS.text = '[글자수] ' + fmt(t.chars) + '자(공백 포함) / ' + fmt(t.noSpace) + '자(공백 제외) / '
      + fmt(t.words) + '단어 / ' + fmt(t.lines) + '줄 / UTF-8 ' + fmt(t.utf8) + 'B · EUC-KR ' + fmt(t.euckr) + 'B';
  };

  RUN.bmi = function () {
    const r = CALC.bmi({
      height: nval('#bmi-height'), weight: nval('#bmi-weight'), age: nval('#bmi-age'),
      sex: segVal('bmi-sex') || 'm', activity: Number(segVal('bmi-activity') || 1.2)
    });
    if (r.bmi > 0) {
      setText('#bmi-main', (Math.round(r.bmi * 10) / 10).toString());
      const sub = $('#bmi-sub');
      sub.innerHTML = r.grade + '<span class="badge' + (r.tone === 'good' ? '' : ' warn') + '">대한비만학회 기준</span>';
    } else {
      setText('#bmi-main', '—');
      setText('#bmi-sub', '키와 체중을 입력하세요');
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
    setText('#bmi-note', '기초대사량은 Mifflin-St Jeor 식(남 10W+6.25H−5A+5, 여 −161)입니다. 대한비만학회 기준은 18.5 미만 저체중, 18.5~22.9 정상, 23~24.9 비만 전단계, 25 이상 비만입니다. 권장 칼로리는 활동대사량에서 감량 −500kcal, 증량 +300kcal로 계산한 참고값입니다.');
    SUMS.bmi = '[BMI] ' + (Math.round(r.bmi * 10) / 10) + ' (' + r.grade + ') · BMR ' + won(r.bmr) + 'kcal · TDEE ' + won(r.tdee) + 'kcal';
  };

  RUN.fuel = function () {
    const r = CALC.fuel({
      distance: nval('#fuel-distance'), mileage: nval('#fuel-mileage'), price: nval('#fuel-price'),
      month: nval('#fuel-month'), price2: nval('#fuel-price2')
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
    setText('#fuel-note', '유류비 = 주행거리 ÷ 연비 × 유가입니다. 실제 연비는 도로 상황·공회전·에어컨 사용에 따라 달라지며, 연비는 차량 표시값보다 10~20% 낮게 나오는 경우가 많습니다.');
    SUMS.fuel = '[유류비] ' + fmt(nval('#fuel-distance')) + 'km ÷ ' + nval('#fuel-mileage') + 'km/L × ' + won(nval('#fuel-price'))
      + ' = ' + won(r.cost) + ' / 월 ' + won(r.monthCost);
  };

  RUN.wage = function () {
    const r = CALC.wage({ hourly: nval('#wage-hourly'), hours: nval('#wage-hours'), days: nval('#wage-days') });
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

    const l = CALC.lotto({ prize: nval('#lotto-prize') });
    setText('#lotto-main', won(l.net));
    setRows('#lotto-rows', [
      ['당첨금', won(l.prize)],
      ['세금', l.tax > 0 ? '−' + won(l.tax) : '없음'],
      ['적용 세율', l.label],
      ['실수령액', won(l.net), 'total']
    ]);
    setText('#wage-note', '주휴수당은 1주 소정근로시간이 15시간 이상이고 개근했을 때 발생하며, (주 소정근로시간 ÷ 40) × 8시간 × 시급으로 계산합니다(최대 8시간분). 최저임금 월 환산액은 209시간 기준입니다. 로또는 200만원 초과~3억원 이하 22%, 3억원 초과 33%(소득세+지방세)로 원천징수됩니다.');
    SUMS.wage = '[시급] ' + won(nval('#wage-hourly')) + ' × 주 ' + r.weekHours + '시간 → 월급 ' + won(r.monthPay)
      + ' (주휴 ' + won(r.holidayPay) + ') / [로또] ' + won(l.prize) + ' → 실수령 ' + won(l.net);
  };

  function run(key) {
    if (RUN[key]) {
      try { RUN[key](); } catch (err) { /* 계산 중 오류는 화면을 멈추지 않게 */ console.error(key, err); }
    }
  }

  /* --------------------------- 이벤트 --------------------------- */
  const panelsEl = $('#panels');

  panelsEl.addEventListener('input', (e) => {
    const panel = e.target.closest('[data-calc]');
    if (!panel) return;
    if (e.target.classList.contains('money')) moneyFormat(e.target);
    if (e.target.id === 'sever-total' || e.target.id === 'sever-days') e.target.dataset.touched = '1';
    if (e.target.id === 'rent-rate') e.target.dataset.touched = '1';
    run(panel.dataset.calc);
  });
  panelsEl.addEventListener('change', (e) => {
    const panel = e.target.closest('[data-calc]');
    if (!panel) return;
    run(panel.dataset.calc);
  });
  panelsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (btn) {
      const seg = btn.closest('.seg');
      Array.prototype.forEach.call(seg.children, (b) => b.setAttribute('aria-selected', String(b === btn)));
      const panel = btn.closest('[data-calc]');
      if (panel) run(panel.dataset.calc);
      return;
    }
    const chip = e.target.closest('.chip');
    if (chip) {
      const row = chip.parentElement;
      const id = row.dataset.target;
      if (id) {
        const input = document.getElementById(id);
        if (input) {
          if (chip.dataset.set !== undefined) input.value = Number(chip.dataset.set).toLocaleString('ko-KR');
          else if (chip.dataset.add !== undefined) {
            const next = Math.max(0, num(input.value) + Number(chip.dataset.add));
            input.value = next.toLocaleString('ko-KR');
            if (id === 'sever-total') input.dataset.touched = '1';
          }
          const panel = chip.closest('[data-calc]');
          if (panel) run(panel.dataset.calc);
        }
      }
      return;
    }
    const copyBtn = e.target.closest('[data-copy]');
    if (copyBtn) {
      const key = copyBtn.dataset.copy;
      const text = SUMS[key] || '계산 결과가 없습니다.';
      copy(text);
    }
  });

  function copy(text) {
    const done = () => toast('결과를 복사했어요');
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

  $('#text-copy').addEventListener('click', () => {
    const s = val('#text-input');
    copy(s);
    toast(s ? '내용을 복사했어요' : '복사할 내용이 없어요');
  });
  $('#text-clear').addEventListener('click', () => {
    const el = $('#text-input');
    el.value = '';
    el.focus();
    run('text');
  });

  /* --------------------------- 테마 --------------------------- */
  const root = document.documentElement;
  const toggle = $('#theme-toggle');
  function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(theme === 'dark'));
      toggle.setAttribute('aria-label', theme === 'dark' ? '라이트 모드로 바꾸기' : '다크 모드로 바꾸기');
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#17171C' : '#F2F4F6');
  }
  let saved = null;
  try { saved = localStorage.getItem('hannun-theme'); } catch (e) { saved = null; }
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(saved || (prefersDark ? 'dark' : 'light'));
  if (toggle) {
    toggle.addEventListener('click', () => {
      const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try { localStorage.setItem('hannun-theme', next); } catch (e) { /* ignore */ }
    });
  }

  /* --------------------------- 시작 --------------------------- */
  function boot() {
    const hash = (location.hash || '').replace('#', '');
    const start = PANELS.some((p) => p.dataset.calc === hash) ? hash : 'net';
    PANELS.forEach((p) => { p.hidden = p.dataset.calc !== start; });
    renderNav(start);
    PANELS.forEach((p) => run(p.dataset.calc));
    const base = $('#date-base');
    if (base && !base.value) base.value = todayISO();
    run('date');
    window.HANNUN_READY = true;
  }
  boot();
})();
