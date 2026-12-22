import { Injectable } from "@nestjs/common";
import { createHmac, timingSafeEqual } from "node:crypto";
import { AppConfig } from "../../config/app-config.service";
import type { CreateOrderInput, GatewayOrder, GatewayPayment, GatewayProvider, RefundInput, RefundResult } from "./gateway.types";

const BASE = "https://api.razorpay.com/v1";

/** Razorpay payment.status → ours. `refunded` payments were captured first, so they still count as paid (same as Cashfree). */
const STATUS: Record<string, GatewayPayment["status"]> = {
  captured: "SUCCESS",
  refunded: "SUCCESS",
  failed: "FAILED",
  created: "PENDING",
  authorized: "PENDING", // captured below
};

const GROUP: Record<string, string> = { card: "card", upi: "upi", netbanking: "net_banking", wallet: "wallet", emi: "emi", paylater: "paylater" };

/**
 * Razorpay adapter (Orders API + Checkout.js).
 *  1. We create an order server-side (amount is fixed here, never taken from the browser).
 *  2. The browser opens Checkout.js with the order id + public key id. Card/UPI/netbanking details go to Razorpay only.
 *  3. We settle from the order's payments as read from Razorpay (webhook and return-page both do this), never from client data.
 */
@Injectable()
export class RazorpayService implements GatewayProvider {
  constructor(private readonly config: AppConfig) {}

  private get auth() {
    const { RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: secret } = this.config.env;
    return `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`;
  }

  private async call<T = any>(method: "GET" | "POST", path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<{ ok: boolean; status: number; body: T }> {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: { authorization: this.auth, "content-type": "application/json", ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { ok: res.ok, status: res.status, body: (await res.json().catch(() => ({}))) as T };
  }

  private static describe(b: any, status: number) {
    return b?.error?.description ?? `HTTP ${status}`;
  }

  async createOrder(p: CreateOrderInput): Promise<GatewayOrder> {
    const r = await this.call("POST", "/orders", {
      amount: p.amountPaise, // already integer paise
      currency: "INR",
      receipt: p.orderId.slice(0, 40), // Razorpay limit
      notes: { reference: p.orderId, customer: p.customerId, ...(p.note ? { note: p.note.slice(0, 250) } : {}) },
    });
    if (!r.ok || !r.body.id) throw new Error(`Razorpay order failed (${r.status}): ${RazorpayService.describe(r.body, r.status)}`);
    return {
      provider: "razorpay",
      orderId: r.body.id,
      paymentSessionId: r.body.id,
      mode: this.config.env.PAYMENT_MODE,
      keyId: this.config.env.RAZORPAY_KEY_ID,
    };
  }

  async fetchOrderPayments(orderId: string): Promise<GatewayPayment[]> {
    const r = await this.call<{ items?: any[] }>("GET", `/orders/${encodeURIComponent(orderId)}/payments`);
    if (!r.ok) throw new Error(`Razorpay payments lookup failed (${r.status}): ${RazorpayService.describe(r.body, r.status)}`);

    const out: GatewayPayment[] = [];
    for (const p of r.body.items ?? []) {
      let status = STATUS[p.status] ?? "OTHER";
      // Safety net for accounts not on automatic capture: an authorized payment is auto-refunded by Razorpay after 5 days if not captured.
      if (p.status === "authorized") {
        const cap = await this.call("POST", `/payments/${encodeURIComponent(p.id)}/capture`, { amount: p.amount, currency: p.currency ?? "INR" });
        if (cap.ok) status = "SUCCESS";
      }
      out.push({
        paymentId: p.id,
        status,
        amountPaise: Number(p.amount),
        group: GROUP[p.method] ?? p.method,
        upiId: p.vpa || undefined,
        bankReference: p.acquirer_data?.rrn ?? p.acquirer_data?.upi_transaction_id ?? p.acquirer_data?.bank_transaction_id ?? undefined,
        time: p.created_at ? new Date(p.created_at * 1000).toISOString() : undefined,
        message: p.error_description || undefined,
      });
    }
    return out;
  }

  /** Webhook: signature = hex( HMAC_SHA256( rawBody, webhookSecret ) ), sent as `x-razorpay-signature`. */
  verifyWebhookSignature(rawBody: string, signature: string | undefined): boolean {
    return RazorpayService.verifySignature(rawBody, signature, this.config.env.RAZORPAY_WEBHOOK_SECRET);
  }

  /** Checkout handler result: signature = hex( HMAC_SHA256( `${orderId}|${paymentId}`, keySecret ) ). */
  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string | undefined): boolean {
    return RazorpayService.verifySignature(`${orderId}|${paymentId}`, signature, this.config.env.RAZORPAY_KEY_SECRET);
  }

  static verifySignature(payload: string, signature: string | undefined, secret: string): boolean {
    if (!signature || !secret) return false;
    const expected = Buffer.from(createHmac("sha256", secret).update(payload).digest("hex"));
    const given = Buffer.from(signature);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  /** Refunds go against the payment (not the order). `receipt` makes retries traceable; Razorpay de-dupes on the idempotency header. */
  async createRefund(r: RefundInput): Promise<RefundResult> {
    const res = await this.call<any>(
      "POST",
      `/payments/${encodeURIComponent(r.paymentId)}/refund`,
      { amount: r.amountPaise, speed: "normal", receipt: r.refundId.slice(0, 40), notes: { reason: r.note.slice(0, 250) } },
      { "X-Refund-Idempotency": r.refundId },
    );
    return res.ok ? { ok: true, refundId: res.body.id ?? r.refundId } : { ok: false, refundId: r.refundId, message: RazorpayService.describe(res.body, res.status) };
  }
}
