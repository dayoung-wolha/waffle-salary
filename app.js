(function () {
  "use strict";

  var $id = function (id) { return document.getElementById(id); };
  var MIN_WAGE = 10320; // 2026년 최저임금 시급
  var WEEKS_PER_MONTH = 52 / 12;

  var state = {
    pay: "annual",     // annual | monthly
    amount: 3000,      // 만원 단위
    days: 5,
    hours: 8,
    emp: "employee",   // employee | freelance
    deps: 1,
    startAt: "09:00"
  };
  var calc = null;
  var saveRate = 20;

  var live = { acc: 0, baseAcc: 0, runMark: 0, running: false, timer: null, fitLen: 0 };

  /* ── 숫자·금액 포맷 ─────────────────────────────── */
  function fmt(n) {
    n = Math.round(n);
    return (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("ko-KR");
  }
  function krw(n) {
    n = Math.round(n);
    var neg = n < 0; n = Math.abs(n);
    var eok = Math.floor(n / 100000000);
    var man = Math.round((n % 100000000) / 10000);
    if (man === 10000) { eok += 1; man = 0; }
    var s = "";
    if (eok) s += eok.toLocaleString("ko-KR") + "억";
    if (man) s += (s ? " " : "") + man.toLocaleString("ko-KR") + "만";
    if (!s) s = "0";
    return (neg ? "-" : "") + s + "원";
  }
  function dur(sec) {
    sec = Math.max(0, Math.floor(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
    if (h > 0) return h + "시간 " + m + "분";
    if (m > 0) return m + "분";
    return sec + "초";
  }
  function span(minutes) {
    minutes = Math.round(minutes);
    if (minutes < 60) return minutes + "분";
    var h = Math.floor(minutes / 60), m = minutes % 60;
    return h + "시간" + (m ? " " + m + "분" : "");
  }
  function rateText(v) {
    if (v >= 1000) return fmt(v);
    if (v >= 100) return v.toFixed(1);
    return v.toFixed(2);
  }

  /* ── 2026년 세금 근사 ───────────────────────────── */
  function laborDeduction(gross) {
    if (gross <= 5000000) return gross * 0.7;
    if (gross <= 15000000) return 3500000 + (gross - 5000000) * 0.4;
    if (gross <= 45000000) return 7500000 + (gross - 15000000) * 0.15;
    if (gross <= 100000000) return 12000000 + (gross - 45000000) * 0.05;
    return 14750000 + (gross - 100000000) * 0.02;
  }
  function bracketTax(base) {
    var t = [
      [14000000, 0.06, 0],
      [50000000, 0.15, 1260000],
      [88000000, 0.24, 5760000],
      [150000000, 0.35, 15440000],
      [300000000, 0.38, 19940000],
      [500000000, 0.40, 25940000],
      [1000000000, 0.42, 35940000],
      [Infinity, 0.45, 65940000]
    ];
    for (var i = 0; i < t.length; i++) {
      if (base <= t[i][0]) return Math.max(0, base * t[i][1] - t[i][2]);
    }
    return 0;
  }
  function earnedCredit(tax, gross) {
    var c = tax <= 1300000 ? tax * 0.55 : 715000 + (tax - 1300000) * 0.3;
    var limit;
    if (gross <= 33000000) limit = 740000;
    else if (gross <= 70000000) limit = Math.max(660000, 740000 - (gross - 33000000) * 0.008);
    else if (gross <= 120000000) limit = Math.max(500000, 660000 - (gross - 70000000) * 0.005);
    else limit = Math.max(200000, 500000 - (gross - 120000000) * 0.005);
    return Math.min(c, limit);
  }
  function floor10(v) { return Math.floor(v / 10) * 10; }

  function compute(s) {
    var annualGross = (s.pay === "annual" ? s.amount * 10000 : s.amount * 10000 * 12);
    var monthlyGross = annualGross / 12;
    var weeklyHours = s.days * s.hours;
    var monthlyHours = weeklyHours * WEEKS_PER_MONTH;
    var grossHourly = monthlyGross / monthlyHours;
    var out = {
      annualGross: annualGross,
      monthlyGross: monthlyGross,
      weeklyHours: weeklyHours,
      monthlyHours: monthlyHours,
      grossHourly: grossHourly
    };

    if (s.emp === "employee") {
      var pensionBase = Math.min(Math.max(monthlyGross, 410000), 6590000);
      var pension = floor10(Math.floor(pensionBase / 1000) * 1000 * 0.0475);
      var health = floor10(monthlyGross * 0.03595);
      var ltc = floor10(health * 0.1314);
      var empIns = floor10(monthlyGross * 0.009);
      var annualPension = pension * 12;
      var laborDed = laborDeduction(annualGross);
      var incomeDed = 1500000 * s.deps + annualPension + 70000;
      var taxBase = Math.max(0, annualGross - laborDed - incomeDed);
      var tax = bracketTax(taxBase);
      var credit = earnedCredit(tax, annualGross);
      var yearTax = Math.max(0, tax - credit);
      var incomeTax = floor10(yearTax / 12);
      var localTax = floor10(incomeTax * 0.1);
      var deductTotal = pension + health + ltc + empIns + incomeTax + localTax;
      out.items = [
        ["국민연금 (4.75%)", pension],
        ["건강보험 (3.595%)", health],
        ["장기요양 (건보료의 13.14%)", ltc],
        ["고용보험 (0.9%)", empIns],
        ["소득세", incomeTax],
        ["지방소득세", localTax]
      ];
      out.deductTotal = deductTotal;
      out.netMonthly = monthlyGross - deductTotal;
      out.taxBase = taxBase;
      out.pension = pension;
    } else {
      var withheld = floor10(monthlyGross * 0.033);
      out.items = [
        ["소득세 (3%)", floor10(monthlyGross * 0.03)],
        ["지방소득세 (0.3%)", floor10(monthlyGross * 0.003)]
      ];
      out.deductTotal = withheld;
      out.netMonthly = monthlyGross - withheld;
      out.taxBase = 0;
    }

    out.netAnnual = out.netMonthly * 12;
    out.netHourly = out.netMonthly / monthlyHours;
    out.dailyNet = out.netHourly * s.hours;
    out.weeklyNet = out.netHourly * weeklyHours;
    out.perMin = out.netHourly / 60;
    out.perSec = out.netHourly / 3600;
    out.netRate = out.netMonthly / monthlyGross;
    out.vsMin = grossHourly / MIN_WAGE;
    out.monthlyWorkMsg = Math.round(monthlyHours);
    var h = Math.round(out.monthlyHours * 10) / 10;
    out.monthlyHoursText = (h % 1 === 0 ? String(h) : h.toFixed(1));
    return out;
  }

  /* ── 입력 화면 ─────────────────────────────────── */
  function paintAmount() {
    $id("amount").value = state.amount ? fmt(state.amount) : "";
    $id("amount-lab").textContent = state.pay === "annual" ? "연봉" : "월급";
    $id("amount-hint").textContent = state.pay === "annual"
      ? "세전 연봉이에요. 식대 등 비과세는 빼고 계산해요."
      : "세전 월급이에요. 식대 등 비과세는 빼고 계산해요.";
    var quick = [].slice.call(document.querySelectorAll("#quick .chip"));
    var vals = state.pay === "annual" ? [2400, 3000, 3600, 5000] : [250, 300, 350, 400];
    quick.forEach(function (b, i) {
      b.dataset.v = String(vals[i]);
      b.textContent = fmt(vals[i]);
      b.classList.toggle("is-on", Number(b.dataset.v) === Number(state.amount));
    });
    $id("days-val").textContent = state.days + "일";
    $id("hours-val").textContent = (state.hours % 1 === 0 ? state.hours : state.hours.toFixed(1)) + "시간";
  }

  function bindStart() {
    [].forEach.call(document.querySelectorAll("[data-pay]"), function (btn) {
      btn.addEventListener("click", function () {
        var next = btn.dataset.pay;
        if (next === state.pay) return;
        if (next === "monthly") state.amount = Math.max(1, Math.round(state.amount / 12));
        else state.amount = Math.min(99999, state.amount * 12);
        state.pay = next;
        [].forEach.call(document.querySelectorAll("[data-pay]"), function (b) {
          b.classList.toggle("is-on", b.dataset.pay === state.pay);
        });
        paintAmount();
      });
    });

    $id("amount").addEventListener("input", function (e) {
      var digits = e.target.value.replace(/[^0-9]/g, "").slice(0, 6);
      state.amount = digits ? parseInt(digits, 10) : 0;
      e.target.value = digits ? fmt(state.amount) : "";
      [].forEach.call(document.querySelectorAll("#quick .chip"), function (b) {
        b.classList.toggle("is-on", Number(b.dataset.v) === state.amount);
      });
    });

    $id("quick").addEventListener("click", function (e) {
      var b = e.target.closest(".chip");
      if (!b) return;
      state.amount = Number(b.dataset.v);
      paintAmount();
    });

    $id("form").addEventListener("click", function (e) {
      var b = e.target.closest("[data-step]");
      if (!b) return;
      var d = Number(b.dataset.d);
      if (b.dataset.step === "days") {
        state.days = Math.min(7, Math.max(1, state.days + d));
      } else {
        state.hours = Math.min(16, Math.max(1, Math.round((state.hours + d) * 2) / 2));
      }
      paintAmount();
    });

    [].forEach.call(document.querySelectorAll("[data-emp]"), function (btn) {
      btn.addEventListener("click", function () {
        state.emp = btn.dataset.emp;
        [].forEach.call(document.querySelectorAll("[data-emp]"), function (b) {
          b.classList.toggle("is-on", b.dataset.emp === state.emp);
        });
        $id("dependents").disabled = state.emp === "freelance";
      });
    });

    $id("start-at").addEventListener("change", function (e) {
      state.startAt = e.target.value || "09:00";
    });
    $id("dependents").addEventListener("change", function (e) {
      state.deps = Number(e.target.value) || 1;
    });

    $id("form").addEventListener("submit", function (e) {
      e.preventDefault();
      var msg = $id("form-msg");
      if (!state.amount || state.amount < 20) {
        msg.textContent = "급여를 20만원 이상으로 넣어 주세요.";
        msg.hidden = false;
        $id("amount").focus();
        return;
      }
      if (state.amount > 99999) {
        msg.textContent = "99,999만원까지만 계산할 수 있어요.";
        msg.hidden = false;
        return;
      }
      msg.hidden = true;
      showResult();
    });

    $id("btn-back").addEventListener("click", function () {
      stopTimer();
      $id("view-result").hidden = true;
      $id("view-start").hidden = false;
      window.scrollTo(0, 0);
    });
  }

  /* ── 결과 ─────────────────────────────────────── */
  function showResult() {
    calc = compute(state);
    $id("view-start").hidden = true;
    $id("view-result").hidden = false;
    paintResult();
    startLive(true);
    window.scrollTo(0, 0);
    try { localStorage.setItem("salary.inputs", JSON.stringify(state)); } catch (e) {}
    try {
      if (window.waffle && window.waffle.preloadInterstitial) window.waffle.preloadInterstitial();
    } catch (e) {}
  }

  function paintResult() {
    var c = calc, s = state;

    $id("s-hourly").textContent = fmt(c.netHourly) + "원";
    $id("s-hourly-sub").textContent = "최저임금의 " + Math.round(c.vsMin * 100) + "% · 초당 " + rateText(c.perSec) + "원";
    $id("s-gross-hourly").textContent = fmt(c.grossHourly) + "원";
    $id("s-hours").textContent = c.monthlyHoursText;
    $id("s-daily").textContent = fmt(c.dailyNet) + "원";
    $id("s-daily-sub").textContent = s.hours + "시간 · 세전 " + fmt(c.grossHourly * s.hours) + "원";
    $id("s-monthly").textContent = fmt(c.netMonthly) + "원";
    $id("s-monthly-sub").textContent = "연 세후 " + krw(c.netAnnual);

    $id("net-gross").textContent = fmt(c.monthlyGross) + "원";
    $id("net-net").textContent = fmt(c.netMonthly) + "원";
    $id("net-rate").textContent = "세전의 " + (c.netRate * 100).toFixed(1) + "%를 받아요 · 한 달에 " + fmt(c.deductTotal) + "원 떼여요";

    var emp = s.emp === "employee";
    $id("emp-tag").textContent = emp ? "직장인 · 4대보험" : "프리랜서 · 3.3%";
    var ul = $id("deduct");
    var html = c.items.map(function (it) {
      return "<li><span>" + it[0] + "</span><span>−" + fmt(it[1]) + "원</span></li>";
    }).join("");
    html += '<li class="total"><span>공제 합계</span><span>−' + fmt(c.deductTotal) + "원</span></li>";
    ul.innerHTML = html;

    $id("net-foot").textContent = emp
      ? "2026년 요율 기준이에요. 부양가족 " + s.deps + "명 · 비과세 없음으로 계산했고, 연말정산에서 실제 세금이 달라질 수 있어요."
      : "3.3% 원천징수(소득세 3% + 지방소득세 0.3%)만 반영했어요. 4대보험이 없고, 다음 해 5월 종합소득세 신고로 정산돼요.";

    /* 환산 */
    var conv = [
      ["☕", "아메리카노 한 잔", "4,500원", span(4500 / c.netHourly * 60)],
      ["🍗", "후라이드 치킨 한 마리", "20,000원", span(20000 / c.netHourly * 60)],
      ["🏠", "월세 60만원", "", (600000 / c.dailyNet).toFixed(1) + "일"],
      ["📱", "스마트폰 140만원", "", (1400000 / c.dailyNet).toFixed(1) + "일"]
    ];
    $id("conversion").innerHTML = conv.map(function (r) {
      return '<li><span class="ico">' + r[0] + '</span><span class="what"><b>' + r[1] + '</b> ' + r[2] +
        '</span><span class="val">' + r[3] + "</span></li>";
    }).join("");

    $id("conv-tag").textContent = "세후 시급 기준";
    $id("live-rate").textContent = "초당 " + rateText(c.perSec) + "원 · 분당 " + rateText(c.perMin) + "원";
    paintDeep();
  }

  /* ── 실시간 카운터 ──────────────────────────────── */
  function baselineSeconds() {
    var now = new Date();
    var parts = (state.startAt || "09:00").split(":");
    var hh = parseInt(parts[0] || "9", 10), mm = parseInt(parts[1] || "0", 10);
    var start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
    var sec = (now.getTime() - start.getTime()) / 1000;
    if (sec < 0) return 0;
    return Math.min(sec, state.hours * 3600);
  }

  function startLive(first) {
    if (!calc) return;
    live.baseAcc = first ? baselineSeconds() : live.acc;
    live.acc = live.baseAcc;
    live.runMark = (window.performance && performance.now) ? performance.now() : Date.now();
    live.running = true;
    $id("live-card").classList.add("running");
    $id("live-status").innerHTML = "<i></i>근무 중";
    $id("btn-live").textContent = "⏸ 멈추기";
    if (!live.timer) live.timer = setInterval(tick, 100);
    renderLive();
  }

  function pauseLive() {
    if (live.running) {
      var nowMs = (window.performance && performance.now) ? performance.now() : Date.now();
      live.acc = live.baseAcc + (nowMs - live.runMark) / 1000;
    }
    live.running = false;
    $id("live-card").classList.remove("running");
    $id("live-status").innerHTML = "<i></i>일시정지";
    $id("btn-live").textContent = "▶ 다시 시작";
    renderLive();
  }

  function stopTimer() {
    if (live.timer) { clearInterval(live.timer); live.timer = null; }
    live.running = false;
  }

  function currentAcc() {
    if (!live.running) return live.acc;
    var nowMs = (window.performance && performance.now) ? performance.now() : Date.now();
    return live.baseAcc + (nowMs - live.runMark) / 1000;
  }

  function earnedNow() {
    return Math.max(0, currentAcc()) * calc.perSec;
  }

  function fitLive(len) {
    if (len === live.fitLen) return;
    live.fitLen = len;
    var el = $id("live-amount");
    el.style.fontSize = "";
    var guard = 0;
    while (el.scrollWidth > el.clientWidth + 1 && guard < 24) {
      var cs = parseFloat(window.getComputedStyle(el).fontSize) || 40;
      el.style.fontSize = (cs * 0.94).toFixed(1) + "px";
      guard++;
    }
  }

  function renderLive() {
    if (!calc) return;
    var v = earnedNow();
    var intPart = Math.floor(v);
    var dec = Math.floor((v - intPart) * 100);
    $id("live-amount").innerHTML = fmt(intPart) + '<span class="dec">.' + (dec < 10 ? "0" + dec : dec) + '</span><span class="won">원</span>';
    fitLive(String(intPart).length);

    var acc = currentAcc();
    var cap = state.hours * 3600;
    var meta = "출근 " + (state.startAt || "09:00") + " · " + dur(acc) + " 근무";
    if (acc >= cap - 0.5) meta = "출근 " + (state.startAt || "09:00") + " · 오늘 근무 끝! 초과분은 무급 😅";
    $id("live-meta").textContent = meta;

    $id("live-snack").textContent = "☕ 아메리카노 " + (v / 4500).toFixed(1) + "잔 · 🍗 치킨 " + (v / 20000).toFixed(1) + "마리";
  }

  function tick() {
    if (!calc) return;
    renderLive();
  }

  function bindLive() {
    $id("btn-live").addEventListener("click", function () {
      if (live.running) pauseLive();
      else startLive(false);
    });
    $id("btn-reset").addEventListener("click", function () {
      live.acc = 0; live.baseAcc = 0;
      live.runMark = (window.performance && performance.now) ? performance.now() : Date.now();
      renderLive();
    });
  }

  /* ── 심층 분석 ─────────────────────────────────── */
  var JOBS = [
    ["타로·상담 채팅 (3만원 / 40분)", 45000],
    ["과외 (중·고등)", 25000],
    ["온라인 강의 (1만원 / 30분)", 20000],
    ["블로그 체험단 (3만원 / 2시간)", 15000],
    ["배달·퀵 (피크 포함)", 14000],
    ["행사·스태프", 12000],
    ["편의점·카페 알바", 10500],
    ["2026 최저임금", 10320]
  ];

  function paintDeep() {
    var c = calc;
    var lock = $id("deep-lock"), body = $id("deep-body");
    if (!c) return;
    var unlocked = false;
    try { unlocked = localStorage.getItem("salary.deep") === "1"; } catch (e) {}
    if (!unlocked) { lock.hidden = false; body.hidden = true; return; }
    lock.hidden = true;
    body.hidden = false;

    var monthlySave = c.netMonthly * saveRate / 100;
    var y1 = monthlySave * 12, y3 = y1 * 3, y5 = y1 * 5;
    var monthsTo100M = Math.ceil(100000000 / monthlySave);
    var years100 = Math.floor(monthsTo100M / 12), leftMonths = monthsTo100M % 12;
    var eokTime = years100 + "년" + (leftMonths ? " " + leftMonths + "개월" : "");
    var hoursTo100M = Math.round(100000000 / c.netHourly);

    var rows = JOBS.map(function (j) { return { n: j[0], r: j[1], mine: false }; });
    rows.push({ n: "나의 시급", r: c.netHourly, mine: true });
    rows.sort(function (a, b) { return b.r - a.r; });
    var maxR = rows[0].r;

    var jobHtml = rows.map(function (r) {
      var w = Math.max(4, Math.min(100, r.r / maxR * 100));
      var pct = Math.round(r.r / c.netHourly * 100);
      var label = r.mine ? "이게 나예요" : (pct >= 100 ? "내 시급의 " + pct + "% (더 높아요)" : "내 시급의 " + pct + "%");
      return '<div class="job' + (r.mine ? " me" : "") + '">' +
        '<span class="job-n">' + r.n + '</span>' +
        '<span class="job-v">' + fmt(r.r) + '원</span>' +
        '<span class="job-bar"><i style="width:' + w.toFixed(1) + '%"></i></span>' +
        '<span class="job-pct">' + label + "</span></div>";
    }).join("");

    var chips = [10, 20, 30].map(function (p) {
      return '<button type="button" class="chip' + (p === saveRate ? " is-on" : "") + '" data-sav="' + p + '">' + p + "%</button>";
    }).join("");

    body.innerHTML =
      '<div class="deep-sec">' +
        '<p class="deep-h">이 월급으로 1년 모으면?</p>' +
        '<div class="sav-chips">' + chips + "</div>" +
        '<p class="sav-big">' + krw(y1) + "</p>" +
        '<p class="sav-l">월 ' + fmt(monthlySave) + "원씩 × 12개월 · 이자 없이</p>" +
        '<div class="sav-grid">' +
          '<div class="sav-cell"><p class="sav-c-k">1년</p><p class="sav-c-v">' + krw(y1) + "</p></div>" +
          '<div class="sav-cell"><p class="sav-c-k">3년</p><p class="sav-c-v">' + krw(y3) + "</p></div>" +
          '<div class="sav-cell"><p class="sav-c-k">5년</p><p class="sav-c-v">' + krw(y5) + "</p></div>" +
        "</div>" +
        '<p class="one-eok">같은 속도로 <b>1억</b>을 모으려면 <b>' + eokTime + '</b><br />세후 시급으로 치면 <b>' + fmt(hoursTo100M) + "시간</b>을 더 일해야 해요.</p>" +
      "</div>" +
      '<div class="deep-sec">' +
        '<p class="deep-h">내 시급 vs N잡·부업 시급</p>' +
        '<div class="job-list">' + jobHtml + "</div>" +
        '<p class="block-foot">N잡 시급은 2026년 시장 평균을 어림한 참고값이에요. 지역·경력·근무 조건에 따라 달라요.</p>' +
      "</div>";

    [].forEach.call(body.querySelectorAll("[data-sav]"), function (b) {
      b.addEventListener("click", function () {
        saveRate = Number(b.dataset.sav);
        paintDeep();
      });
    });
  }

  function bindDeep() {
    $id("deep-open").addEventListener("click", function () {
      var btn = $id("deep-open"), note = $id("deep-note");
      btn.disabled = true;
      note.hidden = true;
      var done = function (msg) {
        try { localStorage.setItem("salary.deep", "1"); } catch (e) {}
        paintDeep();
        if (msg) { note.textContent = msg; note.hidden = false; }
      };
      var W = window.waffle;
      if (W && typeof W.interstitial === "function") {
        Promise.resolve(W.interstitial()).then(function (r) {
          if (r && r.shown) done("");
          else done("지금은 광고 없이 열었어요.");
        }).catch(function () { done("지금은 광고 없이 열었어요."); });
      } else {
        setTimeout(function () { done("지금은 광고 없이 열었어요."); }, 260);
      }
    });
  }

  /* ── 공유 ──────────────────────────────────────── */
  function shareText() {
    var c = calc;
    var today = Math.floor(earnedNow());
    return "내 세후 시급은 " + fmt(c.netHourly) + "원\n" +
      "월 실수령 " + fmt(c.netMonthly) + "원 · 초당 " + rateText(c.perSec) + "원\n" +
      (today > 0 ? "오늘 지금까지 " + fmt(today) + "원 벌었어요\n" : "") +
      "2026 내 연봉·시급 실시간 계산기";
  }

  function copyText(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  function flash(btn, msg) {
    if (!btn) return;
    if (!btn._old) btn._old = btn.textContent;
    btn.textContent = msg;
    clearTimeout(btn._t);
    btn._t = setTimeout(function () { btn.textContent = btn._old; }, 1700);
  }

  function bindShare() {
    $id("btn-share").addEventListener("click", function () {
      var text = shareText();
      if (navigator.share) {
        navigator.share({ text: text }).then(function () {}).catch(function () {
          if (copyText(text)) flash($id("btn-share"), "복사했어요");
          else flash($id("btn-share"), "잠시 뒤 다시");
        });
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { flash($id("btn-share"), "복사했어요"); },
          function () { flash($id("btn-share"), copyText(text) ? "복사했어요" : "잠시 뒤 다시"); });
      } else {
        flash($id("btn-share"), copyText(text) ? "복사했어요" : "잠시 뒤 다시");
      }
    });
  }

  /* ── 1080×1350 카드 ────────────────────────────── */
  function roundRect(x, rx, ry, w, h, r) {
    x.beginPath();
    x.moveTo(rx + r, ry);
    x.arcTo(rx + w, ry, rx + w, ry + h, r);
    x.arcTo(rx + w, ry + h, rx, ry + h, r);
    x.arcTo(rx, ry + h, rx, ry, r);
    x.arcTo(rx, ry, rx + w, ry, r);
    x.closePath();
  }

  function drawCard() {
    var W = 1080, H = 1350;
    var cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    var x = cv.getContext("2d");
    var c = calc;
    var today = Math.floor(earnedNow());

    x.fillStyle = "#0B1420";
    x.fillRect(0, 0, W, H);
    var rg = x.createRadialGradient(W * 0.5, 60, 30, W * 0.5, 60, 900);
    rg.addColorStop(0, "rgba(52,225,182,.24)");
    rg.addColorStop(1, "rgba(52,225,182,0)");
    x.fillStyle = rg;
    x.fillRect(0, 0, W, H);
    var rg2 = x.createRadialGradient(W, H, 40, W, H, 700);
    rg2.addColorStop(0, "rgba(14,159,110,.22)");
    rg2.addColorStop(1, "rgba(14,159,110,0)");
    x.fillStyle = rg2;
    x.fillRect(0, 0, W, H);

    /* 테두리 */
    x.strokeStyle = "rgba(52,225,182,.28)";
    x.lineWidth = 2;
    roundRect(x, 36, 36, W - 72, H - 72, 40);
    x.stroke();

    /* 헤더 */
    x.fillStyle = "#34E1B6";
    roundRect(x, 78, 84, 62, 62, 18);
    x.fill();
    x.fillStyle = "#06231C";
    x.font = '800 40px Pretendard, "Noto Sans KR", sans-serif';
    x.textAlign = "center";
    x.fillText("₩", 109, 130);
    x.textAlign = "left";
    x.fillStyle = "#EAF4F2";
    x.font = '800 34px Pretendard, "Noto Sans KR", sans-serif';
    x.fillText("내 연봉·시급 실시간 계산기", 158, 116);
    x.fillStyle = "#7E9499";
    x.font = '600 24px Pretendard, "Noto Sans KR", sans-serif';
    x.fillText("2026년 4대보험·세금 반영", 158, 148);

    /* 세후 시급 */
    x.fillStyle = "#9FE8D6";
    x.font = '700 30px Pretendard, "Noto Sans KR", sans-serif';
    x.fillText("내 세후 시급", 84, 262);
    x.fillStyle = "#FFFFFF";
    x.font = '800 106px Pretendard, "Noto Sans KR", sans-serif';
    x.fillText(fmt(c.netHourly), 80, 368);
    var wHour = x.measureText(fmt(c.netHourly)).width;
    x.fillStyle = "#9FE8D6";
    x.font = '800 46px Pretendard, "Noto Sans KR", sans-serif';
    x.fillText("원", 80 + wHour + 10, 366);

    x.fillStyle = "#B7C9C9";
    x.font = '600 28px Pretendard, "Noto Sans KR", sans-serif';
    x.fillText("초당 " + rateText(c.perSec) + "원 · 분당 " + rateText(c.perMin) + "원", 84, 418);

    /* 라인 */
    x.strokeStyle = "rgba(147,196,190,.2)";
    x.lineWidth = 2;
    x.beginPath(); x.moveTo(84, 462); x.lineTo(W - 84, 462); x.stroke();

    /* 3칸 */
    var cells = [
      ["월 세후 실수령", fmt(c.netMonthly) + "원"],
      ["하루 (세후)", fmt(c.dailyNet) + "원"],
      ["한 달 근무", c.monthlyHoursText + "시간"]
    ];
    cells.forEach(function (cell, i) {
      var cx0 = 84 + i * ((W - 168) / 3);
      x.fillStyle = "#7E9499";
      x.font = '700 24px Pretendard, "Noto Sans KR", sans-serif';
      x.fillText(cell[0], cx0, 520);
      x.fillStyle = "#EAF4F2";
      x.font = '800 34px Pretendard, "Noto Sans KR", sans-serif';
      x.fillText(cell[1], cx0, 566);
    });

    /* 오늘 번 돈 박스 */
    roundRect(x, 84, 610, W - 168, 226, 28);
    x.fillStyle = "rgba(52,225,182,.1)";
    x.fill();
    x.strokeStyle = "rgba(52,225,182,.34)";
    x.lineWidth = 2;
    roundRect(x, 84, 610, W - 168, 226, 28);
    x.stroke();
    x.fillStyle = "#9FE8D6";
    x.font = '700 26px Pretendard, "Noto Sans KR", sans-serif';
    x.fillText("오늘 지금까지 번 돈", 120, 676);
    x.fillStyle = "#FFFFFF";
    x.font = '800 76px Pretendard, "Noto Sans KR", sans-serif';
    x.fillText(fmt(today), 118, 762);
    var wToday = x.measureText(fmt(today)).width;
    x.fillStyle = "#9FE8D6";
    x.font = '800 40px Pretendard, "Noto Sans KR", sans-serif';
    x.fillText("원", 118 + wToday + 8, 760);
    x.fillStyle = "#8FB5B0";
    x.font = '600 26px Pretendard, "Noto Sans KR", sans-serif';
    x.fillText("☕ 아메리카노 " + (today / 4500).toFixed(1) + "잔 · 🍗 치킨 " + (today / 20000).toFixed(1) + "마리", 120, 806);

    /* 시급으로 벌려면 */
    x.fillStyle = "#7E9499";
    x.font = '700 26px Pretendard, "Noto Sans KR", sans-serif';
    x.fillText("이 시급으로 벌려면", 84, 906);
    var lines = [
      ["☕ 아메리카노 4,500원", span(4500 / c.netHourly * 60)],
      ["🍗 치킨 20,000원", span(20000 / c.netHourly * 60)],
      ["🏠 월세 60만원", (600000 / c.dailyNet).toFixed(1) + "일"]
    ];
    lines.forEach(function (ln, i) {
      var y = 958 + i * 56;
      x.fillStyle = "#B7C9C9";
      x.font = '600 28px Pretendard, "Noto Sans KR", sans-serif';
      x.fillText(ln[0], 84, y);
      x.textAlign = "right";
      x.fillStyle = "#34E1B6";
      x.font = '800 30px Pretendard, "Noto Sans KR", sans-serif';
      x.fillText(ln[1], W - 84, y);
      x.textAlign = "left";
    });

    /* 최저임금 비교 */
    x.fillStyle = "#B7F05B";
    roundRect(x, 84, 1148, W - 168, 76, 38);
    x.fillStyle = "rgba(183,240,91,.12)";
    x.fill();
    x.strokeStyle = "rgba(183,240,91,.3)";
    roundRect(x, 84, 1148, W - 168, 76, 38);
    x.stroke();
    x.fillStyle = "#B7F05B";
    x.font = '800 30px Pretendard, "Noto Sans KR", sans-serif';
    x.textAlign = "center";
    x.fillText("2026 최저임금의 " + Math.round(c.vsMin * 100) + "% 수준이에요", W / 2, 1196);
    x.textAlign = "left";

    x.fillStyle = "#7E9499";
    x.font = '600 24px Pretendard, "Noto Sans KR", sans-serif';
    x.textAlign = "center";
    x.fillText("2026년 요율 기준 근사치 · 실제 금액과 다를 수 있어요", W / 2, 1284);
    x.textAlign = "left";

    return cv.toDataURL("image/png");
  }

  function dataUrlToBlob(url) {
    var bin = atob(url.split(",")[1]);
    var len = bin.length;
    var buf = new Uint8Array(len);
    for (var i = 0; i < len; i++) buf[i] = bin.charCodeAt(i);
    return new Blob([buf], { type: "image/png" });
  }

  function bindCard() {
    var sheet = $id("sheet"), img = $id("share-img"), dl = $id("btn-download"), native = $id("btn-native");

    $id("btn-card").addEventListener("click", function () {
      var url = drawCard();
      img.src = url;
      dl.href = url;
      sheet.hidden = false;
      if (navigator.canShare && navigator.share) {
        try {
          var f = new File([dataUrlToBlob(url)], "내시급_결과카드.png", { type: "image/png" });
          if (navigator.canShare({ files: [f] })) {
            native.hidden = false;
            native.onclick = function () {
              navigator.share({ files: [f], text: shareText() }).catch(function () {});
            };
          }
        } catch (e) {}
      }
    });
    $id("sheet-close").addEventListener("click", function () { sheet.hidden = true; });
    sheet.addEventListener("click", function (e) { if (e.target === sheet) sheet.hidden = true; });
  }

  /* ── 시작 ──────────────────────────────────────── */
  function init() {
    try {
      var saved = JSON.parse(localStorage.getItem("salary.inputs") || "null");
      if (saved && saved.amount) {
        state = Object.assign(state, saved);
        [].forEach.call(document.querySelectorAll("[data-pay]"), function (b) {
          b.classList.toggle("is-on", b.dataset.pay === state.pay);
        });
        [].forEach.call(document.querySelectorAll("[data-emp]"), function (b) {
          b.classList.toggle("is-on", b.dataset.emp === state.emp);
        });
        $id("start-at").value = state.startAt || "09:00";
        $id("dependents").value = String(state.deps || 1);
        $id("dependents").disabled = state.emp === "freelance";
      }
    } catch (e) {}
    paintAmount();
    bindStart();
    bindLive();
    bindDeep();
    bindShare();
    bindCard();
    window.__salary = {
      show: function (o) {
        if (o) state = Object.assign(state, o);
        paintAmount();
        showResult();
      },
      state: function () { return state; },
      calc: function () { return calc; },
      today: function () { return Math.floor(earnedNow()); }
    };
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
