import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkUpload,
  confirmUpload,
  ConversionsApiError,
  initUpload,
  isAllowedUploadUrl,
  listUploads,
  putUploadFile,
  readUpload,
  UPLOAD_MAX_BYTES,
  UPLOAD_MEDIA_TYPES,
} from "../src/admin/conversions/app/api-client";

const CONNECTION_ID = "01890a5d-ac96-7b3c-8f00-000000000001";
const UPLOAD_ID = "01890a5d-ac96-7b3c-8f00-0000000000aa";
const CHECKSUM = "a".repeat(64);
const UPLOAD_URL = `https://post.kodigital.app/v1/uploads/${UPLOAD_ID}`;

interface Call { url: string; method: string; headers: Headers; body: unknown }

let calls: Call[];
let responses: Response[];

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  calls = [];
  responses = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    const next = responses.shift();
    if (!next) throw new Error("unexpected fetch");
    return next;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest;
});

describe("upload API helpers", () => {
  it("pins the size cap and the exact media types the service accepts", () => {
    expect(UPLOAD_MAX_BYTES).toBe(20_971_520);
    expect(UPLOAD_MEDIA_TYPES).toEqual({
      csv: "text/csv",
      json: "application/json",
      xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  });

  it("lists uploads for one connection with a GET and no idempotency key", async () => {
    responses.push(json(200, { items: [], next_cursor: null }));
    await listUploads(CONNECTION_ID);
    responses.push(json(200, { items: [], next_cursor: null }));
    await listUploads(CONNECTION_ID, "next+page");
    expect(calls[0]).toMatchObject({ method: "GET", url: `/api/admin/conversions/v1/uploads?connection_id=${CONNECTION_ID}&limit=50` });
    expect(calls[0]!.headers.get("idempotency-key")).toBeNull();
    expect(calls[1]!.url).toBe(`/api/admin/conversions/v1/uploads?connection_id=${CONNECTION_ID}&limit=50&cursor=next%2Bpage`);
  });

  it("starts an upload with the exact body and reuses the key only when the attempt did not finish", async () => {
    const body = { connection_id: CONNECTION_ID, filename: "report.csv", media_type: "text/csv", byte_count: 12, checksum: CHECKSUM };
    responses.push(json(503, { error: { code: "dependency_unavailable", message: "x" } }));
    await expect(initUpload(body)).rejects.toBeInstanceOf(ConversionsApiError);
    responses.push(json(201, { result: { upload_id: UPLOAD_ID } }));
    await initUpload(body);
    responses.push(json(201, { result: { upload_id: UPLOAD_ID } }));
    await initUpload(body);
    expect(calls.map((call) => call.url)).toEqual(Array(3).fill("/api/admin/conversions/v1/uploads/init"));
    expect(calls.every((call) => call.method === "POST")).toBe(true);
    expect(calls[0]!.body).toEqual(body);
    const keys = calls.map((call) => call.headers.get("idempotency-key"));
    expect(keys.every((key) => typeof key === "string" && key.length >= 8)).toBe(true);
    // Server error: the retry must reuse the key so it cannot create a second upload.
    expect(keys[1]).toBe(keys[0]);
    // After success a new upload gets a fresh key.
    expect(keys[2]).not.toBe(keys[1]);
  });

  it("checks, confirms and reads one upload on the right paths with the right bodies", async () => {
    responses.push(json(200, { result: { upload_id: UPLOAD_ID, state: "checked" } }));
    await checkUpload(UPLOAD_ID, CHECKSUM);
    responses.push(json(202, { result: { upload_id: UPLOAD_ID, state: "sent" } }));
    await confirmUpload(UPLOAD_ID, CHECKSUM, 42);
    responses.push(json(200, { result: { upload_id: UPLOAD_ID } }));
    await readUpload(UPLOAD_ID);
    expect(calls.map(({ method, url, body }) => ({ method, url, body }))).toEqual([
      { method: "POST", url: `/api/admin/conversions/v1/uploads/${UPLOAD_ID}/complete`, body: { checksum: CHECKSUM } },
      { method: "POST", url: `/api/admin/conversions/v1/uploads/${UPLOAD_ID}/confirm`, body: { checksum: CHECKSUM, valid_rows: 42 } },
      { method: "GET", url: `/api/admin/conversions/v1/uploads/${UPLOAD_ID}`, body: undefined },
    ]);
    expect(calls[0]!.headers.get("idempotency-key")).toBeTruthy();
    expect(calls[1]!.headers.get("idempotency-key")).toBeTruthy();
  });

  it("drops the key after a refusal so a fresh confirm is not replayed as the old refusal, and exposes the reason", async () => {
    responses.push(json(409, { error: { code: "conflict", message: "Check again.", reason: "check_again" } }));
    const error = await confirmUpload(UPLOAD_ID, CHECKSUM, 1).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConversionsApiError);
    expect((error as ConversionsApiError).reason).toBe("check_again");
    expect((error as ConversionsApiError).status).toBe(409);
    responses.push(json(202, { result: { upload_id: UPLOAD_ID, state: "sent" } }));
    await confirmUpload(UPLOAD_ID, CHECKSUM, 1);
    expect(calls[1]!.headers.get("idempotency-key")).not.toBe(calls[0]!.headers.get("idempotency-key"));
  });

  it("keeps the confirm key after a network failure so a retry cannot send twice", async () => {
    (globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mockImplementationOnce(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), method: init?.method ?? "GET", headers: new Headers(init?.headers), body: undefined });
      throw new TypeError("network down");
    });
    await expect(confirmUpload(UPLOAD_ID, CHECKSUM, 3)).rejects.toMatchObject({ code: "dependency_unavailable" });
    responses.push(json(202, { result: { upload_id: UPLOAD_ID } }));
    await confirmUpload(UPLOAD_ID, CHECKSUM, 3);
    expect(calls[1]!.headers.get("idempotency-key")).toBe(calls[0]!.headers.get("idempotency-key"));
  });

  it("refuses malformed upload ids before any request", async () => {
    expect(() => checkUpload("../connections", CHECKSUM)).toThrow(ConversionsApiError);
    expect(() => readUpload("not-a-uuid")).toThrow(ConversionsApiError);
    expect(calls).toHaveLength(0);
  });
});

class FakeXhr {
  static last: FakeXhr | null = null;
  static reply: { status: number; body: string } | "network" = { status: 201, body: "" };
  status = 0;
  responseText = "";
  method = "";
  url = "";
  headers: Record<string, string> = {};
  sent: Blob | null = null;
  upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;

  constructor() { FakeXhr.last = this; }
  open(method: string, url: string) { this.method = method; this.url = url; }
  setRequestHeader(name: string, value: string) { this.headers[name] = value; }
  send(body: Blob) {
    this.sent = body;
    this.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 });
    const reply = FakeXhr.reply;
    if (reply === "network") { this.onerror?.(); return; }
    this.status = reply.status;
    this.responseText = reply.body;
    this.onload?.();
  }
}

describe("putUploadFile", () => {
  beforeEach(() => {
    FakeXhr.last = null;
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = FakeXhr;
  });

  it.each([
    `http://post.kodigital.app/v1/uploads/${UPLOAD_ID}`,
    `https://post.kodigital.app/v1/uploads/${UPLOAD_ID}?x=1`,
    `https://post.kodigital.app/v1/uploads/${UPLOAD_ID}#frag`,
    `https://user:pass@post.kodigital.app/v1/uploads/${UPLOAD_ID}`,
    "https://post.kodigital.app/v1/uploads/not-an-id",
    `https://post.kodigital.app/v1/uploads/${UPLOAD_ID}/extra`,
    `https://post.kodigital.app/api/admin/conversions/v1/connections/${UPLOAD_ID}/archive`,
    "javascript:alert(1)",
    "/v1/uploads/relative",
    `https://evil.example/v1/uploads/${UPLOAD_ID}`,
    `https://post.kodigital.app.evil.example/v1/uploads/${UPLOAD_ID}`,
    `https://evil.post.kodigital.app/v1/uploads/${UPLOAD_ID}`,
    `https://post.kodigital.app:8443/v1/uploads/${UPLOAD_ID}`,
    `https://user@post.kodigital.app/v1/uploads/${UPLOAD_ID}`,
  ])("refuses the upload link %s without sending anything", async (url) => {
    expect(isAllowedUploadUrl(url)).toBe(false);
    await expect(putUploadFile(url, "ticket", new Blob(["a"]), "text/csv")).rejects.toMatchObject({ code: "invalid_upload_url" });
    expect(FakeXhr.last).toBeNull();
  });

  it("PUTs the bytes with the ticket and media type and reports progress", async () => {
    expect(isAllowedUploadUrl(UPLOAD_URL)).toBe(true);
    FakeXhr.reply = { status: 201, body: JSON.stringify({ upload_id: UPLOAD_ID, state: "uploaded", byte_count: 3, checksum: CHECKSUM }) };
    const progress: number[] = [];
    const file = new Blob(["a,b"]);
    const result = await putUploadFile(UPLOAD_URL, "tkt.123", file, "text/csv", (value) => progress.push(value));
    expect(result).toEqual({ upload_id: UPLOAD_ID, state: "uploaded", byte_count: 3, checksum: CHECKSUM });
    expect(FakeXhr.last).toMatchObject({ method: "PUT", url: UPLOAD_URL, headers: { Authorization: "Bearer tkt.123", "Content-Type": "text/csv" } });
    expect(FakeXhr.last!.sent).toBe(file);
    expect(progress).toEqual([0.5, 1]);
  });

  it("rejects with the upload service's error code and a plain message", async () => {
    FakeXhr.reply = { status: 401, body: JSON.stringify({ error: { code: "ticket_expired" } }) };
    const error = await putUploadFile(UPLOAD_URL, "t", new Blob(["a"]), "text/csv").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConversionsApiError);
    expect(error).toMatchObject({ status: 401, code: "ticket_expired", message: "The upload link expired. Choose the file again." });

    FakeXhr.reply = { status: 500, body: "not json" };
    await expect(putUploadFile(UPLOAD_URL, "t", new Blob(["a"]), "text/csv")).rejects.toMatchObject({ status: 500, code: "upload_failed" });

    FakeXhr.reply = { status: 201, body: "{}" };
    await expect(putUploadFile(UPLOAD_URL, "t", new Blob(["a"]), "text/csv")).rejects.toMatchObject({ code: "invalid_response" });

    FakeXhr.reply = "network";
    await expect(putUploadFile(UPLOAD_URL, "t", new Blob(["a"]), "text/csv")).rejects.toMatchObject({ status: 0, code: "upload_network_error" });
  });
});
