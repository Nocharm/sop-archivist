"""줄 숨기기 판정(line_hide.can_hide_lines) — As-is 번호 묶음과 To-be 마디가 같이 쓰는 순수 함수. 단위마다 보이는 출력 언어 줄이
하나 이상 남아야 숨긴다(사용자 결정 2026-12-10 "두 고침 도구는 같아야 한다"). 옛 화면 사본(asis-edit-model.canHideLines)의 사례를 옮겼다."""

from app.sop.line_hide import can_hide_lines


def test_a_line_hides_while_another_line_in_the_bundle_language_stays_in_its_unit() -> None:
    assert can_hide_lines({1: 2}, [(1, "en")], "en")
    assert can_hide_lines({1: 1}, [(1, "neutral")], "en")  # neutral 줄을 숨겨도 출력 언어 줄은 그대로다


def test_the_last_line_in_the_bundle_language_of_a_unit_stays() -> None:
    assert not can_hide_lines({1: 1}, [(1, "en")], "en")
    assert not can_hide_lines({1: 2}, [(1, "en"), (1, "en")], "en")
    assert not can_hide_lines({1: 0}, [(1, "neutral")], "en")  # 출력 언어 줄이 없는 단위(다른 언어로 대신 보임, D6)


def test_units_are_counted_apart() -> None:
    # 다른 단위에 출력 언어 줄이 남아도 그 단위의 마지막 줄은 지킨다(섹션의 제 줄과 섹션 안 묶음 · 번호 묶음 둘)
    assert can_hide_lines({1: 2, 2: 1}, [(1, "en")], "en")
    assert not can_hide_lines({1: 2, 2: 1}, [(1, "en"), (2, "en")], "en")


def test_a_line_already_in_the_other_language_is_nothing_to_hide() -> None:
    assert not can_hide_lines({1: 2}, [(1, "ko")], "en")  # 숨은 줄 · 대신 보인 줄
    assert not can_hide_lines({1: 2}, [], "en")
