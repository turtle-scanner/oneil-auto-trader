"""
🇰🇷 한국투자증권(KIS) 국내주식 전용 API 클라이언트.

- 모의투자(VTTC*) / 실전투자(TTTC*) TR_ID 자동 분기
- 현재가 조회, 계좌 잔고/보유종목 조회, 현금 매수/매도 주문
- dry_run=True 시 실제 주문 없이 로그만 기록하는 안전장치 제공
"""
from __future__ import annotations

from typing import Dict, List
from broker.kis_auth import KISAuth


class KISKoreaClient:
    def __init__(self, auth: KISAuth, dry_run: bool = False) -> None:
        self.auth = auth
        self.dry_run = dry_run

    def get_current_price(self, symbol: str) -> Dict:
        """국내주식 현재가 및 거래량 조회 (symbol: 6자리 종목코드 예: '005930')."""
        data = self.auth.request(
            method="GET",
            path="/uapi/domestic-stock/v1/quotations/inquire-price",
            tr_id="FHKST01010100",
            params={
                "FID_COND_MRKT_DIV_CODE": "J",
                "FID_INPUT_ISCD": symbol,
            },
        )
        out = data.get("output", {})
        return {
            "symbol": symbol,
            "price": float(out.get("stck_prpr", 0)),
            "volume": float(out.get("acml_vol", 0)),
            "high": float(out.get("stck_hgpr", 0)),
            "low": float(out.get("stck_lwpr", 0)),
            "change_pct": float(out.get("prdy_ctrt", 0)),
        }

    def get_balance(self) -> Dict:
        """국내주식 계좌 총평가금액, 예수금, 보유종목 리스트 조회."""
        tr_id = "VTTC8434R" if self.auth.config.is_paper else "TTTC8434R"
        data = self.auth.request(
            method="GET",
            path="/uapi/domestic-stock/v1/trading/inquire-balance",
            tr_id=tr_id,
            params={
                "CANO": self.auth.config.account_no,
                "ACNT_PRDT_CD": self.auth.config.account_prdt_cd,
                "AFHR_FLPR_YN": "N",
                "OFL_YN": "",
                "INQR_DVSN": "02",
                "UNPR_DVSN": "01",
                "FUND_STTL_ICLD_YN": "N",
                "FNCG_AMT_AUTO_RDPT_YN": "N",
                "PRCS_DVSN": "00",
                "CTX_AREA_FK100": "",
                "CTX_AREA_NK100": "",
            },
        )
        holdings: List[Dict] = []
        for item in data.get("output1", []):
            qty = int(item.get("hldg_qty", 0))
            if qty > 0:
                holdings.append(
                    {
                        "symbol": item["pdno"],
                        "name": item.get("prdt_name", ""),
                        "quantity": qty,
                        "avg_price": float(item.get("pchs_avg_pric", 0)),
                        "current_price": float(item.get("prpr", 0)),
                        "pnl_pct": float(item.get("evlu_pfls_rt", 0)),
                    }
                )
        summary = (data.get("output2") or [{}])[0]
        return {
            "total_equity": float(summary.get("tot_evlu_amt", 0)),
            "available_cash": float(summary.get("dnca_tot_amt", 0)),
            "holdings": holdings,
        }

    def place_order(
        self,
        symbol: str,
        side: str,
        quantity: int,
        price: int = 0,
        order_type: str = "01",
    ) -> Dict:
        """
        국내주식 현금 매수/매도 주문.
        - side: 'BUY' | 'SELL'
        - order_type: '01'(시장가, price=0) | '00'(지정가)
        """
        side_up = side.upper()
        if side_up == "BUY":
            tr_id = "VTTC0802U" if self.auth.config.is_paper else "TTTC0802U"
        elif side_up == "SELL":
            tr_id = "VTTC0801U" if self.auth.config.is_paper else "TTTC0801U"
        else:
            raise ValueError("side는 BUY 또는 SELL 이어야 합니다.")

        body = {
            "CANO": self.auth.config.account_no,
            "ACNT_PRDT_CD": self.auth.config.account_prdt_cd,
            "PDNO": symbol,
            "ORD_DVSN": order_type,
            "ORD_QTY": str(quantity),
            "ORD_UNPR": "0" if order_type == "01" else str(price),
        }

        if self.dry_run:
            return {
                "dry_run": True,
                "market": "KR",
                "side": side_up,
                "symbol": symbol,
                "quantity": quantity,
                "price": price,
                "order_type": order_type,
            }

        return self.auth.request(
            method="POST",
            path="/uapi/domestic-stock/v1/trading/order-cash",
            tr_id=tr_id,
            body=body,
        )
