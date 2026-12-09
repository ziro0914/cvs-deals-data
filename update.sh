#!/bin/bash
# 매일 편의점 행사를 다시 모아 GitHub에 올려요. (Mac에서 실행: CU·세븐일레븐은 해외 서버 접속을 막아요)
cd "$(dirname "$0")" || exit 1
exec >> update.log 2>&1
echo "===== $(date '+%Y-%m-%d %H:%M:%S') 시작"
git pull -q --rebase || { echo "git pull 실패"; exit 1; }
node scrape.mjs deals.new.json > report.json || { echo "수집 스크립트 오류"; exit 1; }
if node check.mjs; then
  mv deals.new.json deals.json
  git add deals.json
  if git diff --cached --quiet; then
    echo "변경 없음"
  else
    git commit -q -m "deals: $(date +%Y-%m-%d) 갱신" && git push -q && echo "올림 완료"
  fi
else
  rm -f deals.new.json
fi
