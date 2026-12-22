import { Injectable } from "@nestjs/common";
import { AppConfig } from "../../config/app-config.service";
import { CashfreeService } from "./cashfree.service";
import type { CreateOrderInput, GatewayOrder, GatewayPayment, GatewayProvider, PaymentProvider, RefundInput, RefundResult } from "./gateway.types";
import { MockGatewayRepository } from "./mock-gateway.repository";
import { RazorpayService } from "./razorpay.service";

/**
 * The one gateway the rest of the app talks to. Picks the provider from PAYMENT_PROVIDER and short-circuits to the
 * in-database simulator when PAYMENT_MODE=mock (development and tests only).
 */
@Injectable()
export class PaymentGateway implements GatewayProvider {
  constructor(
    private readonly config: AppConfig,
    private readonly razorpay: RazorpayService,
    private readonly cashfree: CashfreeService,
    private readonly mock: MockGatewayRepository,
  ) {}

  get mode() {
    return this.config.env.PAYMENT_MODE;
  }
  get provider(): PaymentProvider {
    return this.config.env.PAYMENT_PROVIDER;
  }
  private get impl(): GatewayProvider {
    return this.provider === "razorpay" ? this.razorpay : this.cashfree;
  }

  /** What the browser needs to open the gateway's checkout (no secrets: Razorpay's key id and Cashfree's session id are public by design). */
  toSession(order: GatewayOrder, amountPaise: number, prefill: { name: string; email: string; contact: string }, description: string) {
    return {
      orderId: order.orderId,
      paymentSessionId: order.paymentSessionId,
      mode: order.mode,
      provider: order.provider,
      keyId: order.keyId,
      amountPaise,
      prefill,
      description,
    };
  }

  async createOrder(p: CreateOrderInput): Promise<GatewayOrder> {
    if (this.mode === "mock") {
      await this.mock.saveOrder(p.orderId, p.amountPaise);
      return { provider: this.provider, orderId: p.orderId, paymentSessionId: `mock_session_${p.orderId}`, mode: "mock" };
    }
    return this.impl.createOrder(p);
  }

  async fetchOrderPayments(orderId: string): Promise<GatewayPayment[]> {
    if (this.mode === "mock") return this.mock.listPayments(orderId);
    return this.impl.fetchOrderPayments(orderId);
  }

  async createRefund(r: RefundInput): Promise<RefundResult> {
    if (this.mode === "mock") return { ok: true, refundId: r.refundId };
    return this.impl.createRefund(r);
  }

  /** Mock mode only: simulate the customer finishing a payment on the simulated checkout page. */
  async mockComplete(orderId: string, outcome: "SUCCESS" | "FAILED", method: "upi" | "card" | "net_banking") {
    if (this.mode !== "mock") throw new Error("Mock gateway is disabled");
    const amountPaise = await this.mock.findOrderAmount(orderId);
    if (amountPaise === undefined) throw new Error("Unknown order");
    const n = Date.now();
    await this.mock.addPayment(orderId, {
      paymentId: `mock_${n}`,
      status: outcome,
      amountPaise,
      group: method === "card" ? "credit_card" : method,
      upiId: method === "upi" ? "guest@okbank" : undefined,
      bankReference: `MOCKREF${n}`,
      time: new Date().toISOString(),
      message: outcome === "SUCCESS" ? "Simulated success" : "Simulated failure",
    });
  }
}
