"""
🇺🇸 한국투자증권(KIS) 미국주식 전용 API 클라이언트.

- 모의투자(VTTT* / VTTS*) / 실전투자(TTTT* / TTTS*) TR_ID 자동 분기
- 미국주식 현재가 조회, 잔고 조회, 지정가 매수/매도 주문
- 거래소 코드 매핑: 시세조회(NAS/NYS/AMS) vs 주문(NASD/NYSE/AMEX) 자동 변환
"""
from __future__ import annotations

from typing import Dict, List
from broker.kis_auth import KISAuth


EXCHANGE_TO_QUOTE = {
    "NASD": "NAS",
    "NYSE": "NYS",
    "AMEX": "AMS",
    "NAS": "NAS",
    "NYS": "NYS",
    "AMS": "AMS",
}

EXCHANGE_TO_ORDER = {
    "NAS": "NASD",
    "NYS": "NYSE",
    "AMS": "AMEX",
    "NASD": "NASD",
    "NYSE": "NYSE",
    "AMEX": "AMEX",
}


class KISUSClient:
    def __init__(self, auth: KISAuth, dry_run: bool = False) -> None:
        self.auth = auth
        self.dry_run = dry_run

    def get_current_price(self, symbol: str, exchange: str = "NASD") -> Dict:
        """미국주식 현재가 및 거래량 조회 (symbol 예: 'NVDA', 'AAPL')."""
        excd = EXCHANGE_TO_QUOTE.get(exchange.upper(), "NAS")
        data = self.auth.request(
            method="GET",
            path="/uapi/overseas-price/v1/quotations/price",
            tr_id="HHDFS00000300",
            params={
                "AUTH": "",
                "EXCD": excd,
                "SYMB": symbol.upper(),
            },
        )
        out = data.get("output", {})
        return {
            "symbol": symbol.upper(),
            "exchange": EXCHANGE_TO_ORDER.get(excd, "NASD"),
            "price": float(out.get("last") or 0),
            "volume": float(out.get("tvol") or 0),
            "change_pct": float(out.get("rate") or 0),
        }

    def get_balance(self, exchange: str = "NASD", currency: str = "USD") -> Dict:
        """미국주식 계좌 잔고 및 보유종목 조회."""
        tr_id = "VTTS3012R" if self.auth.config.is_paper else "TTTS3012R"
        excd = EXCHANGE_TO_ORDER.get(exchange.upper(), "NASD")
        data = self.auth.request(
            method="GET",
            path="/uapi/overseas-stock/v1/trading/inquire-balance",
            tr_id=tr_id,
            params={
                "CANO": self.auth.config.account_no,
                "ACNT_PRDT_CD": self.auth.config.account_prdt_cd,
                "OVRS_EXCG_CD": excd,
                "TR_CRCY_CD": currency,
                "CTX_AREA_FK200": "",
                "CTX_AREA_NK200": "",
            },
        )
        holdings: List[Dict] = []
        for item in data.get("output1", []):
            qty = int(float(item.get("ovrs_cblc_qty", 0)))
            if qty > 0:
                holdings.append(
                    {
                        "symbol": item.get("ovrs_pdno", ""),
                        "name": item.get("ovrs_item_name", ""),
                        "exchange": item.get("ovrs_excg_cd", excd),
                        "quantity": qty,
                        "avg_price": float(item.get("pchs_avg_pric", 0)),
                        "current_price": float(item.get("now_pric2", 0)),
                        "pnl_pct": float(item.get("evlu_pfls_rt", 0)),
                    }
                )
        summary = data.get("output2", {})
        return {
            "total_equity": float(summary.get("tot_evlu_pfls_amt", 0))
            + float(summary.get("frcr_pchs_amt1", 0)),
            "available_cash": float(summary.get("frcr_dncl_amt_2", 0) or 0),
            "holdings": holdings,
        }

    def place_order(
        self,
        symbol: str,
        side: str,
        quantity: int,
        price: float,
        exchange: str = "NASD",
        order_type: str = "00",
    ) -> Dict:
        """
        미국주식 매수/매도 주문.
        - KIS 미국주식은 지정가('00') 주문이 기본 (즉시 체결 원할 시 현재가 ±0.5% 지정가 활용)
        """
        side_up = side.upper()
        if side_up == "BUY":
            tr_id = "VTTT1002U" if self.auth.config.is_paper else "TTTT1002U"
        elif side_up == "SELL":
            tr_id = "VTTT1006U" if self.auth.config.is_paper else "TTTT1006U"
        else:
            raise ValueError("side는 BUY 또는 SELL 이어야 합니다.")

        excd = EXCHANGE_TO_ORDER.get(exchange.upper(), "NASD")
        body = {
            "CANO": self.auth.config.account_no,
            "ACNT_PRDT_CD": self.auth.config.account_prdt_cd,
            "OVRS_EXCG_CD": excd,
            "PDNO": symbol.upper(),
            "ORD_QTY": str(quantity),
            "OVRS_ORD_UNPR": f"{price:.2f}",
            "ORD_SVR_DVSN_CD": "0",
            "ORD_DVSN": order_type,
        }

        if self.dry_run:
            return {
                "dry_run": True,
                "market": "US",
                "exchange": excd,
                "side": side_up,
                "symbol": symbol.upper(),
                "quantity": quantity,
                "price": round(price, 2),
                "order_type": order_type,
            }

        return self.auth.request(
            method="POST",
            path="/uapi/overseas-stock/v1/trading/order",
            tr_id=tr_id,
            body=body,
        )
