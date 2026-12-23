"""AI 층의 수치 — 호출 재시도와 응답 글자 상한."""

AI_CALL_ATTEMPTS = 3  # AI 호출 한 번의 총 시도 수
AI_RETRY_DELAYS = (1.0, 3.0)  # 재시도 사이 대기(초) — 길이는 AI_CALL_ATTEMPTS-1
MAX_AI_TEXT_CHARS = 20000  # AI 응답 글자 한 칸의 상한
AI_POLL_SECONDS = 2.0  # 실행기가 빈 큐를 다시 보는 간격(초) — 짧으면 DB를 자주 묻고, 길면 쌓인 작업이 늦게 돈다
MAX_JOB_ATTEMPTS = 3  # 프로세스가 끊겨 회수된 작업을 다시 꺼내는 횟수 상한 — 넘으면 interrupted로 실패한다
AI_FAILED_RETRY_SECONDS = 300  # 실패한 묶음을 추천 요청이 다시 쌓기까지 기다리는 시간(초) — 짧으면 꺼진 AI에 같은 작업을 되풀이한다
# 요청이 거절된 실패(client_error)가 이어질 때의 기다림(초) — 같은 요청은 같은 거절을 받기 쉬워 갈수록 드물게 다시 묻는다. 끝까지 막지는 않는다(붐벼서 난 429나
# 관리자가 고친 설정은 다음 차례에 풀린다). 마지막 값이 되풀이된다
AI_CLIENT_ERROR_WAITS = (AI_FAILED_RETRY_SECONDS, 600, 1200, 2400, 3600)
REASK_KEY = "reask"  # 작업 payload 열쇠 — 답에서 빠진 문단만 다시 묻는 작업(한 번뿐, section_rank_job.apply)
# 작업 payload 열쇠 — 실행 때 부른 모델: load가 차례의 첫 모델을 적고(llm.resolve_job_plan), 답이 오면 실제로 답한 모델로 고친다(llm.note_job_answer).
# 상단 바 목록이 먼저 읽고, 다시 쌓을 때는 베끼지 않는다
CALLED_MODEL_KEY = "called_model"
SWITCHED_FROM_KEY = "switched_from"  # 작업 payload 열쇠 — 답하지 못해(또는 꺼져 있어) 넘긴 모델. 넘기지 않았으면 없다
TRIED_MODELS_KEY = "tried_models"  # 작업 payload 열쇠 — 실패한 작업이 차례로 불러 본 모델(모두 답하지 않았다)
# 다음 모델로 넘기는 실패 — 모델 · 서버 쪽 사정. client_error · invalid_reply · config는 같은 요청이 다른 모델에서도 같은 결과라 넘기지 않는다
AI_FALLOVER_CODES = frozenset({"timeout", "server_error", "connection"})
AI_JOB_TOTAL_SECONDS = 240.0  # 작업 하나(AI 순위 · AI로 쓰기)가 모델을 넘겨 가며 기다리는 전체 상한(초) — 모델 수만큼 곱해지지 않게(사용자 결정 2026-12-16)
AI_MIN_CALL_SECONDS = 3.0  # 남은 시간이 이보다 짧으면 그 모델은 부르지 않는다(초) — 보내자마자 끊길 호출을 만들지 않는다
