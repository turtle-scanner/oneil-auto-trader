"""매매 시그널 및 체결 알림 유틸리티 (텔레그램 선택 연동 + 콘솔 로그)."""
from __future__ import annotations

import os
from datetime import datetime
import requests


def notify(message: str, tag: str = "ONEIL") -> None:
    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    formatted = f"[{ts}] [{tag}] {message}"
    print(formatted)

    token = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.getenv("TELEGRAM_CHAT_ID", "").strip()
    if token and chat_id:
        try:
            requests.post(
                f"https://api.telegram.org/bot{token}/sendMessage",
                json={"chat_id": chat_id, "text": formatted},
                timeout=5,
            )
        except Exception:
            pass
