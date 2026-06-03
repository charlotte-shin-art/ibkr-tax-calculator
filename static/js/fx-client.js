/**
 * FX Rate Client
 * ==============
 * 백엔드 /api/fx-rate 프록시를 통해 한국수출입은행 매매기준율을 조회합니다.
 *
 * 기능:
 *  - 단일 날짜 환율 조회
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
     * 단일 날짜의 USD/KRW 환율을 조회합니다.
     * @param {string} dateYMD - YYYYMMDD 형식
     * @returns {Promise<Object>} { rate_decimal, rate, date, actual_date, currency }
     */
    async getRate(dateYMD) {
        // 캐시 확인
        if (this._sessionCache[dateYMD]) {
            return this._sessionCache[dateYMD];
        }

        const response = await fetch(`${this.baseUrl}/api/fx-rate?date=${dateYMD}`);
        if (!response.ok) {
            const error = await response.json().catch(() => ({}));
            throw new Error(error.detail || `환율 조회 실패 (${response.status})`);
        }

        const result = await response.json();
        if (result.success && result.data) {
            this._sessionCache[dateYMD] = result.data;
            this._saveToSessionStorage();
            return result.data;
        }

        throw new Error(`환율 데이터 없음: ${dateYMD}`);
    }

    /**
     * 여러 날짜의 환율을 일괄 조회합니다.
     * @param {string[]} dateList - YYYYMMDD 형식 날짜 배열
     * @param {Function} onProgress - (completed, total) => void
     * @returns {Promise<Object>} { dateYMD: rateData, ... }
     */
    async getRatesBatch(dateList, onProgress = null) {
        // 중복 제거
        const uniqueDates = [...new Set(dateList)];

        // 캐시에서 이미 있는 것 분리
        const cached = {};
        const needed = [];
        for (const d of uniqueDates) {
            if (this._sessionCache[d]) {
                cached[d] = this._sessionCache[d];
            } else {
                needed.push(d);
            }
        }

        const totalNeeded = needed.length;
        const totalCached = Object.keys(cached).length;

        if (onProgress) {
            onProgress(totalCached, uniqueDates.length, '캐시 확인 완료');
        }

        // 캐시에 없는 날짜만 서버에 요청
        if (needed.length > 0) {
            // 배치 크기 제한 (API 일일 1000회 제한 고려)
            const batchSize = 50;
            let completed = totalCached;

            for (let i = 0; i < needed.length; i += batchSize) {
                const batch = needed.slice(i, i + batchSize);

                try {
                    const response = await fetch(`${this.baseUrl}/api/fx-rates/batch`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ dates: batch }),
                    });

                    if (!response.ok) {
                        const error = await response.json().catch(() => ({}));
                        throw new Error(error.detail || `배치 환율 조회 실패 (${response.status})`);
                    }

                    const result = await response.json();
                    if (result.success && result.data) {
                        for (const [date, rateData] of Object.entries(result.data)) {
                            if (!rateData.error) {
                                this._sessionCache[date] = rateData;
                                cached[date] = rateData;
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
                        try {
                            const rate = await this.getRate(date);
                            cached[date] = rate;
                        } catch (e) {
                            console.warn(`개별 환율 조회 실패: ${date}`, e);
                            cached[date] = { error: e.message, date };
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
     * 거래 데이터에서 필요한 모든 날짜를 추출합니다.
     * @param {Array} trades - 파싱된 거래 배열
     * @returns {string[]} YYYYMMDD 형식 날짜 배열 (중복 제거됨)
     */
    static extractDatesFromTrades(trades) {
        const dates = new Set();
        for (const trade of trades) {
            if (trade.dateYMD) {
                dates.add(trade.dateYMD);
            }
        }
        return Array.from(dates).sort();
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
