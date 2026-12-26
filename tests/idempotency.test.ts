import { describe, expect, it } from "vitest";
import { createTestDb } from "@/lib/db";
import { TmsClient } from "@/lib/tms/client";
import { executeIdempotentTmsAction } from "@/lib/tms/actions";
import { upsertNdrCaseFromEvent } from "@/lib/tms/sync";
import { startConversation } from "@/lib/engine/orchestrator";
import { seedBrandConfigs } from "@/lib/brands/config";
import { encryptSecret, sha256Hex } from "@/lib/security/crypto";

describe("Idempotency & Critical Lost-Response Recovery", () => {
  async function setupCase() {
    const db = await createTestDb();
    await seedBrandConfigs(db);
    await db.query(
      `INSERT INTO tenants (id, name, api_key_hash, encrypted_api_key) VALUES ('t1','T1',$1,$2)`,
      [sha256Hex("k1"), encryptSecret("k1")]
    );
    const ndrCase = await upsertNdrCaseFromEvent(db, "t1", {
      ndr_id: "NDR1",
      awb: "DLVLOSS100",
      brand: "boAt",
      reason_code: "CUSTOMER_NOT_REACHABLE",
      attempt_no: 1,
      payment_mode: "COD",
      cod_amount: 999,
      customer: { name: "Test", phone: "9876543210", preferred_language: "en" },
      address: { line1: "10 Main Rd", city: "Bengaluru", pincode: "560038" },
      items: [],
    });
    const started = await startConversation(db, { tenantId: "t1", ndrCase });
    return { db, ndrCase, convId: started.conversation.id };
  }

  it("reconciles lost HTTP response via shipment timeline with zero duplicate writes", async () => {
    const { db, convId } = await setupCase();
    const seenKeys: string[] = [];
    let serverApplied = false;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      if (url.pathname.endsWith("/reattempt")) {
        seenKeys.push(headers.get("Idempotency-Key") || "");
        // Server DID apply the write, then HTTP connection dropped!
        serverApplied = true;
        throw new TypeError("fetch failed: socket hang up");
      }
      if (url.pathname === "/v1/shipments/DLVLOSS100") {
        return new Response(
          JSON.stringify({
            awb: "DLVLOSS100",
            status: serverApplied ? "REATTEMPT_SCHEDULED" : "NDR",
            next_attempt: serverApplied ? { date: "2026-12-28", slot: "evening" } : null,
            address: { line1: "10 Main Rd", city: "Bengaluru", pincode: "560038" },
            payment_mode: "COD",
            opted_out: false,
            timeline: serverApplied
              ? [{ at: "2026-12-26T10:00:00Z", event: "REATTEMPT_SCHEDULED", detail: "2026-12-28 evening" }]
              : [],
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    };

    const tms = new TmsClient({
      apiKey: "k1",
      fetchImpl: mockFetch,
      skipSleep: true,
      maxRetries: 2,
    });

    const res = await executeIdempotentTmsAction(db, tms, {
      tenantId: "t1",
      conversationId: convId,
      awb: "DLVLOSS100",
      actionType: "reattempt",
      payload: { date: "2026-12-28", slot: "evening", note: "Customer confirmed" },
    });

    expect(res.ok).toBe(true);
    expect(res.reconciled).toBe(true);
    expect(res.status).toBe("SUCCEEDED");
    // Every retry used the EXACT SAME idempotency key!
    expect(new Set(seenKeys).size).toBe(1);

    const actions = await db.query<{ status: string; reconciled: boolean }>(
      `SELECT status, reconciled FROM tms_actions WHERE awb = 'DLVLOSS100'`
    );
    expect(actions.rowCount).toBe(1);
    expect(actions.rows[0].status).toBe("SUCCEEDED");
    expect(actions.rows[0].reconciled).toBe(true);
    await db.close();
  });

  it("prevents concurrent duplicate logical writes via PostgreSQL partial unique index", async () => {
    const { db, convId } = await setupCase();
    let postCount = 0;
    const mockFetch: typeof fetch = async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/reattempt")) {
        postCount++;
        await new Promise((r) => setTimeout(r, 30));
        return new Response(
          JSON.stringify({
            awb: "DLVLOSS100",
            status: "REATTEMPT_SCHEDULED",
            next_attempt: { date: "2026-12-28", slot: "morning" },
            payment_mode: "COD",
            opted_out: false,
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          awb: "DLVLOSS100",
          status: "NDR",
          payment_mode: "COD",
          opted_out: false,
          timeline: [],
        }),
        { status: 200 }
      );
    };

    const tms = new TmsClient({ apiKey: "k1", fetchImpl: mockFetch, skipSleep: true });
    const [r1, r2] = await Promise.all([
      executeIdempotentTmsAction(db, tms, {
        tenantId: "t1",
        conversationId: convId,
        awb: "DLVLOSS100",
        actionType: "reattempt",
        payload: { date: "2026-12-28", slot: "morning", note: "confirm 1" },
      }),
      executeIdempotentTmsAction(db, tms, {
        tenantId: "t1",
        conversationId: convId,
        awb: "DLVLOSS100",
        actionType: "reattempt",
        payload: { date: "2026-12-28", slot: "morning", note: "confirm 2" },
      }),
    ]);

    expect(r1.idempotencyKey).toBe(r2.idempotencyKey);
    const dbActions = await db.query(`SELECT id FROM tms_actions WHERE awb = 'DLVLOSS100'`);
    expect(dbActions.rowCount).toBe(1);
    expect(postCount).toBeGreaterThanOrEqual(1);
    await db.close();
  });
});
