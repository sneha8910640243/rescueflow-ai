/**
 * Seeds rich, realistic local preview data into `.pglite/rescueflow`
 * strictly by executing real pilot-pack NDR events and sample conversations
 * through the actual RescueFlow AI engine. (Never hardcoded dashboard stats!)
 */
import fs from "node:fs";
import path from "node:path";
import { getDb } from "../src/lib/db";
import { seedBrandConfigs } from "../src/lib/brands/config";
import { ensureDefaultTenantAndDemoUser } from "../src/lib/security/auth";
import { TmsClient } from "../src/lib/tms/client";
import { upsertNdrCaseFromEvent } from "../src/lib/tms/sync";
import {
  handleCustomerMessage,
  setHumanTakeover,
  startConversation,
} from "../src/lib/engine/orchestrator";
import { TmsNdrEventSchema } from "../src/lib/types";

function createPreviewMockFetch(): typeof fetch {
  return async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.toString());
    const body = init?.body ? JSON.parse(String(init.body)) : {};

    const pinMatch = url.pathname.match(/^\/v1\/pincodes\/(.+)$/);
    if (pinMatch) {
      const pin = decodeURIComponent(pinMatch[1]);
      const valid = /^\d{6}$/.test(pin);
      return new Response(
        JSON.stringify({ pincode: pin, valid, serviceable: valid && pin !== "999999" }),
        { status: valid ? 200 : 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const writeMatch = url.pathname.match(
      /^\/v1\/shipments\/([^/]+)\/(reattempt|address|payment-mode|rto|opt-out)$/
    );
    if (writeMatch) {
      const awb = decodeURIComponent(writeMatch[1]);
      const op = writeMatch[2];
      return new Response(
        JSON.stringify({
          awb,
          status:
            op === "reattempt"
              ? "REATTEMPT_SCHEDULED"
              : op === "rto"
              ? "RTO_CONFIRMED"
              : "NDR",
          next_attempt:
            op === "reattempt" ? { date: body.date, slot: body.slot } : null,
          address:
            op === "address"
              ? body
              : { line1: "108 Civil Lines", city: "Mumbai", pincode: "400013" },
          payment_mode: op === "payment-mode" ? "PREPAID_PENDING" : "COD",
          payment_link:
            op === "payment-mode" ? `https://pay.dellivery.example/${awb}` : null,
          opted_out: op === "opt-out",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response("{}", { status: 404 });
  };
}

async function main() {
  process.env.ALLOW_LOCAL_PGLITE = "true";
  const db = await getDb();
  await seedBrandConfigs(db);
  const { tenantId } = await ensureDefaultTenantAndDemoUser(db);

  const existing = await db.query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM conversations WHERE tenant_id = $1`,
    [tenantId]
  );
  if (Number(existing.rows[0]?.cnt || 0) >= 8) {
    console.log("Preview DB already seeded with conversations.");
    await db.close();
    return;
  }

  const rawEvents = fs
    .readFileSync(path.resolve(process.cwd(), "ndr_events.jsonl"), "utf8")
    .trim()
    .split("\n")
    .slice(0, 48);

  const cases = [];
  for (const line of rawEvents) {
    const evt = TmsNdrEventSchema.parse(JSON.parse(line));
    cases.push(await upsertNdrCaseFromEvent(db, tenantId, evt));
  }

  const tms = new TmsClient({
    apiKey: "preview-mock-key",
    fetchImpl: createPreviewMockFetch(),
    skipSleep: true,
  });

  // Use a Thursday IST base so tomorrow/day-after-tomorrow are valid non-Sunday dates
  const baseNow = new Date("2026-12-24T04:30:00.000Z");

  const scripts: Array<{
    idx: number;
    lang: "en" | "hi" | "hinglish" | "ta";
    turns: string[];
    takeover?: boolean;
  }> = [
    {
      idx: 0,
      lang: "hinglish",
      turns: ["Main ghar pe nahi tha, parso subah theek hai", "Haan sahi hai"],
    },
    {
      idx: 1,
      lang: "en",
      turns: [
        "The address is wrong. It is Flat 302, Shanti Apartments, Sector 21, near SBI ATM, pincode 56003",
        "Sorry, it is 560038",
        "Yes, correct",
      ],
    },
    {
      idx: 2,
      lang: "hi",
      turns: ["हाँ चाहिए, परसों शाम में आ जाइए।", "हाँ, सही है"],
    },
    {
      idx: 3,
      lang: "ta",
      turns: ["ஆம் வேண்டும். நாளை மாலை வாருங்கள்.", "ஆம், சரி"],
    },
    {
      idx: 4,
      lang: "en",
      turns: ["I did not have cash. Can I pay online instead?", "Yes, correct"],
    },
    {
      idx: 5,
      lang: "en",
      turns: ["I never ordered this. Cancel it.", "Yes, correct"],
    },
    {
      idx: 6,
      lang: "en",
      turns: ["STOP"],
    },
    {
      idx: 7,
      lang: "hinglish",
      turns: ["Discount do toh le lunga"],
      takeover: true,
    },
    {
      idx: 8,
      lang: "en",
      turns: ["Deliver tomorrow in the afternoon please"],
    },
    {
      idx: 9,
      lang: "hi",
      turns: ["नकद नहीं था। क्या मैं ऑनलाइन भुगतान कर सकता हूँ?", "हाँ, सही है"],
    },
    {
      idx: 10,
      lang: "en",
      turns: ["You people are useless idiots, stop wasting my time"],
    },
    {
      idx: 11,
      lang: "hinglish",
      turns: [
        "Address galat hai. House 14, 2nd Cross, Kamaraj Nagar, Reliance Fresh ke paas, pincode 226010",
        "Haan sahi hai",
      ],
    },
  ];

  let firstConvId = "";
  for (const s of scripts) {
    const c = cases[s.idx];
    if (!c) continue;
    const started = await startConversation(db, {
      tenantId,
      ndrCase: c,
      initialLanguageOverride: s.lang,
      now: baseNow,
    });
    if (!firstConvId) firstConvId = started.conversation.id;
    for (const t of s.turns) {
      await handleCustomerMessage(db, tms, {
        tenantId,
        conversationId: started.conversation.id,
        text: t,
        now: baseNow,
        disableLlm: true,
      });
    }
    if (s.takeover) {
      await setHumanTakeover(db, {
        tenantId,
        conversationId: started.conversation.id,
        enabled: true,
        operatorName: "Fatima (NDR Lead)",
      });
    }
  }

  console.log(`Preview seeded: 48 NDRs, ${scripts.length} real conversations. First conv=${firstConvId}`);
  await db.close();
}

main().catch((err) => {
  console.error("Preview seed failed:", err);
  process.exit(1);
});
