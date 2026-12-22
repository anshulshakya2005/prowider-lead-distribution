# Prowider — Lead Generation & Automatic Distribution System

A full-stack **Next.js (App Router, TypeScript)** + **MongoDB (Mongoose)** lead generation and automatic distribution system engineered for **database reliability, ACID concurrency safety, webhook security, real-time updates, SOLID principles, Law of Demeter, and 9 GoF design patterns**.

---

## 1. Quick Start & Local Installation

### Prerequisites
- Node.js 20+ (verified on Node v22.23)
- MongoDB 6+ / 8+ (Replica Set or MongoDB Atlas strongly recommended for native multi-document ACID transactions; standalone MongoDB is also supported via MongoDB lease-lock fallback)

### Installation

```bash
npm install
cp .env.example .env.local
```

Configure `.env.local`:

```env
MONGODB_URI=mongodb://127.0.0.1:27017/prowider?replicaSet=rs0
WEBHOOK_SECRET=prowider-webhook-secret-change-in-production
TEST_TOOLS_SECRET=prowider-admin-2026
SESSION_SECRET=prowider-session-secret-change-in-production
SIMULATE_EMAIL_FAILURE=false
```

### Seed Database & Run

```bash
# Idempotent seed (safe on restarts: never overwrites live quotas or rotation pointers)
npm run seed

# Run end-to-end integration test suite (verifies duplicates, concurrency, webhooks, retries)
npm run test:integration

# Start development server
npm run dev
```

Visit:
- `/` — Overview & rules summary
- `/request-service` — Public customer enquiry form (no pre-selected service)
- `/dashboard` — Live common dashboard for all 8 providers (SSE + polling fallback)
- `/test-tools` — Protected testing panel (passcode: `TEST_TOOLS_SECRET`, default `prowider-admin-2026`)

---

## 2. Database Setup & Deployment Details

### Local Single-Node MongoDB Replica Set (enables native ACID transactions)

```powershell
# Start mongod as replica set rs0
mongod --dbpath E:\mongodb-data\rs0 --replSet rs0 --port 27017

# Initialize replica set once
mongosh --eval "rs.initiate()"
```

### Production Deployment (Vercel + MongoDB Atlas)
1. Create a free **MongoDB Atlas** cluster (M0+ clusters are replica sets by default and support native multi-document ACID transactions).
2. Add network access & copy the SRV connection string (`mongodb+srv://...`).
3. Push this repository to GitHub and import into **Vercel**.
4. Set environment variables in Vercel Project Settings:
   - `MONGODB_URI`
   - `WEBHOOK_SECRET` (strong random secret)
   - `TEST_TOOLS_SECRET` (strong admin passcode)
   - `SESSION_SECRET` (strong random signing secret)
5. Deploy! On first request, Prowider idempotently ensures unique indexes and seeds the 3 services, 8 providers (quota 10), and 3 allocation rules.
6. Run `npm run seed` once after deploy if you prefer eager seeding.

---

## 3. Database Design (MongoDB Collections & Indexes)

| Collection | Key Fields | Indexes / Invariants |
|---|---|---|
| `services` | `code`, `name`, `description` | `code` **unique** (`SERVICE_1`, `SERVICE_2`, `SERVICE_3`) |
| `providers` | `code`, `name`, `email`, `servicesOffered[]`, `monthlyQuota` (10), `leadsReceivedCount`, `isActive`, `subscriptionStatus`, `quotaResetAt` | `code` **unique** (`P1`–`P8`) |
| `allocation_rules` | `serviceCode`, `requiredAssigneeCount` (3), `mandatoryProviderCodes[]`, `poolProviderCodes[]`, `strategyType`, `rotationPointer` | `serviceCode` **unique**; persisted rotation pointer survives restarts |
| `leads` | `customerName`, `mobileNumber`, `city`, `serviceCode`, `description`, `status`, `pendingReason`, `assignedProviderCodes[]` | Compound **unique** `{ mobileNumber: 1, serviceCode: 1 }` |
| `lead_assignments` | `leadId`, `providerCode`, `serviceCode`, `assignmentType` (`MANDATORY` \| `ROTATED`) | Compound **unique** `{ leadId: 1, providerCode: 1 }` |
| `notifications` | `leadId`, `providerCode`, `providerEmail`, `channel`, `status`, `attempts`, `lastError`, `nextRetryAt`, `sentAt` | Compound **unique** `{ leadId: 1, providerCode: 1, channel: 1 }` |
| `payments` | `paymentRef`, `providerCode`, `amount`, `currency`, `status` (`PENDING` \| `SUCCEEDED` \| `FAILED`), `planName` | `paymentRef` **unique** |
| `payment_events` | `eventId`, `paymentRef`, `providerCode`, `eventType`, `status`, `signatureValid`, `reason`, `rawPayload`, `processedAt` | `eventId` **unique** (atomic idempotency claim) |
| `db_locks` | `key`, `owner`, `expiresAt` | Fallback lease mutex only if connected to non-replica-set standalone MongoDB |

---

## 4. Lead Distribution & Concurrency Strategy

- **Rules persisted in MongoDB** (`allocation_rules`):
  - **Service 1**: Mandatory `P1` + 2 rotated from `[P2, P3, P4]`
  - **Service 2**: Mandatory `P5` + 2 rotated from `[P6, P7, P8]`
  - **Service 3**: Mandatory `P1`, `P4` + 1 rotated from `[P2, P3, P5, P6, P7, P8]`
- **No silent rule violations**: If any mandatory provider is inactive or quota-exhausted (or fewer than 3 total eligible providers remain), **0 providers are assigned** and the lead is stored with `status: 'PENDING_ALLOCATION'` and a descriptive `pendingReason`.
- **Concurrency guarantees under simultaneous bursts (10/20+ requests)**:
  1. Unique compound index `{ mobileNumber, serviceCode }` blocks duplicate enquiries inside MongoDB itself.
  2. Native MongoDB multi-document ACID transactions (`snapshot` read concern, `majority` write concern) execute lead creation, eligibility selection, atomic quota increments, assignment insertion, and `rotationPointer` updates as one atomic unit.
  3. Conditional atomic quota update:
     ```ts
     { code: providerCode, isActive: true, $expr: { $lt: ['$leadsReceivedCount', '$monthlyQuota'] } }
     ```
     guarantees no provider can ever exceed their monthly quota of 10.
  4. Unique compound index `{ leadId, providerCode }` prevents duplicate assignments.
  5. Transient transaction write conflicts (`code: 112`) automatically retry with jittered backoff.
  6. Notifications run **after** transaction commit, so an email failure never rolls back or loses a lead; failures persist in `notifications` for safe idempotent retry.

---

## 5. Webhook Security & Duplicate Event Prevention

- `POST /api/subscribe` **only** creates a `PENDING` payment record — it never activates a subscription or resets a quota.
- `POST /api/webhook/payment-success` is wrapped by `WebhookSecurityProxy`:
  1. Computes expected **HMAC-SHA256** digest of the raw request body using `WEBHOOK_SECRET`.
  2. Compares against `x-webhook-signature` (supports raw hex or `sha256=<hex>`) using `crypto.timingSafeEqual`.
  3. Invalid signatures are immediately rejected with **401** and logged to `payment_events` (`status: 'INVALID_SIGNATURE'`).
  4. Valid requests claim `eventId` atomically in `payment_events` (unique index). Duplicate replays fail with `11000` and return **409 `DUPLICATE_EVENT`** without touching provider quotas.
  5. Even across distinct `eventId`s for the same `paymentRef`, a payment already in `SUCCEEDED` state cannot reset quota twice (`409 PAYMENT_ALREADY_PROCESSED`).
  6. Failed payments record `status: 'FAILED'` on both `payments` and `payment_events` without activating subscriptions or changing quotas.
- `/test-tools` and all `/api/test-tools/**` routes are protected by `ProtectedTestToolsProxy`, requiring an HMAC-signed HTTP-only session cookie (set via `POST /api/test-tools/auth`) or `x-test-tools-key` header.

---

## 6. API Documentation

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | Public | Database status & transaction mode |
| `GET` | `/api/services` | Public | List services & persisted allocation rules |
| `POST` | `/api/leads` | Public | Submit customer enquiry & auto-distribute |
| `GET` | `/api/leads` | Public | List recent leads |
| `GET` | `/api/dashboard` | Public | Fetch all 8 providers with `search`, `serviceCode`, `page`, `pageSize` |
| `GET` | `/api/events` | Public | Server-Sent Events (SSE) stream for live updates |
| `POST` | `/api/subscribe` | Public | Create a `PENDING` subscription payment record |
| `POST` | `/api/webhook/payment-success` | HMAC-SHA256 | Payment gateway callback (`x-webhook-signature`) |
| `POST` | `/api/notifications/retry` | Admin Session | Retry failed email notifications |
| `GET/POST/DELETE` | `/api/test-tools/auth` | Passcode | Check, create, or clear test-tools session |
| `GET` | `/api/test-tools/overview` | Admin Session | Quotas, rules, pending leads, failed notifications, payment logs |
| `POST` | `/api/test-tools/generate-leads` | Admin Session | Generate 1/10/20 simultaneous leads (optional email failure / duplicate race) |
| `POST` | `/api/test-tools/simulate-webhook` | Admin Session | Simulate `success`, `failed`, `duplicate`, or `invalid-signature` webhooks |
| `POST` | `/api/test-tools/retry` | Admin Session | Retry pending allocations and/or failed notifications |
| `PATCH` | `/api/test-tools/providers/:code` | Admin Session | Toggle provider active/inactive status |

---

## 7. Architecture, SOLID Principles & GoF Design Patterns

### SOLID Principles & Principle of Least Knowledge (Law of Demeter)
- **SRP (Single Responsibility)**: Validation handlers, allocation strategies, notification decorators, repositories, adapters, and command objects each own a single cohesive responsibility.
- **OCP (Open/Closed)**: Add new allocation strategies via `AllocationStrategyFactory.register(...)`, new validation checks by appending to `EnquiryValidationChain`, or new notification decorators without modifying orchestrators.
- **LSP (Liskov Substitution)**: All `AllocationStrategy`, `Notifier`, `AllocationRuleNode`, and `Command` implementations are cleanly interchangeable behind their base contracts.
- **ISP (Interface Segregation)**: `src/domain/interfaces/index.ts` defines small role-specific interfaces (`LeadReader`, `LeadWriter`, `ProviderReader`, `ProviderQuotaMutator`, `RuleStore`, `PaymentStore`, `PaymentEventStore`, `TransactionRunner`, `Notifier`, etc.).
- **DIP (Dependency Inversion)**: Domain and application layers depend strictly on interfaces, never directly on Mongoose models or `crypto`. `src/infrastructure/container.ts` wires concrete implementations at the composition root.
- **Principle of Least Knowledge (Law of Demeter)**: Route handlers talk only to the `prowider` facade (`src/infrastructure/container.ts`); entities expose intention-revealing methods (`provider.hasRemainingQuota()`, `payment.canBeActivated()`, `lead.isPendingAllocation()`).

### All 9 GoF Design Patterns Implemented

| Pattern | Implementation | File |
|---|---|---|
| **Strategy** | `MandatoryPlusRoundRobinStrategy`, `QuotaBalancedStrategy`, `StrictRoundRobinStrategy` | `src/domain/strategies/AllocationStrategy.ts` |
| **Factory** | `AllocationStrategyFactory`, `DomainEventFactory`, `NotificationChannelFactory` | `src/domain/factories/*.ts`, `src/infrastructure/notifications/decorators/NotifierDecorators.ts` |
| **Decorator** | `LoggingNotifierDecorator`, `FailureSimulationNotifierDecorator`, `RetryTrackingNotifierDecorator` | `src/infrastructure/notifications/decorators/NotifierDecorators.ts` |
| **Command** | `CommandBus` + `SubmitEnquiryCommand`, `RetryPendingAllocationCommand`, `RetryFailedNotificationsCommand`, `CreateSubscriptionCommand`, `ToggleProviderStatusCommand` | `src/application/commands/index.ts` |
| **Adapter** | `MongooseErrorAdapter`, `PaymentGatewayWebhookAdapter`, `SmtpEmailAdapter`, `AuditLogNotifierAdapter` | `src/infrastructure/adapters/*.ts` |
| **Composite** | `AllocationRuleNode` tree (`AllOfRuleComposite`, `AnyOfRuleComposite`, leaf rules) + `NotificationComposite` | `src/domain/composite/AllocationRuleComposite.ts`, `src/infrastructure/notifications/decorators/NotifierDecorators.ts` |
| **Template Method** | `AbstractLeadAllocationTemplate`, `AbstractWebhookProcessorTemplate` | `src/application/templates/*.ts` |
| **Proxy** | `CachedAllocationRuleProxy`, `WebhookSecurityProxy`, `ProtectedTestToolsProxy` | `src/infrastructure/proxies/index.ts` |
| **Chain of Responsibility** | `EnquiryValidationChain` (5 field handlers) + `WebhookProcessingChain` (`IdempotencyClaimHandler` → `PaymentOutcomeHandler`) | `src/application/chains/**/*.ts` |
