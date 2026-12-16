"use strict";
// 전날밤 핵심이슈를 PC가 꺼져 있을 때 폰에서 바로 정리 (PC 정욱봇 기준을 그대로 옮김: 전날밤핵심이슈_기준.md)
// 공개 자료만 씀: 구글/빙 뉴스(실시간 서버 경유), 야후 시세, 유튜브 공식 RSS. 키움 종목 행·개인 기준 점수는 PC 전용이라 빠짐.
// PC 결과가 더 새로우면 PC 결과를 그대로 보여 줌 (폰은 서버에 아무것도 쓰지 않음).

const ISS_STOP = ["LIVE","라이브","오늘","지금","이유","전략","시장","증시","분석","전망","대표","팀장","앵커","캐스터","차장","부장","반드시","확인","하세요","무슨","일이","진짜","이것","내용","종목쇼","애프터마켓","머니플러스","대응전략","점검","사이드카","매도","매수","급락","급등","폭락","폭등","하락","상승","쇼크","삼전","닉스","삼전닉스","코스피","코스닥","나스닥","반도체","반도체주","이슈인사이드","글로벌","시황","마켓시황","브리핑","오프닝","헤드라인","이번주","이번","월요일","화요일","수요일","목요일","금요일","투자자","관련주","당잠사","한국경제TV","개장","마감","트럼프","미국","한국","우려","기대","운명","달린","최저","최고","주식","종목","특징주","센터장","위원","교수","기자"];
const CAL_STOP = ["미국","한국","발표","예정","상장","코스닥","코스피","스팩","실적","일정","증시","휴장","만기일","결정","회의","분기","공개","지표","기준금리","옵션","선물","주간","첫","거래일","현지","마감","이후"];
const ci = (h, w) => String(h).toLowerCase().includes(String(w).toLowerCase());
const f1 = v => (v >= 0 ? "+" : "-") + Math.abs(v).toFixed(1);
const f2 = v => (v >= 0 ? "+" : "-") + Math.abs(v).toFixed(2);
function mdhm(ts){ const p = new Date((ts + KST) * 1000); return `${p.getUTCMonth()+1}/${p.getUTCDate()} ${String(p.getUTCHours()).padStart(2,"0")}:${String(p.getUTCMinutes()).padStart(2,"0")}`; }

// 시간창: 전날 15:20 ~ 오늘 08:00 (08:00 전엔 지금까지). old = 직전 거래일 15:20 (창보다 늦으면 창 시작)
function issueWin(now){
  const p = kstParts(now), h8 = kstAt(p, 0, 8), from = kstAt(p, -1, 15, 20), to = Math.min(now, h8);
  let k = -1; while(k > -15 && !isTradeDay(kstAt(p, k, 12))) k--;
  let old = kstAt(p, k, 15, 20); if(old > from) old = from;
  return { from, to, old, h8, label: `${mdhm(from)} ~ ${mdhm(h8)}` };
}
function baseDayTs(now){ const p = kstParts(now); let k = -1; while(true){ const t = kstAt(p, k, 12), wd = kstParts(t).wd; if(wd !== 0 && wd !== 6) return t; k--; } }
function usLabel(now){ const b = baseDayTs(now), p = kstParts(now); return ymdK(b) === ymdK(kstAt(p, -1, 12)) ? "밤새 미국" : `${kstParts(b).m}/${kstParts(b).d} 미국`; }
function terms(q){ return [...String(q).matchAll(/"([^"]+)"|([^\s()"]+)/g)].map(m => m[1] || m[2]).filter(t => t && t !== "OR" && !t.startsWith("when:") && t.length >= 2); }
function segs(title){
  const t = String(title).replace(/\[[^\]]*\]/g, " ").replace(/#\S+/g, " ").replace(/[ㅣ|｜…·"'‘’“”?!]/g, "|").replace(/\d{6}/g, " ");
  return t.split("|").map(x => x.trim().replace(/^[ .,\-]+|[ .,\-]+$/g, "")).filter(x => x.length >= 4 && !/이슈인사이드|글로벌 1분|^\d+월\s*\d+일\s*\S*$/.test(x));
}
function toks(s){
  return String(s).split(/[\s,·()\[\]'"‘’“”…]+/).map(x => x.replace(/(의|에|가|이|은|는|을|를|로|와|과|발|도)$/, ""))
    .filter(x => x.length >= 2 && !ISS_STOP.includes(x) && !/^[\d.%+\-]+$/.test(x) && !/^\d+(월|일|분|년|시|개월|주|%|조|억|만)/.test(x));
}
function whyText(t, dir){
  const opp = dir === "up" ? /급락|하락|폭락|약세/ : dir === "down" ? /급등|상승|폭등|강세/ : /^$/;
  return /우려|여파|탓|때문|공포|쇼크|기대|충격|불안|경고|중단|급등|급락|폭락|폭등|상승|하락|강세|약세|최저|최고|반등/.test(t) && !opp.test(t) ? t : "관련 기사: " + t;
}

// 기사 묶음 점수 (PC Rank-Signals와 같음. 정욱님 개인 기준·키움 강세는 PC 전용이라 빠짐)
function rankRows(rows, sig){
  for(const r of rows){
    const hay = r.main.t + " " + r.more.map(x => x.t).join(" "), best = {};
    for(const s of sig) for(const w of s.words) if(ci(hay, w)){ const v = Math.min(6, Math.abs(s.v)); if(!best[s.cat] || best[s.cat][0] < v) best[s.cat] = [v, s.tag]; break; }
    const tags = Object.values(best); let score = tags.reduce((a, b) => a + b[0], 0);
    if(r.more.length >= 2){ score += Math.min(4, r.more.length); tags.push([Math.min(4, r.more.length) - 0.5, `여러 매체 보도 ${r.more.length + 1}곳`]); }
    const nr = newsRank(r.main.t); if(nr === 0){ score += 2.5; tags.push([2.5, "단독 보도"]); } else if(nr === 1){ score += 1.5; tags.push([1.5, "속보"]); }
    r.score = score; r.tag = tags.filter(t => t[0] >= 0).sort((a, b) => b[0] - a[0]).slice(0, 2).map(t => t[1]).join(" · ");
  }
  return rows.sort((a, b) => (b.score - a.score) || ((b.main.ts || 0) - (a.main.ts || 0)));
}

// 구글 검색은 하나씩 약 0.4초 간격 (PC와 같음)
let NEWS_GATE = 0;
async function newsGap(){ const t = Date.now(), at = Math.max(t, NEWS_GATE); NEWS_GATE = at + 400; if(at > t) await new Promise(r => setTimeout(r, at - t)); }

async function buildIssuesLocal(fresh){
  const now = Math.floor(Date.now() / 1000), W = issueWin(now), f = fresh ? "&fresh=1" : "";
  const daysTo = ts => { const d = (now - ts) / 86400; return d <= 0.95 ? "1d" : d <= 2.9 ? "3d" : "7d"; };
  const NEWS = new Map();
  let stop = false;
  // 기사 받기: 창 안(in)과 그 이전(old)으로 나눔. 429·503이면 멈춤
  async function winNews(q, sec){
    const key = (sec ? "S:" : "Q:") + q;
    if(!NEWS.has(key)) NEWS.set(key, (async () => {
      if(stop) return [];
      await newsGap();
      if(stop) return [];
      try{
        const url = sec ? `${LIVE_URL}/news?q=${enc(q)}&when=${daysTo(W.old) === "1d" ? "3d" : daysTo(W.old)}${f}`
                        : `${LIVE_URL}/news?q=${enc(q)}&when=${daysTo(W.old)}&n=60${f}`;
        const j = await getJson(url, 20000, !sec);
        return (j && j.news) || [];
      }catch(e){ if(/http (429|503)/.test(e.message)) stop = true; return []; }
    })());
    const all = await NEWS.get(key);
    return { in: all.filter(n => n.ts >= W.from && n.ts <= W.to).sort((a, b) => b.ts - a.ts),
             old: all.filter(n => n.ts < W.from && n.ts >= W.old).sort((a, b) => b.ts - a.ts) };
  }
  // 시세·영상·일정
  const [qs, ch, yt, mk] = await Promise.all([
    Promise.allSettled(CFG.sectors.map(s => getJson(`${LIVE_URL}/quote?etf=${enc(s.etf)}${f}`, 20000))),
    Promise.allSettled(["^KS11", "^KQ11", "^IXIC", "^GSPC"].map(s => getJson(`${LIVE_URL}/chart?sym=${enc(s)}&iv=5m${f}`, 20000))),
    getJson(`${LIVE_URL}/yt`, 15000).catch(() => null),
    getJson(LIVE_URL + "/priv/market", 15000, true).catch(() => null),
  ]);
  const Q = {}; CFG.sectors.forEach((s, i) => { const v = val(qs[i]); if(v && v.ok){ Q[s.etf] = v; SECQ[s.etf] = v; } });
  const M = {}; ["^KS11", "^KQ11", "^IXIC", "^GSPC"].forEach((s, i) => { const v = val(ch[i]); if(v) M[s] = v; });
  const ytAll = ((yt && yt.items) || []).filter(v => now - v.ts <= 86400 && !/이슈인사이드|글로벌 1분|건강매거진/.test(v.t))
    .map(v => ({ title: v.t, link: v.u, when: v.ts, ch: "한국경제TV", dang: /^\s*\[[^\]]*당잠사/.test(v.t) }))
    .sort((a, b) => (b.dang - a.dang) || (b.when - a.when));
  const ytW = ytAll.filter(v => v.when >= W.from);
  if(!Object.keys(Q).length && !Object.keys(M).length) throw new Error("시세를 못 받았어요");

  // 미국 섹터 신호
  const lb = usLabel(now), all = [], us = [];
  for(const s of CFG.sectors){
    const q = Q[s.etf]; if(!q) continue;
    const v = q.p1520 && q.p1520.chg != null ? q.p1520.chg : q.reg; if(v == null) continue;
    all.push(v);
    us.push({ v, raw: v, sec: s.name, words: terms(s.q).concat(String(s.theme).split(/[·/ ]/).filter(x => x.length >= 2)), cat: "us", tag: `${lb} ${s.name} ${f1(v)}%` });
  }
  const med = all.length ? all.slice().sort((a, b) => a - b)[Math.floor(all.length / 2)] : 0;
  const usSig = us.filter(x => Math.abs(x.v - med) >= 1.5 || (Math.abs(med) < 1 && Math.abs(x.v) >= 1.5)).map(x => Object.assign(x, { v: Math.abs(x.v - med) + 1 })).sort((a, b) => b.v - a.v);

  // 이유 찾기
  async function findReason(q, must, dir, sec){
    const wn = await winNews(q, sec);
    const fit = l => l.filter(n => must.some(w => ci(n.t, w))).slice(0, 25);
    let news = fit(wn.in), isOld = false;
    if(!news.length){ news = fit(wn.old); isOld = !!news.length; }
    const pre = isOld ? "(이전 기사) " : "";
    let bestN = 0, bestTok = null, bestSeg = null;
    for(const v of ytW) for(const sg of segs(v.title)) for(const tk of toks(sg)){
      if(tk.length < 3) continue;
      const n = news.filter(x => ci(x.t, tk)).length;
      if(n > bestN && !must.some(w => ci(tk, w))){ bestN = n; bestSeg = sg; bestTok = tk; }
    }
    let art = bestTok && bestN >= 2 ? news.find(x => ci(x.t, bestTok)) : null;
    if(!art) art = news.find(x => /우려|여파|탓|때문|공포|쇼크|기대|소식|발표|급등|급락|폭락|폭등|상한가|하한가/.test(x.t));
    if(!art && news.length) art = news[0];
    if(bestSeg && bestN >= 2) return { why: pre + whyText(art.t, dir) + ` (같은 주제 기사 ${bestN}건)`, link: art.u, src: art.s, when: art.ts };
    if(art) return { why: pre + whyText(art.t, dir), link: art.u, src: art.s, when: art.ts };
    return { why: "원인 불명 (관련 기사를 못 찾았어요)", link: "", src: "", when: 0 };
  }

  const items = [], krOn = now < W.h8;
  const jobs = [];
  // ① 지수
  for(const [nm0, sym, q0, must, isKr] of [["코스피", "^KS11", "코스피", "코스피", 1], ["코스닥", "^KQ11", "코스닥", "코스닥", 1], ["나스닥", "^IXIC", "나스닥 뉴욕증시", "나스닥", 0], ["S&P500", "^GSPC", "뉴욕증시 S&P", "뉴욕증시", 0]]){
    const q = M[sym]; if(!q || !q.prev || q.price == null) continue;
    if(isKr){ if(!krOn) continue; } else if(q.at && q.at > W.to) continue;
    const pc = (q.price - q.prev) / q.prev * 100; if(Math.abs(pc) < 1.5) continue;
    const dir = pc > 0 ? "급등" : "급락";
    const late = isKr && q.at && ymdK(q.at) < ymdK(now);
    const nm = late ? "직전 장 " + nm0 : !isKr ? (lb === "밤새 미국" ? "밤새 " : lb.replace(" 미국", " ")) + nm0 : nm0;
    jobs.push(findReason(`${q0} ${dir}`, [must], pc > 0 ? "up" : "down").then(r => items.push({ s: Math.abs(pc) * (late ? 1 : 2.5), head: `${nm} ${dir} ${f2(pc)}%`, why: r.why, link: r.link, src: r.src, when: r.when, kind: "지수", nm, chg: Math.round(pc * 100) / 100 })));
  }
  // ② 미국 섹터
  const usPick = usSig.slice(0, 5).concat(usSig.slice(5).filter(x => x.sec === "반도체 대형"));
  for(const u of usPick){
    const sec = CFG.sectors.find(x => x.name === u.sec); if(!sec) continue;
    const raw = u.raw, dir = raw > 0 ? "상승" : "하락";
    jobs.push(findReason(sec.q, terms(sec.q), raw > 0 ? "up" : "down", true).then(r => {
      if(/관련 기사:/.test(r.why) && !/미국|美|뉴욕|월가|글로벌|나스닥|유가|OPEC|연준|트럼프|국채|마이크론|엔비디아|브로드컴/.test(r.why)) r = { why: "원인 불명 (이유를 다룬 기사를 못 찾았어요)", link: "", src: "", when: 0 };
      items.push({ s: u.v * (r.why.startsWith("원인 불명") ? 0.3 : 1.5), head: `${lb} ${sec.name} ${dir} ${f1(raw)}%`, why: r.why, link: r.link, src: r.src, when: r.when, kind: "섹터", nm: "미국 " + sec.name, chg: Math.round(raw * 100) / 100 });
    }));
  }
  await Promise.all(jobs);
  // ④ 여러 매체가 같이 다룬 헤드라인
  const hq = ["(뉴욕증시 OR 나스닥 OR 연준 OR 국제유가 OR 환율)", "(트럼프 OR 시진핑 OR 연준 OR 엔비디아 OR 오픈AI) (증시 OR 경제 OR 관세 OR 무역 OR 반도체 OR 투자)"];
  const hs = new Set(), hn = [];
  for(const r of await Promise.all(hq.map(q => winNews(q)))) for(const n of r.in) if(!hs.has(n.u)){ hs.add(n.u); hn.push(n); }
  let hc = 0;
  for(const g of pickFirst(groupNews(hn)).sort((a, b) => b.more.length - a.more.length).slice(0, 20)){
    if(g.more.length < 1 || hc >= 6) break;
    const nt = normTitle(g.main.t);
    if(items.some(x => x.link === g.main.u || normTitle(x.why).includes(nt))) continue;
    if(/^\s*(\[[^\]]*\]\s*)?(코스피|코스닥|뉴욕증시)/.test(g.main.t) && items.some(x => x.kind === "지수")) continue;
    hc++;
    items.push({ s: Math.min(7, 1.5 + g.more.length), head: `헤드라인 · ${g.more.length + 1}곳 보도`, why: g.main.t, link: g.main.u, src: g.main.s, when: g.main.ts, kind: null });
  }
  // ⑤ 당잠사 헤드라인
  const d = ytW.find(v => v.dang);
  if(d && segs(d.title).length) items.push({ s: 5, head: "당잠사 헤드라인", why: segs(d.title).join(" / "), link: d.link, src: d.ch + " 영상", when: d.when, kind: null });
  const issues = items.sort((a, b) => b.s - a.s).slice(0, 10);

  // 볼 만한 뉴스: 섹터 검색식 + 헤드라인 검색식으로 모은 기사, 신호가 많이 겹친 순 (개인 기준 점수는 PC 전용)
  const sig = usSig.slice();
  const td0 = kstAt(kstParts(now), 0, 12);
  for(const e of ((mk && mk.events) || [])){
    if(!e || !e.date || e.deleted) continue;
    const dd = Math.round((Date.parse(e.date + "T12:00:00+09:00") / 1000 - td0) / 86400); if(dd < 0 || dd > 6) continue;
    const words = String(e.title).replace(/\(.*?\)/g, " ").split(/[\s·,/]+/).map(x => x.trim()).filter(x => x.length >= 2 && !CAL_STOP.includes(x) && !/^\d/.test(x));
    if(!words.length) continue;
    sig.push({ v: dd === 0 ? 4 : 3 - dd * 0.3, words, cat: "cal", tag: dd === 0 ? `오늘 일정: ${words[0]}` : `이번 주 일정 ${+e.date.slice(5, 7)}/${+e.date.slice(8, 10)}: ${words[0]}` });
  }
  for(const v of ytW.slice(0, 6)) for(const sg of segs(v.title)){ const tk = toks(sg).filter(x => x.length >= 3); if(tk.length) sig.push({ v: v.dang ? 4 : 2.5, words: tk, cat: "yt", tag: v.dang ? "당잠사 헤드라인" : "경제 방송 오늘 주제" }); }
  const cin = [], cold = [], seen = new Set();
  const lists = await Promise.all(CFG.sectors.map(s => winNews(s.q, true)).concat(hq.map(q => winNews(q))));
  for(const wn of lists) for(const [l, to, old] of [[wn.in, cin, false], [wn.old, cold, true]]) for(const g of pickFirst(groupNews(l))){ if(seen.has(g.main.t)) continue; seen.add(g.main.t); to.push({ main: g.main, more: g.more, old }); }
  const rank = rows => rankRows(rows, sig);
  const pick = (rows, max) => { const tc = {}; return rank(rows).filter(r => r.score > 0).filter(r => { tc[r.tag] = (tc[r.tag] || 0) + 1; return tc[r.tag] <= 3; }).slice(0, max); };
  let cands = pick(cin, 14); if(cands.length < 10) cands = cands.concat(pick(cold, 6));

  return {
    at: new Date().toISOString(), local: true, partial: stop, _sig: sig.map(x => ({ v: x.v, words: x.words, cat: x.cat, tag: x.tag })),
    win: { label: W.label, from: W.from, to: W.h8 },
    moves: issues.filter(x => x.kind).slice(0, 15).map(x => Object.assign({ kind: x.kind, name: x.nm, chg: x.chg, reason: x.why }, /^https?:\/\//.test(x.link || "") ? { u: x.link } : {}, x.when ? { ts: x.when } : {})),
    heads: issues.filter(x => !x.kind).map(x => ({ label: x.head, t: x.why, u: /^https?:\/\//.test(x.link || "") ? x.link : "", s: x.src || "", ts: x.when || 0 })),
    picks: cands.slice(0, 20).map(r => { const parts = r.tag.split(" · ").filter(Boolean); return { t: r.main.t, u: r.main.u, s: r.main.s, ts: r.main.ts, old: !!r.old, tags: (r.old ? ["[그 이전 기사]"] : []).concat(parts.filter(p => !p.startsWith("주의")).map(p => `[${p}]`)), warn: parts.filter(p => p.startsWith("주의")).map(p => `[${p}]`) }; }),
  };
}

// PC 결과가 지금 것이면 그대로, 아니면 폰에서 정리한 것 (08:00 전엔 10분마다 새로, 08:00 지나 한 번 최종)
let LOCAL_ISS = null, LOCAL_BUSY = false;
try{ const c = JSON.parse(localStorage.getItem("jw_local_issue") || "null"); if(c && c.win) LOCAL_ISS = c; }catch(e){}
function pcIssueFresh(){
  if(!ISSUES || !ISSUES.win || !ISSUES.at) return false;
  const now = Math.floor(Date.now() / 1000), W = issueWin(now), at = Date.parse(ISSUES.at) / 1000;
  if(ISSUES.win.from !== W.from) return false;
  return now >= W.h8 ? at >= W.h8 : now - at <= 15 * 60;
}
function localIssueOk(){
  if(!LOCAL_ISS) return false;
  const now = Math.floor(Date.now() / 1000), W = issueWin(now), at = Date.parse(LOCAL_ISS.at) / 1000;
  if(LOCAL_ISS.win.from !== W.from) return false;
  return now >= W.h8 ? at >= W.h8 : now - at <= 10 * 60;
}
function issueView(){
  if(pcIssueFresh()) return ISSUES;
  if(LOCAL_ISS && LOCAL_ISS.win.from === issueWin(Math.floor(Date.now() / 1000)).from){
    if(!ISSUES || !ISSUES.at || Date.parse(LOCAL_ISS.at) > Date.parse(ISSUES.at) || (ISSUES.win && ISSUES.win.from !== LOCAL_ISS.win.from)) return LOCAL_ISS;
  }
  return ISSUES;
}
async function ensureLocalIssues(fresh){
  if(LOCAL_BUSY || pcIssueFresh() || (localIssueOk() && !fresh) || !CFG || !KEY()) return;
  LOCAL_BUSY = true; if(VIEW === "is") render();
  try{
    const r = await buildIssuesLocal(fresh);
    LOCAL_ISS = r; localStorage.setItem("jw_local_issue", JSON.stringify(r));
  }catch(e){ LOCAL_ERR = e.message || "정리하지 못했어요"; }
  finally{ LOCAL_BUSY = false; if(VIEW === "is") render(); }
}
let LOCAL_ERR = "";

// ───── 아침 뉴스 (PC 도구\아침뉴스.ps1 을 옮김): 기사가 갑자기 늘어난 주제, 오전 8시 이후 새 기사 ─────
// PC가 꺼져 있을 때만 폰에서 모음. 급증 비교는 PC처럼 "평소 이 시간" 기록이 폰에 없어서 "그 앞 2시간"과만 견줌.
const SURGE_T = [
  ["보안·해킹", '(해킹 OR 랜섬웨어 OR "개인정보 유출" OR 보안주 OR 사이버보안)', "해킹|랜섬웨어|정보\\s?유출|유출\\s?(우려|가능|의심)|털렸|보안주|보안株|사이버\\s?(보안|공격)|해커", "사이버 보안"],
  ["반도체", "(반도체 OR 엔비디아 OR 마이크론 OR 하이닉스 OR HBM)", "반도체|엔비디아|마이크론|하이닉스|HBM|D램", "반도체 대형"],
  ["AI·데이터센터", '("AI 에이전트" OR 오픈AI OR 앤트로픽 OR 데이터센터 OR "AI 투자")', "AI\\s?(에이전트|투자|소프트웨어|인프라)|오픈AI|앤트로픽|데이터센터", "클라우드·소프트웨어"],
  ["로봇", '(로봇 OR 휴머노이드 OR "피지컬 AI")', "로봇|휴머노이드|피지컬", "AI·로봇"],
  ["양자", "(양자컴퓨터 OR 양자암호 OR 양자내성암호 OR 아이온큐)", "양자\\s?(컴|암호|보안|내성|기술|주|관련)|아이온큐", "양자"],
  ["전력·전선", '(변압기 OR 전력기기 OR 전력망 OR 전선주 OR "전력 수요")', "변압기|전력기기|전력망|전선|전력\\s?수요|구리", "전력·유틸리티"],
  ["2차전지", "(2차전지 OR 배터리 OR 리튬 OR ESS)", "2차전지|이차전지|배터리|리튬|ESS", "2차전지·리튬"],
  ["원전", "(원전 OR SMR OR 원자력 OR 우라늄)", "원전|SMR|원자력|우라늄", "원전·우라늄"],
  ["조선", "(조선주 OR 조선업 OR 마스가 OR \"선박 수주\" OR LNG선)", "조선(주|업|株|사|소|\\s|·|…|,)|마스가|선박|LNG선|군함", "조선·해운"],
  ["방산·전쟁", "(방산 OR 휴전 OR 종전 OR 미사일 OR 공습)", "방산|휴전|종전|미사일|공습|무기", "방산·항공"],
  ["우주·위성", "(스페이스X OR 위성 OR 우주항공 OR 누리호)", "스페이스X|위성|우주|누리호", "우주"],
  ["바이오·제약", "(임상 OR 신약 OR FDA OR 기술수출 OR 바이오주)", "임상|신약|FDA|기술\\s?(수출|이전)|바이오|비만약", "바이오"],
  ["중국·화장품", '(한한령 OR 화장품 OR "중국 관광객" OR K뷰티)', "한한령|화장품|중국\\s?관광|유커|K-?뷰티", ""],
  ["석유·가스", "(국제유가 OR OPEC OR LNG OR 알래스카)", "유가|OPEC|LNG|알래스카|호르무즈", "석유·가스"],
].map(([n, q, w, sec]) => ({ n, q, w: new RegExp(w, "i"), sec }));
const DAN_Q = ["단독 (해킹 OR 랜섬웨어 OR 유출)", "단독 (기업 OR 주가 OR 인수 OR 투자 OR 수주 OR 피해)"];
const MKT_W = /주가|증시|특징주|관련주|수혜|급등|급락|강세|약세|피해|유출|공격|수주|계약|인수|투자|수출|실적|승인|금지|규제|출시|미국|中|美/;
const HQ = ["(뉴욕증시 OR 나스닥 OR 연준 OR 국제유가 OR 환율)", "(트럼프 OR 시진핑 OR 연준 OR 엔비디아 OR 오픈AI) (증시 OR 경제 OR 관세 OR 무역 OR 반도체 OR 투자)"];
const medianOf = l => { const a = l.slice().sort((x, y) => x - y); if(!a.length) return 0; const m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

// 관련주 (PC가 보낸 /priv/related 목록과 제목에 나온 이름만. 전일 흐름은 키움이 있는 PC에서만)
function localStocks(row){
  if(!RELMAP) return [];
  const out = [], seen = new Set();
  try{ for(const g of findRel(row)) for(const x of g.items) if(x && x.code && /^[0-9A-Z]{6}$/.test(x.code) && !seen.has(x.code)){ seen.add(x.code); out.push({ code: x.code, name: x.name }); } }catch(e){}
  return out.slice(0, 4);
}

let LOCAL_MORN = null, MORN_BUSY = false, MORN_TRY = 0;
try{ const c = JSON.parse(localStorage.getItem("jw_local_morn") || "null"); if(c && c.day) LOCAL_MORN = c; }catch(e){}
async function buildMorningLocal(prev){
  const now = Math.floor(Date.now() / 1000), p = kstParts(now), h8 = kstAt(p, 0, 8), h9 = kstAt(p, 0, 9), end = Math.min(now, h9), day = ymdK(now);
  const after8 = now >= h8 && isTradeDay(now);
  let ad = null; try{ if(CFG.ad_pattern) ad = new RegExp(CFG.ad_pattern); }catch(e){}
  const pool = new Map();
  const put = (l, tn) => { for(const x of l){ if(!x || !x.u || !x.ts || x.ts < h8 || x.ts > end || (ad && ad.test(x.t))) continue; const o = pool.get(x.u); if(o){ if(tn && !o.topic) o.topic = tn; } else pool.set(x.u, { t: x.t, u: x.u, s: x.s || "", ts: x.ts, topic: tn || x.topic || "" }); } };
  // 구글은 같은 검색에도 매번 조금씩 다른 기사를 주므로, 앞서 찾은 기사는 이어서 들고 감
  if(prev && prev.day === day) put(prev.pool || [], "");
  let ok = 0, stop = false;
  const get = async (q, when) => {
    if(stop) throw new Error("stop");
    await newsGap();
    try{ const j = await getJson(`${LIVE_URL}/news?q=${enc(q)}&when=${when}&n=100`, 20000, true); return (j && j.news) || []; }
    catch(e){ if(/http (429|503)|wait/.test(e.message)) stop = true; throw e; }
  };
  const hr = Math.max(1, Math.ceil((now - h8) / 3600));
  if(after8) for(const q of DAN_Q){ try{ put(await get(q, Math.min(23, hr) + "h"), ""); }catch(e){} }   // 단독 기사는 맨 먼저 찾음
  const cnt = [];
  for(const t of SURGE_T){
    let l; try{ l = await get(t.q, "4h"); ok++; }catch(e){ if(stop) break; continue; }
    const k = new Set(), m = l.filter(x => { if(!t.w.test(x.t) || (ad && ad.test(x.t))) return false; const z = normTitle(x.t); if(k.has(z)) return false; k.add(z); return true; });
    const a = m.filter(x => x.ts > now - 7200), b = m.filter(x => x.ts <= now - 7200 && x.ts > now - 14400);
    let rep = null;
    if(a.length){
      const gs = pickFirst(groupNews(a)).sort((x, y) => (y.more.length - x.more.length) || (newsRank(x.main.t) - newsRank(y.main.t)));
      const hit = gs.find(g => newsRank(g.main.t) === 0 || g.more.length || MKT_W.test(g.main.t)); rep = hit ? hit.main : null;
    }
    cnt.push({ full: l.length >= 95, name: t.n, sec: t.sec, n2: a.length, p2: b.length, rep });
    put(m, t.n);
  }
  // 바로 앞 2시간과 견줌. 모든 주제가 함께 늘어난 몫(아침엔 원래 기사가 늘어남)은 뺌
  let surge = null;
  if(cnt.length >= 8){
    const com = Math.max(1, medianOf(cnt.filter(c => !c.full && (c.n2 >= 3 || c.p2 >= 3)).map(c => (c.n2 + 1) / (c.p2 + 1))));
    const hits = cnt.filter(c => !c.full).map(c => { const need = Math.max(2, c.p2 * com); return c.n2 >= 5 && c.n2 >= 1.8 * need ? Object.assign({ x: c.n2 / need }, c) : null; }).filter(Boolean).sort((a, b) => b.x - a.x).slice(0, 3);
    surge = { ts: now, items: hits.map(c => ({ name: c.name, n: c.n2, by: `그 앞 2시간 ${c.p2}건`, t: c.rep ? c.rep.t : "", u: c.rep ? c.rep.u : "", s: c.rep ? c.rep.s : "", ts: c.rep ? c.rep.ts : 0, stocks: localStocks({ title: c.rep ? c.rep.t : "", tag: "", sec: c.sec }) })) };
  }
  let late = null;
  if(after8){
    for(const q of HQ){ try{ put(await get(q, Math.min(23, hr) + "h"), ""); }catch(e){} }
    const sig = (LOCAL_ISS && LOCAL_ISS._sig) || [];
    let rows = pickFirst(groupNews([...pool.values()].sort((a, b) => b.ts - a.ts))).map(g => ({ main: g.main, more: g.more }));
    rows = rankRows(rows, sig);
    const hot = surge ? surge.items.map(x => x.name) : [];
    for(const r of rows){
      if(newsRank(r.main.t) === 0 && r.score >= 5) r.score += 3;   // 눈여겨볼 주제의 단독은 맨 앞
      const tn = r.main.topic || (r.more.find(x => x.topic) || {}).topic || "";
      if(tn && hot.includes(tn)){ r.score += 3; r.tag = [`${tn} 기사 급증`, r.tag].filter(Boolean).join(" · "); }
      else if(tn && !r.tag){ r.score += 1; r.tag = tn; }   // 폰은 개인 기준이 없어서 주제 이름으로 표시
    }
    const tc = {};
    rows = rows.filter(r => r.score > 0 && !/^\[?(포토|인사|부고|운세)/.test(r.main.t))
      .sort((a, b) => (b.score - a.score) || (a.main.ts - b.main.ts))
      .filter(r => { tc[r.tag] = (tc[r.tag] || 0) + 1; return tc[r.tag] <= 4; }).slice(0, 12);
    late = { from: h8, to: end, items: rows.map(r => ({ t: r.main.t, u: r.main.u, s: r.main.s, ts: r.main.ts, first: newsRank(r.main.t) < 2, tags: r.tag ? r.tag.split(" · ").filter(Boolean).map(x => `[${x}]`) : [], stocks: localStocks({ title: r.main.t, tag: "", sec: "" }) })) };
  }
  return { day, at: now, surge, late, part: ok < 8, pool: [...pool.values()].sort((a, b) => b.ts - a.ts).slice(0, 400) };
}
// PC 것이 지금 것이면 PC 것을 씀 (PC: 05:50~08:00 10분마다, 08:00~09:00 4분마다, 9시에 최종)
function pcMornAt(){
  if(!ISSUES || !ISSUES.at) return 0;
  const now = Math.floor(Date.now() / 1000), at = Date.parse(ISSUES.at) / 1000;
  return ymdK(at) === ymdK(now) && (ISSUES.surge || ISSUES.late) ? at : 0;
}
function mornDue(at, now){
  const p = kstParts(now), h8 = kstAt(p, 0, 8), h9 = kstAt(p, 0, 9), age = now - at;
  if(!at || ymdK(at) !== ymdK(now)) return true;
  if(!isTradeDay(now)) return false;
  if(now < h8) return age >= 600;
  if(now < h9) return age >= 240 || at < h8;
  return at < h9;
}
function mornView(){
  const now = Math.floor(Date.now() / 1000), pa = pcMornAt();
  const L = LOCAL_MORN && LOCAL_MORN.day === ymdK(now) ? LOCAL_MORN : null;
  if(pa && (!L || pa >= L.at || !mornDue(pa, now))) return { local: false, at: pa, surge: ISSUES.surge || null, late: ISSUES.late || null };
  if(L) return { local: true, at: L.at, surge: L.surge, late: L.late };
  return null;
}
async function ensureLocalMorning(fresh){
  const now = Math.floor(Date.now() / 1000);
  if(MORN_BUSY || !CFG || !KEY() || now - MORN_TRY < 170) return;
  const pa = pcMornAt(); if(pa && !mornDue(pa, now)) return;
  const L = LOCAL_MORN && LOCAL_MORN.day === ymdK(now) ? LOCAL_MORN : null;
  if(L && !mornDue(L.at, now) && !fresh) return;
  MORN_BUSY = true; MORN_TRY = now;
  try{
    const r = await buildMorningLocal(L);
    // 구글이 막아 조금만 받았으면 새 기사만 더하고, 급증 판단은 앞서 한 것을 그대로 둠
    if(r.part && L){ r.surge = L.surge; if(!(r.late && r.late.items.length)) r.late = L.late; }
    if(!(r.part && !L && !(r.late && r.late.items.length))){ LOCAL_MORN = r; localStorage.setItem("jw_local_morn", JSON.stringify(r)); }
  }catch(e){}
  finally{ MORN_BUSY = false; if(VIEW === "is") render(); }
}
