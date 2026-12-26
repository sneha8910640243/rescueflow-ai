import { describe, expect, it } from "vitest";
import { createTestDb } from "@/lib/db";
import { TmsClient, TmsApiError } from "@/lib/tms/client";
import { syncNdrEventsFromTms } from "@/lib/tms/sync";
import { encryptSecret, sha256Hex } from "@/lib/security/crypto";
import { reserveRateLimitSlot } from "@/lib/tms/rate-limiter";

describe("TMS Client Resilience, Pagination & Rate Limiting", () => {
  it("retries HTTP 429 honoring Retry-After and HTTP 500 with bounded retries", async () => {
    let calls = 0;
    const mockFetch: typeof fetch = async () => {
      calls++;
      if (calls === 1) {
        return new Response(JSON.stringify({ error: "rate_limited" }), {
          status: 429,
          headers: { "Retry-After": "1" },
        });
      }
      if (calls === 2) {
        return new Response(JSON.stringify({ error: "flaky" }), { status: 500 });
      }
      return new Response(
        JSON.stringify({ pincode: "560038", valid: true, serviceable: true }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const tms = new TmsClient({
      apiKey: "test-key-123",
      fetchImpl: mockFetch,
      skipSleep: true,
      maxRetries: 3,
    });

    const res = await tms.checkPincode("560038");
    expect(res).toEqual({ pincode: "560038", valid: true, serviceable: true });
    expect(calls).toBe(3);
  });

  it("classifies persistent 401 as non-retryable UNAUTHORIZED", async () => {
    let calls = 0;
    const tms = new TmsClient({
      apiKey: "bad-key",
      skipSleep: true,
      fetchImpl: async () => {
        calls++;
        return new Response("{}", { status: 401 });
      },
    });

    await expect(tms.getShipment("DLV1")).rejects.toBeInstanceOf(TmsApiError);
    expect(calls).toBe(1);
  });

  it("paginates GET /v1/ndr across next_page cursors and persists sync state", async () => {
    const db = await createTestDb();
    await db.query(
      `INSERT INTO tenants (id, name, api_key_hash, encrypted_api_key) VALUES ('t1','T1',$1,$2)`,
      [sha256Hex("k1"), encryptSecret("k1")]
    );

    const pagesRequested: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = new URL(String(input));
      const page = Number(url.searchParams.get("page") || 1);
      pagesRequested.push(String(page));
      if (page === 1) {
        return new Response(
          JSON.stringify({
            data: [
              {
                ndr_id: "NDR1",
                awb: "DLV001",
                brand: "boAt",
                reason_code: "CUSTOMER_NOT_REACHABLE",
                attempt_no: 1,
                payment_mode: "COD",
                cod_amount: 499,
                customer: { name: "A", phone: "9000000001", preferred_language: "en" },
                address: { line1: "1 Rd", city: "Mumbai", pincode: "400001" },
                items: [],
              },
            ],
            page: 1,
            per_page: 1,
            total: 2,
            next_page: 2,
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          data: [
            {
              ndr_id: "NDR2",
              awb: "DLV002",
              brand: "Plum",
              reason_code: "ADDRESS_ISSUE",
              attempt_no: 1,
              payment_mode: "COD",
              cod_amount: 799,
              customer: { name: "B", phone: "9000000002", preferred_language: "hi" },
              address: { line1: "2 Rd", city: "Delhi", pincode: "110001" },
              items: [],
            },
          ],
          page: 2,
          per_page: 1,
          total: 2,
          next_page: null,
        }),
        { status: 200 }
      );
    };

    const tms = new TmsClient({ apiKey: "k1", db, fetchImpl: mockFetch, skipSleep: true });
    const result = await syncNdrEventsFromTms(db, tms, "t1", { maxPages: 5, perPage: 1 });
    expect(result.pagesFetched).toBe(2);
    expect(result.imported).toBe(2);
    expect(pagesRequested).toEqual(["1", "2"]);

    const rows = await db.query("SELECT awb FROM ndr_cases WHERE tenant_id = 't1'");
    expect(rows.rowCount).toBe(2);
    await db.close();
  });

  it("enforces durable per-API-key 30 req/min rate limit in PostgreSQL", async () => {
    const db = await createTestDb();
    const nowMs = Date.parse("2026-12-26T10:00:10.000Z");
    const results = [];
    for (let i = 0; i < 31; i++) {
      results.push(await reserveRateLimitSlot(db, "shared-key", { nowMs, limit: 29 }));
    }
    expect(results.slice(0, 29).every((r) => r.allowed)).toBe(true);
    expect(results[29].allowed).toBe(false);
    expect(results[30].allowed).toBe(false);
    // Different key gets its own independent bucket
    const otherKey = await reserveRateLimitSlot(db, "other-key", { nowMs, limit: 29 });
    expect(otherKey.allowed).toBe(true);
    await db.close();
  });
});
