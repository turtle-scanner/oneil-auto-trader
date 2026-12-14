let dashboardData = null;
let activeMarket = "kr";
let equityChart = null;
let stockChart = null;
let volumeChart = null;
let selectedSymbol = null;
let customOrderItem = null; // 🔍 직접 검색/입력한 종목 (관심종목 외 매수·매도용)
let privacyMode = localStorage.getItem("oneil_privacy_mode") === "true";
let patternOverlayEnabled = localStorage.getItem("oneil_pattern_overlay") !== "false";
let logScaleEnabled = localStorage.getItem("oneil_log_scale") !== "false";
let targetLineEnabled = localStorage.getItem("oneil_target_line") !== "false";
let chartTimeframe = localStorage.getItem("oneil_chart_tf") === "W" ? "W" : "D"; // "D"=일봉, "W"=주봉

// === 윌리엄 오닐 차트 패턴 범례 & 관심종목 패턴 태그 ===
const PATTERN_ICON = { cup_handle: "☕", double_bottom: "Ⓦ", flat_base: "▭", high_tight_flag: "🚩", vcp: "💎" };
const PATTERN_SHORT = { cup_handle: "컵&핸들", double_bottom: "이중바닥", flat_base: "평평한베이스", high_tight_flag: "깃발형", vcp: "VCP축소" };
const PATTERN_TIP = {
  cup_handle: "7~65주 U자 컵(조정 12~33%) + 오른쪽 짧은 손잡이(3~15% 눌림). 손잡이 고점 돌파가 매수 타점",
  double_bottom: "W자 두 바닥(±6% 이내) + 중간 고점. 중간 고점 돌파가 매수 타점",
  flat_base: "5주 이상, 조정 깊이 15% 이내로 옆으로 눕는 베이스. 박스 상단 돌파가 매수 타점",
  high_tight_flag: "8주 내 +90% 이상 급등 후 3~5주 얕은 조정(25% 이내). 깃발 상단 돌파가 매수 타점",
  vcp: "마크 미너비니 VCP(변동성 축소 패턴): 조정폭이 1파→2파→3파로 점점 줄고 거래량이 말라가는 돌파 임박 패턴",
};

function patternDetailText(p, currency) {
  const pv = formatMoney(p.pivot, currency);
  if (p.type === "cup_handle") return `깊이 ${p.depth_pct}% · ${p.weeks}주 · ${p.has_handle ? "손잡이 형성" : "손잡이 대기"} · 피벗 ${pv}`;
  if (p.type === "double_bottom") return `깊이 ${p.depth_pct}% · 중간고점 피벗 ${pv}`;
  if (p.type === "flat_base") return `깊이 ${p.depth_pct}% · ${p.weeks}주 · 박스상단 피벗 ${pv}`;
  if (p.type === "high_tight_flag") return `급등 +${p.rise_pct}% · 깃발 조정 ${p.depth_pct}% · 피벗 ${pv}`;
  if (p.type === "vcp") return `변동폭 축소 ${p.waves.map((w) => `-${w.depth}%`).join(" → ")} · 거래량 감소 · 피벗 ${pv}`;
  return `피벗 ${pv}`;
}

function updatePatternLegend(patterns, currency) {
  const el = document.getElementById("pattern-legend");
  if (!el) return;
  if (!patterns || patterns.length === 0) {
    el.innerHTML = `<span class="pat-none">📐 감지된 오닐 패턴 없음 (컵&핸들 · 이중바닥 · 평평한 베이스 · 깃발형 기준 미충족)</span>`;
    return;
  }
  el.innerHTML = patterns.map((p) =>
    `<span class="pat-item" title="${PATTERN_TIP[p.type] || ""}">` +
    `<span class="pat-chip" style="border-color:${p.color};color:${p.color};">${PATTERN_ICON[p.type] || "📐"} ${p.label}</span>` +
    `<span class="pat-detail">${patternDetailText(p, currency)}</span></span>`
  ).join("");
}

function patternTagsHtml(w) {
  const pats = (w.chart && w.chart.patterns) || [];
  return pats.map((p) =>
    `<span class="pat-tag" style="border-color:${p.color};color:${p.color};" title="${PATTERN_TIP[p.type] || ""}">${PATTERN_ICON[p.type] || ""} ${PATTERN_SHORT[p.type] || p.label}</span>`
  ).join("");
}

function earningsBadgeHtml(w) {
  const d = w.earnings_days_left;
  if (d === null || d === undefined || d < 0 || d > 14) return "";
  const label = d === 0 ? "⚠️ 오늘 실적" : (d <= 7 ? `⚠️ 실적 D-${d}` : `📅 실적 D-${d}`);
  const color = d <= 7 ? "#f87171" : "#fbbf24";
  const tip = `실적 발표 예정일: ${w.earnings_date || ""} (오닐 원칙: 수익 쿠션 없이 실적 발표 직전 매수 주의)`;
  return `<span class="pat-tag" style="border-color:${color};color:${color};" title="${tip}">${label}</span>`;
}

// === 1,000만원(국내) / $10,000(미국) 모의투자 시뮬레이터 & 세금 엔진 ===
const SIM_STORE_KEY = "oneil_sim_portfolio_v2";
const SIM_CONFIG = {
  kr: {
    initialCash: 10000000,
    buyFeeRate: 0.00015,      // 국내 매수 수수료 0.015%
    sellFeeRate: 0.00015,     // 국내 매도 수수료 0.015%
    sellTaxRate: 0.0015,      // 국내 증권거래세 0.15% (농특세 포함)
    capGainsRate: 0.0,        // 국내 소액주주 양도세 비과세
    capGainsExempt: 0,
    taxBadge: "국내 수수료 0.015% · 매도 증권거래세 0.15%",
    resetLabel: "🔄 1,000만원 초기화",
  },
  us: {
    initialCash: 10000,
    buyFeeRate: 0.001,        // 미국 매수 수수료 0.10%
    sellFeeRate: 0.001,       // 미국 매도 수수료 0.10%
    sellTaxRate: 0.0,         // 미국 매도 거래세 없음 (SEC Fee 극소)
    capGainsRate: 0.22,       // 해외주식 양도소득세 22% (지방세 포함)
    capGainsExempt: 1800,     // 연간 250만원(약 $1,800) 기본공제
    taxBadge: "미국 수수료 0.10% · 양도세 22% ($1,800 공제 초과분)",
    resetLabel: "🔄 $10,000 초기화",
  },
};

function defaultSimMarket(key) {
  const cfg = SIM_CONFIG[key];
  const today = new Date().toISOString().slice(0, 10);
  return {
    cash: cfg.initialCash,
    holdings: {}, // { symbol: { symbol, name, quantity, avg_price, last_price } }
    trades: [],   // [{ time, symbol, name, side, qty, price, fee_tax, pnl_pct }]
    realizedPnl: 0,
    totalFeeTax: 0,
    equityHistory: [{ date: today, equity: cfg.initialCash }],
  };
}

function seedInitialPortfolio() {
  const kr = defaultSimMarket("kr");
  const us = defaultSimMarket("us");
  const tStr = "12. 05. 09:33";

  // 🇰🇷 코스맥스 1주 (330,500원), SK 1주 (554,000원) 모의 매수 반영
  const krSeeds = [
    { symbol: "192820", name: "코스맥스", price: 330500, qty: 1 },
    { symbol: "034730", name: "SK", price: 554000, qty: 1 },
  ];
  krSeeds.forEach((s) => {
    const gross = s.price * s.qty;
    const fee = gross * SIM_CONFIG.kr.buyFeeRate;
    kr.cash -= gross + fee;
    kr.totalFeeTax += fee;
    kr.holdings[s.symbol] = { symbol: s.symbol, name: s.name, quantity: s.qty, avg_price: s.price, last_price: s.price };
    kr.trades.unshift({ time: tStr, symbol: s.symbol, name: s.name, side: "BUY", qty: s.qty, price: s.price, fee_tax: fee, pnl_pct: 0 });
  });

  // 🇺🇸 KNSA 1주 ($108.90), SN 1주 ($262.71) 모의 매수 반영
  const usSeeds = [
    { symbol: "KNSA", name: "Kiniksa Pharma", price: 108.90, qty: 1 },
    { symbol: "SN", name: "SharkNinja", price: 262.71, qty: 1 },
  ];
  usSeeds.forEach((s) => {
    const gross = s.price * s.qty;
    const fee = gross * SIM_CONFIG.us.buyFeeRate;
    us.cash -= gross + fee;
    us.totalFeeTax += fee;
    us.holdings[s.symbol] = { symbol: s.symbol, name: s.name, quantity: s.qty, avg_price: s.price, last_price: s.price };
    us.trades.unshift({ time: tStr, symbol: s.symbol, name: s.name, side: "BUY", qty: s.qty, price: s.price, fee_tax: fee, pnl_pct: 0 });
  });

  return { kr, us };
}

// === 회원 인증 (운영자 cntfed + 50명 개별/회원가입 · SHA-256 해시 · 독립 모의계좌) ===
const AUTH_SESSION_KEY = "oneil_auth_session_v1";
const AUTH_CUSTOM_USERS_KEY = "oneil_registered_users_v1";
const AUTH_MAX_SIGNUPS = 50;
let currentUser = null; // { id, name }

// === Firebase Firestore 무료 클라우드 동기화 (kice-study-29a5c · 서울 리전) ===
const FIREBASE_CFG = {
  apiKey: "AIzaSyBsYj1m_y9IYpo42urauouSqDx38xv6XNE",
  authDomain: "kice-study-29a5c.firebaseapp.com",
  projectId: "kice-study-29a5c",
  storageBucket: "kice-study-29a5c.firebasestorage.app",
  messagingSenderId: "565045000792",
  appId: "1:565045000792:web:840cde0297b7b6bc59a82d",
};
let fbDb = null;
let cloudUsersMap = {};
let cloudPortfolioLoaded = false; // 클라우드 불러오기 완료 전 구버전 localStorage 덮어쓰기 방지

function initFirebaseCloud() {
  try {
    if (window.firebase && !fbDb) {
      if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CFG);
      fbDb = firebase.firestore();
    }
  } catch (e) {
    fbDb = null;
  }
}

async function syncCloudUsers() {
  initFirebaseCloud();
  if (!fbDb) return;
  try {
    const snap = await fbDb.collection("oneil_users").get();
    const next = {};
    snap.forEach((doc) => {
      const d = doc.data();
      if (d && d.hash) next[doc.id] = { hash: d.hash, name: d.name || doc.id };
    });
    cloudUsersMap = next;
    updateMemberCountUI();
  } catch (e) {}
}

function updateMemberCountUI() {
  const total = Object.keys(getAllUsersMap()).length;
  const mcEl = document.getElementById("member-count-badge");
  if (mcEl) mcEl.textContent = `👥 회원 ${total}명`;
  const quotaEl = document.getElementById("signup-quota");
  if (quotaEl) {
    const customCnt = Object.keys({ ...loadCustomUsers(), ...cloudUsersMap }).length;
    quotaEl.textContent = `클라우드 가입 현황: ${customCnt} / ${AUTH_MAX_SIGNUPS}명 (어느 기기에서도 자동 동기화)`;
  }
}

async function savePortfolioToCloud(force = false) {
  initFirebaseCloud();
  if (!fbDb || !currentUser || !currentUser.id) return;
  if (!cloudPortfolioLoaded && !force) return;
  try {
    const krSum = computeSimSummary("kr");
    const usSum = computeSimSummary("us");
    const krPct = Math.round(krSum.totalPnlPct * 100) / 100;
    const usPct = Math.round(usSum.totalPnlPct * 100) / 100;
    const avgPct = Math.round(((krPct + usPct) / 2) * 100) / 100;
    const kstParts = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Seoul",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false,
    }).format(new Date());
    await fbDb.collection("oneil_portfolios").doc(currentUser.id).set({
      id: currentUser.id,
      name: currentUser.name || currentUser.id,
      kr_equity: Math.round(krSum.totalEquity),
      us_equity: Math.round(usSum.totalEquity * 100) / 100,
      kr_pnl_pct: krPct,
      us_pnl_pct: usPct,
      avg_pnl_pct: avgPct,
      state: simState,
      updated_at: `${kstParts} KST`,
    });
    const sb = document.getElementById("cloud-sync-badge");
    if (sb) sb.textContent = "☁️ 클라우드 동기화 완료";
  } catch (e) {}
}

async function loadPortfolioFromCloud(uid) {
  initFirebaseCloud();
  if (!fbDb || !uid) return false;
  try {
    const doc = await fbDb.collection("oneil_portfolios").doc(uid).get();
    cloudPortfolioLoaded = true;
    if (doc.exists) {
      const d = doc.data();
      if (d && d.state && d.state.kr && d.state.us) {
        simState = d.state;
        try { localStorage.setItem(getSimStoreKey(), JSON.stringify(simState)); } catch (e) {}
        return true;
      }
    } else {
      // 클라우드에 아직 없으면 현재 로컬 계좌를 즉시 클라우드에 초기 업로드
      await savePortfolioToCloud(true);
    }
  } catch (e) {
    cloudPortfolioLoaded = true;
  }
  return false;
}

async function renderLeaderboard() {
  const tbody = document.getElementById("leaderboard-tbody");
  const sb = document.getElementById("cloud-sync-badge");
  if (!tbody) return;
  initFirebaseCloud();
  if (!fbDb) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#9ca3af;">오프라인 모드 (클라우드 연결 불가)</td></tr>`;
    return;
  }
  try {
    const snap = await fbDb.collection("oneil_portfolios").orderBy("avg_pnl_pct", "desc").limit(50).get();
    if (sb) sb.textContent = `☁️ 클라우드 실시간 연동 (${snap.size}명 참여)`;
    if (snap.empty) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#9ca3af;">아직 클라우드에 등록된 모의매매 기록이 없습니다. 첫 매매를 시작해 보세요!</td></tr>`;
      return;
    }
    const rows = [];
    let rank = 1;
    snap.forEach((doc) => {
      const d = doc.data();
      const isMe = currentUser && currentUser.id === d.id;
      const medal = rank === 1 ? "🥇 1위" : rank === 2 ? "🥈 2위" : rank === 3 ? "🥉 3위" : `${rank}위`;
      const fmtP = (v) => {
        const n = Number(v || 0);
        return `<span class="${pnlClass(n)}" style="font-weight:800;">${n > 0 ? "+" : ""}${n.toFixed(2)}%</span>`;
      };
      const krEq = d.kr_equity != null ? Number(d.kr_equity) : Math.round(10000000 * (1 + Number(d.kr_pnl_pct || 0) / 100));
      const usEq = d.us_equity != null ? Number(d.us_equity) : Math.round(10000 * (1 + Number(d.us_pnl_pct || 0) / 100) * 100) / 100;
      const dispName = d.name && !String(d.name).includes(d.id) ? `${d.name} <span style="color:#9ca3af;">(${d.id})</span>` : `${d.name || d.id}`;
      const rawUpd = String(d.updated_at || "");
      let dispUpd = rawUpd || "-";
      if (rawUpd && !rawUpd.includes("KST") && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(rawUpd)) {
        try {
          const dt = new Date(rawUpd.replace(" ", "T") + ":00Z");
          dispUpd = `${new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(dt)} KST`;
        } catch (e) {}
      }
      rows.push(`
        <tr style="${isMe ? "background:rgba(56,189,248,0.14);" : ""}">
          <td><strong>${medal}</strong></td>
          <td><strong>${dispName}</strong>${isMe ? ` <span class="badge badge-paper" style="font-size:10px;">나</span>` : ""}</td>
          <td><strong>${formatAccountMoney(krEq, "KRW")}</strong></td>
          <td><strong>${formatAccountMoney(usEq, "USD")}</strong></td>
          <td>${fmtP(d.kr_pnl_pct)}</td>
          <td>${fmtP(d.us_pnl_pct)}</td>
          <td>${fmtP(d.avg_pnl_pct)}</td>
          <td style="color:#94a3b8;font-size:11.5px;white-space:nowrap;">${dispUpd}</td>
        </tr>`);
      rank += 1;
    });
    tbody.innerHTML = rows.join("");
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#9ca3af;">리더보드를 불러오는 중 오류가 발생했습니다.</td></tr>`;
  }
}

function sha256Hex(ascii) {
  const bytes = new TextEncoder().encode(ascii);
  const K = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
  ];
  const H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const bitLen = bytes.length * 8;
  const padLen = ((bytes.length + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(padLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(padLen - 4, bitLen >>> 0, false);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < padLen; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return H.map((v) => v.toString(16).padStart(8, "0")).join("");
}

function getAuthSalt() {
  return window.ONEIL_AUTH_SALT || "oneil_canslim_2027_";
}

function loadCustomUsers() {
  try { return JSON.parse(localStorage.getItem(AUTH_CUSTOM_USERS_KEY) || "{}"); } catch (e) { return {}; }
}

function saveCustomUsers(map) {
  try { localStorage.setItem(AUTH_CUSTOM_USERS_KEY, JSON.stringify(map)); } catch (e) {}
}

function getAllUsersMap() {
  return { ...(window.ONEIL_AUTH_USERS || {}), ...loadCustomUsers(), ...cloudUsersMap };
}

function getSimStoreKey() {
  if (!currentUser || currentUser.id === "cntfed") return SIM_STORE_KEY;
  return `${SIM_STORE_KEY}_${currentUser.id}`;
}

function loadSimState() {
  const key = getSimStoreKey();
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "null");
    if (raw && raw.kr && raw.us) return raw;
  } catch (e) {}
  const fresh = (!currentUser || currentUser.id === "cntfed")
    ? seedInitialPortfolio()
    : { kr: defaultSimMarket("kr"), us: defaultSimMarket("us") };
  try { localStorage.setItem(key, JSON.stringify(fresh)); } catch (e) {}
  return fresh;
}

// === 매일 바뀌는 윌리엄 오닐 핵심 격언 31선 ===
const ONEIL_QUOTES = [
  "주식시장의 절대 법칙: 매수가 대비 7~8% 하락하면 예외 없이, 이유 불문하고 손절하라.",
  "대부분의 투자자는 오를 땐 조금 먹고 팔고, 내릴 땐 본전 생각에 버티다 크게 잃는다. 정반대로 하라.",
  "시장 방향(M)을 거스르지 마라. 주가 움직임의 75%는 전체 시장 추세를 따른다.",
  "분배일(Distribution Day)이 4~5주 내 5일 이상 쌓이면 큰손이 탈출 중이다. 매수를 멈추고 현금을 쥐어라.",
  "조정장에서 가장 먼저 바닥을 다지고 추세전환일(FTD)에 신고가를 뚫는 종목이 진짜 대장주다.",
  "싸 보인다고 떨어지는 주식을 사지 마라. 비싸 보여도 더 높게 올라가는 신고가 주도주를 사라.",
  "피벗 돌파 후 1~3주 만에 +20% 이상 폭등한 주식은 팔지 말고 최소 8주간 보유하라 (8주 보유 규칙).",
  "절대 손실 중인 주식에 물타기하지 마라. 수익이 나고 있는 주식에만 +2~3% 구간에서 비중을 줄여 불타기하라.",
  "피벗 포인트에서 +5% 이상 멀어진 주식은 추격 매수하지 마라. 조급함이 손절을 부른다.",
  "주식을 사고 나서 손절하는 것은 실패가 아니다. 집 화재보험료를 내는 것과 같다.",
  "50일 이동평균선은 기관 투자자의 생명선이다. 거래량이 터지며 50일선이 깨지면 미련 없이 나와라.",
  "실적 없는 스토리(테마)에 속지 마라. 최근 분기 EPS +25% 이상 성장이 없는 주식은 쳐다보지 마라.",
  "상대강도(RS) 80 미만인 약한 주식에 시간을 낭비하지 마라. 시장을 이기는 상위 10%만 매매하라.",
  "개별 종목 수익의 절반은 그 종목이 속한 주도 업종(섹터)의 힘에서 나온다.",
  "거래량은 거짓말을 하지 않는다. 피벗 돌파 시 평소보다 최소 50% 이상 거래량이 터져야 진짜다.",
  "폭락 후 고점 대비 50% 이상 무너진 옛날 대장주에 집착하지 마라. 새 상승장에는 새 주도주가 뜬다.",
  "주식시장에서 가장 비싼 네 단어는 '이번엔 다를 거야'이다. 역사는 100년 넘게 똑같이 반복된다.",
  "계좌가 반토막(-50%) 나면 본전을 찾는 데 +100%가 필요하다. 작은 손실일 때 자르는 것이 유일한 해답이다.",
  "뉴스나 남의 의견이 아니라 차트와 거래량이 말해주는 사실(Fact)만 믿어라.",
  "약세장에서는 현금을 쥐고 아무것도 하지 않는 것이 최고의 투자이자 가장 큰 수익이다.",
  "강세장 초입의 1~2기 베이스 돌파가 가장 안전하다. 누구나 다 아는 3~4기 후기 베이스는 조심하라.",
  "하루아침에 부자가 되려 빚투(신용·대출)를 쓰면, -7% 손절 규율이 무너져 시장에서 퇴출된다.",
  "10번 매매해서 4번만 크게 맞추고 6번을 -7%로 작게 자르면, 당신은 전설적인 수익을 낼 수 있다.",
  "승리하는 투자자는 희망과 두려움이 아니라 미리 정해둔 숫자와 규칙으로 움직인다.",
  "주가가 횡보하는데 거래량만 폭증하고 윗꼬리가 길다면(스톨링), 큰손이 몰래 팔고 있는 신호다.",
  "수익을 내는 비결은 모든 종목을 맞추는 것이 아니라, 틀렸을 때 아주 적게 잃는 것이다.",
  "시장에 FTD(추세전환일)가 뜨기 전까지는 바닥을 예측해 미리 뛰어들지 마라.",
  "ROE 17% 이상으로 돈을 효율적으로 버는 우량 성장주만이 기관의 지속적인 매수를 끌어낸다.",
  "장중 호가창에 휘둘리지 마라. 진짜 중요한 것은 장 마감 종가와 주봉 추세다.",
  "완벽한 매매는 없다. 규율을 지킨 손절은 잘한 매매이고, 규율을 어긴 수익은 위험한 습관이다.",
  "오늘의 손실을 복기하고 기록하는 투자자만이 다음 대세 상승장의 주인이 된다."
];

let currentQuoteIdx = (Math.floor(Date.now() / 86400000)) % ONEIL_QUOTES.length;
function renderDailyQuote() {
  const el = document.getElementById("oneil-quote-text");
  if (el) el.textContent = `"${ONEIL_QUOTES[currentQuoteIdx]}"`;
}

let simState = loadSimState();
let autoBotEnabled = localStorage.getItem("oneil_auto_bot") !== "false"; // 🤖 오닐 자동매매 봇 (기본 ON)
let autoStopLossEnabled = localStorage.getItem("oneil_auto_sl") !== "false";
let cashReserveLockEnabled = localStorage.getItem("oneil_cash_lock_30") !== "false";
const CASH_RESERVE_RATIO = 0.30; // 총 평가자산의 30%는 하락장 후 FTD 기회용 비상 현금으로 보호

function getSpendableCash(marketKey) {
  const sim = computeSimSummary(marketKey);
  if (!cashReserveLockEnabled) return Math.max(0, sim.cash);
  const reserve = sim.totalEquity * CASH_RESERVE_RATIO;
  return Math.max(0, sim.cash - reserve);
}

// === 🔊 매수 · 매도 체결 효과음 (Web Audio API · PC/스마트폰 무료 내장) ===
function playTradeSound(kind) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes =
      kind === "BUY" ? [523.25, 659.25, 783.99] :          // 경쾌한 상승 체결음 (도-미-솔)
      kind === "SELL_WIN" ? [659.25, 783.99, 1046.5] :     // 밝은 익절음 (미-솔-높은도)
      kind === "SELL_LOSS" ? [440.0, 329.63] :             // 차분한 손절 알림음 (라-미)
      [587.33, 493.88];                                     // 일반 매도 체결음 (레-시)
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === "SELL_LOSS" ? "triangle" : "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.085);
      gain.gain.setValueAtTime(0.001, now + idx * 0.085);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.085 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.085 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.085);
      osc.stop(now + idx * 0.085 + 0.24);
    });
  } catch (e) {}
}

// === 🕒 실제 주식시장 운영시간 & 주말·공휴일 매매 제한 ===
const KR_HOLIDAYS = new Set([
  "2026-01-01","2026-02-16","2026-02-17","2026-02-18","2026-03-02","2026-05-01","2026-05-05","2026-05-25",
  "2026-06-06","2026-08-17","2026-09-24","2026-09-25","2026-10-05","2026-10-09","2026-12-25","2026-12-31",
  "2027-01-01","2027-02-06","2027-02-07","2027-02-08","2027-02-09","2027-03-01","2027-05-05","2027-05-13",
  "2027-06-06","2027-08-16","2027-09-14","2027-09-15","2027-09-16","2027-10-04","2027-10-11","2027-12-25","2027-12-31",
]);
const US_HOLIDAYS = new Set([
  "2026-01-01","2026-01-19","2026-02-16","2026-04-03","2026-05-25","2026-06-19","2026-07-03","2026-09-07","2026-11-26","2026-12-25",
  "2027-01-01","2027-01-18","2027-02-15","2027-03-26","2027-05-31","2027-06-18","2027-07-05","2027-09-06","2027-11-25","2027-12-24",
]);

function getTimeInZone(timeZone) {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric", month: "2-digit", day: "2-digit",
    weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(now);
  const map = {};
  parts.forEach((p) => { map[p.type] = p.value; });
  const dateStr = `${map.year}-${map.month}-${map.day}`;
  const mins = Number(map.hour) * 60 + Number(map.minute);
  return { dateStr, weekday: map.weekday, mins };
}

function isMarketOpenNow(marketKey) {
  if (marketKey === "kr") {
    const t = getTimeInZone("Asia/Seoul");
    if (t.weekday === "Sat" || t.weekday === "Sun") {
      return { open: false, reason: "주말 휴장 (한국장 운영: 평일 08:00 ~ 20:00 KST)" };
    }
    if (KR_HOLIDAYS.has(t.dateStr)) {
      return { open: false, reason: `한국 증시 공휴일 휴장 (${t.dateStr})` };
    }
    if (t.mins < 8 * 60 || t.mins >= 20 * 60) {
      return { open: false, reason: "한국장 장 마감 (운영시간: 평일 08:00 ~ 20:00 KST)" };
    }
    return { open: true, reason: "한국장 개장 중" };
  }
  const t = getTimeInZone("America/New_York");
  if (t.weekday === "Sat" || t.weekday === "Sun") {
    return { open: false, reason: "주말 휴장 (미국 정규장: 평일 09:30 ~ 16:00 미 동부시간)" };
  }
  if (US_HOLIDAYS.has(t.dateStr)) {
    return { open: false, reason: `미국 증시 공휴일 휴장 (${t.dateStr})` };
  }
  if (t.mins < 9 * 60 + 30 || t.mins >= 16 * 60) {
    return { open: false, reason: "미국 정규장 장 마감 (한국시간 23:30 ~ 06:00 / 서머타임 22:30 ~ 05:00)" };
  }
  return { open: true, reason: "미국 정규장 개장 중" };
}

function saveSimState() {
  try { localStorage.setItem(getSimStoreKey(), JSON.stringify(simState)); } catch (e) {}
  savePortfolioToCloud().then(() => renderLeaderboard());
}

function getLatestMa50ForSymbol(marketKey, sym) {
  const wl = (dashboardData && dashboardData[marketKey] && dashboardData[marketKey].watchlist) || [];
  const found = wl.find((w) => w.symbol === sym);
  const ma50Arr = found && found.chart && found.chart.ma50;
  if (!Array.isArray(ma50Arr) || ma50Arr.length === 0) return null;
  for (let i = ma50Arr.length - 1; i >= 0; i--) {
    if (ma50Arr[i] !== null && ma50Arr[i] !== undefined) return Number(ma50Arr[i]);
  }
  return null;
}

function daysSince(isoDate) {
  if (!isoDate) return 0;
  const diff = Date.now() - new Date(isoDate).getTime();
  return Math.max(0, Math.floor(diff / 86400000));
}

function runAutoStopLoss(marketKey) {
  if (!autoStopLossEnabled || !dashboardData || !dashboardData[marketKey]) return;
  const st = simState[marketKey];
  const cfg = SIM_CONFIG[marketKey];
  const stopPct = -7.0;
  let triggered = false;

  Object.keys(st.holdings).forEach((sym) => {
    const h = st.holdings[sym];
    if (!h || h.quantity <= 0 || !h.avg_price) return;
    if (!h.buy_date) h.buy_date = new Date().toISOString().slice(0, 10);
    const curPrice = getLatestPriceForSymbol(marketKey, sym, 0);
    if (curPrice <= 0) return;
    const pnlPct = ((curPrice - h.avg_price) / h.avg_price) * 100;
    const heldDays = daysSince(h.buy_date);

    // 🚀 8주 보유 규칙 체크: 매수 후 21일(3주) 이내에 +20% 달성 시 56일(8주) 보유 보호 발동!
    if (pnlPct >= 20.0 && heldDays <= 21 && !h.hold_8w) {
      h.hold_8w = true;
      triggered = true;
    }
    const is8wProtected = Boolean(h.hold_8w && heldDays < 56);

    const recordSell = (sellQty, sideCode) => {
      const gross = curPrice * sellQty;
      const feeTax = gross * (cfg.sellFeeRate + cfg.sellTaxRate);
      const netProceeds = gross - feeTax;
      const costBasis = h.avg_price * sellQty;
      const netPnl = netProceeds - costBasis;
      const realPct = costBasis > 0 ? (netPnl / costBasis) * 100 : pnlPct;

      st.cash += netProceeds;
      st.totalFeeTax += feeTax;
      st.realizedPnl = (st.realizedPnl || 0) + netPnl;
      h.quantity -= sellQty;
      if (h.quantity <= 0) delete st.holdings[sym];

      const nowStr = new Date().toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
      st.trades.unshift({
        time: nowStr,
        symbol: sym,
        name: h.name || sym,
        side: sideCode,
        qty: sellQty,
        price: curPrice,
        fee_tax: feeTax,
        pnl_pct: realPct,
      });
      if (st.trades.length > 50) st.trades = st.trades.slice(0, 50);
      playTradeSound(sideCode === "AUTO_SL" ? "SELL_LOSS" : "SELL_WIN");
      triggered = true;
    };

    // 1) -7.0% 자동 손절
    if (pnlPct <= stopPct) {
      recordSell(h.quantity, "AUTO_SL");
    // 2) +20% 도달 시 자동 50% 분할 익절 (단, 8주 보유 규칙 발동 중이면 보호!)
    } else if (pnlPct >= 20.0 && !h.tp20_done && !is8wProtected) {
      const sellQty = h.quantity >= 2 ? Math.floor(h.quantity * 0.5) : h.quantity;
      h.tp20_done = true;
      recordSell(sellQty, "AUTO_TP");
    // 3) 50일선 이탈 자동 추세 청산 (+20% 익절 후 잔여 물량 또는 8주 보유 종료 후)
    } else if ((h.tp20_done || (h.hold_8w && heldDays >= 56)) && h.quantity > 0) {
      const ma50 = getLatestMa50ForSymbol(marketKey, sym);
      if (ma50 && curPrice < ma50) {
        recordSell(h.quantity, "AUTO_MA50");
      }
    }
  });

  if (triggered) {
    pushEquitySnapshot(marketKey);
    saveSimState();
  }
}

let krAllMapCache = null;
function getKrAllStocks() {
  const raw = window.ONEIL_KR_ALL_STOCKS;
  if (!Array.isArray(raw)) return [];
  if (!krAllMapCache) {
    krAllMapCache = raw.map((r) => ({
      symbol: String(r[0]),
      name: String(r[1]),
      current_price: Number(r[2] || 0),
      pivot_price: 0,
      stop_loss_price: Math.round(Number(r[2] || 0) * 0.93),
      rs_rating: "-",
      volume_ratio: 0,
      grade: String(r[3] || "KRX"),
    }));
  }
  return krAllMapCache;
}

function getFullMarketPool(marketKey) {
  const m = dashboardData && dashboardData[marketKey];
  const base = [...((m && m.watchlist) || []), ...((m && m.catalog) || [])];
  if (marketKey !== "kr") return base;
  const seen = new Set(base.map((x) => x.symbol));
  const extra = getKrAllStocks().filter((x) => !seen.has(x.symbol));
  return [...base, ...extra];
}

function getLatestPriceForSymbol(marketKey, sym, fallback) {
  const m = dashboardData && dashboardData[marketKey];
  const wl = (m && m.watchlist) || [];
  const foundWl = wl.find((w) => w.symbol === sym);
  if (foundWl && Number(foundWl.current_price || 0) > 0) return Number(foundWl.current_price);
  const cat = (m && m.catalog) || [];
  const foundCat = cat.find((w) => w.symbol === sym);
  if (foundCat && Number(foundCat.current_price || 0) > 0) return Number(foundCat.current_price);
  if (marketKey === "kr") {
    const foundKr = getKrAllStocks().find((w) => w.symbol === sym);
    if (foundKr && foundKr.current_price > 0) return foundKr.current_price;
  }
  return Number(fallback || 0);
}

function getActiveOrderItem(marketKey) {
  const m = dashboardData && dashboardData[marketKey];
  if (!m) return null;
  if (customOrderItem && customOrderItem.market === marketKey) return customOrderItem;
  const wl = m.watchlist || [];
  return wl.find((w) => w.symbol === selectedSymbol) || wl[0] || null;
}

function populateCatalogDatalist(marketKey) {
  const box = document.getElementById("sim-search-suggest");
  if (box) box.style.display = "none";
}

function renderSearchSuggestions(query) {
  const box = document.getElementById("sim-search-suggest");
  if (!box) return;
  const q = String(query || "").trim().toLowerCase();
  if (!q) {
    box.style.display = "none";
    box.innerHTML = "";
    return;
  }
  const pool = getFullMarketPool(activeMarket);
  const cur = (dashboardData && dashboardData[activeMarket] && dashboardData[activeMarket].currency) || (activeMarket === "kr" ? "KRW" : "USD");
  const hits = [];
  for (let i = 0; i < pool.length && hits.length < 12; i++) {
    const x = pool[i];
    if (String(x.symbol).toLowerCase().includes(q) || String(x.name || "").toLowerCase().includes(q)) {
      hits.push(x);
    }
  }
  if (hits.length === 0) {
    box.style.display = "none";
    box.innerHTML = "";
    return;
  }
  box.style.display = "block";
  box.innerHTML = hits.map((it) =>
    `<div class="sim-sug-item" data-sym="${it.symbol}" style="padding:7px 10px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #1e293b;font-size:12px;">` +
    `<span><strong style="color:#f8fafc;">${it.name}</strong> <span style="color:#94a3b8;">(${it.symbol})</span></span>` +
    `<span style="color:#38bdf8;font-weight:800;">${formatMoney(it.current_price, cur)}</span></div>`
  ).join("");
  box.querySelectorAll(".sim-sug-item").forEach((el) => {
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const sym = el.dataset.sym;
      const inp = document.getElementById("sim-search-input");
      if (inp) inp.value = sym;
      const priceEl = document.getElementById("sim-custom-price");
      if (priceEl) priceEl.value = "";
      box.style.display = "none";
      applyCustomStockSearch();
    });
  });
}

function renderSavedMemos(marketKey) {
  const box = document.getElementById("sim-memo-list");
  if (!box) return;
  const st = simState[marketKey];
  const memos = (st && Array.isArray(st.memos)) ? st.memos : [];
  if (memos.length === 0) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = memos.map((mm, idx) =>
    `<span style="display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:99px;background:rgba(30,41,59,0.9);border:1px solid #334155;font-size:11.5px;color:#e2e8f0;">` +
    `<span style="color:#38bdf8;font-weight:800;">${mm.date}</span><span>${mm.text}</span>` +
    `<button type="button" onclick="deleteSavedMemo(${idx})" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-weight:900;padding:0 2px;" title="메모 삭제">×</button></span>`
  ).join("");
}

function saveStandaloneMemo() {
  const inp = document.getElementById("sim-memo-input");
  const text = inp ? inp.value.trim() : "";
  if (!text) {
    alert("저장할 메모 내용을 입력해 주세요.");
    return;
  }
  const st = simState[activeMarket];
  if (!Array.isArray(st.memos)) st.memos = [];
  const today = new Date().toISOString().slice(0, 10);
  st.memos.unshift({ date: today, text });
  if (st.memos.length > 30) st.memos = st.memos.slice(0, 30);
  if (inp) inp.value = "";
  saveSimState();
  renderSavedMemos(activeMarket);
}

function deleteSavedMemo(idx) {
  const st = simState[activeMarket];
  if (!st || !Array.isArray(st.memos)) return;
  st.memos.splice(idx, 1);
  saveSimState();
  renderSavedMemos(activeMarket);
}

function applyCustomStockSearch() {
  const m = dashboardData && dashboardData[activeMarket];
  if (!m) return;
  const rawQ = String(document.getElementById("sim-search-input")?.value || "").trim();
  const manualPrice = Number(document.getElementById("sim-custom-price")?.value || 0);
  if (!rawQ) {
    alert("종목명 또는 티커(한국 6자리 숫자 / 미국 영문 티커)를 입력해 주세요.");
    return;
  }
  const qLower = rawQ.toLowerCase();
  const qUpper = rawQ.toUpperCase();
  const pool = getFullMarketPool(activeMarket);
  const found =
    pool.find((x) => String(x.symbol).toUpperCase() === qUpper) ||
    pool.find((x) => String(x.name || "").toLowerCase() === qLower) ||
    pool.find((x) => String(x.name || "").toLowerCase().includes(qLower) || String(x.symbol).toUpperCase().includes(qUpper));

  if (found) {
    const price = manualPrice > 0 ? manualPrice : Number(found.current_price || 0);
    customOrderItem = { ...found, current_price: price, market: activeMarket };
    const priceEl = document.getElementById("sim-custom-price");
    if (priceEl) priceEl.value = price;
    // 관심종목에 있는 종목이면 차트도 함께 전환
    if ((m.watchlist || []).some((w) => w.symbol === found.symbol)) {
      selectedSymbol = found.symbol;
      renderMarket(activeMarket);
    } else {
      updateSimOrderBox(customOrderItem, m.currency || (activeMarket === "kr" ? "KRW" : "USD"));
    }
    return;
  }

  // 621개 카탈로그에 없는 임의 종목/ETF 직접 매매 지원
  if (manualPrice <= 0) {
    alert(`'${rawQ}' 종목은 자동 시세 목록(621종목) 외 종목입니다.\n오른쪽 [단가] 칸에 현재가를 입력하신 뒤 다시 [✅ 종목 적용]을 눌러 주세요!`);
    document.getElementById("sim-custom-price")?.focus();
    return;
  }
  const sym = activeMarket === "kr" ? qUpper.replace(/[^0-9A-Z]/g, "") || rawQ : qUpper.replace(/[^A-Z0-9.-]/g, "") || rawQ;
  customOrderItem = {
    symbol: sym,
    name: rawQ,
    current_price: manualPrice,
    pivot_price: 0,
    stop_loss_price: manualPrice * 0.93,
    rs_rating: "-",
    volume_ratio: 0,
    grade: "CUSTOM",
    market: activeMarket,
  };
  updateSimOrderBox(customOrderItem, m.currency || (activeMarket === "kr" ? "KRW" : "USD"));
}

function computeSimSummary(marketKey) {
  const cfg = SIM_CONFIG[marketKey];
  const st = simState[marketKey];
  const stopRate = 0.93;
  let stockValue = 0;
  const holdingsArr = [];

  Object.values(st.holdings).forEach((h) => {
    if (!h || h.quantity <= 0) return;
    const curPrice = getLatestPriceForSymbol(marketKey, h.symbol, h.last_price || h.avg_price);
    h.last_price = curPrice;
    const val = curPrice * h.quantity;
    stockValue += val;
    const pnlPct = h.avg_price > 0 ? ((curPrice - h.avg_price) / h.avg_price) * 100 : 0;
    holdingsArr.push({
      symbol: h.symbol,
      name: h.name,
      quantity: h.quantity,
      avg_price: h.avg_price,
      current_price: curPrice,
      stop_loss_price: h.avg_price * stopRate,
      pnl_pct: pnlPct,
      hold_8w: Boolean(h.hold_8w),
      buy_date: h.buy_date || new Date().toISOString().slice(0, 10),
    });
  });

  // 미국 연간 양도소득세 예상치 (연간 $1,800 공제 초과 순실현이익의 22%)
  const taxableGain = Math.max(0, (st.realizedPnl || 0) - cfg.capGainsExempt);
  const estCapGainsTax = taxableGain * cfg.capGainsRate;
  const totalEquity = st.cash + stockValue - estCapGainsTax;
  const totalPnl = totalEquity - cfg.initialCash;
  const totalPnlPct = cfg.initialCash > 0 ? (totalPnl / cfg.initialCash) * 100 : 0;

  return {
    cash: st.cash,
    stockValue,
    totalEquity,
    totalPnl,
    totalPnlPct,
    holdings: holdingsArr,
    trades: st.trades || [],
    totalFeeTax: st.totalFeeTax || 0,
    estCapGainsTax,
    equityHistory: st.equityHistory || [],
  };
}

function pushEquitySnapshot(marketKey) {
  const st = simState[marketKey];
  const sum = computeSimSummary(marketKey);
  const todayStr = new Date().toISOString().slice(0, 10);
  const eqVal = Math.round(sum.totalEquity * 100) / 100;
  // 기존 HH:MM 시간 라벨 정리 및 같은 날짜(YYYY-MM-DD)는 최신 보유주식+현금 합산액으로 갱신
  st.equityHistory = (st.equityHistory || []).filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || "")));
  const last = st.equityHistory.length ? st.equityHistory[st.equityHistory.length - 1] : null;
  if (last && last.date === todayStr) {
    last.equity = eqVal;
  } else {
    st.equityHistory.push({ date: todayStr, equity: eqVal });
  }
  if (st.equityHistory.length > 60) st.equityHistory = st.equityHistory.slice(-60);
}

function executeSimBuy() {
  const mkt = isMarketOpenNow(activeMarket);
  if (!mkt.open) {
    playTradeSound("SELL_LOSS");
    alert(`⏸️ 현재는 매수할 수 없는 시간입니다!\n\n사유: ${mkt.reason}\n\n실제 주식시장 개장 시간에만 매수·매도가 가능합니다.`);
    return;
  }
  const m = dashboardData && dashboardData[activeMarket];
  if (!m) return;
  const item = getActiveOrderItem(activeMarket);
  if (!item) return;

  const cfg = SIM_CONFIG[activeMarket];
  const st = simState[activeMarket];
  const cur = m.currency || (activeMarket === "kr" ? "KRW" : "USD");
  const price = Number(item.current_price || 0);
  const pivot = Number(item.pivot_price || 0);
  const qty = Math.floor(Number(document.getElementById("sim-qty-input").value || 0));
  if (price <= 0 || qty <= 0) {
    alert("주문 수량을 1주 이상 입력해 주세요.");
    return;
  }

  // ⚠️ 윌리엄 오닐 실적 발표 직전(D-7 이내) 경고 확인
  if (item.earnings_days_left !== null && item.earnings_days_left !== undefined && item.earnings_days_left >= 0 && item.earnings_days_left <= 7) {
    if (!confirm(`⚠️ 윌리엄 오닐 실적 발표 경고!\n${item.name || item.symbol} 실적 발표가 D-${item.earnings_days_left}일(${item.earnings_date || ""}) 남았습니다.\n오닐 원칙상 +20% 수익 쿠션 없이 실적 발표 직전 매수는 갭하락 위험이 큽니다. 그래도 모의 매수하시겠습니까?`)) {
      return;
    }
  }

  // ⚠️ 윌리엄 오닐 추격 매수(+5% 초과) 경고 확인
  if (pivot > 0 && price > pivot * 1.05) {
    const overPct = (((price - pivot) / pivot) * 100).toFixed(1);
    if (!confirm(`⚠️ 윌리엄 오닐 추격 매수 경고!\n현재가(${formatMoney(price, cur)})가 피벗가(${formatMoney(pivot, cur)}) 대비 +${overPct}% 높습니다 (+5% 초과).\n오닐 원칙상 눌림목 대기를 권장합니다. 그래도 모의 매수하시겠습니까?`)) {
      return;
    }
  }

  const gross = price * qty;
  const fee = gross * cfg.buyFeeRate;
  const totalCost = gross + fee;
  const simNow = computeSimSummary(activeMarket);
  const reserveAmt = simNow.totalEquity * CASH_RESERVE_RATIO;
  if (cashReserveLockEnabled && (st.cash - totalCost) < reserveAmt - 1e-6) {
    const spendable = Math.max(0, st.cash - reserveAmt);
    alert(
      `🔒 몰빵 방지 안전장치 (비상현금 30% 보호)!\n\n` +
      `총 평가자산의 30%(${formatMoney(reserveAmt, cur)})는 하락장 후 다음 FTD 기회용 비상 현금으로 잠겨 있습니다.\n` +
      `• 현재 추가 매수 가능액: ${formatMoney(spendable, cur)}\n` +
      `• 요청 주문액: ${formatMoney(totalCost, cur)}\n\n` +
      `(FTD 발생 후 비상금을 쓰려면 상단 [🔒 비상현금 30% 보호] 버튼을 눌러 해제하세요.)`
    );
    return;
  }
  if (totalCost > st.cash + 1e-6) {
    alert(`주문 가능 현금이 부족합니다!\n필요 금액: ${formatMoney(totalCost, cur)}\n보유 현금: ${formatMoney(st.cash, cur)}`);
    return;
  }

  // 🛒 최종 매수 확인 팝업 (오주문·스마트폰 오터치 방지)
  const stopPreview = formatMoney(price * 0.93, cur);
  if (!confirm(
    `🛒 정말 매수할까요?\n\n` +
    `• 종목: ${item.name || item.symbol} (${item.symbol})\n` +
    `• 수량: ${qty}주 × 단가 ${formatMoney(price, cur)}\n` +
    `• 총 체결금액 (수수료 포함): ${formatMoney(totalCost, cur)}\n` +
    `• 자동 손절 기준 (-7%): ${stopPreview}`
  )) {
    return;
  }

  st.cash -= totalCost;
  st.totalFeeTax += fee;
  const prev = st.holdings[item.symbol];
  if (prev && prev.quantity > 0) {
    const newQty = prev.quantity + qty;
    prev.avg_price = (prev.avg_price * prev.quantity + gross) / newQty;
    prev.quantity = newQty;
    prev.last_price = price;
  } else {
    st.holdings[item.symbol] = {
      symbol: item.symbol,
      name: item.name || item.symbol,
      quantity: qty,
      avg_price: price,
      last_price: price,
      buy_date: new Date().toISOString().slice(0, 10),
    };
  }

  const memoEl = document.getElementById("sim-memo-input");
  const memoText = memoEl ? memoEl.value.trim() : "";
  if (memoEl) memoEl.value = "";

  const nowStr = new Date().toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  st.trades.unshift({
    time: nowStr,
    symbol: item.symbol,
    name: item.name || item.symbol,
    side: "BUY",
    qty,
    price,
    fee_tax: fee,
    pnl_pct: 0,
    memo: memoText,
  });
  if (st.trades.length > 50) st.trades = st.trades.slice(0, 50);

  pushEquitySnapshot(activeMarket);
  saveSimState();
  playTradeSound("BUY");
  renderMarket(activeMarket);
}

function executeSimSell(sym, ratio) {
  const mkt = isMarketOpenNow(activeMarket);
  if (!mkt.open) {
    playTradeSound("SELL_LOSS");
    alert(`⏸️ 현재는 매도할 수 없는 시간입니다!\n\n사유: ${mkt.reason}\n\n실제 주식시장 개장 시간에만 매수·매도가 가능합니다.`);
    return;
  }
  const st = simState[activeMarket];
  const cfg = SIM_CONFIG[activeMarket];
  const h = st.holdings[sym];
  if (!h || h.quantity <= 0) return;

  const sellQty = ratio >= 1 ? h.quantity : Math.max(1, Math.floor(h.quantity * ratio));
  const price = getLatestPriceForSymbol(activeMarket, sym, h.last_price || h.avg_price);
  const gross = price * sellQty;
  const feeTax = gross * (cfg.sellFeeRate + cfg.sellTaxRate);
  const netProceeds = gross - feeTax;
  const costBasis = h.avg_price * sellQty;
  const netPnl = netProceeds - costBasis;
  const pnlPct = costBasis > 0 ? (netPnl / costBasis) * 100 : 0;

  st.cash += netProceeds;
  st.totalFeeTax += feeTax;
  st.realizedPnl = (st.realizedPnl || 0) + netPnl;
  h.quantity -= sellQty;
  if (h.quantity <= 0) delete st.holdings[sym];

  const nowStr = new Date().toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  st.trades.unshift({
    time: nowStr,
    symbol: sym,
    name: h.name || sym,
    side: "SELL",
    qty: sellQty,
    price,
    fee_tax: feeTax,
    pnl_pct: pnlPct,
  });
  if (st.trades.length > 50) st.trades = st.trades.slice(0, 50);

  pushEquitySnapshot(activeMarket);
  saveSimState();
  playTradeSound(pnlPct > 0 ? "SELL_WIN" : pnlPct < 0 ? "SELL_LOSS" : "SELL");
  renderMarket(activeMarket);
}

function updateSimOrderBox(item, cur) {
  const stockEl = document.getElementById("sim-selected-stock");
  const estEl = document.getElementById("sim-est-cost");
  const qtyEl = document.getElementById("sim-qty-input");
  const badgeEl = document.getElementById("sim-tax-badge");
  const sumEl = document.getElementById("sim-tax-summary");
  const resetBtn = document.getElementById("btn-sim-reset");
  const buyBtn = document.getElementById("btn-sim-buy");
  if (buyBtn) {
    const mkt = isMarketOpenNow(activeMarket);
    buyBtn.textContent = mkt.open ? "🟢 모의 매수" : "⏸️ 장 마감 (매수 불가)";
    buyBtn.style.opacity = mkt.open ? "1" : "0.65";
    buyBtn.title = mkt.reason;
  }
  if (!stockEl || !estEl || !qtyEl) return;

  const cfg = SIM_CONFIG[activeMarket];
  const sim = computeSimSummary(activeMarket);
  if (badgeEl) badgeEl.textContent = cfg.taxBadge;
  if (resetBtn) resetBtn.textContent = cfg.resetLabel;
  if (sumEl) {
    const capTxt = activeMarket === "us" && sim.estCapGainsTax > 0
      ? ` · 예상 양도세 ${formatMoney(sim.estCapGainsTax, cur)}`
      : "";
    const resTxt = cashReserveLockEnabled
      ? ` · 🔒 FTD 비상금(30%) ${formatMoney(sim.totalEquity * CASH_RESERVE_RATIO, cur)}`
      : "";
    sumEl.textContent = `누적 수수료·거래세: ${formatMoney(sim.totalFeeTax, cur)}${capTxt}${resTxt}`;
  }

  if (!item) {
    stockEl.textContent = "종목을 선택하세요";
    estEl.textContent = "-";
    return;
  }
  const price = Number(item.current_price || 0);
  stockEl.innerHTML = `<span>${item.name || item.symbol} <small style="color:#94a3b8;">(${item.symbol})</small> · <span style="color:#38bdf8;">${formatMoney(price, cur)}</span></span>`;

  const qty = Math.max(0, Math.floor(Number(qtyEl.value || 0)));
  const gross = price * qty;
  const fee = gross * cfg.buyFeeRate;
  estEl.textContent = qty > 0
    ? `${formatMoney(gross + fee, cur)} (수수료 ${formatMoney(fee, cur)})`
    : "-";

  // 🚦 선택 종목 CAN SLIM 6대 자동 신호등 점등
  const lightsEl = document.getElementById("sim-canslim-lights");
  if (lightsEl) {
    const mp = (dashboardData && dashboardData[activeMarket] && dashboardData[activeMarket].market_pulse) || {};
    const cOk = (Number(item.q_eps_growth_pct) >= 25) || (Number(item.rev_growth_pct) >= 25);
    const aOk = Number(item.roe_pct) >= 17;
    const nOk = Boolean(item.is_breakout || item.grade === "PRICE_BREAKOUT" || Number(item.distance_52w_pct || -99) >= -15);
    const sOk = Number(item.volume_ratio || 0) >= 1.2;
    const lOk = Number(item.rs_rating || 0) >= 80;
    const iOk = Boolean(item.inst_pass);
    const mOk = Boolean(mp.allow_new_buys);
    const checks = [
      { k: "C 분기실적(+25%)", ok: cOk },
      { k: "A 수익성(ROE 17%+)", ok: aOk },
      { k: "N 신고가·돌파", ok: nOk },
      { k: "S 거래량(1.2x+)", ok: sOk },
      { k: "L 주도주(RS 80+)", ok: lOk },
      { k: "I 기관수급", ok: iOk },
      { k: "M 시장추세(상승)", ok: mOk },
    ];
    const score = checks.filter((x) => x.ok).length;
    const verdict = score >= 6 ? "🏆 강력 매수 후보" : score >= 4 ? "👍 분할 진입 검토" : "⚠️ 기준 미달 (관망)";
    lightsEl.innerHTML =
      checks.map((x) => `<span class="cs-pill ${x.ok ? "pass" : "fail"}">${x.ok ? "✅" : "⬜"} ${x.k}</span>`).join("") +
      `<span class="cs-score">오닐 점수 ${score}/7점 · ${verdict}</span>`;
  }
}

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
  if (currency === "PT") {
    return `${num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}p`;
  }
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

// 🚀 윌리엄 오닐 지수 FTD(추세전환일) & 최근 25거래일 분배일 자동 감지기
function detectIndexFtdAndDist(rawChart) {
  const res = { ftdDates: [], distDates: [], recentDistCount: 0, latestFtd: null };
  if (!rawChart || !Array.isArray(rawChart.dates) || !Array.isArray(rawChart.close)) return res;
  const dates = rawChart.dates;
  const close = rawChart.close;
  const low = rawChart.low || close;
  const vol = rawChart.volume || [];
  const len = dates.length;
  if (len < 15) return res;

  // 1) FTD 감지 (오닐 정석 엄격 기준: 최근 25거래일 신저점 이후 4~12거래일 뒤, +1.5%↑ + 거래량 증가 + 50일 평균 거래량 85%↑)
  let rallyLow = Infinity;
  let rallyDay = 0;
  let lastFtdIdx = -99;
  const rawFtds = [];
  for (let i = 25; i < len; i++) {
    const c0 = Number(close[i - 1] || 0), c1 = Number(close[i] || 0);
    const l1 = Number(low[i] || c1);
    const v0 = Number(vol[i - 1] || 0), v1 = Number(vol[i] || 0);
    if (c0 <= 0 || c1 <= 0) continue;

    // 최근 25봉 신저점 체크
    let min25 = Infinity;
    for (let k = i - 25; k < i; k++) {
      const lk = Number(low[k] || close[k] || Infinity);
      if (lk < min25) min25 = lk;
    }
    if (l1 <= min25 * 1.002) {
      rallyLow = l1;
      rallyDay = c1 >= c0 ? 1 : 0;
      continue;
    }
    if (rallyLow < Infinity) {
      if (l1 < rallyLow) {
        rallyLow = l1;
        rallyDay = 0;
      } else {
        if (rallyDay === 0 && c1 > c0) rallyDay = 1;
        else if (rallyDay >= 1) rallyDay += 1;

        const pct = ((c1 - c0) / c0) * 100;
        if (rallyDay >= 4 && rallyDay <= 12 && pct >= 1.5 && v0 > 0 && v1 > v0 && i - lastFtdIdx >= 20) {
          rawFtds.push({ idx: i, date: dates[i], low: rallyLow });
          lastFtdIdx = i;
          rallyLow = Infinity;
          rallyDay = 0;
        }
      }
    }
  }

  // 가장 최근 FTD 1개만 유지하고, 이후에 반등 저점이 깨졌는지(FTD 실패 여부) 판정
  if (rawFtds.length) {
    const latest = rawFtds[rawFtds.length - 1];
    let failed = false;
    for (let k = latest.idx + 1; k < len; k++) {
      if (Number(close[k] || 0) < latest.low) { failed = true; break; }
    }
    if (!failed) {
      res.ftdDates = [latest.date];
      res.latestFtd = latest.date;
      lastFtdIdx = latest.idx;
    } else {
      res.ftdDates = [];
      res.latestFtd = null;
      lastFtdIdx = -99;
    }
  }

  // 2) 분배일 감지 (오닐 정석: 최근 FTD 발생 시 이전 하락장 분배일은 0으로 리셋, FTD 다음 날부터 최근 25거래일 카운트!)
  const ftdResetStart = lastFtdIdx >= 0 ? lastFtdIdx + 1 : 1;
  const distStart = Math.max(1, len - 25, ftdResetStart);
  for (let i = distStart; i < len; i++) {
    const c0 = Number(close[i - 1] || 0), c1 = Number(close[i] || 0);
    const v0 = Number(vol[i - 1] || 0), v1 = Number(vol[i] || 0);
    if (c0 > 0 && c1 > 0 && v0 > 0 && v1 > 0) {
      const pct = ((c1 - c0) / c0) * 100;
      if (pct <= -0.2 && v1 > v0) {
        res.distDates.push(dates[i]);
      }
    }
  }
  res.recentDistCount = res.distDates.length;
  return res;
}

function makeIndexChartItem(it) {
  return {
    symbol: it.symbol,
    name: `${it.label} 지수`,
    is_index: true,
    rs_rating: "-",
    current_price: it.close,
    pivot_price: 0,
    stop_loss_price: 0,
    volume_ratio: 0,
    chart: it.chart || {},
  };
}

function renderMajorIndices() {
  const bar = document.getElementById("major-indices-bar");
  if (!bar) return;
  const idxMap = (dashboardData && dashboardData.indices) || {};
  const order = ["kospi", "kosdaq", "nasdaq", "sp500"];
  const items = order.map((k) => ({ key: k, ...idxMap[k] })).filter((x) => x.label);
  if (items.length === 0) {
    bar.style.display = "none";
    return;
  }
  bar.style.display = "grid";
  bar.innerHTML = items.map((it) => {
    const pct = Number(it.pct || 0);
    const chg = Number(it.change || 0);
    const arrow = pct > 0 ? "▲" : pct < 0 ? "▼" : "■";
    const sign = pct > 0 ? "+" : "";
    const isSel = selectedSymbol === it.symbol;
    const vp = it.vol_pct;
    let volHtml = "";
    if (vp !== null && vp !== undefined && Number.isFinite(Number(vp))) {
      const vNum = Number(vp);
      const vSign = vNum > 0 ? "+" : "";
      let vCol = "#94a3b8", vBadge = "", vBg = "rgba(148,163,184,0.14)", vTip = "";
      if (pct > 0 && vNum > 0) {
        vCol = "#4ade80"; vBg = "rgba(34,197,94,0.16)"; vBadge = "🟢 기관매집";
        vTip = "주가 상승 + 거래량 증가: 최상(기관 매집)";
      } else if (pct < 0 && vNum > 0) {
        vCol = "#f87171"; vBg = "rgba(239,68,68,0.18)"; vBadge = "🔴 분배경고";
        vTip = "주가 하락 + 거래량 증가: 위험(기관 매도·분배)";
      } else if (pct > 0 && vNum <= 0) {
        vCol = "#fde047"; vBg = "rgba(250,204,21,0.16)"; vBadge = "🟡 약한반등";
        vTip = "주가 상승 + 거래량 감소: 주의(힘 없는 반등)";
      } else if (pct <= -3.0) {
        vCol = "#fde047"; vBg = "rgba(250,204,21,0.16)"; vBadge = "🟡 급락주의";
        vTip = "거래량은 줄었으나 -3% 이상 큰 낙폭: 추세 확인 필요";
      } else {
        vCol = "#34d399"; vBg = "rgba(16,185,129,0.15)"; vBadge = "🟢 건전눌림";
        vTip = "주가 하락 + 거래량 감소: 양호(매도 압력 약한 건전한 눌림)";
      }
      volHtml =
        `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:4px;font-size:11px;font-weight:700;" title="${vTip}">` +
        `<span style="color:#94a3b8;">거래량 ${vSign}${vNum.toFixed(1)}%</span>` +
        `<span style="padding:1px 7px;border-radius:99px;background:${vBg};color:${vCol};border:1px solid ${vCol}55;font-size:10.5px;font-weight:900;white-space:nowrap;">${vBadge}</span>` +
        `</div>`;
    }
    const ftdInfo = detectIndexFtdAndDist(it.chart);
    const ftdLabel = ftdInfo.latestFtd
      ? `<span style="padding:1px 6px;border-radius:99px;background:rgba(34,197,94,0.16);color:#4ade80;border:1px solid rgba(34,197,94,0.45);font-size:10px;font-weight:900;">🚀 FTD ${ftdInfo.latestFtd.slice(5)}</span>`
      : `<span style="color:#64748b;font-size:10px;font-weight:700;">FTD 대기</span>`;
    const distCol = ftdInfo.recentDistCount >= 5 ? "#f87171" : ftdInfo.recentDistCount >= 3 ? "#fde047" : "#94a3b8";
    const ftdRowHtml =
      `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:4px;font-size:10.5px;font-weight:700;">` +
      `${ftdLabel}` +
      `<span style="color:${distCol};">분배 ${ftdInfo.recentDistCount}일</span>` +
      `</div>`;
    return `
      <div class="idx-card" data-idx-key="${it.key}" style="cursor:pointer;${isSel ? "border-color:#38bdf8;box-shadow:0 0 0 1px #38bdf8;" : ""}" title="클릭하면 아래 캔들차트에 지수 그래프가 표시됩니다">
        <div class="idx-head"><span>${it.label}</span><span style="font-size:10px;color:#64748b;">📈 차트보기</span></div>
        <div class="idx-val">${Number(it.close || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
        <div class="idx-chg ${pnlClass(pct)}">${arrow} ${sign}${chg.toFixed(2)} (${sign}${pct.toFixed(2)}%)</div>
        ${volHtml}
        ${ftdRowHtml}
      </div>
    `;
  }).join("");

  bar.querySelectorAll(".idx-card").forEach((card) => {
    card.addEventListener("click", () => {
      const it = idxMap[card.dataset.idxKey];
      if (!it || !it.chart) return;
      selectedSymbol = it.symbol;
      renderMajorIndices();
      renderStockChart(makeIndexChartItem(it), "PT", 0.93);
      const chartCard = document.getElementById("stock-chart-title");
      if (chartCard) chartCard.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  });
}

function scoreOneilCandidate(w, mp) {
  const cOk = (w.q_eps_growth_pct != null && Number(w.q_eps_growth_pct) >= 25) || (w.rev_growth_pct != null && Number(w.rev_growth_pct) >= 25);
  const aOk = w.roe_pct != null && Number(w.roe_pct) >= 17;
  const nOk = w.grade === "BREAKOUT" || w.grade === "PRICE_BREAKOUT" || w.grade === "PIVOT_READY" || w.is_breakout;
  const sOk = Number(w.volume_ratio || 0) >= 1.2;
  const lOk = Number(w.rs_rating || 0) >= 80;
  const iOk = Boolean(w.inst_pass);
  const mOk = Boolean(mp && mp.allow_new_buys);
  const score = [cOk, aOk, nOk, sOk, lOk, iOk, mOk].filter(Boolean).length;

  let rankScore = score * 10;
  if (w.stage2_trend) rankScore += 5;
  const pats = (w.chart && w.chart.patterns) || [];
  if (pats.length > 0) rankScore += 3;
  if (w.acc_dis_grade === "A") rankScore += 3;
  else if (w.acc_dis_grade === "B") rankScore += 1.5;
  else if (w.acc_dis_grade === "D" || w.acc_dis_grade === "E") rankScore -= 4;

  const gap = Number(w.gap_to_pivot_pct ?? -99);
  const rsNum = Number(w.rs_rating || 0);
  const ma50Arr = (w.chart && Array.isArray(w.chart.ma50)) ? w.chart.ma50 : [];
  let lastMa50 = null;
  for (let i = ma50Arr.length - 1; i >= 0; i--) {
    if (ma50Arr[i] != null && Number(ma50Arr[i]) > 0) { lastMa50 = Number(ma50Arr[i]); break; }
  }
  const ma50ExtPct = lastMa50 ? ((Number(w.current_price || 0) - lastMa50) / lastMa50) * 100 : 0;
  const isOverextended = ma50ExtPct >= 35; // 50일선 대비 +35% 이상 초과열
  const isFailedOrFar = gap < -10 || gap > 5; // 피벗 -10% 미만(돌파 실패·깊은 조정) 또는 +5% 초과(추격 과열)
  // 🔴 최근 주간(최근 5거래일) 기관 대량 투매 이탈 감지 (하락 + 평균 이상 거래량 + 피벗 -9% 이탈)
  let isInstSelloff = false;
  const ch = w.chart || {};
  if (Array.isArray(ch.close) && ch.close.length >= 6 && Array.isArray(ch.volume) && Array.isArray(ch.vol_ma50)) {
    const nC = ch.close.length;
    const weekDown = Number(ch.close[nC - 1] || 0) < Number(ch.close[nC - 6] || 0);
    const recentVol = ch.volume.slice(-5).reduce((a, b) => a + Number(b || 0), 0) / 5;
    const avgVol = Number(ch.vol_ma50[nC - 1] || 0);
    if (weekDown && avgVol > 0 && recentVol >= avgVol * 1.0 && gap < -9) {
      isInstSelloff = true;
    }
  }
  const roeOk19 = w.roe_pct != null && Number(w.roe_pct) >= 19; // 최소 ROE 19% 이상 엄격 기준
  const eligibleTop3 = roeOk19 && !isOverextended && !isFailedOrFar && !isInstSelloff && rsNum >= 70;

  // 1순위: ROE 19%+ & 비과열 & 피벗 적정 매수권(0~+5%) / 기관 투매 이탈은 최하위(-800)로 강등!
  if (!eligibleTop3) {
    rankScore -= isInstSelloff ? 800 : (isOverextended ? 500 : (isFailedOrFar ? 400 : 300));
  } else if (gap >= 0 && gap <= 5) {
    rankScore += 1000;
  } else if (gap >= -7 && gap < 0) {
    rankScore += 500;
  } else {
    rankScore += 200; // -10% ~ -7.1% 관찰 임박
  }

  if (w.earnings_days_left != null && w.earnings_days_left >= 0 && w.earnings_days_left <= 7) {
    rankScore -= 8; // 실적 발표 D-7 이내 감점
  }
  rankScore += rsNum * 0.05;
  return { score, rankScore, cOk, aOk, nOk, sOk, lOk, iOk, mOk, isOverextended, isFailedOrFar, isInstSelloff, ma50ExtPct, eligibleTop3 };
}

function renderMarket(marketKey) {
  if (!dashboardData || !dashboardData[marketKey]) return;
  renderMajorIndices();
  const m = dashboardData[marketKey];
  const cur = m.currency || (marketKey === "kr" ? "KRW" : "USD");

  // 상단 모드 & 갱신 시각
  const modeBadge = document.getElementById("mode-badge");
  const isLive = dashboardData.mode === "LIVE";
  modeBadge.textContent = isLive ? "실전투자 (LIVE)" : "모의투자 (PAPER)";
  modeBadge.className = `badge ${isLive ? "badge-live" : "badge-paper"}`;
  document.getElementById("updated-at").textContent = `최근 갱신: ${dashboardData.updated_at || "-"}`;

  // 1. 상승/하락 메인 배너 (자동손절 체크 후 모의투자 1,000만원 / $10,000 실시간 연동)
  runAutoStopLoss(marketKey);
  const sim = computeSimSummary(marketKey);
  const banner = document.getElementById("status-banner");
  const dirEl = document.getElementById("banner-direction");
  const pct = Number(sim.totalPnlPct || 0);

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

  document.getElementById("kpi-equity").textContent = formatAccountMoney(sim.totalEquity, cur);
  const stockEl = document.getElementById("kpi-stock");
  if (stockEl) stockEl.textContent = formatAccountMoney(sim.stockValue, cur);
  const pnlEl = document.getElementById("kpi-pnl");
  pnlEl.textContent = formatSignedAccountMoney(sim.totalPnl, cur);
  pnlEl.className = pnlClass(pct);
  document.getElementById("kpi-cash").textContent = formatAccountMoney(sim.cash, cur);

  const mcEl = document.getElementById("member-count-badge");
  if (mcEl) mcEl.textContent = `👥 회원 ${Object.keys(getAllUsersMap()).length}명`;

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

  // IBD 스타일 5단계 강세/약세장 & 권장 투자비중 게이지 렌더링
  const expEl = document.getElementById("exposure-meter");
  if (expEl) {
    const dDays = Number(mp.distribution_days || 0);
    const above50 = Boolean(mp.above_ma50);
    const above200 = Boolean(mp.above_ma200);
    let level = 1; // 1:약세(0~20%), 2:압박(20~40%), 3:초기강세(40~60%), 4:강세(60~80%), 5:초강세(80~100%)
    if (mp.status === "MARKET_IN_CORRECTION" || dDays >= 5) {
      level = 1;
    } else if (mp.status === "UPTREND_UNDER_PRESSURE" || dDays >= 3) {
      level = 2;
    } else if (mp.status === "CONFIRMED_UPTREND") {
      if (!above50) level = 3;
      else if (dDays === 0 && above200) level = 5;
      else level = 4;
    }
    const meta = [
      null,
      { title: "🔴 1단계 · 약세/조정장", ratio: "권장 주식 비중: 0 ~ 20%", sub: "신규 매수 중단 · 현금 80~100% 방어", color: "#f87171" },
      { title: "🟡 2단계 · 추세 압박 (경계)", ratio: "권장 주식 비중: 20 ~ 40%", sub: "약한 종목 정리 · 소액 선별 대응", color: "#fbbf24" },
      { title: "🟢 3단계 · FTD 초기 강세장", ratio: "권장 주식 비중: 40 ~ 60%", sub: "50일선 회복 과정 · 분할 진입 구간", color: "#a3e635" },
      { title: "🟢 4단계 · 확인된 강세장", ratio: "권장 주식 비중: 60 ~ 80%", sub: "주도주 피벗 돌파 적극 운용", color: "#4ade80" },
      { title: "🚀 5단계 · 강력 강세장", ratio: "권장 주식 비중: 80 ~ 100%", sub: "분배일 0 · 50/200일선 위 최강 상승장", color: "#22c55e" },
    ][level];

    // 5칸 사선 계단형 SVG (이미지 그대로 재현)
    const bars = [
      { pts: "2,42 35,42 35,34 2,38", fill: "#d9534f", cx: 18, ty: 31 },
      { pts: "40,42 73,42 73,29 40,33", fill: "#f2cf3d", cx: 56, ty: 26 },
      { pts: "78,42 111,42 111,23 78,28", fill: "#b8d474", cx: 94, ty: 20 },
      { pts: "116,42 149,42 149,17 116,22", fill: "#6ab04c", cx: 132, ty: 14 },
      { pts: "154,42 187,42 187,11 154,16", fill: "#229944", cx: 170, ty: 8 },
    ];
    const ptr = bars[level - 1];
    const svgBars = bars.map((b, idx) =>
      `<polygon points="${b.pts}" fill="${b.fill}" opacity="${idx + 1 === level ? "1" : "0.42"}" />`
    ).join("");
    const pointer = `<polygon points="${ptr.cx - 6},${ptr.ty - 9} ${ptr.cx + 6},${ptr.ty - 9} ${ptr.cx},${ptr.ty}" fill="#f8fafc" stroke="#0f172a" stroke-width="1.2" />`;

    const isRed = level === 1;
    const isYellow = level === 2;
    const isGreen = level >= 3;

    expEl.innerHTML = `
      <div class="exp-gauge-wrap">
        <svg width="190" height="44" viewBox="0 0 190 44" aria-label="강세/약세 5단계 게이지">
          ${svgBars}
          ${pointer}
        </svg>
        <div class="exp-scale-labels"><span>약세 (0%)</span><span>중립</span><span>강세 (100%)</span></div>
      </div>
      <div class="traffic-light-box" aria-label="오닐 매매 신호등">
        <div class="tl-item ${isRed ? "active" : ""}" title="1단계 약세/조정장 (분배일 5일+): 신규 매수 중단 · 현금 대피">
          <span class="tl-lamp red"></span>
          <span class="tl-label red">매도</span>
        </div>
        <div class="tl-item ${isYellow ? "active" : ""}" title="2단계 추세 압박 (분배일 3~4일): 경고 · 약한 종목 비중 축소">
          <span class="tl-lamp yellow"></span>
          <span class="tl-label yellow">경고</span>
        </div>
        <div class="tl-item ${isGreen ? "active" : ""}" title="3~5단계 FTD 강세장: 피벗 돌파 주도주 매수 가능">
          <span class="tl-lamp green"></span>
          <span class="tl-label green">매수가능</span>
        </div>
      </div>
      <div class="exp-info">
        <div class="exp-stage-title" style="color:${meta.color};">${meta.title}</div>
        <div class="exp-ratio">${meta.ratio}</div>
        <div class="exp-sub">${meta.sub}</div>
      </div>
    `;
    if (typeof runOneilAutoBot === "function") runOneilAutoBot(marketKey, level);
  }

  // 분배일 5일+ 조정장 자동 경고 배너 표시
  const alertBanner = document.getElementById("dist-alert-banner");
  if (alertBanner) {
    const dDays = Number(mp.distribution_days || 0);
    if (dDays >= 5 || mp.status === "MARKET_IN_CORRECTION") {
      alertBanner.style.display = "block";
      alertBanner.innerHTML = `🚨 <strong>[분배일 ${dDays}일 경보 — 조정/약세장 진입]</strong> 윌리엄 오닐 정석 대응: ① 신규 매수 전면 중단 · ② 손실/약한 종목 비중 축소(현금 확보) · ③ 다음 FTD(추세전환일) 초록불까지 대기!`;
    } else {
      alertBanner.style.display = "none";
    }
  }

  // 모의투자 성적표(승률 · 손익비 · 누적 실현손익) 업데이트
  const closedTrades = (sim.trades || []).filter((t) => t.side !== "BUY");
  const wins = closedTrades.filter((t) => Number(t.pnl_pct || 0) > 0);
  const losses = closedTrades.filter((t) => Number(t.pnl_pct || 0) < 0);
  const winRate = closedTrades.length ? (wins.length / closedTrades.length) * 100 : null;
  const avgWin = wins.length ? wins.reduce((a, b) => a + Number(b.pnl_pct || 0), 0) / wins.length : 0;
  const avgLoss = losses.length ? Math.abs(losses.reduce((a, b) => a + Number(b.pnl_pct || 0), 0) / losses.length) : 0;
  const rrText = avgWin > 0 && avgLoss > 0 ? `${(avgWin / avgLoss).toFixed(2)} : 1` : (avgWin > 0 ? "손실 0 (최상)" : "-");
  const stTradesEl = document.getElementById("sim-stat-trades");
  const stWinEl = document.getElementById("sim-stat-winrate");
  const stRrEl = document.getElementById("sim-stat-rr");
  const stRealEl = document.getElementById("sim-stat-realized");
  if (stTradesEl) stTradesEl.textContent = `청산 매매: ${closedTrades.length}회 (승 ${wins.length} / 패 ${losses.length})`;
  if (stWinEl) stWinEl.textContent = `승률: ${winRate !== null ? winRate.toFixed(1) + "%" : "-"}`;
  if (stRrEl) stRrEl.textContent = `손익비: ${rrText}`;
  if (stRealEl) {
    const netReal = (simState[marketKey].realizedPnl || 0) - (sim.estCapGainsTax || 0);
    stRealEl.innerHTML = `누적 실현손익(세후): <span class="${pnlClass(netReal)}" style="font-weight:800;">${formatSignedAccountMoney(netReal, cur)}</span>`;
  }

  // 3. 자산 추이 차트 (날짜별 보유주식+현금 합산 총 평가자산)
  const todayStr = new Date().toISOString().slice(0, 10);
  const cleanHist = (sim.equityHistory || []).filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || "")));
  const lastH = cleanHist.length ? cleanHist[cleanHist.length - 1] : null;
  const curEq = Math.round(sim.totalEquity * 100) / 100;
  if (lastH && lastH.date === todayStr) {
    lastH.equity = curEq;
  } else {
    cleanHist.push({ date: todayStr, equity: curEq });
  }
  renderEquityChart(cleanHist, cur);

  // 4. 보유종목 테이블 (모의투자 보유 종목 + 분할/전량 매도 버튼)
  const holdTbody = document.getElementById("holdings-tbody");
  const holdings = sim.holdings || [];
  const stopRate = 0.93;
  if (holdings.length === 0) {
    holdTbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:#9ca3af;">현재 보유 중인 모의투자 종목이 없습니다. 위 주문창에서 관심종목을 매수해 보세요!</td></tr>`;
  } else {
    holdTbody.innerHTML = holdings.map((h) => {
      const r = Number(h.pnl_pct || 0);
      const stopPrice = Number(h.stop_loss_price || (Number(h.avg_price || 0) * stopRate));
      const clamped = Math.max(-7, Math.min(20, r));
      const fillPct = ((clamped + 7) / 27) * 100;
      const barColor = r <= -5 ? "#ef4444" : r >= 15 ? "#10b981" : "#60a5fa";
      const heldDays = daysSince(h.buy_date);
      const tag8w = h.hold_8w && heldDays < 56 ? `<span class="tag-8w">🚀 8주보유(D-${56 - heldDays})</span>` : "";
      const tagPyr = r >= 2.0 && r <= 3.5 ? `<span class="tag-pyr">🔺 불타기 적정</span>` : "";
      return `
        <tr class="holding-row" data-hold-sym="${h.symbol}" style="cursor:pointer;" title="클릭하면 ${h.name || h.symbol} 차트를 표시합니다">
          <td>📈 <strong>${h.name || h.symbol}</strong> <span style="color:#9ca3af;">(${h.symbol})</span>${tag8w}${tagPyr}</td>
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
          <td style="white-space:nowrap;">
            <button type="button" class="btn-sell-sm half" onclick="event.stopPropagation();executeSimSell('${h.symbol}', 0.5)">50%</button>
            <button type="button" class="btn-sell-sm full" onclick="event.stopPropagation();executeSimSell('${h.symbol}', 1.0)">전량</button>
          </td>
        </tr>`;
    }).join("");
    holdTbody.querySelectorAll("tr.holding-row").forEach((tr) => {
      tr.addEventListener("click", () => {
        const sym = tr.dataset.holdSym;
        const hObj = holdings.find((x) => x.symbol === sym);
        if (hObj) openHoldingChart(hObj, marketKey, cur, stopRate);
      });
    });
  }

  // 5. CAN SLIM 관심종목 — 오닐 매수 순위순(⭐ 찜한 종목 최우선 고정 ➔ 1위 ➔ 2위 ➔ 3위 ...)
  const wlTbody = document.getElementById("watchlist-tbody");
  const favSet = new Set(typeof getFavList === "function" ? getFavList(marketKey) : []);
  const EXCLUDED_WATCHLIST_SYMS = new Set(["NVDA", "AVGO", "000660", "005930"]); // 옛날 대장주(엔비디아·브로드컴·SK하이닉스·삼성전자) 순위 제외
  // ❌ ROE 0% 이하 적자 기업 및 제외 종목은 표에서 자동 숨김 (단, 내가 ⭐ 찜한 종목은 항상 표시!)
  const rawWatchlist = (m.watchlist || []).filter((w) => {
    if (favSet.has(w.symbol)) return true;
    if (EXCLUDED_WATCHLIST_SYMS.has(w.symbol)) return false;
    return w.roe_pct === null || w.roe_pct === undefined || Number(w.roe_pct) > 0;
  });
  const scoredList = rawWatchlist
    .map((w) => ({ w, st: scoreOneilCandidate(w, mp), isFav: favSet.has(w.symbol) }))
    .sort((a, b) => (b.isFav ? 1 : 0) - (a.isFav ? 1 : 0) || b.st.rankScore - a.st.rankScore);
  const watchlist = scoredList.map((e) => e.w);
  const idxMap = (dashboardData && dashboardData.indices) || {};
  const idxKeys = marketKey === "kr" ? ["kospi", "kosdaq"] : ["nasdaq", "sp500"];
  const idxItems = idxKeys.map((k) => idxMap[k]).filter((it) => it && it.chart);
  const holdingChartItems = Object.values((dashboardData && dashboardData.holding_charts) || {}).map((ec) => {
    const held = holdings.find((h) => h.symbol === ec.symbol);
    const avgP = held ? Number(held.avg_price || ec.current_price || 0) : Number(ec.current_price || 0);
    return { ...ec, pivot_price: avgP, stop_loss_price: avgP * stopRate, rs_rating: ec.rs_rating || "-" };
  });
  const allSelectable = [...watchlist, ...holdingChartItems, ...idxItems.map(makeIndexChartItem)];

  // 🏆 오닐 정량 점수 기준 매수 후보 TOP 1 · 2 · 3 자동 산출 (ROE 19% 이상 & 비과열 종목만 자격 부여!)
  const rankedTop3 = scoredList.filter((e) => e.st.eligibleTop3).slice(0, 3);
  const rankMap = {};
  rankedTop3.forEach((entry, idx) => { rankMap[entry.w.symbol] = idx + 1; });

  const top3Bar = document.getElementById("top3-pick-bar");
  if (top3Bar) {
    if (rankedTop3.length > 0) {
      const medals = [
        { icon: "🥇", label: "1위 후보", border: "#fbbf24", bg: "rgba(251,191,36,0.12)", titleCol: "#fde68a" },
        { icon: "🥈", label: "2위 후보", border: "#cbd5e1", bg: "rgba(203,213,225,0.10)", titleCol: "#e2e8f0" },
        { icon: "🥉", label: "3위 후보", border: "#fb923c", bg: "rgba(251,146,60,0.10)", titleCol: "#fed7aa" },
      ];
      top3Bar.style.display = "grid";
      top3Bar.innerHTML = rankedTop3.map(({ w, st }, idx) => {
        const md = medals[idx];
        const gap = Number(w.gap_to_pivot_pct ?? 0);
        const gapTxt = gap >= 0 && gap <= 5 ? "🔥 적정 매수권" : gap < 0 && gap >= -7 ? `피벗 ${gap.toFixed(1)}%` : gap > 5 ? `추격주의 +${gap.toFixed(1)}%` : `관망 ${gap.toFixed(1)}%`;
        return `
          <div class="top3-card" data-symbol="${w.symbol}" style="cursor:pointer;padding:8px 10px;border-radius:10px;background:${md.bg};border:1.5px solid ${md.border};">
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;font-weight:900;color:${md.titleCol};">
              <span>${md.icon} 오닐 ${md.label}</span>
              <span>${st.score}/7점</span>
            </div>
            <div style="font-size:13.5px;font-weight:900;color:#f8fafc;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${w.name || w.symbol}</div>
            <div style="font-size:11px;color:#cbd5e1;margin-top:2px;">RS ${w.rs_rating} · ${w.inst_label || "-"} · ${gapTxt}</div>
          </div>`;
      }).join("");
      top3Bar.querySelectorAll(".top3-card").forEach((card) => {
        card.addEventListener("click", () => {
          selectedSymbol = card.dataset.symbol;
          renderMarket(activeMarket);
        });
      });
    } else {
      top3Bar.style.display = "block";
      top3Bar.innerHTML = `<div style="padding:10px 14px;border-radius:10px;background:rgba(250,204,21,0.1);border:1px solid rgba(250,204,21,0.45);color:#fde047;font-size:12.5px;font-weight:800;text-align:center;">🛡️ 현재 오닐 정석 기준 (ROE 19%+ · 비과열 · 피벗 -10% ~ +5%)을 통과한 매수 후보가 없습니다 — 현금 보유 &amp; 관망!</div>`;
    }
  }

  // 🏭 주도 섹터(업종) 랭킹 바 렌더링
  const secBar = document.getElementById("sector-ranking-bar");
  if (secBar) {
    const secMap = {};
    watchlist.forEach((w) => {
      if (!w.sector) return;
      if (!secMap[w.sector]) secMap[w.sector] = { name: w.sector, count: 0, rsSum: 0 };
      secMap[w.sector].count += 1;
      secMap[w.sector].rsSum += Number(w.rs_rating || 0);
    });
    const ranked = Object.values(secMap)
      .map((s) => ({ ...s, avgRs: s.count ? s.rsSum / s.count : 0 }))
      .sort((a, b) => b.count - a.count || b.avgRs - a.avgRs)
      .slice(0, 4);
    if (ranked.length > 0) {
      secBar.style.display = "flex";
      secBar.innerHTML =
        `<span style="color:#94a3b8;font-weight:800;margin-right:2px;">🏭 주도 업종 TOP:</span>` +
        ranked.map((s, idx) =>
          `<span style="padding:2px 8px;border-radius:999px;background:rgba(56,189,248,0.12);border:1px solid rgba(56,189,248,0.35);color:#e2e8f0;font-weight:700;">` +
          `${idx + 1}. ${s.name} <span style="color:#38bdf8;">(${s.count}종목 · 평균 RS ${s.avgRs.toFixed(0)})</span></span>`
        ).join("");
    } else {
      secBar.style.display = "none";
    }
  }

  if (watchlist.length === 0) {
    wlTbody.innerHTML = `<tr><td colspan="10" style="text-align:center;color:#9ca3af;">스크리닝된 관심종목이 없습니다.</td></tr>`;
    renderStockChart(null, cur, stopRate);
  } else {
    if (!selectedSymbol || !allSelectable.some((w) => w.symbol === selectedSymbol)) {
      selectedSymbol = watchlist[0].symbol;
    }
    const stockRows = watchlist.map((w) => {
      const baseRef = Number(w.pivot_price || w.current_price || 0);
      const stopPrice = Number(w.stop_loss_price || (baseRef * stopRate));
      const isSelected = w.symbol === selectedSymbol;
      const caLabel = w.ca_label || "-";
      const caColor = w.ca_pass ? "#34d399" : "#9ca3af";
      const instLabel = w.inst_label || "-";
      const instColor = w.inst_pass ? "#34d399" : (w.acc_dis_grade === "D" || w.acc_dis_grade === "E" ? "#f87171" : "#9ca3af");
      const rsNewHighBadge = w.chart && w.chart.rs_new_high ? ` <span style="color:#38bdf8;font-size:10px;font-weight:800;" title="RS 라인 150일 신고가">★</span>` : "";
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
      const rk = rankMap[w.symbol];
      const rankBadge = rk === 1
        ? `<span class="pat-tag" style="margin-left:0;margin-right:6px;border-color:#fbbf24;background:rgba(251,191,36,0.22);color:#fde68a;">🥇 1위</span>`
        : rk === 2
          ? `<span class="pat-tag" style="margin-left:0;margin-right:6px;border-color:#cbd5e1;background:rgba(203,213,225,0.18);color:#f1f5f9;">🥈 2위</span>`
          : rk === 3
            ? `<span class="pat-tag" style="margin-left:0;margin-right:6px;border-color:#fb923c;background:rgba(251,146,60,0.18);color:#fed7aa;">🥉 3위</span>`
            : "";
      const stObj = scoredList.find((e) => e.w.symbol === w.symbol)?.st;
      const extBadge = stObj && stObj.isInstSelloff
        ? `<span class="pat-tag" style="border-color:#ef4444;color:#fecaca;background:rgba(239,68,68,0.22);" title="최근 주간 평균 이상 대량 거래량으로 하락 (기관 투매 이탈 → 최하위 강등)">🔴 기관투매 ${Number(w.gap_to_pivot_pct).toFixed(0)}%</span>`
        : stObj && stObj.isOverextended
        ? `<span class="pat-tag" style="border-color:#f87171;color:#fca5a5;background:rgba(239,68,68,0.16);" title="50일선 대비 +${stObj.ma50ExtPct.toFixed(0)}% 초과열 (오닐 매수 주의)">🔥 과열+${stObj.ma50ExtPct.toFixed(0)}%</span>`
        : (stObj && Number(w.gap_to_pivot_pct ?? 0) < -10
          ? `<span class="pat-tag" style="border-color:#94a3b8;color:#cbd5e1;background:rgba(148,163,184,0.12);" title="피벗 대비 ${Number(w.gap_to_pivot_pct).toFixed(1)}% (돌파 실패/이격 과다)">⏳ 이탈 ${Number(w.gap_to_pivot_pct).toFixed(0)}%</span>`
          : "");
      const isFavRow = favSet.has(w.symbol);
      const favBadge = isFavRow
        ? `<span class="pat-tag" style="margin-left:0;margin-right:5px;border-color:#facc15;background:rgba(250,204,21,0.22);color:#fef08a;" title="내가 찜한 관심종목 (항상 최상단 고정)">⭐ 찜</span>`
        : "";
      return `
      <tr class="clickable-row ${isSelected ? "selected-row" : ""}" data-symbol="${w.symbol}">
        <td>${favBadge}${rankBadge}<strong>${w.name || w.symbol}</strong> <span style="color:#9ca3af;">(${w.symbol})</span>${patternTagsHtml(w)}${earningsBadgeHtml(w)}${extBadge}</td>
        <td><strong>${w.rs_rating}</strong>${rsNewHighBadge}</td>
        <td style="color:${caColor};font-size:12px;white-space:nowrap;">${caLabel}</td>
        <td style="color:${instColor};font-size:12px;white-space:nowrap;">${instLabel}</td>
        <td style="white-space:nowrap;">${divHtml}</td>
        <td>${formatMoney(w.current_price, cur)}</td>
        <td>${formatMoney(w.pivot_price, cur)}</td>
        <td style="color:#f87171;font-weight:700;">${formatMoney(stopPrice, cur)}</td>
        <td>${Number(w.volume_ratio || 0).toFixed(2)}x</td>
        <td>${statusBadge}</td>
      </tr>`;
    }).join("");

    const indexRows = idxItems.map((it) => {
      const isSelected = it.symbol === selectedSymbol;
      const pct = Number(it.pct || 0);
      const sign = pct > 0 ? "+" : "";
      return `
      <tr class="clickable-row ${isSelected ? "selected-row" : ""}" data-symbol="${it.symbol}" style="background:rgba(56,189,248,0.06);">
        <td><strong>📊 ${it.label} 지수</strong> <span style="color:#9ca3af;">(${it.symbol})</span>${patternTagsHtml(it)}</td>
        <td><span style="color:#38bdf8;font-weight:800;">지수</span></td>
        <td class="${pnlClass(pct)}" style="font-size:12px;font-weight:800;">전일 대비 ${sign}${pct.toFixed(2)}%</td>
        <td style="color:#6b7280;">-</td>
        <td style="color:#6b7280;">-</td>
        <td><strong>${formatMoney(it.close, "PT")}</strong></td>
        <td style="color:#6b7280;">-</td>
        <td style="color:#6b7280;">-</td>
        <td style="color:#6b7280;">-</td>
        <td><span class="badge badge-paper">📈 지수 차트</span></td>
      </tr>`;
    }).join("");

    wlTbody.innerHTML = stockRows + indexRows;

    wlTbody.querySelectorAll("tr.clickable-row").forEach((row) => {
      row.addEventListener("click", () => {
        selectedSymbol = row.dataset.symbol;
        customOrderItem = null;
        renderMarket(activeMarket);
      });
    });

    const selectedItem = allSelectable.find((w) => w.symbol === selectedSymbol) || watchlist[0];
    renderStockChart(selectedItem, selectedItem.is_index ? "PT" : cur, stopRate);
    populateCatalogDatalist(marketKey);
    renderSavedMemos(marketKey);
    if (customOrderItem && customOrderItem.market === marketKey) {
      updateSimOrderBox(customOrderItem, cur);
    } else if (!selectedItem.is_index) {
      updateSimOrderBox(selectedItem, cur);
    }
  }

  // 6. 최근 매매 내역 (모의투자 거래 기록 연동 + 건별 총 금액 & 총 매수액 합계)
  const trTbody = document.getElementById("trades-tbody");
  const trTotalBuyEl = document.getElementById("trades-total-buy");
  const trades = sim.trades || [];
  const totalBuyAmt = trades
    .filter((t) => t.side === "BUY")
    .reduce((acc, t) => acc + Number(t.price || 0) * Number(t.qty || 0), 0);
  if (trTotalBuyEl) {
    trTotalBuyEl.textContent = `총 매수 금액: ${formatAccountMoney(totalBuyAmt, cur)}`;
  }
  if (trades.length === 0) {
    trTbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#9ca3af;">최근 모의매매 내역이 없습니다.</td></tr>`;
  } else {
    trTbody.innerHTML = trades.map((t) => {
      const r = Number(t.pnl_pct || 0);
      const rowTotal = Number(t.price || 0) * Number(t.qty || 0);
      return `
        <tr>
          <td>${t.time}</td>
          <td>${t.name || t.symbol}${t.memo ? `<div style="font-size:11px;color:#94a3b8;margin-top:2px;">📓 ${t.memo}</div>` : ""}</td>
          <td><span class="badge ${t.side === "BUY" || t.side === "AUTO_TP" || t.side === "AUTO_MA50" ? "badge-green" : "badge-red"}">${t.side === "BUY" ? "매수" : t.side === "AUTO_SL" ? "🛑 자동손절" : t.side === "AUTO_TP" ? "💰 자동익절(+20%)" : t.side === "AUTO_MA50" ? "📏 50일선 청산" : "매도"}</span></td>
          <td>${t.qty}주</td>
          <td>${formatMoney(t.price, cur)}</td>
          <td><strong>${formatAccountMoney(rowTotal, cur)}</strong></td>
          <td class="${pnlClass(r)}">${t.side === "BUY" ? "-" : `${r > 0 ? "+" : ""}${r.toFixed(2)}%`}</td>
        </tr>`;
    }).join("");
  }
}

function getIsoWeekKey(dateStr) {
  const parts = String(dateStr || "").split("-").map(Number);
  if (parts.length !== 3) return dateStr;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 1 - day); // 해당 주의 월요일
  return dt.toISOString().slice(0, 10);
}

function aggregateToWeeklyChart(raw) {
  if (!raw || !Array.isArray(raw.dates) || raw.dates.length === 0) return raw;
  const n = raw.dates.length;
  const buckets = [];
  const dayToWeek = new Array(n);

  for (let i = 0; i < n; i++) {
    const wk = getIsoWeekKey(raw.dates[i]);
    let b = buckets.length ? buckets[buckets.length - 1] : null;
    if (!b || b.wk !== wk) {
      b = {
        wk,
        date: raw.dates[i],
        open: raw.open ? raw.open[i] : raw.close[i],
        high: raw.high ? raw.high[i] : raw.close[i],
        low: raw.low ? raw.low[i] : raw.close[i],
        close: raw.close[i],
        bb_upper: raw.bb_upper ? raw.bb_upper[i] : null,
        bb_mid: raw.bb_mid ? raw.bb_mid[i] : null,
        bb_lower: raw.bb_lower ? raw.bb_lower[i] : null,
        ma50: raw.ma50 ? raw.ma50[i] : null,
        ma200: raw.ma200 ? raw.ma200[i] : null,
        rs_line: raw.rs_line ? raw.rs_line[i] : null,
        volume: Number((raw.volume && raw.volume[i]) || 0),
      };
      buckets.push(b);
    } else {
      b.date = raw.dates[i];
      const hi = raw.high ? raw.high[i] : raw.close[i];
      const lo = raw.low ? raw.low[i] : raw.close[i];
      if (hi != null && (b.high == null || hi > b.high)) b.high = hi;
      if (lo != null && (b.low == null || lo < b.low)) b.low = lo;
      if (raw.close[i] != null) b.close = raw.close[i];
      if (raw.bb_upper) b.bb_upper = raw.bb_upper[i];
      if (raw.bb_mid) b.bb_mid = raw.bb_mid[i];
      if (raw.bb_lower) b.bb_lower = raw.bb_lower[i];
      if (raw.ma50) b.ma50 = raw.ma50[i];
      if (raw.ma200) b.ma200 = raw.ma200[i];
      if (raw.rs_line) b.rs_line = raw.rs_line[i];
      b.volume += Number((raw.volume && raw.volume[i]) || 0);
    }
    dayToWeek[i] = buckets.length - 1;
  }

  const mapIdx = (idx) => {
    const k = Math.max(0, Math.min(n - 1, Number(idx || 0)));
    return dayToWeek[k];
  };
  const mapPt = (pt) => (pt ? { ...pt, i: mapIdx(pt.i) } : pt);
  const weeklyPatterns = (raw.patterns || []).map((p) => {
    const np = { ...p };
    if (np.p) np.p = mapPt(np.p);
    if (np.m) np.m = mapPt(np.m);
    if (np.r) np.r = mapPt(np.r);
    if (np.h) np.h = mapPt(np.h);
    if (np.last) np.last = mapPt(np.last);
    if (Array.isArray(np.points)) np.points = np.points.map(mapPt);
    if (Array.isArray(np.pole)) np.pole = np.pole.map(mapPt);
    if (np.i0 !== undefined) np.i0 = mapIdx(np.i0);
    if (np.i1 !== undefined) np.i1 = mapIdx(np.i1);
    return np;
  });

  const vols = buckets.map((b) => b.volume);
  const volMa10 = vols.map((_, idx) => {
    const start = Math.max(0, idx - 9);
    const slice = vols.slice(start, idx + 1);
    return Math.round(slice.reduce((a, b) => a + b, 0) / slice.length);
  });

  return {
    dates: buckets.map((b) => b.date),
    patterns: weeklyPatterns,
    open: buckets.map((b) => b.open),
    high: buckets.map((b) => b.high),
    low: buckets.map((b) => b.low),
    close: buckets.map((b) => b.close),
    bb_upper: buckets.map((b) => b.bb_upper),
    bb_mid: buckets.map((b) => b.bb_mid),
    bb_lower: buckets.map((b) => b.bb_lower),
    ma50: buckets.map((b) => b.ma50),
    ma200: buckets.map((b) => b.ma200),
    rs_line: buckets.map((b) => b.rs_line),
    rs_new_high: Boolean(raw.rs_new_high),
    volume: vols,
    vol_ma50: volMa10,
    up_day: buckets.map((b) => Number(b.close || 0) >= Number(b.open || 0)),
  };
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

  const isWeekly = chartTimeframe === "W";
  const c = isWeekly ? aggregateToWeeklyChart(item.chart) : item.chart;
  const n = c.dates.length;
  const pivot = Number(item.pivot_price || 0);
  const stopPrice = Number(item.stop_loss_price || (pivot * stopRate));
  const hasOHLC = Array.isArray(c.open) && Array.isArray(c.high) && Array.isArray(c.low) && c.open.length === n;
  const hasRS = !item.is_index && Array.isArray(c.rs_line) && c.rs_line.some((v) => v !== null && v !== undefined);
  const isUSColor = document.body.classList.contains("us-color-mode");
  const candleUp = isUSColor ? "#10b981" : "#ef4444";
  const candleDown = isUSColor ? "#ef4444" : "#3b82f6";

  // Y축 고가·저가 잘림 방지 범위 계산 (로그 스케일일 때는 0 이하 값 제외)
  let minY = Infinity, maxY = -Infinity;
  const checkArr = (arr) => {
    if (!Array.isArray(arr)) return;
    arr.forEach((v) => {
      if (v !== null && v !== undefined && Number.isFinite(Number(v))) {
        const num = Number(v);
        if (logScaleEnabled && num <= 0) return;
        if (num < minY) minY = num;
        if (num > maxY) maxY = num;
      }
    });
  };
  checkArr(hasOHLC ? c.low : c.close);
  checkArr(hasOHLC ? c.high : c.close);
  checkArr(c.bb_lower);
  checkArr(c.bb_upper);
  checkArr(c.ma200);
  if (pivot > 0) { if (pivot > maxY) maxY = pivot; if (pivot < minY) minY = pivot; }
  const target20Price = (!item.is_index && pivot > 0) ? pivot * 1.20 : 0;
  if (targetLineEnabled && target20Price > 0 && target20Price > maxY) maxY = target20Price;
  if (stopPrice > 0) { if (stopPrice < minY) minY = stopPrice; }
  const padY = Number.isFinite(maxY - minY) ? (maxY - minY) * 0.04 : 0;
  const safeSeries = (arr) => !Array.isArray(arr) ? arr : arr.map((v) => (logScaleEnabled && v !== null && Number(v) <= 0 ? null : v));

  // ⭐ 찜하기 버튼 & 내 관심종목 바 동기화 + 🧠 1초 오닐 자동 진단 카드 렌더링
  const curMarketObj = dashboardData && dashboardData[activeMarket];
  if (typeof renderFavoritesBar === "function") renderFavoritesBar(activeMarket, curMarketObj, item);
  if (typeof renderOneilVerdict === "function") renderOneilVerdict(item, curMarketObj, c, currency);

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

  // 📐 윌리엄 오닐 차트 패턴 오버레이 (현재 진행형 + 과거 돌파 완료 패턴 포함)
  const detectPastPatternsInChart = (chartObj, existing) => {
    const H = chartObj.high || chartObj.close || [];
    const L = chartObj.low || chartObj.close || [];
    const C = chartObj.close || [];
    const len = C.length;
    const bpw = isWeekly ? 1 : 5;
    if (len < Math.round(9 * bpw)) return [];

    const hasExisting = (iStart, iEnd) =>
      existing.some((ep) => {
        const s = ep.p ? ep.p.i : ep.points ? ep.points[0].i : ep.i0 ?? -1;
        const e = ep.last ? ep.last.i : ep.r ? ep.r.i : ep.points ? ep.points[ep.points.length - 1].i : ep.i1 ?? -1;
        return s >= 0 && e >= 0 && Math.max(s, iStart) <= Math.min(e, iEnd);
      });

    const lastClose = Number(C[len - 1] || 0);
    const minW = Math.round(5 * bpw);
    const maxW = Math.round(20 * bpw);
    const tailGap = Math.max(1, Math.round(1.5 * bpw));
    let bestCup = null;
    let bestFlat = null;

    // 1) 과거 돌파 완료 컵 베이스 탐색 (깊이 11% ~ 38%, 기간 5~20주)
    for (let i = Math.round(2 * bpw); i < len - minW - tailGap; i++) {
      const hL = Number(H[i] || 0);
      if (hL <= 0) continue;
      const win = Math.max(2, Math.round(2 * bpw));
      let isPeak = true;
      for (let k = Math.max(0, i - win); k <= Math.min(len - 1, i + win); k++) {
        if (Number(H[k] || 0) > hL * 1.005) { isPeak = false; break; }
      }
      if (!isPeak) continue;

      // 오른쪽 돌파점 탐색 (왼쪽 고점 회복/돌파한 첫 지점)
      let rIdx = -1;
      let minLow = Infinity;
      let bIdx = -1;
      for (let j = i + 1; j <= Math.min(len - 1 - tailGap, i + maxW); j++) {
        const lj = Number(L[j] || C[j] || Infinity);
        if (lj > 0 && lj < minLow) { minLow = lj; bIdx = j; }
        if (j - i >= minW && bIdx > i && bIdx < j) {
          const cj = Number(C[j] || 0);
          const hj = Number(H[j] || 0);
          if (cj >= hL * 0.985 || hj >= hL * 1.01) {
            rIdx = j;
            break;
          }
        }
      }
      if (rIdx < 0 || bIdx < 0) continue;
      if (hasExisting(i, rIdx)) continue;

      const depth = ((hL - minLow) / hL) * 100;
      const weeks = Math.round(((rIdx - i) / bpw) * 10) / 10;
      if (depth < 11 || depth > 38) continue;

      // 돌파 이후 실제 상승 확인 (+4% 이상)
      let maxAfter = 0;
      for (let m = rIdx; m < len; m++) {
        const hm = Number(H[m] || C[m] || 0);
        if (hm > maxAfter) maxAfter = hm;
      }
      const gainPct = ((maxAfter - hL) / hL) * 100;
      if (gainPct < 4) continue;

      const curGain = lastClose > 0 ? ((lastClose - hL) / hL) * 100 : gainPct;
      const score = rIdx * 2 + (depth >= 14 && depth <= 30 ? 30 : 10) + Math.min(25, gainPct * 0.5);
      if (!bestCup || score > bestCup._score) {
        bestCup = {
          _score: score,
          type: "cup_handle",
          is_past: true,
          color: "#22d3ee",
          label: `과거 돌파 · 컵 베이스 (+${Math.round(curGain > 0 ? curGain : gainPct)}%)`,
          depth_pct: Number(depth.toFixed(1)),
          weeks,
          has_handle: false,
          pivot: hL,
          p: { i, price: hL },
          m: { i: bIdx, price: minLow },
          r: { i: rIdx, price: Math.max(Number(C[rIdx] || hL), hL) },
        };
      }
    }

    // 2) 과거 컵이 없으면 과거 평평한 베이스 탐색 (깊이 6% ~ 16%, 기간 5~14주)
    if (!bestCup) {
      for (let i = Math.round(2 * bpw); i < len - minW - tailGap; i++) {
        for (let j = i + minW; j <= Math.min(len - 1 - tailGap, i + Math.round(14 * bpw)); j++) {
          if (hasExisting(i, j)) continue;
          let hi = 0, lo = Infinity;
          for (let k = i; k <= j; k++) {
            const hk = Number(H[k] || C[k] || 0);
            const lk = Number(L[k] || C[k] || Infinity);
            if (hk > hi) hi = hk;
            if (lk < lo) lo = lk;
          }
          if (hi <= 0 || !Number.isFinite(lo)) continue;
          const depth = ((hi - lo) / hi) * 100;
          if (depth < 6 || depth > 16) continue;
          const nextC = Number(C[Math.min(len - 1, j + Math.max(1, Math.round(bpw)))] || 0);
          if (nextC < hi * 1.01) continue;
          let maxAfter = 0;
          for (let m = j + 1; m < len; m++) {
            const hm = Number(H[m] || C[m] || 0);
            if (hm > maxAfter) maxAfter = hm;
          }
          const gainPct = ((maxAfter - hi) / hi) * 100;
          if (gainPct < 5) continue;
          const weeks = Math.round(((j - i) / bpw) * 10) / 10;
          const score = j * 2 + Math.min(25, gainPct * 0.5);
          if (!bestFlat || score > bestFlat._score) {
            bestFlat = {
              _score: score,
              type: "flat_base",
              is_past: true,
              color: "#22d3ee",
              label: `과거 돌파 · 평평한 베이스 (+${Math.round(gainPct)}%)`,
              depth_pct: Number(depth.toFixed(1)),
              weeks,
              pivot: hi,
              i0: i,
              i1: j,
              high: hi,
              low: lo,
            };
          }
        }
      }
    }

    const found = bestCup || bestFlat;
    if (!found) return [];
    delete found._score;
    return [found];
  };

  // 💎 마크 미너비니 VCP (변동성 축소 패턴) 자동 감지기
  const detectVcpPattern = (chartObj) => {
    if (item.is_index) return [];
    const H = chartObj.high || chartObj.close || [];
    const L = chartObj.low || chartObj.close || [];
    const C = chartObj.close || [];
    const V = chartObj.volume || [];
    const M50 = chartObj.ma50 || [];
    const len = C.length;
    const bpw = isWeekly ? 1 : 5;
    const winBars = Math.min(len - 1, Math.round(14 * bpw));
    if (winBars < Math.round(8 * bpw)) return [];

    const lastC = Number(C[len - 1] || 0);
    const lastMa50 = Number(M50[len - 1] || 0);
    if (lastC <= 0 || (lastMa50 > 0 && lastC < lastMa50 * 0.96)) return [];

    const startIdx = len - winBars;
    const seg1End = startIdx + Math.floor(winBars * 0.42);
    const seg2End = startIdx + Math.floor(winBars * 0.76);
    const segs = [
      [startIdx, seg1End],
      [seg1End, seg2End],
      [seg2End, len],
    ];
    const stats = segs.map(([a, b]) => {
      let hi = 0, lo = Infinity, hiIdx = a, loIdx = a, vSum = 0, vCnt = 0;
      for (let k = a; k < b; k++) {
        const hk = Number(H[k] || C[k] || 0);
        const lk = Number(L[k] || C[k] || Infinity);
        const vk = Number(V[k] || 0);
        if (hk > hi) { hi = hk; hiIdx = k; }
        if (lk < lo) { lo = lk; loIdx = k; }
        if (vk > 0) { vSum += vk; vCnt++; }
      }
      const depth = hi > 0 && Number.isFinite(lo) ? Math.round(((hi - lo) / hi) * 1000) / 10 : 99;
      return { a, b: b - 1, hi, lo, hiIdx, loIdx, depth, avgVol: vCnt ? vSum / vCnt : 0 };
    });

    const [s1, s2, s3] = stats;
    // VCP 정석 조건: 1파(12~45%) > 2파 > 3파(<=14%) 단계적 축소 + 저점 상승 + 거래량 감소 + 돌파 임박
    const contracting =
      s1.depth >= 12 && s1.depth <= 45 &&
      s2.depth < s1.depth * 0.90 &&
      s3.depth < s2.depth * 0.90 &&
      s3.depth <= 14.5;
    const higherLows = s2.lo >= s1.lo * 0.97 && s3.lo >= s2.lo * 0.97;
    const volDry = s1.avgVol <= 0 || s3.avgVol <= s1.avgVol * 1.02;
    const vcpPivot = Math.max(s1.hi, s2.hi, s3.hi);
    const nearPivot = vcpPivot > 0 && lastC >= vcpPivot * 0.85 && lastC <= vcpPivot * 1.05;

    if (contracting && higherLows && volDry && nearPivot) {
      return [{
        type: "vcp",
        color: "#f472b6",
        label: `VCP 변동성 축소 (${Math.round(s1.depth)}%→${Math.round(s2.depth)}%→${Math.round(s3.depth)}%)`,
        pivot: vcpPivot,
        i0: startIdx,
        i1: len - 1,
        waves: stats,
      }];
    }
    return [];
  };

  const basePatterns = Array.isArray(c.patterns) ? c.patterns : [];
  const vcpPatterns = detectVcpPattern(c);
  const pastPatterns = detectPastPatternsInChart(c, basePatterns);
  const patterns = [...basePatterns, ...vcpPatterns, ...pastPatterns];
  updatePatternLegend(patterns, currency);
  const patternOverlayPlugin = {
    id: "patternOverlayPlugin",
    afterDatasetsDraw(chart) {
      if (!patternOverlayEnabled || patterns.length === 0) return;
      const { ctx: g, scales: { x, y }, chartArea } = chart;
      if (!x || !y) return;
      const X = (i) => x.getPixelForValue(i);
      const Y = (p) => y.getPixelForValue(p);

      const dot = (px, py, color) => {
        g.beginPath();
        g.fillStyle = color;
        g.arc(px, py, 3.8, 0, Math.PI * 2);
        g.fill();
        g.lineWidth = 1.2;
        g.strokeStyle = "#0f172a";
        g.stroke();
      };
      chart._labelBoxes = [];
      const drawLabel = (text, cx, cy, color) => {
        g.save();
        g.setLineDash([]);
        g.font = "bold 11.5px sans-serif";
        const w = g.measureText(text).width + 12;
        const hgt = 18;
        const bx = Math.max(chartArea.left + 2, Math.min(cx - w / 2, chartArea.right - w - 2));
        const by = Math.max(chartArea.top + 2, Math.min(cy - hgt, chartArea.bottom - hgt - 2));
        chart._labelBoxes.push({ x: bx, y: by, w, h: hgt });
        g.fillStyle = "rgba(15,23,42,0.94)";
        g.fillRect(bx, by, w, hgt);
        g.strokeStyle = color;
        g.lineWidth = 1.4;
        g.strokeRect(bx, by, w, hgt);
        g.fillStyle = color;
        g.textBaseline = "middle";
        g.fillText(text, bx + 6, by + hgt / 2);
        g.restore();
      };
      const drawPivot = (x0, price, color) => {
        const py = Y(price);
        g.save();
        g.setLineDash([5, 4]);
        g.lineWidth = 1.2;
        g.strokeStyle = color;
        g.beginPath();
        g.moveTo(x0, py);
        g.lineTo(chartArea.right, py);
        g.stroke();
        g.setLineDash([]);
        g.font = "bold 10.5px sans-serif";
        g.fillStyle = color;
        g.textAlign = "right";
        g.fillText(`패턴 피벗 ${formatMoney(price, currency)}`, chartArea.right - 4, py - 4);
        g.restore();
      };

      patterns.forEach((pt, idx) => {
        const color = pt.color || "#fbbf24";
        const stagger = idx * 21;
        g.save();
        g.beginPath();
        g.rect(chartArea.left, chartArea.top, chartArea.right - chartArea.left, chartArea.bottom - chartArea.top);
        g.clip();
        g.lineWidth = pt.is_past ? 2.1 : 2.4;
        g.strokeStyle = color;
        g.lineJoin = "round";
        g.setLineDash(pt.is_past ? [6, 4] : []);
        let lx = 0, ly = 0;

        if (pt.type === "cup_handle") {
          const px = X(pt.p.i), py = Y(pt.p.price);
          const mx = X(pt.m.i), my = Y(pt.m.price);
          const rx = X(pt.r.i), ry = Y(pt.r.price);
          const yb = (my - (py + ry) / 8) / 0.75; // 베지어 곡선 최저점이 컵 바닥에 닿도록 보정
          g.beginPath();
          g.moveTo(px, py);
          g.bezierCurveTo(px, yb, rx, yb, rx, ry);
          g.stroke();
          const dots = [[px, py], [mx, my], [rx, ry]];
          if (pt.h) {
            const hx = X(pt.h.i), hy = Y(pt.h.price);
            g.beginPath();
            g.moveTo(rx, ry);
            g.lineTo(hx, hy);
            g.lineTo(X(pt.last.i), Y(pt.last.price));
            g.stroke();
            dots.push([hx, hy]);
          }
          dots.forEach(([qx, qy]) => dot(qx, qy, color));
          drawPivot(rx, pt.pivot, color);
          lx = (px + rx) / 2;
          ly = Math.min(py, ry) - 6 - stagger;
        } else if (pt.type === "double_bottom") {
          const pts = pt.points;
          g.beginPath();
          pts.forEach((q, k) => (k === 0 ? g.moveTo(X(q.i), Y(q.price)) : g.lineTo(X(q.i), Y(q.price))));
          g.stroke();
          pts.slice(0, 4).forEach((q) => dot(X(q.i), Y(q.price), color));
          drawPivot(X(pts[2].i), pt.pivot, color);
          lx = X(pts[2].i);
          ly = Y(pts[2].price) - 6 - stagger;
        } else if (pt.type === "flat_base" || pt.type === "high_tight_flag") {
          const x0 = X(pt.i0), x1 = X(pt.i1);
          const yTop = Y(pt.high), yBot = Y(pt.low);
          if (pt.type === "high_tight_flag" && Array.isArray(pt.pole)) {
            g.lineWidth = 3.2;
            g.beginPath();
            g.moveTo(X(pt.pole[0].i), Y(pt.pole[0].price));
            g.lineTo(X(pt.pole[1].i), Y(pt.pole[1].price));
            g.stroke();
            g.lineWidth = 2.4;
            dot(X(pt.pole[0].i), Y(pt.pole[0].price), color);
          }
          g.globalAlpha = 0.12;
          g.fillStyle = color;
          g.fillRect(x0, yTop, x1 - x0, yBot - yTop);
          g.globalAlpha = 1;
          g.setLineDash([6, 4]);
          g.strokeRect(x0, yTop, x1 - x0, yBot - yTop);
          g.setLineDash([]);
          drawPivot(x0, pt.pivot, color);
          lx = (x0 + x1) / 2;
          ly = yTop - 6 - stagger;
        } else if (pt.type === "vcp" && Array.isArray(pt.waves) && pt.waves.length === 3) {
          const xStart = X(pt.i0), xEnd = X(pt.i1);
          const yTop = Y(pt.pivot);
          // 1) 상단 저항선 (수평 수렴 천장)
          g.setLineDash([5, 4]);
          g.beginPath();
          g.moveTo(xStart, yTop);
          g.lineTo(xEnd, yTop);
          g.stroke();
          // 2) 하단 저점 우상향 수렴선 (1파 저점 → 2파 저점 → 3파 저점)
          g.setLineDash([]);
          g.lineWidth = 2.2;
          g.beginPath();
          pt.waves.forEach((w, k) => {
            const wx = X(w.loIdx), wy = Y(w.lo);
            if (k === 0) g.moveTo(wx, wy);
            else g.lineTo(wx, wy);
          });
          g.stroke();
          // 3) 3개 축소 파도 아크 (큰 파도 → 중간 파도 → 잔물결)
          g.globalAlpha = 0.72;
          pt.waves.forEach((w) => {
            const ax0 = X(w.a), ax1 = X(w.b);
            const ayBot = Y(w.lo);
            g.beginPath();
            g.moveTo(ax0, yTop);
            g.quadraticCurveTo((ax0 + ax1) / 2, ayBot + (ayBot - yTop) * 0.25, ax1, yTop);
            g.stroke();
            dot(X(w.loIdx), ayBot, color);
          });
          g.globalAlpha = 1;
          drawPivot(xStart, pt.pivot, color);
          lx = (xStart + xEnd) / 2;
          ly = yTop - 6 - stagger;
        }
        g.restore();
        if (lx || ly) drawLabel(`${PATTERN_ICON[pt.type] || "📐"} ${pt.label}`, lx, ly, color);
      });
    },
  };

  const tfLabel = isWeekly ? "주봉" : "일봉";
  const rsMeta = hasRS && c.rs_new_high ? " · ⭐ RS 신고가" : "";
  titleEl.textContent = `🕯️ ${item.name || item.symbol} (${item.symbol}) ${tfLabel} 캔들 & 볼린저 밴드 · 50/200일선`;
  metaEl.textContent = item.is_index
    ? `현재 지수 ${formatMoney(item.current_price, currency)} · ${tfLabel} 50/200일선 & 로그 스케일`
    : `현재가 ${formatMoney(item.current_price, currency)} · 피벗 ${formatMoney(pivot, currency)} · 손절 ${formatMoney(stopPrice, currency)} · RS ${item.rs_rating}${rsMeta}`;

  const chartDatasets = [
    {
      label: "볼린저 상단 (+2σ)",
      data: safeSeries(c.bb_upper),
      borderColor: "rgba(96, 165, 250, 0.45)",
      borderWidth: 1,
      pointRadius: 0,
      fill: false,
    },
    {
      label: "볼린저 하단 (-2σ)",
      data: safeSeries(c.bb_lower),
      borderColor: "rgba(96, 165, 250, 0.45)",
      backgroundColor: "rgba(96, 165, 250, 0.08)",
      borderWidth: 1,
      pointRadius: 0,
      fill: "-1",
    },
    {
      label: "볼린저 중심선 (20일)",
      data: safeSeries(c.bb_mid),
      borderColor: "rgba(251, 191, 36, 0.72)",
      borderWidth: 1.2,
      borderDash: [4, 4],
      pointRadius: 0,
      fill: false,
    },
    {
      label: isWeekly ? "10주선 (50일선)" : "50일 이동평균선",
      data: safeSeries(c.ma50),
      borderColor: "#f97316",
      borderWidth: 2.0,
      pointRadius: 0,
      fill: false,
    },
    {
      label: isWeekly ? "40주선 (200일선)" : "200일 이동평균선",
      data: safeSeries(c.ma200),
      borderColor: "#a855f7",
      borderWidth: 1.8,
      pointRadius: 0,
      fill: false,
    },
    {
      label: hasOHLC ? `${tfLabel} 캔들 (종가)` : "종가",
      data: safeSeries(c.close),
      borderColor: hasOHLC ? "rgba(0,0,0,0)" : "#f8fafc",
      backgroundColor: candleUp,
      borderWidth: hasOHLC ? 0 : 2.2,
      pointRadius: 0,
      tension: 0.1,
      fill: false,
    },
    {
      label: "피벗가 (돌파선)",
      data: pivot > 0 ? Array(n).fill(pivot) : Array(n).fill(null),
      borderColor: "#34d399",
      borderWidth: 1.3,
      borderDash: [6, 4],
      pointRadius: 0,
      fill: false,
    },
    {
      label: "손절가 (-7%)",
      data: stopPrice > 0 ? Array(n).fill(stopPrice) : Array(n).fill(null),
      borderColor: "#f87171",
      borderWidth: 1.3,
      borderDash: [6, 4],
      pointRadius: 0,
      fill: false,
    },
  ];
  if (targetLineEnabled && target20Price > 0) {
    chartDatasets.push({
      label: "익절 목표 (+20%)",
      data: Array(n).fill(target20Price),
      borderColor: "#f59e0b",
      borderWidth: 1.3,
      borderDash: [5, 5],
      pointRadius: 0,
      fill: false,
    });
  }
  if (hasRS) {
    // 윌리엄 오닐 정석 RS 0 ~ 99 스케일로 정규화 (최신 값 = 실제 RS 점수)
    const validRs = c.rs_line.filter((v) => v !== null && v !== undefined && Number(v) > 0).map(Number);
    const lastRawRs = validRs.length ? validRs[validRs.length - 1] : 100;
    const targetRs = Math.max(1, Math.min(99, Number(item.rs_rating || 50)));
    const scaledRs = c.rs_line.map((v) => {
      if (v === null || v === undefined || Number(v) <= 0) return null;
      const ratio = Number(v) / lastRawRs;
      return Math.round(Math.max(1, Math.min(99, targetRs * ratio)) * 10) / 10;
    });
    chartDatasets.push({
      label: c.rs_new_high ? "⭐ RS 라인 (0~99 · 신고가!)" : "RS 라인 (0~99)",
      data: scaledRs,
      yAxisID: "yRS",
      borderColor: "#38bdf8",
      borderWidth: 1.8,
      pointRadius: 0,
      tension: 0.15,
      fill: false,
    });
  }

  // ✚ HTS/TradingView 스타일 마우스 십자선(캔들 ↔ 거래량 1:1 양방향 동기화) 플러그인
  const makeCrosshairPlugin = (datesArr, formatYFn, getPeerChartFn, syncSeriesArr) => ({
    id: "crosshairPlugin",
    afterEvent(chart, args) {
      const ev = args.event;
      if (!ev) return;
      const peer = typeof getPeerChartFn === "function" ? getPeerChartFn() : null;
      const clearSync = () => {
        if (peer && peer._syncIdx != null) {
          peer._syncIdx = null;
          peer.draw();
        }
      };
      if (ev.type === "mouseout" || ev.type === "touchend") {
        if (chart._xhair) {
          chart._xhair = null;
          args.changed = true;
        }
        clearSync();
        return;
      }
      const { chartArea, scales: { x } } = chart;
      if (!chartArea || !x) return;
      if (ev.x >= chartArea.left && ev.x <= chartArea.right && ev.y >= chartArea.top && ev.y <= chartArea.bottom) {
        chart._xhair = { x: ev.x, y: ev.y };
        chart._syncIdx = null;
        args.changed = true;
        if (peer) {
          const rawIdx = Math.round(x.getValueForPixel(ev.x));
          const idx = Math.max(0, Math.min(datesArr.length - 1, Number.isFinite(rawIdx) ? rawIdx : 0));
          if (peer._syncIdx !== idx) {
            peer._syncIdx = idx;
            peer._xhair = null;
            peer.draw();
          }
        }
      } else {
        if (chart._xhair) {
          chart._xhair = null;
          args.changed = true;
        }
        clearSync();
      }
    },
    afterDatasetsDraw(chart) {
      const pos = chart._xhair;
      const syncIdx = chart._syncIdx;
      if (!pos && (syncIdx === null || syncIdx === undefined)) return;
      const { ctx: g, chartArea, scales: { x, y } } = chart;
      if (!x || !y) return;

      let idx, cy, priceText;
      if (pos) {
        const rawIdx = Math.round(x.getValueForPixel(pos.x));
        idx = Math.max(0, Math.min(datesArr.length - 1, Number.isFinite(rawIdx) ? rawIdx : 0));
        cy = Math.max(chartArea.top, Math.min(chartArea.bottom, pos.y));
        const yVal = y.getValueForPixel(cy);
        priceText = Number.isFinite(yVal) ? formatYFn(yVal) : "";
      } else {
        idx = Math.max(0, Math.min(datesArr.length - 1, syncIdx));
        const sv = Array.isArray(syncSeriesArr) ? Number(syncSeriesArr[idx]) : NaN;
        if (Number.isFinite(sv) && sv > 0) {
          cy = Math.max(chartArea.top, Math.min(chartArea.bottom, y.getPixelForValue(sv)));
          priceText = formatYFn(sv);
        } else {
          cy = null;
          priceText = "";
        }
      }

      const cx = x.getPixelForValue(idx);
      const dateText = datesArr[idx] || "";

      g.save();
      g.strokeStyle = "rgba(148, 163, 184, 0.78)";
      g.lineWidth = 1;
      g.setLineDash([4, 4]);
      // 수직 점선 (양 차트 동일 날짜로 수직 관통!)
      g.beginPath();
      g.moveTo(cx, chartArea.top);
      g.lineTo(cx, chartArea.bottom);
      g.stroke();
      // 수평 점선
      if (cy !== null) {
        g.beginPath();
        g.moveTo(chartArea.left, cy);
        g.lineTo(chartArea.right, cy);
        g.stroke();
      }
      g.setLineDash([]);

      g.font = "bold 11px sans-serif";
      g.textBaseline = "middle";

      // 좌측 Y축 가격/거래량 라벨 박스
      if (priceText && cy !== null) {
        const pw = g.measureText(priceText).width + 12;
        const ph = 19;
        const px = Math.max(2, chartArea.left - pw - 4);
        const py = Math.max(chartArea.top, Math.min(chartArea.bottom - ph, cy - ph / 2));
        g.fillStyle = "#0ea5e9";
        g.fillRect(px, py, pw, ph);
        g.fillStyle = "#020617";
        g.fillText(priceText, px + 6, py + ph / 2);
      }

      // 하단 X축 거래날짜 라벨 박스
      if (dateText) {
        const dw = g.measureText(dateText).width + 14;
        const dh = 19;
        const dx = Math.max(chartArea.left, Math.min(chartArea.right - dw, cx - dw / 2));
        const dy = chartArea.bottom + 3;
        g.fillStyle = "#0ea5e9";
        g.fillRect(dx, dy, dw, dh);
        g.fillStyle = "#020617";
        g.fillText(dateText, dx + 7, dy + dh / 2);
      }
      g.restore();
    },
  });

  // 🎯 왼쪽 Y축에 익절(+20%, 금색) · 피벗(녹색) · 손절(빨강) · 현재가(파랑) 고정 배지 표시
  const pivotStopYAxisPlugin = {
    id: "pivotStopYAxisPlugin",
    afterDatasetsDraw(chart) {
      const { ctx: g, chartArea, scales: { y } } = chart;
      if (!chartArea || !y) return;

      const fmtTag = (v) =>
        currency === "PT"
          ? `${v.toLocaleString("en-US", { maximumFractionDigits: 1 })}p`
          : currency === "KRW"
          ? Math.round(v).toLocaleString("ko-KR")
          : `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

      const tags = [];
      const addTag = (val, bg, fg, prio) => {
        if (!val || val <= 0) return;
        const py = y.getPixelForValue(val);
        if (Number.isFinite(py) && py >= chartArea.top - 10 && py <= chartArea.bottom + 10) {
          tags.push({
            rawY: Math.max(chartArea.top + 9, Math.min(chartArea.bottom - 9, py)),
            text: fmtTag(val),
            bg,
            fg,
            prio,
          });
        }
      };

      const curP = Number(item.current_price || (c.close && c.close[n - 1]) || 0);
      if (!item.is_index) {
        if (targetLineEnabled && target20Price > 0) addTag(target20Price, "#f59e0b", "#020617", 1);
        addTag(pivot, "#10b981", "#022c22", 2);
        addTag(stopPrice, "#ef4444", "#ffffff", 3);
      }
      addTag(curP, "#38bdf8", "#020617", 4);
      if (!tags.length) return;

      // 위→아래 정렬 후 겹치지 않게 최소 18px 간격 확보
      tags.sort((a, b) => a.rawY - b.rawY);
      const minGap = 18;
      for (let k = 1; k < tags.length; k++) {
        if (tags[k].rawY - tags[k - 1].rawY < minGap) {
          tags[k].rawY = tags[k - 1].rawY + minGap;
        }
      }
      if (tags[tags.length - 1].rawY > chartArea.bottom - 9) {
        tags[tags.length - 1].rawY = chartArea.bottom - 9;
        for (let k = tags.length - 2; k >= 0; k--) {
          if (tags[k + 1].rawY - tags[k].rawY < minGap) {
            tags[k].rawY = Math.max(chartArea.top + 9, tags[k + 1].rawY - minGap);
          }
        }
      }

      g.save();
      g.font = "bold 10.5px sans-serif";
      g.textAlign = "right";
      g.textBaseline = "middle";
      const boxH = 16.5;
      const rightX = chartArea.left - 4;
      tags.forEach((t) => {
        const tw = g.measureText(t.text).width + 9;
        const boxW = Math.min(chartArea.left - 5, Math.max(50, tw));
        const bx = Math.max(1, rightX - boxW);
        const by = t.rawY - boxH / 2;
        g.fillStyle = t.bg;
        if (g.roundRect) {
          g.beginPath();
          g.roundRect(bx, by, boxW, boxH, 3);
          g.fill();
        } else {
          g.fillRect(bx, by, boxW, boxH);
        }
        g.fillStyle = t.fg;
        g.fillText(t.text, rightX - 4, t.rawY + 0.5);
      });
      g.restore();
    },
  };

  // 🟢 건전 눌림목 · ⚡ 포켓피벗 · 🔴 투매 이탈 · 🚀 지수 FTD/분배일 자동 표시 플러그인
  const pullbackMarkerPlugin = {
    id: "pullbackMarkerPlugin",
    afterDatasetsDraw(chart) {
      if (!patternOverlayEnabled || !hasOHLC) return;
      const { ctx: g, scales: { x, y }, chartArea } = chart;
      if (!x || !y || !chartArea) return;

      // 🚀 지수 차트일 때: FTD(추세전환일) 초록 배지 + 최근 분배일 빨간 점 표시
      if (item.is_index) {
        const ftdInfo = detectIndexFtdAndDist(item.chart);
        const mapDateToIdx = (dt) => {
          if (!isWeekly) return c.dates.indexOf(dt);
          // 주봉일 때는 해당 날짜가 속한 주(가장 가까운 이후/동일 주봉 마감일)로 매핑
          let best = -1;
          for (let k = 0; k < c.dates.length; k++) {
            if (c.dates[k] >= dt) { best = k; break; }
          }
          return best >= 0 ? best : c.dates.length - 1;
        };
        g.save();
        // 최근 25거래일 분배일 빨간 점
        ftdInfo.distDates.forEach((dt) => {
          const idx = mapDateToIdx(dt);
          if (idx < 0 || idx >= n) return;
          const cx = x.getPixelForValue(idx);
          const py = y.getPixelForValue(Number(c.high[idx] || c.close[idx] || 0));
          if (!Number.isFinite(cx) || !Number.isFinite(py)) return;
          g.beginPath();
          g.fillStyle = "#ef4444";
          g.arc(cx, Math.max(chartArea.top + 5, py - 6), 3.2, 0, Math.PI * 2);
          g.fill();
        });
        // FTD 초록 배지 (최근 3개)
        g.font = "bold 10.5px sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        const seenIdx = new Set();
        ftdInfo.ftdDates.slice(-3).forEach((dt) => {
          const idx = mapDateToIdx(dt);
          if (idx < 0 || idx >= n || seenIdx.has(idx)) return;
          seenIdx.add(idx);
          const cx = x.getPixelForValue(idx);
          const py = y.getPixelForValue(Number(c.low[idx] || c.close[idx] || 0));
          if (!Number.isFinite(cx) || !Number.isFinite(py)) return;
          const txt = `🚀 FTD ${dt.slice(5)}`;
          const tw = g.measureText(txt).width + 10;
          const th = 17;
          const bx = Math.max(chartArea.left + 2, Math.min(chartArea.right - tw - 2, cx - tw / 2));
          const by = Math.min(chartArea.bottom - th - 2, py + 8);
          g.fillStyle = "#22c55e";
          if (g.roundRect) {
            g.beginPath();
            g.roundRect(bx, by, tw, th, 4);
            g.fill();
          } else {
            g.fillRect(bx, by, tw, th);
          }
          g.fillStyle = "#022c22";
          g.fillText(txt, bx + tw / 2, by + th / 2 + 0.5);
        });
        g.restore();
        return;
      }

      const vols = c.volume || [];
      const volMas = c.vol_ma50 || [];
      const ma50s = c.ma50 || [];
      const markers = [];
      const minGap = isWeekly ? 4 : 16;

      // 1) 10주선(50일선) 근처 지지 + 저거래량 건전 눌림목 (과거 포함 최대 2개)
      let lastAdded = -999;
      for (let i = isWeekly ? 4 : 15; i < n - 1; i++) {
        const cl = Number(c.close[i] || 0);
        const op = Number(c.open[i] || 0);
        const lo = Number(c.low[i] || cl);
        const ma = Number(ma50s[i] || 0);
        const prevMa = Number(ma50s[Math.max(0, i - (isWeekly ? 3 : 10))] || 0);
        const v = Number(vols[i] || 0);
        const vm = Number(volMas[i] || 0);
        if (cl <= 0 || ma <= 0 || prevMa <= 0 || vm <= 0) continue;
        if (ma < prevMa * 1.005) continue; // 상승 추세 50일선만
        const nearMa = lo <= ma * 1.035 && cl >= ma * 0.965;
        const isPullbackBar = cl <= op * 1.005 || cl < Number(c.close[i - 1] || cl);
        const lowVol = v > 0 && v <= vm * 0.96;
        if (nearMa && isPullbackBar && lowVol && i - lastAdded >= minGap) {
          markers.push({ i, price: lo, text: "▲ 50일 눌림", bg: "rgba(16, 185, 129, 0.92)", fg: "#022c22", pos: "below" });
          lastAdded = i;
        }
      }
      // 과거 마커는 최근 2개만 유지해 차트 깔끔하게
      const pastPullbacks = markers.slice(-2);

      // 1-2) ⚡ 포켓 피벗 (Pocket Pivot: 50일선 위 반등 양봉 + 직전 10일/6주 최대 하락 거래량 초과)
      const ppMarkers = [];
      const ppLookback = isWeekly ? 6 : 10;
      const ppMinGap = isWeekly ? 5 : 18;
      let lastPp = -999;
      for (let i = ppLookback + 1; i < n; i++) {
        const cl = Number(c.close[i] || 0);
        const op = Number(c.open[i] || 0);
        const hi = Number(c.high[i] || cl);
        const lo = Number(c.low[i] || cl);
        const prevCl = Number(c.close[i - 1] || 0);
        const ma = Number(ma50s[i] || 0);
        const v = Number(vols[i] || 0);
        const vm = Number(volMas[i] || 0);
        if (cl <= 0 || ma <= 0 || v <= 0 || vm <= 0) continue;
        // 조건 1: 확실한 상승 양봉 + 50일선 위 (너무 과열되지 않은 50일선 +18% 이내 출발)
        if (!(cl > op && cl > prevCl * 1.015 && cl >= ma * 0.99 && lo <= ma * 1.18)) continue;
        // 조건 2: 직전 N봉 중 최대 하락(파란) 거래량보다 오늘 빨간 거래량이 더 크고 평균선 이상!
        let maxDownVol = 0;
        for (let k = i - ppLookback; k < i; k++) {
          const kc = Number(c.close[k] || 0);
          const ko = Number(c.open[k] || kc);
          const kPrev = Number(c.close[Math.max(0, k - 1)] || kc);
          if (kc < ko || kc < kPrev) {
            const kv = Number(vols[k] || 0);
            if (kv > maxDownVol) maxDownVol = kv;
          }
        }
        if (maxDownVol > 0 && v > maxDownVol && v >= vm * 1.05 && i - lastPp >= ppMinGap) {
          ppMarkers.push({ i, price: lo, text: "⚡ 포켓피벗", bg: "#a855f7", fg: "#ffffff", pos: "below" });
          lastPp = i;
        }
      }
      const recentPPs = ppMarkers.slice(-2);

      // 1-3) 🔒 윌리엄 오닐 '3주 타이트 (3 Weeks Tight)' 패턴 (주봉 기준 연속 3주 종가가 ±1.8% 이내 밀집 + 50일선 위)
      const tightMarkers = [];
      if (isWeekly && n >= 6) {
        let lastTight = -99;
        for (let i = 4; i < n; i++) {
          const c0 = Number(c.close[i - 2] || 0);
          const c1 = Number(c.close[i - 1] || 0);
          const c2 = Number(c.close[i] || 0);
          const ma = Number(ma50s[i] || 0);
          if (c0 <= 0 || c1 <= 0 || c2 <= 0) continue;
          if (ma > 0 && c2 < ma * 0.99) continue; // 50일선(10주선) 위 상승 추세만
          const maxC = Math.max(c0, c1, c2);
          const minC = Math.min(c0, c1, c2);
          const spreadPct = ((maxC - minC) / minC) * 100;
          if (spreadPct <= 1.8 && i - lastTight >= 5) {
            const hi3 = Math.max(Number(c.high[i - 2] || c0), Number(c.high[i - 1] || c1), Number(c.high[i] || c2));
            tightMarkers.push({ i: i - 1, price: hi3, text: "🔒 3주타이트", bg: "#eab308", fg: "#020617", pos: "above" });
            lastTight = i;
          }
        }
      }
      const recentTights = tightMarkers.slice(-2);

      // 2) 최신 봉(마지막 주/일) 건전 눌림목 vs 투매 이탈 판정
      const li = n - 1;
      const lCl = Number(c.close[li] || 0);
      const lOp = Number(c.open[li] || 0);
      const lLo = Number(c.low[li] || lCl);
      const lHi = Number(c.high[li] || lCl);
      const lPrevCl = Number(c.close[Math.max(0, li - 1)] || lCl);
      const lMa = Number(ma50s[li] || 0);
      const lV = Number(vols[li] || 0);
      const lVm = Number(volMas[li] || 0);
      const isDown = lCl < lOp || lCl < lPrevCl;
      const finalMarkers = [...pastPullbacks, ...recentPPs, ...recentTights];

      if (lCl > 0 && lVm > 0 && isDown) {
        if (lV < lVm * 0.96 && (lMa <= 0 || lCl >= lMa * 0.97) && (pivot <= 0 || lCl >= pivot * 0.88)) {
          finalMarkers.push({ i: li, price: lLo, text: "🟢 건전 눌림목", bg: "#10b981", fg: "#022c22", pos: "below" });
        } else if (lV >= lVm * 1.03 && pivot > 0 && lCl < pivot * 0.91) {
          finalMarkers.push({ i: li, price: lHi, text: "🔴 투매 이탈", bg: "#ef4444", fg: "#ffffff", pos: "above" });
        }
      }
      if (!finalMarkers.length) return;

      g.save();
      g.font = "bold 10.5px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      const placedBoxes = Array.isArray(chart._labelBoxes) ? [...chart._labelBoxes] : [];
      const overlaps = (a, b) =>
        a.x < b.x + b.w + 3 && a.x + a.w + 3 > b.x && a.y < b.y + b.h + 3 && a.y + a.h + 3 > b.y;

      finalMarkers.forEach((mk) => {
        const cx = x.getPixelForValue(mk.i);
        const py = y.getPixelForValue(mk.price);
        if (!Number.isFinite(cx) || !Number.isFinite(py)) return;
        const tw = g.measureText(mk.text).width + 10;
        const th = 17;
        const bx = Math.max(chartArea.left + 2, Math.min(chartArea.right - tw - 2, cx - tw / 2));
        let by = mk.pos === "below"
          ? Math.min(chartArea.bottom - th - 2, py + 7)
          : Math.max(chartArea.top + 2, py - th - 7);

        // 기존 패턴 라벨·다른 배지와 겹치면 자동으로 위/아래로 비켜서 배치
        const dir = mk.pos === "below" ? 1 : -1;
        for (let tries = 0; tries < 6; tries++) {
          const box = { x: bx, y: by, w: tw, h: th };
          if (!placedBoxes.some((pb) => overlaps(box, pb))) break;
          by += dir * (th + 4);
          if (by < chartArea.top + 2) by = chartArea.top + 2 + tries * (th + 4);
          if (by > chartArea.bottom - th - 2) by = Math.max(chartArea.top + 2, py - th - 7 - tries * (th + 4));
        }
        placedBoxes.push({ x: bx, y: by, w: tw, h: th });

        g.fillStyle = mk.bg;
        if (g.roundRect) {
          g.beginPath();
          g.roundRect(bx, by, tw, th, 4);
          g.fill();
        } else {
          g.fillRect(bx, by, tw, th);
        }
        g.fillStyle = mk.fg;
        g.fillText(mk.text, bx + tw / 2, by + th / 2 + 0.5);
      });
      g.restore();
    },
  };

  const priceCrosshairPlugin = makeCrosshairPlugin(c.dates, (v) => formatMoney(v, currency), () => volumeChart, c.close);
  const volCrosshairPlugin = makeCrosshairPlugin(
    c.dates,
    (v) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(2)}M` : v >= 1_000 ? `${Math.round(v / 1_000)}K` : `${Math.round(v)}`),
    () => stockChart,
    c.volume
  );

  stockChart = new Chart(ctx, {
    type: "line",
    plugins: [candlestickPlugin, patternOverlayPlugin, pullbackMarkerPlugin, pivotStopYAxisPlugin, priceCrosshairPlugin],
    data: {
      labels: c.dates,
      datasets: chartDatasets,
    },
    options: {
      animation: false,
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: {
          labels: { color: "#d1d5db", boxWidth: 14, font: { size: 11 } },
        },
        tooltip: {
          displayColors: false,
          padding: 8,
          filter: () => false,
          callbacks: {
            beforeBody(items) {
              if (!items.length) return [];
              const idx = items[0].dataIndex;
              if (!hasOHLC) {
                const cl = c.close[idx];
                return cl != null ? [`종가: ${formatMoney(cl, currency)}`] : [];
              }
              const o = c.open[idx], h = c.high[idx], l = c.low[idx], cl = c.close[idx];
              if (o == null || h == null || l == null || cl == null) return [];
              const chg = o > 0 ? ((cl - o) / o * 100).toFixed(2) : "0.00";
              return [
                `종가: ${formatMoney(cl, currency)} (${cl >= o ? "+" : ""}${chg}%)`,
                `시 ${formatMoney(o, currency)} · 고 ${formatMoney(h, currency)} · 저 ${formatMoney(l, currency)}`,
              ];
            },
          },
        },
      },
      scales: {
        x: {
          offset: true,
          ticks: { color: "#9ca3af", maxTicksLimit: 8 },
          grid: { color: "#1f2937" },
        },
        y: {
          type: logScaleEnabled ? "logarithmic" : "linear",
          min: logScaleEnabled && Number.isFinite(minY) && minY > 0 ? minY * 0.94 : undefined,
          max: logScaleEnabled && Number.isFinite(maxY) && maxY > 0 ? maxY * 1.06 : undefined,
          suggestedMin: !logScaleEnabled && Number.isFinite(minY) ? minY - padY : undefined,
          suggestedMax: !logScaleEnabled && Number.isFinite(maxY) ? maxY + padY : undefined,
          afterFit(scale) { scale.width = 74; },
          ticks: {
            color: "#9ca3af",
            maxTicksLimit: 8,
            callback(value) {
              const v = Number(value);
              if (!Number.isFinite(v)) return "";
              if (currency === "PT") {
                return `${v.toLocaleString("en-US", { maximumFractionDigits: 1 })}p`;
              }
              return currency === "KRW"
                ? Math.round(v).toLocaleString("ko-KR")
                : `$${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
            },
          },
          grid: { color: "#1f2937" },
        },
        yRS: {
          type: "linear",
          position: "right",
          min: 0,
          max: 99,
          display: hasRS,
          afterFit(scale) { if (hasRS) scale.width = 52; },
          grid: { drawOnChartArea: false },
          ticks: {
            color: "#38bdf8",
            stepSize: 20,
            callback: (v) => `RS ${Math.min(99, Math.round(Number(v)))}`,
          },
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
  const safeVol = (arr) => (arr || []).map((v) => (logScaleEnabled && (v === null || Number(v) <= 0) ? null : v));
  const posVols = (c.volume || []).filter((v) => v !== null && Number(v) > 0).map(Number);
  const minVol = posVols.length ? Math.min(...posVols) : 1;

  volumeChart = new Chart(vCtx, {
    plugins: [volCrosshairPlugin],
    data: {
      labels: c.dates,
      datasets: [
        {
          type: "bar",
          label: isWeekly ? "주간 거래량" : "일별 거래량",
          data: safeVol(c.volume),
          backgroundColor: barColors,
          borderRadius: 2,
          order: 2,
        },
        {
          type: "line",
          label: isWeekly ? "10주 평균 거래량" : "50일 평균 거래량",
          data: safeVol(c.vol_ma50),
          borderColor: "#fbbf24",
          borderWidth: 1.6,
          pointRadius: 0,
          tension: 0.1,
          order: 1,
        },
      ],
    },
    options: {
      animation: false,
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
          offset: true,
          ticks: { color: "#9ca3af", maxTicksLimit: 8 },
          grid: { display: false },
        },
        y: {
          type: logScaleEnabled ? "logarithmic" : "linear",
          min: logScaleEnabled ? Math.max(1, minVol * 0.65) : undefined,
          afterFit(scale) { scale.width = 74; },
          ticks: {
            color: "#9ca3af",
            maxTicksLimit: 4,
            callback: (v) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1_000 ? `${Math.round(v / 1_000)}K` : Math.round(v)),
          },
          grid: { color: "#1f2937" },
        },
        ySpacer: {
          type: "linear",
          position: "right",
          display: hasRS,
          afterFit(scale) { if (hasRS) scale.width = 52; },
          grid: { display: false },
          border: { display: false },
          ticks: { display: false },
        },
      },
    },
  });
}

function renderEquityChart(history, currency) {
  const ctx = document.getElementById("equityChart").getContext("2d");
  if (equityChart) equityChart.destroy();

  const isKRW = currency === "KRW";
  const labels = history.map((h) => h.date);
  const rawValues = history.map((h) => Number(h.equity || 0));
  const values = isKRW ? rawValues.map((v) => Math.round((v / 10000) * 10) / 10) : rawValues;
  const minVal = values.length ? Math.min(...values) : (isKRW ? 1000 : 10000);
  const maxVal = values.length ? Math.max(...values) : (isKRW ? 1000 : 10000);
  const yMinKRW = Math.floor((minVal - 20) / 10) * 10;
  const yMaxKRW = Math.ceil((maxVal + 20) / 10) * 10;

  equityChart = new Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [{
        label: isKRW ? "총 평가자산 (만원)" : `총 평가자산 (${currency})`,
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
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label(ctxItem) {
              const idx = ctxItem.dataIndex;
              if (isKRW) {
                const man = Number(values[idx] || 0).toLocaleString("ko-KR", { maximumFractionDigits: 1 });
                return `총 평가자산: ${man}만원 (${Math.round(rawValues[idx] || 0).toLocaleString("ko-KR")}원)`;
              }
              return `총 평가자산: $${Number(rawValues[idx] || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
            },
          },
        },
      },
      scales: {
        x: { ticks: { color: "#9ca3af" }, grid: { color: "#1f2937" } },
        y: {
          min: isKRW ? yMinKRW : undefined,
          max: isKRW ? yMaxKRW : undefined,
          ticks: {
            color: "#9ca3af",
            stepSize: isKRW ? 10 : undefined,
            callback(v) {
              const n = Number(v);
              if (!Number.isFinite(n)) return "";
              return isKRW
                ? `${Math.round(n).toLocaleString("ko-KR")}만원`
                : `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
            },
          },
          grid: { color: "#1f2937" },
        },
      },
    },
  });
}

async function fetchLatestData() {
  try {
    const ts = Date.now();
    const [res, krRes] = await Promise.all([
      fetch(`data/dashboard_data.json?t=${ts}`, { cache: "no-store" }),
      fetch(`data/kr_all_stocks.json?t=${ts}`, { cache: "no-store" }).catch(() => null),
    ]);
    if (krRes && krRes.ok) {
      const krArr = await krRes.json();
      if (Array.isArray(krArr) && krArr.length > 0) {
        window.ONEIL_KR_ALL_STOCKS = krArr;
        krAllMapCache = null;
      }
    }
    if (res.ok) {
      dashboardData = await res.json();
      renderMarket(activeMarket);
      if (currentUser && currentUser.id) {
        savePortfolioToCloud().then(() => renderLeaderboard());
      }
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

// 📅 일봉 / 주봉(Weekly) 차트 전환 버튼
const tfBtn = document.getElementById("btn-timeframe");
if (tfBtn) {
  const syncTfLabel = () => {
    tfBtn.textContent = chartTimeframe === "W" ? "📆 주봉 보기" : "📅 일봉 보기";
    tfBtn.style.borderColor = chartTimeframe === "W" ? "#a855f7" : "#64748b";
    tfBtn.style.color = chartTimeframe === "W" ? "#e9d5ff" : "#cbd5e1";
  };
  syncTfLabel();
  tfBtn.addEventListener("click", () => {
    chartTimeframe = chartTimeframe === "W" ? "D" : "W";
    localStorage.setItem("oneil_chart_tf", chartTimeframe);
    syncTfLabel();
    renderMarket(activeMarket);
  });
}

// 📈 로그 스케일 ON/OFF 토글 버튼 (오닐 정석: 기본 ON)
const logScaleBtn = document.getElementById("btn-log-scale");
if (logScaleBtn) {
  const syncLogLabel = () => {
    logScaleBtn.textContent = logScaleEnabled ? "📈 로그 스케일 ON" : "📏 선형 스케일";
    logScaleBtn.style.borderColor = logScaleEnabled ? "#38bdf8" : "#64748b";
    logScaleBtn.style.color = logScaleEnabled ? "#7dd3fc" : "#94a3b8";
  };
  syncLogLabel();
  logScaleBtn.addEventListener("click", () => {
    logScaleEnabled = !logScaleEnabled;
    localStorage.setItem("oneil_log_scale", String(logScaleEnabled));
    syncLogLabel();
    renderMarket(activeMarket);
  });
}

// 🎯 +20% 익절 목표선 토글 버튼
const targetLineBtn = document.getElementById("btn-target-line");
if (targetLineBtn) {
  const syncTargetLabel = () => {
    targetLineBtn.textContent = targetLineEnabled ? "🎯 +20% 익절선 ON" : "🎯 +20% 익절선 OFF";
    targetLineBtn.style.borderColor = targetLineEnabled ? "#f59e0b" : "#64748b";
    targetLineBtn.style.color = targetLineEnabled ? "#fcd34d" : "#94a3b8";
  };
  syncTargetLabel();
  targetLineBtn.addEventListener("click", () => {
    targetLineEnabled = !targetLineEnabled;
    localStorage.setItem("oneil_target_line", String(targetLineEnabled));
    syncTargetLabel();
    renderMarket(activeMarket);
  });
}

// ⭐ 내 관심종목 (찜하기) — PC·스마트폰 클라우드 자동 동기화
function getFavList(marketKey) {
  if (!simState[marketKey]) return [];
  if (!Array.isArray(simState[marketKey].favorites)) simState[marketKey].favorites = [];
  return simState[marketKey].favorites;
}

function toggleFavoriteStock(marketKey, sym) {
  if (!sym) return;
  const list = getFavList(marketKey);
  const idx = list.indexOf(sym);
  if (idx >= 0) list.splice(idx, 1);
  else list.unshift(sym);
  if (list.length > 15) list.length = 15;
  saveSimState();
  renderMarket(activeMarket);
}

function renderFavoritesBar(marketKey, m, activeItem) {
  const favBtn = document.getElementById("btn-fav-stock");
  const bar = document.getElementById("fav-stocks-bar");
  const list = getFavList(marketKey);
  const curSym = activeItem ? activeItem.symbol : selectedSymbol;

  if (favBtn) {
    if (!activeItem || activeItem.is_index) {
      favBtn.style.display = "none";
    } else {
      favBtn.style.display = "";
      const isFav = list.includes(curSym);
      favBtn.textContent = isFav ? "⭐ 찜 완료" : "☆ 찜하기";
      favBtn.style.background = isFav ? "rgba(250,204,21,0.18)" : "";
      favBtn.style.borderColor = isFav ? "#facc15" : "#64748b";
      favBtn.style.color = isFav ? "#fde047" : "#cbd5e1";
    }
  }

  if (!bar) return;
  if (!list.length || !m) {
    bar.style.display = "none";
    bar.innerHTML = "";
    return;
  }
  const allItems = [...(m.watchlist || []), ...(m.index_charts || [])];
  const cur = m.currency || (marketKey === "kr" ? "KRW" : "USD");
  const chips = list.map((sym) => {
    const found = allItems.find((w) => w.symbol === sym);
    const label = found ? `${found.name || sym} (${sym})` : sym;
    const priceStr = found ? ` · ${formatMoney(found.current_price, cur)}` : "";
    const activeStyle = sym === curSym
      ? "background:rgba(250,204,21,0.24);border-color:#facc15;color:#fef08a;"
      : "background:rgba(15,23,42,0.85);border-color:#334155;color:#e2e8f0;";
    return `<span style="display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;border:1px solid;cursor:pointer;font-weight:700;${activeStyle}" data-fav-jump="${sym}">⭐ ${label}${priceStr}<span data-fav-del="${sym}" title="찜 해제" style="color:#94a3b8;margin-left:2px;font-weight:900;">×</span></span>`;
  }).join("");

  bar.style.display = "flex";
  bar.innerHTML = `<span style="color:#fde047;font-weight:800;white-space:nowrap;">⭐ 내 관심종목:</span>${chips}`;
  bar.querySelectorAll("[data-fav-jump]").forEach((el) => {
    el.addEventListener("click", (ev) => {
      const delSym = ev.target && ev.target.getAttribute("data-fav-del");
      if (delSym) {
        ev.stopPropagation();
        toggleFavoriteStock(marketKey, delSym);
        return;
      }
      const sym = el.getAttribute("data-fav-jump");
      const target = allItems.find((w) => w.symbol === sym);
      if (target) {
        selectedSymbol = sym;
        customOrderItem = null;
        renderMarket(activeMarket);
      }
    });
  });
}

const favStockBtn = document.getElementById("btn-fav-stock");
if (favStockBtn) {
  favStockBtn.addEventListener("click", () => {
    if (selectedSymbol) toggleFavoriteStock(activeMarket, selectedSymbol);
  });
}

// 🧠 오닐 1초 자동 진단 한 줄 카드 (실적 + 50일선 + 거래량 + 과열 + 시장 종합)
function renderOneilVerdict(item, m, c, currency) {
  const el = document.getElementById("oneil-verdict-bar");
  if (!el || !item || !c || !c.close || !c.close.length) {
    if (el) el.style.display = "none";
    return;
  }

  const len = c.close.length;
  const curP = Number(item.current_price || c.close[len - 1] || 0);
  const ma50Last = Number((c.ma50 && c.ma50[len - 1]) || 0);
  const ma200Last = Number((c.ma200 && c.ma200[len - 1]) || 0);
  const vLast = Number((c.volume && c.volume[len - 1]) || 0);
  const vmLast = Number((c.vol_ma50 && c.vol_ma50[len - 1]) || 0);
  const opLast = Number((c.open && c.open[len - 1]) || curP);
  const prevCl = Number(c.close[Math.max(0, len - 2)] || curP);
  const isDown = curP < opLast || curP < prevCl;

  let tone = "warn"; // good | warn | danger
  let msg = "";

  if (item.is_index) {
    const below50 = ma50Last > 0 && curP < ma50Last;
    const below200 = ma200Last > 0 && curP < ma200Last;
    const heavySell = isDown && vmLast > 0 && vLast >= vmLast * 0.98;
    if (below50 && below200) {
      tone = "danger";
      msg = `🧠 오닐 1초 지수 진단: 🔴 50일선·200일선 모두 아래${heavySell ? " + 기관 매도 거래량 유입" : ""} — 신규 매수 자제 · 현금 100% 방어 구간!`;
    } else if (below50) {
      tone = "warn";
      msg = `🧠 오닐 1초 지수 진단: 🟡 50일선 아래 조정 중 — 대량 빨간 거래량(FTD)과 50일선 회복 확인 전까지 관망!`;
    } else {
      tone = "good";
      msg = `🧠 오닐 1초 지수 진단: 🟢 50일선 위 우상향 추세 유지 — 1등 주도주(RS 85+ · ROE 19%+) 피벗 돌파 감시!`;
    }
  } else {
    const pivot = Number(item.pivot_price || 0);
    const gapPct = pivot > 0 ? ((curP - pivot) / pivot) * 100 : 0;
    const ma50Dist = ma50Last > 0 ? ((curP - ma50Last) / ma50Last) * 100 : 0;
    const roeVal = item.roe_pct !== null && item.roe_pct !== undefined ? item.roe_pct : item.roe;
    const roe = roeVal !== null && roeVal !== undefined ? Number(roeVal) : null;
    const inst = item.inst_own_pct !== null && item.inst_own_pct !== undefined ? Number(item.inst_own_pct) : null;
    const mktStatus = String((m && m.market_status) || "");
    const isBullMkt = mktStatus.includes("강세") || mktStatus.includes("UPTREND");
    const target20 = pivot > 0 ? formatMoney(pivot * 1.2, currency) : "-";

    if (ma50Dist >= 35) {
      tone = "danger";
      msg = `🧠 오닐 1초 진단: 🔥 초과열 위험 (50일선 대비 +${Math.round(ma50Dist)}%) — 이미 너무 급등해 고점 물릴 위험 극대! 추격 매수 금지!`;
    } else if (roe !== null && roe < 19) {
      tone = "danger";
      msg = `🧠 오닐 1초 진단: ⚠️ 실적 기준 미달 (ROE ${roe}%${inst !== null ? ` · 기관 ${inst}%` : ""}) — 오닐 정석(ROE 19%+) 탈락, 차트가 반등해도 패스!`;
    } else if (isDown && vmLast > 0 && vLast >= vmLast * 1.03 && gapPct < -9) {
      tone = "danger";
      msg = `🧠 오닐 1초 진단: 🔴 기관 투매 · 돌파 실패 (피벗 대비 ${gapPct.toFixed(1)}%) — 평균 이상 매도 거래량 출회, 매수 금지!`;
    } else if (ma50Last > 0 && curP < ma50Last * 0.98) {
      tone = "danger";
      msg = `🧠 오닐 1초 진단: ⬇️ 50일선 아래 약세 추세 — 50일선 회복 및 새 베이스 형성 전까지 관망!`;
    } else if (gapPct >= -10 && gapPct <= 5 && isDown && vmLast > 0 && vLast < vmLast * 0.96) {
      tone = isBullMkt ? "good" : "warn";
      msg = `🧠 오닐 1초 진단: ✅ 1군 관심후보 · 건전 눌림목 (거래량 감소 · RS ${item.rs_rating}) — ${isBullMkt ? `피벗 ${formatMoney(pivot, currency)} 돌파 시 매수 주목 (목표 +20%: ${target20})` : `시장 초록불(🟢) 전환 + 피벗 ${formatMoney(pivot, currency)} 돌파 대기!`}`;
    } else if (gapPct >= 0 && gapPct <= 5) {
      tone = isBullMkt ? "good" : "warn";
      msg = `🧠 오닐 1초 진단: 🎯 피벗 돌파 존 (+${gapPct.toFixed(1)}% · 목표 +20%: ${target20}) — ${isBullMkt ? "거래량 +40% 이상 폭발 시 정석 매수 타점!" : "종목은 좋으나 현재 시장 경고 구간 — 강세장 전환 대기!"}`;
    } else {
      tone = "warn";
      msg = `🧠 오닐 1초 진단: 👀 관망 대기 (피벗 대비 ${gapPct >= 0 ? "+" : ""}${gapPct.toFixed(1)}% · RS ${item.rs_rating}) — 피벗 ${formatMoney(pivot, currency)} 돌파 여부 확인!`;
    }
  }

  const styles = {
    good: { bg: "rgba(16, 185, 129, 0.14)", bd: "rgba(16, 185, 129, 0.5)", fg: "#6ee7b7" },
    warn: { bg: "rgba(250, 204, 21, 0.12)", bd: "rgba(250, 204, 21, 0.45)", fg: "#fde047" },
    danger: { bg: "rgba(239, 68, 68, 0.14)", bd: "rgba(239, 68, 68, 0.5)", fg: "#fca5a5" },
  }[tone];

  el.style.display = "block";
  el.style.background = styles.bg;
  el.style.border = `1px solid ${styles.bd}`;
  el.style.color = styles.fg;
  el.textContent = msg;
}

// 📐 차트 패턴 오버레이 ON/OFF 토글 버튼
const patternBtn = document.getElementById("btn-pattern-toggle");
if (patternBtn) {
  const syncPatternLabel = () => {
    patternBtn.textContent = patternOverlayEnabled ? "📐 패턴 표시 ON" : "📐 패턴 표시 OFF";
    patternBtn.style.borderColor = patternOverlayEnabled ? "#fbbf24" : "#64748b";
    patternBtn.style.color = patternOverlayEnabled ? "#fde68a" : "#94a3b8";
  };
  syncPatternLabel();
  patternBtn.addEventListener("click", () => {
    patternOverlayEnabled = !patternOverlayEnabled;
    localStorage.setItem("oneil_pattern_overlay", String(patternOverlayEnabled));
    syncPatternLabel();
    if (stockChart) stockChart.update("none");
  });
}

// 비상현금 30% 보호 ON/OFF 토글 버튼
const cashLockBtn = document.getElementById("btn-cash-lock");
if (cashLockBtn) {
  const syncCashLockLabel = () => {
    cashLockBtn.textContent = cashReserveLockEnabled ? "🔒 비상현금 30% 보호 ON" : "🔓 비상현금 30% 잠금 해제";
    cashLockBtn.style.borderColor = cashReserveLockEnabled ? "#38bdf8" : "#f59e0b";
    cashLockBtn.style.color = cashReserveLockEnabled ? "#7dd3fc" : "#fde68a";
  };
  syncCashLockLabel();
  cashLockBtn.addEventListener("click", () => {
    cashReserveLockEnabled = !cashReserveLockEnabled;
    localStorage.setItem("oneil_cash_lock_30", String(cashReserveLockEnabled));
    syncCashLockLabel();
    renderMarket(activeMarket);
  });
}

// 자동손절(-7%) ON/OFF 토글 버튼
const autoSlBtn = document.getElementById("btn-auto-sl");
if (autoSlBtn) {
  const syncAutoSlLabel = () => {
    autoSlBtn.textContent = autoStopLossEnabled ? `🛡️ 자동손절(-7%)·익절(+20%) ON` : `⚪ 자동손절·익절 OFF`;
    autoSlBtn.style.borderColor = autoStopLossEnabled ? "#10b981" : "#64748b";
    autoSlBtn.style.color = autoStopLossEnabled ? "#6ee7b7" : "#94a3b8";
  };
  syncAutoSlLabel();
  autoSlBtn.addEventListener("click", () => {
    autoStopLossEnabled = !autoStopLossEnabled;
    localStorage.setItem("oneil_auto_sl", String(autoStopLossEnabled));
    syncAutoSlLabel();
    renderMarket(activeMarket);
  });
}

// 모의투자 주문창 이벤트 바인딩
const simBuyBtn = document.getElementById("btn-sim-buy");
if (simBuyBtn) simBuyBtn.addEventListener("click", executeSimBuy);

const simExportBtn = document.getElementById("btn-sim-export");
if (simExportBtn) {
  simExportBtn.addEventListener("click", () => {
    const today = new Date().toISOString().slice(0, 10);
    const blob = new Blob([JSON.stringify(simState, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `oneil_paper_backup_${today}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
}

const simImportBtn = document.getElementById("btn-sim-import");
const simImportFile = document.getElementById("sim-import-file");
if (simImportBtn && simImportFile) {
  simImportBtn.addEventListener("click", () => simImportFile.click());
  simImportFile.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ""));
        if (!parsed || !parsed.kr || !parsed.us) {
          alert("올바른 오닐 모의투자 백업 파일(.json)이 아닙니다.");
          return;
        }
        simState = parsed;
        saveSimState();
        renderMarket(activeMarket);
        alert("✅ 모의투자 보유종목·거래내역·매매 메모가 성공적으로 복원되었습니다!");
      } catch (err) {
        alert("백업 파일을 읽는 중 오류가 발생했습니다.");
      }
      simImportFile.value = "";
    };
    reader.readAsText(file, "utf-8");
  });
}

const simResetBtn = document.getElementById("btn-sim-reset");
if (simResetBtn) {
  simResetBtn.addEventListener("click", () => {
    const label = activeMarket === "kr" ? "국내주식 1,000만원" : "미국주식 $10,000";
    if (!confirm(`${label} 모의투자 계좌를 초기 상태로 리셋할까요?`)) return;
    simState[activeMarket] = defaultSimMarket(activeMarket);
    saveSimState();
    renderMarket(activeMarket);
  });
}

const simQtyInput = document.getElementById("sim-qty-input");
if (simQtyInput) {
  simQtyInput.addEventListener("input", () => {
    const m = dashboardData && dashboardData[activeMarket];
    if (!m) return;
    const item = getActiveOrderItem(activeMarket);
    updateSimOrderBox(item, m.currency || (activeMarket === "kr" ? "KRW" : "USD"));
  });
}

const simSearchApplyBtn = document.getElementById("btn-sim-search-apply");
if (simSearchApplyBtn) simSearchApplyBtn.addEventListener("click", applyCustomStockSearch);
const simSearchInput = document.getElementById("sim-search-input");
if (simSearchInput) {
  simSearchInput.addEventListener("input", () => renderSearchSuggestions(simSearchInput.value));
  simSearchInput.addEventListener("blur", () => {
    setTimeout(() => {
      const box = document.getElementById("sim-search-suggest");
      if (box) box.style.display = "none";
    }, 150);
  });
  simSearchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const box = document.getElementById("sim-search-suggest");
      if (box) box.style.display = "none";
      applyCustomStockSearch();
    }
  });
}

const simMemoSaveBtn = document.getElementById("btn-sim-memo-save");
if (simMemoSaveBtn) simMemoSaveBtn.addEventListener("click", saveStandaloneMemo);
const simMemoInputEl = document.getElementById("sim-memo-input");
if (simMemoInputEl) {
  simMemoInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); saveStandaloneMemo(); }
  });
}

document.querySelectorAll(".sim-pct-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const pct = Number(btn.dataset.pct || 0);
    const m = dashboardData && dashboardData[activeMarket];
    if (!m) return;
    const item = getActiveOrderItem(activeMarket);
    if (!item) return;
    const price = Number(item.current_price || 0);
    if (price <= 0) return;
    const cfg = SIM_CONFIG[activeMarket];
    const avail = getSpendableCash(activeMarket) * pct;
    const maxQty = Math.floor(avail / (price * (1 + cfg.buyFeeRate)));
    if (simQtyInput) simQtyInput.value = Math.max(0, maxQty);
    updateSimOrderBox(item, m.currency || (activeMarket === "kr" ? "KRW" : "USD"));
  });
});

const nextQuoteBtn = document.getElementById("btn-next-quote");
if (nextQuoteBtn) {
  nextQuoteBtn.addEventListener("click", () => {
    currentQuoteIdx = (currentQuoteIdx + 1) % ONEIL_QUOTES.length;
    renderDailyQuote();
  });
}
renderDailyQuote();

async function applyLoggedInUser(user, remember) {
  currentUser = user;
  cloudPortfolioLoaded = false;
  const payload = JSON.stringify(user);
  try {
    sessionStorage.setItem(AUTH_SESSION_KEY, payload);
    if (remember) localStorage.setItem(AUTH_SESSION_KEY, payload);
    else localStorage.removeItem(AUTH_SESSION_KEY);
  } catch (e) {}

  simState = loadSimState();
  const gate = document.getElementById("auth-gate");
  if (gate) gate.classList.add("hidden");
  const badge = document.getElementById("auth-user-badge");
  if (badge) {
    const label = user.name && !String(user.name).includes(user.id) ? `${user.name} (${user.id})` : (user.name || user.id);
    badge.textContent = `👤 ${label}`;
    badge.style.display = "inline-block";
  }
  const logoutBtn = document.getElementById("btn-logout");
  if (logoutBtn) logoutBtn.style.display = "inline-block";
  if (dashboardData) renderMarket(activeMarket);

  // 클라우드 동기화: 다른 기기에서 저장한 내 계좌 불러오기 + 최신 시세로 수익률 즉시 재계산·업로드
  await loadPortfolioFromCloud(user.id);
  if (dashboardData) {
    renderMarket(activeMarket);
    await savePortfolioToCloud();
  }
  renderLeaderboard();
}

function initAuthGate() {
  const gate = document.getElementById("auth-gate");
  const tabLogin = document.getElementById("auth-tab-login");
  const tabSignup = document.getElementById("auth-tab-signup");
  const formLogin = document.getElementById("auth-login-form");
  const formSignup = document.getElementById("auth-signup-form");
  const loginErr = document.getElementById("login-err");
  const signupErr = document.getElementById("signup-err");
  const quotaEl = document.getElementById("signup-quota");
  const logoutBtn = document.getElementById("btn-logout");

  const updateQuota = () => {
    const cnt = Object.keys(loadCustomUsers()).length;
    if (quotaEl) {
      quotaEl.textContent = `직접 가입 현황: ${cnt} / ${AUTH_MAX_SIGNUPS}명 (회원별 1,000만원 / $10,000 독립 계좌)`;
    }
  };
  updateQuota();

  const switchTab = (mode) => {
    if (loginErr) loginErr.textContent = "";
    if (signupErr) signupErr.textContent = "";
    if (mode === "signup") {
      tabLogin && tabLogin.classList.remove("active");
      tabSignup && tabSignup.classList.add("active");
      if (formLogin) formLogin.style.display = "none";
      if (formSignup) formSignup.style.display = "flex";
      updateQuota();
    } else {
      tabSignup && tabSignup.classList.remove("active");
      tabLogin && tabLogin.classList.add("active");
      if (formSignup) formSignup.style.display = "none";
      if (formLogin) formLogin.style.display = "flex";
    }
  };
  if (tabLogin) tabLogin.addEventListener("click", () => switchTab("login"));
  if (tabSignup) tabSignup.addEventListener("click", () => switchTab("signup"));

  if (formLogin) {
    formLogin.addEventListener("submit", async (e) => {
      e.preventDefault();
      await syncCloudUsers();
      const uid = String(document.getElementById("login-id").value || "").trim().toLowerCase();
      const pw = String(document.getElementById("login-pw").value || "").trim();
      const remember = Boolean(document.getElementById("login-remember")?.checked);
      const users = getAllUsersMap();
      const rec = users[uid];
      if (!rec) {
        if (loginErr) loginErr.textContent = "존재하지 않는 아이디입니다. 회원가입 탭에서 가입해 주세요.";
        return;
      }
      const h = sha256Hex(getAuthSalt() + uid + ":" + pw);
      if (h !== rec.hash) {
        if (loginErr) loginErr.textContent = "비밀번호가 올바르지 않습니다.";
        return;
      }
      if (loginErr) loginErr.textContent = "";
      applyLoggedInUser({ id: uid, name: rec.name || uid }, remember);
    });
  }

  if (formSignup) {
    formSignup.addEventListener("submit", async (e) => {
      e.preventDefault();
      await syncCloudUsers();
      const uid = String(document.getElementById("signup-id").value || "").trim().toLowerCase();
      const nick = String(document.getElementById("signup-name").value || "").trim() || uid;
      const pw = String(document.getElementById("signup-pw").value || "").trim();
      const pw2 = String(document.getElementById("signup-pw2").value || "").trim();

      if (!/^[a-z0-9_]{3,16}$/.test(uid)) {
        if (signupErr) signupErr.textContent = "아이디는 영문 소문자·숫자·밑줄(_) 3~16자로 입력해 주세요.";
        return;
      }
      if (pw.length < 4) {
        if (signupErr) signupErr.textContent = "비밀번호는 4자 이상 입력해 주세요.";
        return;
      }
      if (pw !== pw2) {
        if (signupErr) signupErr.textContent = "비밀번호 확인이 일치하지 않습니다.";
        return;
      }
      const allUsers = getAllUsersMap();
      if (allUsers[uid]) {
        if (signupErr) signupErr.textContent = "이미 사용 중인 아이디입니다. 다른 아이디를 입력해 주세요.";
        return;
      }
      const custom = loadCustomUsers();
      const totalCustom = Object.keys({ ...custom, ...cloudUsersMap }).length;
      if (totalCustom >= AUTH_MAX_SIGNUPS) {
        if (signupErr) signupErr.textContent = `회원가입 정원(${AUTH_MAX_SIGNUPS}명)이 마감되었습니다.`;
        return;
      }
      const hash = sha256Hex(getAuthSalt() + uid + ":" + pw);
      custom[uid] = { hash, name: nick };
      saveCustomUsers(custom);
      cloudUsersMap[uid] = { hash, name: nick };
      if (fbDb) {
        try {
          await fbDb.collection("oneil_users").doc(uid).set({
            id: uid,
            name: nick,
            hash,
            created_at: new Date().toISOString(),
          });
        } catch (err) {}
      }
      updateMemberCountUI();
      if (signupErr) signupErr.textContent = "";
      alert(`🎉 '${nick}(${uid})'님 회원가입이 완료되었습니다!\n클라우드 전용 모의계좌(국내 1,000만원 / 미국 $10,000)가 생성되었습니다.`);
      applyLoggedInUser({ id: uid, name: nick }, true);
    });
  }

  const lbRefreshBtn = document.getElementById("btn-refresh-lb");
  if (lbRefreshBtn) lbRefreshBtn.addEventListener("click", () => renderLeaderboard());

  syncCloudUsers();

  if (logoutBtn) {
    logoutBtn.addEventListener("click", () => {
      try {
        sessionStorage.removeItem(AUTH_SESSION_KEY);
        localStorage.removeItem(AUTH_SESSION_KEY);
      } catch (e) {}
      currentUser = null;
      cloudPortfolioLoaded = false;
      if (gate) gate.classList.remove("hidden");
      const badge = document.getElementById("auth-user-badge");
      if (badge) badge.style.display = "none";
      logoutBtn.style.display = "none";
      const pwEl = document.getElementById("login-pw");
      if (pwEl) pwEl.value = "";
    });
  }

  // 기존 로그인 세션 자동 복원
  try {
    const saved = JSON.parse(sessionStorage.getItem(AUTH_SESSION_KEY) || localStorage.getItem(AUTH_SESSION_KEY) || "null");
    if (saved && saved.id && getAllUsersMap()[saved.id]) {
      applyLoggedInUser(saved, Boolean(localStorage.getItem(AUTH_SESSION_KEY)));
      return;
    }
  } catch (e) {}
  if (gate) gate.classList.remove("hidden");
}

initAuthGate();
function startLiveMarketClock() {
  const el = document.getElementById("live-clock-bar");
  if (!el) return;
  const tick = () => {
    const now = new Date();
    const krStr = new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(now);
    const usStr = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(now);
    const krOpen = isMarketOpenNow("kr").open;
    const usOpen = isMarketOpenNow("us").open;
    const updAt = (dashboardData && dashboardData.updated_at) ? dashboardData.updated_at : "-";
    el.textContent = `🕒 현재 ${krStr} (${krOpen ? "🇰🇷개장" : "🇰🇷마감"} · 🇺🇸뉴욕 ${usStr} ${usOpen ? "개장" : "마감"}) | 📡 주가반영: ${updAt}`;
  };
  tick();
  setInterval(tick, 1000);
}
startLiveMarketClock();

// 📈 보유 종목 클릭 시 즉시 오닐 차트 표시 (관심종목 외 보유 종목은 실시간 야후 파이낸스 일봉 로드)
const liveHoldingChartCache = {};

function buildChartIndicators(dates, open, high, low, close, volume) {
  const n = close.length;
  const sma = (arr, win) =>
    arr.map((_, i) => {
      if (i + 1 < win) return null;
      let sum = 0, cnt = 0;
      for (let k = i - win + 1; k <= i; k++) {
        if (arr[k] != null && Number.isFinite(arr[k])) { sum += arr[k]; cnt++; }
      }
      return cnt ? sum / cnt : null;
    });
  const ma50 = sma(close, 50);
  const ma200 = sma(close, 200);
  const bb_mid = sma(close, 20);
  const bb_upper = close.map((_, i) => {
    if (bb_mid[i] == null || i < 19) return null;
    let sq = 0;
    for (let k = i - 19; k <= i; k++) sq += Math.pow((close[k] || bb_mid[i]) - bb_mid[i], 2);
    return bb_mid[i] + 2 * Math.sqrt(sq / 20);
  });
  const bb_lower = close.map((_, i) => {
    if (bb_mid[i] == null || i < 19) return null;
    let sq = 0;
    for (let k = i - 19; k <= i; k++) sq += Math.pow((close[k] || bb_mid[i]) - bb_mid[i], 2);
    return bb_mid[i] - 2 * Math.sqrt(sq / 20);
  });
  const vol_ma50 = sma(volume, 50);
  const up_day = close.map((c, i) => Number(c || 0) >= Number(open[i] || 0));
  const sliceStart = Math.max(0, n - 155);
  return {
    dates: dates.slice(sliceStart),
    open: open.slice(sliceStart),
    high: high.slice(sliceStart),
    low: low.slice(sliceStart),
    close: close.slice(sliceStart),
    volume: volume.slice(sliceStart),
    ma50: ma50.slice(sliceStart),
    ma200: ma200.slice(sliceStart),
    bb_upper: bb_upper.slice(sliceStart),
    bb_mid: bb_mid.slice(sliceStart),
    bb_lower: bb_lower.slice(sliceStart),
    vol_ma50: vol_ma50.slice(sliceStart),
    up_day: up_day.slice(sliceStart),
    patterns: [],
  };
}

async function fetchYahooChartJson(yahooSym) {
  const targetUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=1y&interval=1d`;
  const proxies = [
    `https://corsproxy.io/?${encodeURIComponent(targetUrl)}`,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`,
  ];
  for (const url of proxies) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const data = await res.json();
      const r = data && data.chart && data.chart.result && data.chart.result[0];
      if (r && r.timestamp && r.timestamp.length > 20) return r;
    } catch (e) {}
  }
  return null;
}

async function openHoldingChart(h, marketKey, cur, stopRate) {
  const sym = h.symbol;
  const chartSection = document.getElementById("stock-chart-title");
  if (chartSection) chartSection.scrollIntoView({ behavior: "smooth", block: "start" });

  // 1) 대시보드 관심종목에 이미 차트가 있으면 즉시 표시
  const m = dashboardData && dashboardData[marketKey];
  const inWatch = (m && m.watchlist || []).find((w) => w.symbol === sym && w.chart && w.chart.dates && w.chart.dates.length);
  if (inWatch) {
    selectedSymbol = sym;
    customOrderItem = null;
    renderStockChart(inWatch, cur, stopRate);
    return;
  }

  // 1-2) 대시보드 내장 보유종목 차트(dashboardData.holding_charts)에 있으면 0.01초 즉시 표시
  const embedded = dashboardData && dashboardData.holding_charts && dashboardData.holding_charts[sym];
  if (embedded && embedded.chart && embedded.chart.dates && embedded.chart.dates.length) {
    const avgP = Number(h.avg_price || embedded.current_price || 0);
    const embItem = {
      ...embedded,
      name: h.name || embedded.name || sym,
      pivot_price: avgP,
      stop_loss_price: avgP * stopRate,
      rs_rating: embedded.rs_rating || "-",
    };
    liveHoldingChartCache[`${marketKey}:${sym}`] = embItem;
    selectedSymbol = sym;
    customOrderItem = null;
    renderStockChart(embItem, cur, stopRate);
    return;
  }

  // 2) 캐시에 있으면 즉시 표시
  const cacheKey = `${marketKey}:${sym}`;
  if (liveHoldingChartCache[cacheKey]) {
    selectedSymbol = sym;
    renderStockChart(liveHoldingChartCache[cacheKey], cur, stopRate);
    return;
  }

  // 3) 관심종목 외 보유 종목 → 야후 파이낸스에서 1년 일봉 실시간 로드
  const titleEl = document.getElementById("stock-chart-title");
  const metaEl = document.getElementById("stock-chart-meta");
  if (titleEl) titleEl.textContent = `⏳ ${h.name || sym} (${sym}) 차트 불러오는 중...`;
  if (metaEl) metaEl.textContent = "최근 1년 일봉·주봉 데이터를 가져오고 있습니다";

  const candidates = marketKey === "kr" && /^\d{6}$/.test(sym) ? [`${sym}.KS`, `${sym}.KQ`] : [sym];
  let yahooResult = null;
  for (const ys of candidates) {
    yahooResult = await fetchYahooChartJson(ys);
    if (yahooResult) break;
  }

  if (!yahooResult) {
    if (titleEl) titleEl.textContent = `⚠️ ${h.name || sym} (${sym}) 차트 로드 실패`;
    if (metaEl) metaEl.textContent = "잠시 후 다시 클릭해 주세요";
    return;
  }

  const ts = yahooResult.timestamp || [];
  const q = (yahooResult.indicators && yahooResult.indicators.quote && yahooResult.indicators.quote[0]) || {};
  const dates = [], open = [], high = [], low = [], close = [], volume = [];
  for (let i = 0; i < ts.length; i++) {
    const cl = q.close && q.close[i];
    if (cl == null || !Number.isFinite(cl)) continue;
    dates.push(new Date(ts[i] * 1000).toISOString().slice(0, 10));
    open.push(q.open && q.open[i] != null ? q.open[i] : cl);
    high.push(q.high && q.high[i] != null ? q.high[i] : cl);
    low.push(q.low && q.low[i] != null ? q.low[i] : cl);
    close.push(cl);
    volume.push(q.volume && q.volume[i] != null ? q.volume[i] : 0);
  }
  const chartObj = buildChartIndicators(dates, open, high, low, close, volume);
  const latestP = close.length ? close[close.length - 1] : Number(h.current_price || h.avg_price || 0);
  const avgP = Number(h.avg_price || latestP);
  const holdingItem = {
    symbol: sym,
    name: h.name || sym,
    current_price: latestP,
    pivot_price: avgP,
    stop_loss_price: avgP * stopRate,
    rs_rating: "-",
    chart: chartObj,
  };
  liveHoldingChartCache[cacheKey] = holdingItem;
  selectedSymbol = sym;
  renderStockChart(holdingItem, cur, stopRate);
}

// 🤖 윌리엄 오닐 모의 자동매매 봇 (녹색 3~5단계 강세장만 자동 매수 · -7% 칼손절 · +20% 익절)
function runOneilAutoBot(marketKey, marketLevel) {
  const statusEl = document.getElementById("auto-bot-status-bar");
  const botBtn = document.getElementById("btn-auto-bot");
  const botTopBtn = document.getElementById("btn-auto-bot-top");
  [botBtn, botTopBtn].forEach((b) => {
    if (!b) return;
    b.textContent = autoBotEnabled ? "🤖 자동매매 ON" : "🤖 자동매매 OFF";
    b.style.borderColor = autoBotEnabled ? "#22c55e" : "#64748b";
    b.style.color = autoBotEnabled ? "#86efac" : "#94a3b8";
    b.style.background = autoBotEnabled ? "rgba(34,197,94,0.16)" : "";
  });
  if (!autoBotEnabled) {
    if (statusEl) {
      statusEl.style.background = "rgba(100,116,139,0.12)";
      statusEl.style.borderColor = "#475569";
      statusEl.style.color = "#94a3b8";
      statusEl.innerHTML = `<span>🤖 오닐 자동매매 봇: <strong>OFF (수동 모드)</strong></span><span>상단 버튼을 눌러 언제든 다시 켤 수 있습니다</span>`;
    }
    return;
  }

  // 자동매매 ON 시 -7% 자동손절은 강제 보호
  if (!autoStopLossEnabled) {
    autoStopLossEnabled = true;
    localStorage.setItem("oneil_auto_sl", "true");
  }

  const m = dashboardData && dashboardData[marketKey];
  if (!m) return;
  const mp = m.market_pulse || {};
  const mkt = isMarketOpenNow(marketKey);
  const st = simState[marketKey];
  const cfg = SIM_CONFIG[marketKey];
  const cur = m.currency || (marketKey === "kr" ? "KRW" : "USD");
  const isGreenLight = Number(marketLevel || 1) >= 3; // 🟢 3~5단계 녹색 신호등에서만 매수!

  let boughtMsg = "";
  if (isGreenLight && mkt.open && st) {
    const heldCount = Object.values(st.holdings || {}).filter((h) => h && h.quantity > 0).length;
    const rawList = (m.watchlist || []).filter((w) => w.roe_pct === null || w.roe_pct === undefined || Number(w.roe_pct) > 0);
    const candidates = rawList
      .map((w) => ({ w, stScore: scoreOneilCandidate(w, mp) }))
      .filter(({ w, stScore }) => {
        const gap = Number(w.gap_to_pivot_pct ?? -99);
        const alreadyHeld = st.holdings && st.holdings[w.symbol] && st.holdings[w.symbol].quantity > 0;
        const nearEarnings = w.earnings_days_left != null && w.earnings_days_left >= 0 && w.earnings_days_left <= 7;
        return stScore.eligibleTop3 && gap >= 0 && gap <= 5 && !alreadyHeld && !nearEarnings;
      })
      .sort((a, b) => b.stScore.rankScore - a.stScore.rankScore);

    if (candidates.length > 0 && heldCount < 4) {
      const pick = candidates[0].w;
      const spendable = getSpendableCash(marketKey);
      const allocRatio = marketLevel === 3 ? 0.20 : 0.25; // 3단계 정찰병 20% / 4~5단계 본대 25%
      const budget = spendable * allocRatio;
      const price = Number(pick.current_price || 0);
      const qty = price > 0 ? Math.floor(budget / (price * (1 + cfg.buyFeeRate))) : 0;
      if (qty >= 1 && price > 0) {
        const gross = price * qty;
        const fee = gross * cfg.buyFeeRate;
        const totalCost = gross + fee;
        if (totalCost <= st.cash + 1e-6) {
          st.cash -= totalCost;
          st.totalFeeTax += fee;
          st.holdings[pick.symbol] = {
            symbol: pick.symbol,
            name: pick.name || pick.symbol,
            quantity: qty,
            avg_price: price,
            last_price: price,
            buy_date: new Date().toISOString().slice(0, 10),
          };
          const nowStr = new Date().toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
          st.trades.unshift({
            time: nowStr,
            symbol: pick.symbol,
            name: pick.name || pick.symbol,
            side: "AUTO_BUY",
            qty,
            price,
            fee_tax: fee,
            pnl_pct: 0,
            memo: `🤖 오닐 자동매수 (${marketLevel}단계 녹색불 · 피벗 돌파)`,
          });
          if (st.trades.length > 50) st.trades = st.trades.slice(0, 50);
          pushEquitySnapshot(marketKey);
          saveSimState();
          playTradeSound("BUY");
          boughtMsg = `✅ 방금 자동 매수 체결: ${pick.name || pick.symbol} ${qty}주 (${formatMoney(price, cur)})`;
        }
      }
    }
  }

  if (statusEl) {
    if (!isGreenLight) {
      statusEl.style.background = "rgba(250,204,21,0.12)";
      statusEl.style.borderColor = "rgba(250,204,21,0.45)";
      statusEl.style.color = "#fde047";
      statusEl.innerHTML =
        `<span>🤖 오닐 자동매매 <strong>ON</strong> · ⏸️ 현재 <strong>${marketLevel}단계(${marketLevel === 1 ? "🔴매도" : "🟡경고"})</strong> — 신규 매수 중단 · 현금 방어 중</span>` +
        `<span>🛡️ -7% 자동손절 · +20% 익절 감시 가동중</span>`;
    } else if (!mkt.open) {
      statusEl.style.background = "rgba(34,197,94,0.12)";
      statusEl.style.borderColor = "rgba(34,197,94,0.45)";
      statusEl.style.color = "#86efac";
      statusEl.innerHTML =
        `<span>🤖 오닐 자동매매 <strong>ON</strong> · 🟢 ${marketLevel}단계 강세장 감지 · ⏸️ 장 개장 대기 (${mkt.reason})</span>` +
        `<span>🛡️ 개장 즉시 피벗(0~+5%) 돌파 종목 자동 매수 · -7% 칼손절</span>`;
    } else {
      statusEl.style.background = "rgba(34,197,94,0.16)";
      statusEl.style.borderColor = "#22c55e";
      statusEl.style.color = "#86efac";
      statusEl.innerHTML =
        `<span>🤖 오닐 자동매매 <strong>ON</strong> · 🟢 ${marketLevel}단계 강세장 · ${boughtMsg || "피벗(0~+5%) 돌파 + ROE 19%+ 종목 실시간 감시중"}</span>` +
        `<span>🛡️ ${marketLevel === 3 ? "정찰병 20%" : "본대 25%"} 비중 · -7% 칼손절 · +20% 익절</span>`;
    }
  }
}

const toggleAutoBot = () => {
  autoBotEnabled = !autoBotEnabled;
  localStorage.setItem("oneil_auto_bot", String(autoBotEnabled));
  renderMarket(activeMarket);
};
const autoBotBtn = document.getElementById("btn-auto-bot");
if (autoBotBtn) autoBotBtn.addEventListener("click", toggleAutoBot);
const autoBotTopBtn = document.getElementById("btn-auto-bot-top");
if (autoBotTopBtn) autoBotTopBtn.addEventListener("click", toggleAutoBot);

// 📡 GitHub Pages 접속 중일 때도 5분마다 최신 주가 데이터 자동 동기화 -> 자동매매/손절 실시간 반영
setInterval(() => {
  if (typeof fetchLatestData === "function") fetchLatestData();
}, 5 * 60 * 1000);

initDashboard();
setInterval(() => { fetchLatestData(); }, 60000); // 1분마다 최신 시세·수익률 자동 재반영
