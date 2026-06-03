# -*- coding: utf-8-sig -*-
"""IBKR 해외주식 양도소득세 자동 계산기 v2 - FastAPI 서버 진입점

단일 서버로 프론트엔드(static) + 환율 API 프록시를 모두 서빙합니다.
- 0.0.0.0 바인딩: 같은 Wi-Fi 내 모바일 브라우저에서 접속 가능
- Stateless: 금융 데이터를 서버에 저장하지 않음
- Cloud Ready: PORT 환경변수 자동 감지
"""

import os
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

from services.eximbank import EximbankService, EximbankAPIError
from routers.fx_rates import router as fx_router

# 로깅 설정
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

# .env 로드
load_dotenv()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """서버 시작/종료 시 리소스 관리"""
    # 시작: 수출입은행 서비스 초기화
    api_key = os.getenv("EXIMBANK_API_KEY", "")
    try:
        app.state.eximbank_service = EximbankService(api_key)
        logger.info("한국수출입은행 API 서비스 초기화 완료")
    except EximbankAPIError as e:
        logger.warning(f"수출입은행 서비스 초기화 경고: {e}")
        logger.warning("환율 조회 기능이 제한됩니다. .env 파일에 EXIMBANK_API_KEY를 설정해주세요.")
        # 서비스 없이도 서버는 기동 (프론트엔드 접근 가능)
        app.state.eximbank_service = None

    yield

    # 종료: HTTP 클라이언트 정리
    if app.state.eximbank_service:
        await app.state.eximbank_service.close()
        logger.info("수출입은행 API 클라이언트 종료")


# FastAPI 앱 생성
app = FastAPI(
    title="IBKR 해외주식 양도소득세 자동 계산기 v2",
    description="IBKR 거래내역을 분석하여 한국 세법에 맞는 양도소득세를 자동 계산합니다. "
                "다중 파일 업로드, 연도별 필터링, FIFO 선입선출 매칭, 세무법인 양식 Excel 출력을 지원합니다.",
    version="2.0.0",
    lifespan=lifespan,
)

# CORS 설정
# ALLOWED_ORIGINS 환경변수로 프로덕션 도메인 제한 가능 (쉼표 구분)
# 미설정 시 모든 출처 허용 (개발 모드)
_allowed_origins_env = os.getenv("ALLOWED_ORIGINS", "")
_allowed_origins = [o.strip() for o in _allowed_origins_env.split(",") if o.strip()] if _allowed_origins_env else ["*"]

if _allowed_origins == ["*"]:
    logger.warning("⚠️ CORS: 모든 출처 허용 중 (개발 모드). 프로덕션에서는 ALLOWED_ORIGINS 환경변수를 설정하세요.")

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# API 라우터 등록
app.include_router(fx_router)

# Static 파일 서빙 (프론트엔드)
static_dir = os.path.join(os.path.dirname(__file__), "static")
if os.path.isdir(static_dir):
    app.mount("/static", StaticFiles(directory=static_dir), name="static")


@app.get("/")
async def root():
    """메인 페이지 (SPA) 서빙"""
    index_path = os.path.join(static_dir, "index.html")
    if os.path.isfile(index_path):
        return FileResponse(index_path, media_type="text/html")
    return {"message": "IBKR Tax Calculator API v2", "docs": "/docs"}


if __name__ == "__main__":
    import uvicorn
    import socket

    # 클라우드 배포 시 PORT 환경변수 자동 감지 (Render, Heroku, Cloud Run 등)
    port = int(os.getenv("PORT", "8000"))
    is_cloud = os.getenv("PORT") is not None

    # LAN IP 자동 감지
    hostname = socket.gethostname()
    try:
        lan_ip = socket.gethostbyname(hostname)
    except socket.error:
        lan_ip = "확인불가"

    print("=" * 60)
    print("  IBKR 해외주식 양도소득세 자동 계산기 v2")
    print("=" * 60)
    print(f"  로컬 접속:  http://localhost:{port}")
    print(f"  모바일 접속: http://{lan_ip}:{port}")
    print(f"  API 문서:   http://localhost:{port}/docs")
    if is_cloud:
        print(f"  모드:       Cloud (PORT={port})")
    print("=" * 60)
    print()

    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=port,
        reload=not is_cloud,  # 클라우드에서는 reload 비활성화
        log_level="info",
    )
