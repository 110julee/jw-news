"use strict";
// PC 정욱봇 뉴스 화면(시장종합·테마 시세·미국 섹터별·키워드 탭)을 따라가는 폰 화면.
// 공개 자료는 비밀번호 없이, 개인 자료(테마 시세·시가배팅·내 키워드)는 비밀번호가 있어야 받음.
const LIVE_URL = "https://wispy-bar-1780.wjddnr2298.workers.dev";
const $ = s => document.querySelector(s);
let CFG = null, GH = null, VIEW = "is", SORT = "kr", GROUP = "", busy = false;
let SECQ = {}, SECN = {}, BASEDAY = "";          // 섹터 시세·기사
const KWN = {};                                   // 탭별 기사 {news, at}
let MK = {}, CH_SYM = "^KS11", CH_IV = "5m", CHART = null;
let ISSUES = null, THEME = null, KRQ = {}, THEME_SRC = "auto", PRESETS = null, PKW = null, NEEDKEY = false, LAST = 0;
const FIXED = ["핵심 이슈", "전날밤 핵심이슈", "모닝 브리핑", "당일 이슈", "시장종합", "테마 시세", "미국 섹터별"];
const BIZ = "상업용 부동산·빌딩 매매", SGB = "시가배팅 뉴스";   // 시가배팅 뉴스: PC 고정 탭, 검색어는 비밀번호 저장소(/priv/presets)에만
const isPriv = k => k === SGB || (CFG && (CFG.private_tabs || []).includes(k));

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
function num(v, d){ return v == null ? "-" : Number(v).toLocaleString("ko-KR", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
function hm(ts){ if(!ts) return ""; const d = new Date(ts * 1000); return `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`; }
function chg(s, which){ const q = SECQ[s.etf] || {}; const x = q.ok ? q[which] : null; return x ? x.chg : null; }
const kr = s => chg(s, "p1520"), nx = s => chg(s, "p2000");
const reg = s => { const q = SECQ[s.etf]; return (q && q.ok && q.reg != null) ? q.reg : null; };
const sortVal = (s, key) => key(s) ?? reg(s);

const KEY = () => localStorage.getItem("jw_cal_key") || "";
async function getJson(url, ms, auth){
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), ms || 20000);
  try{
    const h = {}; if(auth){ if(!KEY()) { NEEDKEY = true; throw new Error("nokey"); } h["X-Key"] = KEY(); }
    const r = await fetch(url, {cache:"no-store", signal: ctl.signal, headers: h});
    if(r.status === 401){ localStorage.removeItem("jw_cal_key"); NEEDKEY = true; throw new Error("key"); }
    if(r.status === 429){ NEEDKEY = "wait"; throw new Error("wait"); }
    if(!r.ok) throw new Error("http " + r.status);
    return await r.json();
  } finally { clearTimeout(tm); }
}
const enc = encodeURIComponent;
const val = r => r.status === "fulfilled" ? r.value : null;

// 탭 목록: PC 키워드 목록(비밀번호 저장소) → 없으면 기본(config.json)
function kwList(){
  let l = (PKW && Array.isArray(PKW.list) && PKW.list.length) ? PKW.list : (CFG ? (CFG.tabs || []) : []);
  // PC와 같게: 시가배팅 탭은 없앰, 상업용 부동산과 빌딩 매매는 한 탭으로
  l = l.map(k => k === "상업용 부동산" || k === "빌딩 매매" ? BIZ : k).filter(k => !FIXED.includes(k) && !/^시가배팅/.test(k));
  if(!KEY()) l = l.filter(k => !(CFG.private_tabs || []).includes(k));
  return [...new Set(l)];
}
function keyBox(why){
  if(NEEDKEY === "wait") return `<div class="box"><div class="empty">비밀번호를 여러 번 틀려서 15분 동안 잠겼어요. 잠시 뒤 다시 해 주세요.</div></div>`;
  return `<div class="box keyb"><div class="cap">${esc(why)} · 정욱봇 비밀번호 (이 폰에만 저장)</div>
    <div class="qrow"><input id="kin" type="password" autocomplete="current-password" placeholder="비밀번호"><button type="button" id="kbtn">확인</button></div></div>`;
}
function hookKey(){
  const b = $("#kbtn"); if(!b) return;
  const go = () => { const v = $("#kin").value.trim(); if(v.length < 4) return; localStorage.setItem("jw_cal_key", v); NEEDKEY = false; load(true); };
  b.addEventListener("click", go);
  $("#kin").addEventListener("keydown", e => { if(e.key === "Enter") go(); });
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
// 같은 주제 묶음에서 앞에 세울 기사 (PC와 같음): [단독] → [속보]/[긴급] → 가장 먼저 나온 것. 괄호 없는 "단독 입찰"은 단독 아님
function newsRank(t){ t = String(t || ""); return /[\[【<(]\s*단독/.test(t) ? 0 : /[\[【<(]\s*(속보|긴급)/.test(t) ? 1 : 2; }
function pickFirst(groups){
  for(const g of groups){
    if(!g.more.length) continue;
    const all = [g.main].concat(g.more).sort((a, b) => (newsRank(a.t) - newsRank(b.t)) || ((a.ts || 9e9) - (b.ts || 9e9)));
    g.main = all[0]; g.more = all.slice(1);
  }
  return groups;
}
function newsItem(n, more, isNew, rel){
  const u = /^https:\/\/[^\s"'<>]+$/.test(n.u || "") ? n.u : "#";
  const read = READ.has(n.u);
  const src = more && more.length ? `${n.s} 외 ${more.length}곳` : n.s;
  const cls = read ? "read" : isNew ? "new" : "";
  return `<li class="${cls}"><a href="${esc(u)}" data-u="${esc(n.u || "")}" target="_blank" rel="noopener noreferrer"><span class="tt">${isNew && !read ? '<span class="nb">NEW</span>' : ""}${esc(n.t)}<span class="meta">${esc(src)} · ${ago(n.ts)}</span></span></a>${rel ? relBtn(rel) : ""}</li>`;
}
function winList(arr, w, lim, sec){
  arr = arr || [];
  const cur = arr.filter(n => inWin(n, w)).slice(0, lim), old = arr.filter(n => !inWin(n, w) && (!w.oldFrom || !n.ts || n.ts >= w.oldFrom)).slice(0, 3);
  const it = n => newsItem(n, null, false, sec ? { title: n.t, sec } : null);
  let h = cur.length ? "<ul>" + cur.map(it).join("") + "</ul>" : '<div class="empty">이 기간 기사 없음</div>';
  if(old.length) h += '<div class="oldcap">그 이전 기사</div><ul class="oldl">' + old.map(it).join("") + "</ul>";
  return h;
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
  const tabs = [["is", "전날밤 핵심이슈"], ["br", "모닝 브리핑"], ["td", "당일 이슈"], ["mk", "시장종합"], ["th", "테마 시세"], ["sec", "미국 섹터별"], ...(KEY() ? [["kw:" + SGB, SGB]] : []), ...kwList().map(k => ["kw:" + k, k])];
  $("#tabs").innerHTML = tabs.map(([v, n]) => `<button type="button" class="tab ${v === VIEW ? "on" : ""}" data-v="${esc(v)}">${esc(n)}</button>`).join("");
  document.querySelectorAll(".tab").forEach(b => b.addEventListener("click", () => { VIEW = b.dataset.v; FIND = ""; renderTabs(); render(); window.scrollTo(0, 0); load(false, true); }));
}

// ───── 기사 시간 범위 (PC와 같음) ─────
// 자동: 09시 전 = 전날 20:00~지금 / 09시 후 = 직전 거래일 15:30(장 마감)~지금. 밤새 = 전날 20:00~오늘 08:00. 24시간.
let WIN = "auto", HOL = {};
const KST = 9 * 3600;
function kstParts(ts){ const d = new Date((ts + KST) * 1000); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), wd: d.getUTCDay() }; }
function kstAt(p, dayOff, h, mi){ return Date.UTC(p.y, p.m - 1, p.d + dayOff, h, mi || 0) / 1000 - KST; }
function ymdK(ts){ const p = kstParts(ts); return `${p.y}-${String(p.m).padStart(2,"0")}-${String(p.d).padStart(2,"0")}`; }
function isTradeDay(ts){ const p = kstParts(ts); return p.wd !== 0 && p.wd !== 6 && !HOL[ymdK(ts)] && !(p.m === 12 && p.d === 31); }
function newsWin(){
  const now = Math.floor(Date.now() / 1000), p = kstParts(now);
  if(WIN === "24h") return { label: "최근 24시간", from: now - 86400, to: 0 };
  if(WIN === "night"){ const end = kstAt(p, 0, 8), st = kstAt(p, -1, 15, 20); return now < end ? { label: "밤새 (전날 15:20~08:00)", from: kstAt(p, -2, 15, 20), to: kstAt(p, -1, 8) } : { label: "밤새 (어제 15:20~오늘 08:00)", from: st, to: end }; }
  if(p.h < 9) return { label: "어제 20:00 이후", from: kstAt(p, -1, 20), to: 0 };
  let k = -1; while(k > -15 && !isTradeDay(kstAt(p, k, 12))) k--;
  const c = kstAt(p, k, 15, 30), q = kstParts(c);
  return { label: `${k === -1 ? "어제" : `${q.m}/${q.d}(${"일월화수목금토"[q.wd]})`} 장 마감(15:30) 이후`, from: c, to: 0 };
}
// 미국 섹터별 기사 창 (PC와 같음 12/28): 시작 = min(원래 시작, 한국 기준일 B 15:20). 월요일·휴일 뒤엔 미국 마지막 장 이후 기사를 모음
function secWin(){
  const w = newsWin(); if(WIN !== "auto") return w;
  const now = Math.floor(Date.now() / 1000), p = kstParts(now);
  let k = -1; while(k > -15 && !isTradeDay(kstAt(p, k, 12))) k--;
  const b = kstAt(p, k, 15, 20), from = Math.min(w.from, b), q = kstParts(from), t = new Date((from + KST) * 1000);
  return { label: `미국 마지막 장 이후 뉴스 (${q.m}/${q.d} ${String(t.getUTCHours()).padStart(2, "0")}:${String(t.getUTCMinutes()).padStart(2, "0")} ~ 지금)`, from, to: 0, oldFrom: from - 86400 };
}
function inWin(n, w){ return n.ts && n.ts >= w.from && (!w.to || n.ts <= w.to); }
function winWhen(w){ const days = (Date.now() / 1000 - w.from) / 86400; return days <= 0.95 ? "1d" : days <= 2.9 ? "3d" : "7d"; }
function winChips(w){
  return `<div class="chips wn">${[["auto", "자동"], ["night", "밤새"], ["24h", "24시간"]].map(([v, n]) => `<button type="button" class="chip ${v === WIN ? "on" : ""}" data-w="${v}">${n}</button>`).join("")}<span class="wl">${esc(w.label)}</span></div>`;
}
function hookWin(){ document.querySelectorAll(".chip[data-w]").forEach(b => b.addEventListener("click", () => { WIN = b.dataset.w; render(); load(false, true); })); }
function whenTxt(ts){
  if(!ts) return "";
  const now = Math.floor(Date.now() / 1000), a = kstParts(ts), t = new Date((ts + KST) * 1000);
  const hm2 = `${String(t.getUTCHours()).padStart(2,"0")}:${String(t.getUTCMinutes()).padStart(2,"0")}`;
  const day = ymdK(ts) === ymdK(now) ? "오늘" : ymdK(ts) === ymdK(now - 86400) ? "어제" : `${a.m}/${a.d}`;
  return `${day} ${hm2} · ${ago(ts)}`;
}


// ───── 기사 옆 국내 관련주 (PC와 같음: PC가 정리한 목록 /priv/related 로 맞춰 봄, 없으면 추측 안 함) ─────
let RELMAP = null, RELROWS = [];
function relBtn(r){ RELROWS.push(r); return `<button type="button" class="relb" data-r="${RELROWS.length - 1}">관련주</button>`; }
function relWord(t, w){ return String(w).split("+").every(x => { x = x.trim().toLowerCase(); return !x || t.includes(x); }); }
const REL_SKIP = ["한국경제TV", "YTN", "SBS", "iMBC", "디지틀조선", "나이스정보통신", "아시아경제", "레이저옵텍"];
function relNamed(t){
  const names = RELMAP && RELMAP.names; if(!names) return [];
  const used = new Set(); (RELMAP.rules || []).forEach(r => (r.stocks || []).forEach(x => used.add(x.name)));
  const out = []; let i = 0;
  while(i < t.length){
    let hit = "";
    if(i === 0 || !/[\p{L}\p{N}]/u.test(t[i - 1])) for(let n = Math.min(16, t.length - i); n >= 2; n--){
      const x = t.substr(i, n); if(n === 2 && !used.has(x)) continue;
      if(names[x] && !REL_SKIP.includes(x)){ const rest = t.slice(i + n); if(!rest || /^(?:[^\p{L}\p{N}]|(?:이|가|은|는|을|를|의|와|과|도|에|로|에서|에도|에는|으로|까지|부터|보다|만)(?![\p{L}\p{N}]))/u.test(rest)){ hit = x; break; } }
    }
    if(hit){ out.push(hit); i += hit.length; } else i++;
  }
  return [...new Set(out)];
}
function secTerms(q){ return (String(q).match(/"[^"]+"|[^\s()"]+/g) || []).map(x => x.replace(/"/g, "")).filter(x => x !== "OR"); }
function findRel(row){
  const out = [], have = new Set();
  const add = (name, why, items, max) => { const l = items.filter(x => x && !have.has(x.code || x.name)).slice(0, max); l.forEach(x => have.add(x.code || x.name)); if(l.length) out.push({ name, why, items: l }); };
  const t = String(row.title || ""), tl = t.toLowerCase();
  if(t){
    for(const r of RELMAP.rules || []){ const w = (r.keys || []).find(k => String(k).length >= 2 && relWord(tl, k)); if(w) add(String(w).replace(/\+/g, "·"), r.memo || "", r.stocks || [], 12); }
    add("기사에 나온 종목", "제목에 이름이 그대로 있음", relNamed(t).map(n => ({ name: n, code: RELMAP.names[n] })), 6);
  }
  let secs = [];
  if(row.sec) secs = [row.sec];
  else {
    const tag = String(row.tag || "");
    secs = CFG.sectors.filter(x => new RegExp("미국 " + x.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=\\s)").test(tag) && !/장전시황|시나리오/.test(tag)).map(x => x.name);
    if(!secs.length && !out.length && t) secs = CFG.sectors.filter(x => secTerms(x.q).some(w => w.length >= 3 && tl.includes(w.toLowerCase()))).map(x => x.name);
  }
  for(const n of secs.slice(0, 2)){ const x = (RELMAP.sectors || {})[n]; if(x){ const st = Array.isArray(x) ? x : (x.stocks || []); add("미국 섹터: " + n, Array.isArray(x) ? "" : (x.memo || ""), st, 12); } }
  return out;
}
async function openRel(row){
  let sh = $("#rel");
  if(!sh){ sh = document.createElement("div"); sh.id = "rel"; document.body.appendChild(sh); sh.addEventListener("click", e => { if(e.target === sh || e.target.id === "relx") sh.remove(); }); }
  const draw = (body, foot) => { sh.innerHTML = `<div class="relp"><div class="relh"><b>국내 관련주</b><button type="button" id="relx">닫기</button></div><div class="relt">${esc(row.title || row.tag || "")}</div>${body}<div class="relf">${foot || ""}참고용이에요. 사고팔라는 뜻이 아니고, 실제 관계는 확인해 주세요.</div></div>`; };
  if(!KEY()){ draw('<div class="empty">관련주는 비밀번호가 필요해요. 테마 시세 탭에서 비밀번호를 넣어 주세요.</div>'); return; }
  if(!RELMAP){ draw('<div class="empty">불러오는 중…</div>'); try{ RELMAP = (await getJson(LIVE_URL + "/priv/related?t=" + Date.now(), 15000, true)) || false; }catch(e){} }
  if(!RELMAP){ draw('<div class="empty">아직 PC에서 관련주 목록을 보낸 적이 없어요. PC 정욱봇을 켜 주세요.</div>'); return; }
  const gs = findRel(row);
  if(!gs.length){ draw('<div class="empty">연결해 둔 국내 관련주가 없어요</div>'); return; }
  const table = q => gs.map(g => `<div class="relg">${esc(g.name)}${g.why ? ` <span>${esc(g.why)}</span>` : ""}</div><table class="th">${g.items.map(x => {
    const v = q[x.code]; const c = v ? cls(v.rt) : "none";
    const nm = /^[0-9A-Z]{6}$/.test(x.code || "") ? `<a href="https://m.stock.naver.com/domestic/stock/${x.code}/total" target="_blank" rel="noopener noreferrer">${esc(x.name)}</a>` : esc(x.name);
    return `<tr><td>${nm}</td><td class="r">${v ? num(v.px) : "-"}</td><td class="r ${c}">${v && v.rt != null ? (v.rt >= 0 ? "+" : "") + num(v.rt, 2) + "%" : "-"}</td></tr>`; }).join("")}</table>`).join("");
  draw(table(KRQ), "시세 불러오는 중… ");
  const codes = [...new Set(gs.flatMap(g => g.items.map(x => x.code)).filter(c => /^[0-9A-Z]{6}$/.test(c || "")))];
  const rs = await Promise.allSettled([]. concat(Array.from({ length: Math.ceil(codes.length / 20) }, (_, i) => getJson(`${LIVE_URL}/krq?codes=${codes.slice(i * 20, i * 20 + 20).join(",")}&t=${Date.now()}`, 25000, true))));
  rs.forEach(r => { const d = val(r); if(d && d.quotes) Object.assign(KRQ, d.quotes); });
  if(document.getElementById("rel") === sh) draw(table(KRQ), "무료 시세 · 약 20분 늦음 · 종목을 누르면 네이버 증권이 열려요<br>");
}
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest(".relb"); if(b){ e.preventDefault(); e.stopPropagation(); const r = RELROWS[+b.dataset.r]; if(r) openRel(r); } }, true);

// ───── 핵심 이슈 (PC가 계산해서 보낸 결과를 보여 주기만 함) ─────
function safeU(u){ return /^https:\/\/[^\s"'<>]+$/.test(u || "") ? u : ""; }
function issLi(body, u, read, rel){ return `<li class="${read ? "read" : ""}">${u ? `<a href="${esc(u)}" data-u="${esc(u)}" target="_blank" rel="noopener noreferrer">${body}</a>` : `<a>${body}</a>`}${rel ? relBtn(rel) : ""}</li>`; }
// kind: "is" = 전날밤 핵심이슈 (전날 15:20~오늘 08:00), "td" = 당일 이슈 (오늘 08:00~지금)
// 이슈 아래 작은 글씨 관련주 줄 (PC와 같음). 참고용, 사고팔라는 뜻 아님
let SUBSEEN = new Set();
function subRow(st){
  const l = (Array.isArray(st) ? st : []).filter(x => x && x.name).slice(0, 4); if(!l.length) return "";
  const key = l.map(x => x.code || x.name).join(",");
  if(SUBSEEN.has(key)) return `<li class="sub">└ 관련주는 위와 같아요 (${esc(l[0].name)}${l.length > 1 ? ` 외 ${l.length - 1}` : ""})</li>`;
  SUBSEEN.add(key);
  return `<li class="sub">└ ${l.map(x => {
    const nm = /^[0-9A-Z]{6}$/.test(x.code || "") ? `<a href="https://m.stock.naver.com/domestic/stock/${x.code}/total" target="_blank" rel="noopener noreferrer">${esc(x.name)}</a>` : esc(x.name);
    const pc = typeof x.prevChg === "number" && isFinite(x.prevChg) ? (x.prevChg > 0 ? "+" : "") + x.prevChg.toFixed(1) + "% " : "";
    return nm + (x.prev ? ` <span class="pv">(전일 ${esc(pc)}${esc(x.prev)})</span>` : "");
  }).join(" · ")}</li>`;
}
// 맨 위 두 칸: 기사가 갑자기 늘어난 주제, 오전 8시 이후 새 기사
function mornBlocks(td){
  const now = Math.floor(Date.now() / 1000), p = kstParts(now), h8 = kstAt(p, 0, 8), h9 = kstAt(p, 0, 9);
  const hhmm = ts => { const t = new Date((ts + KST) * 1000); return `${String(t.getUTCHours()).padStart(2, "0")}:${String(t.getUTCMinutes()).padStart(2, "0")}`; };
  let h = "";
  const M = td ? (ISSUES && ISSUES.today && ISSUES.today.surge ? { local: false, surge: ISSUES.today.surge, late: null } : null) : mornView();
  const sg = M && M.surge && M.surge.ts && ymdK(M.surge.ts) === ymdK(now) ? M.surge : null;
  const sItems = sg && Array.isArray(sg.items) ? sg.items.filter(x => x && x.name) : [];
  if(sg && (sItems.length || !td)){
    h += `<div class="box surge"><div class="cap">기사가 갑자기 늘어난 주제 · 최근 2시간 (${hhmm(sg.ts)} 기준)${M.local ? " · 폰에서 정리 (바로 앞 2시간과 비교)" : ""}</div>`;
    h += sItems.length ? "<ul>" + sItems.map(x => issLi(`<span class="tt"><b>${esc(x.name)} 기사 ${esc(x.n)}건 ↑</b> <span class="by">(${esc(x.by || "")})</span>${x.t ? `<br>${esc(x.t)}<span class="meta">${esc(x.s || "")}${x.ts ? " · " + whenTxt(x.ts) : ""}</span>` : ""}</span>`, safeU(x.u), READ.has(x.u), null) + subRow(x.stocks)).join("") + "</ul>"
      : `<div class="empty">갑자기 늘어난 주제는 없어요</div>`;
    h += "</div>";
  }
  // 계속 뜨거운 주제 (PC가 보낸 것만. 며칠치 기록은 PC에만 있음)
  const hot = !td && ISSUES && ISSUES.hot && ISSUES.hot.ts && now - ISSUES.hot.ts < 86400 && Array.isArray(ISSUES.hot.items) ? ISSUES.hot.items.filter(x => x && x.name).slice(0, 3) : [];
  if(hot.length){
    h += `<div class="box surge"><div class="cap">계속 뜨거운 주제 (${hhmm(ISSUES.hot.ts)} 기준)</div><ul>` + hot.map(x => issLi(`<span class="tt"><b>${esc(x.name)}${x.n != null ? ` 기사 ${esc(x.n)}건` : ""}</b> <span class="by">(${esc(x.by || "")})</span>${x.t ? `<br>${esc(x.t)}<span class="meta">${esc(x.s || "")}${x.ts ? " · " + whenTxt(x.ts) : ""}</span>` : ""}</span>`, safeU(x.u), READ.has(x.u), null) + subRow(x.stocks)).join("") + "</ul></div>";
  }
  if(!td && now >= h8 && isTradeDay(now)){
    const L = M && M.late && M.late.from === h8 ? M.late : null;
    const items = L && Array.isArray(L.items) ? L.items.filter(x => x && x.t) : [];
    h += `<div class="box late"><div class="cap">오전 8시 이후 새 기사 · 08:00~09:00 ${L ? (L.to >= h9 - 60 ? "(최종)" : `(${hhmm(L.to)}까지)`) : ""}${M && M.local ? " · 폰에서 정리" : ""}</div>`;
    h += items.length ? "<ul>" + items.map(x => {
      const tags = (x.tags || []).map(t => `<span class="tg">${esc(String(t).replace(/^\[|\]$/g, ""))}</span>`).join("");
      return issLi(`<span class="tt">${x.first ? `<b>${esc(x.t)}</b>` : esc(x.t)}${tags ? "<br>" + tags : ""}<span class="meta">${esc(x.s || "")}${x.ts ? " · " + whenTxt(x.ts) : ""}</span></span>`, safeU(x.u), READ.has(x.u), null) + subRow(x.stocks);
    }).join("") + "</ul>" : `<div class="empty">${L ? "8시 이후 눈에 띄는 새 기사가 아직 없어요" : "8시 이후 기사를 모으는 중이에요 (30초쯤)"}</div>`;
    h += "</div>";
  }
  return h;
}
function renderIs(kind){
  const td = kind === "td", name = td ? "당일 이슈" : "전날밤 핵심이슈";
  if(!KEY() || NEEDKEY){ $("#main").innerHTML = keyBox(name + "는 비밀번호가 필요해요"); hookKey(); return; }
  const S0 = td ? (ISSUES && ISSUES.today) : issueView();
  if(!td && (!S0 || !pcIssueFresh()) && LOCAL_BUSY && (!S0 || !S0.local)){ $("#main").innerHTML = `<div class="box"><div class="empty">PC 정리가 지금 것이 아니라서, 폰에서 바로 정리하는 중이에요… (30초쯤)</div></div>`; return; }
  if(!td && !S0){ $("#main").innerHTML = `<div class="box"><div class="empty">${ISSUES === null ? "불러오는 중…" : LOCAL_ERR ? esc(LOCAL_ERR) + " · [새로 받기]를 눌러 주세요" : "정리를 불러오지 못했어요. [새로 받기]를 눌러 주세요."}</div></div>`; return; }
  if(td && !ISSUES){ $("#main").innerHTML = `<div class="box"><div class="empty">${ISSUES === null ? "불러오는 중…" : "아직 PC에서 정리를 보낸 적이 없어요. PC 정욱봇을 켜고 뉴스 화면을 한 번 열어 주세요."}</div></div>`; return; }
  const now = Math.floor(Date.now() / 1000), p = kstParts(now), h8 = kstAt(p, 0, 8);
  const S = S0;
  if(td && (!S || !S.win || S.win.from !== h8)){
    $("#main").innerHTML = `<div class="box"><div class="empty">${now < h8 ? "당일 이슈는 오전 8시부터 모아요." : "오늘 정리가 아직 안 왔어요. PC와 정욱봇이 켜져 있으면 10분쯤마다 새로 정리돼요."}</div></div>`; return;
  }
  const at = Date.parse(S.at) / 1000, wl = S.win && S.win.label ? S.win.label : "";
  const oldSum = !td && S.win && S.win.to && S.win.to < h8 - 60;   // 오늘 아침 것이 아닌 예전 정리
  const stale = oldSum || (td ? now - at > 25 * 60 : (now < h8 && now - at > 25 * 60));
  const note = S.local ? `PC가 꺼져 있어서 폰에서 바로 정리했어요${now < h8 ? " (열 때마다 10분 간격으로 새로)" : " (오전 8시 기준 최종)"}. 키움 종목 줄, 관련주 전일 흐름, PC 개인 기준 점수는 PC에서만 나와요.${S.partial ? " 일부 기사를 못 받았어요." : ""}`
    : oldSum ? "예전 정리예요. PC와 정욱봇이 켜져 있을 때만 새로 정리돼요."
    : td ? (stale ? "새 정리가 늦어지고 있어요. PC와 정욱봇이 켜져 있을 때만 새로 정리돼요." : "PC가 10분쯤마다 새로 정리해요.")
    : (now >= h8 ? "오전 8시까지의 최종 정리예요." : stale ? "새 정리가 늦어지고 있어요. PC와 정욱봇이 켜져 있을 때만 새로 정리돼요." : "오전 8시까지 10분마다 새로 정리돼요.");
  SUBSEEN = new Set();
  let h = `<div class="isat ${stale && !S.local ? "old" : ""}"><b>정리한 시각 ${whenTxt(at)}${S.local ? " · 폰에서 정리" : " · PC 정리"}</b><br>${note}</div>`;
  h += mornBlocks(td);
  const moves = Array.isArray(S.moves) ? S.moves : [], heads = Array.isArray(S.heads) ? S.heads : [];
  const unk = m => !m.reason || String(m.reason).startsWith("원인 불명");
  const mv = m => {
    const u = safeU(m.u), c = m.chg == null ? "none" : cls(+m.chg), g = unk(m);
    return issLi(`<span class="tt ${g ? "unk" : ""}"><b>${m.kind ? `[${esc(m.kind)}] ` : ""}${esc(m.name)}</b> <span class="${g ? "" : c}">${m.chg == null ? "" : pct(+m.chg)}</span><span class="meta${g ? "" : " why"}">${esc(m.reason || "원인 불명")}${m.ts ? " · " + whenTxt(m.ts) : ""}</span></span>`, u, false, td ? null : { title: g ? "" : String(m.reason || ""), tag: `${m.kind || ""} ${m.name || ""} ` }) + subRow(m.stocks);
  };
  const hd = x => { const u = safeU(x.u); return issLi(`<span class="tt"><span class="tg">${esc(x.label || "헤드라인")}</span><br>${esc(x.t)}<span class="meta">${esc(x.s || "")}${x.ts ? " · " + whenTxt(x.ts) : ""}</span></span>`, u, READ.has(x.u), td ? null : { title: x.t || "", tag: (x.label || "") + " " }) + subRow(x.stocks); };
  const items = moves.filter(m => !unk(m)).map(mv).concat(heads.map(hd), moves.filter(unk).map(mv));
  h += `<div class="box"><div class="cap">${td ? "당일 이슈 · 오늘 크게 움직인 것과 그 이유" : "전날밤 핵심이슈 · 중요한 순"}${wl ? " (" + esc(wl) + ")" : ""}</div>`;
  h += items.length ? "<ul>" + items.join("") + "</ul>" : `<div class="empty">${td ? "오늘은 크게 움직인 지수·테마·종목이 아직 없어요" : "간밤에는 크게 움직인 것이 없어요"}</div>`;
  h += "</div>";
  const all = Array.isArray(S.picks) ? S.picks : [];
  const pickList = (picks, start) => "<ul>" + picks.map((n, i) => {
    const tags = (n.tags || []).filter(t => t !== "[그 이전 기사]").map(t => `<span class="tg">${esc(t)}</span>`).join("") + (n.warn || []).map(t => `<span class="tg w">${esc(t)}</span>`).join("");
    return issLi(`<span class="tt"><span class="rk">${start + i + 1}</span>${tags}<br>${esc(n.t)}<span class="meta">${esc(n.s || "")}${n.ts ? " · " + whenTxt(n.ts) : ""}</span></span>`, safeU(n.u), READ.has(n.u), td ? null : { title: n.t || "", tag: (n.tags || []).join(" · ") + " " });
  }).join("") + "</ul>";
  const cur = all.filter(n => !n.old), old = all.filter(n => n.old);
  h += `<div class="box"><div class="cap">${td ? "오늘 볼 만한 뉴스" : "간밤에 나온 볼 만한 뉴스"} · 이유가 많이 겹친 순 (판단은 정욱님이)</div>${cur.length ? pickList(cur, 0) : '<div class="empty">이 시간대에 올라온 눈에 띄는 기사가 아직 없어요</div>'}</div>`;
  if(old.length) h += `<div class="box oldb"><div class="cap">그 이전 기사 (위 시간대보다 먼저 올라온 것)</div>${pickList(old, cur.length)}</div>`;
  h += `<div class="note">PC에서 기사 제목으로 찾은 이유라 틀릴 수 있어요. 참고용이며 투자 권유가 아닙니다.</div>`;
  $("#main").innerHTML = h;
  hookLinks();
}
async function loadIssues(){
  try{ ISSUES = (await getJson(LIVE_URL + "/priv/issues?t=" + Date.now(), 15000, true)) || false; }catch(e){}
}

// ───── 시장종합 (PC와 같은 종목, 야후 무료) ─────
const MK_KR = [["코스피","^KS11"],["코스닥","^KQ11"],["코스피200","^KS200"]];
const MK_US = [["다우","^DJI"],["나스닥종합","^IXIC"],["S&P500","^GSPC"],["나스닥100선물","NQ=F"],["원/달러","KRW=X"],["한국 ETF(EWY)","EWY"]];
const CH_BTN = [["코스피","^KS11"],["코스닥","^KQ11"],["코스피200","^KS200"],["나스닥100선물","NQ=F"]];
const IV_BTN = [["5분","5m"],["일","1d"],["주","1wk"],["월","1mo"]];
function mkRows(list){
  return list.map(([n, s]) => {
    const d = MK[s];
    if(!d || d.price == null) return `<tr><td>${esc(n)}</td><td colspan="3" class="none">못 받음</td></tr>`;
    const c = d.prev ? d.price - d.prev : null, p = d.prev ? (d.price / d.prev - 1) * 100 : null, k = cls(c);
    return `<tr><td>${esc(n)}</td><td class="r b ${k}">${num(d.price, 2)}</td><td class="r ${k}">${c == null ? "" : (c >= 0 ? "▲ +" : "▼ ") + num(c, 2)}<br>${pct(p).replace(/^[▲▼] /, "")}</td><td class="r t">${hm(d.at)}</td></tr>`;
  }).join("");
}
function renderMk(){
  const btn = (arr, cur, a) => arr.map(([n, v]) => `<button type="button" class="chip ${v === cur ? "on" : ""}" data-${a}="${esc(v)}">${n}</button>`).join("");
  $("#main").innerHTML = `<div class="box"><div class="cap">국내 지수 · 약 20분 늦음</div><table class="mk">${mkRows(MK_KR)}</table></div>
    <div class="box"><div class="cap">미국 지수 · 환율</div><table class="mk">${mkRows(MK_US)}</table></div>
    <div class="box"><div class="chips">${btn(CH_BTN, CH_SYM, "s")}</div><div class="chips">${btn(IV_BTN, CH_IV, "i")}</div>
      <div class="chrow"><div id="chtt" class="chtt"></div><div class="zm"><button type="button" class="chip" id="zin">+</button><button type="button" class="chip" id="zout">−</button><button type="button" class="chip" id="zall">전체</button></div></div><canvas id="cv"></canvas><div class="note cvn">두 손가락으로 벌리면 확대 · 옆으로 밀면 이동</div></div>
    <div class="links"><a href="https://finance.naver.com/sise/" target="_blank" rel="noopener noreferrer">투자자 매매동향</a><a href="https://kr.investing.com/indices/korea-200-futures" target="_blank" rel="noopener noreferrer">야간선물 (인베스팅)</a><a href="https://esignal.co.kr/kospi200-futures-night/" target="_blank" rel="noopener noreferrer">야간선물 (사상최강)</a></div>
    <div class="note">야후 무료 시세 · PC가 꺼져 있어도 보여요 · 참고용이며 투자 권유가 아닙니다.</div>`;
  document.querySelectorAll(".chip[data-s]").forEach(b => b.addEventListener("click", () => { CH_SYM = b.dataset.s; VS = null; renderMk(); loadChart(false); }));
  document.querySelectorAll(".chip[data-i]").forEach(b => b.addEventListener("click", () => { CH_IV = b.dataset.i; VS = null; renderMk(); loadChart(false); }));
  $("#zin").addEventListener("click", () => zoom(0.7));
  $("#zout").addEventListener("click", () => zoom(1 / 0.7));
  $("#zall").addEventListener("click", () => { const n = chartLen(); if(n) { VS = { n, end: n, len: n }; drawChart(); } });
  hookChartTouch();
  drawChart();
}
// ───── 차트 확대·이동 (PC와 같음: 기본 160개, [전체]=받은 자료 전부) ─────
let VS = null;   // { n: 보이는 봉 수, end: 마지막 봉 다음 위치 }
function chartLen(){ const d = CHART && CHART.sym === CH_SYM && CHART.iv === CH_IV ? CHART : null; return d && d.bars ? d.bars.length : 0; }
function view(len){
  if(!VS) VS = { n: Math.min(160, len), end: len, len };
  if(VS.len && VS.len !== len && Math.round(VS.end) >= VS.len) VS.end = len;   // 오른쪽 끝을 보고 있었으면 새 봉 따라가기
  VS.len = len;
  VS.n = Math.max(Math.min(10, len), Math.min(len, Math.round(VS.n)));
  VS.end = Math.max(VS.n, Math.min(len, Math.round(VS.end)));
  return VS;
}
function zoom(f, anchor){
  const len = chartLen(); if(!len) return;
  const v = view(len), a = anchor == null ? 1 : anchor;   // a: 0=왼쪽 끝, 1=오른쪽 끝 기준
  const n2 = v.n * f, left = v.end - v.n + v.n * a;
  v.end = left + (1 - a) * n2; v.n = n2;
  view(len); drawChart();
}
function hookChartTouch(){
  const cv = $("#cv"); if(!cv) return;
  const P = new Map(); let st = null;
  const info = () => { const ps = [...P.values()]; return ps.length >= 2 ? { x: (ps[0].x + ps[1].x) / 2, d: Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) } : { x: ps[0].x, d: 0 }; };
  const begin = () => { const len = chartLen(); if(!len || !P.size) { st = null; return; } const v = view(len); st = Object.assign({ n: v.n, end: v.end }, info()); };
  cv.addEventListener("pointerdown", e => { P.set(e.pointerId, { x: e.clientX, y: e.clientY }); cv.setPointerCapture(e.pointerId); begin(); });
  cv.addEventListener("pointermove", e => {
    if(!P.has(e.pointerId) || !st) return;
    P.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const len = chartLen(), w = (cv.clientWidth || 340) - 62, now = info();
    if(now.d && st.d){
      const n2 = st.n * st.d / now.d, r = cv.getBoundingClientRect(), a = Math.min(1, Math.max(0, (st.x - r.left - 4) / w));
      const left = st.end - st.n + st.n * a;   // 손가락 가운데 봉을 그대로 두고 확대
      VS = { len, n: n2, end: left + (1 - a) * n2 + (st.x - now.x) / w * n2 };
    } else {
      VS = { len, n: st.n, end: st.end - (now.x - st.x) / w * st.n };
    }
    view(len); drawChart();
  });
  const up = e => { P.delete(e.pointerId); begin(); };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
}
const MA_SET = [[5, "#8E44AD"], [10, "#16A085"], [20, "#E67E22"], [60, "#B7950B"], [120, "#7F8C8D"]];
function ma(c, n, i){ if(i < n - 1) return null; let s = 0; for(let k = i - n + 1; k <= i; k++) s += c[k]; return s / n; }
function drawChart(){
  const cv = $("#cv"); if(!cv) return;
  const d = CHART && CHART.sym === CH_SYM && CHART.iv === CH_IV ? CHART : null;
  const name = (CH_BTN.find(x => x[1] === CH_SYM) || [CH_SYM])[0];
  const W = cv.clientWidth || 340, H = 260, R = window.devicePixelRatio || 1;
  cv.width = W * R; cv.height = H * R; cv.style.height = H + "px";
  const g = cv.getContext("2d"); g.scale(R, R); g.fillStyle = "#fffaf2"; g.fillRect(0, 0, W, H);
  if(!d || !d.bars || !d.bars.length){ $("#chtt").textContent = name + " · 불러오는 중…"; return; }
  const all = d.bars, C = all.map(b => b[4]);
  const v = view(all.length), from = v.end - v.n, bars = all.slice(from, v.end);
  // 이동평균 5·10·20·60·120 (PC와 같음)
  const MAS = MA_SET.map(([n, col]) => [n, col, bars.map((_, i) => ma(C, n, from + i))]);
  let lo = Infinity, hi = -Infinity;
  bars.forEach((b, i) => { lo = Math.min(lo, b[3]); hi = Math.max(hi, b[2]); MAS.forEach(m => { const v = m[2][i]; if(v != null){ lo = Math.min(lo, v); hi = Math.max(hi, v); } }); });
  if(hi === lo){ hi += 1; lo -= 1; }
  const L = 4, RT = 58, T = 8, B = 22, pw = W - L - RT, ph = H - T - B, step = pw / bars.length;
  const y = v => T + (hi - v) / (hi - lo) * ph;
  g.strokeStyle = "#eadfcc"; g.lineWidth = 1; g.fillStyle = "#8a7a66"; g.font = "10px sans-serif";
  for(let k = 0; k <= 4; k++){ const v = lo + (hi - lo) * k / 4, yy = y(v); g.beginPath(); g.moveTo(L, yy); g.lineTo(L + pw, yy); g.stroke(); g.fillText(num(v, 2), L + pw + 4, yy + 3); }
  bars.forEach((b, i) => {
    const x = L + i * step + step / 2, up = b[4] >= b[1];
    g.strokeStyle = g.fillStyle = up ? "#C83C3C" : "#2F5FB3";
    g.beginPath(); g.moveTo(x, y(b[2])); g.lineTo(x, y(b[3])); g.stroke();
    const top = y(Math.max(b[1], b[4])), bh = Math.max(1, Math.abs(y(b[1]) - y(b[4])));
    g.fillRect(x - Math.max(1, step * 0.35), top, Math.max(1, step * 0.7), bh);
  });
  const line = (arr, col) => { g.strokeStyle = col; g.lineWidth = 1.3; g.beginPath(); let st = false; arr.forEach((v, i) => { if(v == null) return; const x = L + i * step + step / 2; st ? g.lineTo(x, y(v)) : g.moveTo(x, y(v)); st = true; }); g.stroke(); };
  MAS.forEach(m => line(m[2], m[1]));
  g.font = "10.5px sans-serif"; let lx = L + 4;
  const lw = MAS.reduce((a, [n]) => a + 22 + g.measureText("MA" + n).width, 0);
  g.fillStyle = "rgba(255,250,242,.85)"; g.fillRect(L, T, lw + 4, 14);
  MAS.forEach(([n, col]) => { const t = "MA" + n; g.fillStyle = col; g.fillRect(lx, T + 4, 10, 3); g.fillText(t, lx + 13, T + 9); lx += 16 + g.measureText(t).width + 6; });
  g.font = "10px sans-serif";
  const last = bars[bars.length - 1][4], prev = d.iv === "5m" ? d.prev : (bars.length > 1 ? bars[bars.length - 2][4] : null);
  const up = prev == null || last >= prev, ly = y(last);
  g.fillStyle = up ? "#C83C3C" : "#2F5FB3"; g.fillRect(L + pw + 1, ly - 8, RT - 2, 16); g.fillStyle = "#fff"; g.fillText(num(last, 2), L + pw + 4, ly + 4);
  g.fillStyle = "#8a7a66";
  const f = t => { const z = new Date(t * 1000); return d.iv === "5m" ? `${String(z.getHours()).padStart(2,"0")}:${String(z.getMinutes()).padStart(2,"0")}` : d.iv === "1mo" ? `${z.getFullYear()}/${z.getMonth()+1}` : `${z.getMonth()+1}/${z.getDate()}`; };
  [0, Math.floor(bars.length / 2), bars.length - 1].forEach((i, k) => { const t = f(bars[i][0]); const w = g.measureText(t).width; g.fillText(t, Math.min(L + pw - w, Math.max(L, L + i * step - (k ? w / 2 : 0))), H - 6); });
  const dv = prev == null ? null : last - prev, dp = prev ? (last / prev - 1) * 100 : null;
  $("#chtt").innerHTML = `<b>${esc(name)}</b> <span class="${cls(dv)}">${num(last, 2)} ${dv == null ? "" : (dv >= 0 ? "+" : "") + num(dv, 2) + " " + (dp >= 0 ? "+" : "") + num(dp, 2) + "%"}</span> 이평 ${MA_SET.map(([n, col]) => `<span style="color:${col}">${n}</span>`).join("·")}`;
}

// ───── 테마 시세 (PC 키움 → 폰. PC가 꺼져 있으면 무료 시세로 대신) ─────
function themeStale(){ return !THEME || !THEME.at || Date.now() - Date.parse(THEME.at) > 5 * 60 * 1000; }
function useDelayed(){ return THEME_SRC === "yahoo" || (THEME_SRC === "auto" && themeStale()); }
let THQ_OPEN = false;
const THOPEN = new Set(), brNumT = v => typeof v === "number" && isFinite(v);
function renderTh(){
  if(!KEY() || NEEDKEY){ $("#main").innerHTML = keyBox("테마 시세는 비밀번호가 필요해요"); hookKey(); return; }
  if(!THEME || !Array.isArray(THEME.themes)){ $("#main").innerHTML = `<div class="box"><div class="empty">${THEME === null ? "불러오는 중…" : "아직 PC에서 테마 시세를 보낸 적이 없어요. PC 정욱봇을 켜고 테마 시세 화면을 한 번 열어 주세요."}</div></div>`; return; }
  const delayed = useDelayed(), stale = themeStale(), at = Date.parse(THEME.at) / 1000;
  const phase = { pre: "넥스트 프리마켓", krx: "정규장", after: "넥스트 애프터마켓", off: "장 마감" }[THEME.phase] || "";
  const head = delayed
    ? `<b class="src y">무료 시세 · 약 20분 늦음</b> ${stale ? `키움 시세가 들어오지 않는 중 (마지막 ${hm(at)})` : ""}`
    : `<b class="src k">키움 시세 · ${ago(at)}</b> ${esc(phase)}${stale ? " · 오래된 시세예요" : ""}`;
  // 테마 레이더 (PC와 같음): 점수 = 많이 오른 4종목 평균 등락률, 대장 4종목과 하루 가격 폭 막대, 전체 보기
  const cards = THEME.themes.map((t, ti) => {
    const items = (t.items || []).map(it => {
      const q = delayed ? KRQ[it.code] : it;
      return { name: it.name, code: it.code, gray: !delayed && ((it.src === "KRX" && THEME.src === "NXT") || it.rt == null), noNx: !delayed && it.rt == null, px: q ? q.px : null, rt: q ? q.rt : null, amt: q ? q.amt : null, hi: q ? q.hi : null, lo: q ? q.lo : null, base: q ? q.base : null };
    });
    // 내리는 쪽은 많이 내린 순, 점수 = 많이 내린 4종목 평균 (PC와 같음)
    let side = t.side === "dn" ? "dn" : t.side === "up" ? "up" : null;
    const upSort = () => items.sort((a, b) => (b.rt ?? -999) - (a.rt ?? -999)), dnSort = () => items.sort((a, b) => (a.rt ?? 999) - (b.rt ?? 999));
    const avg4 = () => { const v = items.map(i => i.rt).filter(brNumT).slice(0, 4); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    let score;
    if(!delayed && brNumT(t.score)){ side = side || (t.score < 0 ? "dn" : "up"); side === "dn" ? dnSort() : upSort(); score = t.score; }
    let quiet = !delayed && !!t.quiet;
    if(delayed || !brNumT(t.score)){ upSort(); const su = avg4(); dnSort(); const sd = avg4();
      if(delayed && !t.out && !t.big) quiet = (su ?? 0) < 1.5 && (sd ?? 0) > -1.5;
      if(side == null) side = t.out ? "up" : (su ?? 0) >= Math.abs(Math.min(0, sd ?? 0)) ? "up" : "dn";
      if(side === "up"){ upSort(); score = su; } else score = sd; }
    const amt = !delayed && brNumT(t.amt) ? t.amt : items.reduce((a, i) => a + (brNumT(i.amt) ? i.amt : 0), 0);
    return { key: t.name + (t.out ? "#out" : ""), name: String(t.name || "").replace(/_/g, "·"), out: !!t.out, big: !!t.big, side, quiet, reason: t.reason, items, score, amt, ti };
  });
  // 오르는 쪽(점수 높은 순) → 내리는 쪽(대형주 먼저, 그다음 점수 낮은 순). 키움 시세면 PC 순서 그대로
  if(delayed) cards.sort((a, b) => a.quiet !== b.quiet ? a.quiet - b.quiet : a.side !== b.side ? (a.side === "up" ? -1 : 1) : a.side === "up" ? (b.score ?? -999) - (a.score ?? -999) : (b.big - a.big) || ((a.score ?? 999) - (b.score ?? 999)));
  else cards.sort((a, b) => (a.quiet - b.quiet) || (a.ti - b.ti));
  let h = `<div class="bar"><div class="base">${head}</div><button type="button" id="tsrc">${delayed ? "키움 마지막 시세" : "무료 시세"} ⇄</button></div>`;
  const eok = v => brNumT(v) ? Math.round(v / 100).toLocaleString("ko-KR") + "억" : "-";
  const rngBar = (i, sc) => {
    if(![i.px, i.base].every(brNumT) || !i.base) return "";
    const pos = v => 50 + Math.max(-50, Math.min(50, (v / i.base - 1) * 100 / sc * 50));
    const lo = brNumT(i.lo) ? pos(i.lo) : pos(Math.min(i.px, i.base)), hi = brNumT(i.hi) ? pos(i.hi) : pos(Math.max(i.px, i.base)), p = pos(i.px);
    const col = i.px >= i.base ? "#D32F2F" : "#1E5BC6";
    return `<div class="rng"><i class="rl" style="left:${lo.toFixed(1)}%;width:${Math.max(0.5, hi - lo).toFixed(1)}%;background:${col}"></i><i class="rb" style="left:${Math.min(50, p).toFixed(1)}%;width:${Math.max(0.8, Math.abs(p - 50)).toFixed(1)}%;background:${col}"></i><i class="rc"></i></div>`;
  };
  let lastSide = "", n = -1;
  const quiet = cards.filter(c => c.quiet);
  cards.filter(c => !c.quiet || THQ_OPEN).forEach(c => {
    if(c.quiet && lastSide !== "q"){ lastSide = "q"; n = -1; h += `<button type="button" class="thsec q" id="thq">· 조용한 테마 ${quiet.length}개 (누르면 접어요)</button>`; }
    else if(!c.quiet && c.side !== lastSide){ lastSide = c.side; n = -1; h += `<div class="thsec ${c.side}">${c.side === "dn" ? "▼ 지금 내리는 쪽 (대형주 먼저)" : "▲ 지금 오르는 테마"}</div>`; }
    n++;
    const open = THOPEN.has(c.key), list = open ? c.items : c.items.slice(0, 4);
    const devs = c.items.flatMap(i => i.base ? [i.hi, i.lo, i.px].filter(brNumT).map(v => Math.abs(v / i.base - 1) * 100) : []);
    const sc = Math.max(5, ...devs);
    const ru = c.reason && safeU(c.reason.link);
    h += `<div class="box thr"><div class="thh ${c.side === "dn" ? "dn" : "up"}${c.out ? " out" : ""}"><b>${n + 1}. ${esc(c.name || "테마 밖 급등")}</b><span class="sc ${cls(c.score)}">${brNumT(c.score) ? c.score.toFixed(2) : "-"}</span><span class="am">${eok(c.amt)}</span></div>`;
    if(c.out) h += `<div class="thw gray">어느 테마에도 안 묶인 급등 종목 (거래대금 상위 100 중)</div>`;
    else h += c.reason && c.reason.title ? `<div class="thw">${ru ? `<a href="${esc(ru)}" target="_blank" rel="noopener noreferrer">${esc(c.reason.title)}</a>` : esc(c.reason.title)}${c.reason.source ? ` <span class="gray">(${esc(c.reason.source)})</span>` : ""}</div>` : `<div class="thw gray">이유 기사를 아직 못 찾았어요</div>`;
    h += list.map(i => `<div class="thi${i.gray ? " gray" : ""}"><div class="r1"><a href="https://m.stock.naver.com/domestic/stock/${esc(i.code)}/total" target="_blank" rel="noopener noreferrer">${esc(i.name)}</a><b class="${i.gray ? "" : cls(i.rt)}">${i.noNx ? "넥스트 거래 없음" : i.rt == null ? "-" : (i.rt >= 0 ? "+" : "") + num(i.rt, 2) + "%"}</b></div><div class="r2"><span class="${i.gray ? "" : cls(i.rt)}">${num(i.px)}</span><span>${eok(i.amt)}</span></div>${i.noNx ? "" : rngBar(i, sc)}</div>`).join("");
    if(c.items.length > 4) h += `<button type="button" class="thall" data-k="${esc(c.key)}">${open ? "접기" : `전체 보기 (${c.items.length}종목)`}</button>`;
    h += `</div>`;
  });
  h += `<div class="note">${delayed ? "무료 시세의 거래대금은 가격×거래량으로 어림한 값이에요. " : "회색 = 넥스트 거래 안 되는 종목. "}참고용이며 투자 권유가 아닙니다.</div>`;
  $("#main").innerHTML = h;
  $("#tsrc").addEventListener("click", () => { THEME_SRC = delayed ? "kiwoom" : "yahoo"; renderTh(); if(!delayed) loadKrq(false); });
  if(quiet.length && !THQ_OPEN) $("#main").querySelector(".note").insertAdjacentHTML("beforebegin", `<button type="button" class="thsec q" id="thq">· 조용한 테마 ${quiet.length}개 접어 둠 (누르면 펼쳐요): ${quiet.map(c => `${esc(c.name)} ${brNumT(c.score) ? (c.score >= 0 ? "+" : "") + c.score.toFixed(2) : "-"}`).join(" · ")}</button>`);
  const tq = $("#thq"); if(tq) tq.addEventListener("click", () => { THQ_OPEN = !THQ_OPEN; renderTh(); });
  document.querySelectorAll(".thall").forEach(b => b.addEventListener("click", () => { const k = b.dataset.k; THOPEN.has(k) ? THOPEN.delete(k) : THOPEN.add(k); renderTh(); }));
}

// ───── 미국 섹터별 ─────
function renderSec(){
  const key = SORT === "kr" ? kr : nx;
  const groups = [...new Set(CFG.sectors.map(s => s.g).filter(Boolean))];
  const list = CFG.sectors.filter(s => !GROUP || s.g === GROUP).sort((a, b) => (sortVal(b, key) ?? -999) - (sortVal(a, key) ?? -999));
  const any = list.map(s => SECQ[s.etf]).find(q => q && q.ok && q.close_time);
  const closeDay = any ? any.close_time.slice(0, 5) : "";
  const w = secWin();
  let h = winChips(w) + `<div class="chips">${[["", "전체 섹터"], ...groups.map(g => [g, g])].map(([v, n]) => `<button type="button" class="chip ${v === GROUP ? "on" : ""}" data-g="${esc(v)}">${esc(n)}</button>`).join("")}</div>
    <div class="bar"><div class="base">기준: ${esc(BASEDAY)} 15:20 · 20:00 → 미국 ${esc(closeDay)} 06:00 종가</div>
    <button type="button" id="sort">${SORT === "kr" ? "한국마감순" : "넥스트마감순"} ⇄</button></div>${any && any.us_note ? `<div class="note">${esc(any.us_note)}</div>` : ""}`;
  h += `<div class="box"><div class="cap">섹터 순위 · ${SORT === "kr" ? "한국마감대비" : "넥스트마감대비"} 많이 오른 순 (누르면 그 섹터 기사로 이동)</div>`;
  list.forEach((s, i) => {
    const v = sortVal(s, key), c = cls(v);
    const regTxt = (kr(s) == null || nx(s) == null) && reg(s) != null ? ` · 직전 정규장 대비 <span class="${cls(reg(s))}">${pct(reg(s))}</span>` : "";
    h += `<button type="button" class="rank ${c} ${i === 0 ? "top" : ""}" data-i="${i}">
      <div class="l1"><span>${i+1}위 [${esc(s.g)}] ${esc(s.name)} <span class="etf">${esc(s.etf)}</span></span></div>
      <div class="l2">한국마감대비 <span class="${cls(kr(s))}">${pct(kr(s))}</span> / 넥스트마감대비 <span class="${cls(nx(s))}">${pct(nx(s))}</span>${regTxt} · 국내 참고: ${esc(s.theme)}</div>
    </button>`;
  });
  h += "</div>";
  list.forEach((s, i) => {
    h += `<div class="box" id="s${i}"><div class="sec-h"><b class="${cls(sortVal(s, key))}">${i+1}위 ${esc(s.name)}</b>
      한국마감대비 <span class="${cls(kr(s))}">${pct(kr(s))}</span> · 넥스트마감대비 <span class="${cls(nx(s))}">${pct(nx(s))}</span> (${esc(s.etf)}) · 국내 참고 테마: ${esc(s.theme)} ${relBtn({ title: `미국 ${s.name} 섹터`, sec: s.name })}</div>${winList(SECN[s.etf], w, CFG.sector_news_limit || 4, s.name)}</div>`;
  });
  h += '<div class="note">참고용이며 투자 권유가 아닙니다.</div>';
  $("#main").innerHTML = h;
  $("#sort").addEventListener("click", () => { SORT = SORT === "kr" ? "nx" : "kr"; render(); });
  hookWin();
  document.querySelectorAll(".chip[data-g]").forEach(b => b.addEventListener("click", () => { GROUP = b.dataset.g; render(); }));
  document.querySelectorAll(".rank").forEach(b => b.addEventListener("click", () => {
    const el = document.getElementById("s" + b.dataset.i);
    if(el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - $("header").offsetHeight - 6, behavior: "smooth" });
  }));
  hookLinks();
}

// ───── 키워드 탭 (+ 키워드 추가 / － 삭제) ─────
let FIND = "";
function kwTools(k){
  const canDel = !(CFG.tabs || []).includes(k) && k !== SGB;
  return `<div class="kwt"><div class="qrow"><input id="kwin" placeholder="새 키워드" enterkeyhint="done" autocomplete="off"><button type="button" id="kwadd">+ 키워드 추가</button>${canDel ? `<button type="button" id="kwdel" class="del">－ 키워드 삭제</button>` : ""}</div><div id="kwmsg" class="qmsg"></div></div>`;
}
async function saveKw(list, msg){
  const m = $("#kwmsg");
  if(!KEY()){ m.textContent = "키워드를 바꾸려면 먼저 비밀번호가 필요해요 (테마 시세 탭에서 넣기)"; m.classList.add("err"); return; }
  try{
    const r = await fetch(LIVE_URL + "/priv/keywords", { method: "POST", cache: "no-store", headers: { "X-Key": KEY(), "Content-Type": "application/json" }, body: JSON.stringify({ list, updated: new Date().toISOString() }) });
    if(r.status === 401){ localStorage.removeItem("jw_cal_key"); throw new Error("key"); }
    if(!r.ok) throw new Error("http");
    PKW = await r.json(); renderTabs(); render(); load(false, true);
    const mm = $("#kwmsg"); if(mm){ mm.classList.remove("err"); mm.textContent = msg; }
  }catch(e){ m.classList.add("err"); m.textContent = e.message === "key" ? "비밀번호가 맞지 않아요" : "저장하지 못했어요. 인터넷 연결을 확인해 주세요."; }
}
function hookKwTools(k){
  const cur = () => kwList().slice();
  const add = () => { const v = $("#kwin").value.trim().replace(/\s+/g, " ").slice(0, 60); if(!v) return; const l = cur(); if(l.includes(v)){ $("#kwmsg").textContent = "이미 있는 키워드예요"; return; } l.push(v); VIEW = "kw:" + v; saveKw(l, `✓ '${v}' 추가 (PC에도 반영)`); };
  $("#kwadd").addEventListener("click", add);
  $("#kwin").addEventListener("keydown", e => { if(e.key === "Enter"){ e.preventDefault(); add(); } });
  const del = $("#kwdel");
  if(del) del.addEventListener("click", () => { if(!confirm(`'${k}' 키워드를 지울까요?`)) return; VIEW = "mk"; saveKw(cur().filter(x => x !== k), `✓ '${k}' 삭제 (PC에도 반영)`); });
}
function renderKw(k){
  const priv = isPriv(k);
  const r = KWN[k];
  if(priv && (!KEY() || NEEDKEY)){ $("#main").innerHTML = keyBox(k + "는 비밀번호가 필요해요"); hookKey(); return; }
  if(priv && PRESETS && !PRESETS[k]){ $("#main").innerHTML = `<div class="box"><div class="empty">PC에서 '${esc(k)}' 검색어를 아직 보내지 않았어요. PC 정욱봇을 한 번 켜 주세요.</div></div>`; return; }
  if(!r){ $("#main").innerHTML = kwTools(k) + `<div class="box"><div class="cap">${esc(k)}</div><div class="empty">불러오는 중…</div></div>`; hookKwTools(k); return; }
  let news = r.news || [];
  if(CFG.ad_pattern && (CFG.ad_filter_tabs || []).includes(k)){
    try{ const re = new RegExp(CFG.ad_pattern); news = news.filter(n => !re.test(n.t)); }catch(e){}
  }
  const groups = groupNews(news);
  const sig = groups.map(g => g.main.u).join("|");
  if(!NEWFLAGS[k] || NEWFLAGS[k].sig !== sig){
    const seen = SEEN[k] ? new Set(SEEN[k]) : null;
    const flags = new Set();
    if(seen) for(const g of groups) if(![g.main, ...g.more].some(n => seen.has(n.u))) flags.add(g.main.u);
    NEWFLAGS[k] = { sig, flags };
    const all = new Set(SEEN[k] || []); news.forEach(n => all.add(n.u));
    SEEN[k] = [...all].slice(-500); localStorage.setItem(SEEN_KEY, JSON.stringify(SEEN));
  }
  const w = priv ? newsWin() : null;
  $("#main").innerHTML = (priv ? winChips(w) : "") + kwTools(k) + `<div class="find"><input id="find" type="search" placeholder="목록에서 찾기" value="${esc(FIND)}" enterkeyhint="search"></div><div id="kwlist"></div>
    <div class="note">새 기사는 NEW · 읽은 기사는 회색 · 같은 기사는 "외 N곳"으로 묶음</div>`;
  const draw = () => {
    const flags = NEWFLAGS[k].flags;
    const f = FIND.trim().toLowerCase();
    const shown0 = f ? groups.filter(g => (g.main.t + " " + g.main.s + " " + g.more.map(n => n.t).join(" ")).toLowerCase().includes(f)) : groups;
    const shown = w ? shown0.filter(g => inWin(g.main, w)) : shown0, cur = shown, old = w ? shown0.filter(g => !inWin(g.main, w)) : [];
    const newN = groups.filter(g => flags.has(g.main.u) && !READ.has(g.main.u)).length;
    const dup = news.length - groups.length;
    const cap = `${esc(k)} · ${groups.length}건${dup ? ` (같은 기사 ${dup}건 묶음)` : ""}${newN ? ` · <b class="nn">NEW ${newN}건</b>` : ""}`;
    $("#kwlist").innerHTML = `<div class="box"><div class="cap">${f ? `'${esc(FIND.trim())}' 들어간 기사 ${shown.length}건 · ` : ""}${cap}</div>
      ${cur.length ? "<ul>" + cur.map(g => newsItem(g.main, g.more, flags.has(g.main.u))).join("") + "</ul>" : '<div class="empty">' + (f ? "찾는 글자가 들어간 기사가 없어요" : w ? "이 기간 기사 없음" : "최근 기사 없음") + "</div>"}</div>
      ${old.length ? `<div class="box oldb"><div class="cap">그 이전 기사 ${old.length}건</div><ul>${old.map(g => newsItem(g.main, g.more, false)).join("")}</ul></div>` : ""}`;
    hookLinks();
  };
  $("#find").addEventListener("input", e => { FIND = e.target.value; draw(); });
  $("#find").addEventListener("blur", () => { if(renderLater) setTimeout(render, 0); });
  hookKwTools(k); hookWin();
  draw();
}

let renderLater = false;
function render(){
  const ae = document.activeElement;
  if(ae && ["find", "kwin", "kin"].includes(ae.id)){ renderLater = true; return; }
  renderLater = false; RELROWS = [];
  if(!CFG){ $("#main").innerHTML = '<div class="empty">자료를 불러오지 못했어요. 새로 받기를 눌러 주세요.</div>'; return; }
  const y = window.scrollY;
  if(VIEW === "is" || VIEW === "td") renderIs(VIEW);
  else if(VIEW === "br") renderBr();
  else if(VIEW === "mk") renderMk();
  else if(VIEW === "th") renderTh();
  else if(VIEW === "sec") renderSec();
  else renderKw(VIEW.slice(3));
  window.scrollTo(0, y);
}
function status(){
  if(!LAST){ $("#upd").textContent = "불러오는 중…"; return; }
  const d = new Date(LAST), mins = Math.round((Date.now() - LAST) / 60000);
  $("#upd").textContent = `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")} (${mins < 1 ? "방금" : mins + "분 전"})`;
}
// ───── 자료 받기 (지금 보는 탭 위주) ─────
function stripWhen(q){ const m = String(q).match(/\s*when:(\d+)d\s*/); return { q: String(q).replace(/\s*when:\d+d\s*/g, " ").trim(), when: m && +m[1] >= 7 ? "7d" : m && +m[1] >= 3 ? "3d" : m ? "1d" : "7d" }; }
async function loadKw(k, f){
  const t = "&t=" + Date.now();
  const priv = isPriv(k);
  let rs;
  if(priv){
    if(!PRESETS) return;
    const p = PRESETS[k]; if(!p) return;
    rs = await Promise.allSettled((Array.isArray(p) ? p : [p]).map(x => { const s = stripWhen(x), ww = winWhen(newsWin()), order = ["1d", "3d", "7d"];
      const when = order[Math.max(order.indexOf(s.when), order.indexOf(ww), 1)];   // 그 이전 기사도 보이게 최소 3일
      return getJson(`${LIVE_URL}/news?q=${enc(s.q)}&when=${when}&n=40${f}${t}`, 20000, true); }));
  } else if((CFG.keywords || []).includes(k)){
    const terms = (CFG.keyword_query && CFG.keyword_query[k]) || [k];
    rs = await Promise.allSettled(terms.map(q => getJson(`${LIVE_URL}/news?q=${enc(q)}${f}${t}`, 20000)));
  } else {
    if(!KEY()) return;
    rs = [await Promise.allSettled([getJson(`${LIVE_URL}/news?q=${enc(k)}&when=7d&n=${CFG.keyword_limit || 20}${f}${t}`, 20000, true)]).then(x => x[0])];
  }
  const seen = new Set(), news = [];
  for(const r of rs) if(r.status === "fulfilled" && r.value && Array.isArray(r.value.news)) for(const n of r.value.news) if(!seen.has(n.u)){ seen.add(n.u); news.push(n); }
  if(!news.length && rs.every(r => r.status !== "fulfilled")){
    const g = GH && Array.isArray(GH.keywords) ? GH.keywords.find(x => x.k === k) : null;   // GitHub 예비 자료
    if(g && !KWN[k]) KWN[k] = { news: g.news, at: Date.now() };
    return;
  }
  // 구글이 막혀 빙으로 대신 받은 결과가 적으면, 앞서 받은 정상 목록을 지우지 않고 합침 (PC와 같음)
  const bing = rs.some(r => r.status === "fulfilled" && r.value && r.value.info && r.value.info.src === "bing");
  if(bing && KWN[k] && Array.isArray(KWN[k].news)) for(const n of KWN[k].news) if(!seen.has(n.u)){ seen.add(n.u); news.push(n); }
  news.sort((x, y) => (y.ts || 0) - (x.ts || 0));
  KWN[k] = { news: news.slice(0, 60), at: Date.now(), bing };
}
async function loadSec(f){
  const t = "&t=" + Date.now();
  const qs = await Promise.allSettled(CFG.sectors.map(s => getJson(`${LIVE_URL}/quote?etf=${enc(s.etf)}${f}${t}`, 20000)));
  let ok = 0;
  CFG.sectors.forEach((s, i) => { const q = val(qs[i]); if(q && q.ok){ SECQ[s.etf] = q; ok++; BASEDAY = q.base_day || BASEDAY; } });
  if(!ok && GH && Array.isArray(GH.sectors)){ GH.sectors.forEach(s => { if(s.quote && !SECQ[s.etf]) SECQ[s.etf] = s.quote; if(s.news && !SECN[s.etf]) SECN[s.etf] = s.news; }); BASEDAY = BASEDAY || GH.base_day; }
  if(VIEW === "sec") render();
  // 기사는 뒤에서 채움
  const sw = secWin(), wh = winWhen({ from: sw.oldFrom || sw.from }) === "1d" ? "3d" : winWhen({ from: sw.oldFrom || sw.from });   // 그 이전 기사도 보이게 조금 넓게
  Promise.allSettled(CFG.sectors.map(s => getJson(`${LIVE_URL}/news?q=${enc(s.q)}&when=${wh}${f}${t}`, 20000))).then(ns => {
    ns.forEach((r, i) => { const n = val(r), e = CFG.sectors[i].etf; if(!(n && Array.isArray(n.news) && n.news.length)) return;
      if(n.info && n.info.src === "bing" && Array.isArray(SECN[e])){ const seen = new Set(n.news.map(x => x.u)); SECN[e] = n.news.concat(SECN[e].filter(x => !seen.has(x.u))).sort((x, y) => (y.ts || 0) - (x.ts || 0)); }
      else SECN[e] = n.news; });
    if(VIEW === "sec") render();
  });
}
async function loadChart(fresh){
  const sym = CH_SYM, iv = CH_IV;
  try{ const d = await getJson(`${LIVE_URL}/chart?sym=${enc(sym)}&iv=${iv}${fresh ? "&fresh=1" : ""}&t=${Date.now()}`, 20000); if(sym === CH_SYM && iv === CH_IV){ CHART = d; drawChart(); } }catch(e){}
}
async function loadMk(f){
  const syms = [...MK_KR, ...MK_US].map(x => x[1]);
  const rs = await Promise.allSettled(syms.map(s => getJson(`${LIVE_URL}/chart?sym=${enc(s)}&iv=5m${f}&t=${Date.now()}`, 20000)));
  rs.forEach((r, i) => { const d = val(r); if(d) MK[syms[i]] = d; });
  if(CH_IV === "5m" && MK[CH_SYM]) CHART = MK[CH_SYM];
  if(VIEW === "mk") render();
  if(CH_IV !== "5m") loadChart(!!f);
}
async function loadKrq(fresh){
  if(!THEME || !Array.isArray(THEME.themes)) return;
  const codes = [...new Set(THEME.themes.flatMap(t => (t.items || []).map(i => i.code)).filter(c => /^[0-9A-Z]{6}$/.test(c)))].sort();
  const chunks = []; for(let i = 0; i < codes.length; i += 20) chunks.push(codes.slice(i, i + 20));
  const rs = await Promise.allSettled(chunks.map(c => getJson(`${LIVE_URL}/krq?codes=${c.join(",")}${fresh ? "&fresh=1" : ""}&t=${Date.now()}`, 25000, true)));
  rs.forEach(r => { const d = val(r); if(d && d.quotes) Object.assign(KRQ, d.quotes); });
  if(VIEW === "th") render();
}
async function loadPriv(){
  if(!KEY()) return;
  const [k, p] = await Promise.allSettled([getJson(LIVE_URL + "/priv/keywords?t=" + Date.now(), 15000, true), getJson(LIVE_URL + "/priv/presets?t=" + Date.now(), 15000, true)]);
  const kv = val(k); if(kv && Array.isArray(kv.list)) PKW = kv;
  const pv = val(p); if(p.status === "fulfilled") PRESETS = pv && pv.presets && typeof pv.presets === "object" ? pv.presets : {};
}
async function loadTheme(){
  try{ THEME = (await getJson(LIVE_URL + "/priv/theme?t=" + Date.now(), 15000, true)) || false; }catch(e){}
  if(useDelayed()) await loadKrq(false);
}

async function load(manual, quiet){
  if(busy) return;
  busy = true;
  const btn = $("#re");
  if(!quiet){ btn.disabled = true; btn.textContent = "받는 중…"; }
  const f = manual ? "&fresh=1" : "";
  try{
    if(!CFG || manual || !quiet){
      const [c, g] = await Promise.allSettled([getJson("config.json?t=" + Date.now(), 10000), getJson("data/news.json?t=" + Date.now(), 15000)]);
      if(val(c) && Array.isArray(c.value.sectors)) CFG = c.value;
      if(val(g)) GH = g.value;
      if(!Object.keys(HOL).length){ try{ HOL = await getJson("holidays.json", 10000) || {}; }catch(e){} }
    }
    if(CFG){
      if(KEY() && (!PKW || manual || !quiet)){ await loadPriv(); RELMAP = null; }
      if(VIEW.startsWith("kw:") && !kwList().includes(VIEW.slice(3)) && !(VIEW === "kw:" + SGB && KEY())) VIEW = "is";
      renderTabs(); render();
      if(VIEW === "is" || VIEW === "td"){ if(KEY()){ await loadIssues(); if(VIEW === "is"){ ensureLocalIssues(manual); ensureLocalMorning(manual); } } }
      else if(VIEW === "br"){ if(KEY()) await loadBrief(); }
      else if(VIEW === "mk") await loadMk(f);
      else if(VIEW === "th"){ if(KEY()) await loadTheme(); }
      else if(VIEW === "sec") await loadSec(f);
      else await loadKw(VIEW.slice(3), f);
      LAST = Date.now();
    }
  }catch(e){}
  render(); status();
  if(!quiet){
    btn.textContent = CFG ? "새 자료 ✓" : "실패";
    setTimeout(() => { btn.textContent = "새로 받기"; btn.disabled = false; }, manual ? 1000 : 0);
  }
  busy = false;
}
$("#re").addEventListener("click", () => load(true));
document.addEventListener("visibilitychange", () => { if(!document.hidden) load(false, true); });
setInterval(() => { if(!document.hidden) load(false, true); }, 2 * 60 * 1000);
// 테마 시세는 1분마다
setInterval(() => { if(!document.hidden && VIEW === "th" && KEY() && !busy) loadTheme().then(() => { LAST = Date.now(); render(); status(); }); }, 60 * 1000);
window.addEventListener("resize", () => { if(VIEW === "mk") drawChart(); });
setInterval(status, 30 * 1000);
load(false);
if("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(()=>{});
