# cvs-deals-data

토스 미니앱 "편의점 행사 모아"(`cvs-deals-moa`)가 읽는 편의점 행사 데이터예요.

- `deals.json`: CU, 세븐일레븐, 이마트24의 이번 달 행사 상품
- Mac에서 매일 06:07에 `update.sh`가 각 편의점 공식 홈페이지에서 다시 모아 올려요 (robots.txt 확인, 요청 간 0.4초 대기)
- CU·세븐일레븐은 GitHub(해외) 서버의 접속을 막아서 GitHub Actions로는 수집이 안 돼요
- Mac 등록(한 번만): `git clone https://github.com/ziro0914/cvs-deals-data.git ~/cvs-deals-data && bash ~/cvs-deals-data/install-mac.sh`
- 기록: `~/cvs-deals-data/update.log`
- 수집이 실패하거나 개수가 크게 줄면 `check.mjs`가 막아서 기존 데이터를 그대로 둬요
- 앱은 `https://raw.githubusercontent.com/ziro0914/cvs-deals-data/main/deals.json`을 읽어요

해제: `launchctl bootout gui/$(id -u)/com.ziro0914.cvs-deals-data`
