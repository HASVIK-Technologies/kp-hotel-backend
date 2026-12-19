import { Injectable } from "@nestjs/common";
import { envSchema, type Env } from "./env.schema";

export const API_PREFIX = "api/v1";

/** Typed access to validated environment variables. Inject this instead of reading `process.env`. */
@Injectable()
export class AppConfig {
  readonly env: Env;

  constructor() {
    // CASHFREE_MODE is the legacy name of PAYMENT_MODE; keep old deployments working.
    this.env = envSchema.parse({ ...process.env, PAYMENT_MODE: process.env.PAYMENT_MODE ?? process.env.CASHFREE_MODE });
    this.assertPaymentConfig();
    if (this.isProd) {
      if (this.env.JWT_SECRET.startsWith("dev-only")) throw new Error("JWT_SECRET must be set in production");
      if (this.env.PAYMENT_MODE === "mock") throw new Error("PAYMENT_MODE=mock is not allowed in production");
    }
  }

  /** Fail at startup (not at the first guest's checkout) when live credentials are missing or mismatched with the mode. */
  private assertPaymentConfig() {
    const e = this.env;
    if (e.PAYMENT_MODE === "mock") return;
    if (e.PAYMENT_PROVIDER === "cashfree") {
      if (!e.CASHFREE_CLIENT_ID || !e.CASHFREE_CLIENT_SECRET) throw new Error("CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET are required unless PAYMENT_MODE=mock");
      return;
    }
    if (!e.RAZORPAY_KEY_ID || !e.RAZORPAY_KEY_SECRET) throw new Error("RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are required unless PAYMENT_MODE=mock");
    const live = e.RAZORPAY_KEY_ID.startsWith("rzp_live_");
    if (e.PAYMENT_MODE === "production" && !live) throw new Error("PAYMENT_MODE=production needs a live Razorpay key (rzp_live_…)");
    if (e.PAYMENT_MODE === "sandbox" && live) throw new Error("PAYMENT_MODE=sandbox must not use a live Razorpay key (rzp_live_…)");
    if (e.PAYMENT_MODE === "production" && !e.RAZORPAY_WEBHOOK_SECRET) throw new Error("RAZORPAY_WEBHOOK_SECRET is required in production");
  }

  get isProd() {
    return this.env.STAGE === "prod";
  }
  get isLocal() {
    return this.env.STAGE === "local";
  }
  /** Base URL of this API including the version prefix, used for links in emails and webhooks. */
  get apiUrl() {
    return `${this.env.API_ORIGIN.replace(/\/$/, "")}/${API_PREFIX}`;
  }
  get webUrl() {
    return this.env.WEB_ORIGIN.replace(/\/$/, "");
  }
}
