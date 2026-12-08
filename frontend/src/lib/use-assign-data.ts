// 배정 화면의 자료 - As-is 묶음 · To-be 나무 · 매핑 세 읽기를 나란히 보내고(N9-R6), 쓰기 응답은 다시 읽지 않고 그 자리에 넣는다.
// 다른 사람이 먼저 고쳐 어긋났으면(409) reload()가 셋을 다시 읽는다 - 끝난 뒤에 줄 선 쓰기가 이어 나가게 약속(Promise)을 돌려준다(K1).
// 쓰기가 싣는 revision은 묶음 캐시의 것이 아니라 이 화면이 매핑을 읽은(또는 쓴) 때의 것이다 - 묶음 제목 · 구성원을 고치거나 다른 화면이 묶음을
// 다시 읽어 캐시의 revision만 앞서가면, 낡은 매핑 화면이 409 없이 저장해 버린다.
"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";

import type { AsisEditResult } from "./api-asis-edit";
import type { TobeEditResult } from "./api-tobe-edit";
import { getBundleAsis, getBundleMappings, getBundleTobe, type AsisDocument, type MappingWrite, type TobeDocument } from "./api-assign";
import { replaceDocument } from "./asis-edit-model";
import { replaceTobeDocument } from "./tobe-edit-model";
import { applyMappingWrite, buildMappingView, hasRevisionGap, type MappingView } from "./assign-model";
import { setBundleRevision } from "./bundle-store";

export interface AssignData {
  asis: AsisDocument[];
  tobe: TobeDocument[];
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
  /** 숨은 줄 보기(다른 언어 · 잡음 줄까지) - 바꾸면 As-is를 다시 읽는다 */
  withHidden: boolean;
  setWithHidden: (withHidden: boolean) => void;
  /** H 누르고 있기(lib/use-hidden-view.ts)의 잠깐 보기 - 숨은 줄을 실은 As-is만 받아 끼우고, 떼면 받기 전 As-is로 돌린다. 저장되는 보기(withHidden)와 따로다 */
  setPeekHidden: (isPeeking: boolean) => void;
  /** 손질 · 읽기가 싣는 지금 보기 - withHidden이거나 잠깐 보는 중 */
  readWithHidden: () => boolean;
  /** As-is 손질 응답을 넣는다 - 그 문서를 갈아 끼우고 매핑(묶음 상태 · 옮겨진 행)을 다시 읽는다. 끝나면 풀린다 */
  applyAsisEdit: (result: AsisEditResult) => Promise<void>;
  /** 그 문서의 마지막 As-is 손질 id - 다음 손질이 싣는다 */
  readEditId: (documentId: number) => number | null;
  /** To-be 구조 고침 응답을 넣는다 - 그 문서의 나무를 갈아 끼우고 매핑(옮겨진 행 · 받은 수)을 다시 읽는다. 끝나면 풀린다 */
  applyTobeEdit: (result: TobeEditResult) => Promise<void>;
  /** 그 To-be 문서의 마지막 구조 고침 id - 다음 고침 · 되돌리기가 싣는다 */
  readTobeEditId: (documentId: number) => number | null;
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
  const [withHidden, setHidden] = useState(false);
  // 읽기 · 손질이 나갈 때의 보기 - 단추를 누른 그 순간부터 다음 읽기가 따른다
  const hidden = useRef(false);
  // 잠깐 보기 - 누르는 중인가, 받기 전 As-is(떼면 다시 받지 않고 바로 돌린다 - 그동안 손질 · 다시 읽기가 있었으면 null이라 다시 읽는다)
  const peeking = useRef(false);
  // 잠깐 보기 응답의 차례 - 다시 읽기 · 손질 응답 · 떼기가 올리면 늦게 온 잠깐 보기 응답은 버린다(latest와 따로 - 잠깐 보기가 진행 중인 다시 읽기를 버리지 않게)
  const peekSeq = useRef(0);
  const peekBase = useRef<{ asis: AsisDocument[]; editIds: Map<number, number | null> } | null>(null);
  // 손질 응답의 문서를 넣은 값 - 다음 손질이 싣는 마지막 손질 id를 렌더를 기다리지 않고 읽는다
  const editIds = useRef(new Map<number, number | null>());
  // To-be 문서의 마지막 구조 고침 id - 같은 까닭으로 렌더를 기다리지 않고 읽는다
  const tobeEditIds = useRef(new Map<number, number | null>());

  async function load(): Promise<void> {
    const mine = ++latest.current;
    setState((prev) => (prev.bundleId === bundleId ? { ...prev, isLoading: true } : { bundleId, data: null, error: null, isLoading: true }));
    try {
      peekBase.current = null;
      peekSeq.current += 1;
      const [asis, tobe, mappings] = await Promise.all([getBundleAsis(bundleId, undefined, hidden.current || peeking.current), getBundleTobe(bundleId), getBundleMappings(bundleId)]);
      if (mine !== latest.current) return;
      viewRevision.current = mappings.revision;
      editIds.current = new Map(asis.documents.map((document) => [document.id, document.last_edit_id]));
      tobeEditIds.current = new Map(tobe.documents.map((document) => [document.id, document.last_edit?.id ?? null]));
      // 묶음 캐시도 따라오게 한다(내려가지는 않는다) - 다른 화면의 쓰기가 싣는 값
      setBundleRevision(bundleId, mappings.revision);
      setState({ bundleId, data: { asis: asis.documents, tobe: tobe.documents, view: buildMappingView(mappings), axisUndecidedAsis: mappings.axis_undecided_asis, unnamedIcons: mappings.unnamed_icons }, error: null, isLoading: false });
    } catch (error) {
      if (mine !== latest.current) return;
      setState((prev) => ({ bundleId, data: prev.bundleId === bundleId ? prev.data : null, error, isLoading: false }));
    }
  }

  /** 손질 · 구조 고침의 응답 - revision을 따르고 고친 문서를 갈아 끼운 뒤 매핑을 다시 읽는다(묶음이 생기고 사라지고 매핑이 옮겨졌을 수 있다 -
   * 서버가 다시 푼 값을 읽는다, 화면이 풀지 않는다). 고친 문서가 없으면(확인을 기다리는 답) revision만 따른다 */
  async function applyEdited(revision: number, replace: ((data: AssignData) => AssignData) | null): Promise<void> {
    const skipped = hasRevisionGap(viewRevision.current, revision);
    viewRevision.current = revision;
    setBundleRevision(bundleId, revision);
    peekBase.current = null;
    peekSeq.current += 1;
    if (replace === null) {
      if (skipped) await load();
      return;
    }
    const mine = ++latest.current;
    setState((prev) => (prev.data === null ? prev : { ...prev, data: replace(prev.data) }));
    try {
      const mappings = await getBundleMappings(bundleId);
      if (mine !== latest.current) return;
      viewRevision.current = mappings.revision;
      setBundleRevision(bundleId, mappings.revision);
      setState((prev) => (prev.data === null ? prev : { ...prev, data: { ...prev.data, view: buildMappingView(mappings), axisUndecidedAsis: mappings.axis_undecided_asis, unnamedIcons: mappings.unnamed_icons } }));
    } catch (error) {
      if (mine === latest.current) setState((prev) => ({ ...prev, error }));
    }
  }

  /** 잠깐 보기를 시작한다 - 숨은 줄을 실은 As-is만 받는다(To-be · 매핑은 그대로) */
  async function startPeek(base: AsisDocument[]): Promise<void> {
    const mine = ++peekSeq.current;
    peekBase.current = { asis: base, editIds: new Map(editIds.current) };
    try {
      const asis = await getBundleAsis(bundleId, undefined, true);
      if (mine !== peekSeq.current || !peeking.current) return;
      editIds.current = new Map(asis.documents.map((document) => [document.id, document.last_edit_id]));
      setState((prev) => (prev.data === null ? prev : { ...prev, data: { ...prev.data, asis: asis.documents } }));
    } catch (error) {
      if (mine === peekSeq.current) setState((prev) => ({ ...prev, error }));
    }
  }

  /** 잠깐 보기를 끝낸다 - 그동안 바뀐 것이 없으면 받기 전 As-is로 바로, 있었으면 다시 읽는다 */
  async function endPeek(): Promise<void> {
    const base = peekBase.current;
    peekBase.current = null;
    if (base === null) return load();
    peekSeq.current += 1; // 아직 오는 중인 잠깐 보기 응답은 버린다
    editIds.current = base.editIds;
    setState((prev) => (prev.data === null ? prev : { ...prev, data: { ...prev.data, asis: base.asis } }));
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
    reload: load,
    applyWrite: (write) => {
      const skipped = hasRevisionGap(viewRevision.current, write.revision);
      viewRevision.current = write.revision;
      setBundleRevision(bundleId, write.revision);
      setState((prev) => (prev.data === null ? prev : { ...prev, data: { ...prev.data, view: applyMappingWrite(prev.data.view, write) } }));
      // 남의 쓰기가 끼었으면 그 변경은 이 응답에 없다 - 세 읽기를 다시 한다(K1의 revision 어긋남과 같은 길, 줄 선 쓰기는 이어 간다)
      if (skipped) void load();
    },
    readRevision: () => viewRevision.current,
    withHidden,
    setWithHidden: (next) => {
      hidden.current = next;
      setHidden(next);
      void load();
    },
    setPeekHidden: (isPeeking) => {
      if (peeking.current === isPeeking) return;
      peeking.current = isPeeking;
      // 눈 단추로 이미 숨은 줄을 보고 있으면 받을 것도 돌릴 것도 없다
      if (hidden.current || state.data === null) return;
      if (isPeeking) void startPeek(state.data.asis);
      else void endPeek();
    },
    readWithHidden: () => hidden.current || peeking.current,
    applyAsisEdit: async (result) => {
      const changed = result.document;
      if (changed !== null) editIds.current.set(changed.id, changed.last_edit_id);
      await applyEdited(result.revision, changed === null ? null : (data) => ({ ...data, asis: replaceDocument(data.asis, changed) }));
    },
    applyTobeEdit: async (result) => {
      const changed = result.document;
      if (changed !== null) tobeEditIds.current.set(changed.id, changed.last_edit?.id ?? null);
      await applyEdited(result.revision, changed === null ? null : (data) => ({ ...data, tobe: replaceTobeDocument(data.tobe, changed) }));
    },
    readTobeEditId: (documentId) => tobeEditIds.current.get(documentId) ?? null,
    readEditId: (documentId) => editIds.current.get(documentId) ?? null,
  };
}
