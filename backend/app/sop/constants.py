"""SOP 섹션 매핑의 코드 값 — DB CHECK, 검증, 화면 표시가 모두 이 튜플을 단일 소스로 쓴다."""

MEMBER_ROLES = ("owner", "editor")  # 묶음 구성원 역할 — 화면 순서도 이 차례(owner 먼저)
OWNER_ROLE, EDITOR_ROLE = MEMBER_ROLES
OUTPUT_LANGS = ("ko", "en")  # 묶음을 만들 때 한 번 고르는 출력 언어 — 화면과 Excel이 이 한 세트만 보인다(만든 뒤 바꾸지 않는다)
LANGUAGE_LAYOUTS = ("ko_en_interleaved", "ko_en_separate", "en_only", "ko_only")
BLOCK_PARTS = ("body", "header", "footer", "footnote", "endnote", "textbox")
BLOCK_KINDS = ("paragraph", "table_cell", "figure")
MAX_PAIR_SIDE = 3  # 한/영 짝 한쪽 최대 줄 수(작은 다대다) — segment의 조항 짝 짓기가 쓴다
# 글머리 기호 줄의 깊이는 0~2 세 단계(• ○ ▪) — 번호 칸(numbering)이 기호를 번호와 가른다
BULLET_SYMBOLS = ("•", "○", "▪")
DOC_SIDES = ("asis", "tobe")  # 문서가 놓인 쪽 — As-is(옛 SOP) · To-be(새 SOP · WI)
ASIS_SIDE, TOBE_SIDE = DOC_SIDES
DOC_KINDS = ("SOP", "WI", "other")  # 문서 종류 — To-be는 Excel의 문서 칸이 쓰고, As-is도 담아 둔다
DOC_STATUSES = ("ready", "rejected", "failed")  # 업로드 결과 — rejected는 받지 않는 파일, failed는 추출이 끝나지 못함
# To-be 마디의 수준 — WI는 chapter → step(n.m) → line(A · B · A-1), SOP는 clause(조항), 몸통 밖 부분과 부록은 part
TOBE_LEVELS = ("chapter", "step", "line", "clause", "part")
# To-be 줄의 종류 — key_point는 WI Chapter 표의 Key Point 행과 첫 단계 전까지의 행
TOBE_LINE_KINDS = ("sentence", "cell", "heading", "figure", "caption", "key_point")
