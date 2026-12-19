import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AppConfig } from "../../config/app-config.service";
import { AppException } from "../../common/errors/app.exception";
import { TokensService } from "../auth/tokens.service";
import { CashfreeService } from "../gateway/cashfree.service";
import { PaymentGateway } from "../gateway/payment-gateway.service";
import { RazorpayService } from "../gateway/razorpay.service";
import { MockCompleteDto } from "./dto/payment.dto";
import { SettlementService } from "./settlement.service";

@ApiTags("Payments (public)")
@Controller("payments")
export class PaymentsController {
  constructor(
    private readonly config: AppConfig,
    private readonly settlement: SettlementService,
    private readonly gateway: PaymentGateway,
    private readonly cashfree: CashfreeService,
    private readonly razorpay: RazorpayService,
    private readonly tokens: TokensService,
  ) {}

  @Get("verify")
  @ApiOperation({ summary: "Called by the payment-return page. Re-reads the order from the gateway and settles it (idempotent)." })
  async verify(@Query("order_id") orderId?: string) {
    if (!orderId) throw new AppException("order_id is required");
    const r = await this.settlement.settleOrder(orderId);
    const accessToken = r.bookingRef ? await this.tokens.signLink("booking", r.bookingRef, 60) : undefined;
    return { ...r, accessToken };
  }

  @Post("cashfree/webhook")
  @HttpCode(200)
  @ApiOperation({ summary: "Cashfree webhook. Signature (HMAC-SHA256) is verified; the order is then re-checked with the gateway." })
  async webhook(@Req() req: Request & { rawBody?: Buffer }, @Headers("x-webhook-timestamp") ts?: string, @Headers("x-webhook-signature") sig?: string) {
    const raw = req.rawBody ? req.rawBody.toString("utf8") : JSON.stringify(req.body ?? {});
    const ok = this.config.env.PAYMENT_MODE === "mock" || this.cashfree.verifyWebhookSignature(raw, ts, sig);
    if (!ok) throw new AppException("Invalid signature", 401, "BAD_SIGNATURE");
    const orderId: string | undefined = (req.body as any)?.data?.order?.order_id;
    if (orderId) await this.settlement.settleOrder(orderId); // re-verified against the gateway, idempotent
    return { ok: true };
  }

  @Post("razorpay/webhook")
  @HttpCode(200)
  @ApiOperation({
    summary: "Razorpay webhook (payment.captured, payment.failed, order.paid). x-razorpay-signature (HMAC-SHA256 of the raw body) is verified; the order is then re-read from Razorpay and settled idempotently.",
  })
  async razorpayWebhook(@Req() req: Request & { rawBody?: Buffer }, @Headers("x-razorpay-signature") sig?: string) {
    const raw = req.rawBody ? req.rawBody.toString("utf8") : JSON.stringify(req.body ?? {});
    const ok = this.config.env.PAYMENT_MODE === "mock" || this.razorpay.verifyWebhookSignature(raw, sig);
    if (!ok) throw new AppException("Invalid signature", 401, "BAD_SIGNATURE");
    const p = (req.body as any)?.payload;
    const orderId: string | undefined = p?.payment?.entity?.order_id ?? p?.order?.entity?.id;
    // Not ours (or a refund event with no order): acknowledge so Razorpay doesn't retry. Real failures throw → 500 → Razorpay retries.
    if (orderId) await this.settlement.settleOrder(orderId);
    return { ok: true };
  }

  @Post("mock/:orderId/complete")
  @HttpCode(200)
  @ApiOperation({ summary: "Local/dev only (PAYMENT_MODE=mock): simulate completing a payment." })
  async mockComplete(@Param("orderId") orderId: string, @Body() body: MockCompleteDto) {
    if (this.config.env.PAYMENT_MODE !== "mock") throw new AppException("Not found", 404, "NOT_FOUND");
    await this.gateway.mockComplete(orderId, body.outcome, body.method);
    return { ok: true };
  }

}
