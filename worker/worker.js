import HOLIDAYS from "../holidays.json";   // 한국 휴장일 (repo의 holidays.json, 배포할 때 같이 묶임)
// 정욱봇 뉴스 실시간 자료 (Cloudflare Workers 무료)
// 새로 받기를 누르면 야후 시세와 구글 뉴스를 바로 받아 줍니다. 무료 한도(계산 시간)를 넘지 않게 섹터·키워드별로 나눠서 받습니다.
// 60초 동안은 저장본을 재사용합니다. 받을 수 있는 종목·검색어는 저장소의 config.json 에 있는 것만입니다.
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

async function get(url, type, tries = 2, ms = 12000) {
  if (!url.startsWith("https://")) throw new Error("https only");
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "*/*" }, signal: AbortSignal.timeout(ms) });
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
// 한국 기준일: 오늘(한국)보다 앞선 날 중 한국 장이 열린 마지막 날 (주말·공휴일·12/31 건너뜀, PC와 같음 12/28)
function krBaseDay(k) {
  let t = Date.UTC(k.y, k.m - 1, k.d);
  for (let i = 0; i < 20; i++) {
    t -= 86400000; const d = new Date(t), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, dd = d.getUTCDate(), wd = d.getUTCDay();
    if (wd === 0 || wd === 6 || (m === 12 && dd === 31) || HOLIDAYS[`${y}-${p2(m)}-${p2(dd)}`]) continue;
    return { y, m, d: dd, wd };
  }
  return prevWeekday(k);
}
const dayNum = d => d.y * 10000 + d.m * 100 + d.d;
function kstTs(day, h, mi) { return Date.UTC(day.y, day.m - 1, day.d, h, mi) / 1000 - KST_OFF; }
// 뉴욕 현지시각 -> 타임스탬프 (서머타임 자동)
let NYFMT = null;
function nyOffset(ts) {
  NYFMT = NYFMT || new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const parts = NYFMT.formatToParts(new Date(ts * 1000));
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
  const nowS = Math.floor(Date.now() / 1000), today = kstDate(nowS);
  // 미국 장 후보: 어제(한국 날짜)부터 거꾸로 평일 (1분봉에 실제 정규장이 있는 가장 최근 날)
  const cands = []; { let t = Date.UTC(today.y, today.m - 1, today.d); while (cands.length < 6) { t -= 86400000; const d = new Date(t); if (![0, 6].includes(d.getUTCDay())) cands.push({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay() }); } }
  try {
    // 야후 1분봉은 한 번에 8일까지라서 7.9일 안으로
    const p1 = Math.max(Math.min(kstTs(day, 15, 20), nyTs(cands[cands.length - 1], 9, 30)) - 4 * 86400, nowS - Math.floor(7.9 * 86400)), p2x = nowS + 60;
    const js = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(etf)}?interval=1m&period1=${p1}&period2=${p2x}&includePrePost=true`, "json");
    res = js.chart.result[0];
  } catch (e) { return { ok: false }; }
  const ts = res.timestamp || [], closes = (res.indicators.quote[0] || {}).close || [], meta = res.meta || {};
  const bars = ts.map((t, i) => [t, closes[i]]).filter(b => b[1] != null).sort((a, b) => a[0] - b[0]);
  if (!bars.length) return { ok: false };
  const b1 = kstTs(day, 15, 20), b2 = kstTs(day, 20, 0);
  let us = cands[0], o = nyTs(us, 9, 30), c = nyTs(us, 16, 0), reg = [];
  for (const d of cands) { const oo = nyTs(d, 9, 30), cc = nyTs(d, 16, 0), r = bars.filter(b => b[0] >= oo && b[0] < cc); if (r.length) { us = d; o = oo; c = cc; reg = r; break; } }
  const now = Date.now() / 1000;
  const out = { ok: true, us_day: `${p2(us.m)}/${p2(us.d)}` };
  const off = nyOffset(o);
  const hr = t => { const d = new Date((t + off) * 1000); return d.getUTCHours() + d.getUTCMinutes() / 60; };
  const prevReg = bars.filter(b => b[0] < o && hr(b[0]) >= 9.5 && hr(b[0]) < 16);
  if (prevReg.length) { const x = prevReg[prevReg.length - 1]; out.prev_reg_close = { base: r2(x[1]), time: kstStr(x[0]) }; }
  // reg: 직전 정규장 마지막 봉 대비 종가 등락률 (한국/넥스트 기준가를 못 받을 때만 화면에 표시)
  const rmt = meta.regularMarketTime, rmp = meta.regularMarketPrice;
  if (reg.length && typeof rmt === "number" && typeof rmp === "number" && rmt >= o && rmt <= c + 60) {
    out.close = r2(rmp); out.close_time = kstStr(Math.min(rmt, c)); out.close_src = "official";
  } else if (reg.length) {
    const x = reg[reg.length - 1]; out.close = r2(x[1]); out.close_time = kstStr(x[0]); out.close_src = "last_bar";
  } else { out.close = null; }
  out.live = now < c;
  if (out.prev_reg_close && out.close != null) out.reg = r2((out.close / out.prev_reg_close.base - 1) * 100);
  // 미국 장이 한국 기준일보다 먼저면(예: 추수감사절) 한국·넥스트 대비는 비우고 직전 정규장 대비로
  const early = dayNum(us) < dayNum(day);
  if (early) out.us_note = `미국 마지막 장(${out.us_day})이 한국 기준일보다 앞서서 직전 정규장 대비로 보여요`;
  for (const [key, b] of [["p1520", b1], ["p2000", b2]]) {
    if (early) { out[key] = null; continue; }
    let x = null;
    for (const bar of bars) { if (bar[0] <= b) x = bar; else break; }
    // 나이 제한 없음: 주말·미국 휴장 뒤에도 그 전 마지막 시간외 체결가를 기준으로 (PC와 같음, 12/15 수정)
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

function parseItems(xml, cutoff, must, bing) {
  const items = [], seen = new Set();
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    let title = tag(m[1], "title"), link = tag(m[1], "link");
    const src = bing ? tag(m[1], "News:Source") : tag(m[1], "source");
    if (bing) { try { link = new URL(link).searchParams.get("url") || ""; } catch (e) { link = ""; } }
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
  return items;
}

// 구글 뉴스(PC와 같은 곳)를 먼저 시도하고, 클라우드플레어에서 막히면 빙 뉴스로 대신 받음
async function googleNews(query, limit, when, must, info) {
  when = when || "1d";
  info = info || {};
  const cutoff = Date.now() / 1000 - parseInt(when) * (when.endsWith("d") ? 86400 : 3600);
  try {
    const url = "https://news.google.com/rss/search?" + new URLSearchParams({ q: query + " when:" + when, hl: "ko", gl: "KR", ceid: "KR:ko" });
    const items = parseItems(await get(url, "text", 1, 6000), cutoff, must, false);
    if (items.length) { info.src = "google"; return items.slice(0, limit); }
    info.google = "empty";
  } catch (e) { info.google = String(e && e.message || e).slice(0, 80); }
  // 구글이 막히면 빙으로 대신 (PC와 같음). 빙은 긴 OR 검색식에 기사를 적게 주므로, 적으면 낱말 8개까지 OR로 다시 찾아 합침
  const bing = async q => parseItems(await get("https://www.bing.com/news/search?" + new URLSearchParams({ q, format: "rss", setlang: "ko-KR", cc: "KR", qft: (when === "1d" || when.endsWith("h")) ? 'interval="7"' : 'interval="8"' }), "text", 1, 8000), cutoff, must, true);
  try {
    let items = await bing(query);
    info.src = "bing";
    if (items.length < 5 && / OR /.test(query)) {
      const words = [...new Set((query.match(/"[^"]+"|[^\s()"]+/g) || []).filter(w => w !== "OR"))].slice(0, 8);
      if (words.length > 1) {
        try {
          const more = await bing(words.join(" OR ")), seen = new Set(items.map(x => x.link));
          items = items.concat(more.filter(x => !seen.has(x.link))).sort((x, y) => (y.ts || 0) - (x.ts || 0));
          info.bing_words = words.length;
        } catch (e) {}
      }
    }
    return items.slice(0, limit);
  } catch (e) { info.bing = String(e && e.message || e).slice(0, 80); return []; }
}

async function build() {
  const cfg = await loadConfig();
  const SECTORS = cfg.sectors, KEYWORDS = cfg.keywords;
  const nowTs = Math.floor(Date.now() / 1000);
  const day = krBaseDay(kstDate(nowTs));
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


// ───────── 캘린더 (PC 정욱봇 ↔ 폰 양방향) ─────────
// Cloudflare 설정: KV 저장소를 이름 CAL 로 연결, 비밀번호는 Secret 변수 CAL_KEY.
// 일정은 비밀번호(X-Key)가 맞아야만 보거나 바꿀 수 있습니다.
// 항목: {id, date, time, title, category, memo, end, updated(ISO), deleted}
// 같은 id 가 양쪽에서 바뀌면 updated 가 더 늦은 쪽이 이깁니다. 지운 항목은 60일 뒤 정리합니다.
const CAL_KEY_NAME = "events";
const CAL_MAX = 3000;
const s200 = v => String(v ?? "").slice(0, 200);

// 비밀번호 비교: 길이와 상관없이 같은 시간이 걸리도록 해시로 비교
async function sha(s) { return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
async function keyOk(request, env) {
  const want = env.CAL_KEY || "";
  const got = (request.headers.get("X-Key") || "").slice(0, 200);
  if (want.length < 4 || !got) return false;
  const [a, b] = await Promise.all([sha(want), sha(got)]);
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
// 비밀번호를 여러 번 틀리면 잠시 막기 (접속 주소별, 10분에 5번 틀리면 15분 차단)
const FAILS = new Map();
function blocked(ip) {
  const f = FAILS.get(ip);
  return !!(f && f.until && f.until > Date.now());
}
function noteFail(ip) {
  const now = Date.now();
  let f = FAILS.get(ip);
  if (!f || now - f.first > 10 * 60000) f = { first: now, n: 0, until: 0 };
  f.n++;
  if (f.n >= 5) f.until = now + 15 * 60000;
  FAILS.set(ip, f);
  if (FAILS.size > 5000) FAILS.clear();
}
function cleanEvent(e) {
  if (!e || typeof e !== "object") return null;
  const id = s200(e.id).trim();
  const date = s200(e.date);
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const t = Date.parse(e.updated || "");
  return {
    id, date,
    time: /^\d{2}:\d{2}$/.test(e.time || "") ? e.time : "",
    title: s200(e.title), category: s200(e.category) || "기타",
    memo: String(e.memo ?? "").slice(0, 2000),
    end: /^\d{4}-\d{2}-\d{2}$/.test(e.end || "") ? e.end : "",
    updated: isNaN(t) ? "1970-01-01T00:00:00.000Z" : new Date(t).toISOString(),
    deleted: e.deleted === true,
  };
}
async function calLoad(env) {
  const raw = await env.CAL.get(CAL_KEY_NAME);
  try { const a = JSON.parse(raw || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function calMerge(cur, incoming) {
  const map = new Map(cur.map(e => [e.id, e]));
  let changed = false;
  for (const raw of incoming) {
    const e = cleanEvent(raw);
    if (!e) continue;
    const old = map.get(e.id);
    if (!old || Date.parse(e.updated) > Date.parse(old.updated)) {
      if (!old || JSON.stringify(old) !== JSON.stringify(e)) changed = true;
      map.set(e.id, e);
    }
  }
  const cutoff = Date.now() - 60 * 86400000;
  for (const [id, e] of map) if (e.deleted && Date.parse(e.updated) < cutoff) { map.delete(id); changed = true; }
  const list = [...map.values()].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  return { list: list.slice(-CAL_MAX), changed };
}
async function calHandle(request, env) {
  const h = headers({ "Cache-Control": "no-store" });
  if (!env.CAL || !env.CAL_KEY) return new Response(JSON.stringify({ error: "setup" }), { status: 503, headers: h });
  const ip = request.headers.get("CF-Connecting-IP") || "?";
  if (blocked(ip)) return new Response(JSON.stringify({ error: "wait" }), { status: 429, headers: Object.assign(h, { "Retry-After": "900" }) });
  if (!(await keyOk(request, env))) {
    noteFail(ip);
    await new Promise(r => setTimeout(r, 800));
    return new Response(JSON.stringify({ error: "key" }), { status: 401, headers: h });
  }
  FAILS.delete(ip);
  let list = await calLoad(env);
  if (request.method === "POST") {
    const text = await request.text();
    if (text.length > 1000000) return new Response(JSON.stringify({ error: "big" }), { status: 413, headers: h });
    let body; try { body = JSON.parse(text); } catch (e) { return new Response(JSON.stringify({ error: "json" }), { status: 400, headers: h }); }
    const incoming = Array.isArray(body) ? body : Array.isArray(body.events) ? body.events : [];
    const m = calMerge(list, incoming.slice(0, CAL_MAX));
    list = m.list;
    if (m.changed) await env.CAL.put(CAL_KEY_NAME, JSON.stringify(list));
  }
  return new Response(JSON.stringify({ events: list, server_time: new Date().toISOString() }), { headers: h });
}


const WORKER_VER = "2026-12-30 빙 대체 보강";

// ───────── 시장종합 차트 (야후 무료, PC와 같은 종목·기간) ─────────
const CHART_SYMS = ["^KS11", "^KQ11", "^KS200", "^DJI", "^IXIC", "^GSPC", "NQ=F", "KRW=X", "EWY"];
const CHART_RANGES = { "5m": "1d", "1d": "2y", "1wk": "10y", "1mo": "max" };
async function chartData(sym, iv) {
  const js = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${CHART_RANGES[iv]}&interval=${iv}`, "json");
  const res = js.chart.result[0], q = res.indicators.quote[0] || {}, ts = res.timestamp || [], m = res.meta || {};
  const O = q.open || [], H = q.high || [], L = q.low || [], C = q.close || [];
  const bars = [];
  for (let i = 0; i < ts.length; i++) if (C[i] != null && O[i] != null) bars.push([ts[i], O[i], H[i] ?? Math.max(O[i], C[i]), L[i] ?? Math.min(O[i], C[i]), C[i]]);
  return { sym, iv, price: m.regularMarketPrice ?? null, prev: m.chartPreviousClose ?? null, at: m.regularMarketTime ?? null, bars: bars.slice(-400) };
}

// ───────── 비밀번호로 잠긴 개인 자료 (PC 정욱봇이 올리고 폰이 읽음) ─────────
// theme: 키움 테마 시세판 / presets: 시가배팅 검색어 / keywords: 뉴스 키워드 목록 / issues: 핵심 이슈 (PC가 계산)
const PRIV_NAMES = ["theme", "presets", "keywords", "issues", "market", "related", "brief"];
async function privHandle(request, env, name) {
  const h = headers({ "Cache-Control": "no-store" });
  if (!env.CAL || !env.CAL_KEY) return new Response(JSON.stringify({ error: "setup" }), { status: 503, headers: h });
  const ip = request.headers.get("CF-Connecting-IP") || "?";
  if (blocked(ip)) return new Response(JSON.stringify({ error: "wait" }), { status: 429, headers: h });
  if (!(await keyOk(request, env))) { noteFail(ip); await new Promise(r => setTimeout(r, 800)); return new Response(JSON.stringify({ error: "key" }), { status: 401, headers: h }); }
  FAILS.delete(ip);
  if (!PRIV_NAMES.includes(name)) return new Response(JSON.stringify({ error: "name" }), { status: 404, headers: h });
  const kvKey = "priv:" + name;
  if (request.method === "POST") {
    const text = await request.text();
    if (text.length > 500000) return new Response(JSON.stringify({ error: "big" }), { status: 413, headers: h });
    let body; try { body = JSON.parse(text); } catch (e) { return new Response(JSON.stringify({ error: "json" }), { status: 400, headers: h }); }
    if (!body || typeof body !== "object") return new Response(JSON.stringify({ error: "json" }), { status: 400, headers: h });
    // keywords 는 양쪽(PC·폰)에서 바꿀 수 있어서, updated 가 더 늦은 쪽만 저장
    if (name === "keywords") {
      const cur = JSON.parse((await env.CAL.get(kvKey)) || "null");
      if (cur && Date.parse(cur.updated || 0) >= Date.parse(body.updated || 0)) return new Response(JSON.stringify(cur), { headers: h });
      if (!Array.isArray(body.list)) return new Response(JSON.stringify({ error: "json" }), { status: 400, headers: h });
      body = { list: body.list.slice(0, 60).map(x => String(x).slice(0, 60)), updated: new Date(Date.parse(body.updated) || Date.now()).toISOString() };
    }
    body.saved_at = new Date().toISOString();
    await env.CAL.put(kvKey, JSON.stringify(body));
    return new Response(JSON.stringify(body), { headers: h });
  }
  return new Response((await env.CAL.get(kvKey)) || "null", { headers: h });
}

// ───────── PC가 꺼져 있을 때 테마 종목 시세 (야후 무료, 약 20분 늦음) ─────────
// 종목 목록은 PC가 마지막으로 보낸 테마 시세판에서 가져옴. 키움 키는 여기 없음.
const SFX = new Map();
async function krQuote(code) {
  const tries = SFX.has(code) ? [SFX.get(code)] : [".KS", ".KQ"];
  for (const sfx of tries) {
    try {
      const js = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${code}${sfx}?range=1d&interval=1d`, "json", 1, 8000);
      const m = js.chart.result[0].meta || {};
      if (typeof m.regularMarketPrice !== "number") continue;
      SFX.set(code, sfx);
      const prev = m.chartPreviousClose ?? m.previousClose;
      const px = m.regularMarketPrice, vol = m.regularMarketVolume || 0;
      return { px, rt: prev ? (px / prev - 1) * 100 : null, amt: Math.round(px * vol / 1e6), at: m.regularMarketTime || null, hi: typeof m.regularMarketDayHigh === "number" ? m.regularMarketDayHigh : null, lo: typeof m.regularMarketDayLow === "number" ? m.regularMarketDayLow : null, base: prev || null };
    } catch (e) { }
  }
  return null;
}

// ───────── 경제 방송 유튜브 영상 제목 (공식 RSS, 전날밤 핵심이슈 주제 힌트용. PC와 같은 채널) ─────────
const YT_CHANNELS = ["UCF8AeLlUbEpKju6v1H6p8Eg"];
async function ytTitles(ch) {
  const xml = await get(`https://www.youtube.com/feeds/videos.xml?channel_id=${ch}`, "text", 1, 8000);
  const out = [];
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    const t = decode((e.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "");
    const u = (e.match(/<link[^>]*href="([^"]+)"/) || [])[1] || "";
    const ts = Math.floor(Date.parse((e.match(/<published>([^<]+)<\/published>/) || [])[1] || "") / 1000) || 0;
    if (t && /^https:\/\/www\.youtube\.com\//.test(u)) out.push({ t, u, ts });
  }
  return out.slice(0, 30);
}

function headers(extra) {
  return Object.assign({
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": ALLOW_ORIGIN,
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
  }, extra || {});
}

async function cached(ctx, keyUrl, ttl, fresh, make) {
  const cache = caches.default;
  const key = new Request(keyUrl);
  const hit = await cache.match(key);
  if (hit && !(fresh && Date.now() - +(hit.headers.get("X-Built") || 0) > 10000)) return [await hit.text(), "hit"];
  const val = await make();
  const body = JSON.stringify(val);
  // 빙으로 대신 받은 결과는 잠깐만 저장 (구글이 풀리면 바로 제대로 된 목록으로)
  const t = val && val.info && val.info.src === "bing" ? Math.min(ttl, 20) : ttl;
  ctx.waitUntil(cache.put(key, new Response(body, { headers: { "Cache-Control": `max-age=${t}`, "X-Built": String(Date.now()) } })));
  return [body, "miss"];
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: headers({ "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "X-Key, Content-Type", "Access-Control-Max-Age": "86400" }) });
    // 다른 사이트에서 브라우저로 부르는 것은 막음 (PC 정욱봇처럼 Origin 이 없는 요청은 허용)
    const origin = request.headers.get("Origin");
    if (origin && origin !== ALLOW_ORIGIN) return new Response("forbidden", { status: 403 });
    if (url.pathname === "/cal" && (request.method === "GET" || request.method === "POST")) {
      try { return await calHandle(request, env); }
      catch (e) { return new Response(JSON.stringify({ error: "fail" }), { status: 500, headers: headers() }); }
    }
    if (url.pathname.startsWith("/priv/") && request.method === "POST") {
      try { return await privHandle(request, env, url.pathname.slice(6)); }
      catch (e) { return new Response(JSON.stringify({ error: "fail" }), { status: 500, headers: headers() }); }
    }
    if (request.method !== "GET") return new Response("not found", { status: 404 });
    // 자동 배포 확인용: 지금 돌고 있는 코드 버전
    if (url.pathname === "/ver") return new Response(JSON.stringify({ ver: WORKER_VER }), { headers: headers({ "Cache-Control": "no-store" }) });
    const fresh = url.searchParams.get("fresh") === "1";
    const reply = ([body, x]) => new Response(body, { headers: headers({ "Cache-Control": "no-store", "X-Cache": x }) });
    try {
      if (url.pathname === "/quote") {
        const cfg = await loadConfig();
        const etf = url.searchParams.get("etf") || "";
        if (!cfg.sectors.some(s => s.etf === etf)) return new Response("unknown", { status: 400, headers: headers() });
        const day = krBaseDay(kstDate(Math.floor(Date.now() / 1000)));
        return reply(await cached(ctx, url.origin + "/quote/" + etf + "/" + dayNum(day), CACHE_SECONDS, fresh, async () => {
          const q = await sectorQuote(etf, day);
          q.base_day = `${p2(day.m)}/${p2(day.d)}(${"일월화수목금토"[day.wd]})`;
          q.built_ts = Math.floor(Date.now() / 1000);
          return q;
        }));
      }
      if (url.pathname === "/chart") {
        const sym = url.searchParams.get("sym") || "", iv = url.searchParams.get("iv") || "5m";
        if (!CHART_SYMS.includes(sym) || !CHART_RANGES[iv]) return new Response("unknown", { status: 400, headers: headers() });
        return reply(await cached(ctx, url.origin + "/chart/" + encodeURIComponent(sym) + "/" + iv, 60, fresh, () => chartData(sym, iv)));
      }
      if (url.pathname.startsWith("/priv/")) return await privHandle(request, env, url.pathname.slice(6));
      if (url.pathname === "/yt") {
        const ch = url.searchParams.get("ch") || YT_CHANNELS[0];
        if (!YT_CHANNELS.includes(ch)) return new Response("unknown", { status: 400, headers: headers() });
        return reply(await cached(ctx, url.origin + "/yt/" + ch, 600, fresh, async () => ({ items: await ytTitles(ch), built_ts: Math.floor(Date.now() / 1000) })));
      }
      if (url.pathname === "/krq") {
        // 비밀번호가 맞을 때만 (6자리 종목코드, 한 번에 20개까지)
        const ip = request.headers.get("CF-Connecting-IP") || "?";
        if (blocked(ip)) return new Response(JSON.stringify({ error: "wait" }), { status: 429, headers: headers() });
        if (!env.CAL_KEY || !(await keyOk(request, env))) { noteFail(ip); return new Response(JSON.stringify({ error: "key" }), { status: 401, headers: headers() }); }
        const codes = [...new Set((url.searchParams.get("codes") || "").split(",").filter(c => /^[0-9A-Z]{6}$/.test(c)))].slice(0, 20).sort();
        if (!codes.length) return new Response("empty", { status: 400, headers: headers() });
        return reply(await cached(ctx, url.origin + "/krq/" + codes.join(","), 60, fresh, async () => {
          const rs = await Promise.all(codes.map(krQuote));
          const quotes = {}; codes.forEach((c, i) => { if (rs[i]) quotes[c] = rs[i]; });
          return { quotes, built_ts: Math.floor(Date.now() / 1000) };
        }));
      }
      if (url.pathname === "/news" && request.headers.get("X-Key")) {
        // 비밀번호가 맞으면 아무 검색어나 (정욱님이 추가한 키워드, 시가배팅 검색어)
        const ip = request.headers.get("CF-Connecting-IP") || "?";
        if (blocked(ip)) return new Response(JSON.stringify({ error: "wait" }), { status: 429, headers: headers() });
        if (!env.CAL_KEY || !(await keyOk(request, env))) { noteFail(ip); return new Response(JSON.stringify({ error: "key" }), { status: 401, headers: headers() }); }
        const q = (url.searchParams.get("q") || "").slice(0, 400).trim();
        const wq = url.searchParams.get("when") || "";
        const when = /^([1-9]|1[0-9]|2[0-3])h$/.test(wq) || ["1d", "3d", "7d"].includes(wq) ? wq : "1d";   // 아침 뉴스: 4h 같은 시간 단위도 받음
        const n = Math.min(100, Math.max(1, parseInt(url.searchParams.get("n") || "30") || 30));
        if (!q) return new Response("empty", { status: 400, headers: headers() });
        return reply(await cached(ctx, url.origin + "/pnews/" + when + "/" + n + "/" + encodeURIComponent(q), CACHE_SECONDS, fresh, async () => { const info = {}; const news = await googleNews(q, n, when, null, info); return { news, info, built_ts: Math.floor(Date.now() / 1000) }; }));
      }
      if (url.pathname === "/news") {
        const cfg = await loadConfig();
        const q = url.searchParams.get("q") || "";
        let when, n;
        const sec = cfg.sectors.find(s => s.q === q);
        // 섹터 기사: 폰이 기간(밤새·전일 마감 이후)을 고를 수 있게 3일·7일도 허용, 최대 12건
        if (sec) { when = ["3d", "7d"].includes(url.searchParams.get("when")) ? url.searchParams.get("when") : "1d"; n = when === "1d" ? (cfg.sector_news_limit || 6) : 20; }
        else if (cfg.keywords.includes(q)) { when = cfg.keyword_when || "7d"; n = cfg.keyword_limit || 20; }
        else return new Response("unknown", { status: 400, headers: headers() });
        return reply(await cached(ctx, url.origin + "/news/" + when + "/" + encodeURIComponent(q), CACHE_SECONDS, fresh, async () => { const info = {}; const news = await googleNews(q, n, when, null, info); return { news, info, built_ts: Math.floor(Date.now() / 1000) }; }));
      }
    } catch (e) {
      return new Response(JSON.stringify({ error: "fail" }), { status: 502, headers: headers() });
    }
    return new Response("not found", { status: 404 });
  },
};

export { build, sectorQuote, googleNews, nyTs, kstTs, prevWeekday, kstDate };
