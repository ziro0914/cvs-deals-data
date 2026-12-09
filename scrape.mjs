#!/usr/bin/env node
// 편의점 4사 이번 달 행사 상품 수집기 (Node 18+, 외부 의존성 없음)
// 사용: node scrape.mjs [출력파일=deals.json]
// 상품 이미지는 저장하지 않는다. 사이트별 순차 요청, 요청 간 최소 DELAY_MS 대기.

import { writeFileSync, readFileSync, existsSync } from 'node:fs';

const OUT = process.argv[2] || 'deals.json';
const DELAY_MS = 400;
const TIMEOUT_MS = 60_000;
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MAX_PAGES = 200; // 안전장치

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.error(...a);

let lastReq = 0;
async function req(url, { method = 'GET', form, headers = {} } = {}) {
  const wait = lastReq + DELAY_MS - Date.now();
  if (wait > 0) await sleep(wait);
  let err;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        method,
        headers: {
          'User-Agent': UA,
          'Accept-Language': 'ko-KR,ko;q=0.9',
          ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' } : {}),
          ...headers,
        },
        body: form ? new URLSearchParams(form).toString() : undefined,
        redirect: 'follow',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      lastReq = Date.now();
      const text = await res.text();
      return { status: res.status, url: res.url, text };
    } catch (e) {
      lastReq = Date.now();
      err = e;
      log(`  ! ${url} 시도 ${attempt} 실패: ${e.message}`);
      await sleep(1500 * attempt);
    }
  }
  throw err;
}

const decode = (s) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/\s+/g, ' ')
    .trim();
const toInt = (s) => {
  const d = String(s ?? '').replace(/[^\d]/g, '');
  return d ? parseInt(d, 10) : 0;
};
const normType = (raw) => {
  const t = String(raw).replace(/\s+/g, '');
  if (/^1\+1$/.test(t)) return '1+1';
  if (/^2\+1$/.test(t)) return '2+1';
  if (/^3\+1$/.test(t)) return '3+1';
  if (/덤|증정|GIFT/i.test(t)) return '덤';
  if (/할인|세일|SALE/i.test(t)) return '할인';
  if (/골라/.test(t)) return '골라담기';
  return t || '기타';
};

// ---------------- robots.txt ----------------
function robotsDisallowed(robotsText, path) {
  // User-agent: * 그룹의 Disallow/Allow만 본다 (가장 긴 매칭 우선)
  const lines = robotsText.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim());
  let inStar = false, sawRule = false;
  const rules = [];
  for (const l of lines) {
    const m = l.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2];
    if (k === 'user-agent') {
      if (sawRule) { inStar = false; sawRule = false; }
      if (v === '*') inStar = true;
    } else if (k === 'disallow' || k === 'allow') {
      sawRule = true;
      if (inStar && v) rules.push({ allow: k === 'allow', p: v });
    }
  }
  let best = null;
  for (const r of rules) if (path.startsWith(r.p) && (!best || r.p.length > best.p.length)) best = r;
  return best && !best.allow ? best.p : null;
}

async function checkRobots(origin, paths) {
  try {
    const r = await req(origin + '/robots.txt');
    const isText = r.status === 200 && !/<html/i.test(r.text.slice(0, 500));
    if (!isText) return { origin, robots: `없음(HTTP ${r.status}${r.url !== origin + '/robots.txt' ? ' → ' + r.url : ''})`, blocked: [] };
    const blocked = paths.map((p) => [p, robotsDisallowed(r.text, p)]).filter(([, b]) => b);
    return { origin, robots: 'ok', blocked: blocked.map(([p, b]) => `${p} (Disallow: ${b})`) };
  } catch (e) {
    return { origin, robots: `에러: ${e.message}`, blocked: [] };
  }
}

// ---------------- CU ----------------
async function scrapeCU() {
  const items = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { text } = await req('https://cu.bgfretail.com/event/plusAjax.do', {
      method: 'POST',
      form: { pageIndex: String(page), listType: '1', searchCondition: '', user_id: '' },
    });
    const blocks = text.split('<li class="prod_list">').slice(1);
    if (!blocks.length) break;
    for (const b of blocks) {
      const n = b.match(/<div class="name">\s*<p>([\s\S]*?)<\/p>/);
      const p = b.match(/<div class="price">\s*<strong>([\d,]+)/);
      const badge = b.match(/<div class="badge">[\s\S]*?<span class="[^"]*">([^<]+)<\/span>/);
      if (!n) continue;
      items.push({ s: 'cu', n: decode(n[1]), p: toInt(p?.[1]), t: normType(badge?.[1] ?? '') });
    }
    log(`  CU p${page}: ${blocks.length}`);
  }
  return items;
}

// ---------------- GS25 ----------------
// 구 홈페이지(gs25.gsretail.com)의 event-goods / event-goods-search 는 2026-12 현재
// www.gsretail.com/brand/gs25 (Vue SPA)로 301 리다이렉트되고, 새 사이트에는 행사상품 목록이 없다
// (우리동네GS 앱으로 안내). 새 사이트 API는 robots.txt 에서 /api/ Disallow.
async function scrapeGS() {
  const r = await req('https://gs25.gsretail.com/gscvs/ko/products/event-goods');
  const token = r.text.match(/name="CSRFToken"\s+value="([^"]+)"/)?.[1] || r.text.match(/CSRFToken\s*=\s*'([^']+)'/)?.[1];
  if (!token) throw new Error(`행사상품 페이지 없음: ${r.url} 로 리다이렉트 (CSRFToken 없음)`);
  const items = [];
  for (const [param, type] of [['ONE_TO_ONE', '1+1'], ['TWO_TO_ONE', '2+1'], ['GIFT', '덤']]) {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const u = `https://gs25.gsretail.com/gscvs/ko/products/event-goods-search?CSRFToken=${encodeURIComponent(token)}&pageNum=${page}&pageSize=50&parameterList=${param}`;
      let { text } = await req(u);
      let j = JSON.parse(text);
      if (typeof j === 'string') j = JSON.parse(j);
      const rows = j.results || [];
      if (!rows.length) break;
      for (const g of rows) items.push({ s: 'gs', n: decode(g.goodsNm), p: toInt(g.price), t: type });
      if (j.pagination && page >= j.pagination.numberOfPages) break;
    }
  }
  return items;
}

// ---------------- 세븐일레븐 ----------------
async function scrapeSE() {
  const items = [];
  for (const [tab, type] of [['1', '1+1'], ['2', '2+1'], ['3', '덤'], ['4', '할인']]) {
    let prevFirst = null;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const { text } = await req('https://www.7-eleven.co.kr/product/listMoreAjax.asp', {
        method: 'POST',
        form: { intPageSize: '200', intCurrPage: String(page), pTab: tab },
      });
      const blocks = text.split('<ul class="tag_list_01">').slice(1);
      const got = [];
      for (const b of blocks) {
        const n = b.match(/<div class=['"]name['"][^>]*>([\s\S]*?)<\/div>/);
        const p = b.match(/<div class=['"]price['"][^>]*>\s*<span>([\d,]+)/);
        if (!n) continue;
        got.push({ s: 'se', n: decode(n[1]), p: toInt(p?.[1]), t: type });
      }
      if (!got.length || got[0].n === prevFirst) break;
      prevFirst = got[0].n;
      items.push(...got);
      log(`  SE tab${tab} p${page}: 누적 ${items.length}`);
    }
  }
  return items;
}

// ---------------- 이마트24 ----------------
async function scrapeE24() {
  const items = [];
  for (const [cat, type] of [['1', '1+1'], ['2', '2+1'], ['3', '3+1'], ['4', '할인'], ['12', '골라담기']]) {
    let prevFirst = null;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const { text } = await req(`https://emart24.co.kr/goods/event?page=${page}&category_seq=${cat}`);
      const blocks = text.split('<div class="itemWrap">').slice(1);
      const got = [];
      for (const b of blocks) {
        const n = b.match(/<div class="itemtitle">[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/);
        const p = b.match(/class="price">\s*([\d,]+)/);
        if (!n) continue;
        got.push({ s: 'e24', n: decode(n[1]), p: toInt(p?.[1]), t: type });
      }
      if (!got.length || got[0].n === prevFirst) break;
      prevFirst = got[0].n;
      items.push(...got);
      if (page % 10 === 0) log(`  E24 cat${cat} p${page}: 누적 ${items.length}`);
    }
  }
  return items;
}

// ---------------- main ----------------
const SITES = [
  { key: 'cu', name: 'CU', fn: scrapeCU, origin: 'https://cu.bgfretail.com', paths: ['/event/plus.do', '/event/plusAjax.do'] },
  { key: 'gs', name: 'GS25', fn: scrapeGS, origin: 'https://gs25.gsretail.com', paths: ['/gscvs/ko/products/event-goods', '/gscvs/ko/products/event-goods-search'], extraRobots: ['https://www.gsretail.com', ['/brand/gs25', '/api/']] },
  { key: 'se', name: '세븐일레븐', fn: scrapeSE, origin: 'https://www.7-eleven.co.kr', paths: ['/product/presentList.asp', '/product/listMoreAjax.asp'] },
  { key: 'e24', name: '이마트24', fn: scrapeE24, origin: 'https://emart24.co.kr', paths: ['/goods/event'] },
];

// ONLY=se,cu 처럼 주면 해당 사이트만 다시 수집하고 기존 OUT 파일의 다른 사이트 데이터는 유지
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const report = { robots: [], sites: {} };
const all = [];
if (ONLY && existsSync(OUT)) {
  for (const it of JSON.parse(readFileSync(OUT, 'utf8')).items) if (!ONLY.includes(it.s)) all.push(it);
}

// 사이트별 순차 처리 (사이트 간에는 병렬로 돌릴 수 있으나 여기서는 단순하게 전부 순차)
for (const s of SITES) {
  if (ONLY && !ONLY.includes(s.key)) continue;
  log(`[${s.name}] robots.txt`);
  report.robots.push(await checkRobots(s.origin, s.paths));
  if (s.extraRobots) report.robots.push(await checkRobots(...s.extraRobots));
  log(`[${s.name}] 수집 시작`);
  const t0 = Date.now();
  try {
    const items = await s.fn();
    all.push(...items);
    report.sites[s.key] = { ok: true, raw: items.length, sec: Math.round((Date.now() - t0) / 1000) };
  } catch (e) {
    report.sites[s.key] = { ok: false, error: e.message, sec: Math.round((Date.now() - t0) / 1000) };
    log(`[${s.name}] 실패: ${e.message}`);
  }
}

// 중복 제거 (s+n+t)
const seen = new Set();
const items = [];
for (const it of all) {
  if (!it.n) continue;
  const k = `${it.s}|${it.n}|${it.t}`;
  if (seen.has(k)) continue;
  seen.add(k);
  items.push(it);
}

const now = new Date();
const kst = new Date(now.getTime() + 9 * 3600_000);
const month = kst.toISOString().slice(0, 7);
writeFileSync(OUT, JSON.stringify({ month, updated: now.toISOString(), items }));

// 요약
const summary = {};
for (const it of items) {
  summary[it.s] ??= { total: 0, byType: {}, sample: [] };
  const x = summary[it.s];
  x.total++;
  x.byType[it.t] = (x.byType[it.t] || 0) + 1;
  if (x.sample.length < 3) x.sample.push(it);
}
console.log(JSON.stringify({ out: OUT, month, count: items.length, report, summary }, null, 2));
