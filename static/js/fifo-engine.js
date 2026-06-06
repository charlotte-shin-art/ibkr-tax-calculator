/**
 * FIFO (First-In, First-Out) 선입선출 매칭 엔진 v2.1
 * ==================================================
 * 한국 세법에 따라 먼저 매수한 주식부터 순차적으로 매도한 것으로 간주하여
 * 양도차익을 계산합니다.
 *
 * v2.1 개선사항:
 *  - 다중 통화 지원: 거래 통화(USD, EUR 등)별로 올바른 환율 적용
 *  - 과세연도(taxYear) 필터링: 매수는 전체 연도 처리, 매도는 해당 연도만
 *  - 이전 연도 매수분이 자연스럽게 FIFO 큐에서 매칭됨
 *
 * 핵심 규칙:
 *  - 종목별로 독립된 Buy Lot Queue 유지
 *  - Sell 시 가장 오래된 Buy Lot부터 매칭
 *  - 한 Sell이 여러 Buy Lot에 걸쳐 매칭 가능 (부분 매칭)
 *  - 모든 수치는 Decimal.js로 처리 (금융 정밀도)
 *
 * fxRates 구조: { dateYMD: { currency: { rate_decimal: "1234.5", ... } } }
 *
 * 의존성: decimal.js (전역 Decimal 객체)
 */

export class FIFOEngine {
    constructor() {
        /** @type {Map<string, Array<BuyLot>>} 종목별 매수 잔고 큐 */
        this.buyQueues = new Map();
        /** @type {Array<MatchedLot>} 매칭 완료된 Lot 목록 */
        this.matchedLots = [];
        /** @type {Array<string>} 경고 메시지 */
        this.warnings = [];
    }

    /**
     * 거래 데이터 배열을 시간순으로 정렬 후 FIFO 매칭을 수행합니다.
     *
     * @param {Array} trades - IBKRParser의 파싱 결과 배열
     * @param {Object} fxRates - { dateYMD: { currency: { rate_decimal: "1234.5", ... } } }
     * @param {Object} options - { taxYear: 2026 } (optional)
     * @returns {{ matchedLots: Array, remainingLots: Object, warnings: string[], stats: Object }}
     */
    process(trades, fxRates, options = {}) {
        const { taxYear = null } = options;

        this.buyQueues.clear();
        this.matchedLots = [];
        this.warnings = [];

        // 날짜순 정렬 (안정 정렬)
        const sorted = [...trades].sort((a, b) => {
            if (a.date !== b.date) return a.date.localeCompare(b.date);
            // 같은 날이면 BUY를 먼저 처리
            if (a.action === 'BUY' && b.action === 'SELL') return -1;
            if (a.action === 'SELL' && b.action === 'BUY') return 1;
            return 0;
        });

        // 통계
        let totalBuys = 0;
        let totalSells = 0;
        let filteredSells = 0;

        for (const trade of sorted) {
            if (trade.action === 'BUY') {
                this._processBuy(trade, fxRates);
                totalBuys++;
            } else if (trade.action === 'SELL') {
                totalSells++;
                // 과세연도 필터: 매도 건만 필터링 (매수는 전체 처리)
                if (taxYear) {
                    const sellYear = parseInt(trade.date.substring(0, 4), 10);
                    if (sellYear !== taxYear) {
                        // 해당 연도가 아닌 매도 -> FIFO 큐에서 수량만 차감하되 matchedLots에 포함하지 않음
                        this._processSellForDequeue(trade, fxRates);
                        continue;
                    }
                }
                this._processSell(trade, fxRates);
                filteredSells++;
            }
        }

        // 미매도 잔고 집계
        const remainingLots = {};
        for (const [ticker, queue] of this.buyQueues) {
            const remaining = queue.filter(lot => lot.remainingQty.gt(0));
            if (remaining.length > 0) {
                remainingLots[ticker] = remaining.map(lot => ({
                    buyDate: lot.date,
                    quantity: lot.remainingQty.toString(),
                    priceUSD: lot.price.toString(),
                    commissionUSD: lot.unitCommission.toString(),
                    fxRate: lot.fxRate.toString(),
                    costKRW: lot.remainingQty.mul(lot.price.plus(lot.unitCommission)).mul(lot.fxRate).toFixed(0),
                    currency: lot.currency || 'USD',
                }));
            }
        }

        return {
            matchedLots: this.matchedLots,
            remainingLots,
            warnings: this.warnings,
            stats: {
                totalBuys,
                totalSells,
                filteredSells,
                taxYear,
            },
        };
    }

    /**
     * 매수 거래 처리: Buy Lot Queue에 추가
     */
    _processBuy(trade, fxRates) {
        const D = Decimal;
        const ticker = trade.ticker;
        const currency = (trade.currency || 'USD').toUpperCase();

        if (!this.buyQueues.has(ticker)) {
            this.buyQueues.set(ticker, []);
        }

        const quantity = new D(trade.quantity);
        const price = new D(trade.price);
        const totalCommission = new D(trade.commission);
        const unitCommission = quantity.gt(0) ? totalCommission.div(quantity) : new D(0);

        // 환율 조회 (다중 통화: fxRates[date][currency])
        const fxRate = this._getFxRate(fxRates, trade.dateYMD, currency, ticker, trade.date, '매수');

        this.buyQueues.get(ticker).push({
            date: trade.date,
            dateYMD: trade.dateYMD,
            originalQty: quantity,
            remainingQty: quantity,
            price,
            unitCommission,
            totalCommission,
            fxRate,
            currency,
            _lineNumber: trade._lineNumber,
        });
    }

    /**
     * 매도 거래 처리 (과세연도 외): FIFO 큐에서 수량만 차감 (matchedLots에 추가하지 않음)
     * 이전 연도의 매도는 FIFO 큐를 업데이트해야 하지만 결과에는 포함하지 않습니다.
     */
    _processSellForDequeue(trade, fxRates) {
        const D = Decimal;
        const ticker = trade.ticker;

        const queue = this.buyQueues.get(ticker);
        if (!queue || queue.length === 0) {
            this.warnings.push(
                `[${ticker}] ${trade.date}: 매수 이력 없이 매도 발생 (과세연도 외). ` +
                `이 종목의 매수 거래가 파일에 포함되어 있는지 확인해주세요.`
            );
            return;
        }

        let sellQtyRemaining = new D(trade.quantity);

        while (sellQtyRemaining.gt(0)) {
            const lotIdx = queue.findIndex(lot => lot.remainingQty.gt(0));
            if (lotIdx === -1) {
                this.warnings.push(
                    `[${ticker}] ${trade.date}: 매수 잔고 부족 (과세연도 외, 부족: ${sellQtyRemaining.toString()}주).`
                );
                break;
            }

            const buyLot = queue[lotIdx];
            const matchQty = D.min(sellQtyRemaining, buyLot.remainingQty);

            buyLot.remainingQty = buyLot.remainingQty.minus(matchQty);
            sellQtyRemaining = sellQtyRemaining.minus(matchQty);
        }
    }

    /**
     * 매도 거래 처리: FIFO 순서로 Buy Lot과 매칭
     */
    _processSell(trade, fxRates) {
        const D = Decimal;
        const ticker = trade.ticker;
        const currency = (trade.currency || 'USD').toUpperCase();

        const queue = this.buyQueues.get(ticker);
        if (!queue || queue.length === 0) {
            this.warnings.push(
                `[${ticker}] ${trade.date}: 매수 이력 없이 매도 발생. ` +
                `이 종목의 매수 거래가 파일에 포함되어 있는지 확인해주세요.`
            );
            return;
        }

        let sellQtyRemaining = new D(trade.quantity);
        const sellPrice = new D(trade.price);
        const sellTotalCommission = new D(trade.commission);
        const sellUnitCommission = sellQtyRemaining.gt(0)
            ? sellTotalCommission.div(new D(trade.quantity))
            : new D(0);

        // 매도일 환율 (다중 통화 지원)
        const sellFxRate = this._getFxRate(fxRates, trade.dateYMD, currency, ticker, trade.date, '매도');

        // FIFO 매칭: 가장 오래된 Buy Lot부터
        while (sellQtyRemaining.gt(0)) {
            // 잔고가 남은 가장 오래된 Lot 찾기
            const lotIdx = queue.findIndex(lot => lot.remainingQty.gt(0));
            if (lotIdx === -1) {
                this.warnings.push(
                    `[${ticker}] ${trade.date}: 매수 잔고 부족 (부족 수량: ${sellQtyRemaining.toString()}주). ` +
                    `이전 기간의 매수 거래가 누락되었을 수 있습니다.`
                );
                break;
            }

            const buyLot = queue[lotIdx];
            const matchQty = D.min(sellQtyRemaining, buyLot.remainingQty);

            // 통화 불일치 경고: 매수 Lot의 통화와 매도 통화가 다른 경우
            if (buyLot.currency && buyLot.currency !== currency) {
                this.warnings.push(
                    `⚠️ [통화 불일치] ${ticker}: 매수(${buyLot.date})는 ${buyLot.currency}, ` +
                    `매도(${trade.date})는 ${currency}로 거래되었습니다. ` +
                    `각각의 통화별 환율이 적용되었으나, 원본 데이터를 확인해주세요.`
                );
            }

            // ===== 한국 세법 계산 공식 (소득세법 제97조) =====
            // 양도가액 (KRW) = 주당매도가 * 수량 * 매도일환율 (순수 매도대금)
            // → 매도 통화(currency)의 환율을 사용
            const sellRevenueKRW = matchQty
                .mul(sellPrice)
                .mul(sellFxRate);

            // 취득가액 (KRW) = 주당매수가 * 수량 * 매수일환율 (순수 매수대금)
            // → 매수 통화(buyLot.currency)의 환율을 사용
            const buyCostKRW = matchQty
                .mul(buyLot.price)
                .mul(buyLot.fxRate);

            // 필요경비 (KRW) = 매수수수료(KRW) + 매도수수료(KRW) (별도 항목)
            // → 각각 해당 통화의 환율 적용
            const buyCommKRW = buyLot.unitCommission.mul(matchQty).mul(buyLot.fxRate);
            const sellCommKRW = sellUnitCommission.mul(matchQty).mul(sellFxRate);
            const expenseKRW = buyCommKRW.plus(sellCommKRW);

            // 양도소득금액 = 양도가액 - 취득가액 - 필요경비
            const gainKRW = sellRevenueKRW.minus(buyCostKRW).minus(expenseKRW);

            // 순수 거래통화 손익 (환율 제외, 비교용)
            const pureForeignGain = matchQty.mul(
                sellPrice.minus(sellUnitCommission)
                    .minus(buyLot.price.plus(buyLot.unitCommission))
            );

            // 환율 영향분
            const fxImpactKRW = gainKRW.minus(pureForeignGain.mul(sellFxRate));

            this.matchedLots.push({
                ticker,
                matchQty: matchQty.toString(),
                currency: currency,
                // 매도 정보 (필드명은 하위 호환을 위해 USD 유지, 실제로는 거래 통화)
                sellDate: trade.date,
                sellDateYMD: trade.dateYMD,
                sellPriceUSD: sellPrice.toString(),
                sellCommissionUSD: sellUnitCommission.mul(matchQty).toString(),
                sellFxRate: sellFxRate.toString(),
                sellRevenueKRW: sellRevenueKRW.toFixed(0),
                // 매수 정보
                buyDate: buyLot.date,
                buyDateYMD: buyLot.dateYMD,
                buyPriceUSD: buyLot.price.toString(),
                buyCommissionUSD: buyLot.unitCommission.mul(matchQty).toString(),
                buyFxRate: buyLot.fxRate.toString(),
                buyCostKRW: buyCostKRW.toFixed(0),
                // 필요경비
                expenseKRW: expenseKRW.toFixed(0),
                // 손익
                gainKRW: gainKRW.toFixed(0),
                pureUSDGain: pureForeignGain.toString(),
                fxImpactKRW: fxImpactKRW.toFixed(0),
            });

            // 잔고 차감
            buyLot.remainingQty = buyLot.remainingQty.minus(matchQty);
            sellQtyRemaining = sellQtyRemaining.minus(matchQty);
        }
    }

    /**
     * 다중 통화 fxRates 구조에서 올바른 환율을 추출합니다.
     * @param {Object} fxRates - { dateYMD: { currency: { rate_decimal: "1234.5" } } }
     * @param {string} dateYMD - YYYYMMDD
     * @param {string} currency - 통화 코드
     * @param {string} ticker - 종목 (경고 메시지용)
     * @param {string} date - ISO 날짜 (경고 메시지용)
     * @param {string} type - '매수' 또는 '매도' (경고 메시지용)
     * @returns {Decimal} 환율
     */
    _getFxRate(fxRates, dateYMD, currency, ticker, date, type) {
        const D = Decimal;
        const dateData = fxRates[dateYMD];
        if (!dateData) {
            this.warnings.push(
                `⚠️ [환율 누락] ${ticker} ${type}일 ${date}의 환율 데이터를 찾을 수 없습니다. ` +
                `해당 거래의 금액이 0원으로 계산되어 최종 세액이 부정확할 수 있습니다.`
            );
            return new D(0);
        }

        // 다중 통화 구조: { currency: { rate_decimal: ... } }
        const currencyData = dateData[currency];
        if (currencyData && currencyData.rate_decimal) {
            return new D(currencyData.rate_decimal);
        }

        // 단일 통화 폴백 (하위 호환): { rate_decimal: ... }
        if (dateData.rate_decimal) {
            return new D(dateData.rate_decimal);
        }

        this.warnings.push(
            `⚠️ [환율 누락] ${ticker} ${type}일 ${date}의 ${currency} 환율을 찾을 수 없습니다. ` +
            `해당 거래의 금액이 0원으로 계산됩니다.`
        );
        return new D(0);
    }

    /**
     * 종목별 양도소득 요약을 반환합니다.
     * @param {Array} matchedLots - process()의 결과
     * @returns {Object} { ticker: { totalGainKRW, totalSellKRW, totalBuyKRW, ... } }
     */
    static summarizeByTicker(matchedLots) {
        const D = Decimal;
        const summary = {};

        for (const lot of matchedLots) {
            if (!summary[lot.ticker]) {
                summary[lot.ticker] = {
                    ticker: lot.ticker,
                    totalSellRevenueKRW: new D(0),
                    totalBuyCostKRW: new D(0),
                    totalExpenseKRW: new D(0),
                    totalGainKRW: new D(0),
                    totalFxImpactKRW: new D(0),
                    totalQuantity: new D(0),
                    lotCount: 0,
                };
            }

            const s = summary[lot.ticker];
            s.totalSellRevenueKRW = s.totalSellRevenueKRW.plus(lot.sellRevenueKRW);
            s.totalBuyCostKRW = s.totalBuyCostKRW.plus(lot.buyCostKRW);
            s.totalExpenseKRW = s.totalExpenseKRW.plus(lot.expenseKRW);
            s.totalGainKRW = s.totalGainKRW.plus(lot.gainKRW);
            s.totalFxImpactKRW = s.totalFxImpactKRW.plus(lot.fxImpactKRW);
            s.totalQuantity = s.totalQuantity.plus(lot.matchQty);
            s.lotCount++;
        }

        // Decimal을 문자열로 변환
        for (const ticker of Object.keys(summary)) {
            const s = summary[ticker];
            s.totalSellRevenueKRW = s.totalSellRevenueKRW.toFixed(0);
            s.totalBuyCostKRW = s.totalBuyCostKRW.toFixed(0);
            s.totalExpenseKRW = s.totalExpenseKRW.toFixed(0);
            s.totalGainKRW = s.totalGainKRW.toFixed(0);
            s.totalFxImpactKRW = s.totalFxImpactKRW.toFixed(0);
            s.totalQuantity = s.totalQuantity.toString();
        }

        return summary;
    }
}
