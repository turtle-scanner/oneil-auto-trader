let dashboardData = null;
let activeMarket = "kr";
let equityChart = null;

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

  document.getElementById("kpi-equity").textContent = formatMoney(m.total_equity, cur);
  const pnlEl = document.getElementById("kpi-pnl");
  pnlEl.textContent = formatSignedMoney(m.total_pnl, cur);
  pnlEl.className = pnlClass(pct);
  document.getElementById("kpi-cash").textContent = formatMoney(m.available_cash, cur);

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
          <td>${h.quantity}주</td>
          <td>${formatMoney(h.avg_price, cur)}</td>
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
    wlTbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#9ca3af;">스크리닝된 관심종목이 없습니다.</td></tr>`;
  } else {
    wlTbody.innerHTML = watchlist.map((w) => {
      const baseRef = Number(w.pivot_price || w.current_price || 0);
      const stopPrice = Number(w.stop_loss_price || (baseRef * stopRate));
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
      <tr>
        <td><strong>${w.name || w.symbol}</strong> <span style="color:#9ca3af;">(${w.symbol})</span></td>
        <td><strong>${w.rs_rating}</strong></td>
        <td>${formatMoney(w.current_price, cur)}</td>
        <td>${formatMoney(w.pivot_price, cur)}</td>
        <td style="color:#f87171;font-weight:700;">${formatMoney(stopPrice, cur)}</td>
        <td>${Number(w.volume_ratio || 0).toFixed(2)}x</td>
        <td>${statusBadge}</td>
      </tr>`;
    }).join("");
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

async function initDashboard() {
  try {
    const res = await fetch(`data/dashboard_data.json?t=${Date.now()}`);
    if (res.ok) {
      dashboardData = await res.json();
    }
  } catch (e) {
    // file:// 로컬 실행 시 dashboard_data.js 폴백 사용
  }
  if (!dashboardData && window.ONEIL_DASHBOARD_DATA) {
    dashboardData = window.ONEIL_DASHBOARD_DATA;
  }
  renderMarket(activeMarket);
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

initDashboard();
