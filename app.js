"use strict";
// 실시간 자료 주소 (Cloudflare Workers). 비어 있으면 GitHub 자료만 사용
const LIVE_URL = "";
const $ = s => document.querySelector(s);
let DATA = null, curKw = "전체";

function esc(s){ return String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function ago(ts){
  if(!ts) return "";
  const m = Math.max(0, Math.round((Date.now()/1000 - ts)/60));
  if(m < 60) return m + "분 전";
  const h = Math.floor(m/60);
  return h < 24 ? h + "시간 전" : Math.floor(h/24) + "일 전";
}
function pct(v){
  if(v === null || v === undefined) return '<span>못 받음</span>';
  const cls = v > 0 ? "up" : v < 0 ? "down" : "";
  return `<span class="${cls}">${v > 0 ? "+" : ""}${v.toFixed(2)}%</span>`;
}
function newsList(arr){
  if(!arr || !arr.length) return '<div class="empty">최근 24시간 뉴스 없음</div>';
  return "<ul>" + arr.map(n => {
    const u = /^https:\/\/[^\s"'<>]+$/.test(n.u || "") ? n.u : "#";
    return `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n.t)}<span class="meta">${esc(n.s)} · ${ago(n.ts)}</span></a></li>`;
  }).join("") + "</ul>";
}

function renderSec(){
  const d = DATA, s0 = d.sectors.find(s => s.quote && s.quote.ok && s.quote.p1520) || {};
  const q0 = s0.quote || {};
  const t1 = q0.p1520 ? q0.p1520.time : "-", t2 = q0.p2000 ? q0.p2000.time : "-";
  let h = `<div class="note">한국마감대비 = 전 거래일(${esc(d.base_day)}) 한국시각 기준가 → 미국 정규장 마감가 변동률. 기준 시각: <b>15:20</b>(실제 ${esc(t1)}) / <b>20:00</b>(실제 ${esc(t2)}). 15:20 기준 큰 순서. 참고용이며 투자 권유가 아닙니다.</div>`;
  d.sectors.forEach((s, i) => {
    const q = s.quote || {};
    const c1 = q.ok && q.p1520 ? q.p1520.chg : null, c2 = q.ok && q.p2000 ? q.p2000.chg : null;
    const live = q.ok && q.live && q.close !== null ? ' <span class="live">장중</span>' : "";
    h += `<div class="card"><div class="head fold" data-i="${i}">
      <div class="rank">${i+1}</div>
      <div class="nm"><b>${esc(s.name)}</b><span class="etf">${esc(s.etf)}</span><br><span class="theme">국내 참고: ${esc(s.theme)}</span></div>
      <div class="chg">15:20 대비${live}<br><span class="v">${pct(c1)}</span><br>20:00 대비 ${pct(c2)}</div>
    </div><div class="body" id="b${i}">${newsList(s.news)}</div></div>`;
  });
  $("#sec").innerHTML = h;
}

function renderKw(){
  const d = DATA, ks = ["전체", ...d.keywords.map(k => k.k)];
  let h = '<div class="kwbar">' + ks.map(k => `<button class="chip ${k===curKw?"on":""}" data-k="${esc(k)}">${esc(k)}</button>`).join("") + "</div>";
  const list = curKw === "전체" ? d.keywords : d.keywords.filter(k => k.k === curKw);
  list.forEach(k => { h += `<div class="card"><div class="sec-title">${esc(k.k)}</div>${newsList(k.news)}</div>`; });
  $("#kw").innerHTML = h;
  document.querySelectorAll(".chip").forEach(b => b.onclick = () => { curKw = b.dataset.k; renderKw(); });
}

let busy = false;
async function getJson(url, ms){
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), ms);
  try{
    const r = await fetch(url, {cache:"no-store", signal: ctl.signal});
    if(!r.ok) throw new Error("http " + r.status);
    const j = await r.json();
    if(!j || !Array.isArray(j.sectors) || !Array.isArray(j.keywords)) throw new Error("bad data");
    return j;
  } finally { clearTimeout(tm); }
}
async function load(manual){
  if(busy) return;
  busy = true;
  const btn = $("#re");
  btn.disabled = true; btn.textContent = "확인 중…";
  try{
    let j = null;
    if(LIVE_URL){
      try{ j = await getJson(LIVE_URL + "/data", 15000); }catch(e){ j = null; }
    }
    if(!j) j = await getJson("data/news.json?t=" + Date.now(), 15000);
    const changed = !DATA || DATA.updated_ts !== j.updated_ts;
    DATA = j;
    renderSec(); renderKw();
    const mins = Math.round((Date.now()/1000 - DATA.updated_ts)/60);
    $("#upd").textContent = (DATA.source === "live" ? "실시간 " : "업데이트 ") + DATA.updated.slice(11) + " (" + (mins < 1 ? "방금" : mins + "분 전") + ")";
    if(manual) btn.textContent = changed ? "새 자료 ✓" : "최신 그대로";
  }catch(e){
    $("#upd").textContent = "불러오기 실패 (인터넷 확인)";
    if(manual) btn.textContent = "실패";
  }
  setTimeout(() => { btn.textContent = "새로고침"; btn.disabled = false; }, manual ? 1500 : 0);
  busy = false;
}
document.querySelectorAll(".tab").forEach(t => t.onclick = () => {
  document.querySelectorAll(".tab").forEach(x => x.classList.toggle("on", x === t));
  $("#sec").classList.toggle("hidden", t.dataset.v !== "sec");
  $("#kw").classList.toggle("hidden", t.dataset.v !== "kw");
  window.scrollTo(0, 0);
});
$("#re").addEventListener("click", () => load(true));
document.addEventListener("visibilitychange", () => { if(!document.hidden) load(false); });
setInterval(() => load(false), 60 * 1000);
load(false);
if("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(()=>{});
