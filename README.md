# IBKR 해외주식 양도소득세 계산기 v2

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/charlotte-shin-art/ibkr-tax-calculator)

Interactive Brokers(IBKR) 거래내역을 업로드하면 **한국 세법(소득세법 제97조)**에 따른 해외주식 양도소득세를 자동으로 계산하는 웹 애플리케이션입니다.

## 주요 기능

- **IBKR Activity Statement / Flex Query CSV 자동 파싱**
- **한국수출입은행 공식 매매기준율 자동 적용** (공휴일/주말 자동 보정)
- **FIFO(선입선출법) 기반** 정밀 매수-매도 매칭
- **다중 파일/다중 연도** 지원 (중복 거래 자동 제거)
- **퍼스트원 세무법인 양식** 호환 Excel 출력
- 종목별 손익 차트 시각화
- **개인정보 서버 미저장** (브라우저 내 처리)

## 기술 스택

| 구분 | 기술 |
|------|------|
| 백엔드 | Python, FastAPI, httpx |
| 프론트엔드 | Vanilla JS (ES Modules), Chart.js |
| 정밀 계산 | Decimal.js (부동소수점 오차 방지) |
| 환율 API | 한국수출입은행 Open API |
| 배포 | Docker, Render |

## 로컬 실행

```bash
# 1. 환경 설정
cp .env.example .env
# .env 파일에 EXIMBANK_API_KEY 입력

# 2. 의존성 설치
pip install -r requirements.txt

# 3. 서버 실행
python main.py
# http://localhost:8000 접속
```

## 배포

Render에 원클릭 배포가 가능합니다:

1. 위의 **"Deploy to Render"** 버튼 클릭
2. Render 계정으로 로그인
3. `EXIMBANK_API_KEY` 환경변수에 수출입은행 API 키 입력
4. 배포 완료 후 제공된 URL로 접속

## 사용설명서

상세 사용법은 [`IBKR_양도소득세_계산기_사용설명서_v2.pdf`](./IBKR_양도소득세_계산기_사용설명서_v2.pdf) 를 참고하세요.

## 면책조항

이 도구의 계산 결과는 참고용이며, 최종 세금 신고는 반드시 세무 전문가와 상담하세요. 본 도구의 사용으로 인한 세금 신고 오류, 누락, 가산세 등에 대해 개발자는 어떠한 법적 책임도 지지 않습니다.
