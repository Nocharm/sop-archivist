"""AI 작업의 계약 — 작업 종류 하나는 load(짧은 세션) → compute(세션 없음) → apply(묶음 잠금) 세 단계다.

AI 호출 동안 DB 연결을 잡지 않고, 늦게 온 결과는 묶음을 잠근 뒤 상태를 다시 보고서야 쓴다. 로그에는 작업 ID와 예외 클래스 이름만 남긴다.
큐에서 꺼내 세 단계를 돌리는 실행 루프와 끊긴 작업 회수는 작업 표(`ai_jobs`)에 묶여 있어, 그 표를 만드는 모듈이 표와 함께 둔다
(옛 꼴: `git show v1-final:backend/app/sop/ai/runner.py`). 그때까지 lifespan은 실행기를 띄우지 않는다.
"""

from typing import Protocol, TypeVar

from sqlalchemy.ext.asyncio import AsyncSession

JobT = TypeVar("JobT", contravariant=True)


class AiCallFailed(Exception):
    """AI 호출이 끝내 실패했다 — code는 작업 행과 상태 응답에 그대로 쓰는 정해진 실패 코드다."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class JobHandler(Protocol[JobT]):
    """작업 종류 하나의 세 단계. load가 None이면 stale로 끝나고 compute는 세션 없이 돈다.

    apply는 묶음이 잠긴 세션에서 쓰고 최종 상태를 돌려준다. 커밋은 실행기가 해서 상태 전이와 한 트랜잭션이 된다.
    """

    async def load(self, session: AsyncSession, job: JobT) -> object | None: ...

    async def compute(self, job: JobT, loaded: object) -> object: ...

    async def apply(self, session: AsyncSession, job: JobT, loaded: object, computed: object) -> str: ...
