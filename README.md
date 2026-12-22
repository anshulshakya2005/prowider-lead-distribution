# Prowider — Lead Generation & Automatic Distribution System

[![CI](https://github.com/anshulshakya2005/prowider-lead-distribution/actions/workflows/ci.yml/badge.svg)](https://github.com/anshulshakya2005/prowider-lead-distribution/actions/workflows/ci.yml)
![Next.js](https://img.shields.io/badge/Next.js-15%20(App%20Router)-000000?logo=next.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x%20Strict-3178C6?logo=typescript&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Atlas%20ACID%20Transactions-47A248?logo=mongodb&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)

> **Live Demo:** https://prowider-lead-distribution-liard.vercel.app/  
> **Health Check (live ACID status):** https://prowider-lead-distribution-liard.vercel.app/api/health  
> **GitHub Repository:** https://github.com/anshulshakya2005/prowider-lead-distribution

Prowider is a full-stack **lead generation and automatic distribution platform** where customers submit service enquiries and the backend atomically distributes each enquiry to **exactly three eligible service providers** according to persistent business rules, fair round-robin rotation, and monthly lead quotas — with **zero duplicates, real-time dashboard updates, HMAC-secured idempotent payment webhooks, and resilient failure recovery**.

---

## Why This Submission Stands Out (Key Plus Points)

- **Real Database ACID Concurrency (Zero Race Conditions):** Uses **MongoDB native multi-document ACID transactions** (`snapshot` read concern, `majority` write concern), compound unique indexes, conditional atomic quota increments, and automatic retry on transient `WriteConflict` (`code: 112`).
- **Automated CI Against a Real MongoDB 8.0 Replica Set:** Every push to `main` runs GitHub Actions for strict TypeScript checking, Next.js production build, and a **7-suite integration test** hammering a live Dockerized MongoDB 8.0 replica set (`rs0`) — including 10 concurrent duplicate requests and 20 simultaneous distinct requests.
- **Zero Silent Rule Violations & Zero Partial Allocations:** If a mandatory provider is inactive or has exhausted its monthly quota of 10, the system assigns **0 providers** and records the lead as `PENDING_ALLOCATION` with the exact reason persisted in MongoDB.
- **Production-Grade Webhook Security & Idempotency:** HMAC-SHA256 verification using `crypto.timingSafeEqual`, raw-body signature checks, `401` audit logging for tampered payloads, atomic `eventId` claim via unique index (`409` on replays), and payment-state double-activation protection.
- **Real-Time UX Resilient on Serverless:** `/dashboard` combines **Server-Sent Events (`/api/events`)** with an automatic **5-second polling fallback**, ensuring live updates without refresh both on persistent servers and across Vercel serverless instances.
- **Decoupled Error Handling & Recovery:** Notifications dispatch *after* transaction commit so an email outage never rolls back or loses a lead. Failed deliveries are persisted in MongoDB and retried idempotently without duplicating lead assignments.
- **Protected Testing Panel (`/test-tools`):** Guarded by a **Protection Proxy** (`ProtectedTestToolsProxy`) and an HMAC-signed HTTP-only session cookie so ordinary visitors can never trigger webhooks, toggle providers, or reset quotas.
- **Clean Architecture:** Strict adherence to all **5 SOLID principles**, the **Principle of Least Knowledge (Law of Demeter)**, and **9 GoF design patterns** — each solving a concrete problem rather than existing as boilerplate.
- **Accessible, Modern Frontend:** Semantic HTML, deferred `:user-invalid` validation with synced `aria-invalid`/`aria-describedby` announcements, no pre-selected service default, and container-query responsive tables.

---

## System Architecture

```mermaid
flowchart LR
  Customer["Customer (/request-service)"] --> LeadsAPI["POST /api/leads"]
  ProviderUI["Provider Dashboard (/dashboard)"] <--> SSE["SSE /api/events + Polling Fallback"]
  AdminUI["Testing Panel (/test-tools)"] --> AuthProxy["ProtectedTestToolsProxy"]
  Gateway["Payment Gateway"] --> WebhookAPI["POST /api/webhook/payment-success"]

  LeadsAPI --> Facade["ProwiderContainer (Facade & DIP Root)"]
  AuthProxy --> Facade
  WebhookAPI --> SecProxy["WebhookSecurityProxy (HMAC-SHA256)"] --> Facade

  Facade --> CmdBus["CommandBus"]
  CmdBus --> ValChain["EnquiryValidationChain"]
  CmdBus --> AllocTpl["LeadAllocationTemplate"]
  AllocTpl --> Strategy["Strategy + Factory + Composite"]
  Facade --> WhTpl["WebhookProcessorTemplate"] --> WhChain["WebhookProcessingChain"]

  AllocTpl --> Mongo[("MongoDB Atlas / Replica Set\nACID Transactions + Unique Indexes")]
  WhChain --> Mongo
  AllocTpl --> EventBus["Domain EventBus"] --> SSE
  AllocTpl --> Notifier["Composite + Decorated Notifier\n(Logging → RetryTracking → FailureSim → SMTP Adapter)"]
```

### Layered Folder Structure

```text
src/
├── domain/                 # Pure business core (zero DB / framework imports)
│   ├── types.ts            # Canonical domain types & DTOs
│   ├── errors.ts           # Typed domain error hierarchy (HTTP status aware)
│   ├── entities.ts         # Rich entities (ProviderEntity, LeadEntity, PaymentEntity)
│   ├── interfaces/         # ISP-segregated ports & contracts
│   ├── composite/          # Composite pattern eligibility rule tree
│   ├── strategies/         # Strategy pattern allocation algorithms
│   └── factories/          # Factory pattern (strategies & domain events)
├── application/            # Use-case orchestration (depends only on domain/)
│   ├── chains/             # Chain of Responsibility (validation & webhooks)
│   ├── templates/          # Template Method (allocation & webhook pipelines)
│   └── commands/           # Command pattern + CommandBus invoker
├── infrastructure/         # Concrete adapters, DB, security, proxies, DI root
│   ├── adapters/           # Mongoose error, webhook payload, SMTP & audit adapters
│   ├── db/                 # Connection caching, schemas/indexes, tx runner, seed
│   ├── events/             # Real-time event pub/sub hub
│   ├── http/               # Error mapper & test-tools session verification
│   ├── notifications/      # Decorator & Composite notification pipeline + factory
│   ├── proxies/            # Caching, webhook security & test-tools protection proxies
│   ├── repositories/       # Mongoose implementations of domain interfaces
│   ├── security/           # HMAC-SHA256 verifier & signed session tokens
│   └── container.ts        # Composition root & ProwiderContainer facade
└── app/                    # Next.js App Router pages & thin API route handlers
    ├── request-service/    # Public customer enquiry form
    ├── dashboard/          # Real-time 8-provider dashboard
    ├── test-tools/         # Passcode-protected testing panel
    └── api/                # REST & SSE endpoints
```

---

## Core Business Rules

### Initial Seed (Persisted in MongoDB)
- **3 Services:** `SERVICE_1`, `SERVICE_2`, `SERVICE_3`
- **8 Providers** (each with `monthlyQuota = 10`, `leadsReceivedCount = 0`, `isActive = true`):
  - **P1–P4:** Offer `SERVICE_1` and `SERVICE_3`
  - **P5–P8:** Offer `SERVICE_2` and `SERVICE_3`

### Automatic Distribution Rules
| Service | Mandatory Provider(s) | Remaining Fair Rotation Pool | Total / Lead |
|---|---|---|---|
| **Service 1** | `P1` | **2** rotated from `[P2, P3, P4]` | **3** |
| **Service 2** | `P5` | **2** rotated from `[P6, P7, P8]` | **3** |
| **Service 3** | `P1`, `P4` | **1** rotated from `[P2, P3, P5, P6, P7, P8]` | **3** |

- **Duplicate Enquiry Rule:** Same mobile number **cannot** submit another enquiry for the same service (`409 DUPLICATE_ENQUIRY`), but **can** submit enquiries for different services.
- **Monthly Quota Rule:** No provider can receive more than `10` leads per month.
- **Inactive Rule:** Inactive providers never receive new leads.
- **No Silent Fallback:** If a mandatory provider is inactive or quota-exhausted (or fewer than 3 eligible providers exist), the lead is saved as `PENDING_ALLOCATION` with `pendingReason` recorded and **0** assignments created.
- **Restart Persistence:** Both allocation rules and round-robin `rotationPointer` values live in MongoDB (`allocation_rules`). Seeding uses `$setOnInsert`, so app restarts never wipe live quotas, active flags, or rotation turns.

---

## Database Design (MongoDB Collections & Indexes)

| Collection | Key Fields | Indexes & Guarantees |
|---|---|---|
| `services` | `code`, `name`, `description` | `code` **unique** |
| `providers` | `code`, `name`, `email`, `servicesOffered[]`, `monthlyQuota`, `leadsReceivedCount`, `isActive`, `subscriptionStatus`, `quotaResetAt` | `code` **unique** (`P1`–`P8`) |
| `allocation_rules` | `serviceCode`, `requiredAssigneeCount`, `mandatoryProviderCodes[]`, `poolProviderCodes[]`, `strategyType`, `rotationPointer` | `serviceCode` **unique**; survives restarts |
| `leads` | `customerName`, `mobileNumber`, `city`, `serviceCode`, `description`, `status`, `pendingReason`, `assignedProviderCodes[]` | Compound **unique** `{ mobileNumber: 1, serviceCode: 1 }` |
| `lead_assignments` | `leadId`, `providerCode`, `serviceCode`, `assignmentType` (`MANDATORY` \| `ROTATED`) | Compound **unique** `{ leadId: 1, providerCode: 1 }` |
| `notifications` | `leadId`, `providerCode`, `providerEmail`, `channel`, `status`, `attempts`, `lastError`, `nextRetryAt`, `sentAt` | Compound **unique** `{ leadId: 1, providerCode: 1, channel: 1 }` |
| `payments` | `paymentRef`, `providerCode`, `amount`, `currency`, `status`, `planName` | `paymentRef` **unique** |
| `payment_events` | `eventId`, `paymentRef`, `providerCode`, `eventType`, `status`, `signatureValid`, `reason`, `rawPayload`, `processedAt` | `eventId` **unique** (atomic idempotency claim) |
| `db_locks` | `key`, `owner`, `expiresAt` | Fallback lease mutex only if connected to a non-replica-set standalone MongoDB |

---

## Lead Distribution & Concurrency Handling

Under simultaneous bursts (e.g., 10 or 20 concurrent enquiries arriving at the same millisecond), five layers protect consistency:

1. **DB-Level Duplicate Barrier:** Unique compound index `{ mobileNumber: 1, serviceCode: 1 }` rejects concurrent duplicate enquiries inside MongoDB itself (`code: 11000` → mapped to `409 DuplicateEnquiryError`).
2. **Native Multi-Document ACID Transactions:** Each allocation executes inside `session.withTransaction(...)` with `readConcern: 'snapshot'` and `writeConcern: 'majority'` — lead insert, eligibility check, quota increments, assignment inserts, and `rotationPointer` update all commit or roll back together.
3. **Atomic Conditional Quota Guard:**
   ```ts
   ProviderModel.findOneAndUpdate(
     { code: providerCode, isActive: true, $expr: { $lt: ['$leadsReceivedCount', '$monthlyQuota'] } },
     { $inc: { leadsReceivedCount: 1 } },
     { new: true, session }
   );
   ```
   A provider can **never** exceed `10` leads even under racing requests. If a race aborts a provider increment, the entire transaction rolls back and automatically retries with jittered backoff (`code: 112` / `TransientTransactionError`).
4. **DB-Level Assignment Uniqueness:** Unique compound index `{ leadId: 1, providerCode: 1 }` guarantees a provider can never receive the same lead twice.
5. **Post-Commit Notification Dispatch:** Email delivery runs *outside* the transaction. If email delivery fails, the lead and all 3 assignments remain safely committed; failures are saved in `notifications` and can be retried idempotently without creating duplicate assignments.

> **Note on Standalone MongoDB:** If someone connects to a local standalone MongoDB without a replica set, `MongooseTransactionRunner` auto-detects the topology (`hello`) and falls back to a MongoDB-backed lease lock (`db_locks`) to serialize critical sections. Replica sets (including MongoDB Atlas M0+) always run native ACID transactions.

---

## Webhook Security & Duplicate Event Prevention

- **`POST /api/subscribe` never activates a subscription.** It strictly creates a `PENDING` payment record.
- **`POST /api/webhook/payment-success` enforces 6 defenses:**
  1. **Raw-body HMAC-SHA256 verification** (`WebhookSecurityProxy`) using `WEBHOOK_SECRET`.
  2. **Constant-time comparison** (`crypto.timingSafeEqual`) to prevent timing attacks. Supports raw hex or `sha256=<hex>` header formats.
  3. **Security Audit Log:** Invalid signatures are rejected with **`401`** and recorded in `payment_events` (`status: 'INVALID_SIGNATURE'`).
  4. **Atomic Idempotency Claim:** Inserts `eventId` into `payment_events` (unique index). Replaying the same webhook fails with `11000` and returns **`409 DUPLICATE_EVENT`** without modifying quotas.
  5. **Payment-State Guard:** Even if a gateway sends a *new* `eventId` for an already-`SUCCEEDED` `paymentRef`, it is rejected with **`409 PAYMENT_ALREADY_PROCESSED`**.
  6. **Failed Payment Handling:** Failed webhooks mark both the payment and event as `FAILED` while leaving subscription status and quota untouched.
- **Protected Test Panel:** `/test-tools` and all `/api/test-tools/**` routes require an HMAC-signed HTTP-only session cookie (`POST /api/test-tools/auth` with `TEST_TOOLS_SECRET`) or `x-test-tools-key` header. Unauthenticated requests return `403`.

> **Email Delivery Note:** For zero-external-dependency reliability, `SmtpEmailAdapter` currently simulates email dispatch (logs and persists `SENT` / `FAILED` records in MongoDB to placeholder addresses `provider1@prowider.local`–`provider8@prowider.local`). Because it sits behind the `Notifier` Adapter interface, swapping to Resend, SendGrid, SES, or Nodemailer requires only one new adapter file.

---

## SOLID Principles & Principle of Least Knowledge

| Principle | How It Is Applied in Prowider | Key File(s) |
|---|---|---|
| **S — Single Responsibility** | Separate focused units for validation, allocation math, persistence, notification logging/retry, webhook signature verification, and command execution. | `src/application/chains/`, `src/domain/strategies/`, `src/infrastructure/notifications/` |
| **O — Open/Closed** | Add new allocation algorithms via `AllocationStrategyFactory.register(...)`, new validation rules by chaining another handler, or new notification decorators without modifying existing orchestrators. | `src/domain/factories/AllocationStrategyFactory.ts`, `src/application/chains/enquiry/EnquiryValidationChain.ts` |
| **L — Liskov Substitution** | Every `AllocationStrategy`, `Notifier`, `AllocationRuleNode`, and `Command` adheres to its base contract and can be substituted transparently. | `src/domain/interfaces/index.ts`, `src/domain/strategies/AllocationStrategy.ts` |
| **I — Interface Segregation** | Small, role-focused interfaces (`LeadReader`, `LeadWriter`, `ProviderReader`, `ProviderQuotaMutator`, `RuleStore`, `PaymentStore`, `PaymentEventStore`, `TransactionRunner`, `Notifier`, `EventPublisher`) ensure classes depend only on methods they call. | `src/domain/interfaces/index.ts` |
| **D — Dependency Inversion** | Domain and application layers depend strictly on abstractions, never on Mongoose models, `crypto`, or email transports. Concrete dependencies are wired at the composition root. | `src/infrastructure/container.ts` |
| **Principle of Least Knowledge (Law of Demeter)** | API route handlers talk solely to the `prowider` facade (`container.ts`), never chaining `repo.model.collection...`. Domain entities expose intention-revealing methods (`provider.hasRemainingQuota()`, `provider.isEligibleFor()`, `payment.canBeActivated()`, `lead.isPendingAllocation()`). | `src/domain/entities.ts`, `src/infrastructure/container.ts` |

---

## All 9 GoF Design Patterns Implemented

| # | Pattern | Classes | Concrete Problem Solved | File(s) |
|---|---|---|---|---|
| 1 | **Strategy** | `MandatoryPlusRoundRobinStrategy`, `QuotaBalancedStrategy`, `StrictRoundRobinStrategy` | Swappable lead distribution algorithms driven by persisted DB rules. | `src/domain/strategies/AllocationStrategy.ts` |
| 2 | **Factory** | `AllocationStrategyFactory`, `DomainEventFactory`, `NotificationChannelFactory` | Centralizes creation of strategies, typed SSE domain events, and decorated notifier pipelines. | `src/domain/factories/*.ts`, `src/infrastructure/notifications/decorators/NotifierDecorators.ts` |
| 3 | **Decorator** | `LoggingNotifierDecorator`, `FailureSimulationNotifierDecorator`, `RetryTrackingNotifierDecorator` | Layers timing/audit logs, deterministic outage simulation, and DB retry persistence around email dispatch without modifying the adapter. | `src/infrastructure/notifications/decorators/NotifierDecorators.ts` |
| 4 | **Command** | `CommandBus`, `SubmitEnquiryCommand`, `RetryPendingAllocationCommand`, `RetryFailedNotificationsCommand`, `CreateSubscriptionCommand`, `ToggleProviderStatusCommand` | Encapsulates every business operation behind a uniform `execute()` boundary. | `src/application/commands/index.ts` |
| 5 | **Adapter** | `MongooseErrorAdapter`, `PaymentGatewayWebhookAdapter`, `SmtpEmailAdapter`, `AuditLogNotifierAdapter` | Translates MongoDB error codes (`11000`, `112`), external webhook payloads (snake_case/camelCase), and transport gateways into canonical domain types. | `src/infrastructure/adapters/*.ts` |
| 6 | **Composite** | `AllocationRuleNode` (`AllOfRuleComposite`, `AnyOfRuleComposite`, `ActiveProviderLeaf`, `OffersServiceLeaf`, `HasRemainingQuotaLeaf`, `NotAlreadyAssignedLeaf`), `NotificationComposite` | Composes eligibility checks into a uniform rule tree and fans out notifications across multiple channels through one `Notifier` interface. | `src/domain/composite/AllocationRuleComposite.ts`, `src/infrastructure/notifications/decorators/NotifierDecorators.ts` |
| 7 | **Template Method** | `AbstractLeadAllocationTemplate` / `StandardLeadAllocationWorkflow`, `AbstractWebhookProcessorTemplate` / `StandardWebhookProcessor` | Locks the invariant step-by-step order (persist → validate → atomic quota update → commit → post-commit notify) while letting subclasses customize selection/adaptation hooks. | `src/application/templates/*.ts` |
| 8 | **Proxy** | `CachedAllocationRuleProxy`, `WebhookSecurityProxy`, `ProtectedTestToolsProxy` | Adds TTL read caching (bypassed inside transactions), HMAC-SHA256 verification + audit logging, and admin session access control in front of real services. | `src/infrastructure/proxies/index.ts` |
| 9 | **Chain of Responsibility** | `EnquiryValidationChain` (5 field handlers) + `WebhookProcessingChain` (`IdempotencyClaimHandler` → `PaymentOutcomeHandler`) | Separates validation rules and webhook processing steps into linear, extensible, single-purpose handlers. | `src/application/chains/**/*.ts` |

---

## Scalability & Production Evolution Path

The current architecture already handles concurrent bursts cleanly on Next.js + MongoDB Atlas and is structured so each bottleneck scales independently without rewriting domain logic:

| Scaling Dimension | Current Design | Production-Scale Upgrade (Minimal Refactor) |
|---|---|---|
| **Cross-Instance Real-Time Updates** | `InProcessEventBus` (SSE) + 5s polling fallback for serverless | Swap `EventPublisher` implementation to **Redis Pub/Sub**, **Ably**, or **Pusher** — zero changes to commands/templates. |
| **High-Volume Notifications** | Decoupled post-commit dispatch + DB retry log | Move `notifier.send(...)` behind a queue (**BullMQ / SQS / Inngest**) with exponential backoff & dead-letter queue; swap `SmtpEmailAdapter` to **Resend / SES**. |
| **Database Throughput** | Compound unique indexes + atomic `$inc` + connection caching | Add read replicas for `/dashboard` analytics, compound indexes aligned with city/date filters, and shard `leads` / `lead_assignments` if volume reaches tens of millions. |
| **Abuse & Rate Limiting** | DB unique index + HMAC webhooks + protected `/test-tools` | Add edge rate limiting (e.g., Upstash Redis / WAF) on `POST /api/leads` and `POST /api/test-tools/auth`. |
| **Monthly Quota Rollover** | Manual/webhook reset to 10 | Add a scheduled cron job (e.g., Vercel Cron / GitHub Actions) resetting active subscriptions on billing cycle dates. |

---

## API Documentation

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | DB connectivity & `transactionMode` (`native_replica_set_acid` or `mongodb_lease_lock`) |
| `GET` | `/api/services` | Public | List the 3 services and persisted allocation rules |
| `POST` | `/api/leads` | Public | Validate, save, and atomically distribute a customer enquiry |
| `GET` | `/api/leads` | Public | List recent enquiries |
| `GET` | `/api/dashboard` | Public | All 8 providers with `search`, `serviceCode`, `page`, `pageSize` |
| `GET` | `/api/events` | Public | Server-Sent Events (SSE) stream for real-time updates |
| `POST` | `/api/subscribe` | Public | Create a `PENDING` payment record (does **not** activate subscription) |
| `POST` | `/api/webhook/payment-success` | HMAC-SHA256 | Payment callback verified via `x-webhook-signature` |
| `POST` | `/api/notifications/retry` | Admin Session | Retry failed email notifications idempotently |
| `GET/POST/DELETE` | `/api/test-tools/auth` | Passcode | Check, create, or clear HTTP-only admin session cookie |
| `GET` | `/api/test-tools/overview` | Admin Session | Provider quotas, rules, pending leads, failed notifications, payment audit log |
| `POST` | `/api/test-tools/generate-leads` | Admin Session | Generate 1 / 10 / 20 simultaneous leads (optional email-failure & duplicate-race flags) |
| `POST` | `/api/test-tools/simulate-webhook` | Admin Session | Simulate `success`, `failed`, `duplicate`, or `invalid-signature` webhooks |
| `POST` | `/api/test-tools/retry` | Admin Session | Retry pending allocations and/or failed notifications |
| `PATCH` | `/api/test-tools/providers/:code` | Admin Session | Toggle a provider active/inactive |

> **Evaluating `/test-tools`:** Enter the `TEST_TOOLS_SECRET` passcode provided privately in the submission message (or your own `.env.local` value when running locally).

---

## Automated Verification (GitHub Actions CI)

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs automatically on every push and pull request to `main`:

1. **`typecheck-and-build`:** `npm ci` → `npm run typecheck` → `npm run build` (Node 22).
2. **`integration-tests`:** Boots a **MongoDB 8.0 replica set (`rs0`)** container, initializes it with `scripts/init-rs.ts`, runs `npm run seed`, and executes all **7 end-to-end test suites** in `scripts/verify-system.ts`:
   - Duplicate `(mobileNumber, serviceCode)` blocked (`409`); same mobile with different service allowed.
   - Service 3 mandatory `P1` & `P4` allocation + fair persistent round-robin rotation.
   - Inactive mandatory provider → `PENDING_ALLOCATION` with recorded reason + clean recovery after reactivation.
   - 10 simultaneous duplicate enquiries → exactly **1 succeeds, 9 rejected**.
   - 20 simultaneous distinct enquiries → **0 quota overflows, 0 partial allocations, 0 duplicate assignments**.
   - Simulated email outage → lead preserved, 3 failures logged, retry marks all 3 `SENT` without duplicating assignments.
   - Webhook security → `/api/subscribe` doesn't reset quota, bad HMAC returns `401`, failed payment leaves quota unchanged, valid webhook resets quota to `10`, duplicate replay returns `409` without resetting again.

---

## Local Setup & Deployment

### Prerequisites
- Node.js 20+ (tested on Node 22)
- MongoDB 6+/8+ replica set or MongoDB Atlas M0+ cluster

### Run Locally

```bash
git clone https://github.com/anshulshakya2005/prowider-lead-distribution.git
cd prowider-lead-distribution
npm install
cp .env.example .env.local
```

Configure `.env.local`:

```env
MONGODB_URI=mongodb://127.0.0.1:27017/prowider?replicaSet=rs0
WEBHOOK_SECRET=replace-with-strong-random-secret
TEST_TOOLS_SECRET=replace-with-strong-admin-passcode
SESSION_SECRET=replace-with-strong-random-session-secret
SIMULATE_EMAIL_FAILURE=false
```

Start a local single-node MongoDB replica set (enables native ACID transactions):

```bash
mongod --dbpath ./data/rs0 --replSet rs0 --bind_ip 127.0.0.1 --port 27017
npx tsx scripts/init-rs.ts
```

Seed, verify, and run:

```bash
npm run seed
npm run test:integration
npm run dev
```

### Deploy on Vercel + MongoDB Atlas
1. Create a free **MongoDB Atlas M0** cluster (replica set by default) and allow network access (`0.0.0.0/0` for Vercel serverless).
2. Import this GitHub repository into **Vercel**.
3. Add environment variables in Vercel Project Settings:
   - `MONGODB_URI` (`mongodb+srv://<user>:<password>@<cluster>.mongodb.net/prowider?retryWrites=true&w=majority`) — do **not** include `replicaSet=rs0` on Atlas.
   - `WEBHOOK_SECRET`
   - `TEST_TOOLS_SECRET`
   - `SESSION_SECRET`
4. Deploy and verify `https://<your-domain>/api/health` returns `"transactionMode": "native_replica_set_acid"`.
5. On first request, Prowider idempotently creates all unique indexes and seeds the 3 services, 8 providers, and 3 allocation rules.
