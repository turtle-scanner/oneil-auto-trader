"""🇰🇷 국내주식(KOSPI/KOSDAQ 시총 상위 전수) 배치 데이터 로더 및 Stage 2 CAN SLIM 스크리너."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Dict, List, Tuple

import pandas as pd
import yaml
import yfinance as yf

from core.base_detector import analyze_pivot_breakout
from core.chart_builder import build_bollinger_chart_data
from core.fundamentals import evaluate_institutional_sponsorship, fetch_ca_fundamentals
from core.market_pulse import MarketPulseResult, evaluate_market_pulse
from core.rs_rating import compute_rs_ratings

# 국내 시총 상위 & 섹터별 핵심 주도주 90선 (코스피/코스닥)
DEFAULT_KR_UNIVERSE: Dict[str, Tuple[str, str]] = {
    # 반도체 / IT / 전자
    "005930": ("삼성전자", "005930.KS"),
    "000660": ("SK하이닉스", "000660.KS"),
    "042700": ("한미반도체", "042700.KS"),
    "009150": ("삼성전기", "009150.KS"),
    "011070": ("LG이노텍", "011070.KS"),
    "066570": ("LG전자", "066570.KS"),
    "058470": ("리노공업", "058470.KQ"),
    "403870": ("HPSP", "403870.KQ"),
    "039030": ("이오테크닉스", "039030.KQ"),
    "240810": ("원익IPS", "240810.KQ"),
    "000990": ("DB하이텍", "000990.KS"),
    "007660": ("이수페타시스", "007660.KS"),
    # 방산 / 조선 / 전력기기 / 기계 (한국 대표 Stage 2 주도 섹터)
    "012450": ("한화에어로스페이스", "012450.KS"),
    "079550": ("LIG넥스원", "079550.KS"),
    "064350": ("현대로템", "064350.KS"),
    "047810": ("한국항공우주", "047810.KS"),
    "272210": ("한화시스템", "272210.KS"),
    "329180": ("HD현대중공업", "329180.KS"),
    "009540": ("HD한국조선해양", "009540.KS"),
    "042660": ("한화오션", "042660.KS"),
    "010140": ("삼성중공업", "010140.KS"),
    "267260": ("HD현대일렉트릭", "267260.KS"),
    "298040": ("효성중공업", "298040.KS"),
    "010120": ("LS ELECTRIC", "010120.KS"),
    "006260": ("LS", "006260.KS"),
    "001440": ("대한전선", "001440.KS"),
    "034020": ("두산에너빌리티", "034020.KS"),
    "241560": ("두산밥캣", "241560.KS"),
    "454910": ("두산로보틱스", "454910.KS"),
    "277810": ("레인보우로보틱스", "277810.KQ"),
    # 바이오 / 헬스케어
    "207940": ("삼성바이오로직스", "207940.KS"),
    "068270": ("셀트리온", "068270.KS"),
    "196170": ("알테오젠", "196170.KQ"),
    "000100": ("유한양행", "000100.KS"),
    "128940": ("한미약품", "128940.KS"),
    "326030": ("SK바이오팜", "326030.KS"),
    "028300": ("HLB", "028300.KQ"),
    "141080": ("리가켐바이오", "141080.KQ"),
    "214150": ("클래시스", "214150.KQ"),
    "145020": ("휴젤", "145020.KQ"),
    "214450": ("파마리서치", "214450.KQ"),
    "087010": ("펩트론", "087010.KQ"),
    "298380": ("에이비엘바이오", "298380.KQ"),
    # 자동차 / 2차전지 / 에너지
    "005380": ("현대차", "005380.KS"),
    "000270": ("기아", "000270.KS"),
    "012330": ("현대모비스", "012330.KS"),
    "086280": ("현대글로비스", "086280.KS"),
    "373220": ("LG에너지솔루션", "373220.KS"),
    "006400": ("삼성SDI", "006400.KS"),
    "005490": ("POSCO홀딩스", "005490.KS"),
    "003670": ("포스코퓨처엠", "003670.KS"),
    "247540": ("에코프로비엠", "247540.KQ"),
    "086520": ("에코프로", "086520.KQ"),
    "051910": ("LG화학", "051910.KS"),
    "096770": ("SK이노베이션", "096770.KS"),
    "010950": ("S-Oil", "010950.KS"),
    # 금융 / 지주 / 통신
    "105560": ("KB금융", "105560.KS"),
    "055550": ("신한지주", "055550.KS"),
    "086790": ("하나금융지주", "086790.KS"),
    "316140": ("우리금융지주", "316140.KS"),
    "138040": ("메리츠금융지주", "138040.KS"),
    "032830": ("삼성생명", "032830.KS"),
    "000810": ("삼성화재", "000810.KS"),
    "028260": ("삼성물산", "028260.KS"),
    "017670": ("SK텔레콤", "017670.KS"),
    "030200": ("KT", "030200.KS"),
    "032640": ("LG유플러스", "032640.KS"),
    "015760": ("한국전력", "015760.KS"),
    # 플랫폼 / 게임 / 엔터 / K-뷰티 / K-푸드
    "035420": ("NAVER", "035420.KS"),
    "035720": ("카카오", "035720.KS"),
    "259960": ("크래프톤", "259960.KS"),
    "352820": ("하이브", "352820.KS"),
    "041510": ("에스엠", "041510.KQ"),
    "035900": ("JYP Ent.", "035900.KQ"),
    "278470": ("에이피알", "278470.KS"),
    "090430": ("아모레퍼시픽", "090430.KS"),
    "192820": ("코스맥스", "192820.KS"),
    "003230": ("삼양식품", "003230.KS"),
    "097950": ("CJ제일제당", "097950.KS"),
    "271560": ("오리온", "271560.KS"),
    "004370": ("농심", "004370.KS"),
    "011200": ("HMM", "011200.KS"),
    "003490": ("대한항공", "003490.KS"),
    "000720": ("현대건설", "000720.KS"),
    "010130": ("고려아연", "010130.KS"),
    "018260": ("삼성에스디에스", "018260.KS"),
    "003550": ("LG", "003550.KS"),
    "034730": ("SK", "034730.KS"),
    "000150": ("두산", "000150.KS"),
}


def load_kr_config(path: str = "kr_market/config_kr.yaml") -> Dict:
    return yaml.safe_load(Path(path).read_text(encoding="utf-8"))


def _load_expanded_kr_universe(
    kospi_limit: int = 250,
    kosdaq_limit: int = 150,
) -> Dict[str, Tuple[str, str]]:
    """네이버 금융 시가총액 상위 코스피 250 + 코스닥 150 (약 400+ 우량 보통주) 통합 유니버스 로드."""
    import urllib.request

    etf_prefixes = (
        "KODEX", "TIGER", "RISE", "ACE", "SOL", "KBSTAR", "HANARO",
        "KOSEF", "PLUS", "ARIRANG", "TIMEFOLIO", "WOORI", "KIWOOM", "1Q", "KoAct",
    )
    merged: Dict[str, Tuple[str, str]] = {}
    headers = {"User-Agent": "Mozilla/5.0"}

    for market, suffix, limit in (("KOSPI", ".KS", kospi_limit), ("KOSDAQ", ".KQ", kosdaq_limit)):
        picked = 0
        page = 1
        while picked < limit and page <= 12:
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
                    if not (len(code) == 6 and code.isdigit()):
                        continue
                    if not code.endswith("0"):  # 우선주 제외 (보통주만)
                        continue
                    if any(name.startswith(p) for p in etf_prefixes) or "ETN" in name or "스팩" in name or "리츠" in name:
                        continue
                    if code not in merged:
                        merged[code] = (name, f"{code}{suffix}")
                        picked += 1
                        if picked >= limit:
                            break
                page += 1
            except Exception:
                break

    # 핵심 90종목(DEFAULT_KR_UNIVERSE)은 항상 포함 (정확한 한글명/거래소 접미사 유지)
    merged.update(DEFAULT_KR_UNIVERSE)
    return merged


def _batch_fetch_yf(tickers: List[str], period: str = "2y", chunk_size: int = 120) -> Dict[str, pd.DataFrame]:
    """yfinance 청크 배치 다운로드로 코스피·코스닥 400+ 종목의 일봉을 안정·고속 수집합니다."""
    if not tickers:
        return {}
    result: Dict[str, pd.DataFrame] = {}
    for start in range(0, len(tickers), chunk_size):
        chunk = tickers[start : start + chunk_size]
        try:
            raw = yf.download(
                tickers=chunk,
                period=period,
                group_by="ticker",
                progress=False,
                auto_adjust=True,
                threads=True,
            )
        except Exception:
            continue
        if raw is None or raw.empty:
            continue

        if len(chunk) == 1:
            t = chunk[0]
            df = raw[["Open", "High", "Low", "Close", "Volume"]].dropna()
            if not df.empty:
                result[t] = df
            continue

        lvl0 = set(raw.columns.get_level_values(0))
        for t in chunk:
            try:
                if t in lvl0:
                    df = raw[t][["Open", "High", "Low", "Close", "Volume"]].dropna()
                    if len(df) >= 60:
                        result[t] = df
            except Exception:
                continue
    return result


def run_kr_screener(
    config_path: str = "kr_market/config_kr.yaml",
    universe: Dict[str, Tuple[str, str]] | None = None,
) -> Tuple[MarketPulseResult, List[Dict]]:
    """국내주식 코스피 250 + 코스닥 150 (약 400+종목) 전수 Stage 2 CAN SLIM 스크리닝 실행."""
    cfg = load_kr_config(config_path)
    uni = universe or _load_expanded_kr_universe()

    yf_list = ["^KS11"] + [v[1] for v in uni.values()]
    fetched = _batch_fetch_yf(yf_list, period="2y")

    # 1) 시장 추세(M) - KOSPI (^KS11)
    kospi_df = fetched.get("^KS11", pd.DataFrame())
    mp_cfg = cfg["market_pulse"]
    pulse = evaluate_market_pulse(
        kospi_df,
        drop_pct_threshold=mp_cfg["distribution_drop_pct"],
        lookback_days=mp_cfg["lookback_days"],
        max_distribution_days_buy=mp_cfg["max_distribution_days_buy"],
    )

    # 2) 종목별 매핑
    price_map: Dict[str, pd.DataFrame] = {}
    for code, (_, yf_sym) in uni.items():
        if yf_sym in fetched:
            price_map[code] = fetched[yf_sym]

    # 3) RS Rating 산출 (L)
    rs_map = compute_rs_ratings(price_map)

    # 4) Stage 2 + 피벗/신고가/거래량(N, S) 분석
    cs_cfg = cfg["canslim"]
    risk_cfg = cfg["risk"]
    watchlist: List[Dict] = []
    all_catalog: List[Dict] = []
    pinned_codes = ("005930", "000660")  # 삼성전자, SK하이닉스 하단 고정 표시
    pinned_map: Dict[str, Dict] = {}

    for code, df in price_map.items():
        rs = rs_map.get(code, 0.0)
        sig = analyze_pivot_breakout(
            symbol=code,
            df=df,
            max_distance_52w_high=cs_cfg["max_distance_from_52w_high"],
            min_avg_volume_50d=cs_cfg["min_avg_volume_50d"],
            breakout_volume_ratio=cs_cfg["breakout_volume_ratio"],
            max_buy_slippage_pct=risk_cfg["max_buy_slippage_pct"],
        )
        name = uni[code][0]
        gap_to_pivot_pct = (
            (sig.current_price - sig.pivot_price) / sig.pivot_price * 100.0
            if sig.pivot_price > 0
            else -99.0
        )

        # Stage 2 등급 분류
        if sig.is_breakout:
            grade = "BREAKOUT"
        elif sig.stage2_trend and sig.current_price > sig.pivot_price:
            grade = "PRICE_BREAKOUT"
        elif sig.stage2_trend and gap_to_pivot_pct >= -7.0 and rs >= 70:
            grade = "PIVOT_READY"
        elif sig.stage2_trend and rs >= 70:
            grade = "STAGE2_LEADER"
        else:
            grade = "WATCH"

        stop_loss_price = round(sig.pivot_price * (1.0 + risk_cfg["stop_loss_pct"]), 0)
        item_dict = {
            "symbol": code,
            "name": name,
            "rs_rating": rs,
            "current_price": sig.current_price,
            "pivot_price": sig.pivot_price,
            "stop_loss_price": stop_loss_price,
            "gap_to_pivot_pct": round(gap_to_pivot_pct, 2),
            "volume_ratio": sig.volume_ratio,
            "distance_52w_pct": round(-sig.distance_from_52w_high * 100, 1),
            "is_breakout": sig.is_breakout,
            "stage2_trend": sig.stage2_trend,
            "grade": grade,
            "reason": sig.reason,
        }
        all_catalog.append({
            "symbol": code,
            "name": name,
            "current_price": sig.current_price,
            "pivot_price": sig.pivot_price,
            "stop_loss_price": stop_loss_price,
            "rs_rating": rs,
            "volume_ratio": sig.volume_ratio,
            "grade": grade,
        })
        if code in pinned_codes:
            pinned_map[code] = item_dict
        if grade != "WATCH" or rs >= cs_cfg["min_rs_rating"]:
            watchlist.append(item_dict)

    grade_order = {
        "BREAKOUT": 4,
        "PRICE_BREAKOUT": 3,
        "PIVOT_READY": 2,
        "STAGE2_LEADER": 1,
        "WATCH": 0,
    }
    watchlist.sort(key=lambda x: x["rs_rating"], reverse=True)

    # 상위 10개 + 하단 고정 관심종목(삼성전자·SK하이닉스) 중복 없이 추가 후 전체 RS 높은 순 정렬
    top10 = watchlist[:10]
    top10_syms = {x["symbol"] for x in top10}
    for pcode in pinned_codes:
        if pcode in pinned_map and pcode not in top10_syms:
            top10.append(pinned_map[pcode])
    top10.sort(key=lambda x: x["rs_rating"], reverse=True)
    watchlist = top10 + [x for x in watchlist[10:] if x["symbol"] not in pinned_codes]

    # 상위 12개 종목에 웹 차트(볼린저+200일선+RS라인+거래량) + 실적(C·A) + 기관수급(I) 첨부
    kospi_close = kospi_df["Close"] if not kospi_df.empty and "Close" in kospi_df.columns else None
    for item in watchlist[:12]:
        df_sym = price_map.get(item["symbol"])
        if df_sym is not None:
            item["chart"] = build_bollinger_chart_data(df_sym, days=150, benchmark_close=kospi_close)
        yf_sym = uni[item["symbol"]][1]
        ca = fetch_ca_fundamentals(
            yf_sym,
            min_quarterly_growth=cs_cfg["min_quarterly_eps_growth"],
            min_roe=cs_cfg["min_roe"],
        )
        item.update(ca)
        item.update(evaluate_institutional_sponsorship(df_sym, ca.get("inst_own_pct")))

    out_path = Path(cfg["universe"]["watchlist_file"])
    out_path.parent.mkdir(parents=True, exist_ok=True)
    all_catalog.sort(key=lambda x: x["rs_rating"], reverse=True)
    (out_path.parent / "catalog_kr.json").write_text(
        json.dumps(all_catalog, ensure_ascii=False), encoding="utf-8"
    )
    out_path.write_text(
        json.dumps(
            {
                "scanned_count": len(price_map),
                "market_pulse": pulse.__dict__,
                "watchlist": watchlist,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    return pulse, watchlist


if __name__ == "__main__":
    p, wl = run_kr_screener()
    print(f"[KR 시장 추세(M)] {p.status} - {p.summary}")
    for item in wl[:15]:
        print(
            f"  [{item['grade']}] {item['symbol']} {item['name']} | RS:{item['rs_rating']} | "
            f"현재가:{item['current_price']:,.0f} | 피벗:{item['pivot_price']:,.0f} ({item['gap_to_pivot_pct']:+.1f}%) | "
            f"거래량:{item['volume_ratio']:.2f}x | Stage2:{item['stage2_trend']}"
        )
