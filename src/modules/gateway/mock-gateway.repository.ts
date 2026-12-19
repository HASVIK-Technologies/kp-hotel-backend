import { Injectable } from "@nestjs/common";
import { iso, undef } from "../../database/mappers";
import { PrismaService } from "../../database/prisma.service";

export interface MockPaymentRecord {
  cfPaymentId: string;
  status: "SUCCESS" | "FAILED" | "PENDING" | "USER_DROPPED" | "OTHER";
  amountPaise: number;
  group: string;
  upiId?: string;
  bankReference?: string;
  time: string;
  message?: string;
}

/** Simulator state for CASHFREE_MODE=mock (development and tests only). */
@Injectable()
export class MockGatewayRepository {
  constructor(private readonly db: PrismaService) {}

  async saveOrder(orderId: string, amountPaise: number) {
    await this.db.mockGatewayOrder.upsert({ where: { gatewayOrderId: orderId }, create: { gatewayOrderId: orderId, amountPaise }, update: { amountPaise } });
  }

  async findOrderAmount(orderId: string): Promise<number | undefined> {
    return (await this.db.mockGatewayOrder.findUnique({ where: { gatewayOrderId: orderId }, select: { amountPaise: true } }))?.amountPaise;
  }

  async addPayment(orderId: string, p: MockPaymentRecord) {
    await this.db.mockGatewayPayment.create({
      data: {
        order: { connect: { gatewayOrderId: orderId } },
        gatewayPaymentId: p.cfPaymentId,
        status: p.status,
        amountPaise: p.amountPaise,
        paymentGroup: p.group,
        upiId: p.upiId ?? null,
        bankReference: p.bankReference ?? null,
        paidAt: new Date(p.time),
        message: p.message ?? null,
      },
    });
  }

  async listPayments(orderId: string): Promise<MockPaymentRecord[]> {
    const rows = await this.db.mockGatewayPayment.findMany({ where: { order: { gatewayOrderId: orderId } }, orderBy: { paidAt: "asc" } });
    return rows.map((r) => ({
      cfPaymentId: r.gatewayPaymentId,
      status: r.status,
      amountPaise: r.amountPaise,
      group: r.paymentGroup,
      upiId: undef(r.upiId),
      bankReference: undef(r.bankReference),
      time: iso(r.paidAt),
      message: undef(r.message),
    }));
  }
}
