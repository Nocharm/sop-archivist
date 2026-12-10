// 표 · 그림 게이트 창(설계 2026-12-10 table-figure-gate §4.6) - 고른 표 · 그림을 보낼 때 이름을 받아 오브젝트로 올리고 바로 매핑한다.
// 쪽마다 이름 칸(두 쪽 다 오브젝트면 "같은 이름" 칸 하나가 기본), 칸 아래 이 묶음의 최근 이름 칩. 미리 채운 이름 · 최근 · 수는 서버 게이트 값을 그리기만 한다(G15).
"use client";

import { Send, X } from "lucide-react";
import { useId, useState } from "react";

import { Modal } from "@/components/modal";
import { Checkbox } from "@/components/ui/checkbox";
import type { ObjectGate, ObjectSendItem } from "@/lib/api-paragraphs";
import { useI18n } from "@/lib/i18n";
import { buildGateObjects, listGateFields, listGateRecent, startGateNames, type GateNames } from "@/lib/paragraph-model";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CHIP, INPUT_FIELD } from "@/lib/ui-classes";

interface ObjectGateDialogProps {
  asis: ObjectGate | null;
  tobe: ObjectGate | null;
  /** 쪽마다 고른 줄 그대로 - 서버가 게이트를 다시 판정한다 */
  picked: { asis: readonly number[]; tobe: readonly number[] };
  onSubmit: (objects: ObjectSendItem[]) => void;
  onClose: () => void;
}

export function ObjectGateDialog({ asis, tobe, picked, onSubmit, onClose }: ObjectGateDialogProps) {
  const { t } = useI18n();
  const formId = useId();
  const [names, setNames] = useState<GateNames>(() => startGateNames(asis, tobe));
  const fields = listGateFields(asis, tobe, names);
  const objects = buildGateObjects(asis, tobe, names, picked);
  const kinds = new Set([asis?.kind, tobe?.kind].filter((kind) => kind !== undefined));
  const titleKey = kinds.size > 1 ? "assign.gate.title.both" : `assign.gate.title.${[...kinds][0] ?? "table"}`;
  const lost = asis !== null && asis.n_uninherited > 0 ? asis : null;
  const setName = (field: "shared" | "asis" | "tobe", value: string) => setNames((prev) => ({ ...prev, [field]: value }));
  const submit = () => {
    if (objects !== null) onSubmit(objects);
  };
  return (
    <Modal
      testId="assign-gate"
      title={t(titleKey)}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={BUTTON_SECONDARY} data-testid="assign-gate-cancel" onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.cancel")}
          </button>
          {/* 단추가 창 바닥(form 밖)이라 form으로 잇는다 - 이름 칸이 둘이어도 Enter = Send(칸 하나일 때만 되던 암묵 제출) */}
          <button type="submit" form={formId} className={BUTTON_PRIMARY} disabled={objects === null} data-testid="assign-gate-send">
            <Send size={16} strokeWidth={1.5} aria-hidden />
            {t("assign.gate.send")}
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {fields.map((field, index) => {
          const gate = field === "asis" ? asis : field === "tobe" ? tobe : (tobe ?? asis);
          const recent = listGateRecent(field, asis, tobe);
          const label = field === "shared" ? t("assign.object.name") : `${t(`assign.gate.side.${field}`)} · ${t("assign.object.name")}`;
          return (
            <div key={field} className="grid gap-1">
              <label className="grid gap-1 text-xs leading-5 text-ink-3">
                {label}
                <input
                  autoFocus={index === 0}
                  className={`${INPUT_FIELD} h-8`}
                  value={names[field]}
                  maxLength={80}
                  data-testid={`assign-gate-name-${field}`}
                  onChange={(event) => setName(field, event.currentTarget.value)}
                />
              </label>
              {gate !== null && (
                <p className="text-xs leading-5 text-ink-3" data-testid={`assign-gate-range-${field}`}>
                  {t(`assign.object.range.${gate.kind}`, { n: gate.n_captions })}
                </p>
              )}
              {recent.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs leading-5 text-ink-3">
                  {t("assign.gate.recent")}
                  {recent.map((name, at) => (
                    <button key={name} type="button" className={CHIP} data-testid={`assign-gate-recent-${field}-${at}`} onClick={() => setName(field, name)}>
                      {name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {asis !== null && tobe !== null && (
          <Checkbox
            checked={names.same}
            onChange={(same) => setNames((prev) => ({ ...prev, same }))}
            testId="assign-gate-same"
            label={t("assign.gate.same")}
          />
        )}
        {lost !== null && (
          <p className="text-xs leading-5 text-ink-3" data-testid="assign-gate-uninherited">
            {t("assign.gate.uninherited", { label: lost.host_label, n: lost.n_uninherited })}
          </p>
        )}
      </form>
    </Modal>
  );
}
