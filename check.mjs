// 새로 수집한 데이터가 정상인지 점검해요. 이상하면 실패(exit 1)해서 기존 deals.json을 그대로 둬요.
import { readFileSync, existsSync } from 'node:fs';

const fresh = JSON.parse(readFileSync('deals.new.json', 'utf8'));
const report = JSON.parse(readFileSync('report.json', 'utf8'));
const old = existsSync('deals.json') ? JSON.parse(readFileSync('deals.json', 'utf8')) : { items: [], month: '' };

const need = ['cu', 'se', 'e24']; // GS25는 수집 불가 (robots.txt)
const bad = [];
for (const k of need) {
  const s = report.report?.sites?.[k];
  if (!s || !s.ok) bad.push(`${k}: 수집 실패 ${s?.error || ''}`);
  const n = fresh.items.filter((it) => it.s === k).length;
  if (n < 300) bad.push(`${k}: 상품이 ${n}개뿐이에요`);
}
// 같은 달인데 개수가 갑자기 30% 넘게 줄면 이상한 것으로 봐요
if (fresh.month === old.month && fresh.items.length < old.items.length * 0.7) {
  bad.push(`전체 ${old.items.length} → ${fresh.items.length}개로 급감`);
}
if (bad.length) {
  console.error('점검 실패, 기존 데이터를 유지해요:\n- ' + bad.join('\n- '));
  process.exit(1);
}
console.log(`점검 통과: ${fresh.month}, ${fresh.items.length}개`);
