// 배정 화면의 자료 - As-is 문단 · To-be 문단 · 매핑 세 읽기를 나란히 보내고(N9-R6), 매핑 쓰기 응답은 다시 읽지 않고 그 자리에 넣는다.
// 숨은 줄도 처음 읽기에 실려 온다(한 문단 모델 - 숨김 하나, 찾기는 화면이 한다) - 숨은 줄 보기는 화면 상태(use-hidden-view)라 다시 받지 않는다.
// 문단 조작이 받아들여지면 그 쪽의 문단과 매핑을 다시 읽는다(문단이 생기고 사라지며 매핑이 지워졌을 수 있다 - 서버가 다시 푼 값을 읽는다).
// 다른 사람이 먼저 고쳐 어긋났으면(409) reload()가 셋을 다시 읽는다 - 끝난 뒤에 줄 선 쓰기가 이어 나가게 약속(Promise)을 돌려준다(K1).
// 쓰기가 싣는 revision은 묶음 캐시의 것이 아니라 이 화면이 매핑을 읽은(또는 쓴) 때의 것이다 - 묶음 제목 · 구성원을 고치거나 다른 화면이 묶음을
// 다시 읽어 캐시의 revision만 앞서가면, 낡은 매핑 화면이 409 없이 저장해 버린다.
"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";

import { getBundleMappings, type MappingWrite } from "./api-assign";
import { getSideParagraphs, type Side, type SideDocument } from "./api-paragraphs";
import { applyMappingWrite, buildMappingView, hasRevisionGap, type MappingView } from "./assign-model";
import { setBundleRevision } from "./bundle-store";

export interface AssignData {
  asis: SideDocument[];
  tobe: SideDocument[];
  view: MappingView;
  /** 공장을 정하지 않은 As-is 문서 수(N7-R4) - 위쪽 알림. 막지 않는다 */
  axisUndecidedAsis: number;
  /** 이름 없는 아이콘 종류 수(N6-R5, 매핑 읽기의 `unnamed_icons`) - 위쪽 알림. 막지 않는다. 판은 창을 열 때 따로 읽는다 */
  unnamedIcons: number;
}

export interface AssignDataState {
  /** 아직 읽지 못했으면 null - 다시 읽는 동안에는 앞의 값이 그대로 보인다 */
  data: AssignData | null;
  error: unknown;
  isLoading: boolean;
  /** 세 읽기를 다시 한다 - 끝나면(실패해도) 풀린다. 실패는 error에 남는다 */
  reload: () => Promise<void>;
  /** 저장 · 되돌리기 응답을 넣는다 */
  applyWrite: (write: MappingWrite) => void;
  /** 이 화면이 보고 있는 매핑의 revision(마지막으로 읽었거나 쓴 때) - 다음 쓰기가 싣는다. 아직 읽지 못했으면 null */
  readRevision: () => number | null;
  /** 문단 조작 · 되돌리기가 받아들여졌다 - revision을 따르고 그 쪽의 문단과 매핑을 다시 읽는다. 끝나면 풀린다.
   * steps는 그 쓰기가 올린 revision 수(제목 대체 2, 게이트 보내기 · 되돌리기는 오브젝트 수 + 1) - 그보다 더 올랐으면 남의 쓰기가 끼어 셋을 다시 읽는다 */
  applyParagraphEdit: (side: Side, revision: number, steps?: number) => Promise<void>;
}

interface Loaded {
  bundleId: number;
  data: AssignData | null;
  error: unknown;
  isLoading: boolean;
}

export function useAssignData(bundleId: number): AssignDataState {
  const [state, setState] = useState<Loaded>({ bundleId, data: null, error: null, isLoading: true });
  // 가장 나중에 시작한 읽기만 반영한다 - 늦게 끝난 앞 읽기가 새 값을 덮지 않게
  const latest = useRef(0);
  const viewRevision = useRef<number | null>(null);

  /** 읽은 revision이 화면이 이미 넣은 쓰기보다 앞선가 */
  function isOlderThanView(revision: number): boolean {
    return viewRevision.current !== null && revision < viewRevision.current;
  }

  async function load(isRetry = false): Promise<void> {
    const mine = ++latest.current;
    setState((prev) => (prev.bundleId === bundleId ? { ...prev, isLoading: true } : { bundleId, data: null, error: null, isLoading: true }));
    try {
      const [asis, tobe, mappings] = await Promise.all([getSideParagraphs(bundleId, "asis"), getSideParagraphs(bundleId, "tobe"), getBundleMappings(bundleId)]);
      if (mine !== latest.current) return;
      // 읽는 동안 내 쓰기의 응답이 먼저 들어와 화면이 더 새것이다 - 이 읽기로 덮으면 그 저장이 미배정으로 돌아가고 revision이 뒤로 가 다음 쓰기가 409다(검토 F4). 다시 읽는다
      if (isOlderThanView(mappings.revision) && !isRetry) return await load(true); // 한 번만 - 서버 revision이 내려간 경우(로컬 DB 되돌리기)에 돌지 않게
      viewRevision.current = mappings.revision;
      // 묶음 캐시도 따라오게 한다(내려가지는 않는다) - 다른 화면의 쓰기가 싣는 값
      setBundleRevision(bundleId, mappings.revision);
      setState({ bundleId, data: { asis: asis.documents, tobe: tobe.documents, view: buildMappingView(mappings), axisUndecidedAsis: mappings.axis_undecided_asis, unnamedIcons: mappings.unnamed_icons }, error: null, isLoading: false });
    } catch (error) {
      if (mine !== latest.current) return;
      setState((prev) => ({ bundleId, data: prev.bundleId === bundleId ? prev.data : null, error, isLoading: false }));
    }
  }

  /** 문단 조작의 응답 - 고친 쪽의 문단과 매핑을 다시 읽는다(한 쪽만 - 다른 쪽 Tree가 통째로 다시 그려지지 않게) */
  async function reloadSide(side: Side, revision: number): Promise<void> {
    viewRevision.current = revision;
    setBundleRevision(bundleId, revision);
    const mine = ++latest.current;
    try {
      const [paragraphs, mappings] = await Promise.all([getSideParagraphs(bundleId, side), getBundleMappings(bundleId)]);
      if (mine !== latest.current) return;
      // 그 사이 남이 고쳤다 - 다른 쪽 Tree · 메뉴 판정(can_*)도 낡았을 수 있어 셋을 다시 읽는다(검토 F6)
      if (mappings.revision !== revision) return await load();
      viewRevision.current = mappings.revision;
      setBundleRevision(bundleId, mappings.revision);
      setState((prev) =>
        prev.data === null
          ? prev
          : { ...prev, data: { ...prev.data, [side]: paragraphs.documents, view: buildMappingView(mappings), axisUndecidedAsis: mappings.axis_undecided_asis, unnamedIcons: mappings.unnamed_icons } },
      );
    } catch (error) {
      if (mine === latest.current) setState((prev) => ({ ...prev, error }));
    }
  }

  const loadOnEntry = useEffectEvent(() => void load());
  useEffect(() => {
    loadOnEntry();
    return () => {
      // 떠난 뒤 끝난 읽기는 버린다
      latest.current += 1;
    };
  }, [bundleId]);

  const isCurrent = state.bundleId === bundleId;
  return {
    data: isCurrent ? state.data : null,
    error: isCurrent ? state.error : null,
    isLoading: !isCurrent || state.isLoading,
    reload: () => load(),
    applyWrite: (write) => {
      // 늦게 온 응답 - 그 뒤의 다시 읽기가 이미 이 쓰기를 담았다. 넣으면 그 뒤에 바뀐 행을 되돌린다
      if (isOlderThanView(write.revision)) return;
      const skipped = hasRevisionGap(viewRevision.current, write.revision);
      viewRevision.current = write.revision;
      setBundleRevision(bundleId, write.revision);
      setState((prev) => (prev.data === null ? prev : { ...prev, data: { ...prev.data, view: applyMappingWrite(prev.data.view, write) } }));
      // 남의 쓰기가 끼었으면 그 변경은 이 응답에 없다 - 세 읽기를 다시 한다(K1의 revision 어긋남과 같은 길, 줄 선 쓰기는 이어 간다)
      if (skipped) void load();
    },
    readRevision: () => viewRevision.current,
    applyParagraphEdit: async (side, revision, steps = 1) => {
      // 남의 쓰기가 끼었으면 다른 쪽도 바뀌었을 수 있다 - 셋을 다시 읽는다
      if (hasRevisionGap(viewRevision.current, revision - steps + 1)) {
        viewRevision.current = revision;
        await load();
        return;
      }
      await reloadSide(side, revision);
    },
  };
}
