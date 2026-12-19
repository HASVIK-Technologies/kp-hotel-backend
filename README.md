# kp-hotel-backend

## PostgreSQL setup

This API uses PostgreSQL through Prisma. Install PostgreSQL, create a database, and set `DATABASE_URL` in `.env` (see [.env.example](./.env.example)).

```powershell
npm install
npm run db:generate
npm run db:deploy
npm run start:dev
```

For local schema development, use `npm run db:migrate`; for deployed environments, apply checked-in migrations with `npm run db:deploy`. PostgreSQL must be reachable before starting the API. Demo data is seeded locally when `SEED_DEMO=1`.

### Data model

The database is a normalized relational schema (see `prisma/schema.prisma`): `users`, `rooms` (+ `amenities`, `room_amenities`, `room_images`, `room_inventory`), `bookings` (+ `booking_guests`, `booking_addons`), `customers`, `invoices` (+ `invoice_items`, `invoice_ledgers`), `payments`, `refunds`, `payment_orders`, `enquiries`, `newsletter_subscriptions`, `hotel_settings`, `tax_rules` (+ `tax_rule_slabs`), `audit_logs` and `counters`. Primary keys are UUIDs; the identifiers the API exposes (booking ref, invoice/payment/customer/enquiry public id) are unique columns. Statuses and roles are PostgreSQL enums.

Integrity is enforced by the database: foreign keys (RESTRICT for financial records), CHECK constraints, a unique `gateway_payment_id` (replayed gateway callbacks cannot double-credit), an immutability trigger on `invoices`/`invoice_items` (historical GST snapshots), optimistic `version` checks on `invoice_ledgers`, and a guarded UPSERT on `room_inventory` that can never oversell a night. Each table has one repository under `src/modules/*`.

Migrating from the earlier key/value layout: `npm run db:deploy` runs `20261207000000_relational_schema`, which copies every row into the new tables, aborts and rolls back if any count or invoice/payment total differs, and keeps the old tables as `legacy_*` backups. After validating in production, run `prisma/post-cutover-cleanup.sql` by hand to drop them.

Run tests with `KP_TEST_DATABASE_URL` set to a PostgreSQL database URL. The test helper creates a temporary schema per test process, applies the migrations there (`prisma migrate deploy`), and drops the schema afterward; the database user must have permission to create and drop schemas.
## Payments (Razorpay)

`PAYMENT_PROVIDER=razorpay` (default) uses Razorpay's Orders API + Checkout.js; `cashfree` is still available. `PAYMENT_MODE` is `mock` (local simulator), `sandbox` (test keys) or `production` (live keys); the key prefix must match the mode or the API refuses to start.

Flow: the API creates the order (amount fixed server-side) → the browser opens Razorpay Checkout with the public key id → both the return page (`GET /payments/verify`) and the webhook (`POST /payments/razorpay/webhook`) settle by re-reading the order's payments from Razorpay, so settlement is idempotent and never trusts client-sent data. Refunds on cancellation go through `POST /payments/{id}/refund`.

Go-live checklist: (1) set `RAZORPAY_KEY_ID/SECRET`; (2) in the Razorpay dashboard add the webhook `https://<API_ORIGIN>/api/v1/payments/razorpay/webhook` for `payment.captured`, `payment.failed`, `order.paid` with a secret of your choice → `RAZORPAY_WEBHOOK_SECRET`; (3) keep payment capture on *automatic* (the API also captures `authorized` payments as a safety net); (4) run `npm run db:deploy` (renames the `cashfree_*` payment columns to `gateway_*`).
