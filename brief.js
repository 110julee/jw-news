"use strict";
// 모닝 브리핑 (PC 정욱봇 도구\모닝브리핑.ps1 이 정리해서 /priv/brief 로 보낸 것을 그대로 보여 줌)
// 밤사이 미국 흐름, 섹터 온도, 강세·약세 테마와 국내 연관주, 업종 타일맵, 실시간 시세. 참고용, 사고팔라는 뜻 아님
let BRIEF = null;
const BR_UP = "#D32F2F", BR_DN = "#1E5BC6";
const brNum = v => typeof v === "number" && isFinite(v);
const brP = v => brNum(v) ? (v > 0 ? "+" : "") + v.toFixed(2) + "%" : "-";
const brC = v => !brNum(v) || v === 0 ? "" : v > 0 ? "up2" : "dn2";
const brPx = (v, d) => brNum(v) ? v.toLocaleString("ko-KR", { minimumFractionDigits: d, maximumFractionDigits: d }) : "-";
function brHm(s){ const t = Date.parse(s); if(!t) return ""; const d = new Date(t + KST * 1000); return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; }
function brSpark(c, prev, col){
  const v = (Array.isArray(c) ? c : []).filter(brNum); if(v.length < 2) return `<div class="bsp empty">시세를 받는 중이에요...</div>`;
  const all = brNum(prev) ? v.concat([prev]) : v, lo = Math.min(...all), hi = Math.max(...all), r = hi - lo || 1, W = 160, H = 56;
  const y = x => (H - 4 - (x - lo) / r * (H - 8)).toFixed(1);
  const pts = v.map((x, i) => `${(i / (v.length - 1) * W).toFixed(1)},${y(x)}`).join(" ");
  return `<svg class="bsp" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polygon points="0,${H} ${pts} ${W},${H}" fill="${col}" fill-opacity=".10"/>${brNum(prev) ? `<line x1="0" x2="${W}" y1="${y(prev)}" y2="${y(prev)}" stroke="#999" stroke-dasharray="3 3" stroke-width="1"/>` : ""}<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.6"/></svg>`;
}
async function loadBrief(){
  try{ BRIEF = (await getJson(LIVE_URL + "/priv/brief?t=" + Date.now(), 15000, true)) || false; }catch(e){ if(BRIEF === null) BRIEF = false; }
}
function renderBr(){
  if(!KEY() || NEEDKEY){ $("#main").innerHTML = keyBox("모닝 브리핑은 비밀번호가 필요해요"); hookKey(); return; }
  const B = BRIEF;
  if(!B || !B.day){ $("#main").innerHTML = `<div class="box"><div class="empty">${B === null ? "불러오는 중…" : "아직 PC에서 모닝 브리핑을 보낸 적이 없어요. PC 정욱봇을 켜고 뉴스 → 모닝 브리핑을 한 번 열어 주세요."}</div></div>`; return; }
  const now = Date.now(), at = Date.parse(B.at) || 0, la = Date.parse(B.liveAt) || 0;
  const day = `${+String(B.day).slice(4, 6)}/${+String(B.day).slice(6, 8)}`;
  const stale = now - Math.max(at, la) > 25 * 60 * 1000;
  let h = `<div class="isat ${stale ? "old" : ""}"><b>美 섹터 → 국내 연관주 · 미국 ${esc(day)} 종가 기준</b><br>PC 정리 ${esc(whenTxt(Math.floor(at / 1000)))}${la ? ` · 실시간 ${esc(brHm(B.liveAt))}` : ""}${stale ? "<br>새 정리가 늦어지고 있어요. PC와 정욱봇이 켜져 있을 때만 새로 정리돼요." : ""}</div>`;
  // 0) 밤사이 큰 소식 (야간선물·나스닥 선물이 움직인 이유일 수 있는 발표)
  const big = (Array.isArray(B.big) ? B.big : []).filter(x => x && x.title).slice(0, 3);
  if(big.length){
    h += `<div class="box bb"><div class="bcap">밤사이 큰 소식</div><ul class="bbig">` + big.map(x => {
      const u = safeU(x.link), chips = (Array.isArray(x.lk) ? x.lk : []).filter(l => l && l.n).map(l => `<span class="bchip sm" style="background:${+l.k < 0 ? BR_DN : BR_UP}">${esc(l.n)}</span>`).join(" ");
      return `<li>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a>` : esc(x.title)}${x.source ? ` <span class="gray">(${esc(x.source)})</span>` : ""}${chips ? `<div>${chips}</div>` : ""}</li>`;
    }).join("") + `</ul><div class="bsm">야간선물·나스닥 선물이 움직인 이유일 수 있는 발표예요. 맞는지는 기사로 확인해 주세요.</div></div>`;
  }
  // 1) 밤사이 미국 증시 흐름
  const sp = B.sp || {};
  if(sp.n){
    const ur = sp.up / sp.n, up = sp.up / sp.n * 100, dn = sp.dn / sp.n * 100;
    const head = ur >= 0.7 ? "상승 종목이 압도적이었던 밤" : ur >= 0.55 ? "오른 종목이 더 많았던 밤" : ur > 0.45 ? "오른 종목과 내린 종목이 비슷했던 밤" : ur > 0.3 ? "내린 종목이 더 많았던 밤" : "하락 종목이 압도적이었던 밤";
    h += `<div class="box bb"><div class="bcap">밤사이 미국 증시 흐름</div><div class="bhead">${head}<span class="bsub">S&P500 <span class="${brC(sp.pct)}">${brP(sp.pct)}</span> · 유효 ${esc(sp.n)}종목</span></div>
      <div class="bbar"><div style="width:${up.toFixed(1)}%;background:${BR_UP}">${up >= 12 ? "상승 " + up.toFixed(1) + "%" : ""}</div><div style="width:${(100 - up - dn).toFixed(1)}%;background:#ccc"></div><div style="width:${dn.toFixed(1)}%;background:${BR_DN}">${dn >= 12 ? "하락 " + dn.toFixed(1) + "%" : ""}</div></div>
      <div class="bcnt"><span class="up2">상승 ${esc(sp.up)}종목</span><span>보합 ${esc(sp.fl || 0)}종목</span><span class="dn2">하락 ${esc(sp.dn)}종목</span></div></div>`;
  }
  // 2) 섹터 온도 순위
  const secs = (B.secs || []).filter(x => x && brNum(x.pct)).sort((a, b) => b.pct - a.pct);
  if(secs.length){
    const pos = secs.filter(x => x.pct > 0), z = secs.filter(x => x.pct <= 0).sort((a, b) => a.pct - b.pct), a = pos.slice(0, 2).map(x => x.n).join("·");
    const t2 = !pos.length ? "전 섹터 약세" : !z.length ? `${a} 강세, 전 섹터 상승` : z.length <= 2 ? `${a} 강세, ${z.map(x => x.n).join("·")}만 약세` : `${a} 강세, ${z.slice(0, 2).map(x => x.n).join("·")} 등 약세`;
    const half = Math.ceil(secs.length / 2), row = x => `<div class="brow"><span>${esc(x.n)} <small>${esc(x.up)}/${esc(x.tot)}</small></span><b class="${brC(x.pct)}">${brP(x.pct)}</b></div>`;
    h += `<div class="box bb"><div class="bcap">섹터 온도 순위</div><div class="bhead">${esc(t2)}</div><div class="bsm">S&P500 11개 섹터 · 섹터 ETF 등락(시가총액 가중) · 오른 종목/전체</div>
      <div class="b2col"><div>${secs.slice(0, half).map(row).join("")}</div><div>${secs.slice(half).map(row).join("")}</div></div></div>`;
  }
  // 3) 강세·약세 테마와 국내 연관주
  for(const side of ["up", "down"]){
    const ts = (B.themes || []).filter(t => t && t.side === side); if(!ts.length) continue;
    const col = side === "up" ? BR_UP : BR_DN;
    h += `<div class="box bb"><div class="bside" style="color:${col}">${side === "up" ? "美 강세 테마" : "美 약세 테마"}</div>`;
    for(const t of ts){
      h += `<div class="bth"><span class="bchip" style="background:${col}">${esc(t.n)}  ${brP(t.avg)}</span>`;
      h += `<div class="bus">${(t.us || []).map(u => `${esc(u.nm)} <b class="${brC(u.pct)}">${brP(u.pct)}</b>`).join(" · ")}</div>`;
      const nu = t.news && safeU(t.news.link);
      const side2 = (lb, x, cls) => { const xu = x && safeU(x.link); return x && x.title ? `<div class="bnews ${cls}">${lb}: ${xu ? `<a href="${esc(xu)}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a>` : esc(x.title)}</div>` : ""; };
      if(t.news && t.news.mix) h += `<div class="bnews"><span class="bchip sm" style="background:#E67E22">재료 상충 · 호재와 악재 기사가 함께 있어요</span></div>${side2("호재 쪽", t.news.pro, "up2")}${side2("악재 쪽", t.news.con, "dn2")}`;
      else h += t.news && t.news.title ? `<div class="bnews">${nu ? `<a href="${esc(nu)}" target="_blank" rel="noopener noreferrer">이유 기사: ${esc(t.news.title)}</a>` : "이유 기사: " + esc(t.news.title)}${t.news.source ? ` (${esc(t.news.source)})` : ""}</div>` : `<div class="bnews gray">이유가 된 기사를 찾지 못했어요 (원인 불명)</div>`;
      const kr = (t.kr || []).filter(k => k && k.n);
      h += `<div class="bkr"><span class="bchip dark">국내 연관주</span><div>${kr.length ? kr.map(k => {
        const nm = /^[0-9A-Z]{6}$/.test(k.c || "") ? `<a href="https://m.stock.naver.com/domestic/stock/${k.c}/total" target="_blank" rel="noopener noreferrer">${esc(k.n)}</a>` : esc(k.n);
        return `${nm} <b class="${brC(k.rt)}">${brNum(k.rt) ? brP(k.rt) : ""}</b>`; }).join(" · ") : `<span class="gray">국내관련주 목록에 이 테마가 없어요. 관련주 목록에 넣으면 보여요.</span>`}</div></div></div>`;
    }
    h += `</div>`;
  }
  // 4) 업종별 타일맵
  if(secs.length){
    h += `<div class="box bb"><div class="bcap">미국 증시맵</div><div class="bhead">업종별 타일맵<span class="bsub">색이 진할수록 많이 움직임 · 빨강 상승, 파랑 하락</span></div><div class="btiles">` + secs.map(x => {
      const k = Math.min(1, Math.abs(x.pct) / 1.5), a = (60 + 180 * k) / 255, bg = x.pct >= 0 ? `rgba(211,47,47,${a.toFixed(2)})` : `rgba(30,91,198,${a.toFixed(2)})`, fc = k > 0.45 ? "#fff" : "#2B1E14";
      return `<div class="btile" style="background:${bg};color:${fc}"><b>${esc(x.n)}</b><span class="big">${brP(x.pct)}</span><small>${esc(x.tot)}종목</small></div>`;
    }).join("") + `</div></div>`;
  }
  // 5) 실시간: 선물·코인·원자재·환율
  const live = (B.live || []).filter(x => x && x.nm);
  if(live.length){
    h += `<div class="box bb"><div class="bcap">나스닥100 선물 · 비트코인 · WTI · 금 · 원/달러 · 코스피200 · 美 10년물 금리 <span class="blive">● 실시간</span></div><div class="bcards">` + live.map(x => {
      const c = brNum(x.px) && brNum(x.prev) ? x.px - x.prev : null, p = c != null && x.prev ? c / x.prev * 100 : null, col = c == null || c === 0 ? "#8A8178" : c > 0 ? BR_UP : BR_DN, d = brNum(x.d) ? x.d : 2;
      const tnx = x.sym === "^TNX";   // 금리: 5.036% · 변화는 bp
      const chTxt = c == null ? "" : `${c > 0 ? "▲" : c < 0 ? "▼" : ""} ${tnx ? (Math.abs(c) * 100).toFixed(1) + "bp" : brPx(Math.abs(c), d)} (${brP(p)})`;
      return `<div class="bcard"><div class="bnm">${esc(x.nm)}</div><div class="bpx" style="color:${col}">${brPx(x.px, d)}${tnx && brNum(x.px) ? "%" : ""}</div><div class="bch" style="color:${col}">${chTxt}</div>${brSpark(x.c, x.prev, col)}</div>`;
    }).join("") + `</div><div class="bsm">야후 무료 시세 (몇 분 늦을 수 있음) · 코스피200 야간선물은 무료 출처가 없어 코스피200 지수로 대신</div></div>`;
  }
  // 6) 24시간 시세: 삼성전자·SK하이닉스 (한국거래소·넥스트)
  const k24 = (B.kr24 || []).filter(x => x && x.nm);
  if(k24.length){
    const one = (lb, q) => q && brNum(q.px) ? `<div class="bk"><span class="bmk">${lb}</span> ${brPx(q.px, 0)}원 <b class="${brC(q.rt)}">${brP(q.rt)}</b></div>` : `<div class="bk gray"><span class="bmk">${lb}</span> -</div>`;
    h += `<div class="box bb"><div class="bcap">24시간 시세 <span class="blive">● 실시간</span></div><div class="bcards">` + k24.map(x => `<div class="bcard"><div class="bnm">${/^[0-9A-Z]{6}$/.test(x.code || "") ? `<a href="https://m.stock.naver.com/domestic/stock/${x.code}/total" target="_blank" rel="noopener noreferrer">${esc(x.nm)}</a>` : esc(x.nm)}</div>${one("KRX", x.krx)}${one("NXT", x.nx)}</div>`).join("") + `</div>${k24.every(x => !x.krx && !x.nx) ? `<div class="bsm">키움 API 키가 있는 PC에서만 보여요 ([테마 시세] 화면)</div>` : ""}</div>`;
  }
  // 7) 미국 반도체
  const sm = (B.semis || []).filter(x => x && x.nm);
  if(sm.length){
    h += `<div class="box bb"><div class="bcap">미국 반도체 · 정규장 종가와 등락, 아래는 시간외(프리·애프터) 가격</div><div class="bcards">` + sm.map(x => {
      const p = brNum(x.px) && brNum(x.prev) && x.prev ? (x.px / x.prev - 1) * 100 : null, e = brNum(x.ext) && brNum(x.px) && x.px ? (x.ext / x.px - 1) * 100 : null;
      return `<div class="bcard"><div class="bnm">${esc(x.nm)} <small>${esc(x.sym || "")}</small></div><div class="bpx">$${brPx(x.px, 2)}</div><div class="${brC(p)}">${brP(p)}</div>${e != null ? `<div class="bsm">시간외 $${brPx(x.ext, 2)} <span class="${brC(e)}">${brP(e)}</span></div>` : ""}</div>`;
    }).join("") + `</div></div>`;
  }
  h += `<div class="note">참고용 시세 정리예요. 사고팔라는 뜻이 아니에요.</div>`;
  $("#main").innerHTML = h;
}
