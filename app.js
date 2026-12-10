"use strict";
// PC 정욱봇 뉴스 화면을 따라가는 폰 화면.
// 실시간 자료(Cloudflare Workers)를 먼저 쓰고, 안 되면 GitHub 자료(data/news.json)를 씀.
const LIVE_URL = "https://wispy-bar-1780.wjddnr2298.workers.dev";
const $ = s => document.querySelector(s);
let CFG = null, LIVE = null, GH = null, VIEW = "sec", SORT = "kr", busy = false;

function esc(s){ return String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function ago(ts){
  if(!ts) return "";
  const m = Math.max(0, Math.round((Date.now()/1000 - ts)/60));
  if(m < 60) return m + "분 전";
  const h = Math.floor(m/60);
  return h < 24 ? h + "시간 전" : Math.floor(h/24) + "일 전";
}
function cls(v){ return v == null ? "none" : v >= 0 ? "up" : "down"; }
function pct(v){
  if(v == null) return "못 받음";
  const n = String(Math.round(v * 100) / 100);
  return v >= 0 ? "▲ +" + n + "%" : "▼ " + n + "%";
}
function chg(s, which){ const q = s.quote || {}; const x = q.ok ? q[which] : null; return x ? x.chg : null; }
const kr = s => chg(s, "p1520"), nx = s => chg(s, "p2000");
const reg = s => (s.quote && s.quote.ok && s.quote.reg != null) ? s.quote.reg : null;
// 정렬값: 고른 기준 -> 없으면 직전 정규장 대비(reg) -> 둘 다 없으면 맨 아래 (PC와 같음)
const sortVal = (s, key) => key(s) ?? reg(s);

async function getJson(url, ms){
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), ms);
  try{
    const r = await fetch(url, {cache:"no-store", signal: ctl.signal});
    if(!r.ok) throw new Error("http " + r.status);
    return await r.json();
  } finally { clearTimeout(tm); }
}
const TABS = () => (CFG && (CFG.tabs || CFG.keywords)) || [];
const okData = j => j && Array.isArray(j.sectors) && Array.isArray(j.keywords);

function main(){ return (LIVE && okData(LIVE)) ? LIVE : GH; }
function keywordNews(k){
  for(const d of [LIVE, GH]){
    if(!okData(d)) continue;
    const f = d.keywords.find(x => x.k === k);
    if(f) return { news: f.news, src: d };
  }
  return null;
}

// ───── 읽은 기사(회색)·본 기사(NEW) 기억: 이 폰에 저장 (PC와 같은 방식) ─────
const READ_KEY = "jw_news_read", SEEN_KEY = "jw_news_seen";
let READ = new Set(JSON.parse(localStorage.getItem(READ_KEY) || "[]"));
let SEEN = JSON.parse(localStorage.getItem(SEEN_KEY) || "{}");
const NEWFLAGS = {};   // 탭별: 이번 자료에서 NEW 인 기사 주소
function markRead(u){
  if(!u || READ.has(u)) return;
  READ.add(u);
  const arr = [...READ].slice(-3000); READ = new Set(arr);
  localStorage.setItem(READ_KEY, JSON.stringify(arr));
}
// 같은 내용 기사 묶기: 제목이 거의 같으면 하나로 (PC와 같은 기준)
function normTitle(t){ return String(t || "").replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)/g, " ").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase(); }
function bigrams(s){ const h = new Set(); for(let i = 0; i < s.length - 1; i++) h.add(s.slice(i, i + 2)); return h; }
function groupNews(news){
  const groups = [];
  for(const n of news){
    const norm = normTitle(n.t), bg = bigrams(norm);
    let hit = null;
    for(const g of groups){
      if(norm === g.norm){ hit = g; break; }
      let inter = 0; for(const k of bg) if(g.bg.has(k)) inter++;
      const uni = bg.size + g.bg.size - inter;
      if(uni > 0 && inter / uni >= 0.55){ hit = g; break; }
    }
    if(hit) hit.more.push(n); else groups.push({ main: n, norm, bg, more: [] });
  }
  return groups;
}
function newsItem(n, more, isNew){
  const u = /^https:\/\/[^\s"'<>]+$/.test(n.u || "") ? n.u : "#";
  const read = READ.has(n.u);
  const src = more && more.length ? `${n.s} 외 ${more.length}곳` : n.s;
  const cls = read ? "read" : isNew ? "new" : "";
  return `<li class="${cls}"><a href="${esc(u)}" data-u="${esc(n.u || "")}" target="_blank" rel="noopener noreferrer"><span class="tt">${isNew && !read ? '<span class="nb">NEW</span>' : ""}${esc(n.t)}<span class="meta">${esc(src)} · ${ago(n.ts)}</span></span></a></li>`;
}
function newsList(arr){
  if(!arr || !arr.length) return '<div class="empty">최근 기사 없음</div>';
  return "<ul>" + arr.map(n => newsItem(n, null, false)).join("") + "</ul>";
}
function hookLinks(){
  document.querySelectorAll("li a[data-u]").forEach(a => a.addEventListener("click", () => {
    markRead(a.dataset.u);
    const li = a.parentElement; li.classList.remove("new"); li.classList.add("read");
    const nb = a.querySelector(".nb"); if(nb) nb.remove();
  }));
}

function renderTabs(){
  const kws = TABS();
  const tabs = [["sec", "미국 섹터별"], ...kws.map(k => ["kw:" + k, k])];
  $("#tabs").innerHTML = tabs.map(([v, n]) => `<button type="button" class="tab ${v === VIEW ? "on" : ""}" data-v="${esc(v)}">${esc(n)}</button>`).join("");
  document.querySelectorAll(".tab").forEach(b => b.addEventListener("click", () => { VIEW = b.dataset.v; FIND = ""; renderTabs(); render(); window.scrollTo(0, 0); }));
}

function renderSec(d){
  const key = SORT === "kr" ? kr : nx;
  const list = d.sectors.slice().sort((a, b) => (sortVal(b, key) ?? -999) - (sortVal(a, key) ?? -999));
  const any = list.find(s => s.quote && s.quote.ok && s.quote.close_time) || {};
  const closeDay = any.quote ? any.quote.close_time.slice(0, 5) : "";
  let h = `<div class="bar"><div class="base">기준: ${esc(d.base_day)} 15:20 · 20:00 → 미국 ${esc(closeDay)} 06:00 종가</div>
    <button type="button" id="sort">${SORT === "kr" ? "한국마감순" : "넥스트마감순"} ⇄</button></div>`;
  h += `<div class="box"><div class="cap">섹터 순위 · ${SORT === "kr" ? "한국마감대비" : "넥스트마감대비"} 많이 오른 순 (누르면 그 섹터 기사로 이동)</div>`;
  list.forEach((s, i) => {
    const v = sortVal(s, key), c = cls(v);
    const regTxt = (kr(s) == null || nx(s) == null) && reg(s) != null ? ` · 직전 정규장 대비 <span class="${i === 0 ? "" : cls(reg(s))}">${pct(reg(s))}</span>` : "";
    h += `<button type="button" class="rank ${c} ${i === 0 ? "top" : ""}" data-i="${i}">
      <div class="l1"><span>${i+1}위 ${esc(s.name)} <span class="etf">${esc(s.etf)}</span></span></div>
      <div class="l2">한국마감대비 <span class="${i === 0 ? "" : cls(kr(s))}">${pct(kr(s))}</span> / 넥스트마감대비 <span class="${i === 0 ? "" : cls(nx(s))}">${pct(nx(s))}</span>${regTxt} · 국내 참고: ${esc(s.theme)}</div>
    </button>`;
  });
  h += "</div>";
  list.forEach((s, i) => {
    h += `<div class="box" id="s${i}"><div class="sec-h"><b class="${cls(sortVal(s, key))}">${i+1}위 ${esc(s.name)}</b>
      한국마감대비 <span class="${cls(kr(s))}">${pct(kr(s))}</span> · 넥스트마감대비 <span class="${cls(nx(s))}">${pct(nx(s))}</span> (${esc(s.etf)}) · 국내 참고 테마: ${esc(s.theme)}</div>${newsList(s.news)}</div>`;
  });
  h += '<div class="note">참고용이며 투자 권유가 아닙니다.</div>';
  $("#main").innerHTML = h;
  $("#sort").addEventListener("click", () => { SORT = SORT === "kr" ? "nx" : "kr"; render(); });
  document.querySelectorAll(".rank").forEach(b => b.addEventListener("click", () => {
    const el = document.getElementById("s" + b.dataset.i);
    if(el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - $("header").offsetHeight - 6, behavior: "smooth" });
  }));
}

let FIND = "";
function renderKw(k){
  const r = keywordNews(k);
  if(!r){ $("#main").innerHTML = `<div class="box"><div class="cap">${esc(k)}</div><div class="empty">곧 자료가 들어와요</div></div>`; return; }
  let news = r.news || [];
  if(CFG && CFG.ad_pattern && (CFG.ad_filter_tabs || []).includes(k)){
    try{ const re = new RegExp(CFG.ad_pattern); news = news.filter(n => !re.test(n.t)); }catch(e){}
  }
  const groups = groupNews(news);
  // NEW: 이 탭을 지난번에 봤을 때 없던 기사 (처음 여는 탭은 NEW 없음)
  const sig = groups.map(g => g.main.u).join("|");
  if(!NEWFLAGS[k] || NEWFLAGS[k].sig !== sig){
    const seen = SEEN[k] ? new Set(SEEN[k]) : null;
    const flags = new Set();
    if(seen) for(const g of groups) if(![g.main, ...g.more].some(n => seen.has(n.u))) flags.add(g.main.u);
    NEWFLAGS[k] = { sig, flags };
    const all = new Set(SEEN[k] || []); news.forEach(n => all.add(n.u));
    SEEN[k] = [...all].slice(-500); localStorage.setItem(SEEN_KEY, JSON.stringify(SEEN));
  }
  $("#main").innerHTML = `<div class="find"><input id="find" type="search" placeholder="목록에서 찾기" value="${esc(FIND)}" enterkeyhint="search"></div><div id="kwlist"></div>
    <div class="note">새 기사는 NEW · 읽은 기사는 회색 · 같은 기사는 "외 N곳"으로 묶음</div>`;
  const draw = () => {
    const flags = NEWFLAGS[k].flags;
    const f = FIND.trim().toLowerCase();
    const shown = f ? groups.filter(g => (g.main.t + " " + g.main.s + " " + g.more.map(n => n.t).join(" ")).toLowerCase().includes(f)) : groups;
    const newN = groups.filter(g => flags.has(g.main.u) && !READ.has(g.main.u)).length;
    const dup = news.length - groups.length;
    const cap = `${esc(k)} · ${groups.length}건${dup ? ` (같은 기사 ${dup}건 묶음)` : ""}${newN ? ` · <b class="nn">NEW ${newN}건</b>` : ""}`;
    $("#kwlist").innerHTML = `<div class="box"><div class="cap">${f ? `'${esc(FIND.trim())}' 들어간 기사 ${shown.length}건 · ` : ""}${cap}</div>
      ${shown.length ? "<ul>" + shown.map(g => newsItem(g.main, g.more, flags.has(g.main.u))).join("") + "</ul>" : '<div class="empty">' + (f ? "찾는 글자가 들어간 기사가 없어요" : "최근 기사 없음") + "</div>"}</div>`;
    hookLinks();
  };
  $("#find").addEventListener("input", e => { FIND = e.target.value; draw(); });
  $("#find").addEventListener("blur", () => { if(renderLater) setTimeout(render, 0); });
  draw();
}

let renderLater = false;
function render(){
  // 찾기 칸에 글자를 치는 중이면 자동 새로고침으로 화면을 바꾸지 않음
  if(document.activeElement && document.activeElement.id === "find"){ renderLater = true; return; }
  renderLater = false;
  const d = main();
  if(!okData(d)) { $("#main").innerHTML = '<div class="empty">자료를 불러오지 못했어요. 새로 받기를 눌러 주세요.</div>'; return; }
  if(VIEW === "sec"){ renderSec(d); hookLinks(); } else renderKw(VIEW.slice(3));
}

function status(){
  const d = main();
  if(!okData(d)) { $("#upd").textContent = "불러오기 실패"; return; }
  const mins = Math.round((Date.now()/1000 - d.updated_ts)/60);
  $("#upd").textContent = (d === LIVE ? "실시간 " : "업데이트 ") + d.updated.slice(11) + " (" + (mins < 1 ? "방금" : mins + "분 전") + ")";
}

// 실시간: 섹터 시세·섹터 기사·키워드 기사를 하나씩 따로 받아 합침 (무료 한도 안에서)
// 실시간: 시세를 먼저 받아 바로 보여 주고(빠름), 기사는 받아지는 대로 채움
async function loadLive(manual){
  const f = manual ? "&fresh=1" : "", t = "&t=" + Date.now();
  const enc = encodeURIComponent;
  const val = r => r.status === "fulfilled" ? r.value : null;
  const prev = (LIVE && okData(LIVE)) ? LIVE : GH;
  const oldSec = etf => prev && okData(prev) ? prev.sectors.find(x => x.etf === etf) : null;
  const oldKw = k => prev && okData(prev) ? prev.keywords.find(x => x.k === k) : null;
  const secNewsP = Promise.allSettled(CFG.sectors.map(s => getJson(LIVE_URL + "/news?q=" + enc(s.q) + f + t, 20000)));
  const tabs = TABS();
  const kwP = Promise.allSettled(tabs.map(async k => {
    const terms = (CFG.keyword_query && CFG.keyword_query[k]) || [k];
    const rs = await Promise.allSettled(terms.map(q => getJson(LIVE_URL + "/news?q=" + enc(q) + f + t, 20000)));
    const seen = new Set(), news = [];
    for(const r of rs) if(r.status === "fulfilled" && r.value && Array.isArray(r.value.news)) for(const n of r.value.news) if(!seen.has(n.u)){ seen.add(n.u); news.push(n); }
    news.sort((x, y) => (y.ts || 0) - (x.ts || 0));
    return { news: news.slice(0, terms.length > 1 ? 60 : (CFG.keyword_limit || 20)) };
  }));
  const qs = await Promise.allSettled(CFG.sectors.map(s => getJson(LIVE_URL + "/quote?etf=" + enc(s.etf) + f + t, 20000)));
  let okQuotes = 0, baseDay = "";
  const sectors = CFG.sectors.map((s, i) => {
    let q = val(qs[i]);
    if(q && q.ok){ okQuotes++; baseDay = baseDay || q.base_day; } else { const g = oldSec(s.etf); q = g ? g.quote : { ok:false }; }
    return { name: s.name, etf: s.etf, theme: s.theme, quote: q, news: (oldSec(s.etf) || {}).news || [] };
  });
  if(!okQuotes) return null;
  const now = new Date(Date.now() + 9 * 3600 * 1000);
  const p2 = x => String(x).padStart(2, "0");
  const d = { source: "live", sectors, keywords: tabs.map(k => ({ k, news: (oldKw(k) || {}).news || [] })), base_day: baseDay,
    updated: `${now.getUTCFullYear()}-${p2(now.getUTCMonth()+1)}-${p2(now.getUTCDate())} ${p2(now.getUTCHours())}:${p2(now.getUTCMinutes())}`,
    updated_ts: Math.floor(Date.now() / 1000) };
  // 기사는 뒤에서 채움
  Promise.all([secNewsP, kwP]).then(([ns, ks]) => {
    ns.forEach((r, i) => { const n = val(r); if(n && Array.isArray(n.news) && n.news.length) d.sectors[i].news = n.news; });
    ks.forEach((r, i) => { const n = val(r); if(n && Array.isArray(n.news) && n.news.length) d.keywords[i].news = n.news; });
    if(LIVE === d){ const y = window.scrollY; render(); window.scrollTo(0, y); }
  });
  return d;
}

async function load(manual){
  if(busy) return;
  busy = true;
  const btn = $("#re");
  btn.disabled = true; btn.textContent = "받는 중…";
  const before = main() ? main().updated_ts : 0;
  const t = Date.now();
  const [c, g] = await Promise.allSettled([getJson("config.json?t=" + t, 10000), getJson("data/news.json?t=" + t, 15000)]);
  if(c.status === "fulfilled" && c.value && Array.isArray(c.value.keywords) && Array.isArray(c.value.sectors)) CFG = c.value;
  if(g.status === "fulfilled" && okData(g.value)) GH = g.value;
  if(CFG){ const l = await loadLive(manual); if(l) LIVE = l; }
  if(VIEW !== "sec" && CFG && !TABS().includes(VIEW.slice(3))) VIEW = "sec";
  renderTabs(); render(); status();
  if(manual){
    const d = main();
    btn.textContent = !okData(d) ? "실패" : d.updated_ts !== before ? "새 자료 ✓" : "최신 그대로";
  }
  setTimeout(() => { btn.textContent = "새로 받기"; btn.disabled = false; }, manual ? 1200 : 0);
  busy = false;
}

// ───── 일정 빠른 입력 (캘린더와 같은 방식, PC와 연동) ─────
function p2d(n){ return String(n).padStart(2, "0"); }
function ymdOf(d){ return d.getFullYear() + "-" + p2d(d.getMonth()+1) + "-" + p2d(d.getDate()); }
function quickEvent(text){
  let t = text.trim(); if(!t) return null;
  const base = new Date(); base.setHours(0,0,0,0);
  let date = ymdOf(base), time = "", end = "";
  let m = t.match(/^(\d{6}|\d{4})\s+/);
  if(m){
    const s = m[1], y = s.length === 6 ? 2000 + +s.slice(0,2) : base.getFullYear();
    const mo = +s.slice(-4, -2), d = +s.slice(-2), dt = new Date(y, mo-1, d);
    if(dt.getMonth() === mo-1){ date = ymdOf(dt); t = t.slice(m[0].length); }
  }
  m = t.match(/(^|\s)(\d{1,2}):(\d{2})(?=\s|$)/);
  if(m && +m[2] < 24 && +m[3] < 60){ time = p2d(+m[2]) + ":" + m[3]; t = (t.slice(0, m.index) + " " + t.slice(m.index + m[0].length)).trim(); }
  m = t.match(/(\d+)박\s*(\d+)일/);
  if(m && +m[2] > 1){ const e = new Date(date + "T00:00:00"); e.setDate(e.getDate() + +m[2] - 1); end = ymdOf(e); }
  if(!t) return null;
  return { id: crypto.randomUUID ? crypto.randomUUID() : "p-" + Date.now() + "-" + Math.random().toString(16).slice(2),
    date, time, title: t.replace(/\s+/g, " "), category: "기타", memo: "", end, deleted: false, updated: new Date().toISOString() };
}
function qmsg(html, err){ const el = $("#qmsg"); el.innerHTML = html; el.classList.toggle("err", !!err); }
async function quickAdd(){
  const inp = $("#qadd"), key = localStorage.getItem("jw_cal_key") || "";
  if(!key){ qmsg('캘린더 비밀번호를 먼저 넣어 주세요. <a href="calendar.html">캘린더 열기</a>', true); return; }
  const e = quickEvent(inp.value);
  if(!e){ qmsg("예) 261210 14:00 고객 미팅 처럼 써 주세요", true); return; }
  $("#qaddb").disabled = true; qmsg("추가하는 중…");
  try{
    const r = await fetch(LIVE_URL + "/cal", { method: "POST", cache: "no-store", headers: { "X-Key": key, "Content-Type": "application/json" }, body: JSON.stringify({ events: [e] }) });
    if(r.status === 401){ localStorage.removeItem("jw_cal_key"); qmsg('캘린더 비밀번호가 맞지 않아요. <a href="calendar.html">캘린더에서 다시 넣기</a>', true); return; }
    if(r.status === 429){ qmsg("비밀번호를 여러 번 틀려서 15분 동안 잠겼어요. 잠시 뒤 다시 해 주세요.", true); return; }
    if(!r.ok) throw new Error("http " + r.status);
    const d = new Date(e.date + "T00:00:00");
    const when = `${d.getMonth()+1}/${d.getDate()}(${"일월화수목금토"[d.getDay()]})` + (e.end ? "~" + (+e.end.slice(5,7)) + "/" + (+e.end.slice(8,10)) : "") + (e.time ? " " + e.time : "");
    qmsg(`✓ ${esc(when)} '${esc(e.title)}' 일정을 넣었어요 (PC에도 반영) · <a href="calendar.html">캘린더 보기</a>`);
    inp.value = "";
  }catch(err){ qmsg("추가하지 못했어요. 인터넷 연결을 확인해 주세요.", true); }
  finally{ $("#qaddb").disabled = false; }
}
$("#qaddb").addEventListener("click", quickAdd);
$("#qadd").addEventListener("keydown", ev => { if(ev.key === "Enter"){ ev.preventDefault(); quickAdd(); } });

$("#re").addEventListener("click", () => load(true));
document.addEventListener("visibilitychange", () => { if(!document.hidden) load(false); });
setInterval(() => load(false), 2 * 60 * 1000);
setInterval(status, 30 * 1000);
load(false);
if("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(()=>{});
