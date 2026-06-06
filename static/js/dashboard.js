/**
 * Dashboard v2 - 대시보드 렌더링 모듈
 * =================================
 * 계산 결과를 KPI 카드, 차트, 상세 테이블, 미결 잔고로 시각화합니다.
 *
 * v2: 미결 잔고 리포트 추가
 *
 * 의존성: Chart.js, TaxCalculator (formatKRW/formatUSD)
 */

import { TaxCalculator } from './tax-calculator.js';

/** HTML 특수문자 이스케이프 (XSS 방지) */
function escapeHTML(str) {
    if (typeof str !== 'string') return String(str);
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return str.replace(/[&<>"']/g, ch => map[ch]);
}

/** 환율을 소수점 2자리로 포맷 */
function formatFxRate(rate) {
    const num = parseFloat(rate);
    if (isNaN(num)) return '0.00';
    return num.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export class Dashboard {
    constructor() {
        this.chart = null;
    }

    /**
     * 대시보드 전체를 렌더링합니다.
     * @param {Object} result - TaxCalculator.calculate()의 반환값
     */
    render(result) {
        this._renderKPICards(result);
        this._renderTickerChart(result);
        this._renderMatchedLotsTable(result);
        this._renderRemainingLots(result);
        this._renderWarnings(result);

        // 과세연도 배지
        const badge = document.getElementById('tax-year-badge');
        if (badge) {
            badge.textContent = result.taxYear ? `${result.taxYear}년도` : '전체 연도';
        }
    }

    /**
     * KPI 카드 렌더링
     */
    _renderKPICards(result) {
        const f = TaxCalculator.formatKRW;
        const gain = parseInt(result.totalGainKRW, 10);
        const gainClass = gain >= 0 ? 'positive' : 'negative';
        const gainSign = gain >= 0 ? '+' : '-';

        document.getElementById('kpi-sell-revenue').textContent = `₩${f(result.totalSellRevenueKRW)}`;
        document.getElementById('kpi-buy-cost').textContent = `₩${f(result.totalBuyCostKRW)}`;

        const gainEl = document.getElementById('kpi-gain');
        gainEl.textContent = `${gainSign}₩${f(Math.abs(gain))}`;
        gainEl.className = `kpi-value ${gainClass}`;

        const fxImpact = parseInt(result.totalFxImpactKRW, 10);
        const fxClass = fxImpact >= 0 ? 'positive' : 'negative';
        const fxSign = fxImpact >= 0 ? '+' : '-';
        const fxEl = document.getElementById('kpi-fx-impact');
        fxEl.textContent = `${fxSign}₩${f(Math.abs(fxImpact))}`;
        fxEl.className = `kpi-value ${fxClass}`;

        const tax = parseInt(result.estimatedTaxKRW, 10);
        document.getElementById('kpi-tax').textContent = tax > 0 ? `₩${f(result.estimatedTaxKRW)}` : '₩0';

        // 부가 정보
        document.getElementById('kpi-sell-sub').textContent = `${result.matchedLotCount}건 매도`;
        document.getElementById('kpi-buy-sub').textContent = `${result.totalQuantity}주`;
        document.getElementById('kpi-gain-sub').textContent =
            `경비 ₩${f(result.totalExpenseKRW)} 차감 후`;
        document.getElementById('kpi-fx-sub').textContent = '환율 변동 영향';
        document.getElementById('kpi-tax-sub').textContent =
            tax > 0
                ? `과세: ₩${f(result.taxableIncomeKRW)} x 22%`
                : `공제 ₩${f(result.deductionKRW)} 이하`;
    }

    /**
     * 종목별 손익 차트 렌더링 (Chart.js)
     */
    _renderTickerChart(result) {
        const ctx = document.getElementById('ticker-chart');
        if (!ctx) return;

        // 기존 차트 제거
        if (this.chart) {
            this.chart.destroy();
        }

        const tickers = Object.keys(result.tickerSummary).sort();
        const gains = tickers.map(t => parseInt(result.tickerSummary[t].totalGainKRW, 10));
        const fxImpacts = tickers.map(t => parseInt(result.tickerSummary[t].totalFxImpactKRW, 10));

        const backgroundColors = gains.map(g =>
            g >= 0 ? 'rgba(16, 185, 129, 0.6)' : 'rgba(239, 68, 68, 0.6)'
        );
        const borderColors = gains.map(g =>
            g >= 0 ? '#10b981' : '#ef4444'
        );

        this.chart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: tickers,
                datasets: [
                    {
                        label: '양도소득금액 (KRW)',
                        data: gains,
                        backgroundColor: backgroundColors,
                        borderColor: borderColors,
                        borderWidth: 1,
                        borderRadius: 4,
                    },
                    {
                        label: '환율 영향 (KRW)',
                        data: fxImpacts,
                        backgroundColor: 'rgba(240, 185, 11, 0.3)',
                        borderColor: '#f0b90b',
                        borderWidth: 1,
                        borderRadius: 4,
                    },
                ],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        labels: {
                            color: '#94a3b8',
                            font: { family: 'Inter, sans-serif', size: 11 },
                        },
                    },
                    tooltip: {
                        callbacks: {
                            label: (context) => {
                                const val = context.raw;
                                const sign = val >= 0 ? '+' : '';
                                return `${context.dataset.label}: ${sign}₩${val.toLocaleString('ko-KR')}`;
                            },
                        },
                    },
                },
                scales: {
                    x: {
                        ticks: { color: '#94a3b8', font: { family: 'JetBrains Mono', size: 11 } },
                        grid: { color: 'rgba(255,255,255,0.03)' },
                    },
                    y: {
                        ticks: {
                            color: '#94a3b8',
                            font: { family: 'JetBrains Mono', size: 10 },
                            callback: (val) => {
                                if (Math.abs(val) >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
                                if (Math.abs(val) >= 1000) return `${(val / 1000).toFixed(0)}K`;
                                return val;
                            },
                        },
                        grid: { color: 'rgba(255,255,255,0.03)' },
                    },
                },
            },
        });
    }

    /**
     * FIFO 매칭 상세 테이블 렌더링
     */
    _renderMatchedLotsTable(result) {
        const tbody = document.getElementById('matched-lots-tbody');
        if (!tbody) return;

        const f = TaxCalculator.formatKRW;
        const fp = TaxCalculator.formatPrice;

        tbody.innerHTML = '';

        for (const lot of result.matchedLots) {
            const gain = parseInt(lot.gainKRW, 10);
            const gainClass = gain >= 0 ? 'positive' : 'negative';
            const gainSign = gain >= 0 ? '+' : '-';
            const cur = lot.currency || 'USD';

            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${escapeHTML(lot.ticker)}</td>
                <td class="text-center" style="font-weight: 600; color: ${cur === 'EUR' ? 'var(--accent-gold)' : 'var(--accent-emerald)'}">${escapeHTML(cur)}</td>
                <td class="text-center">${escapeHTML(lot.matchQty)}</td>
                <td>${escapeHTML(lot.buyDate)}</td>
                <td class="text-right">${fp(lot.buyPriceUSD, cur)}</td>
                <td class="text-right">${formatFxRate(lot.buyFxRate)}</td>
                <td class="text-right">₩${f(lot.buyCostKRW)}</td>
                <td>${escapeHTML(lot.sellDate)}</td>
                <td class="text-right">${fp(lot.sellPriceUSD, cur)}</td>
                <td class="text-right">${formatFxRate(lot.sellFxRate)}</td>
                <td class="text-right">₩${f(lot.sellRevenueKRW)}</td>
                <td class="text-right ${gainClass}">${gainSign}₩${f(lot.gainKRW)}</td>
            `;
            tbody.appendChild(tr);
        }

        // 합계 행
        const totalGain = parseInt(result.totalGainKRW, 10);
        const totalClass = totalGain >= 0 ? 'positive' : 'negative';
        const totalSign = totalGain >= 0 ? '+' : '-';

        const tfoot = document.getElementById('matched-lots-tfoot');
        if (tfoot) {
            tfoot.innerHTML = `
                <tr>
                    <td colspan="6">합계</td>
                    <td class="text-right">₩${f(result.totalBuyCostKRW)}</td>
                    <td colspan="3"></td>
                    <td class="text-right">₩${f(result.totalSellRevenueKRW)}</td>
                    <td class="text-right ${totalClass}">${totalSign}₩${f(result.totalGainKRW)}</td>
                </tr>
            `;
        }
    }

    /**
     * 미결 잔고 (Open Positions) 렌더링
     */
    _renderRemainingLots(result) {
        const container = document.getElementById('remaining-lots-container');
        const collapsible = document.getElementById('remaining-collapsible');
        if (!container || !collapsible) return;

        const remaining = result.remainingLots;
        const tickers = Object.keys(remaining);

        if (tickers.length === 0) {
            collapsible.style.display = 'none';
            return;
        }

        collapsible.style.display = '';
        const f = TaxCalculator.formatKRW;
        const fp = TaxCalculator.formatPrice;

        let html = '<div class="table-container"><table class="data-table"><thead><tr>';
        html += '<th>종목</th><th class="text-center">통화</th><th>매수일</th><th class="text-center">잔여수량</th>';
        html += '<th class="text-right">1주당 단가</th><th class="text-right">매수환율</th>';
        html += '<th class="text-right">취득원가(₩)</th>';
        html += '</tr></thead><tbody>';

        for (const [ticker, lots] of Object.entries(remaining)) {
            for (const lot of lots) {
                const cur = lot.currency || 'USD';
                const curColor = cur === 'USD' ? 'var(--accent-emerald)' : 'var(--accent-gold)';
                html += `<tr>
                    <td>${escapeHTML(ticker)}</td>
                    <td class="text-center" style="font-weight: 600; color: ${curColor}">${escapeHTML(cur)}</td>
                    <td>${escapeHTML(lot.buyDate)}</td>
                    <td class="text-center">${escapeHTML(lot.quantity)}</td>
                    <td class="text-right">${fp(lot.priceUSD, cur)}</td>
                    <td class="text-right">${formatFxRate(lot.fxRate)}</td>
                    <td class="text-right">₩${f(lot.costKRW)}</td>
                </tr>`;
            }
        }

        html += '</tbody></table></div>';
        container.innerHTML = html;
    }

    /**
     * 경고 메시지 렌더링
     */
    _renderWarnings(result) {
        const container = document.getElementById('warnings-container');
        if (!container) return;

        if (result.warnings.length === 0) {
            container.classList.add('hidden');
            return;
        }

        container.classList.remove('hidden');
        const list = container.querySelector('.warnings-list');
        if (list) {
            list.innerHTML = result.warnings
                .map(w => `<li>${escapeHTML(w)}</li>`)
                .join('');
        }
    }
}
