"""뜻으로 찾기의 순수 규칙 — 임베딩할 글, 벡터 담기, 찾는 글과 뜻이 가까운 줄 가르기. DB · 네트워크가 없다(서비스는 meaning.py).

코사인 값 그대로에는 기준을 두지 않는다: 모델마다 값이 몰리는 자리가 다르다(무관한 글끼리 e5는 0.8, bge-m3는 0.4 근처). 대신 그 찾는 글과
묶음의 모든 줄의 코사인에서 가운데 값보다 얼마나 튀는지(중앙값 절대편차의 몇 배)로 가른다 — 모델을 바꿔도 같은 기준을 쓴다.
"""

from collections.abc import Sequence
from typing import Literal

import numpy as np

from app.sop.identity_text import is_identity_too_weak, normalize_identity

MeaningLevel = Literal["wide", "normal", "narrow"]

# 수준마다 튀어야 하는 정도 — 화면의 Similar 수준과 같은 이름. 올리면 거의 같은 뜻만, 내리면 같은 주제의 줄까지 걸린다.
# 라벨 붙인 찾는 글 18개 · 줄 250개로 잰 값(2026-12-11, bge-m3, 맞는 줄 25): 3.0 → 25 + 그 밖 75 · 3.5 → 25 + 34 · 4.5 → 23 + 11
LEVEL_SPREADS: tuple[tuple[MeaningLevel, float], ...] = (("narrow", 4.5), ("normal", 3.5), ("wide", 3.0))
MAD_TO_SIGMA = 1.4826  # 중앙값 절대편차를 표준편차 눈금으로 — 정규분포에서 같아지는 상수
MEANING_TEXT_MAX = 1000  # 임베딩할 글의 글자 수 상한 — 넘는 줄은 앞부분만(모델의 토큰 상한을 넘으면 서버가 요청째 거절한다)
MEANING_HITS_MAX = 40  # 한 번 찾기에 낼 글의 수 — 짧고 흔한 찾는 글이 묶음을 뒤덮지 않게 가까운 것부터
LEVEL_STRICTNESS: dict[MeaningLevel, int] = {"wide": 0, "normal": 1, "narrow": 2}  # 좁은 수준에 걸린 것은 넓은 수준에도 걸린다


def build_meaning_text(text: str, number_len: int = 0) -> str:
    """임베딩할 글 — 앞 번호 · 글머리를 뗀 글(identity_text 하나를 쓴다). 너무 짧거나 글자가 없는 줄은 ""(찾지 않는다)."""
    body = normalize_identity(text, number_len)
    return "" if is_identity_too_weak(body, frozenset()) else body[:MEANING_TEXT_MAX]


def normalize_vectors(vectors: Sequence[Sequence[float]]) -> np.ndarray:
    """길이 1로 고른 float32 행렬 — 내적이 곧 코사인이다. 길이가 서로 다르거나 유한하지 않은 값 · 영벡터는 ValueError."""
    matrix = np.asarray(vectors, dtype=np.float32)
    if matrix.ndim != 2:
        raise ValueError("embeddings are not a matrix")
    norms = np.linalg.norm(matrix, axis=1, keepdims=True)
    if not np.isfinite(norms).all() or (norms == 0).any():
        raise ValueError("embeddings hold an empty or non-finite vector")
    return matrix / norms


def pack_vector(vector: np.ndarray) -> bytes:
    return vector.astype("<f2").tobytes()


def unpack_vectors(blobs: Sequence[bytes]) -> np.ndarray:
    """저장한 벡터들 → 행렬. 길이가 섞이면 ValueError(같은 이름으로 모델이 바뀐 것)."""
    if len({len(blob) for blob in blobs}) != 1:
        raise ValueError("stored vectors differ in length")
    return np.frombuffer(b"".join(blobs), dtype="<f2").reshape(len(blobs), -1).astype(np.float32)


def find_close_rows(matrix: np.ndarray, query: np.ndarray) -> list[tuple[int, MeaningLevel]]:
    """찾는 글과 뜻이 가까운 행 — (행, 걸리는 가장 좁은 수준)을 가까운 것부터 MEANING_HITS_MAX개까지. 값은 내지 않는다."""
    closeness = matrix @ query
    middle = float(np.median(closeness))
    spread = float(np.median(np.abs(closeness - middle))) * MAD_TO_SIGMA
    if spread <= 0:
        return []
    found: list[tuple[int, MeaningLevel]] = []
    for row in np.argsort(-closeness, kind="stable")[:MEANING_HITS_MAX]:
        level = _read_level((float(closeness[row]) - middle) / spread)
        if level is None:
            break
        found.append((int(row), level))
    return found


def _read_level(distance: float) -> MeaningLevel | None:
    return next((name for name, least in LEVEL_SPREADS if distance >= least), None)


def read_spread_level(scores: np.ndarray, at: int) -> MeaningLevel | None:
    """scores 가운데 at의 자리가 걸리는 가장 좁은 수준 — find_close_rows와 같은 눈금(가운데 값에서 중앙값 절대편차의 몇 배 튀는지)이라
    코사인 값 그대로에 기준을 두지 않는다. Batch 비슷함 갈래의 뜻 거름(사용자 결정 2026-12-15)이 To-be 문단마다의 가까움에 쓴다."""
    middle = float(np.median(scores))
    spread = float(np.median(np.abs(scores - middle))) * MAD_TO_SIGMA
    return None if spread <= 0 else _read_level((float(scores[at]) - middle) / spread)
