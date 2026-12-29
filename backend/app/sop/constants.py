"""SOP 섹션 매핑의 코드 값 — DB CHECK, 검증, 화면 표시가 모두 이 튜플을 단일 소스로 쓴다."""

MEMBER_ROLES = ("owner", "editor")  # 묶음 구성원 역할 — 화면 순서도 이 차례(owner 먼저)
OWNER_ROLE, EDITOR_ROLE = MEMBER_ROLES
OUTPUT_LANGS = ("ko", "en")  # 묶음을 만들 때 한 번 고르는 출력 언어 — 화면과 Excel이 이 한 세트만 보인다(만든 뒤 바꾸지 않는다)
LANGUAGE_LAYOUTS = ("ko_en_interleaved", "ko_en_separate", "en_only", "ko_only")
BLOCK_PARTS = ("body", "header", "footer", "footnote", "endnote", "textbox")
BLOCK_KINDS = ("paragraph", "table_cell", "figure")
# 글머리 기호 줄의 깊이는 0~2 세 단계(• ○ ▪) — 번호 칸(numbering)이 기호를 번호와 가른다
BULLET_SYMBOLS = ("•", "○", "▪")
DOC_SIDES = ("asis", "tobe")  # 문서가 놓인 쪽 — As-is(옛 SOP) · To-be(새 SOP · WI)
ASIS_SIDE, TOBE_SIDE = DOC_SIDES
DOC_KINDS = ("SOP", "WI", "other")  # 문서 종류 — To-be는 Excel의 문서 칸이 쓰고, As-is도 담아 둔다
DOC_STATUSES = ("ready", "rejected", "failed")  # 업로드 결과 — rejected는 받지 않는 파일, failed는 추출이 끝나지 못함
# --- As-is 줄 · 번호 묶음(N03) ---
# 줄 종류 — 칸 줄은 v1의 cell_sentence, table은 데이터 표 자리(글 없음, 캡션 · 잡음이 표를 따르는 데 쓴다)
LINE_KINDS = ("heading", "sentence", "cell", "figure", "caption", "table")
LINE_LANGS = ("ko", "en", "neutral")  # 줄 언어 — 숫자 · 기호뿐인 줄은 neutral
# 번호 칸 출처 — auto(Word 자동 번호) · typed(타자 번호) · cell(띠 표 · 번호 칸) · pair(번역 조항이 물려받음)
NUMBER_SOURCES = ("auto", "typed", "cell", "pair")
# 표 읽는 방식 — paragraphs(칸 안 문단마다 한 줄) · rows(행마다 한 줄, 칸 글을 " | "로 이음) · heading(띠 표, 제목 줄 하나)
TABLE_READ_AS = ("paragraphs", "rows", "heading")
# 본문 흐름 밖의 부분 — 추출기가 머리말 · 꼬리말 · 각주 · 미주를 본문 뒤에 읽어 둔다. 묶음에 들지 않는다(문서 끝 묶음에 붙거나
# 그 안 "1.0" 칸이 묶음을 열지 않게). 각주 글은 그래서 어느 묶음 · Excel에도 가지 않는다(with_hidden 보기에만)
OUTSIDE_FLOW_PARTS = ("header", "footer", "footnote", "endnote")
# --- 한 문단 모델(2026-12-10 설계 — doc_lines · doc_paragraphs · line_tables · structure_edits, 리비전 0016) ---
# 문단 label의 꼴(paragraphs.read_paragraph_head) — Excel Step No. 꼴을 label 글에서 다시 짐작하지 않으려고 문단에 함께 저장한다.
# 값을 더하면 CHECK ck_doc_paragraphs_label_kind를 넓히는 리비전도
# table · figure는 오브젝트 문단(0018 — 사람이 줄 범위로 만든 표 · 그림, 이름은 doc_paragraphs.name)
PARAGRAPH_LABEL_KINDS = ("clause", "chapter", "step", "letter", "front_number", "appendix", "title", "none", "table", "figure")
PARAGRAPH_LABEL_MAX = 100  # doc_paragraphs.label 글자 수 — 번호(9마디 · 4자리) · "Document Relationships" · "Appendix n"이 든다
LINE_NUMBER_MAX = 40  # doc_lines.number 글자 수 — 파서가 이 길이에서 자른다(postgres는 넘는 값을 거절한다). 늘리면 칸을 넓히는 리비전도
# 구조 조작의 종류(structure_edits.op) — 기록 하나가 되돌리기 한 번이다(스텝 4 paragraph_edit). 값을 더하면 CHECK를 넓히는 리비전도
STRUCTURE_EDIT_OPS = (
    "new_paragraph", "attach_up", "send_down", "hide", "show", "split_line", "join_next", "read_table", "make_object", "release_object",
    "rename",
)
OBJECT_NAME_MAX = 80  # doc_paragraphs.name 글자 수 — "Table 12 (Reagent list)"처럼 번호 뒤 짧은 설명까지
# Bundle 초기화의 단계(bundle_reset) — 뒤의 것이 앞의 것을 품는다: 매핑 → 문단 손질까지 → 숨김까지. 값을 더하면 CHECK를 넓히는 리비전도
RESET_LEVELS = ("mappings", "edits", "all")
# --- 매핑(N09) ---
# As-is 쪽 대상 — 아래 것이 이긴다(줄 > 문단 > 문서, mapping_rules.resolve_targets). 차례는 넓은 것부터. 값을 바꾸면 CHECK 리비전도
# 뒤의 둘은 As-is가 아니라 To-be 문단에 건 표시다(0023, 새로 더함 설계 §4) — added는 Excel에 실은 것, no_row는 뺀 것. 매핑을 읽는 곳은
# tobe_marks.is_asis_row()로 거른다
MAPPING_SOURCE_KINDS = ("document", "paragraph", "line", "added", "no_row")
ASIS_SOURCE_KINDS = MAPPING_SOURCE_KINDS[:3]
SOURCE_DOCUMENT, SOURCE_PARAGRAPH, SOURCE_LINE = ASIS_SOURCE_KINDS
MARK_KINDS = MAPPING_SOURCE_KINDS[3:]
MARK_ADDED, MARK_NO_ROW = MARK_KINDS
# To-be 쪽 대상 — 문단(어느 level이든) · Deleted(삭제) · 줄(0019, 줄 단위 매핑 설계 §5.1 — 줄의 문단은 읽을 때 찾는다). deleted는 그
# 대상의 하나뿐인 행이다. 범위 밖은 매핑이 아니라 숨김이다(N/A 대상은 0017이 없앰, 사용자 결정 2026-12-10). 값을 바꾸면 CHECK 리비전도
MAPPING_TARGET_KINDS = ("paragraph", "deleted", "line")
TARGET_PARAGRAPH, TARGET_DELETED, TARGET_LINE = MAPPING_TARGET_KINDS
# AI 예시의 To-be 대상 — 줄 대상은 그 줄의 문단으로 적는다(L-others)
EXAMPLE_TARGET_KINDS = (TARGET_PARAGRAPH, TARGET_DELETED)
# 사람이 무엇을 눌러 받았는지 — human(직접 고름) · recommended(추천) · ai(AI 순위 제안)
MAPPING_ORIGINS = ("human", "recommended", "ai")
ORIGIN_HUMAN, ORIGIN_RECOMMENDED, ORIGIN_AI = MAPPING_ORIGINS
# 사람이 "바뀌지 않음" 판정을 뒤집은 값(N10) — 뒤집지 않았으면 NULL
UNCHANGED_OVERRIDES = ("changed", "unchanged")
# As-is 문단 상태(mapping_rules.read_paragraph_state) — empty는 보이는 내용 줄이 없는 문단(진행 수 · Excel에서 빠진다)
PARAGRAPH_STATES = ("unassigned", "assigned", "split", "partial", "empty")
# --- 공장 · 기기 값(N07) ---
AXIS_KINDS = ("plant", "instrument")  # 값 목록의 종류 — 공장(Building 칸) · 기기(Manufacturer · Model Name 칸)
PLANT_KIND, INSTRUMENT_KIND = AXIS_KINDS
# 문서의 축 값이 어디서 왔는지 — template(To-be 표) · title(제목 · 파일 이름) · both · human(사람이 저장 — 자동 읽기가 덮지 않는다). 비면 NULL
AXIS_SOURCES = ("template", "title", "both", "human")
AXIS_RAW_MAX = 100  # 목록에 없는 표 값(날값)을 담는 글자 수 상한
# --- 템플릿 점수(N05) ---
TEMPLATE_KINDS = ("SOP", "WI", "general")  # 관리자가 올리는 공식 템플릿 종류 — 종류마다 가장 최근 것이 활성이다
# 문서 종류가 어디서 왔는지 — guess(업로드 때 짐작) · human(사람이 고침 — 다시 짐작하지 않는다)
KIND_SOURCES = ("guess", "human")
# 결과 표 · Excel의 행 묶기(사용자 결정 2026-12-30) — one: As-is 한 구간이 간 To-be를 한 행에, each: To-be 문단마다 한 행. 보내는 매핑과 글은 그대로다
ROW_LAYOUTS = ("one", "each")
ROW_LAYOUT_ONE, ROW_LAYOUT_EACH = ROW_LAYOUTS
# --- 아이콘 사전(N06) ---
ICON_ORIGINS = ("template", "admin")  # 사전 행이 어디서 왔는지 — template(공식 템플릿의 작은 그림 씨앗) · admin(관리자가 묶음 이름에서 올림)
ICON_ORIGIN_TEMPLATE, ICON_ORIGIN_ADMIN = ICON_ORIGINS
# 사전 행의 상태 — candidate(템플릿 씨앗, 관리자가 아직 올리지 않음) · active(사전 — 이름이 자동으로 붙는다) · dismissed(후보에서 뺌)
ICON_STATUSES = ("candidate", "active", "dismissed")
ICON_CANDIDATE, ICON_ACTIVE, ICON_DISMISSED = ICON_STATUSES
ICON_NAME_MAX = 100  # 아이콘 이름 글자 수 상한 — 칩 · 견줄 글 · Excel에 들어가는 짧은 이름
ICON_SAMPLE_MAX_BYTES = 64 * 1024  # 사전 행에 담는 그림 바이트 상한 — 넘으면 담지 않는다(그림은 묶음 문서 · 템플릿에서 다시 읽는다)
# --- AI 보조 순위(N12) ---
# 작업 종류 — section_rank(N08 후보의 순위를 사내 모델이 다시 매김). 새 종류는 여기와 HANDLERS(app/sop/ai/handlers.py) · 화면 이름(i18n ai.kind.<kind>)에 함께 더한다
# change_summary(한 Excel 행의 Change summary 글 여섯과 사유 제안)
AI_JOB_KINDS = ("section_rank", "change_summary")
AI_KIND_SECTION_RANK, AI_KIND_CHANGE_SUMMARY = AI_JOB_KINDS
# 작업 상태 — queued → running → done | failed | stale(입력이 바뀌어 쓰지 않음) | cancelled(묶음이 지워짐 등)
AI_JOB_STATUSES = ("queued", "running", "done", "failed", "stale", "cancelled")
AI_ACTIVE_STATUSES = ("queued", "running")
# 꺼내는 순서(작을수록 먼저) — 사람이 고른 묶음이 든 작업이 보이기만 하는 묶음의 미리 돌리기보다 먼저. 칸에 CHECK가 없어 값만 더한다
AI_PRIORITY_USER = 1
AI_PRIORITY_BACKGROUND = 5
# 예시(mapping_examples)가 어디서 왔는지 — bundle(묶음의 확정 매핑). 정답표 씨앗(seed)은 0016이 뺐다
EXAMPLE_SOURCES = ("bundle",)
(EXAMPLE_SOURCE_BUNDLE,) = EXAMPLE_SOURCES
# --- Change summary · Justification 두 칸(0020) ---
# 넣은 글이 어디서 왔나 — compare(비교에서) · ai · picklist · edited(넣은 글을 고침) · manual(처음부터 씀). 빈 글이면 빈 값
SUMMARY_SOURCES = ("compare", "ai", "picklist", "edited", "manual")
SUMMARY_COMPARE, SUMMARY_AI, SUMMARY_PICKLIST, SUMMARY_EDITED, SUMMARY_MANUAL = SUMMARY_SOURCES
SUMMARY_STYLES = ("brief", "itemized", "standard")  # AI 글의 세 꼴
NOT_APPLICABLE_TEXT = "N/A"  # 바뀌지 않은 행 채우기의 기본 글(사용자 결정 2026-12-29) — 말이 아니라 표시라 Pick list 후보 · AI 본보기로 모으지 않는다
# Pick list가 어느 칸의 것인가
PICK_FIELDS = ("justification", "change_summary")
PICK_JUSTIFICATION, PICK_CHANGE_SUMMARY = PICK_FIELDS
