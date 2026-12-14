"use strict";
// 정욱봇 캘린더 (폰). PC 정욱봇과 같은 일정 저장소(Cloudflare, 비밀번호 잠금)를 함께 씀.
const API = "https://wispy-bar-1780.wjddnr2298.workers.dev/cal";
const CATS = [["계약","#C0392B"],["잔금","#A04000"],["고객 미팅","#2E86C1"],["현장 답사","#229954"],["회사 회의","#5C3E28"],
  ["대출 실행","#1F618D"],["대출 만기","#7D3C98"],["이자 납부","#D68910"],["금리 발표","#17A589"],["세금","#566573"],
  ["블로그","#C6A16B"],["시장 일정","#0E6655"],["기타","#839192"]];
// 마켓 일정 (PC '마켓 일정' 화면과 같은 분류·색, 보기 전용. PC가 올린 걸 받기만 함)
const MARKET = document.body.dataset.mode === "market";
if(MARKET) CATS.splice(0, CATS.length, ["FOMC·금리","#7D3C98"],["미국 지표","#1F618D"],["실적 발표","#C0392B"],["만기일","#D68910"],
  ["휴장","#566573"],["한국 일정","#229954"],["신규 상장","#16A085"],["기타","#839192"]);
const MAPI = "https://wispy-bar-1780.wjddnr2298.workers.dev/priv/market";
let MAT = "";
const COLOR = Object.fromEntries(CATS);
const DOW = "일월화수목금토";
const $ = s => document.querySelector(s);
// 빈 양식(남에게 주는 캘린더): 서버 연동 없이 이 폰에만 저장
const LOCAL = document.body.dataset.mode === "local";
const LS = MARKET ? { key: "jw_cal_key", ev: "jw_market_events", pend: "jw_market_pending" } : LOCAL ? { key: "blank_cal_key", ev: "blank_cal_events", pend: "blank_cal_pending" }
                 : { key: "jw_cal_key", ev: "jw_cal_events", pend: "jw_cal_pending" };

let KEY = LOCAL ? "local" : (localStorage.getItem(LS.key) || "");
let EVENTS = JSON.parse(localStorage.getItem(LS.ev) || "[]");
let PENDING = JSON.parse(localStorage.getItem(LS.pend) || "[]");
let HOL = {};
let VIEW = "m", CUR = today(), SEL = today(), syncing = false, lastSync = 0, syncErr = "";

function esc(s){ return String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function p2(n){ return String(n).padStart(2, "0"); }
function ymd(d){ return d.getFullYear() + "-" + p2(d.getMonth()+1) + "-" + p2(d.getDate()); }
function today(){ const d = new Date(); d.setHours(0,0,0,0); return d; }
function parse(s){ const [y,m,d] = s.split("-").map(Number); return new Date(y, m-1, d); }
function addDays(d, n){ const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function md(s){ const d = parse(s); return `${d.getMonth()+1}/${d.getDate()} (${DOW[d.getDay()]})`; }
function uuid(){ return crypto.randomUUID ? crypto.randomUUID() : "p-" + Date.now() + "-" + Math.random().toString(16).slice(2); }
function live(){ return EVENTS.filter(e => !e.deleted); }
// 마켓 일정: 공모주 상장은 맨 뒤, 지표·실적·FOMC 등이 위 (PC와 같음)
const IPO = e => MARKET && e.category === "신규 상장";
const RANK = e => !MARKET ? 0 : ["FOMC·금리", "미국 지표", "실적 발표"].includes(e.category) ? 0 : ["만기일", "한국 일정", "휴장"].includes(e.category) ? 1 : e.category === "신규 상장" ? 9 : 2;
function onDay(s){ return live().filter(e => e.date === s || (e.end && e.date <= s && s <= e.end)).sort((a,b) => (RANK(a) - RANK(b)) || (a.time||"").localeCompare(b.time||"")); }
function save(){ localStorage.setItem(LS.ev, JSON.stringify(EVENTS)); localStorage.setItem(LS.pend, JSON.stringify(PENDING)); }

// ───── 서버와 맞추기 (최신 수정이 이김) ─────
async function sync(manual){
  if(LOCAL){ render(); return; }
  if(!KEY || syncing) return;
  if(MARKET) return syncMarket(manual);
  syncing = true; setStatus(manual ? "받는 중…" : null);
  try{
    const send = PENDING.slice();
    const r = await fetch(API, { method: send.length ? "POST" : "GET", cache: "no-store",
      headers: Object.assign({ "X-Key": KEY }, send.length ? { "Content-Type": "application/json" } : {}),
      body: send.length ? JSON.stringify({ events: send }) : undefined });
    if(r.status === 401){ KEY = ""; localStorage.removeItem(LS.key); syncErr = "비밀번호가 맞지 않아요"; render(); return; }
    if(r.status === 503){ syncErr = "Cloudflare 설정이 아직 안 됐어요"; return; }
    if(r.status === 429){ syncErr = "비밀번호를 여러 번 틀려서 15분 동안 잠겼어요"; KEY = ""; localStorage.removeItem(LS.key); render(); return; }
    if(!r.ok) throw new Error("http " + r.status);
    const j = await r.json();
    if(!Array.isArray(j.events)) throw new Error("bad");
    const sentIds = new Set(send.map(e => e.id + "|" + e.updated));
    PENDING = PENDING.filter(e => !sentIds.has(e.id + "|" + e.updated));
    // 아직 못 보낸 내 수정은 화면에 그대로 유지
    const map = new Map(j.events.map(e => [e.id, e]));
    for(const e of PENDING){ const o = map.get(e.id); if(!o || e.updated > o.updated) map.set(e.id, e); }
    EVENTS = [...map.values()];
    syncErr = ""; lastSync = Date.now(); save(); render();
  }catch(e){ syncErr = "인터넷 연결 확인"; }
  finally{ syncing = false; setStatus(); }
}
async function syncMarket(manual){
  syncing = true; setStatus(manual ? "받는 중…" : null);
  try{
    const r = await fetch(MAPI + "?t=" + Date.now(), { cache: "no-store", headers: { "X-Key": KEY } });
    if(r.status === 401){ KEY = ""; localStorage.removeItem(LS.key); syncErr = "비밀번호가 맞지 않아요"; render(); return; }
    if(r.status === 429){ syncErr = "비밀번호를 여러 번 틀려서 15분 동안 잠겼어요"; KEY = ""; localStorage.removeItem(LS.key); render(); return; }
    if(!r.ok) throw new Error("http " + r.status);
    const j = await r.json();
    if(j && Array.isArray(j.events)){ EVENTS = j.events.filter(e => e && e.date && !e.deleted); MAT = j.updated || j.saved_at || ""; localStorage.setItem("jw_market_at", MAT); save(); syncErr = ""; }
    else syncErr = "아직 PC에서 마켓 일정을 보낸 적이 없어요";
    lastSync = Date.now(); render();
  }catch(e){ syncErr = "인터넷 연결 확인"; }
  finally{ syncing = false; setStatus(); }
}
function setStatus(txt){
  const el = $("#st");
  if(LOCAL){ el.textContent = "이 폰에만 저장돼요"; return; }
  if(txt){ el.textContent = txt; return; }
  if(syncErr){ el.textContent = syncErr; return; }
  if(!lastSync){ el.textContent = ""; return; }
  const m = Math.round((Date.now() - lastSync) / 60000);
  if(MARKET){ const a = MAT || localStorage.getItem("jw_market_at") || ""; const d = a ? new Date(a) : null;
    el.textContent = d && !isNaN(d) ? `PC 정리 ${d.getMonth()+1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}` : ""; return; }
  el.textContent = "PC와 맞춤 " + (m < 1 ? "방금" : m + "분 전") + (PENDING.length ? " · 보낼 것 " + PENDING.length : "");
}
function change(e){
  e.updated = new Date().toISOString();
  const i = EVENTS.findIndex(x => x.id === e.id);
  if(i >= 0) EVENTS[i] = e; else EVENTS.push(e);
  if(!LOCAL){ PENDING = PENDING.filter(x => x.id !== e.id); PENDING.push(e); }
  if(LOCAL && e.deleted) EVENTS = EVENTS.filter(x => x.id !== e.id);
  save(); render(); sync(false);
}

// ───── 빠른 입력: "261226 제주도여행 2박3일", "1226 14:00 미팅" ─────
function quick(text){
  let t = text.trim(); if(!t) return null;
  let date = ymd(SEL), time = "", end = "";
  let m = t.match(/^(\d{6}|\d{4})\s+/);
  if(m){
    const s = m[1]; const y = s.length === 6 ? 2000 + +s.slice(0,2) : SEL.getFullYear();
    const mo = +s.slice(-4, -2), d = +s.slice(-2);
    const dt = new Date(y, mo-1, d);
    if(dt.getMonth() === mo-1){ date = ymd(dt); t = t.slice(m[0].length); }
  }
  m = t.match(/(^|\s)(\d{1,2}):(\d{2})(?=\s|$)/);
  if(m && +m[2] < 24 && +m[3] < 60){ time = p2(+m[2]) + ":" + m[3]; t = (t.slice(0, m.index) + " " + t.slice(m.index + m[0].length)).trim(); }
  m = t.match(/(\d+)박\s*(\d+)일/);
  if(m && +m[2] > 1) end = ymd(addDays(parse(date), +m[2] - 1));
  if(!t) return null;
  return { id: uuid(), date, time, title: t.replace(/\s+/g, " "), category: "기타", memo: "", end, deleted: false };
}

// ───── 화면 ─────
function title(){
  if(VIEW === "m") return `${CUR.getFullYear()}년 ${CUR.getMonth()+1}월`;
  if(VIEW === "w"){ const s = addDays(CUR, -CUR.getDay()), e = addDays(s, 6); return `${s.getMonth()+1}/${s.getDate()} ~ ${e.getMonth()+1}/${e.getDate()}`; }
  return `${CUR.getMonth()+1}월 ${CUR.getDate()}일 (${DOW[CUR.getDay()]})`;
}
function evRow(e){
  const c = COLOR[e.category] || COLOR["기타"];
  const span = e.end ? ` · ${md(e.date)}~${md(e.end)}` : "";
  return `<div class="ev" data-id="${esc(e.id)}"><span class="c" style="background:${c}"></span><span class="t">${e.time ? "<b>" + esc(e.time) + "</b> " : ""}${esc(e.title)}<div class="m">[${esc(e.category)}]${span}${e.memo ? " · " + esc(e.memo) : ""}</div></span></div>`;
}
function dayBox(s){
  const list = onDay(s), h = HOL[s];
  let x = MARKET ? `<div class="box"><div class="cap"><span>${md(s)} 마켓 일정</span></div>` : `<div class="box"><div class="cap"><span>${md(s)} 일정</span><button type="button" id="add">+ 일정 추가</button></div>
    <div class="quick"><input id="qi" placeholder="예) ${s.slice(2,4)+s.slice(5,7)+s.slice(8,10)} 제주도여행 2박3일" enterkeyhint="done"><button type="button" id="qb">추가</button></div>
    <div class="hint">날짜(6자리)·시간(14:00)·2박3일도 알아들어요. 일정을 누르면 고치거나 지울 수 있어요.</div>`;
  if(MARKET) x += '<div class="hint">시각은 한국 시간 · (예정)은 아직 공식 확정 전 · PC에서 고치면 여기도 바뀌어요.</div>';
  if(h) x += `<div class="ev hol"><span class="c" style="background:#C83C3C"></span><span class="t">[공휴일] ${esc(h)}</span></div>`;
  x += list.length ? list.map(evRow).join("") : (h ? "" : '<div class="empty">일정 없음</div>');
  return x + "</div>";
}
function upcoming(){
  const t = today(), end = addDays(t, 30), rows = [];
  for(const e of live()){
    const last = e.end || e.date;
    if(last < ymd(t) || e.date > ymd(end)) continue;
    rows.push({ k: e.date + RANK(e) + (e.time || "99"), d: e.end ? `${md(e.date).split(" ")[0]}~${md(e.end).split(" ")[0]}` : md(e.date), x: (e.time ? e.time + " " : "") + e.title, c: COLOR[e.category] || "#839192", date: e.date, hol: false, ipo: IPO(e) });
  }
  for(let d = t; d <= end; d = addDays(d, 1)){ const s = ymd(d); if(HOL[s]) rows.push({ k: s + (MARKET ? "1" : "") + "00", d: md(s), x: "[공휴일] " + HOL[s], date: s, hol: true }); }
  rows.sort((a, b) => a.k.localeCompare(b.k));
  const row = r => `<div class="up ${r.hol ? "hol" : ""}" data-d="${esc(r.date)}"><span class="d">${esc(r.d)}</span><span class="x" ${r.hol ? "" : `style="color:${r.c}"`}>${esc(r.x)}</span></div>`;
  const main = rows.filter(r => !r.ipo), ipo = rows.filter(r => r.ipo);
  return `<div class="box"><div class="cap"><span>${MARKET ? "다가오는 마켓 일정·공휴일 (30일)" : "다가오는 일정·공휴일 (30일)"}</span></div>${main.length ? main.map(row).join("") : '<div class="empty">없음</div>'}${ipo.length ? '<div class="updiv">신규 상장</div>' + ipo.map(row).join("") : ""}</div>`;
}
function monthView(){
  const first = new Date(CUR.getFullYear(), CUR.getMonth(), 1), start = addDays(first, -first.getDay()), t = ymd(today()), sel = ymd(SEL);
  let x = '<div class="grid">' + [...DOW].map((d, i) => `<div class="dow s${i}">${d}</div>`).join("");
  for(let i = 0; i < 42; i++){
    const d = addDays(start, i), s = ymd(d), list = onDay(s), h = HOL[s];
    const cls = ["cell", "s" + d.getDay(), d.getMonth() !== CUR.getMonth() ? "other" : "", s === t ? "today" : "", s === sel ? "sel" : "", h ? "hol" : ""].join(" ");
    x += `<div class="${cls}" data-d="${s}"><div class="n">${d.getDate()}</div>${h ? `<div class="hn">${esc(h)}</div>` : ""}`;
    list.slice(0, 2).forEach(e => { x += `<div class="bar" style="background:${COLOR[e.category] || "#839192"}">${esc(e.title)}</div>`; });
    if(list.length > 2) x += `<div class="more">외 ${list.length - 2}건</div>`;
    x += "</div>";
  }
  return x + "</div>";
}
function weekView(){
  const s0 = addDays(CUR, -CUR.getDay()), t = ymd(today());
  let x = '<div class="box wk">';
  for(let i = 0; i < 7; i++){
    const d = addDays(s0, i), s = ymd(d), list = onDay(s), h = HOL[s];
    x += `<div class="day"><div class="dh s${d.getDay()} ${s === t ? "today" : ""} ${h ? "hol" : ""}" data-d="${s}"><span>${md(s)}${h ? " · " + esc(h) : ""}</span><span>${s === t ? "오늘" : ""}</span></div>${list.map(evRow).join("") || '<div class="empty">일정 없음</div>'}</div>`;
  }
  return x + "</div>";
}
// 마켓 일정 찾기: 제목·메모·분류에 들어간 일정을 날짜 상관없이 모두 (누르면 그 날로)
let MSQ = "";
// 실적 발표는 티커로도 찾기 (PC 관심 종목과 같음)
const TICK = [["엔비디아","nvda"],["애플","aapl"],["마이크로소프트","msft"],["알파벳","googl"],["구글","googl"],["아마존","amzn"],["메타","meta"],["테슬라","tsla"],
  ["마이크론","mu"],["브로드컴","avgo"],["tsmc","tsm"],["amd","amd"],["오라클","orcl"],["팔란티어","pltr"],["넷플릭스","nflx"],["삼성전자","005930"]];
function searchBox(){ return `<div class="msr"><input id="msq" type="search" placeholder="일정 찾기 (예: 마이크론, FOMC, CPI)" value="${esc(MSQ)}" enterkeyhint="search" autocomplete="off"></div><div id="msres"></div>`; }
function drawSearch(){
  const box = $("#msres"); if(!box) return;
  const q = MSQ.trim().toLowerCase();
  if(!q){ box.innerHTML = ""; return; }
  const t = ymd(today()), words = q.split(/\s+/).filter(Boolean).map(w => w.replace(/\s/g, ""));
  const hay = e => { const h = (e.title + " " + (e.memo || "") + " " + e.category + " " + (e.id || "")).toLowerCase(); return (h + " " + TICK.filter(([n]) => h.includes(n)).map(([, k]) => k).join(" ")).replace(/\s/g, ""); };
  const hits = live().filter(e => { const h = hay(e); return words.every(w => h.includes(w)); });
  const key = e => e.date + (e.time || "99");
  const up = hits.filter(e => (e.end || e.date) >= t).sort((a, b) => key(a).localeCompare(key(b)));
  const past = hits.filter(e => (e.end || e.date) < t).sort((a, b) => key(b).localeCompare(key(a)));
  const row = (e, old) => `<div class="up ${old ? "past" : ""}" data-d="${esc(e.date)}"><span class="d">${esc(md(e.date))}</span><span class="x" style="color:${COLOR[e.category] || "#839192"}">${e.time ? esc(e.time) + " " : ""}${esc(e.title)}</span></div>`;
  box.innerHTML = `<div class="box"><div class="cap"><span>'${esc(MSQ.trim())}' 들어간 일정 ${hits.length}건</span></div>${hits.length ? up.map(e => row(e, false)).join("") + (past.length ? '<div class="updiv">지난 일정</div>' + past.map(e => row(e, true)).join("") : "") : '<div class="empty">찾는 글자가 들어간 일정이 없어요</div>'}</div>`;
  box.querySelectorAll("[data-d]").forEach(el => el.addEventListener("click", () => { SEL = parse(el.dataset.d); CUR = new Date(SEL); VIEW = "d"; MSQ = ""; render(); window.scrollTo(0, 0); }));
}
function render(){
  if(!KEY){ lockScreen(); return; }
  if(document.activeElement && document.activeElement.id === "msq"){ drawSearch(); return; }   // 글자 치는 중에는 화면 그대로
  $("#ctl").style.display = $("#ctl2").style.display = "";
  $("#ttl").textContent = title();
  document.querySelectorAll(".vw").forEach(b => b.classList.toggle("on", b.dataset.v === VIEW));
  const s = ymd(VIEW === "d" ? CUR : SEL);
  let x = VIEW === "m" ? monthView() + dayBox(s) : VIEW === "w" ? weekView() + dayBox(s) : dayBox(ymd(CUR));
  $("#main").innerHTML = (MARKET ? searchBox() : "") + x + upcoming();
  if(MARKET){ const q = $("#msq"); q.addEventListener("input", () => { MSQ = q.value; drawSearch(); }); drawSearch(); }
  document.querySelectorAll("[data-d]").forEach(el => el.addEventListener("click", () => {
    SEL = parse(el.dataset.d);
    if(el.classList.contains("up")){ CUR = new Date(SEL); VIEW = "d"; window.scrollTo(0, 0); }
    render();
  }));
  if(!MARKET) document.querySelectorAll(".ev[data-id]").forEach(el => el.addEventListener("click", () => edit(EVENTS.find(e => e.id === el.dataset.id))));
  const add = $("#add"); if(add) add.addEventListener("click", () => edit(null));
  const qi = $("#qi"), qb = $("#qb");
  const go = () => { const e = quick(qi.value); if(e){ qi.value = ""; change(e); } };
  if(qb) qb.addEventListener("click", go);
  if(qi) qi.addEventListener("keydown", ev => { if(ev.key === "Enter"){ ev.preventDefault(); go(); } });
  setStatus();
}
function lockScreen(){
  $("#ctl").style.display = $("#ctl2").style.display = "none";
  $("#main").innerHTML = `<div class="lock"><b>${MARKET ? "정욱봇 비밀번호" : "캘린더 비밀번호"}</b><div style="font-size:13px;color:#8a7a66">Cloudflare에 정해 둔 비밀번호(뉴스 화면과 같은 것)를 한 번만 넣어 주세요. 이 폰에 기억돼요.</div>
    ${syncErr ? `<div class="err">${esc(syncErr)}</div>` : ""}<input id="pw" type="password" autocomplete="current-password"><button type="button" id="pwb">열기</button></div>`;
  const go = () => { const v = $("#pw").value.trim(); if(v){ KEY = v; localStorage.setItem(LS.key, v); syncErr = ""; render(); sync(true); } };
  $("#pwb").addEventListener("click", go);
  $("#pw").addEventListener("keydown", e => { if(e.key === "Enter") go(); });
}
function edit(e){
  const isNew = !e;
  const v = e ? Object.assign({}, e) : { id: uuid(), date: ymd(VIEW === "d" ? CUR : SEL), time: "", title: "", category: "기타", memo: "", end: "", deleted: false };
  const f = $("#frm");
  f.innerHTML = `<h3>${isNew ? "일정 추가" : "일정 수정"}</h3>
    <label>제목<input name="title" value="${esc(v.title)}" required></label>
    <div class="row2"><label>날짜<input name="date" type="date" value="${esc(v.date)}" required></label><label>시간 (없으면 비움)<input name="time" type="time" value="${esc(v.time)}"></label></div>
    <div class="row2"><label>끝나는 날 (여러 날일 때)<input name="end" type="date" value="${esc(v.end)}"></label>
    <label>분류<select name="category">${CATS.map(([n]) => `<option ${n === v.category ? "selected" : ""}>${n}</option>`).join("")}${COLOR[v.category] ? "" : `<option selected>${esc(v.category)}</option>`}</select></label></div>
    <label>메모<textarea name="memo" rows="2">${esc(v.memo)}</textarea></label>
    <div class="btns">${isNew ? "" : '<button type="button" class="del" id="fdel">삭제</button>'}<button type="button" id="fcancel">닫기</button><button type="button" class="pri" id="fok">저장</button></div>`;
  const dlg = $("#dlg");
  $("#fcancel").onclick = () => dlg.close();
  $("#fok").onclick = () => {
    const g = n => f.elements[n].value.trim();
    if(!g("title") || !g("date")) return;
    v.title = g("title"); v.date = g("date"); v.time = g("time"); v.category = g("category"); v.memo = g("memo");
    v.end = g("end") && g("end") > v.date ? g("end") : "";
    dlg.close(); change(v);
  };
  if(!isNew) $("#fdel").onclick = () => { if(confirm(LOCAL ? "이 일정을 지울까요?" : "이 일정을 지울까요? PC에서도 지워져요.")){ v.deleted = true; dlg.close(); change(v); } };
  f.onsubmit = ev => ev.preventDefault();
  dlg.showModal();
}

$("#prev").addEventListener("click", () => { CUR = VIEW === "m" ? new Date(CUR.getFullYear(), CUR.getMonth() - 1, 1) : addDays(CUR, VIEW === "w" ? -7 : -1); if(VIEW !== "m") SEL = new Date(CUR); render(); });
$("#next").addEventListener("click", () => { CUR = VIEW === "m" ? new Date(CUR.getFullYear(), CUR.getMonth() + 1, 1) : addDays(CUR, VIEW === "w" ? 7 : 1); if(VIEW !== "m") SEL = new Date(CUR); render(); });
$("#today").addEventListener("click", () => { CUR = today(); SEL = today(); render(); });
document.querySelectorAll(".vw").forEach(b => b.addEventListener("click", () => { VIEW = b.dataset.v; CUR = new Date(SEL); render(); }));
if($("#sync")) $("#sync").addEventListener("click", () => sync(true));
// 이 폰에서 캘린더 잠그기: 기억한 비밀번호와 저장본을 지움 (다시 열 때 비밀번호 필요)
if($("#lockb")) $("#lockb").addEventListener("click", () => {
  if(!confirm(MARKET ? "이 폰에서 잠글까요? 뉴스의 시가배팅·테마 시세도 다시 비밀번호가 필요해요." : "이 폰에서 캘린더를 잠글까요? 다음에 열 때 비밀번호를 다시 넣어야 해요.")) return;
  KEY = ""; EVENTS = []; PENDING = [];
  [LS.key, LS.ev, LS.pend].forEach(k => localStorage.removeItem(k));
  render();
});
document.addEventListener("visibilitychange", () => { if(!document.hidden) sync(false); });
setInterval(() => sync(false), (MARKET ? 5 : 1) * 60 * 1000);
setInterval(() => setStatus(), 30 * 1000);
fetch((LOCAL ? "../" : "") + "holidays.json", { cache: "no-store" }).then(r => r.json()).then(h => { HOL = h || {}; render(); }).catch(() => {});
render(); sync(false);
if("serviceWorker" in navigator) navigator.serviceWorker.register((LOCAL ? "../" : "") + "sw.js").catch(()=>{});
