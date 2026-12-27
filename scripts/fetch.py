# -*- coding: utf-8 -*-
"""정욱봇 폰 뉴스: 무료 공개 자료(야후 시세, 구글 뉴스 RSS)를 받아 data/news.json 을 만든다.
표준 라이브러리만 사용. API 키 없음."""
import json
import os
import re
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

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, "..", "config.json"), encoding="utf-8") as _f:
    CFG = json.load(_f)
SECTORS = CFG["sectors"]
KEYWORDS = [k for k in (CFG.get("tabs") or CFG["keywords"]) if k != "미국 섹터별" and k not in CFG.get("private_tabs", [])]
AD_RE = re.compile(CFG["ad_pattern"]) if CFG.get("ad_pattern") else None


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
    try:
        hol = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "holidays.json"), encoding="utf-8"))
    except Exception:
        hol = {}
    # 주말, 한국 공휴일, 12/31 휴장 건너뜀 (PC와 같음)
    while d.weekday() >= 5 or d.strftime("%Y-%m-%d") in hol or (d.month == 12 and d.day == 31):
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
    if out.get("prev_reg_close") and out.get("close") is not None:
        out["reg"] = round((out["close"] / out["prev_reg_close"]["base"] - 1) * 100, 2)
    for key, b in (("p1520", b1), ("p2000", b2)):
        x = last_at_or_before(bars, b)
        # 나이 제한 없음: 주말·휴장 뒤에도 그 전 마지막 체결가 (PC와 같음, 12/15 수정)
        if x and out["close"] is not None:
            out[key] = {"base": round(x[1], 2), "time": kst_str(x[0]),
                        "chg": round((out["close"] / x[1] - 1) * 100, 2)}
        elif x:
            out[key] = {"base": round(x[1], 2), "time": kst_str(x[0]), "chg": None}
        else:
            out[key] = None
    return out


def google_news(query, limit, when="1d", must=None):
    url = "https://news.google.com/rss/search?" + urllib.parse.urlencode(
        {"q": query + " when:" + when, "hl": "ko", "gl": "KR", "ceid": "KR:ko"})
    try:
        root = ET.fromstring(get(url))
    except Exception as e:  # noqa
        print("news fail", query, e, file=sys.stderr)
        return []
    hours = int(when[:-1]) * (24 if when.endswith("d") else 1)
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
        news = google_news(s["q"], CFG.get("sector_news_limit", 6), "1d")
        sectors.append({"g": s.get("g", ""), "name": s["name"], "etf": s["etf"], "theme": s["theme"], "quote": q, "news": news})
        time.sleep(0.5)

    def rank_key(x):
        q = x["quote"]
        v = (q.get("p1520") or {}).get("chg") if q.get("ok") else None
        if v is None and q.get("ok"):
            v = q.get("reg")
        return -999 if v is None else v
    sectors.sort(key=rank_key, reverse=True)

    kw = []
    for k in KEYWORDS:
        terms = CFG.get("keyword_query", {}).get(k) or [k]
        q = terms[0] if len(terms) == 1 else "(" + " OR ".join(terms) + ")"
        news = google_news(q, 60, CFG.get("keyword_when", "7d"))
        if AD_RE and k in CFG.get("ad_filter_tabs", []):
            news = [n for n in news if not AD_RE.search(n["t"])]
        kw.append({"k": k, "news": news[: CFG.get("keyword_limit", 20)]})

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
