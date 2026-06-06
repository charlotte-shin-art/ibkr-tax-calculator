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

    - 매매기준율(deal_bas_r) 기준으로 다중 통화(USD, EUR 등) 환율을 반환.
    - 공휴일/주말 fallback: 환율 데이터가 없으면 직전 영업일까지 역추적 (최대 7일).
    - 인메모리 캐시로 동일 날짜 재요청 방지.
    - 한 번의 API 호출로 모든 통화 환율을 캐시하여 추가 호출 없이 다중 통화 지원.
    """

    def __init__(self, api_key: str):
        if not api_key or api_key == "your_api_key_here":
            raise EximbankAPIError(
                "유효한 한국수출입은행 API 인증키가 필요합니다. "
                ".env 파일의 EXIMBANK_API_KEY를 설정해주세요."
            )
        self.api_key = api_key
        # 다중 통화 캐시: {date_str: {currency_code: {rate, rate_decimal, currency}}}
        self._multi_cache: dict[str, dict[str, dict]] = {}
        self._client = httpx.AsyncClient(timeout=15.0)

    async def close(self):
        """HTTP 클라이언트 종료"""
        await self._client.aclose()

    async def get_usd_krw_rate(self, date_str: str) -> dict:
        """특정 날짜의 USD/KRW 매매기준율 조회 (하위 호환).

        Args:
            date_str: 조회 날짜 (YYYYMMDD 형식)

        Returns:
            {
                "rate": "1,234.5",
                "rate_decimal": "1234.5",
                "date": "20250118",
                "actual_date": "20250117",
                "currency": "USD"
            }
        """
        return await self.get_rate_for_currency(date_str, "USD")

    async def get_rate_for_currency(self, date_str: str, currency: str = "USD") -> dict:
        """특정 날짜의 지정 통화 매매기준율 조회.

        Args:
            date_str: 조회 날짜 (YYYYMMDD 형식)
            currency: 통화 코드 (USD, EUR, JPY 등)

        Returns:
            {
                "rate": "1,234.5",
                "rate_decimal": "1234.5",
                "date": "20250118",
                "actual_date": "20250117",
                "currency": "USD"
            }

        Raises:
            EximbankAPIError: API 호출 실패 또는 환율 데이터 없음
        """
        currency = currency.upper()

        # 다중 통화 캐시 확인
        if date_str in self._multi_cache and currency in self._multi_cache[date_str]:
            logger.info(f"캐시 히트: {date_str}/{currency}")
            return self._multi_cache[date_str][currency]

        # 공휴일/주말 fallback: 최대 7일 역추적
        target_date = datetime.strptime(date_str, "%Y%m%d")
        for offset in range(8):  # 0~7일 전까지 시도
            check_date = target_date - timedelta(days=offset)
            check_date_str = check_date.strftime("%Y%m%d")

            # 이미 캐시에 있으면 재사용
            if check_date_str in self._multi_cache and offset > 0:
                if currency in self._multi_cache[check_date_str]:
                    result = {
                        **self._multi_cache[check_date_str][currency],
                        "date": date_str,
                    }
                    # 원래 날짜에도 캐시
                    if date_str not in self._multi_cache:
                        self._multi_cache[date_str] = {}
                    self._multi_cache[date_str][currency] = result
                    logger.info(f"Fallback 캐시 히트: {date_str}/{currency} -> {check_date_str}")
                    return result

            all_rates = await self._fetch_all_rates_from_api(check_date_str)
            if all_rates is not None:
                # 모든 통화를 캐시에 저장
                if check_date_str not in self._multi_cache:
                    self._multi_cache[check_date_str] = {}
                if date_str not in self._multi_cache:
                    self._multi_cache[date_str] = {}

                for cur_code, rate_data in all_rates.items():
                    entry = {
                        **rate_data,
                        "date": date_str,
                        "actual_date": check_date_str,
                    }
                    self._multi_cache[check_date_str][cur_code] = entry
                    self._multi_cache[date_str][cur_code] = entry

                if offset > 0:
                    logger.info(
                        f"Fallback 적용: {date_str} -> {check_date_str} (영업일 -{offset}일)"
                    )

                if currency in all_rates:
                    return self._multi_cache[date_str][currency]
                else:
                    # 요청한 통화가 이 날짜의 응답에 없음
                    raise EximbankAPIError(
                        f"{date_str} 기준 {currency} 환율 데이터가 수출입은행 응답에 포함되어 있지 않습니다."
                    )

        raise EximbankAPIError(
            f"{date_str} 기준 7일 이내에 {currency}/KRW 환율 데이터를 찾을 수 없습니다."
        )

    async def get_rates_batch(self, date_list: list[str], currencies: list[str] | None = None) -> dict[str, dict]:
        """여러 날짜의 환율을 일괄 조회 (다중 통화 지원).

        Args:
            date_list: 날짜 목록 (YYYYMMDD 형식)
            currencies: 필요한 통화 코드 목록 (기본값: ["USD"])

        Returns:
            currencies가 ["USD"]만이면 (하위 호환):
                {date_str: {rate, rate_decimal, ...}, ...}
            currencies가 여러 개이면:
                {date_str: {USD: {rate, ...}, EUR: {rate, ...}}, ...}
        """
        if currencies is None:
            currencies = ["USD"]
        currencies = [c.upper() for c in currencies]
        single_currency = len(currencies) == 1

        results = {}
        for date_str in date_list:
            if single_currency:
                # 하위 호환: 단일 통화일 때 기존 구조 유지
                try:
                    results[date_str] = await self.get_rate_for_currency(date_str, currencies[0])
                except EximbankAPIError as e:
                    results[date_str] = {"error": str(e), "date": date_str}
            else:
                # 다중 통화: 통화별 결과 반환
                currency_results = {}
                for currency in currencies:
                    try:
                        currency_results[currency] = await self.get_rate_for_currency(date_str, currency)
                    except EximbankAPIError as e:
                        currency_results[currency] = {"error": str(e), "date": date_str, "currency": currency}
                results[date_str] = currency_results
        return results

    async def _fetch_all_rates_from_api(self, date_str: str) -> Optional[dict[str, dict]]:
        """수출입은행 API에서 모든 통화의 환율 데이터를 조회 (내부용).

        Returns:
            {currency_code: {rate, rate_decimal, currency}, ...} 또는 None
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

        # 모든 통화의 환율을 수집
        all_rates = {}
        for item in data:
            cur_unit = item.get("cur_unit", "")
            if not cur_unit:
                continue
            deal_bas_r = item.get("deal_bas_r", "")
            if not deal_bas_r:
                continue

            # 쉼표 제거 후 유효성 검증
            rate_clean = deal_bas_r.replace(",", "")
            try:
                Decimal(rate_clean)
            except InvalidOperation:
                logger.warning(f"환율 파싱 실패: '{deal_bas_r}' ({date_str}/{cur_unit})")
                continue

            # JPY(100), IDR(100) 등 100단위 통화는 cur_unit에 "(100)" 포함
            # 예: "JPY(100)" -> 100엔당 환율이므로 1엔당으로 변환 필요
            base_currency = cur_unit.split("(")[0].strip()
            unit_multiplier = 1
            if "100" in cur_unit:
                unit_multiplier = 100

            actual_rate = str(Decimal(rate_clean) / unit_multiplier) if unit_multiplier > 1 else rate_clean

            all_rates[base_currency] = {
                "rate": deal_bas_r,
                "rate_decimal": actual_rate,
                "currency": base_currency,
            }

        if not all_rates:
            logger.debug(f"환율 데이터 없음: {date_str}")
            return None

        return all_rates

    def get_cache_stats(self) -> dict:
        """캐시 통계 반환"""
        multi_count = sum(len(v) for v in self._multi_cache.values())
        return {
            "cached_dates": len(self._multi_cache),
            "cached_entries": multi_count,
            "dates": sorted(self._multi_cache.keys()),
        }
