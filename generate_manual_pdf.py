# -*- coding: utf-8-sig -*-
"""IBKR 해외주식 양도소득세 계산기 v2 - 상세 사용설명서 PDF 생성"""

import os
from fpdf import FPDF

FONT_DIR = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts")

class ManualPDF(FPDF):
    def __init__(self):
        super().__init__()
        # 한글 폰트 등록
        self.add_font("Malgun", "", os.path.join(FONT_DIR, "malgun.ttf"), uni=True)
        self.add_font("Malgun", "B", os.path.join(FONT_DIR, "malgunbd.ttf"), uni=True)
        self.set_auto_page_break(auto=True, margin=20)

    def header(self):
        if self.page_no() > 1:
            self.set_font("Malgun", "B", 8)
            self.set_text_color(120, 120, 120)
            self.cell(0, 8, "IBKR 해외주식 양도소득세 계산기 v2  |  사용설명서", align="C")
            self.ln(4)
            self.set_draw_color(200, 200, 200)
            self.line(10, self.get_y(), 200, self.get_y())
            self.ln(6)

    def footer(self):
        self.set_y(-15)
        self.set_font("Malgun", "", 8)
        self.set_text_color(150, 150, 150)
        self.cell(0, 10, f"- {self.page_no()} -", align="C")

    def chapter_title(self, num, title):
        self.set_font("Malgun", "B", 16)
        self.set_text_color(10, 14, 26)
        self.cell(0, 12, f"{num}. {title}", ln=True)
        self.set_draw_color(240, 185, 11)
        self.set_line_width(0.8)
        self.line(10, self.get_y(), 100, self.get_y())
        self.set_line_width(0.2)
        self.ln(6)

    def section_title(self, title):
        self.set_font("Malgun", "B", 12)
        self.set_text_color(50, 50, 50)
        self.cell(0, 10, title, ln=True)
        self.ln(2)

    def body_text(self, text):
        self.set_font("Malgun", "", 10)
        self.set_text_color(30, 30, 30)
        self.multi_cell(0, 6, text)
        self.ln(3)

    def bullet_list(self, items):
        self.set_font("Malgun", "", 10)
        self.set_text_color(30, 30, 30)
        for item in items:
            self.cell(5)
            self.cell(5, 6, "\u2022")
            self.multi_cell(0, 6, item)
            self.ln(1)
        self.ln(2)

    def numbered_list(self, items):
        self.set_font("Malgun", "", 10)
        self.set_text_color(30, 30, 30)
        for i, item in enumerate(items, 1):
            self.cell(5)
            self.set_font("Malgun", "B", 10)
            self.cell(8, 6, f"{i}.")
            self.set_font("Malgun", "", 10)
            self.multi_cell(0, 6, item)
            self.ln(1)
        self.ln(2)

    def info_box(self, title, text):
        self.set_fill_color(240, 248, 255)
        self.set_draw_color(59, 130, 246)
        self.set_font("Malgun", "B", 10)
        self.set_text_color(30, 80, 160)
        x = self.get_x()
        y = self.get_y()
        self.rect(10, y, 190, 8 + len(text.split('\n')) * 6, style="DF")
        self.set_xy(15, y + 2)
        self.cell(0, 6, title)
        self.set_xy(15, y + 8)
        self.set_font("Malgun", "", 9)
        self.set_text_color(50, 50, 50)
        self.multi_cell(180, 5, text)
        self.ln(4)

    def warning_box(self, text):
        self.set_fill_color(255, 250, 230)
        self.set_draw_color(240, 185, 11)
        y = self.get_y()
        lines = text.split('\n')
        box_h = max(12, 4 + len(lines) * 6)
        self.rect(10, y, 190, box_h, style="DF")
        self.set_xy(15, y + 2)
        self.set_font("Malgun", "B", 9)
        self.set_text_color(180, 130, 0)
        self.multi_cell(180, 5, text)
        self.set_y(y + box_h + 3)
        self.ln(2)


def create_manual():
    pdf = ManualPDF()

    # ===== 표지 =====
    pdf.add_page()
    pdf.ln(50)
    pdf.set_font("Malgun", "B", 28)
    pdf.set_text_color(10, 14, 26)
    pdf.cell(0, 15, "IBKR 해외주식", align="C", ln=True)
    pdf.cell(0, 15, "양도소득세 계산기 v2", align="C", ln=True)
    pdf.ln(8)
    pdf.set_draw_color(240, 185, 11)
    pdf.set_line_width(1.5)
    pdf.line(60, pdf.get_y(), 150, pdf.get_y())
    pdf.set_line_width(0.2)
    pdf.ln(12)
    pdf.set_font("Malgun", "", 14)
    pdf.set_text_color(100, 100, 100)
    pdf.cell(0, 10, "상세 사용설명서", align="C", ln=True)
    pdf.ln(5)
    pdf.set_font("Malgun", "", 11)
    pdf.cell(0, 8, "Interactive Brokers 거래내역 기반", align="C", ln=True)
    pdf.cell(0, 8, "한국 세법 준거 자동 세금 계산", align="C", ln=True)
    pdf.ln(30)
    pdf.set_font("Malgun", "", 9)
    pdf.set_text_color(150, 150, 150)
    pdf.cell(0, 6, "Version 2.0  |  2026", align="C", ln=True)

    # ===== 목차 =====
    pdf.add_page()
    pdf.set_font("Malgun", "B", 20)
    pdf.set_text_color(10, 14, 26)
    pdf.cell(0, 15, "목차", ln=True)
    pdf.ln(5)
    toc_items = [
        ("1", "소개 및 개요", "3"),
        ("2", "시작하기: 접속 방법", "4"),
        ("3", "Step 1: 설정 및 파일 업로드", "5"),
        ("4", "Step 2: 파싱 결과 확인", "7"),
        ("5", "Step 3: 환율 조회 및 FIFO 매칭", "8"),
        ("6", "Step 4: 결과 확인 및 내보내기", "9"),
        ("7", "세금 계산 원리 (소득세법 제97조)", "11"),
        ("8", "FIFO 선입선출법 상세 설명", "12"),
        ("9", "자주 묻는 질문 (FAQ)", "13"),
        ("10", "주의사항 및 면책조항", "15"),
    ]
    for num, title, page in toc_items:
        pdf.set_font("Malgun", "", 11)
        pdf.set_text_color(30, 30, 30)
        pdf.cell(10, 8, num + ".")
        pdf.cell(140, 8, title)
        pdf.set_text_color(100, 100, 100)
        pdf.cell(0, 8, page, align="R", ln=True)
    pdf.ln(10)

    # ===== 1. 소개 및 개요 =====
    pdf.add_page()
    pdf.chapter_title("1", "소개 및 개요")
    pdf.body_text(
        "본 도구는 Interactive Brokers(IBKR)를 통해 해외주식을 거래하는 한국 투자자를 위한 "
        "양도소득세 자동 계산기입니다. IBKR에서 다운로드한 거래내역 CSV 파일을 업로드하면, "
        "한국 세법(소득세법 제97조)에 따라 양도소득세를 자동으로 계산합니다."
    )
    pdf.section_title("주요 기능")
    pdf.bullet_list([
        "IBKR Activity Statement / Flex Query CSV 자동 파싱",
        "한국수출입은행 공식 매매기준율 자동 적용 (공휴일/주말 자동 보정)",
        "FIFO(선입선출법) 기반 정밀 매수-매도 매칭",
        "다중 파일 업로드 지원 (여러 연도 거래 병합)",
        "과세연도 선택 기능",
        "퍼스트원 세무법인 양식 호환 Excel 출력",
        "FIFO 상세 CSV 및 종목별 요약 CSV 내보내기",
        "종목별 손익 차트 시각화",
        "금융 데이터 서버 미저장 (개인정보 보호)",
    ])

    pdf.section_title("지원 환경")
    pdf.body_text(
        "웹 브라우저가 있는 모든 기기에서 사용 가능합니다. "
        "PC, 태블릿, 스마트폰 모두 지원하며, Chrome, Safari, Firefox, Edge 등 "
        "모던 브라우저에서 최적으로 동작합니다."
    )

    # ===== 2. 접속 방법 =====
    pdf.add_page()
    pdf.chapter_title("2", "시작하기: 접속 방법")
    pdf.body_text(
        "본 계산기는 클라우드에 배포되어 있어, 인터넷이 연결된 어떤 기기에서든 "
        "웹 브라우저를 통해 바로 사용할 수 있습니다."
    )
    pdf.section_title("접속 URL")
    pdf.set_font("Malgun", "B", 12)
    pdf.set_text_color(59, 130, 246)
    pdf.cell(0, 10, "https://spotty-boats-boil.loca.lt", ln=True)
    pdf.ln(3)
    pdf.set_text_color(30, 30, 30)
    pdf.body_text(
        "위 주소를 브라우저 주소창에 입력하면 바로 사용할 수 있습니다.\n"
        "※ localtunnel 보안 정책상, 최초 접속 시 호스트 IP 입력을 요구하는 화면이 나타날 수 있습니다. "
        "이때 아래의 터널 IP를 입력하고 제출(Submit)해 주세요.\n"
        "  - 터널 IP: 147.46.162.99"
    )

    pdf.section_title("사전 준비물")
    pdf.numbered_list([
        "IBKR 계좌의 거래내역 CSV 파일 (Activity Statement 또는 Flex Query)",
        "과세 대상 연도의 매수/매도 이력이 포함된 파일",
        "(권장) 이전 연도의 매수 이력도 함께 준비 - FIFO 매칭에 필요",
    ])

    pdf.section_title("IBKR에서 거래내역 다운로드 방법")
    pdf.body_text("방법 1: Activity Statement (기본)")
    pdf.numbered_list([
        "IBKR Client Portal 로그인",
        "Performance & Reports > Statements 메뉴 이동",
        "Activity Statement 선택, 기간을 설정",
        "Format: CSV 선택 후 다운로드",
    ])
    pdf.ln(2)
    pdf.body_text("방법 2: Flex Query (권장 - 더 정확한 파싱)")
    pdf.numbered_list([
        "IBKR Client Portal 로그인",
        "Performance & Reports > Flex Queries 메뉴 이동",
        "Trade Confirmation Flex Query 생성 또는 기존 쿼리 실행",
        "Trades 섹션 포함, 기간 설정 후 CSV로 다운로드",
    ])

    # ===== 3. Step 1 =====
    pdf.add_page()
    pdf.chapter_title("3", "Step 1: 설정 및 파일 업로드")

    pdf.section_title("3-1. 과세연도 선택")
    pdf.body_text(
        "화면 상단의 '과세연도 선택' 드롭다운에서 세금을 계산할 연도를 선택합니다. "
        "예를 들어 2026년 5월에 확정신고를 한다면 '2025년'을 선택하거나, 현재 연도(2026년)를 선택하여 중간 가계산(시뮬레이션)을 해볼 수 있습니다. "
        "선택한 연도에 발생한 매도 거래만 과세 대상으로 계산됩니다."
    )

    pdf.section_title("3-2. 개인정보 입력 (선택)")
    pdf.body_text(
        "성명, 생년월일, 휴대폰번호를 입력하면 세무법인 양식 Excel에 자동 반영됩니다. "
        "이 정보는 서버에 전송되지 않으며, 브라우저에서만 처리됩니다."
    )

    pdf.section_title("3-3. 파일 업로드")
    pdf.body_text(
        "중앙의 업로드 영역에 CSV 파일을 드래그 & 드롭하거나 클릭하여 선택합니다."
    )
    pdf.bullet_list([
        "여러 파일을 동시에 업로드할 수 있습니다 (다중 연도 지원)",
        "지원 형식: .csv, .txt",
        "같은 파일을 중복 업로드하면 자동으로 감지하여 무시합니다",
        "파일 간 중복 거래도 자동으로 제거됩니다",
    ])

    pdf.warning_box(
        "중요: FIFO 계산의 정확도를 높이려면, 과세 대상 연도뿐만 아니라 "
        "이전 연도의 매수 거래가 포함된 파일도 함께 업로드하세요. "
        "예를 들어 2024년도 세금을 계산한다면, 2022~2024년 전체 기간의 "
        "거래 파일을 모두 올리는 것이 이상적입니다."
    )

    pdf.section_title("3-4. 업로드된 파일 관리")
    pdf.body_text(
        "업로드된 파일은 업로드 영역 아래에 목록으로 표시됩니다. "
        "각 파일의 파일명, 크기, 파싱된 거래 건수, 파싱 형식이 표시됩니다. "
        "파일 옆의 X 버튼으로 개별 삭제가 가능하며, 2개 이상일 때 '전체 삭제' 버튼이 나타납니다."
    )

    # ===== 4. Step 2 =====
    pdf.add_page()
    pdf.chapter_title("4", "Step 2: 파싱 결과 확인")
    pdf.body_text(
        "파일 업로드가 완료되면 자동으로 파싱된 거래 내역이 테이블로 표시됩니다."
    )

    pdf.section_title("테이블 컬럼 설명")
    pdf.bullet_list([
        "종목: 주식 티커 심볼 (예: AAPL, MSFT)",
        "구분: 매수(BUY) 또는 매도(SELL)",
        "거래일: 거래가 체결된 날짜 (YYYY-MM-DD)",
        "수량: 거래 주식 수량",
        "가격 (USD): 주당 체결 가격 (미국 달러)",
        "수수료 (USD): IBKR 수수료 (절대값)",
        "대상: 과세 대상 여부",
    ])

    pdf.section_title("과세 대상 표시 기호")
    pdf.bullet_list([
        "● 대상 (초록색): 선택한 과세연도의 매도 거래. 양도소득세 계산에 포함됩니다.",
        "○ 제외 (회색): 다른 연도의 매도 거래. FIFO 큐 업데이트에만 사용됩니다.",
        "FIFO (회색): 매수 거래. FIFO 큐에 추가되어 매도 시 매칭됩니다.",
    ])

    pdf.body_text(
        "파싱 요약에서 총 거래 건수, 매수/매도 비율, 종목 수, 과세 대상 매도 건수를 확인할 수 있습니다. "
        "과세 대상 매도 건이 0건이면 계산 버튼이 비활성화되며, 다른 연도를 선택하라는 안내가 표시됩니다."
    )

    # ===== 5. Step 3 =====
    pdf.add_page()
    pdf.chapter_title("5", "Step 3: 환율 조회 및 FIFO 매칭")
    pdf.body_text(
        "'양도소득세 계산 시작' 버튼을 클릭하면, 다음 과정이 자동으로 진행됩니다:"
    )
    pdf.numbered_list([
        "거래 날짜 추출: 모든 거래의 매수일/매도일에서 고유 날짜를 추출합니다.",
        "환율 일괄 조회: 한국수출입은행 API를 통해 각 날짜의 USD/KRW 매매기준율을 조회합니다.",
        "FIFO 매칭: 선입선출법에 따라 매수-매도를 매칭하고 양도소득을 계산합니다.",
    ])

    pdf.section_title("환율 조회 특이사항")
    pdf.bullet_list([
        "주말/공휴일: 환율 데이터가 없는 날은 자동으로 직전 영업일 환율을 적용합니다.",
        "캐시: 같은 세션 내에서 동일 날짜의 환율은 재조회하지 않습니다.",
        "프로그레스 바: 조회 진행 상황이 실시간으로 표시됩니다.",
    ])

    # ===== 6. Step 4 =====
    pdf.add_page()
    pdf.chapter_title("6", "Step 4: 결과 확인 및 내보내기")

    pdf.section_title("6-1. KPI 카드")
    pdf.body_text("계산이 완료되면 5개의 핵심 지표가 카드 형태로 표시됩니다:")
    pdf.bullet_list([
        "총 양도가액: 매도로 받은 총 금액 (KRW 환산)",
        "총 취득가액: 매수에 사용한 총 금액 (KRW 환산)",
        "양도소득금액: 양도가액 - 취득가액 - 필요경비",
        "환율 영향: 환율 변동으로 인한 손익 영향분",
        "예상 세액: (양도소득금액 - 250만원 기본공제) x 22%",
    ])

    pdf.section_title("6-2. 종목별 차트")
    pdf.body_text(
        "종목별 양도소득금액과 환율 영향을 막대 차트로 시각화합니다. "
        "이익은 초록색, 손실은 빨간색으로 표시됩니다."
    )

    pdf.section_title("6-3. FIFO 매칭 상세 내역")
    pdf.body_text(
        "'FIFO 매칭 상세 내역' 접이식 패널을 열면 각 매수-매도 매칭의 상세 정보를 확인할 수 있습니다. "
        "매수일, 매수가, 매수환율, 취득가액, 매도일, 매도가, 매도환율, 양도가액, 손익이 표시됩니다."
    )

    pdf.section_title("6-4. 미매도 잔고")
    pdf.body_text(
        "'미매도 잔고' 패널에서는 FIFO 기준 현재 보유 중인 주식의 매수 원가 정보를 확인할 수 있습니다. "
        "이 정보는 다음 연도 세금 계산의 기초 자료가 됩니다."
    )

    pdf.section_title("6-5. 내보내기")
    pdf.body_text("3가지 형식으로 결과를 내보낼 수 있습니다:")
    pdf.numbered_list([
        "세무법인 양식 Excel: 퍼스트원 세무법인의 양식과 호환되는 .xlsx 파일. "
        "성명/생년월일/연락처가 자동 반영되며, 안내/계산내역/FIFO상세/요약 4개 시트로 구성됩니다.",
        "FIFO 상세 CSV: 모든 매수-매도 매칭의 상세 데이터. 감사 추적 및 검증용.",
        "종목별 요약 CSV: 종목별 총 양도소득금액 요약 보고서.",
    ])

    # ===== 7. 세금 계산 원리 =====
    pdf.add_page()
    pdf.chapter_title("7", "세금 계산 원리 (소득세법 제97조)")

    pdf.section_title("기본 공식")
    pdf.body_text("양도소득금액 = 양도가액(KRW) - 취득가액(KRW) - 필요경비(KRW)")
    pdf.ln(2)

    pdf.section_title("각 항목의 의미")
    pdf.bullet_list([
        "양도가액: 매도 주당가격 x 매도수량 x 매도일 매매기준율 (KRW)",
        "취득가액: 매수 주당가격 x 매수수량 x 매수일 매매기준율 (KRW)",
        "필요경비: (매수수수료 x 매수환율) + (매도수수료 x 매도환율) (KRW)",
    ])

    pdf.section_title("환율 적용 규정")
    pdf.body_text(
        "한국 세법상 해외주식의 양도소득세는 실제 환전 여부와 무관하게, "
        "매수일의 매매기준율로 취득가액을, 매도일의 매매기준율로 양도가액을 "
        "각각 원화로 환산하여 계산합니다. 매매기준율은 한국수출입은행이 "
        "매 영업일 고시하는 공식 환율입니다."
    )

    pdf.section_title("세액 계산")
    pdf.body_text(
        "과세표준 = 양도소득금액 - 기본공제(250만원)\n"
        "예상 세액 = 과세표준 x 22% (양도소득세 20% + 지방소득세 2%)\n\n"
        "양도소득금액이 250만원 이하이면 세금이 없습니다."
    )

    # ===== 8. FIFO 설명 =====
    pdf.add_page()
    pdf.chapter_title("8", "FIFO 선입선출법 상세 설명")
    pdf.body_text(
        "FIFO(First-In, First-Out)는 '먼저 매수한 주식을 먼저 매도한 것으로 간주'하는 "
        "매매 매칭 방식입니다. 한국 세법상 해외주식의 양도소득 계산에 적용됩니다."
    )

    pdf.section_title("예시")
    pdf.body_text(
        "1월: AAPL 10주 매수 @$150\n"
        "3월: AAPL 20주 매수 @$170\n"
        "6월: AAPL 15주 매도 @$200\n\n"
        "FIFO 매칭 결과:\n"
        "  - 매칭 1: 1월 매수분 10주 x ($200-$150) = $500 이익\n"
        "  - 매칭 2: 3월 매수분  5주 x ($200-$170) = $150 이익\n"
        "  - 3월 매수분 잔여: 15주 (미매도 잔고)"
    )

    pdf.section_title("과세연도 필터링")
    pdf.body_text(
        "과세연도를 선택하면, 해당 연도의 매도 거래만 과세 대상으로 계산됩니다. "
        "그러나 모든 연도의 매수 거래는 FIFO 큐에 포함됩니다. "
        "이전 연도의 매도도 FIFO 큐에서 수량을 차감하지만, 결과에는 포함되지 않습니다."
    )

    pdf.warning_box(
        "다중 연도 팁: 정확한 FIFO 매칭을 위해 이전 연도의 매수/매도 이력이 "
        "포함된 파일도 함께 업로드하세요. 매수 이력이 누락되면 '매수 잔고 부족' "
        "경고가 발생하며, 해당 매도 건의 취득가액이 정확히 계산되지 않을 수 있습니다."
    )

    # ===== 9. FAQ =====
    pdf.add_page()
    pdf.chapter_title("9", "자주 묻는 질문 (FAQ)")

    faq = [
        ("IBKR 이외의 증권사도 사용 가능한가요?",
         "현재는 IBKR의 Activity Statement 및 Flex Query CSV 형식만 지원합니다. "
         "다른 증권사의 파일은 IBKR 형식에 맞게 변환해야 합니다."),

        ("여러 연도의 파일을 동시에 올려도 되나요?",
         "네, 반드시 그렇게 하시는 것을 권장합니다. 2022~2026년 거래 파일을 모두 올리면 "
         "FIFO 매칭이 가장 정확합니다. 중복 거래는 자동으로 제거됩니다."),

        ("환율이 조회되지 않는 날이 있으면 어떻게 되나요?",
         "주말이나 공휴일의 경우 자동으로 직전 영업일(최대 7일 전)의 환율이 적용됩니다. "
         "7일 내에도 환율 데이터가 없으면 경고 메시지가 표시됩니다."),

        ("계산 결과를 세무사에게 직접 제출해도 되나요?",
         "네, '세무법인 양식 Excel' 버튼으로 다운로드한 .xlsx 파일을 그대로 제출할 수 있습니다. "
         "퍼스트원 세무법인의 양식과 호환됩니다."),

        ("내 거래 데이터가 서버에 저장되나요?",
         "아니요. 모든 데이터 처리는 브라우저에서 이루어지며, 서버에는 환율 조회 요청만 전송됩니다. "
         "거래내역, 개인정보는 서버에 일절 저장되지 않습니다."),

        ("주식 외의 자산(옵션, 선물 등)도 계산 가능한가요?",
         "현재는 주식(Stocks/STK)만 지원합니다. 옵션, 선물, 채권 등 다른 자산 유형은 "
         "자동으로 필터링되어 제외됩니다."),

        ("양도소득이 마이너스(손실)이면 어떻게 되나요?",
         "해외주식 양도 손실은 같은 연도의 해외주식 양도 이익과 상계할 수 있습니다. "
         "최종 양도소득금액이 음수이면 세금은 0원입니다."),

        ("소수점 계산이 정확한가요?",
         "모든 금액 계산에 Decimal.js 라이브러리를 사용하여 부동소수점 오차를 완전히 방지합니다. "
         "KRW 환산은 원 단위까지 정확합니다."),
    ]

    for q, a in faq:
        pdf.set_font("Malgun", "B", 10)
        pdf.set_text_color(10, 14, 26)
        pdf.cell(5)
        pdf.cell(0, 7, f"Q: {q}", ln=True)
        pdf.set_font("Malgun", "", 10)
        pdf.set_text_color(60, 60, 60)
        pdf.cell(5)
        pdf.multi_cell(180, 6, f"A: {a}")
        pdf.ln(4)

    # ===== 10. 주의사항 =====
    pdf.add_page()
    pdf.chapter_title("10", "주의사항 및 면책조항")

    pdf.section_title("면책조항")
    pdf.body_text(
        "이 도구의 계산 결과는 참고용이며, 최종 세금 신고는 반드시 세무 전문가와 상담하세요. "
        "본 도구의 사용으로 인한 세금 신고 오류, 누락, 가산세 등에 대해 개발자는 어떠한 법적 "
        "책임도 지지 않습니다."
    )

    pdf.section_title("주의사항")
    pdf.bullet_list([
        "본 계산기는 한국 소득세법 제97조에 근거하여 설계되었으며, 법률 변경 시 업데이트가 필요합니다.",
        "환율은 한국수출입은행의 매매기준율(deal_bas_r)을 사용합니다.",
        "FIFO 선입선출법을 적용합니다. 이동평균법 등 다른 방식은 지원하지 않습니다.",
        "주식 분할(Stock Split), 합병(Merger), 무상증자 등의 기업행동(Corporate Action)은 "
        "IBKR의 거래내역에 반영된 대로 처리됩니다. 별도 보정은 하지 않습니다.",
        "배당소득세는 별도 계산이 필요하며, 이 도구에서는 다루지 않습니다.",
    ])

    pdf.section_title("기술 정보")
    pdf.bullet_list([
        "환율 출처: 한국수출입은행 Open API (매매기준율)",
        "계산 정밀도: Decimal.js (부동소수점 오차 방지)",
        "매칭 방식: FIFO (First-In, First-Out) 선입선출법",
        "데이터 보안: 서버에 거래 데이터 미저장 (Stateless)",
        "오픈소스: https://github.com/charlotte-shin-art/ibkr-tax-calculator",
    ])

    # 저장
    output_path = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                               "IBKR_양도소득세_계산기_사용설명서_v2.pdf")
    pdf.output(output_path)
    print(f"PDF 생성 완료: {output_path}")
    return output_path


if __name__ == "__main__":
    create_manual()
