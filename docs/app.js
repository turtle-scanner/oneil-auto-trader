let dashboardData = null;
let activeMarket = "kr";
let equityChart = null;
let stockChart = null;
let volumeChart = null;
let selectedSymbol = null;
let privacyMode = localStorage.getItem("oneil_privacy_mode") === "true";

function formatAccountMoney(val, currency) {
  if (privacyMode) return "••••••";
  return formatMoney(val, currency);
}

function formatSignedAccountMoney(val, currency) {
  if (privacyMode) return "••••••";
  return formatSignedMoney(val, currency);
}

function formatMoney(val, currency) {
  const num = Number(val || 0);
  if (currency === "KRW") {
    return `${Math.round(num).toLocaleString("ko-KR")}원`;
  }
  return `$${num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatSignedMoney(val, currency) {
  const num = Number(val || 0);
  const sign = num > 0 ? "+" : "";
  return `${sign}${formatMoney(num, currency)}`;
}

function pnlClass(pct) {
  if (pct > 0) return "txt-up";
  if (pct < 0) return "txt-down";
  return "";
}

function renderMarket(marketKey) {
  if (!dashboardData || !dashboardData[marketKey]) return;
  const m = dashboardData[marketKey];
  const cur = m.currency || (marketKey === "kr" ? "KRW" : "USD");

  // 상단 모드 & 갱신 시각
  const modeBadge = document.getElementById("mode-badge");
  const isLive = dashboardData.mode === "LIVE";
  modeBadge.textContent = isLive ? "실전투자 (LIVE)" : "모의투자 (PAPER)";
  modeBadge.className = `badge ${isLive ? "badge-live" : "badge-paper"}`;
  document.getElementById("updated-at").textContent = `최근 갱신: ${dashboardData.updated_at || "-"}`;

  // 1. 상승/하락 메인 배너
  const banner = document.getElementById("status-banner");
  const dirEl = document.getElementById("banner-direction");
  const pct = Number(m.total_pnl_pct || 0);

  banner.classList.remove("up", "down", "neutral");
  if (pct > 0) {
    banner.classList.add("up");
    dirEl.textContent = `▲ 상승 +${pct.toFixed(2)}%`;
  } else if (pct < 0) {
    banner.classList.add("down");
    dirEl.textContent = `▼ 하락 ${pct.toFixed(2)}%`;
  } else {
    banner.classList.add("neutral");
    dirEl.textContent = `■ 보합 0.00%`;
  }

  document.getElementById("kpi-equity").textContent = formatAccountMoney(m.total_equity, cur);
  const pnlEl = document.getElementById("kpi-pnl");
  pnlEl.textContent = formatSignedAccountMoney(m.total_pnl, cur);
  pnlEl.className = pnlClass(pct);
  document.getElementById("kpi-cash").textContent = formatAccountMoney(m.available_cash, cur);

  // 2. 시장 추세 (M)
  const mp = m.market_pulse || {};
  const pulseBadge = document.getElementById("pulse-badge");
  if (mp.status === "CONFIRMED_UPTREND") {
    pulseBadge.textContent = "🟢 상승 추세 확인";
    pulseBadge.className = "badge badge-green";
  } else if (mp.status === "UPTREND_UNDER_PRESSURE") {
    pulseBadge.textContent = "🟡 추세 압박 (주의)";
    pulseBadge.className = "badge badge-yellow";
  } else {
    pulseBadge.textContent = "🔴 조정/약세장 (매수 차단)";
    pulseBadge.className = "badge badge-red";
  }
  document.getElementById("pulse-dist-days").textContent = `${mp.distribution_days ?? 0}일`;
  document.getElementById("pulse-allow-buy").textContent = mp.allow_new_buys ? "✅ 허용" : "⛔ 차단";
  const ftdEl = document.getElementById("pulse-ftd");
  if (ftdEl) {
    ftdEl.textContent = mp.ftd_summary || "⏳ FTD 대기 중";
    ftdEl.style.color = mp.ftd_detected ? "#34d399" : "#fbbf24";
  }
  document.getElementById("pulse-summary").textContent = mp.summary || "-";

  // 3. 자산 추이 차트
  renderEquityChart(m.equity_history || [], cur);

  // 4. 보유종목 테이블
  const holdTbody = document.getElementById("holdings-tbody");
  const holdings = m.holdings || [];
  const stopRate = marketKey === "us" ? 0.925 : 0.93;
  if (holdings.length === 0) {
    holdTbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#9ca3af;">현재 보유 중인 종목이 없습니다.</td></tr>`;
  } else {
    holdTbody.innerHTML = holdings.map((h) => {
      const r = Number(h.pnl_pct || 0);
      const stopPrice = Number(h.stop_loss_price || (Number(h.avg_price || 0) * stopRate));
      // -7% ~ +20% 범위를 0~100% 게이지로 매핑
      const clamped = Math.max(-7, Math.min(20, r));
      const fillPct = ((clamped + 7) / 27) * 100;
      const barColor = r <= -5 ? "#ef4444" : r >= 15 ? "#10b981" : "#60a5fa";
      return `
        <tr>
          <td><strong>${h.name || h.symbol}</strong> <span style="color:#9ca3af;">(${h.symbol})</span></td>
          <td>${privacyMode ? "••" : `${h.quantity}주`}</td>
          <td>${formatAccountMoney(h.avg_price, cur)}</td>
          <td>${formatMoney(h.current_price, cur)}</td>
          <td style="color:#f87171;font-weight:700;">${formatMoney(stopPrice, cur)}</td>
          <td class="${pnlClass(r)}">${r > 0 ? "+" : ""}${r.toFixed(2)}%</td>
          <td>
            <div class="gauge">
              <div class="gauge-fill" style="width:${fillPct.toFixed(0)}%;background:${barColor};"></div>
            </div>
          </td>
        </tr>`;
    }).join("");
  }

  // 5. CAN SLIM 관심종목
  const wlTbody = document.getElementById("watchlist-tbody");
  const watchlist = m.watchlist || [];
  if (watchlist.length === 0) {
    wlTbody.innerHTML = `<tr><td colspan="9" style="text-align:center;color:#9ca3af;">스크리닝된 관심종목이 없습니다.</td></tr>`;
    renderStockChart(null, cur, stopRate);
  } else {
    if (!selectedSymbol || !watchlist.some((w) => w.symbol === selectedSymbol)) {
      selectedSymbol = watchlist[0].symbol;
    }
    wlTbody.innerHTML = watchlist.map((w) => {
      const baseRef = Number(w.pivot_price || w.current_price || 0);
      const stopPrice = Number(w.stop_loss_price || (baseRef * stopRate));
      const isSelected = w.symbol === selectedSymbol;
      const caLabel = w.ca_label || "-";
      const caColor = w.ca_pass ? "#34d399" : "#9ca3af";
      const divRate = w.dividend_rate;
      const divYield = w.dividend_yield_pct;
      let divHtml = '<span style="color:#6b7280;">무배당</span>';
      if (divRate != null && divYield != null) {
        divHtml = `<span style="color:#fbbf24;font-weight:700;">${divYield.toFixed(2)}%</span> <span style="color:#9ca3af;font-size:11px;">(${formatMoney(divRate, cur)})</span>`;
      } else if (divYield != null) {
        divHtml = `<span style="color:#fbbf24;font-weight:700;">${divYield.toFixed(2)}%</span>`;
      }
      let statusBadge = '<span style="color:#9ca3af;">관찰중</span>';
      if (w.grade === "BREAKOUT" || w.is_breakout) {
        statusBadge = '<span class="badge badge-green">🔥 Stage2 피벗 돌파</span>';
      } else if (w.grade === "PRICE_BREAKOUT") {
        statusBadge = '<span class="badge badge-yellow">⚡ 가격 돌파(거래량 대기)</span>';
      } else if (w.grade === "PIVOT_READY") {
        statusBadge = '<span class="badge badge-paper">👀 Stage2 피벗 임박</span>';
      } else if (w.grade === "STAGE2_LEADER") {
        statusBadge = '<span class="badge badge-paper">📈 Stage2 주도주</span>';
      }
      return `
      <tr class="clickable-row ${isSelected ? "selected-row" : ""}" data-symbol="${w.symbol}">
        <td><strong>${w.name || w.symbol}</strong> <span style="color:#9ca3af;">(${w.symbol})</span></td>
        <td><strong>${w.rs_rating}</strong></td>
        <td style="color:${caColor};font-size:12px;">${caLabel}</td>
        <td style="white-space:nowrap;">${divHtml}</td>
        <td>${formatMoney(w.current_price, cur)}</td>
        <td>${formatMoney(w.pivot_price, cur)}</td>
        <td style="color:#f87171;font-weight:700;">${formatMoney(stopPrice, cur)}</td>
        <td>${Number(w.volume_ratio || 0).toFixed(2)}x</td>
        <td>${statusBadge}</td>
      </tr>`;
    }).join("");

    wlTbody.querySelectorAll("tr.clickable-row").forEach((row) => {
      row.addEventListener("click", () => {
        selectedSymbol = row.dataset.symbol;
        renderMarket(activeMarket);
      });
    });

    const selectedItem = watchlist.find((w) => w.symbol === selectedSymbol) || watchlist[0];
    renderStockChart(selectedItem, cur, stopRate);
  }

  // 6. 최근 매매 내역
  const trTbody = document.getElementById("trades-tbody");
  const trades = m.recent_trades || [];
  if (trades.length === 0) {
    trTbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#9ca3af;">최근 매매 내역이 없습니다.</td></tr>`;
  } else {
    trTbody.innerHTML = trades.map((t) => {
      const r = Number(t.pnl_pct || 0);
      return `
        <tr>
          <td>${t.time}</td>
          <td>${t.name || t.symbol}</td>
          <td><span class="badge ${t.side === "BUY" ? "badge-green" : "badge-red"}">${t.side}</span></td>
          <td>${t.qty}주</td>
          <td>${formatMoney(t.price, cur)}</td>
          <td class="${pnlClass(r)}">${t.side === "BUY" ? "-" : `${r > 0 ? "+" : ""}${r.toFixed(2)}%`}</td>
        </tr>`;
    }).join("");
  }
}

function renderStockChart(item, currency, stopRate) {
  const titleEl = document.getElementById("stock-chart-title");
  const metaEl = document.getElementById("stock-chart-meta");
  const canvas = document.getElementById("stockChart");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (stockChart) stockChart.destroy();

  if (!item || !item.chart || !item.chart.dates || item.chart.dates.length === 0) {
    titleEl.textContent = "📈 종목 주가 & 볼린저 밴드 (20일, ±2σ)";
    metaEl.textContent = "표시할 차트 데이터가 없습니다.";
    return;
  }

  const c = item.chart;
  const n = c.dates.length;
  const pivot = Number(item.pivot_price || 0);
  const stopPrice = Number(item.stop_loss_price || (pivot * stopRate));
  const hasOHLC = Array.isArray(c.open) && Array.isArray(c.high) && Array.isArray(c.low) && c.open.length === n;
  const isUSColor = document.body.classList.contains("us-color-mode");
  const candleUp = isUSColor ? "#10b981" : "#ef4444";
  const candleDown = isUSColor ? "#ef4444" : "#3b82f6";

  // Y축 고가·저가 잘림 방지 범위 계산
  let minY = Infinity, maxY = -Infinity;
  const checkArr = (arr) => {
    if (!Array.isArray(arr)) return;
    arr.forEach((v) => {
      if (v !== null && v !== undefined && Number.isFinite(Number(v))) {
        const num = Number(v);
        if (num < minY) minY = num;
        if (num > maxY) maxY = num;
      }
    });
  };
  checkArr(hasOHLC ? c.low : c.close);
  checkArr(hasOHLC ? c.high : c.close);
  checkArr(c.bb_lower);
  checkArr(c.bb_upper);
  if (pivot > 0) { if (pivot > maxY) maxY = pivot; if (pivot < minY) minY = pivot; }
  if (stopPrice > 0) { if (stopPrice < minY) minY = stopPrice; }
  const padY = Number.isFinite(maxY - minY) ? (maxY - minY) * 0.04 : 0;

  // Chart.js 일봉 캔들스틱 커스텀 플러그인
  const candlestickPlugin = {
    id: "candlestickPlugin",
    afterDatasetsDraw(chart) {
      if (!hasOHLC) return;
      const { ctx: g, scales: { x, y }, chartArea } = chart;
      if (!x || !y) return;
      g.save();
      g.beginPath();
      g.rect(chartArea.left, chartArea.top, chartArea.right - chartArea.left, chartArea.bottom - chartArea.top);
      g.clip();

      const step = n > 1 ? Math.abs(x.getPixelForValue(1) - x.getPixelForValue(0)) : 8;
      const bodyW = Math.max(2.5, Math.min(9, step * 0.65));

      for (let i = 0; i < n; i++) {
        const o = c.open[i], h = c.high[i], l = c.low[i], cl = c.close[i];
        if (o == null || h == null || l == null || cl == null) continue;
        const cx = x.getPixelForValue(i);
        const yO = y.getPixelForValue(o);
        const yH = y.getPixelForValue(h);
        const yL = y.getPixelForValue(l);
        const yC = y.getPixelForValue(cl);
        const col = cl >= o ? candleUp : candleDown;

        // 심지 (고가 ~ 저가)
        g.strokeStyle = col;
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(cx, yH);
        g.lineTo(cx, yL);
        g.stroke();

        // 몸통 (시가 ~ 종가)
        const top = Math.min(yO, yC);
        const height = Math.max(1.5, Math.abs(yC - yO));
        g.fillStyle = col;
        g.fillRect(cx - bodyW / 2, top, bodyW, height);
      }
      g.restore();
    },
  };

  titleEl.textContent = `🕯️ ${item.name || item.symbol} (${item.symbol}) 일봉 캔들 & 볼린저 밴드 (20, 2)`;
  metaEl.textContent = `현재가 ${formatMoney(item.current_price, currency)} · 피벗 ${formatMoney(pivot, currency)} · 손절 ${formatMoney(stopPrice, currency)} · RS ${item.rs_rating}`;

  stockChart = new Chart(ctx, {
    type: "line",
    plugins: [candlestickPlugin],
    data: {
      labels: c.dates,
      datasets: [
        {
          label: "볼린저 상단 (+2σ)",
          data: c.bb_upper,
          borderColor: "rgba(96, 165, 250, 0.5)",
          borderWidth: 1,
          pointRadius: 0,
          fill: false,
        },
        {
          label: "볼린저 하단 (-2σ)",
          data: c.bb_lower,
          borderColor: "rgba(96, 165, 250, 0.5)",
          backgroundColor: "rgba(96, 165, 250, 0.08)",
          borderWidth: 1,
          pointRadius: 0,
          fill: "-1",
        },
        {
          label: "볼린저 중심선 (20일)",
          data: c.bb_mid,
          borderColor: "rgba(251, 191, 36, 0.75)",
          borderWidth: 1.2,
          borderDash: [4, 4],
          pointRadius: 0,
          fill: false,
        },
        {
          label: "50일 이동평균선",
          data: c.ma50,
          borderColor: "#a78bfa",
          borderWidth: 1.6,
          pointRadius: 0,
          fill: false,
        },
        {
          label: hasOHLC ? "일봉 캔들 (종가)" : "종가",
          data: c.close,
          borderColor: hasOHLC ? "rgba(0,0,0,0)" : "#f8fafc",
          backgroundColor: candleUp,
          borderWidth: hasOHLC ? 0 : 2.2,
          pointRadius: 0,
          tension: 0.1,
          fill: false,
        },
        {
          label: "피벗가 (돌파선)",
          data: Array(n).fill(pivot),
          borderColor: "#34d399",
          borderWidth: 1.3,
          borderDash: [6, 4],
          pointRadius: 0,
          fill: false,
        },
        {
          label: "손절가 (-7%)",
          data: Array(n).fill(stopPrice),
          borderColor: "#f87171",
          borderWidth: 1.3,
          borderDash: [6, 4],
          pointRadius: 0,
          fill: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: {
          labels: { color: "#d1d5db", boxWidth: 14, font: { size: 11 } },
        },
        tooltip: {
          callbacks: {
            beforeBody(items) {
              if (!hasOHLC || !items.length) return [];
              const idx = items[0].dataIndex;
              const o = c.open[idx], h = c.high[idx], l = c.low[idx], cl = c.close[idx];
              if (o == null || h == null || l == null || cl == null) return [];
              const chg = o > 0 ? ((cl - o) / o * 100).toFixed(2) : "0.00";
              return [
                `시가: ${formatMoney(o, currency)} | 고가: ${formatMoney(h, currency)}`,
                `저가: ${formatMoney(l, currency)} | 종가: ${formatMoney(cl, currency)} (${cl >= o ? "+" : ""}${chg}%)`,
              ];
            },
          },
        },
      },
      scales: {
        x: {
          ticks: { color: "#9ca3af", maxTicksLimit: 8 },
          grid: { color: "#1f2937" },
        },
        y: {
          suggestedMin: Number.isFinite(minY) ? minY - padY : undefined,
          suggestedMax: Number.isFinite(maxY) ? maxY + padY : undefined,
          ticks: { color: "#9ca3af" },
          grid: { color: "#1f2937" },
        },
      },
    },
  });

  // 하단 거래량 막대그래프 + 50일 평균 거래량선
  const volCanvas = document.getElementById("volumeChart");
  if (!volCanvas) return;
  const vCtx = volCanvas.getContext("2d");
  if (volumeChart) volumeChart.destroy();

  const upCol = isUSColor ? "rgba(16, 185, 129, 0.72)" : "rgba(239, 68, 68, 0.72)";
  const downCol = isUSColor ? "rgba(239, 68, 68, 0.65)" : "rgba(59, 130, 246, 0.65)";
  const barColors = (c.up_day || []).map((isUp) => (isUp ? upCol : downCol));

  volumeChart = new Chart(vCtx, {
    data: {
      labels: c.dates,
      datasets: [
        {
          type: "bar",
          label: "일별 거래량",
          data: c.volume || [],
          backgroundColor: barColors,
          borderRadius: 2,
          order: 2,
        },
        {
          type: "line",
          label: "50일 평균 거래량",
          data: c.vol_ma50 || [],
          borderColor: "#fbbf24",
          borderWidth: 1.6,
          pointRadius: 0,
          tension: 0.1,
          order: 1,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: {
          labels: { color: "#d1d5db", boxWidth: 12, font: { size: 11 } },
        },
      },
      scales: {
        x: {
          ticks: { color: "#9ca3af", maxTicksLimit: 8 },
          grid: { display: false },
        },
        y: {
          ticks: {
            color: "#9ca3af",
            maxTicksLimit: 3,
            callback: (v) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1_000 ? `${Math.round(v / 1_000)}K` : v),
          },
          grid: { color: "#1f2937" },
        },
      },
    },
  });
}

function renderEquityChart(history, currency) {
  const ctx = document.getElementById("equityChart").getContext("2d");
  if (equityChart) equityChart.destroy();

  const labels = history.map((h) => h.date);
  const values = history.map((h) => h.equity);

  equityChart = new Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [{
        label: `총 평가자산 (${currency})`,
        data: values,
        borderColor: "#60a5fa",
        backgroundColor: "rgba(96, 165, 250, 0.15)",
        fill: true,
        tension: 0.25,
        pointRadius: 3,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: "#9ca3af" }, grid: { color: "#1f2937" } },
        y: { ticks: { color: "#9ca3af" }, grid: { color: "#1f2937" } },
      },
    },
  });
}

async function fetchLatestData() {
  try {
    const res = await fetch(`data/dashboard_data.json?t=${Date.now()}`, { cache: "no-store" });
    if (res.ok) {
      dashboardData = await res.json();
      renderMarket(activeMarket);
      return true;
    }
  } catch (e) {
    // file:// 로컬 실행 시 dashboard_data.js 폴백 사용
  }
  return false;
}

async function initDashboard() {
  const ok = await fetchLatestData();
  if (!ok && !dashboardData && window.ONEIL_DASHBOARD_DATA) {
    dashboardData = window.ONEIL_DASHBOARD_DATA;
    renderMarket(activeMarket);
  }

  // localhost 실시간 서버 모드일 때 60초마다 자동 새로고침 + 카운트다운 표시
  const isLocalServer = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  if (isLocalServer) {
    let remain = 60;
    const updEl = document.getElementById("updated-at");
    setInterval(async () => {
      remain -= 1;
      if (remain <= 0) {
        remain = 60;
        await fetchLatestData();
      }
      if (updEl && dashboardData) {
        updEl.textContent = `🔴 LIVE 60초 자동갱신 (${remain}초 후) · 최근: ${dashboardData.updated_at || "-"}`;
      }
    }, 1000);
  }
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeMarket = btn.dataset.market;
    renderMarket(activeMarket);
  });
});

document.getElementById("color-toggle").addEventListener("click", (e) => {
  const body = document.body;
  if (body.classList.contains("kr-color-mode")) {
    body.classList.remove("kr-color-mode");
    body.classList.add("us-color-mode");
    e.target.textContent = "🎨 미국식 색상 (▲초록/▼빨강)";
  } else {
    body.classList.remove("us-color-mode");
    body.classList.add("kr-color-mode");
    e.target.textContent = "🎨 한국식 색상 (▲빨강/▼파랑)";
  }
});

const privacyBtn = document.getElementById("privacy-toggle");
if (privacyBtn) {
  const syncPrivacyLabel = () => {
    privacyBtn.textContent = privacyMode ? "🔒 금액 숨김 ON" : "👁️ 금액 표시";
  };
  syncPrivacyLabel();
  privacyBtn.addEventListener("click", () => {
    privacyMode = !privacyMode;
    localStorage.setItem("oneil_privacy_mode", String(privacyMode));
    syncPrivacyLabel();
    renderMarket(activeMarket);
  });
}

initDashboard();
