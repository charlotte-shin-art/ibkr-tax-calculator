/**
 * IBKR Activity Statement Parser
 * ================================
 * Interactive Brokers의 Activity Statement (기본 CSV 및 Flex Query CSV)를 파싱하여
 * 표준화된 거래 데이터 객체 배열로 변환합니다.
 *
 * 지원 형식:
 *   1. 기본 Activity Statement CSV: 섹션 코드(Trades,Header/Data)가 포함된 형식
 *   2. Flex Query CSV: 깔끔한 단일 헤더 형식
 *
 * 모든 수치는 문자열로 반환 (Decimal.js에서 처리하도록)
 */

export class IBKRParser {
    /**
     * CSV 텍스트를 파싱하여 거래 데이터 배열을 반환합니다.
     * @param {string} csvText - CSV 파일 내용
     * @returns {{ trades: Array, format: string, warnings: string[] }}
     */
    static parse(csvText) {
        if (!csvText || typeof csvText !== 'string') {
            throw new Error('유효한 CSV 데이터가 필요합니다.');
        }

        const lines = csvText.trim().split(/\r?\n/);
        if (lines.length < 2) {
            throw new Error('CSV 파일에 데이터가 부족합니다. (최소 2행 필요)');
        }

        // 형식 자동 감지:
        // Activity Statement는 섹션 코드(Trades,Header/Data)가 포함됨
        // 파일 전체에서 'Trades' 섹션이 존재하는지 검사
        // (실제 IBKR 파일은 Statement, Account 등 다른 섹션이 먼저 나옴)
        const hasTradesSection = lines.some(line => {
            const trimmed = line.trim();
            return trimmed.startsWith('Trades,') || trimmed.startsWith('"Trades",');
        });

        if (hasTradesSection) {
            return IBKRParser._parseActivityStatement(lines);
        } else {
            return IBKRParser._parseFlexQuery(lines);
        }
    }

    /**
     * 기본 Activity Statement CSV 파싱
     * 형식: Trades,Header,... / Trades,Data,...
     */
    static _parseActivityStatement(lines) {
        const trades = [];
        const warnings = [];
        let headerColumns = null;

        // DataDiscriminator 값 중 실제 개별 거래를 나타내는 것만 허용
        // IBKR의 DataDiscriminator 값: Order, Trade, ClosedLot, Total, SubTotal 등
        const VALID_DISCRIMINATORS = new Set(['order', 'trade', 'execution']);
        // 확실히 제외해야 하는 값
        const SKIP_DISCRIMINATORS = new Set(['total', 'subtotal', 'closedlot', 'lot']);

        for (let i = 0; i < lines.length; i++) {
            const row = IBKRParser._parseCSVLine(lines[i]);
            if (row.length < 3) continue;

            const section = IBKRParser._cleanField(row[0]);
            const lineType = IBKRParser._cleanField(row[1]);

            // Trades 섹션만 처리
            if (section !== 'Trades') continue;

            if (lineType === 'Header') {
                headerColumns = row.slice(2).map(h => IBKRParser._cleanField(h));
            } else if (lineType === 'Data' && headerColumns) {
                const dataFields = row.slice(2);

                // DataDiscriminator 기반 필터링 (Total, SubTotal, ClosedLot 제외)
                const discIdx = headerColumns.indexOf('DataDiscriminator');
                if (discIdx >= 0) {
                    const disc = IBKRParser._cleanField(dataFields[discIdx] || '').toLowerCase();
                    if (SKIP_DISCRIMINATORS.has(disc)) continue;
                    // VALID_DISCRIMINATORS에 있으면 확실히 통과, 없으면 경고 후 통과
                    if (!VALID_DISCRIMINATORS.has(disc) && disc !== '') {
                        warnings.push(`Row ${i + 1}: 알 수 없는 DataDiscriminator '${disc}'. 거래로 처리합니다.`);
                    }
                }

                // 주식(Stocks)만 필터링 (STK도 허용)
                const assetIdx = headerColumns.indexOf('Asset Category');
                if (assetIdx >= 0) {
                    const assetCategory = IBKRParser._cleanField(dataFields[assetIdx] || '').toLowerCase();
                    if (assetCategory && assetCategory !== 'stocks' && assetCategory !== 'stk') continue;
                }

                const trade = IBKRParser._extractTradeFromRow(headerColumns, dataFields, i + 1);
                if (trade) {
                    trades.push(trade);
                    if (trade._dateWarning) {
                        warnings.push(`Row ${i + 1}: ${trade._dateWarning}`);
                    }
                } else {
                    warnings.push(`Row ${i + 1}: 거래 데이터 추출 실패`);
                }
            }
        }

        if (trades.length === 0) {
            throw new Error(
                'Activity Statement에서 주식 거래 데이터를 찾을 수 없습니다.\n' +
                'Trades 섹션과 Stocks 카테고리가 포함된 파일인지 확인해주세요.'
            );
        }

        return { trades, format: 'Activity Statement', warnings };
    }

    /**
     * Flex Query CSV 파싱
     * 형식: 첫 행이 헤더, 이후 데이터 행
     */
    static _parseFlexQuery(lines) {
        const trades = [];
        const warnings = [];

        const headerRow = IBKRParser._parseCSVLine(lines[0]);
        const headerColumns = headerRow.map(h => IBKRParser._cleanField(h));

        // 필수 컬럼 존재 확인
        const requiredColumns = ['Symbol'];
        const missingColumns = requiredColumns.filter(c =>
            !headerColumns.some(h => h.toLowerCase().includes(c.toLowerCase()))
        );
        if (missingColumns.length > 0) {
            throw new Error(
                `필수 컬럼 누락: ${missingColumns.join(', ')}\n` +
                `감지된 컬럼: ${headerColumns.join(', ')}`
            );
        }

        for (let i = 1; i < lines.length; i++) {
            const row = IBKRParser._parseCSVLine(lines[i]);
            if (row.length < 3) continue;

            // 빈 행이나 Total/SubTotal 행 스킵
            const firstVal = IBKRParser._cleanField(row[0] || '');
            const firstValLower = firstVal.toLowerCase();
            if (!firstVal || firstValLower === 'total' || firstValLower === 'subtotal' ||
                firstValLower.startsWith('total') || firstValLower.startsWith('subtotal')) continue;

            // Asset Category 필터 (있으면)
            const assetIdx = headerColumns.findIndex(h =>
                h.toLowerCase().includes('asset') && h.toLowerCase().includes('category')
            );
            if (assetIdx >= 0) {
                const assetVal = IBKRParser._cleanField(row[assetIdx] || '');
                if (assetVal && assetVal !== 'Stocks' && assetVal !== 'STK') continue;
            }

            const trade = IBKRParser._extractTradeFromRow(headerColumns, row, i + 1);
            if (trade) {
                trades.push(trade);
                if (trade._dateWarning) {
                    warnings.push(`Row ${i + 1}: ${trade._dateWarning}`);
                }
            } else {
                warnings.push(`Row ${i + 1}: 거래 데이터 추출 실패`);
            }
        }

        if (trades.length === 0) {
            throw new Error(
                'Flex Query에서 주식 거래 데이터를 찾을 수 없습니다.\n' +
                'Symbol, Quantity, T. Price 컬럼이 포함된 파일인지 확인해주세요.'
            );
        }

        return { trades, format: 'Flex Query', warnings };
    }

    /**
     * 헤더와 데이터 행에서 거래 데이터 추출
     */
    static _extractTradeFromRow(headers, dataFields, lineNumber) {
        const getVal = (possibleNames) => {
            for (const name of possibleNames) {
                const idx = headers.findIndex(h =>
                    h.toLowerCase() === name.toLowerCase() ||
                    h.toLowerCase().replace(/[.\s]/g, '') === name.toLowerCase().replace(/[.\s]/g, '')
                );
                if (idx >= 0 && idx < dataFields.length) {
                    return IBKRParser._cleanField(dataFields[idx] || '');
                }
            }
            return '';
        };

        const symbol = getVal(['Symbol', 'Ticker']);
        const quantityStr = getVal(['Quantity', 'Qty']);
        const priceStr = getVal(['T. Price', 'T.Price', 'TradePrice', 'Price']);
        const commissionStr = getVal(['Comm/Fee', 'Commission', 'IBCommission', 'Comm']);
        const dateStr = getVal(['Date/Time', 'DateTime', 'TradeDate', 'Date', 'Settlement Date']);
        const currencyStr = getVal(['Currency', 'CurrencyPrimary']);

        // 필수 필드 검증
        if (!symbol || !quantityStr || !priceStr) {
            return null;
        }

        // 수량으로 Buy/Sell 판단 (음수 = Sell)
        // 쉼표와 공백 제거 후 파싱
        const cleanQtyStr = quantityStr.replace(/,/g, '').trim();
        const quantityNum = parseFloat(cleanQtyStr);
        if (isNaN(quantityNum) || quantityNum === 0) return null;

        const action = quantityNum > 0 ? 'BUY' : 'SELL';
        // 부동소수점 정밀도를 위해 문자열 조작으로 절대값 생성
        const absQuantity = cleanQtyStr.startsWith('-') ? cleanQtyStr.slice(1) : cleanQtyStr;

        // 가격 정리
        const price = priceStr.replace(/,/g, '');
        if (isNaN(parseFloat(price))) return null;

        // 수수료 (절대값)
        let commission = '0';
        if (commissionStr) {
            const commNum = parseFloat(commissionStr.replace(/,/g, ''));
            if (!isNaN(commNum)) {
                commission = Math.abs(commNum).toString();
            }
        }

        // 날짜 정규화
        IBKRParser._lastDateWarning = null;
        const normalizedDate = IBKRParser._normalizeDate(dateStr);
        if (!normalizedDate) {
            return null;
        }

        // 날짜 모호성 경고 수집
        const dateWarning = IBKRParser._lastDateWarning;
        IBKRParser._lastDateWarning = null;

        return {
            ticker: symbol.toUpperCase(),
            action,
            date: normalizedDate.dateISO,       // YYYY-MM-DD
            dateRaw: dateStr,
            dateYMD: normalizedDate.dateYMD,     // YYYYMMDD (API 호출용)
            quantity: absQuantity,
            price,                               // 주당 가격 (USD 문자열)
            commission,                          // 수수료 (USD 문자열, 절대값)
            currency: currencyStr || 'USD',
            _lineNumber: lineNumber,
            _dateWarning: dateWarning || null,
        };
    }

    /**
     * 다양한 날짜 형식을 YYYY-MM-DD / YYYYMMDD로 정규화
     * 지원 형식: YYYY-MM-DD, MM/DD/YYYY, YYYYMMDD, "YYYY-MM-DD, HH:MM:SS", etc.
     */
    static _normalizeDate(dateStr) {
        if (!dateStr) return null;

        // 시간 부분 제거: 쉼표, 세미콜론, 공백, T 기준
        // IBKR 형식 예시: "2024-03-15, 10:30:00", "20240315;103000", "2024-03-15T10:30:00"
        let datePart = dateStr.split(/[,;T]/)[0].trim().split(/\s/)[0].trim();

        let year, month, day;

        // YYYYMMDD (Flex Query에서 자주 사용)
        if (/^\d{8}$/.test(datePart)) {
            year = datePart.slice(0, 4);
            month = datePart.slice(4, 6);
            day = datePart.slice(6, 8);
        }
        // YYYY-MM-DD (Activity Statement 기본 형식)
        else if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
            [year, month, day] = datePart.split('-');
        }
        // YYYY/MM/DD
        else if (/^\d{4}\/\d{2}\/\d{2}$/.test(datePart)) {
            [year, month, day] = datePart.split('/');
        }
        // MM/DD/YYYY 또는 DD/MM/YYYY (첫 필드가 12 초과면 DD/MM/YYYY로 판별)
        else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(datePart)) {
            const parts = datePart.split('/');
            if (parseInt(parts[0], 10) > 12) {
                // DD/MM/YYYY (유럽 형식)
                [day, month, year] = parts;
            } else {
                // MM/DD/YYYY (미국 형식 - IBKR 기본)
                [month, day, year] = parts;
                // 모호성 경고: 양쪽 모두 12 이하일 때
                if (parseInt(parts[1], 10) <= 12 && parseInt(parts[0], 10) !== parseInt(parts[1], 10)) {
                    // 이 경고는 호출자가 수집할 수 있도록 별도로 처리
                    IBKRParser._lastDateWarning =
                        `날짜 '${datePart}'이(가) MM/DD/YYYY로 해석되었습니다. ` +
                        `DD/MM/YYYY인 경우 IBKR에서 YYYY-MM-DD 형식으로 재출력해주세요.`;
                }
            }
            month = month.padStart(2, '0');
            day = day.padStart(2, '0');
        }
        else {
            return null;
        }

        // 유효성 검증
        const yearNum = parseInt(year, 10);
        const monthNum = parseInt(month, 10);
        const dayNum = parseInt(day, 10);

        if (yearNum < 2000 || yearNum > 2100 || monthNum < 1 || monthNum > 12 || dayNum < 1 || dayNum > 31) {
            return null;
        }

        return {
            dateISO: `${year}-${month}-${day}`,
            dateYMD: `${year}${month}${day}`,
        };
    }

    /**
     * CSV 한 줄을 필드 배열로 파싱 (따옴표, 쉼표 처리)
     */
    static _parseCSVLine(line) {
        const result = [];
        let current = '';
        let inQuotes = false;

        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (inQuotes) {
                if (ch === '"') {
                    if (i + 1 < line.length && line[i + 1] === '"') {
                        current += '"';
                        i++;
                    } else {
                        inQuotes = false;
                    }
                } else {
                    current += ch;
                }
            } else {
                if (ch === '"') {
                    inQuotes = true;
                } else if (ch === ',') {
                    result.push(current);
                    current = '';
                } else {
                    current += ch;
                }
            }
        }
        result.push(current);
        return result;
    }

    /**
     * 필드 값 정리 (앞뒤 공백, 따옴표 제거)
     */
    static _cleanField(val) {
        if (!val) return '';
        return val.trim().replace(/^"|"$/g, '').trim();
    }
}
