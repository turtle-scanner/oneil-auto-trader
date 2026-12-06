"""🇺🇸 미국주식(NASDAQ 100 + S&P 500 핵심 성장주 전수) 배치 로더 및 Stage 2 CAN SLIM 스크리너."""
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

# 미국 NASDAQ 100 + S&P 500 주도 성장주 100선 (티커: (기업명, KIS 거래소코드))
DEFAULT_US_UNIVERSE: Dict[str, Tuple[str, str]] = {
    # 빅테크 / AI / 반도체
    "NVDA": ("NVIDIA", "NASD"), "MSFT": ("Microsoft", "NASD"), "AAPL": ("Apple", "NASD"),
    "AMZN": ("Amazon", "NASD"), "META": ("Meta Platforms", "NASD"), "GOOGL": ("Alphabet", "NASD"),
    "AVGO": ("Broadcom", "NASD"), "TSLA": ("Tesla", "NASD"), "AMD": ("AMD", "NASD"),
    "TSM": ("TSMC", "NYSE"), "ASML": ("ASML", "NASD"), "ARM": ("Arm Holdings", "NASD"),
    "MU": ("Micron", "NASD"), "AMAT": ("Applied Materials", "NASD"), "LRCX": ("Lam Research", "NASD"),
    "KLAC": ("KLA Corp", "NASD"), "QCOM": ("Qualcomm", "NASD"), "TXN": ("Texas Instruments", "NASD"),
    "MRVL": ("Marvell Tech", "NASD"), "SMCI": ("Super Micro", "NASD"), "ANET": ("Arista Networks", "NYSE"),
    "ORCL": ("Oracle", "NYSE"), "IBM": ("IBM", "NYSE"), "DELL": ("Dell Tech", "NYSE"),
    "HPE": ("HP Enterprise", "NYSE"), "INTU": ("Intuit", "NASD"), "ADBE": ("Adobe", "NASD"),
    # AI 소프트웨어 / 사이버보안 / 클라우드
    "PLTR": ("Palantir", "NASD"), "CRWD": ("CrowdStrike", "NASD"), "PANW": ("Palo Alto", "NASD"),
    "FTNT": ("Fortinet", "NASD"), "ZS": ("Zscaler", "NASD"), "NET": ("Cloudflare", "NYSE"),
    "NOW": ("ServiceNow", "NYSE"), "CRM": ("Salesforce", "NYSE"), "SNOW": ("Snowflake", "NYSE"),
    "DDOG": ("Datadog", "NASD"), "MDB": ("MongoDB", "NASD"), "APP": ("AppLovin", "NASD"),
    "SHOP": ("Shopify", "NYSE"), "UBER": ("Uber", "NYSE"), "DASH": ("DoorDash", "NASD"),
    "ABNB": ("Airbnb", "NASD"), "NFLX": ("Netflix", "NASD"), "SPOT": ("Spotify", "NYSE"),
    "DUOL": ("Duolingo", "NASD"), "RBLX": ("Roblox", "NYSE"), "RDDT": ("Reddit", "NYSE"),
    # 전력 / 에너지 / 원전 / 산업재 / 방산
    "VST": ("Vistra Corp", "NYSE"), "CEG": ("Constellation Energy", "NASD"), "GEV": ("GE Vernova", "NYSE"),
    "ETN": ("Eaton Corp", "NYSE"), "VRT": ("Vertiv", "NYSE"), "PWR": ("Quanta Services", "NYSE"),
    "GE": ("GE Aerospace", "NYSE"), "CAT": ("Caterpillar", "NYSE"), "URI": ("United Rentals", "NYSE"),
    "LMT": ("Lockheed Martin", "NYSE"), "RTX": ("RTX Corp", "NYSE"), "AXON": ("Axon Enterprise", "NASD"),
    "HWM": ("Howmet Aerospace", "NYSE"), "TDG": ("TransDigm", "NYSE"), "FIX": ("Comfort Systems", "NYSE"),
    "XOM": ("Exxon Mobil", "NYSE"), "CVX": ("Chevron", "NYSE"), "SLB": ("SLB", "NYSE"),
    # 헬스케어 / 바이오 / 의료기기
    "LLY": ("Eli Lilly", "NYSE"), "NVO": ("Novo Nordisk", "NYSE"), "ISRG": ("Intuitive Surgical", "NASD"),
    "VRTX": ("Vertex Pharma", "NASD"), "REGN": ("Regeneron", "NASD"), "BSX": ("Boston Scientific", "NYSE"),
    "SYK": ("Stryker", "NYSE"), "UNH": ("UnitedHealth", "NYSE"), "ABBV": ("AbbVie", "NYSE"),
    "TMO": ("Thermo Fisher", "NYSE"), "DHR": ("Danaher", "NYSE"), "GILD": ("Gilead Sciences", "NASD"),
    # 소비재 / 리테일 / 금융 / 핀테크
    "WMT": ("Walmart", "NYSE"), "COST": ("Costco", "NASD"), "HD": ("Home Depot", "NYSE"),
    "CMG": ("Chipotle", "NYSE"), "DECK": ("Deckers Outdoor", "NYSE"), "ONON": ("On Holding", "NYSE"),
    "BKNG": ("Booking Holdings", "NASD"), "RCL": ("Royal Caribbean", "NYSE"), "MELI": ("MercadoLibre", "NASD"),
    "JPM": ("JPMorgan Chase", "NYSE"), "GS": ("Goldman Sachs", "NYSE"), "MS": ("Morgan Stanley", "NYSE"),
    "V": ("Visa", "NYSE"), "MA": ("Mastercard", "NYSE"), "AXP": ("American Express", "NYSE"),
    "KKR": ("KKR & Co", "NYSE"), "APO": ("Apollo Global", "NYSE"), "BX": ("Blackstone", "NYSE"),
    "COIN": ("Coinbase", "NASD"), "HOOD": ("Robinhood", "NASD"), "SOFI": ("SoFi Tech", "NASD"),
    "NU": ("Nu Holdings", "NYSE"), "IBKR": ("Interactive Brokers", "NASD"), "PGR": ("Progressive", "NYSE"),
    # IBD 50 공식 상위 주도주 & ETF
    "SN": ("SharkNinja", "NYSE"), "KNSA": ("Kiniksa Pharma", "NASD"), "TENB": ("Tenable Holdings", "NASD"),
    "STGW": ("Stagwell", "NASD"), "ANF": ("Abercrombie & Fitch", "NYSE"), "LYV": ("Live Nation", "NYSE"),
    "FFTY": ("IBD 50 ETF", "NYSE"),
    # 나스닥 100 (NASDAQ-100) 나머지 전 종목 100% 완비
    "INTC": ("Intel", "NASD"), "ADI": ("Analog Devices", "NASD"), "NXPI": ("NXP Semi", "NASD"),
    "MCHP": ("Microchip Tech", "NASD"), "ON": ("ON Semiconductor", "NASD"), "GFS": ("GlobalFoundries", "NASD"),
    "MPWR": ("Monolithic Power", "NASD"), "CDNS": ("Cadence Design", "NASD"), "SNPS": ("Synopsys", "NASD"),
    "ADSK": ("Autodesk", "NASD"), "WDAY": ("Workday", "NASD"), "TEAM": ("Atlassian", "NASD"),
    "TTD": ("The Trade Desk", "NASD"), "ROP": ("Roper Tech", "NASD"), "CTSH": ("Cognizant", "NASD"),
    "CDW": ("CDW Corp", "NASD"), "CSCO": ("Cisco Systems", "NASD"), "PYPL": ("PayPal", "NASD"),
    "MSTR": ("Strategy (MicroStrategy)", "NASD"), "PDD": ("PDD Holdings", "NASD"),
    "TMUS": ("T-Mobile US", "NASD"), "CMCSA": ("Comcast", "NASD"), "CHTR": ("Charter Comm", "NASD"),
    "WBD": ("Warner Bros Discovery", "NASD"), "EA": ("Electronic Arts", "NASD"), "TTWO": ("Take-Two", "NASD"),
    "PEP": ("PepsiCo", "NASD"), "MNST": ("Monster Beverage", "NASD"), "KDP": ("Keurig Dr Pepper", "NASD"),
    "KHC": ("Kraft Heinz", "NASD"), "MDLZ": ("Mondelez", "NASD"), "CCEP": ("Coca-Cola Europacific", "NASD"),
    "SBUX": ("Starbucks", "NASD"), "MAR": ("Marriott Intl", "NASD"), "ORLY": ("O'Reilly Auto", "NASD"),
    "ROST": ("Ross Stores", "NASD"), "LULU": ("Lululemon", "NASD"), "DLTR": ("Dollar Tree", "NASD"),
    "AMGN": ("Amgen", "NASD"), "AZN": ("AstraZeneca", "NASD"), "BIIB": ("Biogen", "NASD"),
    "MRNA": ("Moderna", "NASD"), "IDXX": ("IDEXX Labs", "NASD"), "DXCM": ("DexCom", "NASD"),
    "GEHC": ("GE HealthCare", "NASD"), "ALNY": ("Alnylam Pharma", "NASD"),
    "HON": ("Honeywell", "NASD"), "LIN": ("Linde", "NASD"), "CPRT": ("Copart", "NASD"),
    "FAST": ("Fastenal", "NASD"), "ODFL": ("Old Dominion", "NASD"), "CSX": ("CSX Corp", "NASD"),
    "PCAR": ("PACCAR", "NASD"), "CTAS": ("Cintas", "NASD"), "PAYX": ("Paychex", "NASD"),
    "ADP": ("ADP", "NASD"), "VRSK": ("Verisk Analytics", "NASD"), "CSGP": ("CoStar Group", "NASD"),
    "AEP": ("American Electric Power", "NASD"), "EXC": ("Exelon", "NASD"), "XEL": ("Xcel Energy", "NASD"),
    "FANG": ("Diamondback Energy", "NASD"), "BKR": ("Baker Hughes", "NASD"),
}


def load_us_config(path: str = "us_market/config_us.yaml") -> Dict:
    return yaml.safe_load(Path(path).read_text(encoding="utf-8"))


def _load_full_us_universe() -> Dict[str, Tuple[str, str]]:
    """S&P 500 전 종목(503개) + 나스닥 100 + IBD 50 핵심주 통합 유니버스(~550+종목) 로드."""
    merged: Dict[str, Tuple[str, str]] = {}
    sp500_path = Path("us_market/data/sp500_constituents.json")
    if sp500_path.exists():
        try:
            sp_data = json.loads(sp500_path.read_text(encoding="utf-8"))
            for sym, val in sp_data.items():
                if isinstance(val, list) and len(val) >= 2:
                    merged[sym] = (str(val[0]), str(val[1]))
        except Exception:
            pass
    # DEFAULT_US_UNIVERSE(나스닥100·IBD50·핵심성장주)로 덮어써서 정확한 거래소/기업명 유지
    merged.update(DEFAULT_US_UNIVERSE)
    return merged


def _batch_fetch_yf(tickers: List[str], period: str = "1y", chunk_size: int = 120) -> Dict[str, pd.DataFrame]:
    """yfinance 청크 배치 다운로드로 S&P500+나스닥100 550+ 종목의 1년치 일봉을 안정·고속 수집합니다."""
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


def run_us_screener(
    config_path: str = "us_market/config_us.yaml",
    universe: Dict[str, Tuple[str, str]] | None = None,
) -> Tuple[MarketPulseResult, List[Dict]]:
    """미국주식 S&P 500 + 나스닥 100 + IBD 50 전수 Stage 2 CAN SLIM 스크리닝 실행."""
    cfg = load_us_config(config_path)
    uni = universe or _load_full_us_universe()

    bench_sym = cfg["market"]["benchmark_symbol"]
    yf_list = [bench_sym] + list(uni.keys())
    fetched = _batch_fetch_yf(yf_list, period="2y")

    # 1) 시장 추세(M) - NASDAQ (^IXIC)
    nasdaq_df = fetched.get(bench_sym, pd.DataFrame())
    mp_cfg = cfg["market_pulse"]
    pulse = evaluate_market_pulse(
        nasdaq_df,
        drop_pct_threshold=mp_cfg["distribution_drop_pct"],
        lookback_days=mp_cfg["lookback_days"],
        max_distribution_days_buy=mp_cfg["max_distribution_days_buy"],
    )

    # 2) 종목별 매핑
    price_map: Dict[str, pd.DataFrame] = {
        sym: fetched[sym] for sym in uni.keys() if sym in fetched
    }

    # 3) RS Rating 산출 (L)
    rs_map = compute_rs_ratings(price_map)

    # 4) Stage 2 + 피벗/신고가/거래량(N, S) 분석
    cs_cfg = cfg["canslim"]
    risk_cfg = cfg["risk"]
    watchlist: List[Dict] = []
    all_catalog: List[Dict] = []
    pinned_us: Dict[str, Dict] = {}

    for sym, df in price_map.items():
        rs = rs_map.get(sym, 0.0)
        sig = analyze_pivot_breakout(
            symbol=sym,
            df=df,
            max_distance_52w_high=cs_cfg["max_distance_from_52w_high"],
            min_avg_volume_50d=cs_cfg["min_avg_volume_50d"],
            breakout_volume_ratio=cs_cfg["breakout_volume_ratio"],
            max_buy_slippage_pct=risk_cfg["max_buy_slippage_pct"],
        )
        name, exchange = uni[sym]
        gap_to_pivot_pct = (
            (sig.current_price - sig.pivot_price) / sig.pivot_price * 100.0
            if sig.pivot_price > 0
            else -99.0
        )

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

        stop_loss_price = round(sig.pivot_price * (1.0 + risk_cfg["stop_loss_pct"]), 2)
        item_dict = {
            "symbol": sym,
            "name": name,
            "exchange": exchange,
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
            "symbol": sym,
            "name": name,
            "current_price": sig.current_price,
            "pivot_price": sig.pivot_price,
            "stop_loss_price": stop_loss_price,
            "rs_rating": rs,
            "volume_ratio": sig.volume_ratio,
            "grade": grade,
        })
        if sym in ("NVDA", "AVGO"):
            pinned_us[sym] = item_dict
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

    # 상위 10개 + 하단 고정 관심종목(엔비디아·브로드컴) 중복 없이 추가 후 전체 RS 높은 순 정렬
    top10 = watchlist[:10]
    top10_syms = {x["symbol"] for x in top10}
    for psym in ("NVDA", "AVGO"):
        if psym in pinned_us and psym not in top10_syms:
            top10.append(pinned_us[psym])
    top10.sort(key=lambda x: x["rs_rating"], reverse=True)
    watchlist = top10 + [x for x in watchlist[10:] if x["symbol"] not in ("NVDA", "AVGO")]

    # 상위 12개 종목에 웹 차트(볼린저+200일선+RS라인+거래량) + 실적(C·A) + 기관수급(I) 첨부
    nasdaq_close = nasdaq_df["Close"] if not nasdaq_df.empty and "Close" in nasdaq_df.columns else None
    for item in watchlist[:12]:
        df_sym = price_map.get(item["symbol"])
        if df_sym is not None:
            item["chart"] = build_bollinger_chart_data(df_sym, days=150, benchmark_close=nasdaq_close)
        ca = fetch_ca_fundamentals(
            item["symbol"],
            min_quarterly_growth=cs_cfg["min_quarterly_eps_growth"],
            min_roe=cs_cfg["min_roe"],
        )
        item.update(ca)
        item.update(evaluate_institutional_sponsorship(df_sym, ca.get("inst_own_pct")))

    out_path = Path(cfg["universe"]["watchlist_file"])
    out_path.parent.mkdir(parents=True, exist_ok=True)
    all_catalog.sort(key=lambda x: x["rs_rating"], reverse=True)
    (out_path.parent / "catalog_us.json").write_text(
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
    p, wl = run_us_screener()
    print(f"[US 시장 추세(M)] {p.status} - {p.summary}")
    for item in wl[:15]:
        print(
            f"  [{item['grade']}] {item['symbol']} ({item['exchange']}) | RS:{item['rs_rating']} | "
            f"현재가:${item['current_price']:,.2f} | 피벗:${item['pivot_price']:,.2f} ({item['gap_to_pivot_pct']:+.1f}%) | "
            f"거래량:{item['volume_ratio']:.2f}x | Stage2:{item['stage2_trend']}"
        )
