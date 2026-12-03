(function () {
  "use strict";

  const CURRENCIES = {
    INR: { locale: "en-IN", currency: "INR", symbol: "₹", minLabel: "₹500", maxLabel: "₹2,00,000+" },
    USD: { locale: "en-US", currency: "USD", symbol: "$", minLabel: "$500", maxLabel: "$200,000+" },
    EUR: { locale: "de-DE", currency: "EUR", symbol: "€", minLabel: "€500", maxLabel: "€200,000+" },
  };

  const DEFAULTS = {
    monthlyInvestment: 10000,
    annualReturn: 12,
    durationYears: 10,
    currency: "INR",
  };

  const LIMITS = {
    monthlyInvestment: { min: 500, max: 1000000, sliderMax: 200000 },
    annualReturn: { min: 0, max: 35, sliderMin: 1, sliderMax: 30 },
    durationYears: { min: 1, max: 40, sliderMax: 40 },
  };

  /**
   * Calculates SIP maturity value, invested principal, and potential returns.
   * Uses beginning-of-month compounding: FV = P * [((1 + i)^n - 1) / i] * (1 + i).
   */
  function calculateSIP(monthlyAmount, annualRatePercent, years) {
    const safeMonthly = Math.max(0, Number(monthlyAmount) || 0);
    const safeRate = Math.max(0, Number(annualRatePercent) || 0);
    const safeYears = Math.max(0, Number(years) || 0);

    const months = Math.round(safeYears * 12);
    const rawPrincipal = safeMonthly * months;
    const monthlyRate = safeRate / 12 / 100;

    let rawFutureValue;
    if (months === 0 || safeMonthly === 0) {
      rawFutureValue = 0;
    } else if (monthlyRate === 0) {
      rawFutureValue = rawPrincipal;
    } else {
      const growthFactor = Math.pow(1 + monthlyRate, months);
      rawFutureValue = safeMonthly * ((growthFactor - 1) / monthlyRate) * (1 + monthlyRate);
    }

    const investedPrincipal = Math.round(rawPrincipal);
    const estimatedValue = Math.round(rawFutureValue);
    const potentialReturns = Math.max(0, estimatedValue - investedPrincipal);

    return {
      investedPrincipal,
      potentialReturns,
      estimatedValue,
      months,
    };
  }

  /**
   * Generates cumulative year-by-year SIP breakdown.
   */
  function generateYearlySchedule(monthlyAmount, annualRatePercent, years) {
    const totalYears = Math.max(1, Math.round(Number(years) || 1));
    const schedule = [];
    for (let yr = 1; yr <= totalYears; yr += 1) {
      const point = calculateSIP(monthlyAmount, annualRatePercent, yr);
      schedule.push({
        year: yr,
        investedPrincipal: point.investedPrincipal,
        potentialReturns: point.potentialReturns,
        estimatedValue: point.estimatedValue,
      });
    }
    return schedule;
  }

  // Export pure helpers if loaded in a Node/CommonJS test runner
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { calculateSIP, generateYearlySchedule };
  }

  // Stop here when running outside a browser DOM
  if (typeof document === "undefined") {
    return;
  }

  const state = {
    monthlyInvestment: DEFAULTS.monthlyInvestment,
    annualReturn: DEFAULTS.annualReturn,
    durationYears: DEFAULTS.durationYears,
    currency: DEFAULTS.currency,
    schedule: [],
    barRects: [],
    hoveredYearIndex: -1,
  };

  // DOM References
  const els = {
    monthlyInput: document.getElementById("monthly-investment"),
    monthlyRange: document.getElementById("monthly-investment-range"),
    monthlyError: document.getElementById("monthly-error"),
    returnInput: document.getElementById("annual-return"),
    returnRange: document.getElementById("annual-return-range"),
    returnError: document.getElementById("return-error"),
    durationInput: document.getElementById("duration-years"),
    durationRange: document.getElementById("duration-years-range"),
    durationError: document.getElementById("duration-error"),

    currencyPrefix: document.getElementById("currency-prefix"),
    minMonthlyLabel: document.getElementById("min-monthly-label"),
    maxMonthlyLabel: document.getElementById("max-monthly-label"),
    currencyBtns: document.querySelectorAll(".currency-btn"),
    presetBtns: document.querySelectorAll(".preset-chip"),
    resetBtn: document.getElementById("reset-btn"),

    totalValue: document.getElementById("total-value"),
    investedPrincipal: document.getElementById("invested-principal"),
    potentialReturns: document.getElementById("potential-returns"),
    principalShare: document.getElementById("principal-share"),
    returnsShare: document.getElementById("returns-share"),
    summaryCaption: document.getElementById("summary-caption"),
    legendPrincipalSub: document.getElementById("legend-principal-sub"),

    donutPrincipal: document.getElementById("donut-principal"),
    donutReturns: document.getElementById("donut-returns"),
    donutGainPct: document.getElementById("donut-gain-pct"),

    viewBtns: document.querySelectorAll(".toggle-btn"),
    chartPanel: document.getElementById("chart-panel"),
    tablePanel: document.getElementById("table-panel"),
    canvas: document.getElementById("growth-chart"),
    tooltip: document.getElementById("chart-tooltip"),
    scheduleBody: document.getElementById("schedule-body"),
  };

  function formatCurrency(amount) {
    const cfg = CURRENCIES[state.currency];
    return new Intl.NumberFormat(cfg.locale, {
      style: "currency",
      currency: cfg.currency,
      maximumFractionDigits: 0,
    }).format(amount);
  }

  function formatCompactCurrency(amount) {
    if (state.currency === "INR") {
      if (amount >= 1e7) return `₹${(amount / 1e7).toFixed(1)}Cr`;
      if (amount >= 1e5) return `₹${(amount / 1e5).toFixed(1)}L`;
      if (amount >= 1e3) return `₹${(amount / 1e3).toFixed(0)}k`;
      return `₹${amount}`;
    }
    const sym = CURRENCIES[state.currency].symbol;
    if (amount >= 1e6) return `${sym}${(amount / 1e6).toFixed(1)}M`;
    if (amount >= 1e3) return `${sym}${(amount / 1e3).toFixed(0)}k`;
    return `${sym}${amount}`;
  }

  function updateSliderProgress(rangeEl, valueOverride) {
    const min = Number(rangeEl.min);
    const max = Number(rangeEl.max);
    const val = valueOverride !== undefined ? valueOverride : Number(rangeEl.value);
    const clamped = Math.min(max, Math.max(min, val));
    const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;
    rangeEl.style.setProperty("--progress", `${pct}%`);
  }

  function updateDonut(principal, returns, total) {
    const radius = 68;
    const circumference = 2 * Math.PI * radius;

    if (total <= 0) {
      els.donutPrincipal.style.strokeDasharray = `0 ${circumference}`;
      els.donutReturns.style.strokeDasharray = `0 ${circumference}`;
      els.donutGainPct.textContent = "0%";
      return;
    }

    const principalLen = (principal / total) * circumference;
    const returnsLen = (returns / total) * circumference;

    els.donutPrincipal.style.strokeDasharray = `${principalLen} ${circumference}`;
    els.donutPrincipal.style.strokeDashoffset = "0";

    els.donutReturns.style.strokeDasharray = `${returnsLen} ${circumference}`;
    els.donutReturns.style.strokeDashoffset = `-${principalLen}`;

    const gainPct = principal > 0 ? (returns / principal) * 100 : 0;
    els.donutGainPct.textContent = `+${gainPct.toFixed(1)}%`;
  }

  function renderScheduleTable(schedule) {
    const rowsHtml = schedule
      .map(
        (item) => `
        <tr>
          <td>Year ${item.year}</td>
          <td>${formatCurrency(item.investedPrincipal)}</td>
          <td class="returns-col">${formatCurrency(item.potentialReturns)}</td>
          <td class="total-col">${formatCurrency(item.estimatedValue)}</td>
        </tr>`
      )
      .join("");
    els.scheduleBody.innerHTML = rowsHtml;
  }

  function drawGrowthChart() {
    const canvas = els.canvas;
    const wrap = canvas.parentElement;
    if (!wrap || els.chartPanel.hidden) return;

    const width = wrap.clientWidth;
    const height = wrap.clientHeight;
    if (width <= 0 || height <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const schedule = state.schedule;
    if (!schedule.length) return;

    const pad = { top: 22, right: 16, bottom: 38, left: 66 };
    const plotW = Math.max(40, width - pad.left - pad.right);
    const plotH = Math.max(40, height - pad.top - pad.bottom);

    const maxVal = Math.max(...schedule.map((d) => d.estimatedValue), 1);
    const gridSteps = 4;

    ctx.font = '500 11px "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textBaseline = "middle";

    // Horizontal gridlines and Y labels
    for (let i = 0; i <= gridSteps; i += 1) {
      const ratio = i / gridSteps;
      const y = pad.top + plotH * (1 - ratio);
      const val = Math.round(maxVal * ratio);

      ctx.strokeStyle = i === 0 ? "#cbd5e1" : "#e2e8f0";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();

      ctx.fillStyle = "#64748b";
      ctx.textAlign = "right";
      ctx.fillText(formatCompactCurrency(val), pad.left - 10, y);
    }

    const n = schedule.length;
    const slotW = plotW / n;
    const barW = Math.max(4, Math.min(34, slotW * 0.62));
    const labelStep = n > 24 ? 5 : n > 12 ? 2 : 1;

    state.barRects = [];

    schedule.forEach((item, idx) => {
      const x = pad.left + idx * slotW + (slotW - barW) / 2;
      const totalH = (item.estimatedValue / maxVal) * plotH;
      const principalH = (item.investedPrincipal / maxVal) * plotH;
      const returnsH = Math.max(0, totalH - principalH);

      const yBottom = pad.top + plotH;
      const yPrincipal = yBottom - principalH;
      const yTotal = yBottom - totalH;

      const isHovered = idx === state.hoveredYearIndex;

      if (isHovered) {
        ctx.fillStyle = "rgba(37, 99, 235, 0.06)";
        ctx.fillRect(pad.left + idx * slotW, pad.top, slotW, plotH);
      }

      // Principal segment (bottom)
      ctx.fillStyle = isHovered ? "#4338ca" : "#4f46e5";
      ctx.fillRect(x, yPrincipal, barW, principalH);

      // Returns segment (top) with rounded top corners when tall enough
      ctx.fillStyle = isHovered ? "#047857" : "#059669";
      if (returnsH > 4) {
        const r = Math.min(4, barW / 2, returnsH);
        ctx.beginPath();
        ctx.moveTo(x, yPrincipal);
        ctx.lineTo(x, yTotal + r);
        ctx.quadraticCurveTo(x, yTotal, x + r, yTotal);
        ctx.lineTo(x + barW - r, yTotal);
        ctx.quadraticCurveTo(x + barW, yTotal, x + barW, yTotal + r);
        ctx.lineTo(x + barW, yPrincipal);
        ctx.closePath();
        ctx.fill();
      } else if (returnsH > 0) {
        ctx.fillRect(x, yTotal, barW, returnsH);
      }

      // X-axis labels
      if (idx === 0 || (idx + 1) % labelStep === 0 || idx === n - 1) {
        ctx.fillStyle = "#64748b";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(`Y${item.year}`, x + barW / 2, yBottom + 10);
      }

      state.barRects.push({
        x: pad.left + idx * slotW,
        w: slotW,
        yTop: pad.top,
        yBottom,
        item,
        index: idx,
      });
    });
  }

  function showChartTooltip(clientX, clientY) {
    const rect = els.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    const hit = state.barRects.find((b) => x >= b.x && x <= b.x + b.w && y >= b.yTop && y <= b.yBottom);
    if (!hit) {
      hideChartTooltip();
      return;
    }

    if (state.hoveredYearIndex !== hit.index) {
      state.hoveredYearIndex = hit.index;
      drawGrowthChart();
    }

    const { item } = hit;
    els.tooltip.innerHTML = `
      <div><strong>Year ${item.year}</strong></div>
      <div>Principal: ${formatCurrency(item.investedPrincipal)}</div>
      <div>Returns: ${formatCurrency(item.potentialReturns)}</div>
      <div>Total: <strong>${formatCurrency(item.estimatedValue)}</strong></div>
    `;
    els.tooltip.hidden = false;

    const wrapW = els.canvas.parentElement.clientWidth;
    const tipW = els.tooltip.offsetWidth;
    let tipX = x + 14;
    if (tipX + tipW > wrapW - 8) {
      tipX = Math.max(8, x - tipW - 14);
    }
    const tipY = Math.max(8, Math.min(y - 24, els.canvas.parentElement.clientHeight - els.tooltip.offsetHeight - 8));

    els.tooltip.style.left = `${tipX}px`;
    els.tooltip.style.top = `${tipY}px`;
  }

  function hideChartTooltip() {
    if (state.hoveredYearIndex !== -1) {
      state.hoveredYearIndex = -1;
      drawGrowthChart();
    }
    els.tooltip.hidden = true;
  }

  function updatePresetHighlight() {
    els.presetBtns.forEach((btn) => {
      const match =
        Number(btn.dataset.monthly) === state.monthlyInvestment &&
        Number(btn.dataset.rate) === state.annualReturn &&
        Number(btn.dataset.years) === state.durationYears;
      btn.classList.toggle("active", match);
    });
  }

  function renderAll() {
    const result = calculateSIP(state.monthlyInvestment, state.annualReturn, state.durationYears);
    const total = result.estimatedValue;
    const principalSharePct = total > 0 ? (result.investedPrincipal / total) * 100 : 0;
    const returnsSharePct = total > 0 ? 100 - principalSharePct : 0;
    const multiplier = result.investedPrincipal > 0 ? total / result.investedPrincipal : 1;

    els.totalValue.textContent = formatCurrency(total);
    els.investedPrincipal.textContent = formatCurrency(result.investedPrincipal);
    els.potentialReturns.textContent = formatCurrency(result.potentialReturns);
    els.principalShare.textContent = `${principalSharePct.toFixed(1)}% of total`;
    els.returnsShare.textContent = `${returnsSharePct.toFixed(1)}% of total`;

    const yrLabel = state.durationYears === 1 ? "year" : "years";
    els.summaryCaption.innerHTML = `After ${state.durationYears} ${yrLabel} at ${state.annualReturn}% p.a., your wealth grows by <strong>${multiplier.toFixed(2)}×</strong>`;
    els.legendPrincipalSub.textContent = `${result.months} monthly installments`;

    updateDonut(result.investedPrincipal, result.potentialReturns, total);

    state.schedule = generateYearlySchedule(state.monthlyInvestment, state.annualReturn, state.durationYears);
    renderScheduleTable(state.schedule);
    drawGrowthChart();
    updatePresetHighlight();
  }

  function syncControlsFromState() {
    els.monthlyInput.value = state.monthlyInvestment;
    els.monthlyRange.value = Math.min(LIMITS.monthlyInvestment.sliderMax, state.monthlyInvestment);
    updateSliderProgress(els.monthlyRange, Math.min(LIMITS.monthlyInvestment.sliderMax, state.monthlyInvestment));

    els.returnInput.value = state.annualReturn;
    els.returnRange.value = Math.min(LIMITS.annualReturn.sliderMax, Math.max(LIMITS.annualReturn.sliderMin, state.annualReturn));
    updateSliderProgress(els.returnRange);

    els.durationInput.value = state.durationYears;
    els.durationRange.value = state.durationYears;
    updateSliderProgress(els.durationRange);
  }

  function bindField({ inputEl, rangeEl, errorEl, key, limits }) {
    rangeEl.addEventListener("input", () => {
      const val = Number(rangeEl.value);
      state[key] = val;
      inputEl.value = val;
      errorEl.textContent = "";
      updateSliderProgress(rangeEl);
      renderAll();
    });

    inputEl.addEventListener("input", () => {
      const raw = inputEl.value.trim();
      if (raw === "") {
        errorEl.textContent = "Please enter a value.";
        return;
      }
      const val = Number(raw);
      if (Number.isNaN(val) || val < limits.min || val > limits.max) {
        errorEl.textContent = `Enter a value between ${limits.min.toLocaleString()} and ${limits.max.toLocaleString()}.`;
        return;
      }
      errorEl.textContent = "";
      state[key] = val;
      const sliderVal = Math.min(limits.sliderMax, Math.max(Number(rangeEl.min), val));
      rangeEl.value = sliderVal;
      updateSliderProgress(rangeEl, sliderVal);
      renderAll();
    });

    inputEl.addEventListener("blur", () => {
      let val = Number(inputEl.value);
      if (Number.isNaN(val) || inputEl.value.trim() === "") {
        val = DEFAULTS[key];
      }
      val = Math.min(limits.max, Math.max(limits.min, val));
      if (key === "durationYears") {
        val = Math.round(val);
      }
      state[key] = val;
      errorEl.textContent = "";
      syncControlsFromState();
      renderAll();
    });
  }

  // Bind all three inputs
  bindField({
    inputEl: els.monthlyInput,
    rangeEl: els.monthlyRange,
    errorEl: els.monthlyError,
    key: "monthlyInvestment",
    limits: LIMITS.monthlyInvestment,
  });

  bindField({
    inputEl: els.returnInput,
    rangeEl: els.returnRange,
    errorEl: els.returnError,
    key: "annualReturn",
    limits: LIMITS.annualReturn,
  });

  bindField({
    inputEl: els.durationInput,
    rangeEl: els.durationRange,
    errorEl: els.durationError,
    key: "durationYears",
    limits: LIMITS.durationYears,
  });

  // Currency Switcher
  els.currencyBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.dataset.currency;
      if (!CURRENCIES[next]) return;
      state.currency = next;

      els.currencyBtns.forEach((b) => {
        const active = b.dataset.currency === next;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", String(active));
      });

      const cfg = CURRENCIES[next];
      els.currencyPrefix.textContent = cfg.symbol;
      els.minMonthlyLabel.textContent = cfg.minLabel;
      els.maxMonthlyLabel.textContent = cfg.maxLabel;
      renderAll();
    });
  });

  // Quick Presets
  els.presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.monthlyInvestment = Number(btn.dataset.monthly);
      state.annualReturn = Number(btn.dataset.rate);
      state.durationYears = Number(btn.dataset.years);

      els.monthlyError.textContent = "";
      els.returnError.textContent = "";
      els.durationError.textContent = "";

      syncControlsFromState();
      renderAll();
    });
  });

  // Reset Button
  els.resetBtn.addEventListener("click", () => {
    state.monthlyInvestment = DEFAULTS.monthlyInvestment;
    state.annualReturn = DEFAULTS.annualReturn;
    state.durationYears = DEFAULTS.durationYears;

    els.monthlyError.textContent = "";
    els.returnError.textContent = "";
    els.durationError.textContent = "";

    syncControlsFromState();
    renderAll();
  });

  // Chart vs Table View Toggle
  els.viewBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const view = btn.dataset.view;
      const isChart = view === "chart";

      els.viewBtns.forEach((b) => {
        const active = b.dataset.view === view;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });

      els.chartPanel.hidden = !isChart;
      els.tablePanel.hidden = isChart;

      if (isChart) {
        drawGrowthChart();
      } else {
        hideChartTooltip();
      }
    });
  });

  // Chart Interactions
  els.canvas.addEventListener("mousemove", (e) => showChartTooltip(e.clientX, e.clientY));
  els.canvas.addEventListener("mouseleave", hideChartTooltip);
  els.canvas.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length > 0) {
        showChartTooltip(e.touches[0].clientX, e.touches[0].clientY);
      }
    },
    { passive: true }
  );

  // Responsive Redraw
  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(() => drawGrowthChart());
    observer.observe(els.canvas.parentElement);
  } else {
    window.addEventListener("resize", drawGrowthChart);
  }

  // Prevent accidental form submission on Enter
  document.getElementById("sip-form").addEventListener("submit", (e) => e.preventDefault());

  // Initial Paint
  syncControlsFromState();
  renderAll();
})();
