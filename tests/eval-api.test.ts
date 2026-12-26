import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { createTestDb } from "@/lib/db";

const mockFetch = vi.fn();

describe("Exact Evaluation API Contracts & Tenant Isolation", () => {
  const originalEnv = { ...process.env };

  beforeEach(async () => {
    process.env.EVAL_API_ENABLED = "true";
    process.env.GEMINI_API_KEY = "";
    const db = await createTestDb();
    (globalThis as unknown as { __rescueFlowDb?: unknown }).__rescueFlowDb = db;
    (globalThis as unknown as { __rescueFlowDbInit?: unknown }).__rescueFlowDbInit = Promise.resolve(db);

    vi.stubGlobal("fetch", mockFetch);
    mockFetch.mockReset();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.unstubAllGlobals();
  });

  it("rejects calls when EVAL_API_ENABLED is false", async () => {
    process.env.EVAL_API_ENABLED = "false";
    const { POST } = await import("@/app/api/eval/conversations/route");
    const req = new NextRequest("http://localhost:3000/api/eval/conversations", {
      method: "POST",
      body: JSON.stringify({ awb: "DLV1", tms_api_key: "key_eval_12345" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it("executes exact contract, isolates tenants, uses supplied key, and completes write before responding", async () => {
    const authHeaders: string[] = [];
    let writeCompletedBeforeReply = false;

    mockFetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      authHeaders.push(headers.get("Authorization") || "");

      if (url.includes("/v1/ndr")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                ndr_id: "NDR_E1",
                awb: "DLVEVAL100",
                brand: "boAt",
                reason_code: "COD_NOT_READY",
                attempt_no: 1,
                payment_mode: "COD",
                cod_amount: 599,
                customer: { name: "Eval", phone: "9000000000", preferred_language: "en" },
                address: { line1: "1 Rd", city: "Mumbai", pincode: "400001" },
                items: [],
              },
            ],
            page: 1,
            per_page: 10,
            total: 1,
            next_page: null,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/payment-mode")) {
        writeCompletedBeforeReply = true;
        return new Response(
          JSON.stringify({
            awb: "DLVEVAL100",
            status: "NDR",
            payment_mode: "PREPAID_PENDING",
            payment_link: "https://pay.dellivery.example/DLVEVAL100",
            opted_out: false,
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          awb: "DLVEVAL100",
          brand: "boAt",
          status: "NDR",
          payment_mode: "COD",
          cod_amount: 599,
          address: { line1: "1 Rd", city: "Mumbai", pincode: "400001" },
          opted_out: false,
          timeline: [],
        }),
        { status: 200 }
      );
    });

    const createRoute = await import("@/app/api/eval/conversations/route");
    const msgRoute = await import("@/app/api/eval/conversations/[id]/messages/route");

    const createRes = await createRoute.POST(
      new NextRequest("http://localhost:3000/api/eval/conversations", {
        method: "POST",
        body: JSON.stringify({ awb: "DLVEVAL100", tms_api_key: "supplied_eval_key_ABC" }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(typeof created.conversation_id).toBe("string");
    expect(Array.isArray(created.messages)).toBe(true);
    expect(created.messages[0].text.length).toBeGreaterThan(10);

    // Every TMS request used the SUPPLIED key
    expect(authHeaders.every((h) => h === "Bearer supplied_eval_key_ABC")).toBe(true);

    // Turn 1: ask for prepaid
    const t1 = await msgRoute.POST(
      new NextRequest(`http://localhost:3000/api/eval/conversations/${created.conversation_id}/messages`, {
        method: "POST",
        body: JSON.stringify({ text: "I did not have cash. Send me a UPI link" }),
      }),
      { params: Promise.resolve({ id: created.conversation_id }) }
    );
    expect(t1.status).toBe(200);
    expect(writeCompletedBeforeReply).toBe(false);

    // Turn 2: confirm -> MUST complete TMS write BEFORE returning!
    const t2 = await msgRoute.POST(
      new NextRequest(`http://localhost:3000/api/eval/conversations/${created.conversation_id}/messages`, {
        method: "POST",
        body: JSON.stringify({ text: "Yes, correct" }),
      }),
      { params: Promise.resolve({ id: created.conversation_id }) }
    );
    expect(t2.status).toBe(200);
    expect(writeCompletedBeforeReply).toBe(true);
    const t2Json = await t2.json();
    expect(t2Json.messages[0].text).toContain("https://pay.dellivery.example/DLVEVAL100");
  });
});
