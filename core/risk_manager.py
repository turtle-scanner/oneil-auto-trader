"""
윌리엄 오닐 리스크 관리, 포지션 사이징 및 '8주 보유 규칙(8-Week Hold Rule)' 엔진.

[오닐의 절대 규칙]
1. 손절(Stop Loss): 매수가 대비 -7% (미국 -7.5%) 도달 시 예외 없이 전량 손절
2. 🏆 8주 보유 규칙 (8-Week Hold Rule):
   - 매수 후 3주(21일) 이내에 수익률 +20% 이상 급등한 초강세 주도주는
     조기 익절하지 않고 매수일로부터 최소 8주(56일)간 보유해 대시세를 끝까지 추종!
   - 단, 8주 보유 중이라도 매수가(본전) 이하로 밀리면 보호 청산.
3. 1차 익절(Take Profit): 일반 종목이 +20% 도달 시 50% 분할 익절
4. 추세 청산(Trailing Exit): 50일(10주) 이동평균선 하향 이탈 시 잔여 물량 전량 청산
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Optional


@dataclass
class Position:
    symbol: str
    entry_price: float
    quantity: int
    partial_sold: bool = False
    entry_date: str = ""
    exchange: str = ""  # 미국주식용 (NASD / NYSE / AMEX)
    hold_8w_until: str = ""  # 8주 보유 규칙 발동 시 만료일 (YYYY-MM-DD)


@dataclass
class ExitDecision:
    action: str          # HOLD | HOLD_8W_RULE | STOP_LOSS | PARTIAL_TAKE_PROFIT | TRAILING_MA_EXIT
    sell_quantity: int
    reason: str
    pnl_pct: float


class ONeilRiskManager:
    def __init__(
        self,
        stop_loss_pct: float = -0.07,
        take_profit_pct: float = 0.20,
        partial_take_profit_ratio: float = 0.50,
        max_positions: int = 5,
        max_position_weight: float = 0.20,
    ) -> None:
        self.stop_loss_pct = stop_loss_pct
        self.take_profit_pct = take_profit_pct
        self.partial_take_profit_ratio = partial_take_profit_ratio
        self.max_positions = max_positions
        self.max_position_weight = max_position_weight

    def calculate_order_quantity(
        self,
        total_equity: float,
        available_cash: float,
        current_price: float,
        current_position_count: int,
    ) -> int:
        """계좌 총자산과 최대 비중 제한을 고려해 안전한 매수 수량을 계산합니다."""
        if current_position_count >= self.max_positions:
            return 0
        if current_price <= 0 or available_cash <= 0:
            return 0

        budget = min(total_equity * self.max_position_weight, available_cash)
        return int(budget // current_price)

    def _parse_date(self, date_str: str) -> Optional[datetime]:
        if not date_str:
            return None
        try:
            return datetime.strptime(date_str[:10], "%Y-%m-%d")
        except Exception:
            return None

    def evaluate_exit(
        self,
        position: Position,
        current_price: float,
        ma50: Optional[float] = None,
        current_date: Optional[str] = None,
    ) -> ExitDecision:
        """보유 포지션에 대한 매도/보유(8주 보유 규칙 포함)를 오닐 규칙으로 판단합니다."""
        if position.entry_price <= 0 or position.quantity <= 0:
            return ExitDecision("HOLD", 0, "유효하지 않은 포지션", 0.0)

        pnl_pct = (current_price - position.entry_price) / position.entry_price
        now_dt = self._parse_date(current_date or "") or datetime.now()
        entry_dt = self._parse_date(position.entry_date)

        # 1. 절대 손절 규칙 (-7% ~ -7.5%)
        if pnl_pct <= self.stop_loss_pct:
            return ExitDecision(
                action="STOP_LOSS",
                sell_quantity=position.quantity,
                reason=f"오닐 절대 손절선({self.stop_loss_pct*100:.1f}%) 도달 (현재 {pnl_pct*100:.2f}%)",
                pnl_pct=round(pnl_pct, 4),
            )

        # 2. 🏆 오닐 8주 보유 규칙 체크 (매수 후 21일 이내 +20% 급등 시 발동)
        hold_until_dt = self._parse_date(position.hold_8w_until)
        if not hold_until_dt and entry_dt is not None:
            days_held = (now_dt - entry_dt).days
            if 0 <= days_held <= 21 and pnl_pct >= self.take_profit_pct:
                hold_until_dt = entry_dt + timedelta(days=56)
                position.hold_8w_until = hold_until_dt.strftime("%Y-%m-%d")

        if hold_until_dt and now_dt < hold_until_dt:
            # 8주 보유 중 본전 이탈 시에만 보호 청산
            if pnl_pct <= 0.0:
                return ExitDecision(
                    action="STOP_LOSS",
                    sell_quantity=position.quantity,
                    reason=f"8주 보유 중 본전 이탈({pnl_pct*100:.2f}%) -> 원금 보호 청산",
                    pnl_pct=round(pnl_pct, 4),
                )
            return ExitDecision(
                action="HOLD_8W_RULE",
                sell_quantity=0,
                reason=f"🏆 8주 보유 규칙 발동 중 (~{position.hold_8w_until}, 수익률 {pnl_pct*100:+.2f}%)",
                pnl_pct=round(pnl_pct, 4),
            )

        # 3. 일반 종목 +20% 1차 분할 익절 규칙
        if not position.partial_sold and pnl_pct >= self.take_profit_pct:
            sell_qty = max(1, int(position.quantity * self.partial_take_profit_ratio))
            return ExitDecision(
                action="PARTIAL_TAKE_PROFIT",
                sell_quantity=sell_qty,
                reason=f"목표 수익률(+{self.take_profit_pct*100:.0f}%) 도달 -> {sell_qty}주 분할 익절",
                pnl_pct=round(pnl_pct, 4),
            )

        # 4. 50일 이동평균선 하향 이탈 시 추세 청산
        if ma50 is not None and ma50 > 0 and current_price < ma50:
            if position.partial_sold or pnl_pct > 0.03:
                return ExitDecision(
                    action="TRAILING_MA_EXIT",
                    sell_quantity=position.quantity,
                    reason=f"50일 이동평균선({ma50:,.2f}) 이탈 -> 잔여 물량 추세 청산",
                    pnl_pct=round(pnl_pct, 4),
                )

        return ExitDecision(
            action="HOLD",
            sell_quantity=0,
            reason=f"보유 유지 (수익률 {pnl_pct*100:+.2f}%)",
            pnl_pct=round(pnl_pct, 4),
        )
