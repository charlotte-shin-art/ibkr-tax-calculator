# -*- coding: utf-8-sig -*-
"""환율 API 프록시 라우터 - 프론트엔드에서 호출하는 환율 조회 엔드포인트"""

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel
from typing import Optional
import logging
import re

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["FX Rates"])


class BatchRateRequest(BaseModel):
    """일괄 환율 조회 요청"""
    dates: list[str]  # YYYYMMDD 형식 날짜 목록
    currencies: list[str] | None = None  # 통화 코드 목록 (기본값: ["USD"])


@router.get("/fx-rate")
async def get_fx_rate(
    request: Request,
    date: str = Query(
        ...,
        description="조회 날짜 (YYYYMMDD 형식)",
        pattern=r"^\d{8}$",
        examples=["20250118"],
    ),
    currency: str = Query(
        "USD",
        description="통화 코드 (USD, EUR, JPY 등)",
        examples=["USD", "EUR"],
    ),
):
    """특정 날짜의 매매기준율 조회 (다중 통화 지원).

    공휴일/주말인 경우 직전 영업일 환율을 자동으로 반환합니다.
    """
    eximbank = request.app.state.eximbank_service
    if eximbank is None:
        raise HTTPException(
            status_code=503,
            detail="환율 서비스 미초기화: .env 파일에 EXIMBANK_API_KEY를 설정해주세요.",
        )
    try:
        result = await eximbank.get_rate_for_currency(date, currency.upper())
        return {
            "success": True,
            "data": result,
        }
    except Exception as e:
        logger.error(f"환율 조회 실패 ({date}/{currency}): {e}")
        raise HTTPException(
            status_code=502,
            detail=f"환율 조회 실패: {str(e)}",
        )


@router.post("/fx-rates/batch")
async def get_fx_rates_batch(
    request: Request,
    body: BatchRateRequest,
):
    """여러 날짜의 매매기준율 일괄 조회 (다중 통화 지원).

    최대 100개 날짜까지 한 번에 조회 가능합니다.
    currencies 미지정 시 USD만 조회합니다.
    """
    if len(body.dates) > 100:
        raise HTTPException(
            status_code=400,
            detail="최대 100개 날짜까지 일괄 조회 가능합니다.",
        )

    # 날짜 형식 검증
    date_pattern = re.compile(r"^\d{8}$")
    for d in body.dates:
        if not date_pattern.match(d):
            raise HTTPException(
                status_code=400,
                detail=f"잘못된 날짜 형식: '{d}' (YYYYMMDD 필요)",
            )

    eximbank = request.app.state.eximbank_service
    if eximbank is None:
        raise HTTPException(
            status_code=503,
            detail="환율 서비스 미초기화: .env 파일에 EXIMBANK_API_KEY를 설정해주세요.",
        )
    try:
        results = await eximbank.get_rates_batch(body.dates, body.currencies)
        return {
            "success": True,
            "data": results,
            "count": len(results),
        }
    except Exception as e:
        logger.error(f"일괄 환율 조회 실패: {e}")
        raise HTTPException(
            status_code=502,
            detail=f"일괄 환율 조회 실패: {str(e)}",
        )

@router.get("/fx-cache/stats", include_in_schema=False)
async def get_cache_stats(request: Request):
    """환율 캐시 상태 조회 (디버그용)"""
    eximbank = request.app.state.eximbank_service
    if eximbank is None:
        raise HTTPException(
            status_code=503,
            detail="환율 서비스 미초기화: .env 파일에 EXIMBANK_API_KEY를 설정해주세요.",
        )
    return eximbank.get_cache_stats()


@router.get("/health")
async def health_check():
    """서버 상태 확인"""
    return {"status": "ok", "service": "IBKR Tax Calculator API v2"}
