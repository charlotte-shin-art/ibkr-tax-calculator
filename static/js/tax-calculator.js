/**
 * Tax Calculator v2 - 세금 계산 오케스트레이터 (다중 통화 지원)
 * ============================================================
 * 파싱된 거래 데이터 -> 환율 조회 -> FIFO 매칭 -> 세금 계산까지
 * 전체 파이프라인을 조율합니다.
 *
 * v2.1: 다중 통화 지원 (USD, EUR 등)
 *
 * 한국 해외주식 양도소득세 계산 규정:
 *  - 양도소득금액 = 양도가액(KRW) - 취득가액(KRW) - 필요경비(KRW)
 *  - 기본공제: 연간 250만원
 *  - 세율: 22% (양도소득세 20% + 지방소득세 2%)
 *
 * 의존성: Decimal.js, FIFOEngine, FXClient
 */

import { FIFOEngine } from './fifo-engine.js';
import { FXClient } from './fx-client.js';

/** 통화 기호 매핑 */
const CURRENCY_SYMBOLS = {
    USD: '$', EUR: '€', GBP: '£', JPY: '¥', CHF: 'CHF',
    HKD: 'HK$', CNY: '¥', AUD: 'A$', CAD: 'C$', SGD: 'S$',
};

export class TaxCalculator {
    constructor() {
        this.fxClient = new FXClient();
        this.fifoEngine = new FIFOEngine();
        this.lastResult = null;
    }

    /**
     * 전체 세금 계산 파이프라인을 실행합니다.
     *
     * @param {Array} trades - IBKRParser의 파싱 결과
     * @param {Object} options
     * @param {Function} options.onProgress - (step, detail) => void
     * @param {number} options.deductionKRW - 기본공제액 (기본값: 2,500,000)
     * @param {number} options.taxRate - 세율 (기본값: 0.22)
     * @param {number|null} options.taxYear - 과세연도 (null이면 전체)
     * @returns {Promise<TaxResult>}
     */
    async calculate(trades, options = {}) {
        const {
            onProgress = () => {},
            deductionKRW = 2500000,
            taxRate = 0.22,
            taxYear = null,
        } = options;

        const D = Decimal;

        // Step 1: 거래 날짜 및 통화 추출
        onProgress('dates', '거래 날짜 및 통화 추출 중...');
        const { dates: tradeDates, currencies: rawCurrencies } = FXClient.extractDatesAndCurrencies(trades);
        // 통화가 비었으면 USD 기본값 보장 (방어 로직)
        const currencies = rawCurrencies.length > 0 ? rawCurrencies : ['USD'];
        const isMultiCurrency = currencies.length > 1;
        onProgress('dates', `${tradeDates.length}개 거래일, ${currencies.join('/')} 통화 확인`);

        // Step 2: 환율 일괄 조회 (다중 통화 포함)
        const fxMsg = isMultiCurrency
            ? `환율 조회 시작... (${currencies.join(', ')} 각각 거래일별 매매기준율 적용)`
            : '환율 조회 시작...';
        onProgress('fx', fxMsg);
        const rawFxRates = await this.fxClient.getRatesBatch(
            tradeDates,
            (completed, total, msg) => {
                onProgress('fx', msg, { completed, total });
            },
            currencies,
        );

        // 다중 통화 결과를 통합 구조로 변환:
        // { dateYMD: { currency: rateData } }
        const fxRates = {};
        if (isMultiCurrency) {
            // 이미 { date: { USD: {...}, EUR: {...} } } 구조
            for (const [date, currencyRates] of Object.entries(rawFxRates)) {
                fxRates[date] = currencyRates;
            }
        } else {
            // 단일 통화: { date: rateData } -> { date: { USD: rateData } }
            const singleCurrency = currencies[0] || 'USD';
            for (const [date, rateData] of Object.entries(rawFxRates)) {
                fxRates[date] = { [singleCurrency]: rateData };
            }
        }

        // 환율 조회 실패 확인
        const failedDates = [];
        for (const [date, currencyRates] of Object.entries(fxRates)) {
            for (const [cur, data] of Object.entries(currencyRates)) {
                if (data && data.error) {
                    failedDates.push(`${date}/${cur}: ${data.error}`);
                }
            }
        }

        if (failedDates.length > 0) {
            onProgress('fx-warning', `${failedDates.length}개 날짜/통화 환율 조회 실패`);
        }

        // Step 3: FIFO 매칭 (과세연도 필터링 적용, 다중 통화 지원)
        onProgress('fifo', 'FIFO 선입선출 매칭 중...');
        const fifoResult = this.fifoEngine.process(trades, fxRates, { taxYear });
        onProgress('fifo', `${fifoResult.matchedLots.length}개 매칭 완료 (${taxYear || '전체'}년도)`);

        // Step 4: 종목별 요약
        onProgress('summary', '종목별 집계 중...');
        const tickerSummary = FIFOEngine.summarizeByTicker(fifoResult.matchedLots);

        // Step 5: 전체 합산
        let totalSellRevenueKRW = new D(0);
        let totalBuyCostKRW = new D(0);
        let totalExpenseKRW = new D(0);
        let totalGainKRW = new D(0);
        let totalFxImpactKRW = new D(0);
        let totalQuantity = new D(0);

        for (const s of Object.values(tickerSummary)) {
            totalSellRevenueKRW = totalSellRevenueKRW.plus(s.totalSellRevenueKRW);
            totalBuyCostKRW = totalBuyCostKRW.plus(s.totalBuyCostKRW);
            totalExpenseKRW = totalExpenseKRW.plus(s.totalExpenseKRW);
            totalGainKRW = totalGainKRW.plus(s.totalGainKRW);
            totalFxImpactKRW = totalFxImpactKRW.plus(s.totalFxImpactKRW);
            totalQuantity = totalQuantity.plus(s.totalQuantity);
        }

        // Step 6: 과세 계산
        const deduction = new D(deductionKRW);
        const rate = new D(taxRate);

        // 과세 대상 = 양도소득금액 - 기본공제 (음수면 0)
        const taxableIncome = D.max(totalGainKRW.minus(deduction), new D(0));
        const estimatedTax = taxableIncome.mul(rate);

        const result = {
            // 전체 합산
            totalSellRevenueKRW: totalSellRevenueKRW.toFixed(0),
            totalBuyCostKRW: totalBuyCostKRW.toFixed(0),
            totalExpenseKRW: totalExpenseKRW.toFixed(0),
            totalGainKRW: totalGainKRW.toFixed(0),
            totalFxImpactKRW: totalFxImpactKRW.toFixed(0),
            totalQuantity: totalQuantity.toString(),

            // 세금
            deductionKRW: deduction.toFixed(0),
            taxableIncomeKRW: taxableIncome.toFixed(0),
            estimatedTaxKRW: estimatedTax.toFixed(0),
            taxRate: rate.toString(),

            // 상세
            matchedLots: fifoResult.matchedLots,
            tickerSummary,
            remainingLots: fifoResult.remainingLots,
            fxRates,
            tradeDates,

            // FIFO 통계
            fifoStats: fifoResult.stats,

            // 메타
            taxYear,
            tradeCount: trades.length,
            matchedLotCount: fifoResult.matchedLots.length,
            tickerCount: Object.keys(tickerSummary).length,
            currencies,
            warnings: [
                ...fifoResult.warnings,
                ...(failedDates.length > 0 ? [`환율 조회 실패: ${failedDates.join(', ')}`] : []),
            ],

            // 원본
            _trades: trades,
        };

        this.lastResult = result;
        onProgress('done', '계산 완료!');
        return result;
    }

    /**
     * KRW 금액을 포맷팅합니다 (예: "1,234,567")
     */
    static formatKRW(amount) {
        const num = parseInt(amount, 10);
        if (isNaN(num)) return '0';
        return Math.abs(num).toLocaleString('ko-KR');
    }

    /**
     * USD 금액을 포맷팅합니다 (예: "$1,234.56") - 하위 호환
     */
    static formatUSD(amount) {
        const num = parseFloat(amount);
        if (isNaN(num)) return '$0.00';
        return '$' + num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    /**
     * 통화에 맞는 금액을 포맷팅합니다 (예: "$1,234.56", "€987.65")
     * @param {number|string} amount - 금액
     * @param {string} currency - 통화 코드 (기본값: 'USD')
     */
    static formatPrice(amount, currency = 'USD') {
        const num = parseFloat(amount);
        if (isNaN(num)) return `${CURRENCY_SYMBOLS[currency] || currency}0.00`;
        const symbol = CURRENCY_SYMBOLS[currency] || currency + ' ';
        return symbol + num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    /**
     * 통화 기호를 반환합니다.
     * @param {string} currency - 통화 코드
     * @returns {string} 통화 기호
     */
    static getCurrencySymbol(currency) {
        return CURRENCY_SYMBOLS[currency] || currency;
    }
}

