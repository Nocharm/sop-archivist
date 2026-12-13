"""AI 모델 고르기 — 기능마다 쓸 채팅 모델의 판정 한 곳(G15). 목록은 env(AI_ENDPOINTS)에만, 켜짐 · 지정은 DB에."""

AI_MODEL_FEATURES = ("section_rank", "change_summary", "grant_ai")  # 모델을 고르는 기능 — 차례가 관리 화면 차례, 바꾸면 CHECK도(0027)
