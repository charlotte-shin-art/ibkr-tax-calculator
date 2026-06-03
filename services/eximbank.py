# -*- coding: utf-8-sig -*-
"""한국수출입은행 Open API 클라이언트 - 매매기준율 조회 서비스"""

import httpx
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Optional
import logging

logger = logging.getLogger(__name__)

EXIMBANK_API_URL = "https://oapi.koreaexim.go.kr/site/program/financial/exchangeJSON"


class EximbankAPIError(Exception):
    """한국수출입은행 API 관련 에러"""
    pass


class EximbankService:
    """한국수출입은행 Open API를 통한 환율 조회 서비스.

    - 매매기준율(deal_bas_r) 기준으로 USD/KRW 환율을 반환.
    - 공휴일/주말 fallback: 환율 데이터가 없으면 직전 영업일까지 역추적 (최대 7일).
    - 인메모리 캐시로 동일 날짜 재요청 방지.
    """

    def __init__(self, api_key: str):
        if not api_key or api_key == "your_api_key_here":
            raise EximbankAPIError(
                "유효한 한국수출입은행 API 인증키가 필요합니다. "
                ".env 파일의 EXIMBANK_API_KEY를 설정해주세요."
            )
        self.api_key = api_key
        self._cache: dict[str, dict] = {}  # {date_str: {rate, actual_date}}
        self._client = httpx.AsyncClient(timeout=15.0)

    async def close(self):
        """HTTP 클라이언트 종료"""
        await self._client.aclose()

    async def get_usd_krw_rate(self, date_str: str) -> dict:
        """특정 날짜의 USD/KRW 매매기준율 조회.

        Args:
            date_str: 조회 날짜 (YYYYMMDD 형식)

        Returns:
            {
                "rate": "1,234.5",       # 매매기준율 (쉼표 포함 원본)
                "rate_decimal": "1234.5", # Decimal 변환용 문자열
                "date": "20250118",       # 요청 날짜
                "actual_date": "20250117",# 실제 환율 날짜 (fallback 시 다를 수 있음)
                "currency": "USD"
            }

        Raises:
            EximbankAPIError: API 호출 실패 또는 환율 데이터 없음
        """
        # 캐시 확인
        if date_str in self._cache:
            logger.info(f"캐시 히트: {date_str}")
            return self._cache[date_str]

        # 공휴일/주말 fallback: 최대 7일 역추적
        target_date = datetime.strptime(date_str, "%Y%m%d")
        for offset in range(8):  # 0~7일 전까지 시도
            check_date = target_date - timedelta(days=offset)
            check_date_str = check_date.strftime("%Y%m%d")

            # 이미 캐시에 있으면 재사용
            if check_date_str in self._cache and offset > 0:
                result = {
                    **self._cache[check_date_str],
                    "date": date_str,  # 원래 요청 날짜 유지
                }
                self._cache[date_str] = result
                logger.info(f"Fallback 캐시 히트: {date_str} -> {check_date_str}")
                return result

            rate_data = await self._fetch_rate_from_api(check_date_str)
            if rate_data is not None:
                result = {
                    **rate_data,
                    "date": date_str,
                    "actual_date": check_date_str,
                }
                # 양쪽 날짜 모두 캐시
                self._cache[date_str] = result
                self._cache[check_date_str] = result
                if offset > 0:
                    logger.info(
                        f"Fallback 적용: {date_str} -> {check_date_str} (영업일 -{offset}일)"
                    )
                return result

        raise EximbankAPIError(
            f"{date_str} 기준 7일 이내에 USD/KRW 환율 데이터를 찾을 수 없습니다."
        )

    async def get_rates_batch(self, date_list: list[str]) -> dict[str, dict]:
        """여러 날짜의 환율을 일괄 조회.

        Args:
            date_list: 날짜 목록 (YYYYMMDD 형식)

        Returns:
            {date_str: rate_data, ...}
        """
        results = {}
        for date_str in date_list:
            try:
                results[date_str] = await self.get_usd_krw_rate(date_str)
            except EximbankAPIError as e:
                results[date_str] = {"error": str(e), "date": date_str}
        return results

    async def _fetch_rate_from_api(self, date_str: str) -> Optional[dict]:
        """수출입은행 API에서 환율 데이터 직접 조회 (내부용).

        Returns:
            USD 환율 데이터 dict 또는 None (데이터 없음)
        """
        params = {
            "authkey": self.api_key,
            "searchdate": date_str,
            "data": "AP01",
        }

        try:
            response = await self._client.get(EXIMBANK_API_URL, params=params)
            response.raise_for_status()
        except httpx.HTTPStatusError as e:
            logger.error(f"API HTTP 오류 ({date_str}): {e.response.status_code}")
            raise EximbankAPIError(
                f"수출입은행 API HTTP 오류: {e.response.status_code}"
            )
        except httpx.RequestError as e:
            logger.error(f"API 요청 오류 ({date_str}): {e}")
            raise EximbankAPIError(f"수출입은행 API 연결 오류: {e}")

        data = response.json()

        # 빈 응답 (공휴일/주말 등)
        if not data or (isinstance(data, list) and len(data) == 0):
            logger.debug(f"빈 응답: {date_str} (공휴일/주말 가능)")
            return None

        # 응답이 dict인 경우 에러 코드 확인
        if isinstance(data, dict):
            result_code = data.get("result")
            if result_code is not None and str(result_code) != "1":
                # 수출입은행 API 에러 코드별 메시지
                error_messages = {
                    "2": "인증키 오류: EXIMBANK_API_KEY가 유효하지 않습니다. 수출입은행 포털에서 인증키를 확인해주세요.",
                    "3": "데이터 없음: 해당 날짜의 환율 데이터가 존재하지 않습니다.",
                    "4": "일일 요청 한도 초과: 수출입은행 API 일일 호출 횟수(1,000회)를 초과했습니다. 내일 다시 시도해주세요.",
                }
                error_msg = error_messages.get(
                    str(result_code),
                    f"알 수 없는 오류 (코드: {result_code})"
                )
                logger.error(f"API 에러 코드: {result_code} ({date_str}) - {error_msg}")
                raise EximbankAPIError(
                    f"수출입은행 API 오류: {error_msg}"
                )
            return None

        # USD 환율 찾기
        for item in data:
            cur_unit = item.get("cur_unit", "")
            if cur_unit == "USD":
                deal_bas_r = item.get("deal_bas_r", "")
                if not deal_bas_r:
                    logger.warning(f"deal_bas_r 비어있음: {date_str}")
                    return None

                # 쉼표 제거 후 유효성 검증
                rate_clean = deal_bas_r.replace(",", "")
                try:
                    Decimal(rate_clean)  # 변환 가능한지 검증만
                except InvalidOperation:
                    logger.error(f"환율 파싱 실패: '{deal_bas_r}' ({date_str})")
                    raise EximbankAPIError(
                        f"환율 데이터 파싱 실패: '{deal_bas_r}'"
                    )

                return {
                    "rate": deal_bas_r,
                    "rate_decimal": rate_clean,
                    "currency": "USD",
                }

        logger.debug(f"USD 데이터 없음: {date_str}")
        return None

    def get_cache_stats(self) -> dict:
        """캐시 통계 반환"""
        return {
            "cached_dates": len(self._cache),
            "dates": sorted(self._cache.keys()),
        }
