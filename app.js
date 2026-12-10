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

function newsList(arr){
  if(!arr || !arr.length) return '<div class="empty">최근 기사 없음</div>';
  return "<ul>" + arr.map(n => {
    const u = /^https:\/\/[^\s"'<>]+$/.test(n.u || "") ? n.u : "#";
    return `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer"><span class="tt">${esc(n.t)}<span class="meta">${esc(n.s)} · ${ago(n.ts)}</span></span></a></li>`;
  }).join("") + "</ul>";
}

function renderTabs(){
  const kws = (CFG && CFG.keywords) || [];
  const tabs = [["sec", "미국 섹터별"], ...kws.map(k => ["kw:" + k, k])];
  $("#tabs").innerHTML = tabs.map(([v, n]) => `<button type="button" class="tab ${v === VIEW ? "on" : ""}" data-v="${esc(v)}">${esc(n)}</button>`).join("");
  document.querySelectorAll(".tab").forEach(b => b.addEventListener("click", () => { VIEW = b.dataset.v; renderTabs(); render(); window.scrollTo(0, 0); }));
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

function renderKw(k){
  const r = keywordNews(k);
  $("#main").innerHTML = `<div class="box"><div class="cap">${esc(k)} · 최근 7일 최신순</div>${r ? newsList(r.news) : '<div class="empty">곧 자료가 들어와요 (다음 업데이트 때 반영)</div>'}</div>`;
}

function render(){
  const d = main();
  if(!okData(d)) { $("#main").innerHTML = '<div class="empty">자료를 불러오지 못했어요. 새로 받기를 눌러 주세요.</div>'; return; }
  if(VIEW === "sec") renderSec(d); else renderKw(VIEW.slice(3));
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
  const kwP = Promise.allSettled(CFG.keywords.map(k => getJson(LIVE_URL + "/news?q=" + enc(k) + f + t, 20000)));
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
  const d = { source: "live", sectors, keywords: CFG.keywords.map(k => ({ k, news: (oldKw(k) || {}).news || [] })), base_day: baseDay,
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
  if(VIEW !== "sec" && CFG && !CFG.keywords.includes(VIEW.slice(3))) VIEW = "sec";
  renderTabs(); render(); status();
  if(manual){
    const d = main();
    btn.textContent = !okData(d) ? "실패" : d.updated_ts !== before ? "새 자료 ✓" : "최신 그대로";
  }
  setTimeout(() => { btn.textContent = "새로 받기"; btn.disabled = false; }, manual ? 1200 : 0);
  busy = false;
}

$("#re").addEventListener("click", () => load(true));
document.addEventListener("visibilitychange", () => { if(!document.hidden) load(false); });
setInterval(() => load(false), 2 * 60 * 1000);
setInterval(status, 30 * 1000);
load(false);
if("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(()=>{});
