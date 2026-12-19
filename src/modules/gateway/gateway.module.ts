import { Module } from "@nestjs/common";
import { CashfreeService } from "./cashfree.service";
import { MockGatewayRepository } from "./mock-gateway.repository";
import { PaymentGateway } from "./payment-gateway.service";
import { PaymentOrdersRepository } from "./payment-orders.repository";
import { RazorpayService } from "./razorpay.service";

@Module({
  providers: [PaymentGateway, RazorpayService, CashfreeService, PaymentOrdersRepository, MockGatewayRepository],
  exports: [PaymentGateway, RazorpayService, CashfreeService, PaymentOrdersRepository],
})
export class GatewayModule {}
