"""Application settings loaded from environment / .env."""

import re
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


# MAIL_DOMAIN 꼴 - 마디는 글자 · 숫자 · 하이픈, 점으로 잇고 마지막은 글자 둘 이상
_MAIL_LOCAL = re.compile(r"[A-Za-z0-9._-]+")  # 메일 앞부분으로 받는 아이디 꼴
_MAIL_DOMAIN = re.compile(r"[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Environment — 배포마다 달라지는 값. .env / docker-compose가 소스 오브 트루스.
    # 로컬 네이티브(Docker 없음)는 sqlite 파일로 무설정 실행, 서버 compose는 postgres로 오버라이드.
    database_url: str = "sqlite+aiosqlite:///./dev.db"

    # 인증 모드 — keycloak(운영 OIDC) | dev(로컬 우회). 비우면 dev.
    auth_mode: str = "dev"
    # 예: http://<keycloak-host>:8080/realms/<realm> (하드코딩 금지 — .env 경유)
    keycloak_issuer: str = ""
    # 토큰 aud 검증값. 비우면 aud 검증 생략 (Keycloak 기본 토큰은 aud=account 등 가변)
    keycloak_audience: str = ""
    # 프론트가 OIDC 클라이언트로 쓸 id — 비밀 아님(브라우저 노출값)
    keycloak_client_id: str = ""
    # dev 모드에서 X-Dev-User 헤더가 없을 때 쓰는 개발용 사용자 loginId
    dev_user: str = "dev.admin"
    # 시스템 관리자 loginId(콤마 구분). 권한 표와 무관하게 모든 권한을 갖는다.
    app_sysadmins: str = ""
    # dev 모드에서도 실제 권한 판정을 적용할지. 기본 False = dev 사용자는 전권(로컬 잠금 방지).
    dev_enforce_permissions: bool = False

    # 온프레미스 AI (OpenAI 호환 GPU 서버) — 로컬 기본 비활성, 서버 compose만 활성
    ai_enabled: bool = False
    ai_base_url: str = ""  # 예: http://<ai-host>:8000/v1
    ai_api_token: str = ""  # Bearer 토큰 (시크릿 — .env만, git 금지)
    ai_model: str = ""
    ai_timeout_seconds: int = 60  # 요청 타임아웃(초)
    # 응답 max_tokens 상한 — 사고(thinking) 토큰 포함. 너무 작으면 GLM이 빈 응답 반환(최대 사고 기준 ≥2000 권장)
    ai_max_tokens: int = 8000
    # 다중 엔드포인트+모델 — JSON 배열 [{"name","base_url","token","model","models"}]. .env에서 추가/삭제.
    # 비우면 위 단일 설정(AI_BASE_URL 등) 사용. 토큰은 시크릿이라 .env 전용.
    ai_endpoints: str = ""
    # AI 부하 가드 — 백엔드 전체 동시 AI 호출 상한(채팅 · 임베딩이 서버가 달라 저마다 이만큼)
    ai_max_concurrency: int = 4
    # 채팅 모델 주기 점검(사용자 결정 2026-12-16) — 이 간격(초)마다 모델마다 짧은 채팅 한 번. 연속 AI_HEALTH_FAIL_THRESHOLD번 실패하면 자동으로 끄고,
    # 자동으로 꺼진 모델이 연속 AI_HEALTH_OK_THRESHOLD번 답하면 다시 켠다(관리자가 끈 모델은 건드리지 않는다). 0이면 점검하지 않는다. AI_ENABLED일 때만 돈다
    ai_health_interval_seconds: int = 300
    ai_health_fail_threshold: int = 3  # 낮추면 잠깐의 끊김에도 꺼지고, 높이면 죽은 모델이 늦게 꺼진다(간격 × 이 값)
    ai_health_ok_threshold: int = 2  # 낮추면 깜빡이는 모델이 켜졌다 꺼졌다 한다
    # AI 보조 순위(N12) — 섹션 추천 후보의 순위를 사내 모델이 다시 매긴다. AI_ENABLED와 함께 참일 때만 작업을 쌓고 실행기를 띄운다.
    # 첫 운영 배포는 끈 채로 올리고 추천 점검 숫자를 본 뒤 켠다(D13)
    ai_section_rank_enabled: bool = False
    # AI 줄까지 고르기(사용자 결정 2026-12-15 줄 추천 Q6 B) — AI 보조 순위가 긴 후보 문단의 본문 줄도 골라 추천 카드의 근거 줄 · 줄 칸을 대신한다.
    # AI_SECTION_RANK_ENABLED와 함께 참일 때만. 켜고 끄면 입력 해시가 바뀌어 받아 둔 순위를 다시 묻는다. 로컬 Claude 중계로 잰 숫자를 보고 켠다
    ai_section_rank_lines_enabled: bool = False

    # 임베딩 서버(OpenAI 호환 /embeddings) — 채팅 서버와 주소·모델이 달라 AI_*와 따로 둔다. 로컬 기본 비활성
    embed_enabled: bool = False
    embed_base_url: str = ""  # 예: http://<embed-host>:8000/v1
    embed_api_token: str = ""  # Bearer 토큰 (시크릿 — .env만, git 금지)
    embed_model: str = ""

    # 사내 n8n HR 웹훅 — 사용자·조직도 단일 소스. 둘 다 비우면 비활성.
    n8n_hr_url: str = ""  # 예: http://<n8n-host>:5678/webhook/hr-dept
    n8n_hr_token: str = ""  # X-API-Key 시크릿 (.env만)
    hr_sync_interval_hours: int = 24  # 0 = 자동 동기화 off, 0이 아니면 매일 05:30 KST(hr/scheduler.py — 값은 켜짐만 본다, 서버 .env를 그대로 두려고 이름 유지)
    hr_sync_delete_cap_pct: int = 20  # 전체 동기화 삭제 상한(% of 배치 관리 행). 0 = 가드 off

    # SOP 문서 업로드·파싱 상한(Tuning) — 부하 검증 전 추천값(설계 §7.1). 넘는 파일은 사유를 남기고 거절한다.
    sop_max_file_mb: int = 25  # 파일 하나(MiB)
    sop_max_docx_unzipped_mb: int = 200  # DOCX 압축 해제 합계(MiB)
    sop_max_doc_chars: int = 2_000_000  # 문서 하나의 원문 글자 수
    # 파싱 한 번(초) — 메인 추출과 보조 변환(MarkItDown)이 각자 이만큼 쓴다
    sop_parse_timeout_seconds: int = 60
    # 파싱 자식 프로세스 가상 메모리 상한(MiB, 리눅스 RLIMIT_AS). 낮추면 큰 표 문서가 abort한다 — 근거:
    # docs/qa/2026-11-sop-parse-dependencies.md
    sop_parse_memory_mb: int = 2048

    # 조직 경로 해석에서 제외할 최상위 레벨 수 — HR 조직 상위 2단계(법인·사업부급)는 범용이라 분류 제외.
    # departments 체인 해석에만 적용, employees org 컬럼·폴백은 원본 보존.
    # 비즈니스 상수 — env 미노출 (rules/backend/config.md).
    org_trim_levels: int = 2
    # As-is 묶음 깊이 — 번호 앞 이만큼의 마디가 같으면 한 묶음(`7.4.1.2` → `7.4.1`). 실사례 정답표가 세 마디로 가장 잘 맞았다
    # (인계 01-evidence §1). 바꾸면 모든 묶음 열쇠가 바뀐다 — 비즈니스 상수, env 미노출 (rules/backend/config.md).
    sop_group_depth: int = 3

    # 활동 기록(app/activity) — 느린 요청 기준(ms, 이상이면 느림)과 원본 보관 날 수(지나면 activity_daily로 접는다)
    activity_slow_ms: int = 5000
    activity_keep_days: int = 180
    # 사용자 메뉴 "Send feedback"과 서버 오류 알림이 여는 주소(허브의 이 서비스 피드백 쪽). 비면 둘 다 숨는다
    feedback_url: str = ""
    # 백업 사이드카 폴더(컨테이너 안 경로) — 관리 Batch jobs의 DB backups. compose가 /backups로 넣는다. 비면 기능 꺼짐(로컬 기본)
    # 이름에 APP_를 붙인다 — .env의 BACKUP_DIR은 compose가 쓰는 호스트 경로다
    app_backup_dir: str = ""
    # 공지 초안 폴더(컨테이너 안 경로) — 관리 Notices의 Load from file. compose가 /notices(./docs/notices 읽기 전용)를 넣는다.
    # 비면 저장소의 docs/notices(로컬), 그것도 없으면 초안 목록이 빈다
    app_notice_dir: str = ""
    # 관리 > Updates가 읽는 CHANGELOG 폴더 — compose는 /changelog(저장소 CHANGELOG.md · docs/history 읽기 전용), 비면 저장소 루트
    app_changelog_dir: str = ""
    # 설명서 채팅이 읽는 사용 설명서 폴더 — compose는 /manual(저장소 frontend/public/manual/user-manual.md 읽기 전용), 비면 저장소의 그 폴더
    app_manual_dir: str = ""
    # 관리 > Usage 사람 창의 메일 쓰기 단추 - 받는 주소는 <로그인 ID>@<이 도메인>(직원 표에 메일 칸이 없다). 비면 단추가 숨는다
    mail_domain: str = ""

    def resolved_feedback_url(self) -> str:
        """http(s) 주소만 — 그 밖의 꼴(javascript: 등 잘못 넣은 값)은 빈 값으로 내 링크를 만들지 않는다."""
        raw = self.feedback_url.strip()
        return raw if raw.lower().startswith(("http://", "https://")) else ""

    def resolved_mail_address(self, login_id: str) -> str | None:
        """도메인 꼴일 때, 아이디가 메일 앞부분 꼴(글자 · 숫자 · . _ -)일 때만 주소를 만든다 - ? & 가 든 아이디로 mailto에 머리(cc 등)를 끼우지 못하게."""
        domain = self.mail_domain.strip().lstrip("@")
        if not _MAIL_DOMAIN.fullmatch(domain) or not _MAIL_LOCAL.fullmatch(login_id):
            return None
        return f"{login_id}@{domain}"

    def resolved_auth_mode(self) -> Literal["keycloak", "dev"]:
        """항상 keycloak|dev 중 하나. 비면 dev, 그 밖의 값은 오타로 보고 거부한다."""
        raw = self.auth_mode.strip().lower()
        if not raw:
            return "dev"
        if raw == "keycloak":
            return "keycloak"
        if raw == "dev":
            return "dev"
        raise ValueError(f"unknown AUTH_MODE: {self.auth_mode!r}")

    @property
    def hr_enabled(self) -> bool:
        """HR 웹훅 동기화 활성 여부 — URL·토큰이 모두 설정된 경우만."""
        return bool(self.n8n_hr_url and self.n8n_hr_token)

    def sysadmin_login_ids(self) -> set[str]:
        return {x.strip() for x in self.app_sysadmins.split(",") if x.strip()}


settings = Settings()
