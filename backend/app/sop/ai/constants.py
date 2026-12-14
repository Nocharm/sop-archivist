"""AI 층의 수치 — 호출 재시도와 응답 글자 상한."""

AI_CALL_ATTEMPTS = 3  # AI 호출 한 번의 총 시도 수
AI_RETRY_DELAYS = (1.0, 3.0)  # 재시도 사이 대기(초) — 길이는 AI_CALL_ATTEMPTS-1
MAX_AI_TEXT_CHARS = 20000  # AI 응답 글자 한 칸의 상한
AI_POLL_SECONDS = 2.0  # 실행기가 빈 큐를 다시 보는 간격(초) — 짧으면 DB를 자주 묻고, 길면 쌓인 작업이 늦게 돈다
MAX_JOB_ATTEMPTS = 3  # 프로세스가 끊겨 회수된 작업을 다시 꺼내는 횟수 상한 — 넘으면 interrupted로 실패한다
AI_FAILED_RETRY_SECONDS = 300  # 실패한 묶음을 추천 요청이 다시 쌓기까지 기다리는 시간(초) — 짧으면 꺼진 AI에 같은 작업을 되풀이한다
CALLED_MODEL_KEY = "called_model"  # 작업 payload 열쇠 — 실행(load) 때 실제로 푼 모델(llm.resolve_job_model). 상단 바 목록이 먼저 읽고, 다시 쌓을 때는 베끼지 않는다
