// 두 Tree 위의 찾기 줄(44px) - 왼쪽은 As-is 묶음 찾기, 오른쪽은 To-be 찾기(/). 칸은 아래 Tree와 같은 세로줄에 선다(styles/assign.css .asg-sbar).
"use client";

import { Search } from "lucide-react";

import { formatAssignKey } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";

interface TreeSearchBarProps {
  asisQuery: string;
  tobeQuery: string;
  onAsisQuery: (query: string) => void;
  onTobeQuery: (query: string) => void;
}

export function TreeSearchBar({ asisQuery, tobeQuery, onAsisQuery, onTobeQuery }: TreeSearchBarProps) {
  const { t } = useI18n();
  return (
    <div className="asg-sbar" role="search">
      <label className="asg-search">
        <Search size={14} strokeWidth={1.5} aria-hidden />
        <input
          type="search"
          value={asisQuery}
          placeholder={t("assign.asis.search")}
          aria-label={t("assign.asis.search")}
          data-testid="assign-asis-search"
          onChange={(event) => onAsisQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.currentTarget.blur();
          }}
        />
      </label>
      <span aria-hidden />
      <label className="asg-search">
        <Search size={14} strokeWidth={1.5} aria-hidden />
        <input
          type="search"
          value={tobeQuery}
          placeholder={t("assign.tobe.search")}
          aria-label={t("assign.tobe.search")}
          data-testid="assign-tobe-search"
          onChange={(event) => onTobeQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.currentTarget.blur();
          }}
        />
        <kbd>{formatAssignKey("find")}</kbd>
      </label>
    </div>
  );
}
