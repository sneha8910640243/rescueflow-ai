# AI Usage & Disclosure Log

In accordance with India AI Open competition transparency and solo-build rules, this document records how AI tools were used during development and at runtime.

## 1. Development-Time AI Assistance

- **Assistant:** Google Antigravity (Gemini Helium) coding assistant.
- **How used:**
  - Analyzing the pilot pack v1.1 dataset (`ndr_events.jsonl`, `sample_conversations.jsonl`) and verifying live Dellivery TMS sandbox contracts.
  - Generating boilerplate scaffolding, TypeScript interfaces, PostgreSQL SQL migration DDL, Next.js API routes, Tailwind/React UI components, Vitest test suites, and Markdown documentation.
  - Iteratively reviewing edge cases (IST Sunday validation, lost HTTP response reconciliation, `FOR UPDATE SKIP LOCKED` reminder claiming, PII masking before LLM calls).
- **Human verification & ownership:**
  - All API contracts were verified directly against `https://d2fx6o52qv8n2b.cloudfront.net/`.
  - All test results, evaluation harness scores, and live sandbox E2E results were executed directly and reported faithfully without fabrication.
  - Participant walkthrough (`docs/WALKTHROUGH.md`) breaks down every module so the participant can explain and defend every design choice independently.

## 2. Runtime AI Usage (Inside RescueFlow AI)

- **Model:** Gemini 2.5 Flash (`@google/genai`), configurable via `GEMINI_MODEL`.
- **Purpose:** Structured multilingual intent & entity extraction (`language`, `intent`, `date_iso`, `day_offset`, `slot`, `address_line1`, `landmark`, `pincode`, `rto_reason`, `prompt_injection_detected`).
- **Safety boundaries:**
  - Only **PII-masked text** (`[NAME_1]`, `[PHONE_1]`, `[ADDRESS_1]`, `[PIN_1]`) is sent to Gemini.
  - High-risk checks (`STOP`, abusive messages, discount/refund requests, prompt injections, explicit confirmation replies) are handled deterministically **before** Gemini is invoked.
  - Gemini NEVER executes TMS writes, NEVER promises discounts/refunds, and its output is strictly validated with Zod before the backend state machine decides the next step.
  - When `GEMINI_API_KEY` is omitted or unreachable, the deterministic multilingual extractor ensures uninterrupted service.
