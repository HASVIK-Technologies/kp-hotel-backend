import { Injectable } from "@nestjs/common";
import { createHmac, timingSafeEqual } from "node:crypto";
import { AppConfig } from "../../config/app-config.service";
import type { CreateOrderInput, GatewayOrder, GatewayPayment, GatewayProvider, RefundInput, RefundResult } from "./gateway.types";

/**
 * Cashfree Payment Gateway (PG) adapter (sandbox / production). Mock mode is handled in PaymentGateway.
 * Card / UPI / net-banking details are captured on Cashfree's hosted checkout; they never touch our servers.
 */
const BASE = { sandbox: "https://sandbox.cashfree.com/pg", production: "https://api.cashfree.com/pg" } as const;

@Injectable()
export class CashfreeService implements GatewayProvider {
  constructor(private readonly config: AppConfig) {}

  private get base() {
    return BASE[this.config.env.PAYMENT_MODE as "sandbox" | "production"];
  }

  private headers() {
    const e = this.config.env;
    return { "content-type": "application/json", "x-client-id": e.CASHFREE_CLIENT_ID, "x-client-secret": e.CASHFREE_CLIENT_SECRET, "x-api-version": e.CASHFREE_API_VERSION };
  }

  async createOrder(p: CreateOrderInput): Promise<GatewayOrder> {
    const res = await fetch(`${this.base}/orders`, {
      method: "POST",
      headers: { ...this.headers(), "x-idempotency-key": p.orderId },
      body: JSON.stringify({
        order_id: p.orderId,
        order_amount: Number((p.amountPaise / 100).toFixed(2)),
        order_currency: "INR",
        customer_details: { customer_id: p.customerId, customer_name: p.name, customer_email: p.email, customer_phone: p.mobile },
        order_meta: { return_url: p.returnUrl, notify_url: p.notifyUrl },
        order_expiry_time: p.expiresAt.toISOString(),
        order_note: p.note,
      }),
    });
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok || !body.payment_session_id) throw new Error(`Cashfree order failed (${res.status}): ${body.message ?? "unknown error"}`);
    return { provider: "cashfree", orderId: body.order_id, paymentSessionId: body.payment_session_id, mode: this.config.env.PAYMENT_MODE };
  }

  async fetchOrderPayments(orderId: string): Promise<GatewayPayment[]> {
    const res = await fetch(`${this.base}/orders/${encodeURIComponent(orderId)}/payments`, { headers: this.headers() });
    if (!res.ok) throw new Error(`Cashfree payments lookup failed (${res.status})`);
    const list = (await res.json()) as any[];
    return list.map((p) => ({
      paymentId: String(p.cf_payment_id),
      status: (["SUCCESS", "FAILED", "PENDING", "USER_DROPPED"].includes(p.payment_status) ? p.payment_status : "OTHER") as GatewayPayment["status"],
      amountPaise: Math.round(Number(p.payment_amount) * 100),
      group: p.payment_group,
      upiId: p.payment_method?.upi?.upi_id,
      bankReference: p.bank_reference,
      time: p.payment_time,
      message: p.payment_message,
    }));
  }

  /** signature = base64( HMAC_SHA256( timestamp + rawBody, clientSecret ) ) */
  verifyWebhookSignature(rawBody: string, timestamp: string | undefined, signature: string | undefined): boolean {
    if (!timestamp || !signature) return false;
    const expected = createHmac("sha256", this.config.env.CASHFREE_CLIENT_SECRET).update(timestamp + rawBody).digest("base64");
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  async createRefund(r: RefundInput): Promise<RefundResult> {
    const res = await fetch(`${this.base}/orders/${encodeURIComponent(r.orderId)}/refunds`, {
      method: "POST",
      headers: { ...this.headers(), "x-idempotency-key": r.refundId },
      body: JSON.stringify({ refund_amount: Number((r.amountPaise / 100).toFixed(2)), refund_id: r.refundId, refund_note: r.note }),
    });
    const body: any = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, refundId: body.refund_id ?? r.refundId } : { ok: false, refundId: r.refundId, message: body.message ?? `HTTP ${res.status}` };
  }
}
