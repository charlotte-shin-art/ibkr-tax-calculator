/**
 * App v2 - 메인 애플리케이션 컨트롤러
 * =================================
 * 단계별 워크플로를 관리하고 UI 이벤트를 바인딩합니다.
 *
 * v2 개선사항:
 *  - 다중 파일 업로드 및 병합
 *  - 과세연도 선택 (연도별 매도 필터링)
 *  - 개인정보 입력 (Excel 내보내기 반영)
 *  - 중복 거래 감지
 *
 * 워크플로: 설정 & 파일 업로드 -> 파싱 -> 환율 조회 & FIFO -> 결과/내보내기
 */

import { IBKRParser } from './ibkr-parser.js';
import { TaxCalculator } from './tax-calculator.js';
import { Dashboard } from './dashboard.js';
import { Exporter } from './exporter.js';

class App {
    constructor() {
        this.taxCalc = new TaxCalculator();
        this.dashboard = new Dashboard();
        this.uploadedFiles = [];       // { file, trades, format, warnings }
        this.allTrades = [];            // 모든 파일에서 병합된 거래
        this.calcResult = null;
        this.currentStep = 1;

        this._initTaxYearSelect();
        this._bindEvents();
        this._updateStepUI(1);
    }

    /**
     * 과세연도 선택지 동적 생성 (현재 연도 기준 자동 확장)
     */
    _initTaxYearSelect() {
        const select = document.getElementById('tax-year-select');
        if (!select) return;

        select.innerHTML = ''; // 기존 항목 초기화

        const currentYear = new Date().getFullYear();
        const baseYear = 2022; // 지원 시작 연도

        for (let year = currentYear; year >= baseYear; year--) {
            const option = document.createElement('option');
            option.value = year;
            if (year === currentYear) {
                option.textContent = `${year}년 (중간 가계산)`;
            } else {
                option.textContent = `${year}년`;
            }
            select.appendChild(option);
        }
    }

    /**
     * HTML 특수문자를 이스케이프하여 XSS를 방지합니다.
     * @param {string} str - 이스케이프할 문자열
     * @returns {string} 이스케이프된 문자열
     */
    static escapeHTML(str) {
        if (typeof str !== 'string') return String(str);
        const escapeMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
        return str.replace(/[&<>"']/g, ch => escapeMap[ch]);
    }

    /**
     * 모든 UI 이벤트 바인딩
     */
    _bindEvents() {
        // 파일 업로드
        const uploadZone = document.getElementById('upload-zone');
        const fileInput = document.getElementById('file-input');

        uploadZone.addEventListener('click', () => fileInput.click());

        // 키보드 접근성: Enter/Space로 파일 선택 다이얼로그 열기 (L1)
        uploadZone.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInput.click();
            }
        });

        uploadZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            uploadZone.classList.add('drag-over');
        });

        uploadZone.addEventListener('dragleave', () => {
            uploadZone.classList.remove('drag-over');
        });

        uploadZone.addEventListener('drop', (e) => {
            e.preventDefault();
            uploadZone.classList.remove('drag-over');
            const files = Array.from(e.dataTransfer.files);
            if (files.length > 0) this._handleFiles(files);
        });

        fileInput.addEventListener('change', (e) => {
            const files = Array.from(e.target.files);
            if (files.length > 0) this._handleFiles(files);
        });

        // 계산 시작
        document.getElementById('btn-calculate')?.addEventListener('click', () => {
            this._startCalculation();
        });

        // 내보내기
        document.getElementById('export-tax-form')?.addEventListener('click', () => {
            this._exportTaxForm();
        });

        document.getElementById('export-detail-csv')?.addEventListener('click', () => {
            if (this.calcResult) {
                Exporter.exportDetailCSV(this.calcResult);
                this._showToast('FIFO 상세 CSV 다운로드 완료', 'success');
            }
        });

        document.getElementById('export-summary-csv')?.addEventListener('click', () => {
            if (this.calcResult) {
                Exporter.exportSummaryCSV(this.calcResult);
                this._showToast('종목별 요약 CSV 다운로드 완료', 'success');
            }
        });

        // 상세 테이블 토글
        document.getElementById('toggle-details')?.addEventListener('click', () => {
            const section = document.getElementById('detail-collapsible');
            section?.classList.toggle('open');
        });

        // 미결 잔고 토글
        document.getElementById('toggle-remaining')?.addEventListener('click', () => {
            const section = document.getElementById('remaining-collapsible');
            section?.classList.toggle('open');
        });
    }

    /**
     * 다중 파일 처리
     */
    async _handleFiles(files) {
        const validExtensions = ['.csv', '.txt'];
        let newFilesCount = 0;

        for (const file of files) {
            const ext = '.' + file.name.split('.').pop().toLowerCase();

            if (!validExtensions.includes(ext)) {
                this._showToast(`${file.name}: CSV 파일만 지원됩니다.`, 'error');
                continue;
            }

            // 중복 파일 체크
            if (this.uploadedFiles.some(f => f.file.name === file.name && f.file.size === file.size)) {
                this._showToast(`${file.name}: 이미 업로드된 파일입니다.`, 'warning');
                continue;
            }

            try {
                const text = await file.text();
                const result = IBKRParser.parse(text);

                this.uploadedFiles.push({
                    file,
                    trades: result.trades,
                    format: result.format,
                    warnings: result.warnings,
                });

                newFilesCount++;

                if (result.warnings.length > 0) {
                    result.warnings.forEach(w => this._showToast(`${file.name}: ${w}`, 'warning'));
                }
            } catch (err) {
                this._showToast(`${file.name} 파싱 오류: ${err.message}`, 'error');
            }
        }

        if (newFilesCount > 0) {
            // 파일 목록 UI 업데이트
            this._renderFileList();

            // 모든 파일의 거래 병합
            this._mergeTrades();

            // 파싱 결과 표시
            this._renderParseResults();
            this._updateStepUI(2);

            const totalTrades = this.allTrades.length;
            this._showToast(
                `${newFilesCount}개 파일에서 총 ${totalTrades}건의 거래 로드 완료`,
                'success'
            );
        }

        // 파일 input 초기화 (같은 파일 재업로드 가능)
        document.getElementById('file-input').value = '';
    }

    /**
     * 파일 목록 UI 렌더링
     */
    _renderFileList() {
        const container = document.getElementById('file-list');
        container.innerHTML = '';

        for (let i = 0; i < this.uploadedFiles.length; i++) {
            const f = this.uploadedFiles[i];
            const item = document.createElement('div');
            item.className = 'file-item';
            const esc = App.escapeHTML;
            item.innerHTML = `
                <span class="file-item-icon">📄</span>
                <div class="file-item-details">
                    <div class="file-item-name">${esc(f.file.name)}</div>
                    <div class="file-item-meta">${(f.file.size / 1024).toFixed(1)} KB | ${f.trades.length}건 | ${esc(f.format)}</div>
                </div>
                <button class="file-item-remove" data-index="${i}" aria-label="파일 제거">✕</button>
            `;
            container.appendChild(item);
        }

        // 파일 제거 이벤트 바인딩
        container.querySelectorAll('.file-item-remove').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const idx = parseInt(e.currentTarget.dataset.index, 10);
                this._removeFile(idx);
            });
        });

        // 전체 삭제 버튼
        if (this.uploadedFiles.length > 1) {
            const clearBtn = document.createElement('button');
            clearBtn.className = 'file-list-clear';
            clearBtn.innerHTML = '✕ 전체 삭제';
            clearBtn.addEventListener('click', () => this._resetAll());
            container.appendChild(clearBtn);
        }

        // 업로드 영역 스타일
        if (this.uploadedFiles.length > 0) {
            document.getElementById('upload-zone').style.borderColor = 'var(--accent-emerald)';
        }
    }

    /**
     * 파일 제거
     */
    _removeFile(index) {
        const removed = this.uploadedFiles.splice(index, 1);
        if (removed.length > 0) {
            this._showToast(`${removed[0].file.name} 제거됨`, 'info');
        }

        if (this.uploadedFiles.length === 0) {
            this._resetAll();
            return;
        }

        this._renderFileList();
        this._mergeTrades();
        this._renderParseResults();
    }

    /**
     * 모든 파일의 거래를 병합 (중복 제거)
     */
    _mergeTrades() {
        const all = [];
        const seen = new Set();

        for (const f of this.uploadedFiles) {
            const keyCounts = new Map();
            for (const trade of f.trades) {
                // 중복 키: ticker + action + date + quantity + price
                const baseKey = `${trade.ticker}|${trade.action}|${trade.date}|${trade.quantity}|${trade.price}`;
                const count = keyCounts.get(baseKey) || 0;
                keyCounts.set(baseKey, count + 1);

                const uniqueKey = `${baseKey}#${count}`;
                if (!seen.has(uniqueKey)) {
                    seen.add(uniqueKey);
                    all.push(trade);
                }
            }
        }

        const duplicates = this.uploadedFiles.reduce((sum, f) => sum + f.trades.length, 0) - all.length;
        if (duplicates > 0) {
            this._showToast(`${duplicates}건의 중복 거래가 제거되었습니다.`, 'info');
        }

        this.allTrades = all;
    }

    /**
     * 파싱 결과 테이블 렌더링
     */
    _renderParseResults() {
        const section = document.getElementById('section-parse-results');
        section.classList.add('visible');

        const tbody = document.getElementById('parse-results-tbody');
        tbody.innerHTML = '';

        const fp = TaxCalculator.formatPrice;
        const taxYear = this._getSelectedTaxYear();

        for (const trade of this.allTrades) {
            const actionClass = trade.action === 'BUY' ? 'buy' : 'sell';
            const actionLabel = trade.action === 'BUY' ? '매수' : '매도';
            const cur = (trade.currency || 'USD').toUpperCase();

            // 과세 대상 여부 표시
            const tradeYear = parseInt(trade.date.substring(0, 4), 10);
            let targetLabel = '';
            if (trade.action === 'SELL') {
                if (tradeYear === taxYear) {
                    targetLabel = '<span style="color: var(--accent-emerald);">● 대상</span>';
                } else {
                    targetLabel = '<span style="color: var(--text-muted);">○ 제외</span>';
                }
            } else {
                targetLabel = '<span style="color: var(--text-muted);">FIFO</span>';
            }

            const esc = App.escapeHTML;
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${esc(trade.ticker)}</td>
                <td class="${actionClass} text-center">${actionLabel}</td>
                <td>${esc(trade.date)}</td>
                <td class="text-center">${esc(trade.quantity)}</td>
                <td class="text-right">${fp(trade.price, cur)}</td>
                <td class="text-right">${fp(trade.commission, cur)}</td>
                <td class="text-center">${esc(cur)}</td>
                <td class="text-center">${targetLabel}</td>
            `;
            tbody.appendChild(tr);
        }

        // 파싱 요약
        const buyCount = this.allTrades.filter(t => t.action === 'BUY').length;
        const sellCount = this.allTrades.filter(t => t.action === 'SELL').length;
        const taxYearSells = this.allTrades.filter(t =>
            t.action === 'SELL' && parseInt(t.date.substring(0, 4), 10) === taxYear
        ).length;
        const tickers = new Set(this.allTrades.map(t => t.ticker));

        document.getElementById('parse-summary').textContent =
            `총 ${this.allTrades.length}건 (매수 ${buyCount} / 매도 ${sellCount}) | ` +
            `${tickers.size}종목 | ${taxYear}년도 매도 대상: ${taxYearSells}건 | ` +
            `${this.uploadedFiles.length}개 파일`;

        // 계산 버튼 활성화
        document.getElementById('btn-calculate').disabled = taxYearSells === 0;

        if (taxYearSells === 0) {
            this._showToast(`${taxYear}년도 매도 거래가 없습니다. 다른 과세연도를 선택하거나 파일을 추가해주세요.`, 'warning');
        }
    }

    /**
     * 선택된 과세연도 반환
     */
    _getSelectedTaxYear() {
        const select = document.getElementById('tax-year-select');
        const currentYear = new Date().getFullYear();
        return parseInt(select?.value || currentYear, 10);
    }

    /**
     * 세금 계산 시작
     */
    async _startCalculation() {
        if (!this.allTrades || this.allTrades.length === 0) {
            this._showToast('파싱된 거래 데이터가 없습니다.', 'error');
            return;
        }

        const taxYear = this._getSelectedTaxYear();
        const btnCalc = document.getElementById('btn-calculate');
        btnCalc.disabled = true;
        btnCalc.innerHTML = '<span class="spinner"></span> 계산 중...';

        // 프로그레스 표시
        const progressSection = document.getElementById('section-fx-progress');
        progressSection.classList.add('visible');
        this._updateStepUI(3);

        try {
            this.calcResult = await this.taxCalc.calculate(this.allTrades, {
                taxYear,
                onProgress: (step, message, detail) => {
                    this._updateProgress(step, message, detail);
                },
            });

            // 대시보드 표시
            this._updateStepUI(4);
            document.getElementById('section-dashboard').classList.add('visible');
            document.getElementById('section-export').classList.add('visible');
            this.dashboard.render(this.calcResult);

            this._showToast(`${taxYear}년도 양도소득세 계산 완료!`, 'success');

            btnCalc.innerHTML = '✓ 계산 완료';
        } catch (err) {
            this._showToast(`계산 오류: ${err.message}`, 'error');
            btnCalc.disabled = false;
            btnCalc.innerHTML = '📊 양도소득세 계산 시작';
        }
    }

    /**
     * 프로그레스 업데이트
     */
    _updateProgress(step, message, detail) {
        const label = document.getElementById('progress-label');
        const value = document.getElementById('progress-value');
        const fill = document.getElementById('progress-fill');

        label.textContent = message;

        if (detail && detail.total > 0) {
            const pct = Math.round((detail.completed / detail.total) * 100);
            value.textContent = `${pct}%`;
            fill.style.width = `${pct}%`;
        }

        if (step === 'done') {
            value.textContent = '100%';
            fill.style.width = '100%';
        }
    }

    /**
     * 세무법인 양식 Excel 내보내기
     */
    _exportTaxForm() {
        if (!this.calcResult) {
            this._showToast('먼저 계산을 완료해주세요.', 'error');
            return;
        }

        const userInfo = {
            name: document.getElementById('input-name')?.value || '',
            birthdate: document.getElementById('input-birthdate')?.value || '',
            phone: document.getElementById('input-phone')?.value || '',
        };

        try {
            const filename = Exporter.exportTaxFormExcel(this.calcResult, userInfo);
            this._showToast(`${filename} 다운로드 완료`, 'success');
        } catch (err) {
            this._showToast(`Excel 생성 오류: ${err.message}`, 'error');
        }
    }

    /**
     * 워크플로 스텝 UI 업데이트
     */
    _updateStepUI(stepNum) {
        this.currentStep = stepNum;
        for (let i = 1; i <= 4; i++) {
            const el = document.getElementById(`step-${i}`);
            if (!el) continue;
            el.classList.remove('active', 'completed');
            if (i < stepNum) el.classList.add('completed');
            else if (i === stepNum) el.classList.add('active');
        }
    }

    /**
     * 전체 초기화
     */
    _resetAll() {
        this.uploadedFiles = [];
        this.allTrades = [];
        this.calcResult = null;

        // UI 초기화
        document.getElementById('file-list').innerHTML = '';
        document.getElementById('upload-zone').style.borderColor = '';
        document.getElementById('section-parse-results').classList.remove('visible');
        document.getElementById('section-fx-progress').classList.remove('visible');
        document.getElementById('section-dashboard').classList.remove('visible');
        document.getElementById('section-export').classList.remove('visible');

        document.getElementById('file-input').value = '';

        const btnCalc = document.getElementById('btn-calculate');
        btnCalc.disabled = true;
        btnCalc.innerHTML = '📊 양도소득세 계산 시작';

        this._updateStepUI(1);
        this._showToast('초기화 완료', 'info');
    }

    /**
     * 토스트 알림 표시
     */
    _showToast(message, type = 'info') {
        const container = document.getElementById('toast-container');
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;

        const icons = {
            success: '✓',
            error: '✕',
            warning: '⚠',
            info: 'ℹ',
        };

        toast.innerHTML = `<span>${icons[type] || 'ℹ'}</span><span>${App.escapeHTML(message)}</span>`;
        container.appendChild(toast);

        setTimeout(() => {
            toast.classList.add('toast-exit');
            setTimeout(() => toast.remove(), 300);
        }, 4000);
    }
}

// 앱 초기화
document.addEventListener('DOMContentLoaded', () => {
    window.app = new App();

    // 과세연도 변경 시 파싱 결과 다시 렌더링
    document.getElementById('tax-year-select')?.addEventListener('change', () => {
        if (window.app.allTrades.length > 0) {
            window.app._renderParseResults();
            // 기존 계산 결과 초기화
            if (window.app.calcResult) {
                document.getElementById('section-dashboard').classList.remove('visible');
                document.getElementById('section-export').classList.remove('visible');
                window.app.calcResult = null;
                const btnCalc = document.getElementById('btn-calculate');
                btnCalc.disabled = false;
                btnCalc.innerHTML = '📊 양도소득세 계산 시작';
                window.app._showToast('과세연도가 변경되었습니다. 다시 계산해주세요.', 'info');
            }
        }
    });
});
