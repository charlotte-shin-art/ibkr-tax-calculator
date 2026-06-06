/**
 * Exporter v2 - Excel/CSV 내보내기 모듈
 * ====================================
 * 계산 결과를 퍼스트원 세무법인 양식에 정확히 맞춘 Excel과 상세 CSV로 내보냅니다.
 *
 * 퍼스트원 세무법인 양식 구조 (분석 결과 + 다중 통화 확장):
 *   시트 "계산내역": B2~O22
 *   - Row 2: 성명
 *   - Row 3: 생년월일
 *   - Row 4: 휴대폰번호
 *   - Row 5: 헤더 (ⓐ종목, ⓑ종목코드, ⓒ양도주식수, 매도일자, 통화, 1주당 매도단가, 기준환율, ⓓ양도가액 합계(원), 취득일자, 기준환율(원), 1주당 취득단가, ⓔ취득가액 합계(원), ⓕ필요경비(원), 양도소득금액(ⓓ-ⓔ-ⓕ))
 *   - Row 6~20: 데이터 (최대 15건)
 *   - Row 21: 합계
 *
 *   행 높이: 24.95
 *
 * 의존성: SheetJS (XLSX 전역 객체)
 */

import { TaxCalculator } from './tax-calculator.js';

export class Exporter {
    /**
     * 퍼스트원 세무법인 양식 호환 Excel을 생성하고 다운로드합니다.
     * @param {Object} result - TaxCalculator.calculate()의 결과
     * @param {Object} userInfo - { name, birthdate, phone }
     */
    static exportTaxFormExcel(result, userInfo = {}) {
        const wb = XLSX.utils.book_new();
        const f = TaxCalculator.formatKRW;

        // ===== 시트 1: 안내 =====
        const guideData = [
            [''],
            ['\t\n안녕하세요.\n퍼스트원입니다.\n \n외국(해외)주식 종목, 함께 양도일자,취득일자,필요경비를\n' +
             '원화로 환산해서 주시면 좀 더 빠르게 진행이 되겠습니다.\n \n' +
             '해당되는 날 환율 확인해서 원화로 환산해 주시기 바랍니다.\n' +
             '환율 확인 사이트 : http://www.kmbco.com/kor/rate/financial_rate.do\n\n\n' +
             '일거래일시의 주식 종목\n주식(종목)코드 \n일(양도)주식수 \n\n' +
             'ⓓ 양도가액(양도대금이 입금되는 날 환율) \n' +
             'ⓔ 취득가액(대금이 출금되는 날 환율) \n' +
             'ⓕ 필요경비(매수, 매도 수수료 출금되는 날 환율) \n\n' +
             'ⓓ 환율 확인이 안되는 날에는, \'매매기준율\'로 환율을 확인하시기 바랍니다. \n' +
             'ⓝ 양도소득금액: ⓓ 양도가액-ⓔ 취득가액-ⓕ 필요경비\n \n' +
             '퍼스트원 문의: 1800-7832\n\n \n \t \t '],
        ];
        const wsGuide = XLSX.utils.aoa_to_sheet(guideData);
        wsGuide['!merges'] = [{ s: { r: 1, c: 0 }, e: { r: 22, c: 7 } }];
        XLSX.utils.book_append_sheet(wb, wsGuide, '안내');

        // ===== 시트 2: 계산내역 (퍼스트원 양식 정밀 매칭) =====
        const wsData = [];

        // Row 1: 빈 행 (A열은 빈 여백)
        wsData.push([]);

        // Row 2~4: 개인정보 (B열부터)
        wsData.push(['', '성명', userInfo.name || '']);
        wsData.push(['', '생년월일', userInfo.birthdate || '']);
        wsData.push(['', '휴대폰번호', userInfo.phone || '']);

        // Row 5: 헤더 (다중 통화 지원: 통화 코드 열 추가)
        wsData.push([
            '',
            'ⓐ종목',
            'ⓑ종목코드',
            'ⓒ양도주식수',
            '매도일자',
            '통화',
            '1주당 매도단가',
            '기준환율',
            'ⓓ양도가액 합계(원)',
            '취득일자',
            '기준환율(원)',
            '1주당 취득단가',
            'ⓔ취득가액 합계(원)',
            'ⓕ필요경비(원)',
            '양도소득금액(ⓓ-ⓔ-ⓕ)',
        ]);

        // 종목별로 그룹핑하여 데이터 행 생성
        const lotsByTicker = {};
        for (const lot of result.matchedLots) {
            if (!lotsByTicker[lot.ticker]) {
                lotsByTicker[lot.ticker] = [];
            }
            lotsByTicker[lot.ticker].push(lot);
        }

        // 종목명 매핑
        const tickerNames = {
            'AAPL': '애플', 'MSFT': '마이크로소프트', 'GOOGL': '알파벳',
            'GOOG': '알파벳', 'AMZN': '아마존', 'NVDA': '엔비디아',
            'META': '메타', 'TSLA': '테슬라', 'TSM': 'TSMC',
            'AVGO': '브로드컴', 'JPM': 'JP모건', 'V': '비자',
            'MA': '마스터카드', 'BRK.B': '버크셔해서웨이', 'LLY': '일라이릴리',
            'UNH': '유나이티드헬스', 'XOM': '엑슨모빌', 'JNJ': '존슨앤존슨',
            'WMT': '월마트', 'PG': 'P&G', 'HD': '홈디포',
            'COST': '코스트코', 'ABBV': '애브비', 'CRM': '세일즈포스',
            'MRK': '머크', 'AMD': 'AMD', 'NFLX': '넷플릭스',
            'ADBE': '어도비', 'PEP': '펩시코', 'KO': '코카콜라',
            'INTC': '인텔', 'CSCO': '시스코', 'DIS': '디즈니',
            'QCOM': '퀄컴', 'PYPL': '페이팔', 'BA': '보잉',
            'NKE': '나이키', 'SBUX': '스타벅스',
            // 유럽 상장 종목 (EUR 등)
            'RMS': '에르메스', 'MC': 'LVMH', 'TTE': '토탈에너지',
            'SAP': 'SAP', 'SIE': '지멘스', 'AIR': '에어버스',
            'OR': '로레알', 'SAN': '사노피', 'ASML': 'ASML',
        };

        let totalSellQty = 0;
        let totalSellKRW = 0;
        let totalBuyKRW = 0;
        let totalCommKRW = 0;
        let totalGainKRW = 0;

        // 날짜를 MM/DD/YYYY로 포맷 (양식 샘플과 동일)
        const formatDateMMDDYYYY = (isoDate) => {
            if (!isoDate) return '';
            const parts = isoDate.split('-');
            if (parts.length !== 3) return isoDate;
            return `${parts[1]}/${parts[2]}/${parts[0]}`;
        };

        for (const [ticker, lots] of Object.entries(lotsByTicker)) {
            for (const lot of lots) {
                const sellQty = parseFloat(lot.matchQty);
                const sellPriceUSD = parseFloat(lot.sellPriceUSD);
                const sellFxRate = parseFloat(lot.sellFxRate);
                const sellRevenueKRW = parseInt(lot.sellRevenueKRW, 10);
                const buyPriceUSD = parseFloat(lot.buyPriceUSD);
                const buyFxRate = parseFloat(lot.buyFxRate);
                const buyCostKRW = parseInt(lot.buyCostKRW, 10);
                const expenseKRW = parseInt(lot.expenseKRW, 10);
                const gainKRW = parseInt(lot.gainKRW, 10);
                const cur = lot.currency || 'USD';

                totalSellQty += sellQty;
                totalSellKRW += sellRevenueKRW;
                totalBuyKRW += buyCostKRW;
                totalCommKRW += expenseKRW;
                totalGainKRW += gainKRW;

                // 1주당 단가 그대로 출력 + 통화 코드 추가
                wsData.push([
                    '',
                    tickerNames[ticker] || ticker,
                    ticker,
                    sellQty,
                    formatDateMMDDYYYY(lot.sellDate),
                    cur,             // 통화 코드 (USD, EUR 등)
                    sellPriceUSD,    // 1주당 매도단가
                    sellFxRate,
                    sellRevenueKRW,
                    formatDateMMDDYYYY(lot.buyDate),
                    buyFxRate,
                    buyPriceUSD,     // 1주당 취득단가
                    buyCostKRW,
                    expenseKRW,
                    gainKRW,
                ]);
            }
        }

        // 빈 행 추가 (15행 미만이면 양식에 맞춰 패딩, 초과하면 패딩 없음)
        const dataRows = Object.values(lotsByTicker).reduce((sum, lots) => sum + lots.length, 0);
        if (dataRows < 15) {
            for (let i = dataRows; i < 15; i++) {
                wsData.push(Array(15).fill(''));
            }
        }

        // 합계 행 (Row 21)
        wsData.push([
            '',
            '합계',
            '',
            totalSellQty,
            '',
            '',  // 통화
            '',
            '',
            totalSellKRW,
            '',
            '',
            '',
            totalBuyKRW,
            totalCommKRW,
            totalGainKRW,
        ]);

        const ws = XLSX.utils.aoa_to_sheet(wsData);

        // 열 너비 설정 (통화 열 추가로 인해 1열 추가)
        ws['!cols'] = [
            { wch: 9 },       // A (빈 여백)
            { wch: 13.25 },   // B 종목
            { wch: 20.75 },   // C 종목코드
            { wch: 13 },      // D 양도주식수
            { wch: 12.75 },   // E 매도일자
            { wch: 7 },       // F 통화
            { wch: 11.375 },  // G 매도단가
            { wch: 9 },       // H 기준환율
            { wch: 19.25 },   // I 양도가액
            { wch: 12.75 },   // J 취득일자
            { wch: 12.375 },  // K 기준환율(원)
            { wch: 11.375 },  // L 취득단가
            { wch: 19.25 },   // M 취득가액 합계
            { wch: 14.375 },  // N 필요경비
            { wch: 22.375 },  // O 양도소득금액
        ];

        // 행 높이 설정 (양식과 일치: 24.95, 실제 행 수에 맞게 동적 적용)
        ws['!rows'] = [];
        const totalRows = wsData.length;
        for (let i = 0; i < totalRows; i++) {
            ws['!rows'].push({ hpt: 24.95 });
        }

        XLSX.utils.book_append_sheet(wb, ws, '계산내역');

        // ===== 시트 3: FIFO 상세 (감사 추적용) =====
        const detailData = [
            ['FIFO 매칭 상세 내역'],
            [],
            [
                '종목', '통화', '매칭수량', '매수일', '1주당 매수단가', '매수환율',
                '취득가액(KRW)', '매도일', '1주당 매도단가', '매도환율',
                '양도가액(KRW)', '필요경비(KRW)', '양도소득(KRW)', '환율영향(KRW)',
            ],
        ];

        for (const lot of result.matchedLots) {
            detailData.push([
                lot.ticker,
                lot.currency || 'USD',
                parseFloat(lot.matchQty),
                lot.buyDate,
                parseFloat(lot.buyPriceUSD),
                parseFloat(lot.buyFxRate),
                parseInt(lot.buyCostKRW, 10),
                lot.sellDate,
                parseFloat(lot.sellPriceUSD),
                parseFloat(lot.sellFxRate),
                parseInt(lot.sellRevenueKRW, 10),
                parseInt(lot.expenseKRW, 10),
                parseInt(lot.gainKRW, 10),
                parseInt(lot.fxImpactKRW, 10),
            ]);
        }

        const ws2 = XLSX.utils.aoa_to_sheet(detailData);
        ws2['!cols'] = Array(14).fill({ wch: 16 });
        XLSX.utils.book_append_sheet(wb, ws2, 'FIFO상세');

        // ===== 시트 4: 요약 =====
        const summaryData = [
            ['해외주식 양도소득세 계산 요약'],
            [],
            ['항목', '금액 (KRW)'],
            ['총 양도가액', parseInt(result.totalSellRevenueKRW, 10)],
            ['총 취득가액', parseInt(result.totalBuyCostKRW, 10)],
            ['총 필요경비', parseInt(result.totalExpenseKRW, 10)],
            ['양도소득금액 (양도가액-취득가액-필요경비)', parseInt(result.totalGainKRW, 10)],
            [],
            ['기본공제', parseInt(result.deductionKRW, 10)],
            ['과세대상금액', parseInt(result.taxableIncomeKRW, 10)],
            ['예상 세액 (22%)', parseInt(result.estimatedTaxKRW, 10)],
            [],
            ['과세연도', result.taxYear || '전체'],
            ['생성일시', new Date().toLocaleString('ko-KR')],
            ['총 매칭 건수', result.matchedLotCount],
            ['종목 수', result.tickerCount],
        ];

        const ws3 = XLSX.utils.aoa_to_sheet(summaryData);
        ws3['!cols'] = [{ wch: 40 }, { wch: 20 }];
        XLSX.utils.book_append_sheet(wb, ws3, '요약');

        // 다운로드
        const yearStr = result.taxYear || 'ALL';
        const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const filename = `해외주식_양도소득_계산내역_${yearStr}_${today}.xlsx`;
        XLSX.writeFile(wb, filename);

        return filename;
    }

    /**
     * FIFO 매칭 상세 CSV를 다운로드합니다.
     */
    static exportDetailCSV(result) {
        const headers = [
            '종목', '통화', '매칭수량', '매수일', '1주당 매수단가', '매수수수료',
            '매수환율', '취득가액(KRW)', '매도일', '1주당 매도단가',
            '매도수수료', '매도환율', '양도가액(KRW)',
            '필요경비(KRW)', '양도소득금액(KRW)', '환율영향(KRW)',
        ];

        const rows = result.matchedLots.map(lot => [
            lot.ticker,
            lot.currency || 'USD',
            lot.matchQty,
            lot.buyDate,
            lot.buyPriceUSD,
            lot.buyCommissionUSD,
            lot.buyFxRate,
            lot.buyCostKRW,
            lot.sellDate,
            lot.sellPriceUSD,
            lot.sellCommissionUSD,
            lot.sellFxRate,
            lot.sellRevenueKRW,
            lot.expenseKRW,
            lot.gainKRW,
            lot.fxImpactKRW,
        ]);

        // BOM + CSV 생성
        const bom = '\uFEFF';
        const csv = bom + [headers, ...rows].map(row =>
            row.map(cell => `"${cell}"`).join(',')
        ).join('\n');

        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const yearStr = result.taxYear || 'ALL';
        const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        a.download = `FIFO_매칭상세_${yearStr}_${today}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    }

    /**
     * 종목별 요약 CSV를 다운로드합니다.
     */
    static exportSummaryCSV(result) {
        const headers = [
            '종목', '총수량', '총양도가액(KRW)', '총취득가액(KRW)',
            '총필요경비(KRW)', '양도소득금액(KRW)', '환율영향(KRW)', '매칭건수',
        ];

        const rows = Object.values(result.tickerSummary).map(s => [
            s.ticker,
            s.totalQuantity,
            s.totalSellRevenueKRW,
            s.totalBuyCostKRW,
            s.totalExpenseKRW,
            s.totalGainKRW,
            s.totalFxImpactKRW,
            s.lotCount,
        ]);

        const bom = '\uFEFF';
        const csv = bom + [headers, ...rows].map(row =>
            row.map(cell => `"${cell}"`).join(',')
        ).join('\n');

        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const yearStr = result.taxYear || 'ALL';
        const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        a.download = `종목별_양도소득_요약_${yearStr}_${today}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    }
}
