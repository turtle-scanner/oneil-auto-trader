"""
🇰🇷 국내주식 독립 자동매매 실행기 (한국투자증권 KIS API 연동).
실행 완료 시 웹 대시보드(docs/data/dashboard_data.json)를 자동 갱신합니다.
"""
from __future__ import annotations

import argparse
from datetime import datetime
from typing import Dict, List

from broker.kis_auth import KISAuth
from broker.kis_kr import KISKoreaClient
from core.dashboard_exporter import update_market_dashboard
from core.notifier import notify
from core.risk_manager import ONeilRiskManager, Position
from kr_market.screener_kr import load_kr_config, run_kr_screener


def run_kr_trading_cycle(dry_run: bool = True) -> None:
    cfg = load_kr_config()
    auth = KISAuth()
    client = KISKoreaClient(auth, dry_run=dry_run)
    risk = ONeilRiskManager(
        stop_loss_pct=cfg["risk"]["stop_loss_pct"],
        take_profit_pct=cfg["risk"]["take_profit_pct"],
        partial_take_profit_ratio=cfg["risk"]["partial_take_profit_ratio"],
        max_positions=cfg["risk"]["max_positions"],
        max_position_weight=cfg["risk"]["max_position_weight"],
    )

    mode = "PAPER" if auth.config.is_paper else "LIVE"
    notify(f"국내주식 오닐 사이클 시작 (모드: {mode}, dry_run={dry_run})", tag="KR")

    pulse, watchlist = run_kr_screener()
    notify(f"KOSPI 추세(M): {pulse.status} - {pulse.summary}", tag="KR")
    if pulse.ftd_detected:
        notify(f"🚨 [한국장 FTD 알림] {pulse.ftd_summary}", tag="KR-FTD")

    recent_trades: List[Dict] = []

    if not auth.is_configured:
        notify("KIS API 키 미설정 -> 스크리너 및 대시보드 상태만 갱신합니다.", tag="KR")
        update_market_dashboard(
            "kr",
            {
                "market": "KR",
                "currency": "KRW",
                "total_equity": 0,
                "available_cash": 0,
                "daily_pnl": 0,
                "daily_pnl_pct": 0.0,
                "total_pnl": 0,
                "total_pnl_pct": 0.0,
                "market_pulse": pulse.__dict__,
                "holdings": [],
                "watchlist": watchlist[:12],
                "equity_history": [],
                "recent_trades": [],
            },
            mode=mode,
        )
        return

    balance = client.get_balance()
    holdings = balance["holdings"]
    total_equity = balance["total_equity"]
    available_cash = balance["available_cash"]

    # 1) 보유 종목 손절(-7%) / 익절(+20%) 점검
    for h in holdings:
        pos = Position(
            symbol=h["symbol"],
            entry_price=h["avg_price"],
            quantity=h["quantity"],
        )
        decision = risk.evaluate_exit(pos, h["current_price"])
        if decision.action != "HOLD" and decision.sell_quantity > 0:
            res = client.place_order(
                symbol=h["symbol"],
                side="SELL",
                quantity=decision.sell_quantity,
                order_type="01",
            )
            notify(f"[매도] {h['symbol']} {decision.sell_quantity}주 | {decision.reason}", tag="KR")
            recent_trades.append(
                {
                    "time": datetime.now().strftime("%Y-%m-%d %H:%M"),
                    "symbol": h["symbol"],
                    "name": h["name"],
                    "side": decision.action,
                    "qty": decision.sell_quantity,
                    "price": h["current_price"],
                    "pnl_pct": round(decision.pnl_pct * 100, 2),
                }
            )

    # 2) 시장 추세(M)가 허용할 때만 피벗 돌파 종목 신규 매수
    held_symbols = {h["symbol"] for h in holdings}
    if pulse.allow_new_buys:
        for item in watchlist:
            if not item["is_breakout"] or item["symbol"] in held_symbols:
                continue
            qty = risk.calculate_order_quantity(
                total_equity=total_equity,
                available_cash=available_cash,
                current_price=item["current_price"],
                current_position_count=len(held_symbols),
            )
            if qty <= 0:
                continue
            client.place_order(
                symbol=item["symbol"],
                side="BUY",
                quantity=qty,
                order_type="01",
            )
            held_symbols.add(item["symbol"])
            available_cash -= qty * item["current_price"]
            notify(
                f"[매수] {item['symbol']} {item['name']} {qty}주 @ {item['current_price']:,.0f}원",
                tag="KR",
            )
            recent_trades.append(
                {
                    "time": datetime.now().strftime("%Y-%m-%d %H:%M"),
                    "symbol": item["symbol"],
                    "name": item["name"],
                    "side": "BUY",
                    "qty": qty,
                    "price": item["current_price"],
                    "pnl_pct": 0.0,
                }
            )

    # 3) 대시보드 JSON 갱신
    total_pnl = sum((h["current_price"] - h["avg_price"]) * h["quantity"] for h in holdings)
    cost_basis = sum(h["avg_price"] * h["quantity"] for h in holdings)
    total_pnl_pct = (total_pnl / cost_basis * 100.0) if cost_basis > 0 else 0.0

    update_market_dashboard(
        "kr",
        {
            "market": "KR",
            "currency": "KRW",
            "total_equity": round(total_equity, 0),
            "available_cash": round(available_cash, 0),
            "daily_pnl": round(total_pnl, 0),
            "daily_pnl_pct": round(total_pnl_pct, 2),
            "total_pnl": round(total_pnl, 0),
            "total_pnl_pct": round(total_pnl_pct, 2),
            "market_pulse": pulse.__dict__,
            "holdings": holdings,
            "watchlist": watchlist[:12],
            "equity_history": [
                {"date": datetime.now().strftime("%Y-%m-%d"), "equity": round(total_equity, 0)}
            ],
            "recent_trades": recent_trades,
        },
        mode=mode,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="🇰🇷 국내주식 윌리엄 오닐 자동매매 실행기")
    parser.add_argument("--live-order", action="store_true", help="실제 API 주문 전송 (미지정 시 dry-run)")
    args = parser.parse_args()
    run_kr_trading_cycle(dry_run=not args.live_order)
