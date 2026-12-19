import { Injectable } from "@nestjs/common";
import { iso } from "../../database/mappers";
import { PrismaService } from "../../database/prisma.service";

export type OrderTarget = { kind: "booking"; ref: string } | { kind: "invoice"; id: string };
export interface OrderMapping {
  target: OrderTarget;
  amountPaise: number;
  createdAt: string;
}

/** Maps a gateway order id to what it pays for (a booking or an invoice). */
@Injectable()
export class PaymentOrdersRepository {
  constructor(private readonly db: PrismaService) {}

  async save(orderId: string, target: OrderTarget, amountPaise: number) {
    if (target.kind === "booking") {
      const booking = await this.db.booking.findUniqueOrThrow({ where: { ref: target.ref }, select: { id: true } });
      await this.db.paymentOrder.create({ data: { gatewayOrderId: orderId, targetKind: "BOOKING", bookingId: booking.id, amountPaise } });
    } else {
      const invoice = await this.db.invoice.findUniqueOrThrow({ where: { publicId: target.id }, select: { id: true } });
      await this.db.paymentOrder.create({ data: { gatewayOrderId: orderId, targetKind: "INVOICE", invoiceId: invoice.id, amountPaise } });
    }
  }

  async find(orderId: string): Promise<OrderMapping | undefined> {
    const row = await this.db.paymentOrder.findUnique({
      where: { gatewayOrderId: orderId },
      include: { booking: { select: { ref: true } }, invoice: { select: { publicId: true } } },
    });
    if (!row) return undefined;
    const target: OrderTarget = row.targetKind === "BOOKING" ? { kind: "booking", ref: row.booking!.ref } : { kind: "invoice", id: row.invoice!.publicId };
    return { target, amountPaise: row.amountPaise, createdAt: iso(row.createdAt) };
  }
}
