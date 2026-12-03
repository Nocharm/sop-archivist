// 앱 안 이동 버퍼 - 고른 이동은 버퍼 뒤에 일어나고, 그 사이 같은 곳을 다시 고르면 취소된다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NAV_BUFFER_MS, bindNavRouter, getNavState, navigate } from "./nav-buffer";

let push: ReturnType<typeof vi.fn<(href: string) => void>>;
let unbind: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  push = vi.fn<(href: string) => void>();
  unbind = bindNavRouter(push, () => {});
});

afterEach(() => {
  unbind();
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

describe("navigate", () => {
  it("goes to an ordinary address after the buffer", () => {
    navigate("/bundles/5");
    vi.advanceTimersByTime(NAV_BUFFER_MS);
    expect(push).toHaveBeenCalledWith("/bundles/5");
  });

  it("cancels when the same address is picked again inside the buffer", () => {
    navigate("/bundles/5/assign");
    navigate("/bundles/5/assign");
    vi.advanceTimersByTime(NAV_BUFFER_MS);
    expect(push).not.toHaveBeenCalled();
    expect(getNavState().phase).toBe("idle");
  });

  it("goes at once when the move was already confirmed", () => {
    navigate("/bundles/5/export", { immediate: true });
    expect(push).toHaveBeenCalledWith("/bundles/5/export");
  });
});
