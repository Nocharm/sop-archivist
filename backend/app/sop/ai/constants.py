"""AI 층의 수치 — 호출 재시도와 응답 글자 상한."""

AI_CALL_ATTEMPTS = 3  # AI 호출 한 번의 총 시도 수
AI_RETRY_DELAYS = (1.0, 3.0)  # 재시도 사이 대기(초) — 길이는 AI_CALL_ATTEMPTS-1
MAX_AI_TEXT_CHARS = 20000  # AI 응답 글자 한 칸의 상한
