# -*- coding: utf-8 -*-
"""정욱봇 폰 뉴스: 무료 공개 자료(야후 시세, 구글 뉴스 RSS)를 받아 data/news.json 을 만든다.
표준 라이브러리만 사용. API 키 없음."""
import json
import os
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from zoneinfo import ZoneInfo

KST = ZoneInfo("Asia/Seoul")
NY = ZoneInfo("America/New_York")
MAX_BYTES = 5 * 1024 * 1024  # 응답 최대 5MB
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"

SECTORS = [
    {"name": "반도체", "etf": "SOXX", "theme": "반도체 대형주", "q": '엔비디아 OR 필라델피아반도체 OR "미국 반도체"'},
    {"name": "빅테크·AI", "etf": "XLK", "theme": "AI·데이터센터", "q": '빅테크 OR 마이크로소프트 OR "AI 데이터센터"'},
    {"name": "보안·소프트웨어", "etf": "CIBR", "theme": "AI 보안·양자보안", "q": "사이버보안 OR 팔란티어 OR 크라우드스트라이크"},
    {"name": "양자", "etf": "QTUM", "theme": "양자보안", "q": "양자컴퓨터 OR 아이온큐 OR 양자보안"},
    {"name": "헬스케어·바이오", "etf": "XLV", "theme": "의료AI·바이오", "q": '일라이릴리 OR "미국 바이오" OR 헬스케어주'},
    {"name": "에너지·전력", "etf": "XLE", "theme": "전선·전력기기", "q": '국제유가 OR "전력 인프라" OR 전력기기'},
    {"name": "산업·로봇·우주", "etf": "XLI", "theme": "로봇·우주항공", "q": "휴머노이드 OR 우주항공 OR 스페이스X"},
    {"name": "금융", "etf": "XLF", "theme": "금융·코인", "q": '비트코인 OR JP모건 OR "미국 은행"'},
    {"name": "소비·자동차", "etf": "XLY", "theme": "소비·2차전지", "q": "테슬라 OR 아마존 OR 2차전지"},
]

KEYWORDS = ["상업용 부동산", "빌딩 매매", "기준금리", "부동산 정책", "부동산 대출", "강서구 부동산", "특징주"]
KW_MUST = {"강서구 부동산": ["강서", "마곡", "화곡", "발산", "가양", "등촌", "방화"], "부동산 정책": ["부동산", "주택", "집값", "토허", "대책", "아파트"], "상업용 부동산": ["상업", "빌딩", "오피스", "상가", "부동산"], "빌딩 매매": ["빌딩", "건물", "오피스", "매매", "거래"]}
KW_QUERY = {"상업용 부동산": '"상업용 부동산"', "빌딩 매매": '"빌딩 매매" OR "빌딩 거래"', "부동산 정책": '"부동산 정책" OR 부동산대책', "부동산 대출": '"부동산 대출" OR 주담대', "강서구 부동산": "강서구 부동산 OR 마곡 OR 화곡동 OR 등촌동"}


def get(url, tries=3):
    if not url.startswith("https://"):
        raise ValueError("https 주소만 허용")
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=20) as r:
                data = r.read(MAX_BYTES + 1)
                if len(data) > MAX_BYTES:
                    raise ValueError("응답이 너무 큼")
                return data
        except Exception as e:  # noqa
            last = e
            time.sleep(2 + i * 3)
    raise last


def prev_weekday(d):
    d = d - timedelta(days=1)
    while d.weekday() >= 5:  # 토, 일 건너뜀 -> 월요일은 금요일
        d -= timedelta(days=1)
    return d


def kst_str(ts):
    return datetime.fromtimestamp(ts, KST).strftime("%m/%d %H:%M")


def last_at_or_before(bars, ts):
    best = None
    for t, c in bars:
        if t <= ts:
            best = (t, c)
        else:
            break
    return best


def sector_quote(etf, base_day):
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/%s?interval=1m&range=5d&includePrePost=true" % etf)
    try:
        js = json.loads(get(url))
        res = js["chart"]["result"][0]
        ts = res.get("timestamp") or []
        closes = res["indicators"]["quote"][0].get("close") or []
        meta = res.get("meta") or {}
    except Exception as e:  # noqa
        print("yahoo fail", etf, e, file=sys.stderr)
        return {"ok": False}
    bars = sorted((t, c) for t, c in zip(ts, closes) if c is not None)
    if not bars:
        return {"ok": False}

    b1 = datetime(base_day.year, base_day.month, base_day.day, 15, 20, tzinfo=KST).timestamp()
    b2 = datetime(base_day.year, base_day.month, base_day.day, 20, 0, tzinfo=KST).timestamp()
    # 미국 정규장: 뉴욕 날짜 = base_day, 09:30~16:00 ET (한국 시각 다음날 새벽 마감)
    o = datetime(base_day.year, base_day.month, base_day.day, 9, 30, tzinfo=NY).timestamp()
    c = datetime(base_day.year, base_day.month, base_day.day, 16, 0, tzinfo=NY).timestamp()
    reg = [(t, p) for t, p in bars if o <= t < c]
    now = time.time()
    out = {"ok": True}
    # 참고용: 그 전 미국 정규장 마감가 (시간외 거래 제외)
    prev_reg = [(t, p) for t, p in bars if t < o and 9.5 <= (lambda d: d.hour + d.minute / 60)(datetime.fromtimestamp(t, NY)) < 16]
    if prev_reg:
        out["prev_reg_close"] = {"base": round(prev_reg[-1][1], 2), "time": kst_str(prev_reg[-1][0])}
    rmt, rmp = meta.get("regularMarketTime"), meta.get("regularMarketPrice")
    if reg and isinstance(rmt, (int, float)) and isinstance(rmp, (int, float)) and o <= rmt <= c + 60:
        # 공식 정규장 종가 (마지막 1분봉보다 정확: 장 마감 동시호가 반영)
        out["close"] = round(rmp, 2)
        out["close_time"] = kst_str(min(rmt, c))
        out["close_src"] = "official"
    elif reg:
        out["close"] = round(reg[-1][1], 2)
        out["close_time"] = kst_str(reg[-1][0])
        out["close_src"] = "last_bar"
        out["live"] = now < c  # 아직 장중
    else:
        out["close"] = None
        out["live"] = now < c
    for key, b in (("p1520", b1), ("p2000", b2)):
        x = last_at_or_before(bars, b)
        if x and out["close"] is not None:
            out[key] = {"base": round(x[1], 2), "time": kst_str(x[0]),
                        "chg": round((out["close"] / x[1] - 1) * 100, 2)}
        elif x:
            out[key] = {"base": round(x[1], 2), "time": kst_str(x[0]), "chg": None}
        else:
            out[key] = None
    return out


def google_news(query, limit, hours=24, must=None):
    url = "https://news.google.com/rss/search?" + urllib.parse.urlencode(
        {"q": query + " when:1d", "hl": "ko", "gl": "KR", "ceid": "KR:ko"})
    try:
        root = ET.fromstring(get(url))
    except Exception as e:  # noqa
        print("news fail", query, e, file=sys.stderr)
        return []
    cutoff = datetime.now(timezone.utc) - timedelta(hours=hours)
    items, seen = [], set()
    for it in root.iter("item"):
        title = (it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        src_el = it.find("source")
        src = (src_el.text or "").strip() if src_el is not None else ""
        if src and title.endswith(" - " + src):
            title = title[: -len(" - " + src)]
        try:
            dt = parsedate_to_datetime(it.findtext("pubDate"))
        except Exception:  # noqa
            dt = None
        if dt and dt < cutoff:
            continue
        k = title.replace(" ", "")[:40]
        if not link.startswith("https://") or any(ch in link for ch in ' "<>\''):
            continue
        title = title[:200]
        src = src[:60]
        if must and not any(m in title for m in must):
            continue
        if not title or k in seen:
            continue
        seen.add(k)
        items.append({"t": title, "u": link, "s": src,
                      "ts": int(dt.timestamp()) if dt else None})
    items.sort(key=lambda x: x["ts"] or 0, reverse=True)
    return items[:limit]


def main():
    now = datetime.now(KST)
    base_day = prev_weekday(now.date())
    sectors = []
    for s in SECTORS:
        q = sector_quote(s["etf"], base_day)
        news = google_news(s["q"], 6)
        sectors.append({"name": s["name"], "etf": s["etf"], "theme": s["theme"], "quote": q, "news": news})
        time.sleep(0.5)

    def rank_key(x):
        q = x["quote"]
        v = (q.get("p1520") or {}).get("chg") if q.get("ok") else None
        return -999 if v is None else v
    sectors.sort(key=rank_key, reverse=True)

    kw = [{"k": k, "news": google_news(KW_QUERY.get(k, k), 10, must=KW_MUST.get(k))} for k in KEYWORDS]

    data = {
        "updated": now.strftime("%Y-%m-%d %H:%M"),
        "updated_ts": int(now.timestamp()),
        "base_day": base_day.strftime("%m/%d") + "(" + "월화수목금토일"[base_day.weekday()] + ")",
        "sectors": sectors,
        "keywords": kw,
    }
    os.makedirs("data", exist_ok=True)
    with open("data/news.json", "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    ok = sum(1 for s in sectors if s["quote"].get("ok"))
    nn = sum(len(s["news"]) for s in sectors) + sum(len(k["news"]) for k in kw)
    print("시세 %d/9, 뉴스 %d건" % (ok, nn))


if __name__ == "__main__":
    main()
