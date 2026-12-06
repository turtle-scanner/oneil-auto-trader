"""윌리엄 오닐 차트 패턴 자동 탐지기 (이중바닥 / 손잡이 컵 / 평평한 베이스 / 깃발형).

입력: 최근 N거래일 OHLC 일봉 DataFrame (High, Low, Close 컬럼 필수)
출력: 웹 차트 오버레이용 패턴 리스트 (인덱스는 입력 DataFrame 기준 0..n-1)
※ 규칙 기반 근사 탐지이므로 '후보 표시'용이며, 최종 판단은 차트로 직접 확인해야 합니다.
"""
from __future__ import annotations

from typing import Dict, List, Optional

import numpy as np
import pandas as pd

COLORS = {
    "cup_handle": "#fbbf24",
    "double_bottom": "#a78bfa",
    "flat_base": "#38bdf8",
    "high_tight_flag": "#f472b6",
}


def _pt(i: int, price: float) -> Dict:
    return {"i": int(i), "price": round(float(price), 2)}


def _extrema(arr: np.ndarray, order: int, mode: str) -> List[int]:
    """order일 좌우 구간에서 최고(max)/최저(min)인 지점의 인덱스 목록."""
    n = len(arr)
    out: List[int] = []
    for i in range(order, n - order):
        seg = arr[i - order : i + order + 1]
        ok = arr[i] == (seg.max() if mode == "max" else seg.min())
        if ok and (not out or i - out[-1] > order):
            out.append(i)
    return out


def _detect_flat_base(h: np.ndarray, l: np.ndarray, c: np.ndarray, is_index: bool = False) -> Optional[Dict]:
    n = len(c)
    min_close_ratio = 0.90 if is_index else 0.92
    min_pre_rise = 0.05 if is_index else 0.10
    for length in range(65, 24, -1):  # 5주(25일) ~ 13주(65일), 가장 긴 구간 우선
        if length > n - 1:
            continue
        seg_h = h[n - length :]
        seg_l = l[n - length :]
        top, bot = float(seg_h.max()), float(seg_l.min())
        if top <= 0:
            continue
        depth = (top - bot) / top
        if depth > 0.15 or c[-1] < top * min_close_ratio:
            continue
        pre_start = max(0, n - length - 40)
        if n - length > pre_start:  # 베이스 직전 상승(선행 추세) 확인
            pre_low = float(l[pre_start : n - length].min())
            if pre_low > 0 and (float(c[n - length]) / pre_low - 1.0) < min_pre_rise:
                continue
        return {
            "type": "flat_base",
            "label": "평평한 베이스",
            "color": COLORS["flat_base"],
            "i0": int(n - length),
            "i1": int(n - 1),
            "low": round(bot, 2),
            "high": round(top, 2),
            "pivot": round(top, 2),
            "depth_pct": round(depth * 100, 1),
            "weeks": round(length / 5.0, 1),
        }
    return None


def _detect_double_bottom(h: np.ndarray, l: np.ndarray, c: np.ndarray, is_index: bool = False) -> Optional[Dict]:
    n = len(c)
    mins = _extrema(l, 4, "min")
    min_gap = 10 if is_index else 15
    max_diff = 0.08 if is_index else 0.06
    min_depth = 0.06 if is_index else 0.10
    best = None
    for ai in range(len(mins)):
        for bi in range(ai + 1, len(mins)):
            a, b = mins[ai], mins[bi]
            gap = b - a
            if gap < min_gap or gap > 80 or n - 1 - b < 3:
                continue
            la, lb = float(l[a]), float(l[b])
            if abs(lb - la) / la > max_diff:
                continue
            peak_i = a + 1 + int(np.argmax(h[a + 1 : b]))
            peak = float(h[peak_i])
            depth = (peak - min(la, lb)) / peak
            if not (min_depth <= depth <= 0.40):
                continue
            left_start = max(0, a - 30)
            left_i = left_start + int(np.argmax(h[left_start : a + 1]))
            left_top = float(h[left_i])
            if left_top < peak * 0.98 or left_i >= a:
                continue
            if c[-1] < lb * 1.04 or c[-1] < peak * 0.85 or c[-1] > peak * 1.10:
                continue  # 오른쪽 바닥에서 중간 고점(피벗) 근처까지 회복한 W만 인정
            score = (b, -abs(lb - la) / la)
            if best is None or score > best[0]:
                best = (score, left_i, left_top, a, la, peak_i, peak, b, lb, depth)
    if best is None:
        return None
    _, left_i, left_top, a, la, peak_i, peak, b, lb, depth = best
    return {
        "type": "double_bottom",
        "label": "이중바닥(W)",
        "color": COLORS["double_bottom"],
        "points": [
            _pt(left_i, left_top),
            _pt(a, la),
            _pt(peak_i, peak),
            _pt(b, lb),
            _pt(n - 1, c[-1]),
        ],
        "pivot": round(peak, 2),
        "depth_pct": round(depth * 100, 1),
    }


def _detect_cup_handle(h: np.ndarray, l: np.ndarray, c: np.ndarray, is_index: bool = False) -> Optional[Dict]:
    n = len(c)
    min_depth = 0.07 if is_index else 0.12
    min_cup_len = 25 if is_index else 30
    best = None
    for p in _extrema(h, 6, "max"):
        if p > n - 30:
            continue
        hp = float(h[p])
        m = p + int(np.argmin(l[p : n - 3]))
        lm = float(l[m])
        depth = (hp - lm) / hp
        if not (min_depth <= depth <= 0.40) or m - p < 12:
            continue
        r = m + 1 + int(np.argmax(h[m + 1 :]))
        hr = float(h[r])
        if r - m < 10 or r - p < min_cup_len or hr < hp * 0.88 or hr > hp * 1.25:
            continue
        half_level = lm + 0.5 * (hp - lm)
        if float(np.mean(c[p : r + 1] <= half_level)) < 0.25:  # V자 컵 제외 (U자만 인정)
            continue
        handle_len = n - 1 - r
        handle_pt = None
        has_handle = False
        if 5 <= handle_len <= 25:
            hi = r + int(np.argmin(l[r:]))
            hl = float(l[hi])
            pull = (hr - hl) / hr
            if not (0.03 <= pull <= 0.15) or hl < lm + 0.5 * (hr - lm):
                continue
            if c[-1] < hl or c[-1] > hr * 1.05:
                continue
            handle_pt = _pt(hi, hl)
            has_handle = True
        elif handle_len < 5:
            if c[-1] < hp * 0.90:
                continue
        else:
            continue
        cand = (r - p, p, m, r, hp, lm, hr, handle_pt, has_handle, depth)
        if best is None or cand[0] > best[0]:
            best = cand
    if best is None:
        return None
    length, p, m, r, hp, lm, hr, handle_pt, has_handle, depth = best
    return {
        "type": "cup_handle",
        "label": "손잡이 컵(Cup & Handle)" if has_handle else "컵 베이스(손잡이 대기)",
        "color": COLORS["cup_handle"],
        "p": _pt(p, hp),
        "m": _pt(m, lm),
        "r": _pt(r, hr),
        "h": handle_pt,
        "last": _pt(n - 1, c[-1]),
        "has_handle": bool(has_handle),
        "pivot": round(hr, 2),
        "depth_pct": round(depth * 100, 1),
        "weeks": round(length / 5.0, 1),
    }


def _detect_high_tight_flag(h: np.ndarray, l: np.ndarray, c: np.ndarray) -> Optional[Dict]:
    n = len(c)
    if n < 45:
        return None
    start = max(0, n - 60)
    pk = start + int(np.argmax(h[start:]))
    flag_days = n - 1 - pk
    if not (8 <= flag_days <= 30):
        return None
    pole_start = max(0, pk - 40)
    lo_i = pole_start + int(np.argmin(l[pole_start : pk + 1]))
    lo = float(l[lo_i])
    hk = float(h[pk])
    if lo <= 0 or pk - lo_i < 5 or hk / lo < 1.9:  # 8주 내 +90% 이상 급등
        return None
    flag_low = float(l[pk:].min())
    depth = (hk - flag_low) / hk
    if depth > 0.25 or c[-1] < hk * 0.80:
        return None
    return {
        "type": "high_tight_flag",
        "label": "깃발형(High Tight Flag)",
        "color": COLORS["high_tight_flag"],
        "pole": [_pt(lo_i, lo), _pt(pk, hk)],
        "i0": int(pk),
        "i1": int(n - 1),
        "low": round(flag_low, 2),
        "high": round(hk, 2),
        "pivot": round(hk, 2),
        "rise_pct": round((hk / lo - 1.0) * 100, 0),
        "depth_pct": round(depth * 100, 1),
    }


def detect_patterns(df: pd.DataFrame, is_index: bool = False) -> List[Dict]:
    """High/Low/Close 일봉에서 오닐 4대 패턴 후보를 탐지합니다."""
    if df is None or len(df) < 40:
        return []
    try:
        h = df["High"].astype(float).values
        l = df["Low"].astype(float).values
        c = df["Close"].astype(float).values
    except Exception:
        return []

    found: List[Dict] = []
    detectors = [
        lambda: _detect_high_tight_flag(h, l, c),
        lambda: _detect_cup_handle(h, l, c, is_index=is_index),
        lambda: _detect_double_bottom(h, l, c, is_index=is_index),
        lambda: _detect_flat_base(h, l, c, is_index=is_index),
    ]
    for fn in detectors:
        try:
            res = fn()
        except Exception:
            res = None
        if res:
            found.append(res)
    return found
