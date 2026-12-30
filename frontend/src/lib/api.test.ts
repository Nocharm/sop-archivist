// api 단위 테스트 - apiFetch의 인증 헤더 선택·오류 detail 추출·204/네트워크 처리를 fetch 스텁으로 확인한다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, apiFetch, apiFetchBlobWithName, readDispositionFileName, setAuthToken, setTokenRenewer } from "./api";

function stubFetch(response: Response) {
  const fetchMock = vi.fn<typeof fetch>(async () => response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function stubFetchRejecting(reason: unknown) {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(reason));
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function sentHeaders(fetchMock: ReturnType<typeof stubFetch>): Record<string, string> {
  const headers = fetchMock.mock.calls[0]?.[1]?.headers;
  // apiFetch는 headers를 일반 객체로 보낸다
  if (!headers || headers instanceof Headers || Array.isArray(headers)) {
    throw new Error("expected plain-object headers");
  }
  return headers;
}

beforeEach(() => {
  setAuthToken(null);
  setTokenRenewer(null);
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("apiFetch auth headers", () => {
  it("sends bearer when token set", async () => {
    const fetchMock = stubFetch(jsonResponse({}));
    window.localStorage.setItem("sopa.devUser", "qa.lead"); // 토큰이 있으면 dev 헤더는 보내지 않는다
    setAuthToken("t");
    await apiFetch("/me");
    const headers = sentHeaders(fetchMock);
    expect(headers.Authorization).toBe("Bearer t");
    expect(headers["X-Dev-User"]).toBeUndefined();
  });

  it("sends X-Dev-User without token", async () => {
    const fetchMock = stubFetch(jsonResponse({}));
    window.localStorage.setItem("sopa.devUser", "qa.lead");
    await apiFetch("/me");
    const headers = sentHeaders(fetchMock);
    expect(headers["X-Dev-User"]).toBe("qa.lead");
    expect(headers.Authorization).toBeUndefined();
  });

  it("sends no identity header when neither token nor dev user exists", async () => {
    const fetchMock = stubFetch(jsonResponse({}));
    await apiFetch("/me");
    const headers = sentHeaders(fetchMock);
    expect(headers.Authorization).toBeUndefined();
    expect(headers["X-Dev-User"]).toBeUndefined();
  });
});

describe("apiFetch request", () => {
  it("prefixes /api and returns the parsed JSON body", async () => {
    const fetchMock = stubFetch(jsonResponse({ login_id: "qa.lead" }));
    const me = await apiFetch<{ login_id: string }>("/me");
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/me");
    expect(me.login_id).toBe("qa.lead");
  });

  it("sets a JSON content type only when a string body is sent", async () => {
    const withBody = stubFetch(jsonResponse({}));
    await apiFetch("/access/roles", { method: "POST", body: JSON.stringify({ name: "x" }) });
    expect(sentHeaders(withBody)["Content-Type"]).toBe("application/json");

    const withoutBody = stubFetch(jsonResponse({}));
    await apiFetch("/me");
    expect(sentHeaders(withoutBody)["Content-Type"]).toBeUndefined();
  });

  it("returns undefined for 204", async () => {
    stubFetch(new Response(null, { status: 204 }));
    await expect(apiFetch("/access/roles/1", { method: "DELETE" })).resolves.toBeUndefined();
  });
});

describe("apiFetch errors", () => {
  it("throws ApiError with status and detail", async () => {
    stubFetch(jsonResponse({ detail: "missing permission: ai.admin" }, 403));
    const err = await apiFetch("/admin/ai/ping", { method: "POST" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(403);
    expect((err as ApiError).detail).toBe("missing permission: ai.admin");
  });

  it("keeps a rule rejection's code and context", async () => {
    stubFetch(jsonResponse({ detail: { code: "revision_conflict", conflicts: [{ id: 3 }] } }, 409));
    const err = await apiFetch("/bundles/1", { method: "PATCH" }).catch((e: unknown) => e);
    expect((err as ApiError).detail).toBe("revision_conflict");
    expect((err as ApiError).rule).toEqual({ code: "revision_conflict", conflicts: [{ id: 3 }] });
  });

  it("joins validation detail", async () => {
    stubFetch(jsonResponse({ detail: [{ msg: "a" }, { msg: "b" }] }, 422));
    const err = await apiFetch("/access/roles", { method: "POST" }).catch((e: unknown) => e);
    expect((err as ApiError).status).toBe(422);
    expect((err as ApiError).detail).toBe("a; b");
  });

  it("keeps the raw text as detail when the body is not JSON", async () => {
    stubFetch(new Response("<html>bad gateway</html>", { status: 502 }));
    const err = await apiFetch("/me").catch((e: unknown) => e);
    expect((err as ApiError).status).toBe(502);
    expect((err as ApiError).detail).toBe("<html>bad gateway</html>");
  });

  it("turns a network failure into ApiError with status 0", async () => {
    stubFetchRejecting(new TypeError("Failed to fetch"));
    const err = await apiFetch("/me").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(0);
    expect((err as ApiError).detail).toBe("Failed to fetch");
  });

  it("lets an aborted request through untouched", async () => {
    const abort = new DOMException("aborted", "AbortError");
    stubFetchRejecting(abort);
    await expect(apiFetch("/me")).rejects.toBe(abort);
  });
});

// 요청마다 실은 Authorization - 토큰 없이 나간 요청은 null
function sentBearers(fetchMock: ReturnType<typeof vi.fn<typeof fetch>>): (string | null)[] {
  return fetchMock.mock.calls.map(([, init]) => {
    const headers = init?.headers;
    if (!headers || headers instanceof Headers || Array.isArray(headers)) return null;
    return headers.Authorization ?? null;
  });
}

// 401을 받으면 그 응답을, 아니면 200 {} - 토큰마다 다른 답을 주려고 요청의 Authorization을 본다
function stubFetchByBearer(isAccepted: (bearer: string | null) => boolean) {
  const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
    const headers = init?.headers;
    const bearer = headers && !(headers instanceof Headers) && !Array.isArray(headers) ? (headers.Authorization ?? null) : null;
    return isAccepted(bearer) ? jsonResponse({ ok: true }) : jsonResponse({ detail: "token expired" }, 401);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("apiFetch silent token renewal on 401", () => {
  it("renews once and resends the request once with the new token", async () => {
    setAuthToken("old");
    const renewer = vi.fn(async () => "new");
    setTokenRenewer(renewer);
    const fetchMock = stubFetchByBearer((bearer) => bearer === "Bearer new");

    const body = JSON.stringify({ name: "x" });
    await expect(apiFetch("/access/roles", { method: "POST", body })).resolves.toEqual({ ok: true });

    expect(renewer).toHaveBeenCalledTimes(1);
    expect(sentBearers(fetchMock)).toEqual(["Bearer old", "Bearer new"]);
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(body);
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe("POST");
  });

  it("later requests carry the renewed token without renewing again", async () => {
    setAuthToken("old");
    const renewer = vi.fn(async () => "new");
    setTokenRenewer(renewer);
    const fetchMock = stubFetchByBearer((bearer) => bearer === "Bearer new");

    await apiFetch("/me");
    await apiFetch("/me");

    expect(renewer).toHaveBeenCalledTimes(1);
    expect(sentBearers(fetchMock)).toEqual(["Bearer old", "Bearer new", "Bearer new"]);
  });

  it("surfaces the original 401 when the silent renewal fails", async () => {
    setAuthToken("old");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    setTokenRenewer(vi.fn(async () => {
      throw new Error("login_required");
    }));
    const fetchMock = stubFetchByBearer(() => false);

    const err = await apiFetch("/me").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(401);
    expect((err as ApiError).detail).toBe("token expired");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("surfaces the original 401 when the renewal returns no token", async () => {
    setAuthToken("old");
    setTokenRenewer(vi.fn(async () => null));
    const fetchMock = stubFetchByBearer(() => false);

    const err = await apiFetch("/me").catch((e: unknown) => e);

    expect((err as ApiError).status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not loop when the resent request is 401 again", async () => {
    setAuthToken("old");
    const renewer = vi.fn(async () => "new");
    setTokenRenewer(renewer);
    const fetchMock = stubFetchByBearer(() => false);

    const err = await apiFetch("/me").catch((e: unknown) => e);

    expect((err as ApiError).status).toBe(401);
    expect(renewer).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not renew again for requests sent with a token the server rejected right after renewing", async () => {
    setAuthToken("old");
    const renewer = vi.fn(async () => "new");
    setTokenRenewer(renewer);
    const fetchMock = stubFetchByBearer(() => false);

    await apiFetch("/me").catch(() => undefined);
    const err = await apiFetch("/me").catch((e: unknown) => e);

    expect((err as ApiError).status).toBe(401);
    expect(renewer).toHaveBeenCalledTimes(1);
    expect(sentBearers(fetchMock)).toEqual(["Bearer old", "Bearer new", "Bearer new"]);
  });

  it("waits 30 seconds after a failed renewal before trying again", async () => {
    vi.useFakeTimers();
    try {
      setAuthToken("old");
      const renewer = vi.fn<() => Promise<string | null>>(async () => null);
      setTokenRenewer(renewer);
      stubFetchByBearer((bearer) => bearer === "Bearer new");

      await apiFetch("/me").catch(() => undefined);
      vi.advanceTimersByTime(29_000);
      const early = await apiFetch("/me").catch((e: unknown) => e);
      expect((early as ApiError).status).toBe(401);
      expect(renewer).toHaveBeenCalledTimes(1);

      renewer.mockResolvedValue("new");
      vi.advanceTimersByTime(2_000);
      await expect(apiFetch("/me")).resolves.toEqual({ ok: true });
      expect(renewer).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shares one renewal between requests that get 401 at the same time", async () => {
    setAuthToken("old");
    let finishRenewal: (token: string) => void = () => {};
    const renewer = vi.fn(() => new Promise<string | null>((resolve) => {
      finishRenewal = resolve;
    }));
    setTokenRenewer(renewer);
    const fetchMock = stubFetchByBearer((bearer) => bearer === "Bearer new");

    const pending = Promise.all([apiFetch("/a"), apiFetch("/b"), apiFetch("/c")]);
    await vi.waitFor(() => expect(renewer).toHaveBeenCalled());
    // 셋 모두 401을 받고 갱신을 기다리는 동안 두 번째 갱신이 시작되지 않는다
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    finishRenewal("new");

    await expect(pending).resolves.toHaveLength(3);
    expect(renewer).toHaveBeenCalledTimes(1);
    expect(sentBearers(fetchMock).slice(3)).toEqual(["Bearer new", "Bearer new", "Bearer new"]);
  });

  it("leaves dev mode untouched - a 401 without a token is not retried", async () => {
    window.localStorage.setItem("sopa.devUser", "qa.lead");
    const renewer = vi.fn(async () => "new");
    setTokenRenewer(renewer);
    const fetchMock = stubFetch(jsonResponse({ detail: "unknown user" }, 401));

    const err = await apiFetch("/me").catch((e: unknown) => e);

    expect((err as ApiError).status).toBe(401);
    expect(renewer).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not resend a request the caller aborted while renewing", async () => {
    setAuthToken("old");
    const controller = new AbortController();
    setTokenRenewer(vi.fn(async () => {
      controller.abort();
      return "new";
    }));
    const fetchMock = stubFetchByBearer((bearer) => bearer === "Bearer new");

    const err = await apiFetch("/me", { signal: controller.signal }).catch((e: unknown) => e);

    expect((err as ApiError).status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not resend a stream body, which cannot be sent twice", async () => {
    setAuthToken("old");
    const renewer = vi.fn(async () => "new");
    setTokenRenewer(renewer);
    const fetchMock = stubFetchByBearer((bearer) => bearer === "Bearer new");

    const body = new ReadableStream<Uint8Array>();
    const err = await apiFetch("/upload", { method: "POST", body }).catch((e: unknown) => e);

    expect((err as ApiError).status).toBe(401);
    expect(renewer).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("resends a FormData body as is", async () => {
    setAuthToken("old");
    setTokenRenewer(vi.fn(async () => "new"));
    const fetchMock = stubFetchByBearer((bearer) => bearer === "Bearer new");

    const body = new FormData();
    body.append("file", new Blob(["x"]), "a.docx");
    await apiFetch("/documents", { method: "POST", body });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(body);
  });

  it("does not renew a request that went out before sign-out", async () => {
    const renewer = vi.fn(async () => "new");
    setTokenRenewer(renewer);
    setAuthToken("old");
    const fetchMock = vi.fn<typeof fetch>(async () => {
      setAuthToken(null); // 응답을 기다리는 사이에 로그아웃
      return jsonResponse({ detail: "token expired" }, 401);
    });
    vi.stubGlobal("fetch", fetchMock);

    const err = await apiFetch("/me").catch((e: unknown) => e);

    expect((err as ApiError).status).toBe(401);
    expect(renewer).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("readDispositionFileName", () => {
  it("reads the UTF-8 file name from Content-Disposition", () => {
    expect(readDispositionFileName(`attachment; filename="BND-0004____20261113-0905.xlsx"; filename*=UTF-8''BND-0004_%EC%A0%9C%EB%AA%A9_20261113-0905.xlsx`)).toBe("BND-0004_제목_20261113-0905.xlsx");
    expect(readDispositionFileName(`attachment; filename="a.xlsx"`)).toBe("a.xlsx");
    expect(readDispositionFileName(null)).toBeNull();
  });
});

describe("apiFetchBlobWithName", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns the blob with the name the server built", async () => {
    stubFetch(new Response("x", { headers: { "Content-Disposition": `attachment; filename="a.xlsx"` } }));
    const result = await apiFetchBlobWithName("/bundles/1/export.xlsx");
    expect(result.fileName).toBe("a.xlsx");
    expect(await result.blob.text()).toBe("x");
  });
});
