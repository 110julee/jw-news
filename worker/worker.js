// 정욱봇 뉴스 실시간 자료 (Cloudflare Workers 무료)
// 새로고침을 누르면 야후 시세와 구글 뉴스를 바로 받아 줍니다. 60초 동안은 저장본을 재사용합니다.
// 계산 방식은 scripts/fetch.py 와 같습니다. (기준은 PC 정욱봇)

const ALLOW_ORIGIN = "https://110julee.github.io";
const CACHE_SECONDS = 60;
const MAX_BYTES = 5 * 1024 * 1024;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

// 기본 설정 (GitHub 저장소의 config.json 을 못 읽을 때만 사용)
const DEFAULT_CFG = {"keywords": ["상업용 부동산", "빌딩 매매", "특징주", "정치"], "keyword_when": "7d", "keyword_limit": 20, "sector_news_limit": 6, "sectors": [{"name": "반도체", "etf": "SOXX", "theme": "반도체 대형주", "q": "엔비디아 OR 필라델피아반도체 OR \"미국 반도체\""}, {"name": "빅테크·AI", "etf": "XLK", "theme": "AI·데이터센터", "q": "빅테크 OR 마이크로소프트 OR \"AI 데이터센터\""}, {"name": "보안·소프트웨어", "etf": "CIBR", "theme": "AI 보안·양자보안", "q": "사이버보안 OR 팔란티어 OR 크라우드스트라이크"}, {"name": "양자", "etf": "QTUM", "theme": "양자보안", "q": "양자컴퓨터 OR 아이온큐 OR 양자보안"}, {"name": "헬스케어·바이오", "etf": "XLV", "theme": "의료AI·바이오", "q": "일라이릴리 OR \"미국 바이오\" OR 헬스케어주"}, {"name": "에너지·전력", "etf": "XLE", "theme": "전선·전력기기", "q": "국제유가 OR \"전력 인프라\" OR 전력기기"}, {"name": "산업·로봇·우주", "etf": "XLI", "theme": "로봇·우주항공", "q": "휴머노이드 OR 우주항공 OR 스페이스X"}, {"name": "금융", "etf": "XLF", "theme": "금융·코인", "q": "비트코인 OR JP모건 OR \"미국 은행\""}, {"name": "소비·자동차", "etf": "XLY", "theme": "소비·2차전지", "q": "테슬라 OR 아마존 OR 2차전지"}]};
const CONFIG_URL = "https://raw.githubusercontent.com/110julee/jw-news/main/config.json";

// PC 정욱봇 설정을 따르는 config.json 을 1분마다 새로 읽음 -> 키워드가 바뀌어도 이 코드는 다시 붙여넣을 필요 없음
async function loadConfig() {
  try {
    const r = await fetch(CONFIG_URL, { cf: { cacheTtl: 60, cacheEverything: true }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error("http " + r.status);
    const c = await r.json();
    if (!Array.isArray(c.sectors) || !Array.isArray(c.keywords)) throw new Error("bad config");
    return c;
  } catch (e) { return DEFAULT_CFG; }
}

const KST_OFF = 9 * 3600;

async function get(url, type) {
  if (!url.startsWith("https://")) throw new Error("https only");
  let last;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "*/*" }, signal: AbortSignal.timeout(12000) });
      if (!r.ok) throw new Error("http " + r.status);
      const buf = await r.arrayBuffer();
      if (buf.byteLength > MAX_BYTES) throw new Error("too big");
      const text = new TextDecoder().decode(buf);
      return type === "json" ? JSON.parse(text) : text;
    } catch (e) { last = e; }
  }
  throw last;
}

// 한국 날짜 (y, m, d)
function kstDate(ts) {
  const d = new Date((ts + KST_OFF) * 1000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay() };
}
function prevWeekday(k) {
  let t = Date.UTC(k.y, k.m - 1, k.d);
  do { t -= 86400000; } while ([0, 6].includes(new Date(t).getUTCDay()));
  const d = new Date(t);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay() };
}
function kstTs(day, h, mi) { return Date.UTC(day.y, day.m - 1, day.d, h, mi) / 1000 - KST_OFF; }
// 뉴욕 현지시각 -> 타임스탬프 (서머타임 자동)
function nyOffset(ts) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(ts * 1000));
  const g = t => +parts.find(p => p.type === t).value;
  return (Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute")) / 1000) - Math.floor(ts / 60) * 60;
}
function nyTs(day, h, mi) {
  const guess = Date.UTC(day.y, day.m - 1, day.d, h, mi) / 1000;
  let ts = guess - nyOffset(guess);
  ts = guess - nyOffset(ts);
  return ts;
}
function nyHour(ts) { const t = ts + nyOffset(ts); const d = new Date(t * 1000); return d.getUTCHours() + d.getUTCMinutes() / 60; }
const p2 = n => String(n).padStart(2, "0");
function kstStr(ts) { const d = new Date((ts + KST_OFF) * 1000); return `${p2(d.getUTCMonth() + 1)}/${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; }
const r2 = v => Math.round(v * 100) / 100;

async function sectorQuote(etf, day) {
  let res;
  try {
    const js = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${etf}?interval=1m&range=5d&includePrePost=true`, "json");
    res = js.chart.result[0];
  } catch (e) { return { ok: false }; }
  const ts = res.timestamp || [], closes = (res.indicators.quote[0] || {}).close || [], meta = res.meta || {};
  const bars = ts.map((t, i) => [t, closes[i]]).filter(b => b[1] != null).sort((a, b) => a[0] - b[0]);
  if (!bars.length) return { ok: false };
  const b1 = kstTs(day, 15, 20), b2 = kstTs(day, 20, 0);
  const o = nyTs(day, 9, 30), c = nyTs(day, 16, 0);
  const reg = bars.filter(b => b[0] >= o && b[0] < c);
  const now = Date.now() / 1000;
  const out = { ok: true };
  const prevReg = bars.filter(b => b[0] < o && nyHour(b[0]) >= 9.5 && nyHour(b[0]) < 16);
  if (prevReg.length) { const x = prevReg[prevReg.length - 1]; out.prev_reg_close = { base: r2(x[1]), time: kstStr(x[0]) }; }
  const rmt = meta.regularMarketTime, rmp = meta.regularMarketPrice;
  if (reg.length && typeof rmt === "number" && typeof rmp === "number" && rmt >= o && rmt <= c + 60) {
    out.close = r2(rmp); out.close_time = kstStr(Math.min(rmt, c)); out.close_src = "official";
  } else if (reg.length) {
    const x = reg[reg.length - 1]; out.close = r2(x[1]); out.close_time = kstStr(x[0]); out.close_src = "last_bar";
  } else { out.close = null; }
  out.live = now < c;
  for (const [key, b] of [["p1520", b1], ["p2000", b2]]) {
    let x = null;
    for (const bar of bars) { if (bar[0] <= b) x = bar; else break; }
    if (x) out[key] = { base: r2(x[1]), time: kstStr(x[0]), chg: out.close != null ? r2((out.close / x[1] - 1) * 100) : null };
    else out[key] = null;
  }
  return out;
}

function decode(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&").trim();
}
function tag(item, name) { const m = item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)); return m ? decode(m[1]) : ""; }

async function googleNews(query, limit, when, must) {
  when = when || "1d";
  const url = "https://news.google.com/rss/search?" + new URLSearchParams({ q: query + " when:" + when, hl: "ko", gl: "KR", ceid: "KR:ko" });
  let xml;
  try { xml = await get(url, "text"); } catch (e) { return []; }
  const cutoff = Date.now() / 1000 - parseInt(when) * (when.endsWith("d") ? 86400 : 3600);
  const items = [], seen = new Set();
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    let title = tag(m[1], "title"); const link = tag(m[1], "link"); const src = tag(m[1], "source");
    if (src && title.endsWith(" - " + src)) title = title.slice(0, -(" - " + src).length);
    const t = Date.parse(tag(m[1], "pubDate")); const ts = isNaN(t) ? null : Math.floor(t / 1000);
    if (ts && ts < cutoff) continue;
    if (!/^https:\/\/[^\s"'<>]+$/.test(link)) continue;
    title = title.slice(0, 200);
    if (must && !must.some(w => title.includes(w))) continue;
    const k = title.replace(/ /g, "").slice(0, 40);
    if (!title || seen.has(k)) continue;
    seen.add(k);
    items.push({ t: title, u: link, s: src.slice(0, 60), ts });
  }
  items.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  return items.slice(0, limit);
}

async function build() {
  const cfg = await loadConfig();
  const SECTORS = cfg.sectors, KEYWORDS = cfg.keywords;
  const nowTs = Math.floor(Date.now() / 1000);
  const day = prevWeekday(kstDate(nowTs));
  const [quotes, secNews, kwNews] = await Promise.all([
    Promise.all(SECTORS.map(s => sectorQuote(s.etf, day))),
    Promise.all(SECTORS.map(s => googleNews(s.q, cfg.sector_news_limit || 6, "1d"))),
    Promise.all(KEYWORDS.map(k => googleNews(k, cfg.keyword_limit || 20, cfg.keyword_when || "7d"))),
  ]);
  const sectors = SECTORS.map((s, i) => ({ name: s.name, etf: s.etf, theme: s.theme, quote: quotes[i], news: secNews[i] }));
  const rk = x => { const v = x.quote.ok && x.quote.p1520 ? x.quote.p1520.chg : null; return v == null ? -999 : v; };
  sectors.sort((a, b) => rk(b) - rk(a));
  const n = kstDate(nowTs), nd = new Date((nowTs + KST_OFF) * 1000);
  return {
    updated: `${n.y}-${p2(n.m)}-${p2(n.d)} ${p2(nd.getUTCHours())}:${p2(nd.getUTCMinutes())}`,
    updated_ts: nowTs,
    base_day: `${p2(day.m)}/${p2(day.d)}(${"일월화수목금토"[day.wd]})`,
    sectors,
    keywords: KEYWORDS.map((k, i) => ({ k, news: kwNews[i] })),
    source: "live",
  };
}

function headers(extra) {
  return Object.assign({
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": ALLOW_ORIGIN,
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
  }, extra || {});
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: headers({ "Access-Control-Allow-Methods": "GET" }) });
    if (request.method !== "GET" || url.pathname !== "/data") return new Response("not found", { status: 404 });
    const cache = caches.default;
    const key = new Request(url.origin + "/data");
    const fresh = url.searchParams.get("fresh") === "1";
    const hit = await cache.match(key);
    // 새로 받기 버튼(fresh=1)은 10초보다 오래된 저장본이면 바로 새로 받음
    if (hit && !(fresh && Date.now() - +(hit.headers.get("X-Built") || 0) > 10000)) {
      return new Response(hit.body, { headers: headers({ "Cache-Control": "no-store", "X-Cache": "hit" }) });
    }
    const data = await build();
    const body = JSON.stringify(data);
    ctx.waitUntil(cache.put(key, new Response(body, { headers: { "Cache-Control": `max-age=${CACHE_SECONDS}`, "X-Built": String(Date.now()) } })));
    return new Response(body, { headers: headers({ "Cache-Control": "no-store", "X-Cache": "miss" }) });
  },
};

export { build, sectorQuote, googleNews, nyTs, kstTs, prevWeekday, kstDate };
