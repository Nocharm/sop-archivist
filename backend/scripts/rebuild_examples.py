"""매핑 예시 다시 쓰기(N12-R1) — N12보다 먼저 쌓인 확정 매핑을 AI 순위의 예시(mapping_examples)로 한 번 바꾼다. 묶음마다 한
트랜잭션이고, 예시만 지우고 다시 쓴다(매핑은 읽기만). 운영 첫 배포가 N12보다 늦으면 필요 없다(저장이 그때그때 새로 고친다).

출력은 묶음 수와 예시 행 수뿐이다(원문 글은 찍지 않는다).

실행 (backend/ 에서):
    bash:       .venv/bin/python -m scripts.rebuild_examples
    PowerShell: .venv\\Scripts\\python -m scripts.rebuild_examples
    서버:       docker compose exec backend python -m scripts.rebuild_examples   (관리자, 배포 폴더에서)
"""

import asyncio

from sqlalchemy import select

from app.db import SessionLocal
from app.sop.examples import rebuild_bundle_examples
from app.sop.models import Bundle


async def rebuild_all() -> tuple[int, int]:
    """모든 묶음의 예시를 다시 쓴다 — (묶음 수, 예시 행 수)."""
    async with SessionLocal() as session:
        bundle_ids = list(await session.scalars(select(Bundle.id).order_by(Bundle.id)))
    rows = 0
    for bundle_id in bundle_ids:
        async with SessionLocal() as session:
            rows += await rebuild_bundle_examples(session, bundle_id)
            await session.commit()
    return len(bundle_ids), rows


def main() -> None:
    bundles, rows = asyncio.run(rebuild_all())
    print(f"mapping examples rebuilt: bundles={bundles} rows={rows}")


if __name__ == "__main__":
    main()
