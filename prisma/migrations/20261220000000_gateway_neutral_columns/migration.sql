-- Payment-provider neutral column names (Cashfree → Razorpay support). Pure renames: no data is touched.
ALTER TABLE "payments" RENAME COLUMN "cashfree_order_id" TO "gateway_order_id";
ALTER TABLE "payments" RENAME COLUMN "cashfree_payment_id" TO "gateway_payment_id";
ALTER INDEX "payments_cashfree_payment_id_key" RENAME TO "payments_gateway_payment_id_key";

ALTER TABLE "refunds" RENAME COLUMN "cashfree_order_id" TO "gateway_order_id";
ALTER TABLE "refunds" RENAME COLUMN "cashfree_refund_id" TO "gateway_refund_id";
ALTER INDEX "refunds_cashfree_refund_id_key" RENAME TO "refunds_gateway_refund_id_key";
