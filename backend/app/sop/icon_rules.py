"""아이콘 사전 규칙(N06) — DB를 모르는 순수 함수. 아이콘 판정은 `extract.template_read.is_icon_size` 하나(G15)이고 여기서 다시 정의하지 않는다.

- 그림 블록이 아이콘인가: `is_icon_block`(크기 신호를 is_icon_size로)
- 이름 고르기: `resolve_icon_name` — 묶음 이름 > 사전 이름 > 다른 묶음에서 붙인 이름(제안만) > 없음(N6-R4)
- 견줄 글: `build_compare_text` — 줄 글의 아이콘 자리마다 `[이름]`(없으면 `[#md5 앞 8자]`)을 끼운다(N6-R8)
- Excel에 보이는 글: `insert_icon_marks` — 아이콘 자리마다 `[이름]`(없으면 `[icon]`), Simple Description과 Change summary가 함께 쓴다
- 템플릿 씨앗: `find_template_icon_seeds` — 템플릿의 작은 그림과 Key Symbol 칸의 영어 이름(N6-R2)
"""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Protocol

from app.sop.extract.docx_reader import SIGNAL_SIZE
from app.sop.extract.template_read import is_icon_size
from app.sop.extract.types import DRAWING_IMAGE_PART, ExtractResult
from app.sop.segment import has_visible_char

NAME_BUNDLE, NAME_DICTIONARY, NAME_SUGGESTION = "bundle", "dictionary", "suggestion"  # 이름이 어디서 왔는지(R4의 1 · 2 · 3)
# 아이콘을 품는 줄 종류 — 글 줄만. 제목 · 그림 · 캡션 · 표 자리 줄은 품지 않는다(To-be에서 제목은 줄이 아니라 마디 제목이다)
ICON_HOST_KINDS = frozenset({"sentence", "cell", "key_point"})
UNNAMED_MARK_CHARS = 8  # 이름 없는 토큰의 견줄 글 `[#<MD5 앞 8자>]` — 종류를 가르기에 충분하고 글을 길게 늘리지 않는다
ICON_TEXT = "[icon]"  # Excel에 보이는 글의 이름 없는 그림 자리 — 이름이 있으면 `[이름]`(N06)
KEY_SYMBOL_LABEL = "key symbol"  # WI 템플릿 문서 정보 표의 행 머리(소문자) — 그 행 칸의 그림이 이름을 가진 씨앗이다


class IconNames(Protocol):
    """두 언어 이름을 가진 행(묶음 이름 · 사전 이름)."""

    name_ko: str
    name_en: str


@dataclass(frozen=True)
class ResolvedName:
    name: str
    source: str  # bundle | dictionary | suggestion


def pick_lang_name(names: IconNames, lang: str) -> str | None:
    """그 언어 이름, 비었으면 다른 언어 이름 — 묶음에서는 출력 언어 하나만 적어도 된다(그 이름이 다른 언어 묶음의 제안이 될 수 있다)."""
    own = names.name_ko if lang == "ko" else names.name_en
    other = names.name_en if lang == "ko" else names.name_ko
    return (own or "").strip() or (other or "").strip() or None


def resolve_icon_name(
    md5: str, lang: str, *, bundle_names: Mapping[str, IconNames], dictionary: Mapping[str, IconNames],
    other_bundles: Mapping[str, IconNames] | None = None,
) -> ResolvedName | None:
    """이름 고르기(N6-R4) — ① 그 묶음의 이름 ② 사전 이름 ③ 다른 묶음에서 붙인 이름(가장 최근 것 — 부르는 쪽이 고른다, 제안만) ④ 없음.

    토큰 글(화면 칩 · 견줄 글 · Excel)은 ①②만 쓴다 — ③은 source가 suggestion이라 부르는 쪽이 이름으로 쓰지 않는다(G9).
    """
    for source, table in ((NAME_BUNDLE, bundle_names), (NAME_DICTIONARY, dictionary), (NAME_SUGGESTION, other_bundles or {})):
        row = table.get(md5)
        if row is not None and (name := pick_lang_name(row, lang)) is not None:
            return ResolvedName(name=name, source=source)
    return None


def build_name_table(
    md5s: Iterable[str], lang: str, *, bundle_names: Mapping[str, IconNames], dictionary: Mapping[str, IconNames]
) -> dict[str, str]:
    """MD5 → 토큰 이름(①②만) — 이름이 없는 MD5는 싣지 않는다."""
    table: dict[str, str] = {}
    for md5 in md5s:
        resolved = resolve_icon_name(md5, lang, bundle_names=bundle_names, dictionary=dictionary)
        if resolved is not None:
            table[md5] = resolved.name
    return table


def name_tokens(tokens: Iterable[Mapping[str, object]], names: Mapping[str, str]) -> list[dict[str, object]]:
    """줄 토큰에 이름을 싣는다(N6-R7) — {at, md5, name|null}."""
    return [{"at": token["at"], "md5": token["md5"], "name": names.get(str(token["md5"]))} for token in tokens]


def format_compare_mark(md5: str, names: Mapping[str, str]) -> str:
    """견줄 글에 끼우는 조각 — 이름이 있으면 `[이름]`, 없으면 `[#<MD5 앞 8자>]`(이름 없는 토큰끼리는 MD5로 견준다)."""
    name = names.get(md5)
    return f"[{name}]" if name else f"[#{md5[:UNNAMED_MARK_CHARS]}]"


class TokenLine(Protocol):
    text: str
    icon_tokens: Sequence[Mapping[str, object]]


def build_compare_text(line: TokenLine, names: Mapping[str, str], *, start: int = 0) -> str:
    """견줄 글(N6-R8) — 줄 글의 아이콘 자리(at)마다 이름 조각을 끼운다(같은 자리 둘은 토큰 차례대로). 조각 앞뒤는 빈칸 하나로 띄운다
    (겹친 빈 글자는 하나로 접는다 — 견줄 정규화도 그렇게 본다).

    start 앞 자리의 토큰은 start에 둔다 — 줄 앞 번호 범위(number_len)가 이 조각까지 떼어 내지 않게. 토큰이 없으면 줄 글 그대로다.
    """
    if not line.icon_tokens:
        return line.text
    text = line.text
    placed = sorted(
        (min(max(int(str(token["at"])), start), len(text)), order, str(token["md5"]))
        for order, token in enumerate(line.icon_tokens)
    )
    pieces: list[str] = []
    cursor = 0
    for at, _, md5 in placed:
        pieces += [text[cursor:at], f" {format_compare_mark(md5, names)} "]
        cursor = at
    pieces.append(text[cursor:])
    joined = "".join(pieces)
    head = text[:start]  # 번호 범위는 글자 그대로 둔다(접으면 number_len이 어긋난다) — 첫 조각이 늘 text[:start]로 시작한다
    return head + " ".join(joined[len(head):].split())


def insert_icon_marks(text: str, tokens: Iterable[Mapping[str, object]], names: Mapping[str, str], *, start: int = 0) -> str:
    """Excel에 보이는 글 — 줄 글의 start(번호 뒤)부터, 아이콘 자리(at)마다 `[이름]`, 이름이 없으면 `[icon]`을 끼운다. start 앞 자리의
    토큰은 start에 둔다. 앞뒤 빈 글자는 그대로 둔다(자르는 것은 부르는 쪽)."""
    pieces: list[str] = []
    cursor = start
    for token in sorted(tokens, key=lambda token: int(str(token["at"]))):
        at = min(max(int(str(token["at"])), start), len(text))
        name = names.get(str(token["md5"]))
        pieces += [text[cursor:at], f"[{name}]" if name else ICON_TEXT]
        cursor = at
    pieces.append(text[cursor:])
    return "".join(pieces)


def can_host_icon(kind: str, text: str, *, opens_group: bool = False, is_noise: bool = False) -> bool:
    """이 줄이 아이콘 토큰을 품는가 — As-is · To-be 줄 만들기가 함께 쓰는 판정 한 곳(G15).

    제목 줄과 묶음을 여는 줄(To-be에서는 마디 제목이 되어 줄이 없다), 잡음 줄, 글 없는 줄은 품지 않는다 — 두 쪽에서 같은 문서가 같은
    자리에 아이콘을 두어 바뀌지 않음이 흔들리지 않게. 품지 못하는 줄의 아이콘은 뒤 글 줄 앞으로 간다(없으면 앞 글 줄 끝).
    """
    return kind in ICON_HOST_KINDS and not opens_group and not is_noise and has_visible_char(text)


def is_icon_block(signals: Mapping[str, object] | None) -> bool:
    """그림 블록의 크기 신호가 아이콘 크기인가 — 판정은 is_icon_size 하나다(크기를 모르면 아니다)."""
    size = (signals or {}).get(SIGNAL_SIZE)
    return isinstance(size, Mapping) and is_icon_size(size.get("cx"), size.get("cy"))


@dataclass(frozen=True)
class TemplateIconSeed:
    md5: str
    part: str
    content_type: str
    name_en: str | None  # Key Symbol 칸 글에서 `:`와 앞뒤 빈칸을 뗀 것 — 그 밖의 작은 그림은 None


def _clean_symbol_name(text: str) -> str | None:
    name = " ".join(text.replace(":", " ").split())
    return name or None


def find_template_icon_seeds(result: ExtractResult) -> list[TemplateIconSeed]:
    """템플릿의 작은 그림(처음 나온 차례, 종류마다 한 번) — Key Symbol 행(첫 칸 글이 Key Symbol) 칸의 그림은 같은 칸 글을 영어 이름으로.

    도형 그림 · 파일 안에 없는 그림은 뺀다(N2-R5와 같은 그림 행 기준). 한 종류가 여러 번 나오면 이름이 있는 쪽이 이긴다.
    """
    images = {image.part: image for image in result.images}
    cells = {
        (block.table_index, block.row_index, block.col_index): block.text
        for block in result.blocks
        if block.kind == "table_cell" and block.table_index is not None
    }
    found: dict[str, TemplateIconSeed] = {}
    for block in result.blocks:
        if block.kind != "figure" or block.image_part in (None, DRAWING_IMAGE_PART) or block.image_part not in images:
            continue
        if not is_icon_block(block.signals):
            continue
        image = images[block.image_part]
        name = None
        if block.table_index is not None and block.col_index:
            head = cells.get((block.table_index, block.row_index, 0), "")
            if " ".join(head.split()).casefold() == KEY_SYMBOL_LABEL:
                name = _clean_symbol_name(cells.get((block.table_index, block.row_index, block.col_index), ""))
        seen = found.get(image.md5)
        if seen is None or (seen.name_en is None and name is not None):
            found[image.md5] = TemplateIconSeed(md5=image.md5, part=image.part, content_type=image.content_type, name_en=name)
    return list(found.values())
