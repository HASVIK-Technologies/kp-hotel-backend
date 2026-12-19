import { Module } from "@nestjs/common";
import { CashfreeService } from "./cashfree.service";
import { MockGatewayRepository } from "./mock-gateway.repository";
import { PaymentOrdersRepository } from "./payment-orders.repository";

@Module({
  providers: [CashfreeService, PaymentOrdersRepository, MockGatewayRepository],
  exports: [CashfreeService, PaymentOrdersRepository],
})
export class GatewayModule {}
