"""줄 숨기기(Hide line)의 판정 하나 — As-is 손질(op lang)과 To-be 구조 고침(op lang)이 같이 쓴다(순수, DB 없음).

사용자 결정 2026-12-10 "두 고침 도구는 완전히 같아야 한다": 숨겨도 매핑 단위(As-is 번호 묶음 · To-be 섹션 · 섹션 안 묶음)마다 보이는 출력
언어 줄이 하나 이상 남아야 한다 — 남지 않으면 그 단위의 글이 다른 언어 줄로 대신 보이거나(1차 D6, 숨긴 줄이 다시 선다) 비교 · 바뀌지
않음의 그 쪽이 빈다. 단위를 어떻게 세는지(어느 줄이 그 단위에 바로 드나, 어느 줄이 보이나)는 부르는 쪽이 정한다 — As-is는
`asis_groups.read_hide_scope`, To-be는 `tobe_structure.count_node_lines`. 화면은 이 함수가 낸 값(`/asis` · `/lines`의 `can_hide`)만 읽는다(G15).
"""

from collections import Counter
from collections.abc import Iterable, Mapping

from app.sop.segment import NEUTRAL


def can_hide_lines(output_counts: Mapping[int, int], hiding: Iterable[tuple[int, str]], output_lang: str) -> bool:
    """줄들을 숨길 수 있나(다른 언어로 돌린다) — hiding은 숨길 줄마다 (그 줄이 바로 든 매핑 단위 id, 줄 언어), output_counts는 단위마다
    지금 보이는 출력 언어 줄 수다. 숨길 줄 가운데 출력 언어 · neutral 줄이 하나 이상이고(이미 다른 언어인 줄 — 숨은 줄 · 대신 보인 줄 —
    은 숨길 것이 아니다), 그 줄들이 든 단위마다 숨긴 뒤에도 출력 언어 줄이 하나 이상 남을 때만 참이다."""
    picked = [(unit, lang) for unit, lang in hiding if lang in (output_lang, NEUTRAL)]
    taken = Counter(unit for unit, lang in picked if lang == output_lang)
    return bool(picked) and all(output_counts.get(unit, 0) > taken[unit] for unit, _ in picked)
