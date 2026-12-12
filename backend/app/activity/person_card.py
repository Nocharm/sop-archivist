"""Usage person card — one login's names, department path, whether they still work here and a mail address for the Usage people window."""

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Employee
from app.orgchart import load_dept_index, resolve_org_path
from app.settings import settings


class UsagePersonCardOut(BaseModel):
    login_id: str
    # 직원 표에 없는 아이디(동기화 전에 지운 사람 · dev 가짜 사람) - 이름 · 부서 없이 아이디만 보인다
    is_known: bool
    name: str
    korean_name: str
    department: str
    korean_dept: str
    dept_path: list[str]  # 루트 → 말단(orgchart.resolve_org_path와 같은 해석)
    is_active: bool
    mail: str | None  # MAIL_DOMAIN이 있을 때만 <login_id>@<domain>


async def load_person_card(session: AsyncSession, login_id: str) -> UsagePersonCardOut:
    mail = settings.resolved_mail_address(login_id)
    employee = await session.get(Employee, login_id)
    if employee is None:
        return UsagePersonCardOut(
            login_id=login_id, is_known=False, name="", korean_name="", department="", korean_dept="",
            dept_path=[], is_active=False, mail=mail,
        )
    path = resolve_org_path(employee, await load_dept_index(session))
    return UsagePersonCardOut(
        login_id=login_id,
        is_known=True,
        name=employee.name,
        korean_name=employee.korean_name,
        department=employee.department,
        korean_dept=employee.korean_dept,
        dept_path=[segment for segment in path.split("/") if segment],
        is_active=employee.active,
        mail=mail,
    )
