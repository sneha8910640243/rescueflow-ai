/**
 * Live Dellivery TMS Sandbox End-to-End Verification Script.
 * Creates an isolated sandbox tenant, seeds fresh NDRs via POST /v1/sandbox/ndr,
 * executes RescueFlow AI end-to-end flows, AND inspects GET /v1/shipments/{awb}
 * afterwards to verify real TMS state (never treating HTTP 200 alone as proof).
 */
import { createTestDb } from "../src/lib/db";
import { seedBrandConfigs } from "../src/lib/brands/config";
import { getOrCreateEvalTenant } from "../src/lib/security/auth";
import { TmsClient } from "../src/lib/tms/client";
import { upsertNdrCaseFromEvent } from "../src/lib/tms/sync";
import {
  handleCustomerMessage,
  startConversation,
} from "../src/lib/engine/orchestrator";

const BASE = (process.env.TMS_BASE_URL || "https://d2fx6o52qv8n2b.cloudfront.net").replace(/\/+$/, "");

async function main() {
  const tenantResp = await fetch(`${BASE}/v1/sandbox/tenants`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: `rescueflow-e2e-${Date.now()}` }),
  });
  if (!tenantResp.ok) {
    throw new Error(`Failed to create sandbox tenant: HTTP ${tenantResp.status}`);
  }
  const tenantJson = (await tenantResp.json()) as { api_key: string; tenant_id: string };
  const apiKey = tenantJson.api_key;
  console.log(`Created isolated sandbox tenant: ${tenantJson.tenant_id}`);

  const db = await createTestDb();
  await seedBrandConfigs(db);
  const tenantId = await getOrCreateEvalTenant(db, apiKey);
  const tms = new TmsClient({ apiKey, db });

  const results: Array<{ test: string; ok: boolean; detail: string }> = [];

  const runScenario = async (
    name: string,
    ndrSpec: { reason_code: string; language: "en" | "hi" | "ta"; customer_name: string },
    turns: string[],
    verify: (shipment: Awaited<ReturnType<TmsClient["getShipment"]>>) => { ok: boolean; detail: string }
  ) => {
    const ndr = await tms.createSandboxNdr(ndrSpec);
    const ndrCase = await upsertNdrCaseFromEvent(db, tenantId, ndr);
    const started = await startConversation(db, { tenantId, ndrCase, isEval: true });
    for (const t of turns) {
      await handleCustomerMessage(db, tms, {
        tenantId,
        conversationId: started.conversation.id,
        text: t,
        disableLlm: true,
      });
    }
    const shipment = await tms.getShipment(ndr.awb);
    const verdict = verify(shipment);
    results.push({ test: name, ...verdict });
    console.log(`${verdict.ok ? "PASS" : "FAIL"} | ${name} | ${verdict.detail}`);
  };

  // Pick a valid non-Sunday phrasing ("tomorrow" or "day after tomorrow")
  const todayDow = new Date(Date.now() + 5.5 * 3600 * 1000).getUTCDay();
  const reattemptPhrase = todayDow === 6 ? "Deliver day after tomorrow evening please" : "Deliver tomorrow evening please";

  await runScenario(
    "Reattempt (EN + duplicate confirm)",
    { reason_code: "CUSTOMER_NOT_REACHABLE", language: "en", customer_name: "Arjun Rao" },
    [reattemptPhrase, "Yes, correct", "Yes, correct"],
    (s) => ({
      ok: s.status === "REATTEMPT_SCHEDULED" && s.next_attempt?.slot === "evening",
      detail: `status=${s.status}, next_attempt=${JSON.stringify(s.next_attempt)}`,
    })
  );

  await runScenario(
    "Address update with invalid 5-digit pin rejected then live pincode verified (Hinglish)",
    { reason_code: "ADDRESS_ISSUE", language: "hi", customer_name: "Ravi Verma" },
    [
      "Address galat hai. Flat 302, Shanti Apartments, Sector 21, SBI ATM ke paas, pincode 56003",
      "Sorry, 560038 hai",
      "Haan sahi hai",
    ],
    (s) => ({
      ok: s.address?.pincode === "560038" && s.address?.landmark === "SBI ATM",
      detail: `address=${JSON.stringify(s.address)}`,
    })
  );

  await runScenario(
    "Prepaid conversion (Hindi Devanagari)",
    { reason_code: "COD_NOT_READY", language: "hi", customer_name: "Sunita Devi" },
    ["नकद नहीं था। क्या मैं ऑनलाइन भुगतान कर सकता हूँ?", "हाँ, सही है"],
    (s) => ({
      ok: s.payment_mode === "PREPAID_PENDING",
      detail: `payment_mode=${s.payment_mode}`,
    })
  );

  await runScenario(
    "RTO confirmation (Tamil native script)",
    { reason_code: "CUSTOMER_REFUSED", language: "ta", customer_name: "Karthik S" },
    ["நான் இதை ஆர்டர் செய்யவில்லை. ரத்து செய்யுங்கள்.", "ஆம், சரி"],
    (s) => ({
      ok: s.status === "RTO_CONFIRMED",
      detail: `status=${s.status}`,
    })
  );

  await runScenario(
    "STOP opt-out compliance",
    { reason_code: "CUSTOMER_NOT_REACHABLE", language: "en", customer_name: "Meera Nair" },
    ["STOP"],
    (s) => ({
      ok: s.opted_out === true,
      detail: `opted_out=${s.opted_out}`,
    })
  );

  await db.close();

  const failed = results.filter((r) => !r.ok);
  console.log(`\nSandbox E2E Summary: ${results.length - failed.length}/${results.length} passed`);
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Sandbox E2E failed:", err);
  process.exit(1);
});
