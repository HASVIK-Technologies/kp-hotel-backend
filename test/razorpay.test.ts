import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RazorpayService } from "../src/modules/gateway/razorpay.service";
import type { AppConfig } from "../src/config/app-config.service";

const env = { PAYMENT_MODE: "sandbox", RAZORPAY_KEY_ID: "rzp_test_abc", RAZORPAY_KEY_SECRET: "key_secret", RAZORPAY_WEBHOOK_SECRET: "wh_secret" };
const rzp = new RazorpayService({ env } as unknown as AppConfig);

type Call = { url: string; init: RequestInit };
function stubFetch(...responses: Array<{ status?: number; body: unknown }>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const r = responses.shift() ?? { body: {} };
      const status = r.status ?? 200;
      return { ok: status < 400, status, json: async () => r.body } as Response;
    }),
  );
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

const order = { orderId: "KP-ABC123-1-deadbeef", amountPaise: 588000, customerId: "g_1", name: "A", email: "a@b.c", mobile: "9876543210", returnUrl: "", notifyUrl: "", expiresAt: new Date(), note: "Booking KP-ABC123" };

describe("Razorpay adapter", () => {
  it("creates an order in integer paise with basic auth and our reference as the receipt", async () => {
    const calls = stubFetch({ body: { id: "order_Nx1" } });
    const o = await rzp.createOrder(order);
    expect(o).toMatchObject({ provider: "razorpay", orderId: "order_Nx1", paymentSessionId: "order_Nx1", keyId: "rzp_test_abc", mode: "sandbox" });
    expect(calls[0].url).toBe("https://api.razorpay.com/v1/orders");
    expect((calls[0].init.headers as any).authorization).toBe(`Basic ${Buffer.from("rzp_test_abc:key_secret").toString("base64")}`);
    const body = JSON.parse(calls[0].init.body as string);
    expect(body).toMatchObject({ amount: 588000, currency: "INR", receipt: order.orderId });
    expect(JSON.stringify(body)).not.toContain("key_secret");
  });

  it("truncates the receipt to Razorpay's 40 characters and surfaces API errors", async () => {
    const calls = stubFetch({ body: { id: "order_1" } }, { status: 400, body: { error: { description: "Amount exceeds maximum" } } });
    await rzp.createOrder({ ...order, orderId: "x".repeat(60) });
    expect(JSON.parse(calls[0].init.body as string).receipt).toHaveLength(40);
    await expect(rzp.createOrder(order)).rejects.toThrow("Amount exceeds maximum");
  });

  it("maps payments: captured → SUCCESS, failed → FAILED, created → PENDING, with UPI details", async () => {
    stubFetch({
      body: {
        items: [
          { id: "pay_1", status: "captured", amount: 588000, method: "upi", vpa: "guest@okbank", acquirer_data: { rrn: "123456789012" }, created_at: 1_766_000_000 },
          { id: "pay_2", status: "failed", amount: 588000, method: "card", error_description: "Card declined", created_at: 1_765_999_000 },
          { id: "pay_3", status: "created", amount: 588000, method: "netbanking", created_at: 1_766_000_100 },
        ],
      },
    });
    const [a, b, c] = await rzp.fetchOrderPayments("order_1");
    expect(a).toMatchObject({ paymentId: "pay_1", status: "SUCCESS", amountPaise: 588000, group: "upi", upiId: "guest@okbank", bankReference: "123456789012" });
    expect(a.time).toBe(new Date(1_766_000_000 * 1000).toISOString());
    expect(b).toMatchObject({ status: "FAILED", group: "card", message: "Card declined" });
    expect(c).toMatchObject({ status: "PENDING", group: "net_banking" });
  });

  it("captures an authorized payment (accounts without auto-capture) and treats it as paid", async () => {
    const calls = stubFetch({ body: { items: [{ id: "pay_9", status: "authorized", amount: 1000, currency: "INR", method: "card" }] } }, { body: { id: "pay_9", status: "captured" } });
    const [p] = await rzp.fetchOrderPayments("order_1");
    expect(p.status).toBe("SUCCESS");
    expect(calls[1].url).toBe("https://api.razorpay.com/v1/payments/pay_9/capture");
    expect(JSON.parse(calls[1].init.body as string)).toEqual({ amount: 1000, currency: "INR" });
  });

  it("keeps an authorized payment PENDING if capture fails", async () => {
    stubFetch({ body: { items: [{ id: "pay_9", status: "authorized", amount: 1000, method: "card" }] } }, { status: 400, body: {} });
    expect((await rzp.fetchOrderPayments("o"))[0].status).toBe("PENDING");
  });

  it("refunds against the payment id with an idempotency header", async () => {
    const calls = stubFetch({ body: { id: "rfnd_1" } }, { status: 400, body: { error: { description: "Payment not captured" } } });
    expect(await rzp.createRefund({ orderId: "order_1", paymentId: "pay_1", amountPaise: 5000, refundId: "RF-1", note: "Cancellation" })).toEqual({ ok: true, refundId: "rfnd_1" });
    expect(calls[0].url).toBe("https://api.razorpay.com/v1/payments/pay_1/refund");
    expect((calls[0].init.headers as any)["X-Refund-Idempotency"]).toBe("RF-1");
    expect(JSON.parse(calls[0].init.body as string)).toMatchObject({ amount: 5000, speed: "normal" });
    expect(await rzp.createRefund({ orderId: "o", paymentId: "pay_2", amountPaise: 1, refundId: "RF-2", note: "x" })).toMatchObject({ ok: false, message: "Payment not captured" });
  });

  it("verifies webhook signatures (hex HMAC of the raw body with the webhook secret)", () => {
    const raw = '{"event":"payment.captured","payload":{"payment":{"entity":{"order_id":"order_1"}}}}';
    const good = createHmac("sha256", "wh_secret").update(raw).digest("hex");
    expect(rzp.verifyWebhookSignature(raw, good)).toBe(true);
    expect(rzp.verifyWebhookSignature(raw + " ", good)).toBe(false);
    expect(rzp.verifyWebhookSignature(raw, createHmac("sha256", "key_secret").update(raw).digest("hex"))).toBe(false); // key secret ≠ webhook secret
    expect(rzp.verifyWebhookSignature(raw, undefined)).toBe(false);
    expect(rzp.verifyWebhookSignature(raw, "short")).toBe(false);
  });

  it("verifies the Checkout handler signature (orderId|paymentId with the key secret)", () => {
    const sig = createHmac("sha256", "key_secret").update("order_1|pay_1").digest("hex");
    expect(rzp.verifyCheckoutSignature("order_1", "pay_1", sig)).toBe(true);
    expect(rzp.verifyCheckoutSignature("order_1", "pay_2", sig)).toBe(false);
  });
});
