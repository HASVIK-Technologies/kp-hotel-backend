-- Relational schema: replaces the pk/sk "entity table" compatibility layer with normalized tables.
-- Existing rows are copied (and verified) inside this transaction; the old tables are kept as legacy_* backups
-- until prisma/post-cutover-cleanup.sql is run by hand. Nothing here touches the "StoredItemArchive" backup.
BEGIN;

-- ───────────────────────── enums ─────────────────────────
CREATE TYPE "user_role" AS ENUM ('owner', 'manager', 'accountant', 'frontdesk');
CREATE TYPE "room_type" AS ENUM ('Deluxe', 'Premium', 'Suite', 'Family', 'Twin');
CREATE TYPE "room_view" AS ENUM ('City', 'Garden', 'Pool');
CREATE TYPE "amenity_listing" AS ENUM ('FLAG', 'LISTED');
CREATE TYPE "booking_status" AS ENUM ('PENDING_PAYMENT', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'EXPIRED', 'NO_SHOW');
CREATE TYPE "booking_source" AS ENUM ('Website', 'Phone', 'Walk-in', 'OTA');
CREATE TYPE "pay_mode" AS ENUM ('online', 'hotel', 'staff');
CREATE TYPE "doc_type" AS ENUM ('TAX_INVOICE', 'CREDIT_NOTE');
CREATE TYPE "ledger_status" AS ENUM ('UNPAID', 'PARTIAL', 'PAID', 'CREDITED');
CREATE TYPE "party_type" AS ENUM ('B2C', 'B2B');
CREATE TYPE "service_type" AS ENUM ('ROOM', 'RESTAURANT', 'BANQUET', 'CONFERENCE', 'OTHER');
CREATE TYPE "payment_method" AS ENUM ('ONLINE', 'CASH', 'CARD', 'UPI', 'NET_BANKING', 'BANK_TRANSFER', 'CHEQUE');
CREATE TYPE "payment_status" AS ENUM ('SUCCESS', 'PENDING_CLEARANCE', 'BOUNCED', 'FAILED');
CREATE TYPE "order_target_kind" AS ENUM ('BOOKING', 'INVOICE');
CREATE TYPE "gateway_payment_status" AS ENUM ('SUCCESS', 'FAILED', 'PENDING', 'USER_DROPPED', 'OTHER');
CREATE TYPE "enquiry_kind" AS ENUM ('Banquet', 'Conference', 'Table', 'Contact');
CREATE TYPE "enquiry_status" AS ENUM ('New', 'Contacted', 'Closed');

-- ───────────────────────── counters (kept, renamed) ─────────────────────────
ALTER TABLE "Counter" RENAME TO "counters";
ALTER TABLE "counters" RENAME CONSTRAINT "Counter_pkey" TO "counters_pkey";
ALTER TABLE "counters" ADD COLUMN "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "counters" ALTER COLUMN "updated_at" DROP DEFAULT;

-- ───────────────────────── tables ─────────────────────────
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "role" "user_role" NOT NULL,
    "password_hash" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "failed_login_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "rooms" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "room_type" NOT NULL,
    "view" "room_view" NOT NULL,
    "headline" TEXT NOT NULL,
    "blurb" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "base_price_rupees" DECIMAL(12,2) NOT NULL,
    "list_price_rupees" DECIMAL(12,2),
    "max_guests" INTEGER NOT NULL,
    "bed_configuration" TEXT NOT NULL,
    "size_sqm" DECIMAL(7,2) NOT NULL,
    "rating_average" DECIMAL(3,2) NOT NULL DEFAULT 0,
    "review_count" INTEGER NOT NULL DEFAULT 0,
    "total_units" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "rooms_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "amenities" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "amenities_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "room_amenities" (
    "room_id" UUID NOT NULL,
    "amenity_id" UUID NOT NULL,
    "listing" "amenity_listing" NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "room_amenities_pkey" PRIMARY KEY ("room_id","amenity_id","listing")
);

CREATE TABLE "room_images" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "room_id" UUID NOT NULL,
    "image_ref" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    CONSTRAINT "room_images_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "room_inventory" (
    "room_id" UUID NOT NULL,
    "stay_date" DATE NOT NULL,
    "booked_units" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "room_inventory_pkey" PRIMARY KEY ("room_id","stay_date")
);

CREATE TABLE "customers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "public_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "gstin" TEXT NOT NULL,
    "state_code" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "mobile" TEXT,
    "address" TEXT,
    "credit_days" INTEGER NOT NULL DEFAULT 7,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "bookings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_ref" TEXT NOT NULL,
    "status" "booking_status" NOT NULL,
    "room_id" UUID NOT NULL,
    "room_name_snapshot" TEXT NOT NULL,
    "room_image_snapshot" TEXT,
    "room_rate_rupees" DECIMAL(12,2) NOT NULL,
    "check_in" DATE NOT NULL,
    "check_out" DATE NOT NULL,
    "nights" INTEGER NOT NULL,
    "room_count" INTEGER NOT NULL,
    "adults" INTEGER NOT NULL,
    "children" INTEGER NOT NULL,
    "rate_plan" TEXT NOT NULL,
    "promo_code" TEXT,
    "pay_mode" "pay_mode" NOT NULL,
    "source" "booking_source" NOT NULL,
    "total_paise" INTEGER NOT NULL,
    "hold_expires_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "payment_attempts" INTEGER NOT NULL DEFAULT 0,
    "invoice_claimed_at" TIMESTAMPTZ(3),
    "tax_rule_snapshot" JSONB NOT NULL,
    "invoice_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "booking_guests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "full_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "company" TEXT,
    "gstin" TEXT,
    "special_requests" TEXT,
    CONSTRAINT "booking_guests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "booking_addons" (
    "booking_id" UUID NOT NULL,
    "addon_code" TEXT NOT NULL,
    CONSTRAINT "booking_addons_pkey" PRIMARY KEY ("booking_id","addon_code")
);

CREATE TABLE "invoices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "public_id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "doc_type" "doc_type" NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,
    "due_date" DATE NOT NULL,
    "customer_id" UUID,
    "booking_id" UUID,
    "relates_to_invoice_id" UUID,
    "reason" TEXT,
    "notes" TEXT,
    "discount_note" TEXT,
    "place_of_supply" TEXT NOT NULL,
    "party_type" "party_type" NOT NULL,
    "party_name" TEXT NOT NULL,
    "party_email" TEXT NOT NULL,
    "party_mobile" TEXT,
    "party_company" TEXT,
    "party_gstin" TEXT,
    "party_state_code" TEXT,
    "party_address" TEXT,
    "seller_name" TEXT NOT NULL,
    "seller_gstin" TEXT NOT NULL,
    "seller_address" TEXT NOT NULL,
    "seller_state_code" TEXT NOT NULL,
    "seller_phone" TEXT NOT NULL,
    "seller_email" TEXT NOT NULL,
    "seller_bank_name" TEXT,
    "seller_bank_account" TEXT,
    "seller_bank_ifsc" TEXT,
    "seller_upi_id" TEXT,
    "gross_paise" INTEGER NOT NULL,
    "discount_paise" INTEGER NOT NULL,
    "taxable_paise" INTEGER NOT NULL,
    "cgst_paise" INTEGER NOT NULL,
    "sgst_paise" INTEGER NOT NULL,
    "igst_paise" INTEGER NOT NULL,
    "tax_paise" INTEGER NOT NULL,
    "round_off_paise" INTEGER NOT NULL,
    "grand_total_paise" INTEGER NOT NULL,
    "tax_rule_snapshot" JSONB NOT NULL,
    "pdf_key" TEXT NOT NULL,
    "pdf_sha256" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "invoice_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoice_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "rule_code" TEXT NOT NULL,
    "service" "service_type" NOT NULL,
    "sac" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit_price_paise" INTEGER NOT NULL,
    "gross_paise" INTEGER NOT NULL,
    "discount_paise" INTEGER NOT NULL,
    "taxable_paise" INTEGER NOT NULL,
    "gst_rate" DECIMAL(5,2) NOT NULL,
    "cgst_paise" INTEGER NOT NULL,
    "sgst_paise" INTEGER NOT NULL,
    "igst_paise" INTEGER NOT NULL,
    "total_paise" INTEGER NOT NULL,
    CONSTRAINT "invoice_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "invoice_ledgers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoice_id" UUID NOT NULL,
    "paid_paise" INTEGER NOT NULL,
    "balance_paise" INTEGER NOT NULL,
    "status" "ledger_status" NOT NULL,
    "pending_cheque_paise" INTEGER NOT NULL DEFAULT 0,
    "refund_due_paise" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "credit_note_id" UUID,
    "last_reminder_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "invoice_ledgers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "public_id" TEXT NOT NULL,
    "receipt_number" TEXT,
    "invoice_id" UUID NOT NULL,
    "method" "payment_method" NOT NULL,
    "status" "payment_status" NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "paid_at" TIMESTAMPTZ(3) NOT NULL,
    "recorded_by" TEXT NOT NULL,
    "upi_transaction_id" TEXT,
    "upi_vpa" TEXT,
    "bank_reference" TEXT,
    "card_last4" TEXT,
    "cheque_number" TEXT,
    "cheque_bank" TEXT,
    "cheque_date" DATE,
    "cashfree_order_id" TEXT,
    "cashfree_payment_id" TEXT,
    "note" TEXT,
    "resolved_at" TIMESTAMPTZ(3),
    "resolved_by" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "refunds" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "public_id" TEXT NOT NULL,
    "invoice_id" UUID NOT NULL,
    "payment_id" UUID,
    "method" "payment_method" NOT NULL,
    "status" "payment_status" NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "refunded_at" TIMESTAMPTZ(3) NOT NULL,
    "recorded_by" TEXT NOT NULL,
    "upi_transaction_id" TEXT,
    "upi_vpa" TEXT,
    "bank_reference" TEXT,
    "card_last4" TEXT,
    "cashfree_order_id" TEXT,
    "cashfree_refund_id" TEXT,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payment_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "gateway_order_id" TEXT NOT NULL,
    "target_kind" "order_target_kind" NOT NULL,
    "booking_id" UUID,
    "invoice_id" UUID,
    "amount_paise" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payment_orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "mock_gateway_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "gateway_order_id" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "mock_gateway_orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "mock_gateway_payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "gateway_payment_id" TEXT NOT NULL,
    "status" "gateway_payment_status" NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "payment_group" TEXT NOT NULL,
    "upi_id" TEXT,
    "bank_reference" TEXT,
    "paid_at" TIMESTAMPTZ(3) NOT NULL,
    "message" TEXT,
    CONSTRAINT "mock_gateway_payments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "enquiries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "public_id" TEXT NOT NULL,
    "kind" "enquiry_kind" NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "mobile" TEXT,
    "event_date" DATE,
    "summary" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "status" "enquiry_status" NOT NULL DEFAULT 'New',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "enquiries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "newsletter_subscriptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" TEXT NOT NULL,
    "subscribed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "newsletter_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "hotel_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "gstin" TEXT NOT NULL,
    "state_code" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "bank_name" TEXT,
    "bank_account" TEXT,
    "bank_ifsc" TEXT,
    "upi_id" TEXT,
    "default_credit_days" INTEGER NOT NULL DEFAULT 7,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "hotel_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "tax_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "service" "service_type" NOT NULL,
    "description" TEXT NOT NULL,
    "sac" TEXT NOT NULL,
    "flat_rate" DECIMAL(5,2),
    "itc_allowed" BOOLEAN NOT NULL,
    "supply_at_property" BOOLEAN NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "tax_rules_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "tax_rule_slabs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tax_rule_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "up_to_paise" INTEGER,
    "rate" DECIMAL(5,2) NOT NULL,
    CONSTRAINT "tax_rule_slabs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_email" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "detail" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- ───────────────────────── indexes ─────────────────────────
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE INDEX "users_role_idx" ON "users"("role");
CREATE UNIQUE INDEX "rooms_slug_key" ON "rooms"("slug");
CREATE INDEX "rooms_is_active_sort_order_idx" ON "rooms"("is_active", "sort_order");
CREATE UNIQUE INDEX "amenities_name_key" ON "amenities"("name");
CREATE INDEX "room_amenities_amenity_id_idx" ON "room_amenities"("amenity_id");
CREATE UNIQUE INDEX "room_images_room_id_position_key" ON "room_images"("room_id", "position");
CREATE INDEX "room_inventory_stay_date_idx" ON "room_inventory"("stay_date");
CREATE UNIQUE INDEX "customers_public_id_key" ON "customers"("public_id");
CREATE UNIQUE INDEX "customers_gstin_key" ON "customers"("gstin");
CREATE INDEX "customers_email_idx" ON "customers"("email");
CREATE UNIQUE INDEX "bookings_booking_ref_key" ON "bookings"("booking_ref");
CREATE INDEX "bookings_status_idx" ON "bookings"("status");
CREATE INDEX "bookings_hold_expires_at_idx" ON "bookings"("hold_expires_at");
CREATE INDEX "bookings_created_at_idx" ON "bookings"("created_at");
CREATE INDEX "bookings_room_id_check_in_check_out_idx" ON "bookings"("room_id", "check_in", "check_out");
CREATE INDEX "bookings_invoice_id_idx" ON "bookings"("invoice_id");
CREATE UNIQUE INDEX "booking_guests_booking_id_position_key" ON "booking_guests"("booking_id", "position");
CREATE INDEX "booking_guests_email_idx" ON "booking_guests"("email");
CREATE UNIQUE INDEX "invoices_public_id_key" ON "invoices"("public_id");
CREATE UNIQUE INDEX "invoices_number_key" ON "invoices"("number");
CREATE INDEX "invoices_issued_at_idx" ON "invoices"("issued_at");
CREATE INDEX "invoices_customer_id_idx" ON "invoices"("customer_id");
CREATE INDEX "invoices_booking_id_idx" ON "invoices"("booking_id");
CREATE INDEX "invoices_relates_to_invoice_id_idx" ON "invoices"("relates_to_invoice_id");
CREATE INDEX "invoices_party_email_idx" ON "invoices"("party_email");
CREATE UNIQUE INDEX "invoice_items_invoice_id_position_key" ON "invoice_items"("invoice_id", "position");
CREATE UNIQUE INDEX "invoice_ledgers_invoice_id_key" ON "invoice_ledgers"("invoice_id");
CREATE INDEX "invoice_ledgers_status_idx" ON "invoice_ledgers"("status");
CREATE UNIQUE INDEX "payments_public_id_key" ON "payments"("public_id");
CREATE UNIQUE INDEX "payments_receipt_number_key" ON "payments"("receipt_number");
CREATE UNIQUE INDEX "payments_cashfree_payment_id_key" ON "payments"("cashfree_payment_id");
CREATE INDEX "payments_invoice_id_paid_at_idx" ON "payments"("invoice_id", "paid_at");
CREATE INDEX "payments_paid_at_idx" ON "payments"("paid_at");
CREATE INDEX "payments_status_idx" ON "payments"("status");
CREATE UNIQUE INDEX "refunds_public_id_key" ON "refunds"("public_id");
CREATE UNIQUE INDEX "refunds_cashfree_refund_id_key" ON "refunds"("cashfree_refund_id");
CREATE INDEX "refunds_invoice_id_refunded_at_idx" ON "refunds"("invoice_id", "refunded_at");
CREATE INDEX "refunds_refunded_at_idx" ON "refunds"("refunded_at");
CREATE UNIQUE INDEX "payment_orders_gateway_order_id_key" ON "payment_orders"("gateway_order_id");
CREATE INDEX "payment_orders_booking_id_idx" ON "payment_orders"("booking_id");
CREATE INDEX "payment_orders_invoice_id_idx" ON "payment_orders"("invoice_id");
CREATE UNIQUE INDEX "mock_gateway_orders_gateway_order_id_key" ON "mock_gateway_orders"("gateway_order_id");
CREATE UNIQUE INDEX "mock_gateway_payments_gateway_payment_id_key" ON "mock_gateway_payments"("gateway_payment_id");
CREATE INDEX "mock_gateway_payments_order_id_paid_at_idx" ON "mock_gateway_payments"("order_id", "paid_at");
CREATE UNIQUE INDEX "enquiries_public_id_key" ON "enquiries"("public_id");
CREATE INDEX "enquiries_created_at_idx" ON "enquiries"("created_at");
CREATE INDEX "enquiries_status_idx" ON "enquiries"("status");
CREATE INDEX "enquiries_kind_idx" ON "enquiries"("kind");
CREATE UNIQUE INDEX "newsletter_subscriptions_email_key" ON "newsletter_subscriptions"("email");
CREATE UNIQUE INDEX "tax_rules_code_key" ON "tax_rules"("code");
CREATE UNIQUE INDEX "tax_rule_slabs_tax_rule_id_position_key" ON "tax_rule_slabs"("tax_rule_id", "position");
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");
CREATE INDEX "audit_logs_actor_email_idx" ON "audit_logs"("actor_email");
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

-- ───────────────────────── foreign keys ─────────────────────────
ALTER TABLE "room_amenities" ADD CONSTRAINT "room_amenities_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "room_amenities" ADD CONSTRAINT "room_amenities_amenity_id_fkey" FOREIGN KEY ("amenity_id") REFERENCES "amenities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "room_images" ADD CONSTRAINT "room_images_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "room_inventory" ADD CONSTRAINT "room_inventory_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_guests" ADD CONSTRAINT "booking_guests_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "booking_addons" ADD CONSTRAINT "booking_addons_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_relates_to_invoice_id_fkey" FOREIGN KEY ("relates_to_invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoice_ledgers" ADD CONSTRAINT "invoice_ledgers_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoice_ledgers" ADD CONSTRAINT "invoice_ledgers_credit_note_id_fkey" FOREIGN KEY ("credit_note_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mock_gateway_payments" ADD CONSTRAINT "mock_gateway_payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "mock_gateway_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tax_rule_slabs" ADD CONSTRAINT "tax_rule_slabs_tax_rule_id_fkey" FOREIGN KEY ("tax_rule_id") REFERENCES "tax_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ───────────────────────── data integrity / concurrency guards (not expressible in Prisma) ─────────────────────────
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_values_check" CHECK ("total_units" >= 0 AND "base_price_rupees" >= 0 AND "max_guests" > 0);
ALTER TABLE "room_inventory" ADD CONSTRAINT "room_inventory_booked_units_check" CHECK ("booked_units" >= 0);
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_values_check" CHECK ("check_out" > "check_in" AND "nights" > 0 AND "room_count" > 0 AND "adults" >= 1 AND "children" >= 0 AND "total_paise" >= 0);
ALTER TABLE "invoice_ledgers" ADD CONSTRAINT "invoice_ledgers_values_check" CHECK ("paid_paise" >= 0 AND "pending_cheque_paise" >= 0 AND "refund_due_paise" >= 0 AND "version" >= 1);
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_check" CHECK ("amount_paise" > 0);
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_amount_check" CHECK ("amount_paise" > 0);
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_single_target_check" CHECK (
  ("target_kind" = 'BOOKING' AND "booking_id" IS NOT NULL AND "invoice_id" IS NULL) OR
  ("target_kind" = 'INVOICE' AND "invoice_id" IS NOT NULL AND "booking_id" IS NULL));
ALTER TABLE "hotel_settings" ADD CONSTRAINT "hotel_settings_single_row_check" CHECK ("id" = 1);

-- ───────────────────────── copy existing data ─────────────────────────
INSERT INTO "users" ("email","full_name","role","password_hash","is_active","failed_login_attempts","locked_until","created_at","updated_at")
SELECT lower(u."email"), COALESCE(u."name", u."email"), COALESCE(u."role",'frontdesk')::"user_role", COALESCE(u."passwordHash",''),
       COALESCE(u."active",true), COALESCE(u."failedAttempts",0), u."lockedUntil"::timestamptz,
       COALESCE(u."createdAt"::timestamptz, now()), COALESCE(u."createdAt"::timestamptz, now())
FROM "User" u;

INSERT INTO "rooms" ("slug","name","type","view","headline","blurb","description","base_price_rupees","list_price_rupees","max_guests","bed_configuration","size_sqm","rating_average","review_count","total_units","is_active","sort_order","created_at","updated_at")
SELECT r."slug", COALESCE(r."name", r."slug"), r."type"::"room_type", r."view"::"room_view", COALESCE(r."headline",''), COALESCE(r."blurb",''), COALESCE(r."description",''),
       COALESCE(r."price",0), r."mrp", COALESCE(r."maxGuests",2), COALESCE(r."beds",''), COALESCE(r."size",0), COALESCE(r."rating",0), COALESCE(r."reviews",0),
       COALESCE(r."inventory",0), COALESCE(r."active",true), COALESCE(r."sortOrder",0),
       COALESCE(r."createdAt"::timestamptz, now()), COALESCE(r."updatedAt"::timestamptz, r."createdAt"::timestamptz, now())
FROM "Room" r;

INSERT INTO "amenities" ("name")
SELECT DISTINCT a FROM (
  SELECT jsonb_array_elements_text(COALESCE("amenityFlags",'[]'::jsonb)) AS a FROM "Room"
  UNION
  SELECT jsonb_array_elements_text(COALESCE("amenities",'[]'::jsonb)) FROM "Room"
) s;

INSERT INTO "room_amenities" ("room_id","amenity_id","listing","position")
SELECT nr."id", am."id", 'FLAG'::"amenity_listing", (t.ord - 1)::int
FROM "Room" o JOIN "rooms" nr ON nr."slug" = o."slug"
CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(o."amenityFlags",'[]'::jsonb)) WITH ORDINALITY AS t(val, ord)
JOIN "amenities" am ON am."name" = t.val
ON CONFLICT DO NOTHING;

INSERT INTO "room_amenities" ("room_id","amenity_id","listing","position")
SELECT nr."id", am."id", 'LISTED'::"amenity_listing", (t.ord - 1)::int
FROM "Room" o JOIN "rooms" nr ON nr."slug" = o."slug"
CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(o."amenities",'[]'::jsonb)) WITH ORDINALITY AS t(val, ord)
JOIN "amenities" am ON am."name" = t.val
ON CONFLICT DO NOTHING;

INSERT INTO "room_images" ("room_id","image_ref","position")
SELECT nr."id", t.val, (t.ord - 1)::int
FROM "Room" o JOIN "rooms" nr ON nr."slug" = o."slug"
CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(o."images",'[]'::jsonb)) WITH ORDINALITY AS t(val, ord);

INSERT INTO "room_inventory" ("room_id","stay_date","booked_units")
SELECT nr."id", substr(i."sk", 6)::date, GREATEST(COALESCE(i."booked",0), 0)
FROM "RoomInventory" i JOIN "rooms" nr ON nr."slug" = substr(i."pk", 5);

INSERT INTO "customers" ("public_id","name","company","gstin","state_code","email","mobile","address","credit_days","created_at","updated_at")
SELECT c."id", COALESCE(c."name",''), COALESCE(NULLIF(c."company",''), c."name", ''), upper(c."gstin"), COALESCE(c."stateCode", substr(c."gstin",1,2)),
       COALESCE(c."email",''), c."mobile", c."address", COALESCE(c."creditDays",7),
       COALESCE(c."createdAt"::timestamptz, now()), COALESCE(c."createdAt"::timestamptz, now())
FROM "Customer" c WHERE c."gstin" IS NOT NULL;

INSERT INTO "bookings" ("booking_ref","status","room_id","room_name_snapshot","room_image_snapshot","room_rate_rupees","check_in","check_out","nights","room_count","adults","children","rate_plan","promo_code","pay_mode","source","total_paise","hold_expires_at","cancelled_at","payment_attempts","invoice_claimed_at","tax_rule_snapshot","created_at","updated_at")
SELECT b."ref", b."status"::"booking_status", r."id", COALESCE(b."roomName", r."name"), b."image", COALESCE(b."roomPriceRupees", r."base_price_rupees"),
       b."checkIn"::date, b."checkOut"::date, COALESCE(b."nights", b."checkOut"::date - b."checkIn"::date), COALESCE(b."rooms",1), COALESCE(b."adults",1), COALESCE(b."children",0),
       COALESCE(b."ratePlan",'room-only'), b."promo", COALESCE(b."payMode",'hotel')::"pay_mode", COALESCE(b."source",'Website')::"booking_source", COALESCE(b."totalPaise",0),
       b."holdExpiresAt"::timestamptz, b."cancelledAt"::timestamptz, COALESCE(b."attempts",0), b."invoiceCreating"::timestamptz, COALESCE(b."rulesSnapshot",'[]'::jsonb),
       COALESCE(b."createdAt"::timestamptz, now()), COALESCE(b."createdAt"::timestamptz, now())
FROM "Booking" b JOIN "rooms" r ON r."slug" = b."roomSlug";

INSERT INTO "booking_guests" ("booking_id","position","full_name","email","mobile","company","gstin","special_requests")
SELECT nb."id", 0, COALESCE(b."guest"->>'name',''), COALESCE(b."guest"->>'email',''), COALESCE(b."guest"->>'mobile',''), b."guest"->>'company', b."guest"->>'gstin', b."guest"->>'requests'
FROM "Booking" b JOIN "bookings" nb ON nb."booking_ref" = b."ref" WHERE b."guest" IS NOT NULL;

INSERT INTO "booking_addons" ("booking_id","addon_code")
SELECT DISTINCT nb."id", t.val
FROM "Booking" b JOIN "bookings" nb ON nb."booking_ref" = b."ref"
CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(b."addonIds",'[]'::jsonb)) AS t(val);

INSERT INTO "invoices" ("public_id","number","doc_type","issued_at","due_date","customer_id","booking_id","reason","notes","discount_note","place_of_supply",
  "party_type","party_name","party_email","party_mobile","party_company","party_gstin","party_state_code","party_address",
  "seller_name","seller_gstin","seller_address","seller_state_code","seller_phone","seller_email","seller_bank_name","seller_bank_account","seller_bank_ifsc","seller_upi_id",
  "gross_paise","discount_paise","taxable_paise","cgst_paise","sgst_paise","igst_paise","tax_paise","round_off_paise","grand_total_paise",
  "tax_rule_snapshot","pdf_key","pdf_sha256","created_by","created_at")
SELECT i."id", i."number", i."docType"::"doc_type", i."issuedAt"::timestamptz, i."dueDate"::date, c."id", bk."id", i."reason", i."notes", i."discountNote", COALESCE(i."placeOfSupply",''),
  COALESCE(i."party"->>'type','B2C')::"party_type", COALESCE(i."party"->>'name',''), COALESCE(i."party"->>'email',''), i."party"->>'mobile', i."party"->>'company', i."party"->>'gstin', i."party"->>'stateCode', i."party"->>'address',
  COALESCE(i."seller"->>'name',''), COALESCE(i."seller"->>'gstin',''), COALESCE(i."seller"->>'address',''), COALESCE(i."seller"->>'stateCode',''), COALESCE(i."seller"->>'phone',''), COALESCE(i."seller"->>'email',''),
  i."seller"->'bank'->>'name', i."seller"->'bank'->>'account', i."seller"->'bank'->>'ifsc', i."seller"->'bank'->>'upiId',
  COALESCE(round((i."totals"->>'grossPaise')::numeric)::int,0), COALESCE(round((i."totals"->>'discountPaise')::numeric)::int,0), COALESCE(round((i."totals"->>'taxablePaise')::numeric)::int,0),
  COALESCE(round((i."totals"->>'cgstPaise')::numeric)::int,0), COALESCE(round((i."totals"->>'sgstPaise')::numeric)::int,0), COALESCE(round((i."totals"->>'igstPaise')::numeric)::int,0),
  COALESCE(round((i."totals"->>'taxPaise')::numeric)::int,0), COALESCE(round((i."totals"->>'roundOffPaise')::numeric)::int,0), COALESCE(round((i."totals"->>'grandTotalPaise')::numeric)::int,0),
  COALESCE(i."ruleSnapshot",'[]'::jsonb), COALESCE(i."pdfKey",''), COALESCE(i."pdfSha256",''), COALESCE(i."createdBy",'system'), i."issuedAt"::timestamptz
FROM "Invoice" i
LEFT JOIN "customers" c ON c."public_id" = i."party"->>'customerId'
LEFT JOIN "bookings" bk ON bk."booking_ref" = i."bookingRef";

UPDATE "invoices" ni SET "relates_to_invoice_id" = orig."id"
FROM "Invoice" i JOIN "invoices" orig ON orig."public_id" = i."relatesToInvoiceId"
WHERE ni."public_id" = i."id" AND i."relatesToInvoiceId" IS NOT NULL;

INSERT INTO "invoice_items" ("invoice_id","position","description","rule_code","service","sac","quantity","unit_price_paise","gross_paise","discount_paise","taxable_paise","gst_rate","cgst_paise","sgst_paise","igst_paise","total_paise")
SELECT ni."id", (t.ord - 1)::int, COALESCE(t.l->>'description',''), COALESCE(t.l->>'ruleCode',''), COALESCE(t.l->>'service','OTHER')::"service_type", COALESCE(t.l->>'sac',''),
  COALESCE((t.l->>'qty')::numeric,1), COALESCE(round((t.l->>'unitPricePaise')::numeric)::int,0), COALESCE(round((t.l->>'grossPaise')::numeric)::int,0), COALESCE(round((t.l->>'discountPaise')::numeric)::int,0),
  COALESCE(round((t.l->>'taxablePaise')::numeric)::int,0), COALESCE((t.l->>'gstRate')::numeric,0), COALESCE(round((t.l->>'cgstPaise')::numeric)::int,0), COALESCE(round((t.l->>'sgstPaise')::numeric)::int,0),
  COALESCE(round((t.l->>'igstPaise')::numeric)::int,0), COALESCE(round((t.l->>'totalPaise')::numeric)::int,0)
FROM "Invoice" i JOIN "invoices" ni ON ni."public_id" = i."id"
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(i."lines",'[]'::jsonb)) WITH ORDINALITY AS t(l, ord);

UPDATE "bookings" nb SET "invoice_id" = ni."id"
FROM "Booking" b JOIN "invoices" ni ON ni."public_id" = b."invoiceId"
WHERE nb."booking_ref" = b."ref" AND b."invoiceId" IS NOT NULL;

INSERT INTO "invoice_ledgers" ("invoice_id","paid_paise","balance_paise","status","pending_cheque_paise","refund_due_paise","version","credit_note_id","last_reminder_at","updated_at")
SELECT ni."id", COALESCE(l."paidPaise",0), COALESCE(l."balancePaise",0), COALESCE(l."status",'UNPAID')::"ledger_status", COALESCE(l."pendingChequePaise",0), COALESCE(l."refundDuePaise",0),
       GREATEST(COALESCE(l."version",1),1), cn."id", l."lastReminderAt"::timestamptz, COALESCE(l."updatedAt"::timestamptz, now())
FROM "InvoiceLedger" l JOIN "invoices" ni ON ni."public_id" = l."invoiceId"
LEFT JOIN "invoices" cn ON cn."public_id" = l."creditNoteId";

INSERT INTO "payments" ("public_id","receipt_number","invoice_id","method","status","amount_paise","paid_at","recorded_by","upi_transaction_id","upi_vpa","bank_reference","card_last4","cheque_number","cheque_bank","cheque_date","cashfree_order_id","cashfree_payment_id","note","resolved_at","resolved_by","created_at")
SELECT p."id", p."receiptNumber", ni."id", p."method"::"payment_method", p."status"::"payment_status", p."amountPaise", p."paidAt"::timestamptz, COALESCE(p."recordedBy",'system'),
       p."upiTransactionId", p."upiVpa", p."bankReference", p."cardLast4", p."chequeNumber", p."chequeBank", p."chequeDate"::date, p."cashfreeOrderId", p."cashfreePaymentId", p."note",
       p."resolvedAt"::timestamptz, p."resolvedBy", p."paidAt"::timestamptz
FROM "Payment" p JOIN "invoices" ni ON ni."public_id" = p."invoiceId"
WHERE COALESCE(p."kind",'PAYMENT') <> 'REFUND';

INSERT INTO "refunds" ("public_id","invoice_id","method","status","amount_paise","refunded_at","recorded_by","upi_transaction_id","upi_vpa","bank_reference","card_last4","cashfree_order_id","cashfree_refund_id","note","created_at")
SELECT p."id", ni."id", p."method"::"payment_method", p."status"::"payment_status", p."amountPaise", p."paidAt"::timestamptz, COALESCE(p."recordedBy",'system'),
       p."upiTransactionId", p."upiVpa", p."bankReference", p."cardLast4", p."cashfreeOrderId", p."cashfreePaymentId", p."note", p."paidAt"::timestamptz
FROM "Payment" p JOIN "invoices" ni ON ni."public_id" = p."invoiceId"
WHERE p."kind" = 'REFUND';

INSERT INTO "payment_orders" ("gateway_order_id","target_kind","booking_id","invoice_id","amount_paise","created_at")
SELECT substr(o."pk", 9),
       CASE WHEN o."target"->>'kind' = 'booking' THEN 'BOOKING' ELSE 'INVOICE' END::"order_target_kind",
       CASE WHEN o."target"->>'kind' = 'booking' THEN bk."id" END,
       CASE WHEN o."target"->>'kind' <> 'booking' THEN iv."id" END,
       COALESCE(o."amountPaise",0), COALESCE(o."createdAt"::timestamptz, now())
FROM "PaymentOrder" o
LEFT JOIN "bookings" bk ON o."target"->>'kind' = 'booking' AND bk."booking_ref" = o."target"->>'ref'
LEFT JOIN "invoices" iv ON o."target"->>'kind' <> 'booking' AND iv."public_id" = o."target"->>'id'
WHERE (o."target"->>'kind' = 'booking' AND bk."id" IS NOT NULL) OR (o."target"->>'kind' <> 'booking' AND iv."id" IS NOT NULL);

INSERT INTO "mock_gateway_orders" ("gateway_order_id","amount_paise","created_at")
SELECT substr(m."pk", 11), COALESCE(m."amountPaise",0), COALESCE(m."createdAt"::timestamptz, now()) FROM "MockOrder" m;

INSERT INTO "mock_gateway_payments" ("order_id","gateway_payment_id","status","amount_paise","payment_group","upi_id","bank_reference","paid_at","message")
SELECT mo."id", COALESCE(p."cfPaymentId", p."pk" || '/' || p."sk"), COALESCE(p."status",'OTHER')::"gateway_payment_status", COALESCE(p."amountPaise",0), COALESCE(p."group",''), p."upiId", p."bankReference",
       COALESCE(p."time"::timestamptz, now()), p."message"
FROM "MockPayment" p JOIN "mock_gateway_orders" mo ON mo."gateway_order_id" = substr(p."pk", 11);

INSERT INTO "enquiries" ("public_id","kind","name","email","mobile","event_date","summary","details","status","created_at","updated_at")
SELECT e."id", e."kind"::"enquiry_kind", COALESCE(e."name",''), e."email", e."mobile", CASE WHEN e."date" ~ '^\d{4}-\d{2}-\d{2}$' THEN e."date"::date END,
       COALESCE(e."summary",''), COALESCE(e."details",'{}'::jsonb), COALESCE(e."status",'New')::"enquiry_status", COALESCE(e."createdAt"::timestamptz, now()), COALESCE(e."createdAt"::timestamptz, now())
FROM "Enquiry" e;

INSERT INTO "newsletter_subscriptions" ("email","subscribed_at")
SELECT lower(substr(n."pk", 12)), COALESCE(n."at"::timestamptz, now()) FROM "Newsletter" n
ON CONFLICT ("email") DO NOTHING;

INSERT INTO "audit_logs" ("actor_email","action","target","detail","created_at")
SELECT COALESCE(a."actor",'system'), COALESCE(a."action",''), COALESCE(a."target",''), a."detail", COALESCE(a."at"::timestamptz, now()) FROM "AuditLog" a;

INSERT INTO "hotel_settings" ("id","name","gstin","state_code","address","phone","email","bank_name","bank_account","bank_ifsc","upi_id","default_credit_days","updated_at")
SELECT 1, COALESCE(s."value"->>'name',''), COALESCE(s."value"->>'gstin',''), COALESCE(s."value"->>'stateCode',''), COALESCE(s."value"->>'address',''), COALESCE(s."value"->>'phone',''), COALESCE(s."value"->>'email',''),
       s."value"->>'bankName', s."value"->>'bankAccount', s."value"->>'bankIfsc', s."value"->>'upiId', COALESCE((s."value"->>'defaultCreditDays')::int, 7), COALESCE(s."updatedAt"::timestamptz, now())
FROM "HotelSetting" s WHERE s."value" IS NOT NULL LIMIT 1;

INSERT INTO "tax_rules" ("code","service","description","sac","flat_rate","itc_allowed","supply_at_property","verified","note","sort_order","updated_at")
SELECT t.r->>'code', (t.r->>'service')::"service_type", COALESCE(t.r->>'description',''), COALESCE(t.r->>'sac',''), (t.r->>'rate')::numeric,
       COALESCE((t.r->>'itcAllowed')::boolean,false), COALESCE((t.r->>'supplyAtProperty')::boolean,false), COALESCE((t.r->>'verified')::boolean,false), t.r->>'note', (t.ord - 1)::int, now()
FROM "TaxRuleSetting" s CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s."value",'[]'::jsonb)) WITH ORDINALITY AS t(r, ord);

INSERT INTO "tax_rule_slabs" ("tax_rule_id","position","up_to_paise","rate")
SELECT nr."id", (sl.ord - 1)::int, (sl.s->>'upToPaise')::int, (sl.s->>'rate')::numeric
FROM "TaxRuleSetting" s
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s."value",'[]'::jsonb)) AS t(r)
JOIN "tax_rules" nr ON nr."code" = t.r->>'code'
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(t.r->'slabs','[]'::jsonb)) WITH ORDINALITY AS sl(s, ord);

-- ───────────────────────── verification: abort (roll everything back) if any business row was lost ─────────────────────────
DO $$
DECLARE
  bad text := '';
BEGIN
  IF (SELECT count(*) FROM "users") <> (SELECT count(*) FROM "User") THEN bad := bad || ' users'; END IF;
  IF (SELECT count(*) FROM "rooms") <> (SELECT count(*) FROM "Room") THEN bad := bad || ' rooms'; END IF;
  IF (SELECT count(*) FROM "customers") <> (SELECT count(*) FROM "Customer") THEN bad := bad || ' customers'; END IF;
  IF (SELECT count(*) FROM "bookings") <> (SELECT count(*) FROM "Booking") THEN bad := bad || ' bookings'; END IF;
  IF (SELECT count(*) FROM "booking_guests") <> (SELECT count(*) FROM "Booking" WHERE "guest" IS NOT NULL) THEN bad := bad || ' booking_guests'; END IF;
  IF (SELECT count(*) FROM "invoices") <> (SELECT count(*) FROM "Invoice") THEN bad := bad || ' invoices'; END IF;
  IF (SELECT count(*) FROM "invoice_items") <> (SELECT COALESCE(sum(jsonb_array_length(COALESCE("lines",'[]'::jsonb))),0) FROM "Invoice") THEN bad := bad || ' invoice_items'; END IF;
  IF (SELECT count(*) FROM "invoice_ledgers") <> (SELECT count(*) FROM "InvoiceLedger") THEN bad := bad || ' invoice_ledgers'; END IF;
  IF (SELECT count(*) FROM "payments") + (SELECT count(*) FROM "refunds") <> (SELECT count(*) FROM "Payment") THEN bad := bad || ' payments'; END IF;
  IF (SELECT COALESCE(sum("amount_paise"),0) FROM "payments") + (SELECT COALESCE(sum("amount_paise"),0) FROM "refunds") <> (SELECT COALESCE(sum("amountPaise"),0) FROM "Payment") THEN bad := bad || ' payment_totals'; END IF;
  IF (SELECT COALESCE(sum("grand_total_paise"),0) FROM "invoices") <> (SELECT COALESCE(sum((("totals"->>'grandTotalPaise')::numeric)::bigint),0) FROM "Invoice") THEN bad := bad || ' invoice_totals'; END IF;
  IF (SELECT count(*) FROM "enquiries") <> (SELECT count(*) FROM "Enquiry") THEN bad := bad || ' enquiries'; END IF;
  IF (SELECT count(*) FROM "audit_logs") <> (SELECT count(*) FROM "AuditLog") THEN bad := bad || ' audit_logs'; END IF;
  IF (SELECT count(*) FROM "newsletter_subscriptions") <> (SELECT count(DISTINCT lower(substr("pk",12))) FROM "Newsletter") THEN bad := bad || ' newsletter'; END IF;
  IF (SELECT count(*) FROM "room_inventory") <> (SELECT count(*) FROM "RoomInventory") THEN bad := bad || ' room_inventory'; END IF;
  IF bad <> '' THEN RAISE EXCEPTION 'Relational migration aborted, row counts differ for:%', bad; END IF;
END $$;

-- ───────────────────────── invoices are immutable (historical GST records) ─────────────────────────
CREATE FUNCTION "prevent_invoice_mutation"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Issued invoices are immutable (% on %)', TG_OP, TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
END $$;
CREATE TRIGGER "invoices_immutable" BEFORE UPDATE OR DELETE ON "invoices" FOR EACH ROW EXECUTE FUNCTION "prevent_invoice_mutation"();
CREATE TRIGGER "invoice_items_immutable" BEFORE UPDATE OR DELETE ON "invoice_items" FOR EACH ROW EXECUTE FUNCTION "prevent_invoice_mutation"();

-- ───────────────────────── retire the key/value layer: keep as legacy_* backups, out of the Prisma schema ─────────────────────────
ALTER TABLE "User" RENAME TO "legacy_user";
ALTER TABLE "Room" RENAME TO "legacy_room";
ALTER TABLE "Booking" RENAME TO "legacy_booking";
ALTER TABLE "Customer" RENAME TO "legacy_customer";
ALTER TABLE "GstinClaim" RENAME TO "legacy_gstin_claim";
ALTER TABLE "Invoice" RENAME TO "legacy_invoice";
ALTER TABLE "InvoiceLedger" RENAME TO "legacy_invoice_ledger";
ALTER TABLE "Payment" RENAME TO "legacy_payment";
ALTER TABLE "InvoiceNumber" RENAME TO "legacy_invoice_number";
ALTER TABLE "PaymentOrder" RENAME TO "legacy_payment_order";
ALTER TABLE "MockOrder" RENAME TO "legacy_mock_order";
ALTER TABLE "MockPayment" RENAME TO "legacy_mock_payment";
ALTER TABLE "RoomInventory" RENAME TO "legacy_room_inventory";
ALTER TABLE "AuditLog" RENAME TO "legacy_audit_log";
ALTER TABLE "Enquiry" RENAME TO "legacy_enquiry";
ALTER TABLE "Newsletter" RENAME TO "legacy_newsletter";
ALTER TABLE "HotelSetting" RENAME TO "legacy_hotel_setting";
ALTER TABLE "TaxRuleSetting" RENAME TO "legacy_tax_rule_setting";
ALTER TABLE "StoredItemArchive" RENAME TO "legacy_stored_item";

COMMIT;
