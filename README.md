# 📈 윌리엄 오닐(CAN SLIM) 국내·미국 분리 자동매매 & GitHub 웹 대시보드

한국투자증권(KIS Developers API) 기준으로 설계된 **윌리엄 오닐 CAN SLIM 자동매매 시스템**입니다.
- **🇰🇷 국내주식(`kr_market`)**과 **🇺🇸 미국주식(`us_market`)**을 설정·실행·계좌 단위로 완전 분리
- **🌐 GitHub Pages 웹 대시보드(`docs/`)**로 컴퓨터와 스마트폰에서 내 계좌 상승/하락 현황을 한눈에 확인

## 🚀 빠른 시작

### 1) 환경 설정
```bash
pip install -r requirements.txt
copy .env.example .env
```
`.env` 파일에 한국투자증권 모의투자(`KIS_PAPER_*`) 앱키/시크릿/계좌번호를 입력합니다. *(기본값은 안전하게 `KIS_IS_PAPER=true` 모의투자입니다.)*

### 2) 국내 / 미국 독립 실행
```bash
# 🇰🇷 국내주식 스크리닝 + 모의 점검 (dry-run)
python -m kr_market.trader_kr

# 🇺🇸 미국주식 스크리닝 + 모의 점검 (dry-run)
python -m us_market.trader_us

# 실제 모의투자 주문 전송 시 --live-order 옵션 추가
python -m kr_market.trader_kr --live-order
python -m us_market.trader_us --live-order
```

### 3) 컴퓨터 & GitHub 웹에서 상승/하락 확인하기
- **컴퓨터에서 바로 보기:** `docs/index.html` 파일을 더블클릭해 브라우저로 열기
- **GitHub 웹으로 보기:**
  1. 이 폴더를 GitHub 저장소(Private 또는 Public)에 푸시
  2. GitHub 저장소 `Settings → Pages → Source: Deploy from a branch → Branch: main / Folder: /docs` 선택
  3. 생성된 `https://<아이디>.github.io/<저장소명>/` 주소로 언제 어디서나 확인!
  4. *(선택)* `Settings → Secrets and variables → Actions`에 `KIS_PAPER_APP_KEY` 등을 등록하면 매일 장 마감 후 자동으로 대시보드가 갱신됩니다.
