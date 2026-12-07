"""
GitHub Pages 웹 대시보드(docs/index.html)가 읽어올 JSON 상태 데이터 생성기.
국내(KR) / 미국(US) 계좌의 상승·하락 수익률, 시장 추세(M), 보유종목, CAN SLIM 관심종목, 자산 추이를 통합 저장합니다.
"""
from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, Optional

DEFAULT_DASHBOARD_PATH = Path("docs/data/dashboard_data.json")


def load_dashboard_data(path: Path = DEFAULT_DASHBOARD_PATH) -> Dict[str, Any]:
    if path.exists():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {
        "updated_at": "",
        "mode": "PAPER",
        "kr": _empty_market_payload("KR", "KRW"),
        "us": _empty_market_payload("US", "USD"),
    }


def _empty_market_payload(market: str, currency: str) -> Dict[str, Any]:
    return {
        "market": market,
        "currency": currency,
        "total_equity": 0.0,
        "available_cash": 0.0,
        "daily_pnl": 0.0,
        "daily_pnl_pct": 0.0,
        "total_pnl": 0.0,
        "total_pnl_pct": 0.0,
        "market_pulse": {
            "status": "UNKNOWN",
            "allow_new_buys": False,
            "distribution_days": 0,
            "summary": "데이터 갱신 전",
        },
        "holdings": [],
        "watchlist": [],
        "equity_history": [],
        "recent_trades": [],
    }


def _fetch_major_indices() -> Dict[str, Any]:
    """코스피 · 코스닥 · 나스닥 · S&P 500 4대 지수의 종가·등락률 및 150일 캔들차트를 수집합니다."""
    import yfinance as yf
    from core.chart_builder import build_bollinger_chart_data
    specs = [
        ("kospi", "🇰🇷 코스피", "^KS11"),
        ("kosdaq", "🇰🇷 코스닥", "^KQ11"),
        ("nasdaq", "🇺🇸 나스닥", "^IXIC"),
        ("sp500", "🇺🇸 S&P 500", "^GSPC"),
    ]
    out: Dict[str, Any] = {}
    try:
        raw = yf.download([s[2] for s in specs], period="2y", group_by="ticker", progress=False, auto_adjust=True)
        for key, label, sym in specs:
            try:
                df = raw[sym][["Open", "High", "Low", "Close", "Volume"]].dropna()
                if len(df) >= 2:
                    cur = float(df["Close"].iloc[-1])
                    prev = float(df["Close"].iloc[-2])
                    diff = cur - prev
                    pct = (diff / prev * 100.0) if prev > 0 else 0.0
                    cur_vol = float(df["Volume"].iloc[-1])
                    prev_vol = float(df["Volume"].iloc[-2])
                    vol_pct = round((cur_vol - prev_vol) / prev_vol * 100.0, 1) if prev_vol > 0 else None
                    out[key] = {
                        "label": label,
                        "symbol": sym,
                        "close": round(cur, 2),
                        "change": round(diff, 2),
                        "pct": round(pct, 2),
                        "vol_pct": vol_pct,
                        "date": str(df.index[-1])[:10],
                        "chart": build_bollinger_chart_data(df, days=150, is_index=True),
                    }
            except Exception:
                continue
    except Exception:
        pass
    return out


def _fetch_all_kr_stocks_naver() -> list:
    """네이버 금융 API에서 코스피 + 코스닥 전 종목(주식·ETF) 코드·종목명·현재가를 고속 수집합니다."""
    import urllib.request
    rows = []
    seen = set()
    headers = {"User-Agent": "Mozilla/5.0"}
    for market in ("KOSPI", "KOSDAQ"):
        page = 1
        while page <= 40:
            try:
                url = f"https://m.stock.naver.com/api/stocks/marketValue/{market}?page={page}&pageSize=100"
                req = urllib.request.Request(url, headers=headers)
                with urllib.request.urlopen(req, timeout=8) as r:
                    obj = json.loads(r.read().decode("utf-8"))
                stocks = obj.get("stocks") or []
                if not stocks:
                    break
                for s in stocks:
                    code = str(s.get("itemCode") or "").strip()
                    name = str(s.get("stockName") or "").strip()
                    raw_p = str(s.get("closePrice") or "0").replace(",", "").strip()
                    if not code or not name or code in seen:
                        continue
                    try:
                        price = int(float(raw_p))
                    except Exception:
                        price = 0
                    if price > 0:
                        seen.add(code)
                        rows.append([code, name, price, market])
                total = int(obj.get("totalCount") or 0)
                if page * 100 >= total:
                    break
                page += 1
            except Exception:
                break
    return rows


def update_market_dashboard(
    market_key: str,
    payload: Dict[str, Any],
    mode: str = "PAPER",
    path: Path = DEFAULT_DASHBOARD_PATH,
) -> Path:
    """국내('kr') 또는 미국('us') 데이터를 병합해 docs/data/dashboard_data.json에 저장합니다."""
    path.parent.mkdir(parents=True, exist_ok=True)
    data = load_dashboard_data(path)
    data["updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S KST")
    data["mode"] = mode
    mk = market_key.lower()
    cat_path = Path("kr_market/data/catalog_kr.json" if mk == "kr" else "us_market/data/catalog_us.json")
    if cat_path.exists():
        try:
            payload["catalog"] = json.loads(cat_path.read_text(encoding="utf-8"))
        except Exception:
            pass
    data[mk] = payload
    indices = _fetch_major_indices()
    if indices:
        data["indices"] = indices
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    # 로컬에서 docs/index.html을 더블클릭(file://)으로 열 때도 CORS 없이 바로 보이도록 JS 파일 동시 생성
    js_path = path.with_suffix(".js")
    js_path.write_text(
        f"window.ONEIL_DASHBOARD_DATA = {json.dumps(data, ensure_ascii=False, indent=2)};\n",
        encoding="utf-8",
    )
    if mk == "kr":
        kr_all = _fetch_all_kr_stocks_naver()
        if kr_all:
            kr_all_js = path.parent / "kr_all_stocks.js"
            kr_all_json = path.parent / "kr_all_stocks.json"
            raw_json = json.dumps(kr_all, ensure_ascii=False)
            kr_all_js.write_text(f"window.ONEIL_KR_ALL_STOCKS = {raw_json};\n", encoding="utf-8")
            kr_all_json.write_text(raw_json, encoding="utf-8")
    return path
