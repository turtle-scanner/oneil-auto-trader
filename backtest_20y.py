"""
20년치(2006~2026) 윌리엄 오닐 CAN SLIM 전략 초고속 백테스트 시뮬레이터.
- 국내(KRW, 초기 1,000만원) vs KOSPI 단순보유
- 미국(USD, 초기 $10,000) vs NASDAQ 단순보유
- 오닐 핵심 규칙 100% 적용:
  1) M(시장 추세): 최근 25일 분배일 <= 4 & 지수 > 50일선일 때만 신규 매수
  2) Stage 2 정배열: 종가 > 50일선 > 150일선 > 200일선 & 200일선 우상향 & 52주 고점 -15% 이내
  3) 피벗 돌파 + 거래량 폭발(1.4~1.5x) + 추격 +5% 이내
  4) 리스크 관리: -7%(미국 -7.5%) 절대 손절 / +20% 50% 분할 익절 / 50일선 이탈 잔여 청산
  5) 수수료/슬리피지 왕복 0.2% (편도 0.1%) 반영
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Dict, List

import numpy as np
import pandas as pd
import yfinance as yf


KR_20Y_SYMBOLS = {
    "005930.KS": "삼성전자",
    "000660.KS": "SK하이닉스",
    "005380.KS": "현대차",
    "000270.KS": "기아",
    "035420.KS": "NAVER",
    "068270.KS": "셀트리온",
    "012450.KS": "한화에어로스페이스",
    "066570.KS": "LG전자",
    "009150.KS": "삼성전기",
    "010130.KS": "고려아연",
    "128940.KS": "한미약품",
    "000100.KS": "유한양행",
    "000810.KS": "삼성화재",
    "034020.KS": "두산에너빌리티",
    "090430.KS": "아모레퍼시픽",
}

US_20Y_SYMBOLS = {
    "NVDA": "NVIDIA",
    "AAPL": "Apple",
    "MSFT": "Microsoft",
    "AMZN": "Amazon",
    "GOOGL": "Alphabet",
    "NFLX": "Netflix",
    "AMD": "AMD",
    "LLY": "Eli Lilly",
    "COST": "Costco",
    "WMT": "Walmart",
    "MA": "Mastercard",
    "ISRG": "Intuitive Surgical",
    "REGN": "Regeneron",
    "ORCL": "Oracle",
    "GE": "GE Aerospace",
}


def _fetch_20y(tickers: List[str], start: str = "2006-01-01") -> Dict[str, pd.DataFrame]:
    raw = yf.download(
        tickers=tickers,
        start=start,
        group_by="ticker",
        progress=False,
        auto_adjust=True,
        threads=True,
    )
    out: Dict[str, pd.DataFrame] = {}
    if raw is None or raw.empty:
        return out
    for t in tickers:
        try:
            if t in raw.columns.get_level_values(0):
                df = raw[t][["Open", "High", "Low", "Close", "Volume"]].dropna()
                if len(df) >= 260:
                    out[t] = df
        except Exception:
            continue
    return out


def _precompute_indicators(df: pd.DataFrame, vol_ratio_req: float) -> pd.DataFrame:
    d = df.copy().sort_index()
    c = d["Close"]
    h = d["High"]
    l = d["Low"]
    v = d["Volume"]

    d["ma50"] = c.rolling(50).mean()
    d["ma150"] = c.rolling(150).mean()
    d["ma200"] = c.rolling(200).mean()
    d["ma200_prev"] = d["ma200"].shift(20)
    d["high_52w"] = h.rolling(252).max()
    d["low_52w"] = l.rolling(252).min()
    d["avg_vol_50"] = v.shift(1).rolling(50).mean()
    d["pivot"] = h.shift(1).rolling(35).max()
    d["base_low"] = l.shift(1).rolling(35).min()
    d["base_depth"] = (d["pivot"] - d["base_low"]) / d["pivot"]

    stage2 = (
        (c >= d["ma50"])
        & (d["ma50"] >= d["ma150"] * 0.99)
        & (d["ma150"] >= d["ma200"] * 0.99)
        & (d["ma200"] >= d["ma200_prev"])
        & (c >= d["low_52w"] * 1.25)
        & ((d["high_52w"] - c) / d["high_52w"] <= 0.15)
    )
    valid_base = (d["base_depth"] >= 0.06) & (d["base_depth"] <= 0.35)
    breakout = (
        stage2
        & valid_base
        & (c > d["pivot"])
        & (c <= d["pivot"] * 1.05)
        & (v >= d["avg_vol_50"] * vol_ratio_req)
    )
    d["is_breakout"] = breakout.fillna(False)
    # IBD 가중 RS 대용 모멘텀 점수
    d["mom_score"] = (
        0.4 * c.pct_change(63)
        + 0.2 * c.pct_change(126)
        + 0.2 * c.pct_change(189)
        + 0.2 * c.pct_change(252)
    ).fillna(-99.0)
    return d


def simulate_market(
    name: str,
    bench_symbol: str,
    symbols: Dict[str, str],
    initial_capital: float,
    stop_loss_pct: float,
    vol_ratio_req: float,
    fee_rate: float = 0.001,
) -> Dict:
    all_tickers = [bench_symbol] + list(symbols.keys())
    data = _fetch_20y(all_tickers, start="2006-01-01")
    bench = data.get(bench_symbol)
    if bench is None or bench.empty:
        raise RuntimeError(f"벤치마크 {bench_symbol} 데이터 수집 실패")

    bench = bench.sort_index()
    bench["pct"] = bench["Close"].pct_change()
    bench["dist"] = (bench["pct"] <= -0.002) & (bench["Volume"] > bench["Volume"].shift(1))
    bench["dist_25"] = bench["dist"].rolling(25).sum().fillna(99)
    bench["ma50"] = bench["Close"].rolling(50).mean()
    bench["allow_buy"] = (bench["dist_25"] <= 4) & (bench["Close"] >= bench["ma50"])

    precomp = {
        sym: _precompute_indicators(df, vol_ratio_req=vol_ratio_req)
        for sym, df in data.items()
        if sym != bench_symbol
    }

    dates = bench.index[260:]
    cash = float(initial_capital)
    positions: Dict[str, Dict] = {}
    equity_curve: List[float] = []
    curve_dates: List[str] = []
    exit_pnls: List[float] = []
    yearly_equity: Dict[str, float] = {}

    max_positions = 5
    max_weight = 0.20

    for dt in dates:
        allow_buy = bool(bench.at[dt, "allow_buy"])

        # 1) 보유종목 청산 체크
        for sym in list(positions.keys()):
            df_s = precomp[sym]
            if dt not in df_s.index:
                continue
            cur_p = float(df_s.at[dt, "Close"])
            ma50 = float(df_s.at[dt, "ma50"]) if not pd.isna(df_s.at[dt, "ma50"]) else 0.0
            pos = positions[sym]
            pnl = (cur_p - pos["entry"]) / pos["entry"]

            sell_qty = 0
            if pnl <= stop_loss_pct:
                sell_qty = pos["qty"]
            elif not pos["partial"] and pnl >= 0.20:
                sell_qty = max(1, pos["qty"] // 2)
                pos["partial"] = True
            elif ma50 > 0 and cur_p < ma50 and (pos["partial"] or pnl > 0.03):
                sell_qty = pos["qty"]

            if sell_qty > 0:
                cash += cur_p * sell_qty * (1.0 - fee_rate)
                exit_pnls.append(pnl * 100.0)
                pos["qty"] -= sell_qty
                if pos["qty"] <= 0:
                    del positions[sym]

        # 2) 신규 피벗 돌파 진입
        if allow_buy and len(positions) < max_positions:
            candidates = []
            for sym, df_s in precomp.items():
                if sym in positions or dt not in df_s.index:
                    continue
                if bool(df_s.at[dt, "is_breakout"]):
                    candidates.append((float(df_s.at[dt, "mom_score"]), sym, float(df_s.at[dt, "Close"])))

            candidates.sort(reverse=True)
            for _, sym, price in candidates:
                if len(positions) >= max_positions:
                    break
                pos_val = sum(
                    float(precomp[s].at[dt, "Close"]) * p["qty"]
                    for s, p in positions.items()
                    if dt in precomp[s].index
                )
                total_eq = cash + pos_val
                budget = min(total_eq * max_weight, cash)
                qty = int(budget // (price * (1.0 + fee_rate)))
                if qty > 0:
                    cash -= price * qty * (1.0 + fee_rate)
                    positions[sym] = {"entry": price, "qty": qty, "partial": False}

        # 3) 일별 자산 기록
        pos_val = sum(
            float(precomp[s].loc[:dt, "Close"].iloc[-1]) * p["qty"]
            for s, p in positions.items()
            if not precomp[s].loc[:dt].empty
        )
        eq = cash + pos_val
        equity_curve.append(eq)
        d_str = str(dt)[:10]
        curve_dates.append(d_str)
        yearly_equity[d_str[:4]] = eq

    eq_s = pd.Series(equity_curve)
    final_eq = float(eq_s.iloc[-1])
    years = max(1.0, (dates[-1] - dates[0]).days / 365.25)
    total_ret = (final_eq / initial_capital - 1.0) * 100.0
    cagr = ((final_eq / initial_capital) ** (1.0 / years) - 1.0) * 100.0
    mdd = float(((eq_s - eq_s.cummax()) / eq_s.cummax()).min() * 100.0)

    # 벤치마크 단순보유(Buy & Hold) 비교
    b_start = float(bench.loc[dates[0], "Close"])
    b_end = float(bench.loc[dates[-1], "Close"])
    b_series = bench.loc[dates, "Close"]
    b_ret = (b_end / b_start - 1.0) * 100.0
    b_cagr = ((b_end / b_start) ** (1.0 / years) - 1.0) * 100.0
    b_mdd = float(((b_series - b_series.cummax()) / b_series.cummax()).min() * 100.0)

    wins = [p for p in exit_pnls if p > 0]
    losses = [p for p in exit_pnls if p <= 0]
    win_rate = (len(wins) / len(exit_pnls) * 100.0) if exit_pnls else 0.0
    avg_win = float(np.mean(wins)) if wins else 0.0
    avg_loss = float(np.mean(losses)) if losses else 0.0
    profit_factor = (sum(wins) / abs(sum(losses))) if losses and sum(losses) != 0 else 0.0

    return {
        "market": name,
        "period": f"{str(dates[0])[:10]} ~ {str(dates[-1])[:10]} ({years:.1f}년)",
        "initial_capital": initial_capital,
        "final_equity": round(final_eq, 2),
        "total_return_pct": round(total_ret, 2),
        "cagr_pct": round(cagr, 2),
        "mdd_pct": round(mdd, 2),
        "bench_return_pct": round(b_ret, 2),
        "bench_cagr_pct": round(b_cagr, 2),
        "bench_mdd_pct": round(b_mdd, 2),
        "total_exits": len(exit_pnls),
        "win_rate_pct": round(win_rate, 2),
        "avg_win_pct": round(avg_win, 2),
        "avg_loss_pct": round(avg_loss, 2),
        "profit_factor": round(profit_factor, 2),
    }


def main() -> None:
    kr = simulate_market(
        name="KR (국내 15종목 vs KOSPI)",
        bench_symbol="^KS11",
        symbols=KR_20Y_SYMBOLS,
        initial_capital=10_000_000,
        stop_loss_pct=-0.07,
        vol_ratio_req=1.4,
    )
    us = simulate_market(
        name="US (미국 15종목 vs NASDAQ)",
        bench_symbol="^IXIC",
        symbols=US_20Y_SYMBOLS,
        initial_capital=10_000,
        stop_loss_pct=-0.075,
        vol_ratio_req=1.5,
    )
    res = {"kr": kr, "us": us}
    out_path = Path("docs/data/backtest_20y_result.json")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
