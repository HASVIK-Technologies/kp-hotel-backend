export type PaymentMode = "mock" | "sandbox" | "production";
export type PaymentProvider = "razorpay" | "cashfree";

/** What the browser needs to open the provider's checkout. */
export interface GatewayOrder {
  provider: PaymentProvider;
  /** The gateway's own order id. This is the key used for webhooks, verification and refunds. */
  orderId: string;
  /** Cashfree: payment_session_id. Razorpay: the Razorpay order id (same as orderId). */
  paymentSessionId: string;
  mode: PaymentMode;
  /** Razorpay only: the *public* key id for Checkout.js. */
  keyId?: string;
}

export interface GatewayPayment {
  /** Gateway payment id (Razorpay `pay_…`, Cashfree numeric). Unique in our ledger. */
  paymentId: string;
  status: "SUCCESS" | "FAILED" | "PENDING" | "USER_DROPPED" | "OTHER";
  amountPaise: number;
  group?: string;
  upiId?: string;
  bankReference?: string;
  time?: string;
  message?: string;
}

export interface CreateOrderInput {
  /** Our own reference. Cashfree uses it as the order id; Razorpay stores it as the order `receipt`. */
  orderId: string;
  amountPaise: number;
  customerId: string;
  name: string;
  email: string;
  mobile: string;
  returnUrl: string;
  notifyUrl: string;
  expiresAt: Date;
  note?: string;
}

export interface RefundInput {
  orderId: string;
  paymentId: string;
  amountPaise: number;
  refundId: string;
  note: string;
}
export interface RefundResult {
  ok: boolean;
  refundId: string;
  message?: string;
}

/** Implemented by each real provider. Mock mode is handled once, in PaymentGateway. */
export interface GatewayProvider {
  createOrder(p: CreateOrderInput): Promise<GatewayOrder>;
  /** Source of truth for settlement: always re-read from the gateway, never trust client/webhook amounts. */
  fetchOrderPayments(orderId: string): Promise<GatewayPayment[]>;
  createRefund(r: RefundInput): Promise<RefundResult>;
}
