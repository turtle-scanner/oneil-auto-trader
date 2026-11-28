"""
한국투자증권(KIS Developers) 공통 인증 및 토큰/해시키 관리자.

- 기본값은 무조건 모의투자(KIS_IS_PAPER=true)로 동작하는 안전장치 내장
- 액세스 토큰 로컬 캐싱으로 불필요한 재발급(1분/1일 제한) 방지
- 국내(KR) / 미국(US) API 클라이언트가 공통으로 주입받아 사용
"""
from __future__ import annotations

import json
import os
import time
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Dict, Optional

import requests
from dotenv import load_dotenv


@dataclass
class KISConfig:
    is_paper: bool
    app_key: str
    app_secret: str
    account_no: str
    account_prdt_cd: str
    base_url: str


class KISAuth:
    PAPER_URL = "https://openapivts.koreainvestment.com:29443"
    LIVE_URL = "https://openapi.koreainvestment.com:9443"

    def __init__(self, env_path: Optional[str] = None, force_paper: Optional[bool] = None) -> None:
        load_dotenv(env_path)

        env_paper = os.getenv("KIS_IS_PAPER", "true").strip().lower() != "false"
        is_paper = env_paper if force_paper is None else force_paper

        prefix = "KIS_PAPER" if is_paper else "KIS_LIVE"
        self.config = KISConfig(
            is_paper=is_paper,
            app_key=os.getenv(f"{prefix}_APP_KEY", "").strip(),
            app_secret=os.getenv(f"{prefix}_APP_SECRET", "").strip(),
            account_no=os.getenv(f"{prefix}_ACCOUNT_NO", "").strip(),
            account_prdt_cd=os.getenv(f"{prefix}_ACCOUNT_PRDT_CD", "01").strip(),
            base_url=self.PAPER_URL if is_paper else self.LIVE_URL,
        )
        self._token: Optional[str] = None
        self._token_expires_at: Optional[datetime] = None
        self._cache_file = Path(
            f".kis_token_{'paper' if is_paper else 'live'}.json"
        )
        self._last_call_ts = 0.0

    @property
    def is_configured(self) -> bool:
        return bool(
            self.config.app_key
            and self.config.app_secret
            and "your_" not in self.config.app_key
        )

    def _throttle(self, min_interval_sec: float = 0.22) -> None:
        """KIS API 초당 호출 제한(모의 2건/초, 실전 20건/초) 준수용 경량 대기."""
        interval = 0.55 if self.config.is_paper else min_interval_sec
        elapsed = time.time() - self._last_call_ts
        if elapsed < interval:
            time.sleep(interval - elapsed)
        self._last_call_ts = time.time()

    def _load_cached_token(self) -> Optional[str]:
        if not self._cache_file.exists():
            return None
        try:
            data = json.loads(self._cache_file.read_text(encoding="utf-8"))
            expires_at = datetime.fromisoformat(data["expires_at"])
            if datetime.now() < expires_at - timedelta(minutes=10):
                self._token = data["access_token"]
                self._token_expires_at = expires_at
                return self._token
        except Exception:
            return None
        return None

    def get_access_token(self) -> str:
        """유효한 OAuth2 액세스 토큰을 반환합니다."""
        if self._token and self._token_expires_at:
            if datetime.now() < self._token_expires_at - timedelta(minutes=10):
                return self._token

        cached = self._load_cached_token()
        if cached:
            return cached

        if not self.is_configured:
            raise RuntimeError(
                "한국투자증권 API 키가 설정되지 않았습니다. .env.example을 .env로 복사해 키를 입력하세요."
            )

        url = f"{self.config.base_url}/oauth2/tokenP"
        payload = {
            "grant_type": "client_credentials",
            "appkey": self.config.app_key,
            "appsecret": self.config.app_secret,
        }
        res = requests.post(url, json=payload, timeout=10)
        res.raise_for_status()
        body = res.json()

        token = body["access_token"]
        expires_in = int(body.get("expires_in", 86400))
        expires_at = datetime.now() + timedelta(seconds=expires_in)

        self._token = token
        self._token_expires_at = expires_at
        self._cache_file.write_text(
            json.dumps(
                {"access_token": token, "expires_at": expires_at.isoformat()},
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )
        return token

    def get_hashkey(self, body: Dict) -> str:
        """POST 주문 요청 시 위변조 방지를 위한 KIS Hashkey를 발급합니다."""
        url = f"{self.config.base_url}/uapi/hashkey"
        headers = {
            "content-type": "application/json",
            "appkey": self.config.app_key,
            "appsecret": self.config.app_secret,
        }
        res = requests.post(url, headers=headers, json=body, timeout=10)
        res.raise_for_status()
        return res.json()["HASH"]

    def build_headers(self, tr_id: str, hashkey: Optional[str] = None) -> Dict[str, str]:
        headers = {
            "content-type": "application/json; charset=utf-8",
            "authorization": f"Bearer {self.get_access_token()}",
            "appkey": self.config.app_key,
            "appsecret": self.config.app_secret,
            "tr_id": tr_id,
            "custtype": "P",
        }
        if hashkey:
            headers["hashkey"] = hashkey
        return headers

    def request(
        self,
        method: str,
        path: str,
        tr_id: str,
        params: Optional[Dict] = None,
        body: Optional[Dict] = None,
    ) -> Dict:
        self._throttle()
        url = f"{self.config.base_url}{path}"
        hashkey = self.get_hashkey(body) if (method.upper() == "POST" and body) else None
        headers = self.build_headers(tr_id=tr_id, hashkey=hashkey)

        res = requests.request(
            method=method.upper(),
            url=url,
            headers=headers,
            params=params,
            json=body,
            timeout=10,
        )
        res.raise_for_status()
        data = res.json()
        if data.get("rt_cd") not in (None, "0"):
            raise RuntimeError(f"KIS API 오류 [{data.get('msg_cd')}]: {data.get('msg1')}")
        return data
