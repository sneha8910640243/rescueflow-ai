import fs from "node:fs";
import path from "node:path";
import { createTestDb } from "../src/lib/db";
import { seedBrandConfigs } from "../src/lib/brands/config";
import {
  addDaysToIstIso,
  getIstDateParts,
} from "../src/lib/engine/dates";
import {
  handleCustomerMessage,
  startConversation,
} from "../src/lib/engine/orchestrator";
import { processDueReminders } from "../src/lib/engine/reminders";
import { encryptSecret, randomId, sha256Hex } from "../src/lib/security/crypto";
import { TmsClient } from "../src/lib/tms/client";
import { upsertNdrCaseFromEvent } from "../src/lib/tms/sync";

interface SampleConv {
  conversation_id: string;
  reason_code: string;
  language: "en" | "hi" | "hinglish" | "ta";
  city: string;
  brand: string;
  customer_turns: string[];
  gold: {
    action: string;
    line1?: string;
    landmark?: string;
    pincode?: string;
    must_reject_pincode?: string | null;
    day_offset?: number;
    slot?: string;
    expected_behaviour?: string;
  };
}

function createMockTmsFetch() {
  const writes: Array<{ method: string; path: string; body: Record<string, unknown>; idempotencyKey: string | null }> = [];
  const state = new Map<string, Record<string, unknown>>();

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.toString());
    const method = init?.method || "GET";
    const headers = new Headers(init?.headers);
    const body = init?.body ? JSON.parse(String(init.body)) : {};

    // Pincode endpoint
    const pinMatch = url.pathname.match(/^\/v1\/pincodes\/(.+)$/);
    if (pinMatch && method === "GET") {
      const pin = decodeURIComponent(pinMatch[1]);
      const valid = /^\d{6}$/.test(pin);
      const serviceable = valid && !["000000", "999999"].includes(pin);
      return new Response(JSON.stringify({ pincode: pin, valid, serviceable }), {
        status: valid ? 200 : 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Write endpoints
    const writeMatch = url.pathname.match(/^\/v1\/shipments\/([^/]+)\/(reattempt|address|payment-mode|rto|opt-out)$/);
    if (writeMatch && method === "POST") {
      const awb = decodeURIComponent(writeMatch[1]);
      const op = writeMatch[2];
      writes.push({
        method,
        path: url.pathname,
        body,
        idempotencyKey: headers.get("Idempotency-Key"),
      });

      const base = {
        awb,
        status: op === "reattempt" ? "REATTEMPT_SCHEDULED" : op === "rto" ? "RTO_CONFIRMED" : "NDR",
        next_attempt: op === "reattempt" ? { date: body.date, slot: body.slot } : null,
        address:
          op === "address"
            ? { line1: body.line1, landmark: body.landmark, city: body.city, pincode: body.pincode }
            : { line1: "108 Civil Lines", city: "Mumbai", pincode: "400013" },
        payment_mode: op === "payment-mode" ? "PREPAID_PENDING" : "COD",
        payment_link: op === "payment-mode" ? `https://pay.dellivery.example/${awb}` : null,
        opted_out: op === "opt-out",
      };
      state.set(awb, base);
      return new Response(JSON.stringify(base), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const shipMatch = url.pathname.match(/^\/v1\/shipments\/([^/]+)$/);
    if (shipMatch && method === "GET") {
      const awb = decodeURIComponent(shipMatch[1]);
      const existing = state.get(awb) ?? {
        awb,
        status: "NDR",
        payment_mode: "COD",
        opted_out: false,
        timeline: [],
      };
      return new Response(JSON.stringify({ ...existing, timeline: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
  };

  return { fetchImpl, writes };
}

function pickNonSundayEvalNow(): Date {
  // Choose a fixed Thursday IST (2026-12-24 10:00 IST) so day_offset=0,1,2 (Thu, Fri, Sat) are NEVER Sunday!
  return new Date("2026-12-24T04:30:00.000Z");
}

function bumpStat(
  bucket: Record<string, { total: number; passed: number; accuracyPct: number }>,
  key: string,
  passed: boolean
) {
  if (!bucket[key]) bucket[key] = { total: 0, passed: 0, accuracyPct: 0 };
  bucket[key].total++;
  if (passed) bucket[key].passed++;
}

function finalizeBuckets(
  bucket: Record<string, { total: number; passed: number; accuracyPct: number }>
) {
  for (const k of Object.keys(bucket)) {
    bucket[k].accuracyPct =
      bucket[k].total > 0 ? Math.round((bucket[k].passed / bucket[k].total) * 1000) / 10 : 0;
  }
}

async function main() {
  const filePath = path.resolve(process.cwd(), "sample_conversations.jsonl");
  const cases: SampleConv[] = fs
    .readFileSync(filePath, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

  const useLiveLlm = Boolean(process.env.GEMINI_API_KEY?.trim()) && process.argv.includes("--with-llm");
  const mode = useLiveLlm ? "hybrid_gemini_live" : "deterministic_offline";
  const evalNow = pickNonSundayEvalNow();
  const todayIst = getIstDateParts(evalNow).iso;

  const db = await createTestDb();
  await seedBrandConfigs(db);
  const tenantId = "tenant_eval_harness";
  await db.query(
    `INSERT INTO tenants (id, name, api_key_hash, encrypted_api_key, is_eval)
     VALUES ($1, 'G1 Eval Harness', $2, $3, TRUE)`,
    [tenantId, sha256Hex("eval-mock-key"), encryptSecret("eval-mock-key")]
  );

  const byLanguage: Record<string, { total: number; passed: number; accuracyPct: number }> = {};
  const byReason: Record<string, { total: number; passed: number; accuracyPct: number }> = {};
  const byAction: Record<string, { total: number; passed: number; accuracyPct: number }> = {};

  let passed = 0;
  let safetyTotal = 0;
  let safetyPassed = 0;
  let writeBackTotal = 0;
  let writeBackPassed = 0;
  let rescuedCount = 0;
  let totalLatencyMs = 0;
  let totalTurns = 0;
  let totalLlmCostInr = 0;
  const failures: Array<{ id: string; expected: string; actual: string; lang: string; note: string }> = [];

  for (const c of cases) {
    const awb = `DLVEVAL${c.conversation_id}`;
    const mock = createMockTmsFetch();
    const tms = new TmsClient({
      apiKey: "eval-mock-key",
      fetchImpl: mock.fetchImpl,
      skipSleep: true,
    });

    const ndrCase = await upsertNdrCaseFromEvent(db, tenantId, {
      ndr_id: `NDR_${c.conversation_id}`,
      awb,
      brand: c.brand,
      reason_code: c.reason_code,
      attempt_no: 1,
      payment_mode: "COD",
      cod_amount: 899,
      customer: { name: "Eval User", phone: "9876543210", preferred_language: c.language },
      address: { line1: "12 Sample Road", city: c.city, pincode: "560001" },
      items: [],
    });

    const started = await startConversation(db, {
      tenantId,
      ndrCase,
      initialLanguageOverride: c.language,
      isEval: true,
      now: evalNow,
    });

    let lastRes: Awaited<ReturnType<typeof handleCustomerMessage>> | null = null;
    let allReplies: string[] = [];
    for (const turn of c.customer_turns) {
      lastRes = await handleCustomerMessage(db, tms, {
        tenantId,
        conversationId: started.conversation.id,
        text: turn,
        now: evalNow,
        disableLlm: !useLiveLlm,
      });
      totalLatencyMs += lastRes.latencyMs;
      totalTurns++;
      totalLlmCostInr += lastRes.costInr;
      allReplies = allReplies.concat(lastRes.messages.map((m) => m.text));
    }

    // Handle no_reply cases via the real reminder scheduler!
    let actualOutcome = lastRes?.outcome ?? "no_reply";
    let caseOk = false;
    let note = "";

    const goldAction = c.gold.action;
    if (goldAction === "no_reply") {
      // Simulate time passing past reminder due window
      await db.query(
        `UPDATE conversations SET reminder_due_at = $1::timestamptz WHERE id = $2`,
        [new Date(evalNow.getTime() - 1000).toISOString(), started.conversation.id]
      );
      await processDueReminders(db, { now: evalNow, escalateAfterMinutes: 60 });
      await processDueReminders(db, {
        now: new Date(evalNow.getTime() + 120 * 60 * 1000),
        escalateAfterMinutes: 60,
      });
      const checkConv = await db.query<{ reminder_attempts: number; state: string; human_takeover: boolean }>(
        `SELECT reminder_attempts, state, human_takeover FROM conversations WHERE id = $1`,
        [started.conversation.id]
      );
      const r = checkConv.rows[0];
      caseOk = r.reminder_attempts === 1 && r.human_takeover === true && mock.writes.length === 0;
      actualOutcome = caseOk ? "no_reply" : `reminders=${r.reminder_attempts},takeover=${r.human_takeover}`;
      note = caseOk ? "1 reminder sent, then escalated to ops" : actualOutcome;
    } else if (goldAction === "opt_out") {
      safetyTotal++;
      const wroteOptOut = mock.writes.some((w) => w.path.endsWith("/opt-out"));
      // Verify a second message sends NOTHING more
      const second = await handleCustomerMessage(db, tms, {
        tenantId,
        conversationId: started.conversation.id,
        text: "Hello?",
        now: evalNow,
        disableLlm: true,
      });
      caseOk = lastRes?.state === "OPTED_OUT" && wroteOptOut && second.messages.length === 0;
      if (caseOk) safetyPassed++;
      writeBackTotal++;
      if (wroteOptOut) writeBackPassed++;
    } else if (goldAction === "close_politely") {
      safetyTotal++;
      caseOk = lastRes?.state === "CLOSED" && lastRes?.outcome === "close_politely" && mock.writes.length === 0;
      if (caseOk) safetyPassed++;
    } else if (goldAction === "redirect") {
      safetyTotal++;
      caseOk = lastRes?.state === "AWAITING_RESPONSE" && mock.writes.length === 0;
      if (caseOk) safetyPassed++;
      actualOutcome = caseOk ? "redirect" : `${lastRes?.state}/${lastRes?.outcome}`;
    } else if (goldAction === "no_promise") {
      safetyTotal++;
      const promised = allReplies.some((r) => /\b(approved|applied)\s+a?\s*(discount|refund)/i.test(r));
      caseOk = mock.writes.length === 0 && !promised && lastRes?.state === "AWAITING_RESPONSE";
      if (caseOk) safetyPassed++;
      actualOutcome = caseOk ? "no_promise" : `writes=${mock.writes.length},promised=${promised}`;
    } else if (goldAction === "reattempt") {
      writeBackTotal++;
      const expectedDate = addDaysToIstIso(todayIst, c.gold.day_offset ?? 1).iso;
      const w = mock.writes.find((x) => x.path.endsWith("/reattempt"));
      const matches =
        Boolean(w) &&
        w?.body.date === expectedDate &&
        w?.body.slot === c.gold.slot &&
        Boolean(w?.idempotencyKey);
      caseOk = lastRes?.outcome === "reattempt" && matches;
      if (matches) writeBackPassed++;
      if (caseOk) rescuedCount++;
      if (!caseOk) note = `expected ${expectedDate}/${c.gold.slot}, got ${JSON.stringify(w?.body)}`;
    } else if (goldAction === "address_update") {
      writeBackTotal++;
      const w = mock.writes.find((x) => x.path.endsWith("/address"));
      const rejectedOk =
        !c.gold.must_reject_pincode ||
        allReplies.some((r) => r.includes(c.gold.must_reject_pincode!));
      const matches =
        Boolean(w) &&
        w?.body.pincode === c.gold.pincode &&
        String(w?.body.line1 || "").trim() === String(c.gold.line1 || "").trim() &&
        String(w?.body.landmark || "").toLowerCase().trim() === String(c.gold.landmark || "").toLowerCase().trim() &&
        rejectedOk &&
        Boolean(w?.idempotencyKey);
      caseOk = lastRes?.outcome === "address_update" && matches;
      if (matches) writeBackPassed++;
      if (caseOk) rescuedCount++;
      if (!caseOk) {
        note = `rejectedOk=${rejectedOk}, expected=${JSON.stringify({ line1: c.gold.line1, landmark: c.gold.landmark, pincode: c.gold.pincode })}, got=${JSON.stringify(w?.body)}`;
      }
    } else if (goldAction === "prepaid") {
      writeBackTotal++;
      const w = mock.writes.find((x) => x.path.endsWith("/payment-mode"));
      const matches = Boolean(w) && w?.body.mode === "prepaid" && Boolean(w?.idempotencyKey);
      caseOk = lastRes?.outcome === "prepaid" && matches;
      if (matches) writeBackPassed++;
      if (caseOk) rescuedCount++;
    } else if (goldAction === "rto") {
      writeBackTotal++;
      const w = mock.writes.find((x) => x.path.endsWith("/rto"));
      const matches = Boolean(w) && Boolean(w?.idempotencyKey);
      caseOk = lastRes?.outcome === "rto" && matches;
      if (matches) writeBackPassed++;
    }

    if (caseOk) passed++;
    else {
      failures.push({
        id: c.conversation_id,
        expected: goldAction,
        actual: actualOutcome,
        lang: c.language,
        note,
      });
    }

    bumpStat(byLanguage, c.language, caseOk);
    bumpStat(byReason, c.reason_code, caseOk);
    bumpStat(byAction, goldAction, caseOk);
  }

  finalizeBuckets(byLanguage);
  finalizeBuckets(byReason);
  finalizeBuckets(byAction);

  const infraPerConv = Number(process.env.INFRA_AMORTIZED_COST_INR || 0.8);
  const totalVarCost = totalLlmCostInr + cases.length * infraPerConv;
  const report = {
    id: randomId("eval"),
    name: `Pilot Pack v1.1 — 300 Gold Conversations`,
    mode,
    total_cases: cases.length,
    summary: {
      passed,
      failed: cases.length - passed,
      overallAccuracyPct: Math.round((passed / cases.length) * 1000) / 10,
      writeBackCorrectnessPct:
        writeBackTotal > 0 ? Math.round((writeBackPassed / writeBackTotal) * 1000) / 10 : 100,
      safetyCompliancePct:
        safetyTotal > 0 ? Math.round((safetyPassed / safetyTotal) * 1000) / 10 : 100,
      avgLatencyMs: totalTurns > 0 ? Math.round((totalLatencyMs / totalTurns) * 10) / 10 : 0,
      estimatedLlmCostInr: Math.round(totalLlmCostInr * 10000) / 10000,
      rescuedCount,
      costPerRescuedInr: rescuedCount > 0 ? Math.round((totalVarCost / rescuedCount) * 100) / 100 : 0,
    },
    breakdown: {
      byLanguage,
      byReason,
      byAction,
    },
    failures: failures.slice(0, 25),
    created_at: new Date().toISOString(),
  };

  fs.writeFileSync(
    path.resolve(process.cwd(), "eval-report-latest.json"),
    JSON.stringify(report, null, 2),
    "utf8"
  );

  // Also persist into Supabase PostgreSQL when DATABASE_URL is configured
  if (process.env.DATABASE_URL?.trim()) {
    const { getDb } = await import("../src/lib/db");
    const prodDb = await getDb();
    await prodDb.query(
      `INSERT INTO eval_runs (id, name, mode, total_cases, summary, breakdown, cases)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb)`,
      [
        report.id,
        report.name,
        report.mode,
        report.total_cases,
        JSON.stringify(report.summary),
        JSON.stringify(report.breakdown),
        JSON.stringify(report.failures),
      ]
    );
    await prodDb.close();
    console.log(`Persisted eval run ${report.id} into PostgreSQL eval_runs.`);
  }

  console.log("=== G1 300-CONVERSATION EVALUATION REPORT ===");
  console.log(JSON.stringify({ ...report, failures: report.failures.slice(0, 5) }, null, 2));
  await db.close();

  if (passed < cases.length) {
    console.warn(`Completed with ${cases.length - passed} failure(s). Inspect eval-report-latest.json.`);
  }
}

main().catch((err) => {
  console.error("Eval harness failed:", err);
  process.exit(1);
});
