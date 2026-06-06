/**
 * FX Rate Client v2 - 다중 통화 지원
 * ==================================
 * 백엔드 /api/fx-rate 프록시를 통해 한국수출입은행 매매기준율을 조회합니다.
 *
 * 기능:
 *  - 단일/다중 통화 환율 조회 (USD, EUR, GBP 등)
 *  - 배치 환율 조회 (여러 날짜를 한 번에)
 *  - 로컬 캐시 (sessionStorage)
 *  - 프로그레스 콜백
 */

export class FXClient {
    constructor(baseUrl = '') {
        this.baseUrl = baseUrl;
        this._sessionCache = {};
        this._loadFromSessionStorage();
    }

    /**
     * 단일 날짜의 환율을 조회합니다.
     * @param {string} dateYMD - YYYYMMDD 형식
     * @param {string} currency - 통화 코드 (기본값: 'USD')
     * @returns {Promise<Object>} { rate_decimal, rate, date, actual_date, currency }
     */
    async getRate(dateYMD, currency = 'USD') {
        const cacheKey = `${dateYMD}_${currency}`;

        // 캐시 확인
        if (this._sessionCache[cacheKey]) {
            return this._sessionCache[cacheKey];
        }

        const response = await fetch(
            `${this.baseUrl}/api/fx-rate?date=${dateYMD}&currency=${currency}`
        );
        if (!response.ok) {
            const error = await response.json().catch(() => ({}));
            throw new Error(error.detail || `환율 조회 실패 (${response.status})`);
        }

        const result = await response.json();
        if (result.success && result.data) {
            this._sessionCache[cacheKey] = result.data;
            this._saveToSessionStorage();
            return result.data;
        }

        throw new Error(`환율 데이터 없음: ${dateYMD}/${currency}`);
    }

    /**
     * 여러 날짜의 환율을 일괄 조회합니다 (다중 통화 지원).
     * @param {string[]} dateList - YYYYMMDD 형식 날짜 배열
     * @param {Function} onProgress - (completed, total, msg) => void
     * @param {string[]} currencies - 필요한 통화 코드 배열 (기본값: ['USD'])
     * @returns {Promise<Object>}
     *   단일 통화(기본): { dateYMD: rateData, ... }
     *   다중 통화: { dateYMD: { USD: rateData, EUR: rateData }, ... }
     */
    async getRatesBatch(dateList, onProgress = null, currencies = null) {
        if (!currencies) currencies = ['USD'];
        const uniqueCurrencies = [...new Set(currencies.map(c => c.toUpperCase()))];
        const isMultiCurrency = uniqueCurrencies.length > 1;

        // 중복 제거
        const uniqueDates = [...new Set(dateList)];

        // 캐시에서 이미 있는 것 분리
        const cached = {};
        const needed = [];

        for (const d of uniqueDates) {
            if (isMultiCurrency) {
                // 다중 통화: 모든 통화가 캐시에 있는지 확인
                const currencyResults = {};
                let allCached = true;
                for (const cur of uniqueCurrencies) {
                    const cacheKey = `${d}_${cur}`;
                    if (this._sessionCache[cacheKey]) {
                        currencyResults[cur] = this._sessionCache[cacheKey];
                    } else {
                        allCached = false;
                    }
                }
                if (allCached) {
                    cached[d] = currencyResults;
                } else {
                    needed.push(d);
                }
            } else {
                // 단일 통화
                const cacheKey = `${d}_${uniqueCurrencies[0]}`;
                if (this._sessionCache[cacheKey]) {
                    cached[d] = this._sessionCache[cacheKey];
                } else {
                    needed.push(d);
                }
            }
        }

        const totalCached = Object.keys(cached).length;

        if (onProgress) {
            onProgress(totalCached, uniqueDates.length, '캐시 확인 완료');
        }

        // 캐시에 없는 날짜만 서버에 요청
        if (needed.length > 0) {
            const batchSize = 50;
            let completed = totalCached;

            for (let i = 0; i < needed.length; i += batchSize) {
                const batch = needed.slice(i, i + batchSize);

                try {
                    const requestBody = { dates: batch };
                    if (isMultiCurrency) {
                        requestBody.currencies = uniqueCurrencies;
                    }

                    const response = await fetch(`${this.baseUrl}/api/fx-rates/batch`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(requestBody),
                    });

                    if (!response.ok) {
                        const error = await response.json().catch(() => ({}));
                        throw new Error(error.detail || `배치 환율 조회 실패 (${response.status})`);
                    }

                    const result = await response.json();
                    if (result.success && result.data) {
                        for (const [date, rateData] of Object.entries(result.data)) {
                            if (isMultiCurrency) {
                                // 다중 통화 응답: {date: {USD: {...}, EUR: {...}}}
                                const currencyResults = {};
                                for (const [cur, curData] of Object.entries(rateData)) {
                                    if (!curData.error) {
                                        const cacheKey = `${date}_${cur}`;
                                        this._sessionCache[cacheKey] = curData;
                                        currencyResults[cur] = curData;
                                    }
                                }
                                cached[date] = currencyResults;
                            } else {
                                // 단일 통화 응답 (하위 호환)
                                if (!rateData.error) {
                                    const cacheKey = `${date}_${uniqueCurrencies[0]}`;
                                    this._sessionCache[cacheKey] = rateData;
                                    cached[date] = rateData;
                                }
                            }
                        }
                    }

                    completed += batch.length;
                    if (onProgress) {
                        onProgress(completed, uniqueDates.length, `환율 조회 중... (${completed}/${uniqueDates.length})`);
                    }
                } catch (error) {
                    console.error(`배치 조회 오류 (${i}~${i + batchSize}):`, error);
                    // 개별 호출로 폴백
                    for (const date of batch) {
                        for (const cur of uniqueCurrencies) {
                            try {
                                const rate = await this.getRate(date, cur);
                                if (isMultiCurrency) {
                                    if (!cached[date]) cached[date] = {};
                                    cached[date][cur] = rate;
                                } else {
                                    cached[date] = rate;
                                }
                            } catch (e) {
                                console.warn(`개별 환율 조회 실패: ${date}/${cur}`, e);
                                if (isMultiCurrency) {
                                    if (!cached[date]) cached[date] = {};
                                    cached[date][cur] = { error: e.message, date, currency: cur };
                                } else {
                                    cached[date] = { error: e.message, date };
                                }
                            }
                        }
                        completed++;
                        if (onProgress) {
                            onProgress(completed, uniqueDates.length, `환율 조회 중... (${completed}/${uniqueDates.length})`);
                        }
                    }
                }
            }

            this._saveToSessionStorage();
        }

        if (onProgress) {
            onProgress(uniqueDates.length, uniqueDates.length, '환율 조회 완료');
        }

        return cached;
    }

    /**
     * 거래 데이터에서 필요한 모든 날짜와 통화를 추출합니다.
     * @param {Array} trades - 파싱된 거래 배열
     * @returns {{ dates: string[], currencies: string[] }}
     */
    static extractDatesAndCurrencies(trades) {
        const dates = new Set();
        const currencies = new Set();
        for (const trade of trades) {
            if (trade.dateYMD) {
                dates.add(trade.dateYMD);
            }
            if (trade.currency) {
                currencies.add(trade.currency.toUpperCase());
            }
        }
        return {
            dates: Array.from(dates).sort(),
            currencies: Array.from(currencies),
        };
    }

    /**
     * 거래 데이터에서 필요한 모든 날짜를 추출합니다 (하위 호환).
     * @param {Array} trades - 파싱된 거래 배열
     * @returns {string[]} YYYYMMDD 형식 날짜 배열 (중복 제거됨)
     */
    static extractDatesFromTrades(trades) {
        return FXClient.extractDatesAndCurrencies(trades).dates;
    }

    /**
     * 캐시를 sessionStorage에 저장
     */
    _saveToSessionStorage() {
        try {
            sessionStorage.setItem('ibkr_fx_cache', JSON.stringify(this._sessionCache));
        } catch (e) {
            // sessionStorage 용량 초과 시 무시
        }
    }

    /**
     * sessionStorage에서 캐시 로드
     */
    _loadFromSessionStorage() {
        try {
            const cached = sessionStorage.getItem('ibkr_fx_cache');
            if (cached) {
                this._sessionCache = JSON.parse(cached);
            }
        } catch (e) {
            this._sessionCache = {};
        }
    }

    /**
     * 캐시 초기화
     */
    clearCache() {
        this._sessionCache = {};
        try {
            sessionStorage.removeItem('ibkr_fx_cache');
        } catch (e) {
            // 무시
        }
    }
}
