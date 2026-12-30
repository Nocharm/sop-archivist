"""결과 Excel의 To-be 세 칸(Doc No. · Title · Step No.) — 한 행에 To-be가 여럿일 때의 묶음과 칸 글(사용자 결정 2026-12-29 · 2026-12-30).

묶음은 Step No.가 모두 같은 문서끼리다: 문서는 한 줄에 하나, Step No.는 쉼표로 한 줄에 잇는다. 번호가 다른 문서가 있으면 묶음이 둘 이상이고, 칸을
병합하지 않고 세 칸의 같은 묶음에 같은 번호 표시(① ②)를 단다. 화면은 묶음(TargetGroup)을 그대로 그리고 — 구분선이 있어 표시와 쉼표가 없다 —
칸 글은 Excel만 쓴다. 순수 계산이다.
"""

import unicodedata
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from app.sop.sheet_model import R_COLUMN_KEYS, R_COLUMN_WIDTHS, StepPlace, TargetDoc, TargetGroup, TargetStep
from app.sop.step_levels import list_rule_levels

MARK_PAD = "\N{IDEOGRAPHIC SPACE} "  # 묶음의 둘째 줄부터 들여쓰기 — 전각 빈칸이 동그라미 숫자와 폭이 같다
_FIRST_MARK, _N_MARKS = 0x2460, 20  # ① ~ ⑳ — 더 많으면 (21)
_LINE_END = ",\n"
_STEP_JOINER = ", "
# 접는 폭(글자 수) — Excel은 글꼴 폭으로 접으니 열 폭보다 조금 좁게 센다. 여기서 접은 줄이 Excel에서 또 접히면 세 칸의 묶음 높이가 어긋난다
_WIDTH_MARGIN = 2
_WIDTHS = tuple(R_COLUMN_WIDTHS[R_COLUMN_KEYS.index(key)] - _WIDTH_MARGIN for key in ("doc_no", "title", "to_step_no"))


@dataclass(frozen=True)
class TargetPlace:
    """To-be 문단(또는 그 문단의 줄 묶음) 하나의 자리 — order는 (문서 차례, 문단 차례)."""

    order: tuple[int, int]
    document_id: int
    doc_no: str
    title: str
    step_no: str  # 고른 단계의 글 — 묶음은 이 글로 짓는다
    paragraph_id: int
    card_id: int | None = None  # 단계를 고를 때 부르는 카드 — 문서째 보낸 곳은 None(고를 수 없다)
    levels: tuple[str, ...] = ()  # 고를 수 있는 글(step_levels.build_step_levels)
    level: int = 0


def group_targets(places: Iterable[TargetPlace]) -> list[TargetGroup]:
    """한 행의 To-be를 묶음으로 — 문서 · 문단 차례로 놓고, Step No.들이 똑같은 문서끼리 묶는다. 같은 문서의 같은 번호는 한 번만."""
    by_document: dict[int, tuple[TargetDoc, dict[str, list[TargetPlace]]]] = {}
    for place in sorted(places, key=lambda item: item.order):
        doc = TargetDoc(document_id=place.document_id, doc_no=place.doc_no, title=place.title)
        doc, steps = by_document.setdefault(place.document_id, (doc, {}))
        doc.paragraph_ids.append(place.paragraph_id)
        steps.setdefault(place.step_no, []).append(place)
    groups: dict[tuple[str, ...], TargetGroup] = {}
    for doc, steps in by_document.values():
        group = groups.setdefault(tuple(steps), TargetGroup(docs=[], steps=[TargetStep(text=text, paragraph_ids=[], places=[]) for text in steps]))
        group.docs.append(doc)
        for step in group.steps:
            found = steps[step.text]
            step.paragraph_ids += [item for item in dict.fromkeys(place.paragraph_id for place in found) if item not in step.paragraph_ids]
            step.places += [
                StepPlace(card_id=place.card_id, document_id=place.document_id, levels=list(place.levels), level=place.level, rules=list(list_rule_levels(place.levels, place.level)))
                for place in found if place.levels
            ]
    return list(groups.values())


def label_places(places: Sequence[TargetPlace]) -> list[str]:
    """나뉜 글 뒤 괄호에 적을 To-be의 이름 — places와 같은 차례(사용자 결정 2026-12-31). Step No. 칸에 보이는 글 그대로(줄여 쓴 단계도)이고, 한
    문서 안에서 줄인 글이 같아지면 원래 번호로 적는다. 번호가 같은 다른 문서가 하나라도 있으면 그 행은 모두 문서 번호(그 문서가 여러 곳이면 번호까지)다.
    원래 번호로도 갈리지 않는 두 곳(번호 없는 문단)은 같은 이름이다."""
    def is_clash(steps: Sequence[str]) -> bool:
        owners: dict[str, set[int]] = {}
        for place, step in zip(places, steps, strict=True):
            owners.setdefault(step, set()).add(place.document_id)
        return any(len(documents) > 1 for documents in owners.values())

    shown = [place.step_no for place in places]
    steps = shown
    for _ in places:  # 되돌린 번호가 그대로 줄여 쓴 다른 곳과 또 같을 수 있다 — 갈릴 때까지
        spots = [(place.document_id, step) for place, step in zip(places, steps, strict=True)]
        steps = [place.levels[0] if place.levels and spots.count(spot) > 1 else spot[1] for place, spot in zip(places, spots, strict=True)]
    if not is_clash(shown) and not is_clash(steps):
        return [step or place.doc_no for place, step in zip(places, steps, strict=True)]
    documents = [place.document_id for place in places]
    return [f"{place.doc_no} {step}".strip() if documents.count(place.document_id) > 1 else place.doc_no for place, step in zip(places, steps, strict=True)]


def _get_mark(at: int) -> str:
    return chr(_FIRST_MARK + at) if at < _N_MARKS else f"({at + 1})"


def _measure(text: str) -> int:
    """칸 폭 단위의 글 길이 — 한글 · 전각은 둘."""
    return sum(2 if unicodedata.east_asian_width(char) in "WF" else 1 for char in text)


def _wrap(pieces: Sequence[str], joiner: str, width: int) -> list[str]:
    """조각(낱말 · Step No.)을 width 안에서 줄로 — 조각 사이에서만 접는다. 한 조각이 폭보다 길면 그 조각을 낱말로, 낱말 하나가 길면 그대로 둔다."""
    lines: list[str] = []
    for piece in pieces:
        if lines and _measure(lines[-1] + joiner + piece) <= width:
            lines[-1] += joiner + piece
            continue
        if lines and joiner.strip():
            lines[-1] += joiner.rstrip()
        lines += [piece] if _measure(piece) <= width or " " not in piece else _wrap(piece.split(" "), " ", width)
    return lines


def _list_lines(group: TargetGroup) -> tuple[list[str], list[str], list[str]]:
    """묶음 하나의 세 칸 줄 — 번호 표시 자리를 뺀 폭으로 미리 접는다."""
    room = [width - _measure(MARK_PAD) for width in _WIDTHS]
    docs = [doc.doc_no for doc in group.docs]
    titles = [doc.title for doc in group.docs]

    def stack(texts: Sequence[str], width: int) -> list[str]:
        ended = [f"{text}," if at < len(texts) - 1 else text for at, text in enumerate(texts)]
        return [line for text in ended for line in _wrap(text.split(" "), " ", width)]

    return stack(docs, room[0]), stack(titles, room[1]), _wrap([step.text for step in group.steps], _STEP_JOINER, room[2])


def format_target_cells(groups: Sequence[TargetGroup]) -> tuple[str, str, str]:
    """Excel의 Doc No. · Title · Step No. 칸 글. 묶음이 하나면 표시 없이 잇기만 하고(Excel이 접는다), 여럿이면 묶음마다 세 칸의 줄 수를 맞춘다."""
    if not groups:
        return "", "", ""
    if len(groups) == 1:
        group = groups[0]
        return (
            _LINE_END.join(doc.doc_no for doc in group.docs), _LINE_END.join(doc.title for doc in group.docs),
            _STEP_JOINER.join(step.text for step in group.steps),
        )
    columns: tuple[list[str], list[str], list[str]] = ([], [], [])
    for at, group in enumerate(groups):
        cells = _list_lines(group)
        height = max(map(len, cells)) if at < len(groups) - 1 else 0  # 마지막 묶음 아래에는 빈 줄을 두지 않는다
        for column, lines in zip(columns, cells, strict=True):
            marked = [f"{_get_mark(at) if n == 0 else MARK_PAD.rstrip(' ')} {line}" for n, line in enumerate(lines or [""])]
            column += marked + [""] * (height - len(marked))
    return "\n".join(columns[0]), "\n".join(columns[1]), "\n".join(columns[2])
