"""아이콘 규칙(N06) — 크기 경계(N6-T1 · AC1), 이름 고르기 차례(N6-T2), 견줄 글(N6-T3), 템플릿 씨앗(N6-T4). DB 없이 돈다."""

from dataclasses import dataclass, field

import pytest

from app.sop.extract.docx_reader import read_docx
from app.sop.extract.template_read import ICON_MAX_EMU, is_icon_size
from app.sop.icon_rules import (
    NAME_BUNDLE,
    NAME_DICTIONARY,
    NAME_SUGGESTION,
    build_compare_text,
    find_template_icon_seeds,
    is_icon_block,
    name_tokens,
    resolve_icon_name,
)
from app.sop.ingest import build_limits
from scripts import synthetic_tobe

MD5_A, MD5_B = "9f2c41d0" + "a" * 24, "1c2668ee" + "b" * 24


@dataclass(frozen=True)
class Names:
    name: str = ""


@dataclass(frozen=True)
class Line:
    text: str
    icon_tokens: list[dict[str, object]] = field(default_factory=list)


# --- N6-T1 · AC1 ---


@pytest.mark.parametrize(
    ("cx", "cy", "expected"),
    [
        (324_000, 324_000, True),  # 0.9cm
        (360_000, 200_000, False),  # 1.0cm — 경계는 미만
        (200_000, 360_000, False),
        (359_999, 359_999, True),
        (None, 200_000, False),  # 크기를 모르는 그림은 아이콘이 아니다
        (200_000, None, False),
        (None, None, False),
    ],
)
def test_t1_icon_size_boundary(cx: int | None, cy: int | None, expected: bool) -> None:
    assert is_icon_size(cx, cy) is expected
    assert is_icon_block({"size": {"cx": cx, "cy": cy}}) is expected  # 그림 블록의 크기 신호도 같은 판정 하나로 본다
    assert is_icon_block({}) is False


def test_icon_boundary_is_one_centimetre() -> None:
    assert ICON_MAX_EMU == 360_000


# --- N6-T2 ---


def test_t2_resolve_order_is_bundle_then_dictionary_then_suggestion() -> None:
    bundle = {MD5_A: Names(name="묶음"), "e" * 32: Names(name="  ")}
    dictionary = {MD5_A: Names(name="사전"), MD5_B: Names(name=" Safety "), "e" * 32: Names(name="Caution")}
    others = {MD5_A: Names(name="남"), MD5_B: Names(name="남"), "c" * 32: Names(name="Gloves")}

    def resolve(md5: str) -> tuple[str, str] | None:
        found = resolve_icon_name(md5, bundle_names=bundle, dictionary=dictionary, other_bundles=others)
        return (found.name, found.source) if found is not None else None

    assert resolve(MD5_A) == ("묶음", NAME_BUNDLE)
    assert resolve(MD5_B) == ("Safety", NAME_DICTIONARY)  # 이름은 하나 — 앞뒤 빈칸만 뗀다
    assert resolve("e" * 32) == ("Caution", NAME_DICTIONARY)  # 빈칸뿐인 묶음 이름은 이름이 아니다
    assert resolve("c" * 32) == ("Gloves", NAME_SUGGESTION)
    assert resolve("d" * 32) is None


def test_tokens_carry_only_bundle_or_dictionary_names() -> None:
    tokens = [{"at": 0, "md5": MD5_A}, {"at": 3, "md5": MD5_B}]

    assert name_tokens(tokens, {MD5_A: "주의"}) == [
        {"at": 0, "md5": MD5_A, "name": "주의"}, {"at": 3, "md5": MD5_B, "name": None},
    ]


# --- N6-T3 ---


def test_t3_compare_text_with_a_name() -> None:
    line = Line("Wear gloves when handling the reagent.", [{"at": 0, "md5": MD5_B}])

    assert build_compare_text(line, {MD5_B: "Caution"}) == "[Caution] Wear gloves when handling the reagent."


def test_t3_compare_text_without_a_name_uses_the_md5_head() -> None:
    line = Line("Wear gloves.", [{"at": len("Wear gloves."), "md5": MD5_A}])

    assert build_compare_text(line, {}) == "Wear gloves. [#9f2c41d0]"


def test_t3_two_tokens_in_one_line_keep_their_places() -> None:
    line = Line("장갑을 낀다. 보안경을 쓴다.", [{"at": len("장갑을 낀다. "), "md5": MD5_A}, {"at": 0, "md5": MD5_B}])

    assert build_compare_text(line, {MD5_A: "보안경"}) == "[#1c2668ee] 장갑을 낀다. [보안경] 보안경을 쓴다."
    assert build_compare_text(Line("글만 있다."), {}) == "글만 있다."


def test_compare_text_keeps_the_number_range_before_the_tokens() -> None:
    line = Line("7.1 장갑을 낀다.", [{"at": 0, "md5": MD5_A}])

    assert build_compare_text(line, {MD5_A: "안전"}, start=len("7.1 ")) == "7.1 [안전] 장갑을 낀다."


# --- N6-T4 (순수) ---


def test_t4_template_seeds_are_the_small_pictures_with_key_symbol_names() -> None:
    result = read_docx(synthetic_tobe.TEMPLATE_BUILDERS["WI"](), build_limits())

    seeds = find_template_icon_seeds(result)

    assert [seed.name for seed in seeds] == ["Quality/Process Precautions", "Safety", "Why"]
    assert len({seed.md5 for seed in seeds}) == 3 and all(seed.content_type == "image/png" for seed in seeds)
