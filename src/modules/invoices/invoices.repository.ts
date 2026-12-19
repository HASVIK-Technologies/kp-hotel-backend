import { Injectable } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma";
import { OptimisticLockError, isUniqueViolation } from "../../database/db-errors";
import { iso, isoOrUndefined, num, toDateOrNull, undef, ymd, ymdOrUndefined } from "../../database/mappers";
import { PrismaService } from "../../database/prisma.service";
import type { Invoice, Ledger, Payment } from "./invoice.types";

const invoiceInclude = {
  items: { orderBy: { position: "asc" as const } },
  customer: { select: { publicId: true } },
  booking: { select: { ref: true } },
  original: { select: { publicId: true } },
} satisfies Prisma.InvoiceInclude;

type InvoiceRow = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>;
type LedgerRow = Prisma.InvoiceLedgerGetPayload<{ include: { invoice: { select: { publicId: true } } } }>;
type PaymentRow = Prisma.PaymentGetPayload<{ include: { invoice: { select: { publicId: true } } } }>;
type RefundRow = Prisma.RefundGetPayload<{ include: { invoice: { select: { publicId: true } } } }>;

const withInvoiceId = { invoice: { select: { publicId: true } } } as const;

const toInvoice = (i: InvoiceRow): Invoice => {
  const hasBank = i.sellerBankName || i.sellerBankAcct || i.sellerBankIfsc || i.sellerUpiId;
  return {
    id: i.publicId,
    number: i.number,
    docType: i.docType,
    issuedAt: iso(i.issuedAt),
    dueDate: ymd(i.dueDate),
    party: {
      type: i.partyType,
      name: i.partyName,
      email: i.partyEmail,
      mobile: undef(i.partyMobile),
      company: undef(i.partyCompany),
      gstin: undef(i.partyGstin),
      stateCode: undef(i.partyStateCode),
      address: undef(i.partyAddress),
      customerId: i.customer?.publicId,
    },
    lines: i.items.map((l) => ({
      description: l.description,
      ruleCode: l.ruleCode,
      service: l.service,
      sac: l.sac,
      qty: num(l.quantity),
      unitPricePaise: l.unitPricePaise,
      grossPaise: l.grossPaise,
      discountPaise: l.discountPaise,
      taxablePaise: l.taxablePaise,
      gstRate: num(l.gstRate),
      cgstPaise: l.cgstPaise,
      sgstPaise: l.sgstPaise,
      igstPaise: l.igstPaise,
      totalPaise: l.totalPaise,
    })),
    totals: {
      grossPaise: i.grossPaise,
      discountPaise: i.discountPaise,
      taxablePaise: i.taxablePaise,
      cgstPaise: i.cgstPaise,
      sgstPaise: i.sgstPaise,
      igstPaise: i.igstPaise,
      taxPaise: i.taxPaise,
      roundOffPaise: i.roundOffPaise,
      grandTotalPaise: i.grandTotalPaise,
    },
    discountNote: undef(i.discountNote),
    placeOfSupply: i.placeOfSupply,
    bookingRef: i.booking?.ref,
    relatesToInvoiceId: i.original?.publicId,
    reason: undef(i.reason),
    notes: undef(i.notes),
    seller: {
      name: i.sellerName,
      gstin: i.sellerGstin,
      address: i.sellerAddress,
      stateCode: i.sellerStateCode,
      phone: i.sellerPhone,
      email: i.sellerEmail,
      bank: hasBank ? { name: undef(i.sellerBankName), account: undef(i.sellerBankAcct), ifsc: undef(i.sellerBankIfsc), upiId: undef(i.sellerUpiId) } : undefined,
    },
    ruleSnapshot: i.taxRuleSnapshot as unknown as Invoice["ruleSnapshot"],
    pdfKey: i.pdfKey,
    pdfSha256: i.pdfSha256,
    createdBy: i.createdBy,
  };
};

const toLedger = (l: LedgerRow): Ledger & { lastReminderAt?: string } => ({
  invoiceId: l.invoice.publicId,
  paidPaise: l.paidPaise,
  balancePaise: l.balancePaise,
  status: l.status,
  pendingChequePaise: l.pendingChequePaise,
  refundDuePaise: l.refundDuePaise,
  version: l.version,
  updatedAt: iso(l.updatedAt),
  lastReminderAt: isoOrUndefined(l.lastReminderAt),
});

const toPayment = (p: PaymentRow): Payment => ({
  id: p.publicId,
  receiptNumber: undef(p.receiptNumber),
  invoiceId: p.invoice.publicId,
  kind: "PAYMENT",
  amountPaise: p.amountPaise,
  method: p.method,
  status: p.status,
  paidAt: iso(p.paidAt),
  recordedBy: p.recordedBy,
  upiTransactionId: undef(p.upiTransactionId),
  upiVpa: undef(p.upiVpa),
  bankReference: undef(p.bankReference),
  cardLast4: undef(p.cardLast4),
  chequeNumber: undef(p.chequeNumber),
  chequeBank: undef(p.chequeBank),
  chequeDate: ymdOrUndefined(p.chequeDate),
  cashfreeOrderId: undef(p.cashfreeOrderId),
  cashfreePaymentId: undef(p.cashfreePaymentId),
  note: undef(p.note),
  resolvedAt: isoOrUndefined(p.resolvedAt),
  resolvedBy: undef(p.resolvedBy),
});

/** Refunds live in their own table; the API still presents them as payments with kind REFUND. */
const refundToPayment = (r: RefundRow): Payment => ({
  id: r.publicId,
  invoiceId: r.invoice.publicId,
  kind: "REFUND",
  amountPaise: r.amountPaise,
  method: r.method,
  status: r.status,
  paidAt: iso(r.refundedAt),
  recordedBy: r.recordedBy,
  upiTransactionId: undef(r.upiTransactionId),
  upiVpa: undef(r.upiVpa),
  bankReference: undef(r.bankReference),
  cardLast4: undef(r.cardLast4),
  cashfreeOrderId: undef(r.cashfreeOrderId),
  cashfreePaymentId: undef(r.cashfreeRefundId),
  note: undef(r.note),
});

const byPaidAt = (dir: 1 | -1) => (a: Payment, b: Payment) => (a.paidAt < b.paidAt ? -1 : a.paidAt > b.paidAt ? 1 : 0) * dir;

/**
 * Persistence for invoices, ledgers, payments and refunds. Invoices are immutable (database trigger): they are
 * written once, together with their line items and ledger, in a single transaction. Ledger changes use a
 * `version` check (optimistic concurrency) in the same transaction as the payment row.
 */
@Injectable()
export class InvoicesRepository {
  constructor(private readonly db: PrismaService) {}

  async findInvoice(id: string): Promise<Invoice | undefined> {
    const row = await this.db.invoice.findUnique({ where: { publicId: id }, include: invoiceInclude });
    return row ? toInvoice(row) : undefined;
  }

  async findLedger(id: string): Promise<(Ledger & { lastReminderAt?: string }) | undefined> {
    const row = await this.db.invoiceLedger.findFirst({ where: { invoice: { publicId: id } }, include: withInvoiceId });
    return row ? toLedger(row) : undefined;
  }

  /** Payments and refunds of one invoice, oldest first. */
  async findPayments(invoiceId: string): Promise<Payment[]> {
    const [payments, refunds] = await Promise.all([
      this.db.payment.findMany({ where: { invoice: { publicId: invoiceId } }, include: withInvoiceId }),
      this.db.refund.findMany({ where: { invoice: { publicId: invoiceId } }, include: withInvoiceId }),
    ]);
    return [...payments.map(toPayment), ...refunds.map(refundToPayment)].sort(byPaidAt(1));
  }

  async findPayment(invoiceId: string, paymentId: string): Promise<Payment | undefined> {
    const row = await this.db.payment.findFirst({ where: { publicId: paymentId, invoice: { publicId: invoiceId } }, include: withInvoiceId });
    return row ? toPayment(row) : undefined;
  }

  async listInvoices(limit: number): Promise<Invoice[]> {
    return (await this.db.invoice.findMany({ orderBy: { issuedAt: "desc" }, take: limit, include: invoiceInclude })).map(toInvoice);
  }

  /** Invoices with their ledgers in one query (admin list, reminders). */
  async listInvoicesWithLedgers(limit: number): Promise<{ invoice: Invoice; ledger: Ledger & { lastReminderAt?: string } }[]> {
    const rows = await this.db.invoice.findMany({
      orderBy: { issuedAt: "desc" },
      take: limit,
      include: { ...invoiceInclude, ledger: { include: withInvoiceId } },
    });
    return rows.flatMap((r) => (r.ledger ? [{ invoice: toInvoice(r), ledger: toLedger(r.ledger as unknown as LedgerRow) }] : []));
  }

  /** Newest first across payments and refunds. */
  async listPayments(limit: number): Promise<Payment[]> {
    const [payments, refunds] = await Promise.all([
      this.db.payment.findMany({ orderBy: { paidAt: "desc" }, take: limit, include: withInvoiceId }),
      this.db.refund.findMany({ orderBy: { refundedAt: "desc" }, take: limit, include: withInvoiceId }),
    ]);
    return [...payments.map(toPayment), ...refunds.map(refundToPayment)].sort(byPaidAt(-1)).slice(0, limit);
  }

  nextNumber(series: string) {
    return this.db.nextCounter(series);
  }

  /** Invoice + line items + ledger are written atomically. A duplicate invoice number fails on the unique constraint. */
  async insertInvoice(invoice: Invoice, ledger: Ledger) {
    const [customer, booking, original] = await Promise.all([
      invoice.party.customerId ? this.db.customer.findUnique({ where: { publicId: invoice.party.customerId }, select: { id: true } }) : null,
      invoice.bookingRef ? this.db.booking.findUnique({ where: { ref: invoice.bookingRef }, select: { id: true } }) : null,
      invoice.relatesToInvoiceId ? this.db.invoice.findUnique({ where: { publicId: invoice.relatesToInvoiceId }, select: { id: true } }) : null,
    ]);
    const s = invoice.seller;
    const t = invoice.totals;
    await this.db.invoice.create({
      data: {
        publicId: invoice.id,
        number: invoice.number,
        docType: invoice.docType,
        issuedAt: new Date(invoice.issuedAt),
        dueDate: new Date(invoice.dueDate),
        customerId: customer?.id ?? null,
        bookingId: booking?.id ?? null,
        relatesToInvoiceId: original?.id ?? null,
        reason: invoice.reason ?? null,
        notes: invoice.notes ?? null,
        discountNote: invoice.discountNote ?? null,
        placeOfSupply: invoice.placeOfSupply,
        partyType: invoice.party.type,
        partyName: invoice.party.name,
        partyEmail: invoice.party.email,
        partyMobile: invoice.party.mobile ?? null,
        partyCompany: invoice.party.company ?? null,
        partyGstin: invoice.party.gstin ?? null,
        partyStateCode: invoice.party.stateCode ?? null,
        partyAddress: invoice.party.address ?? null,
        sellerName: s.name,
        sellerGstin: s.gstin,
        sellerAddress: s.address,
        sellerStateCode: s.stateCode,
        sellerPhone: s.phone,
        sellerEmail: s.email,
        sellerBankName: s.bank?.name ?? null,
        sellerBankAcct: s.bank?.account ?? null,
        sellerBankIfsc: s.bank?.ifsc ?? null,
        sellerUpiId: s.bank?.upiId ?? null,
        grossPaise: t.grossPaise,
        discountPaise: t.discountPaise,
        taxablePaise: t.taxablePaise,
        cgstPaise: t.cgstPaise,
        sgstPaise: t.sgstPaise,
        igstPaise: t.igstPaise,
        taxPaise: t.taxPaise,
        roundOffPaise: t.roundOffPaise,
        grandTotalPaise: t.grandTotalPaise,
        taxRuleSnapshot: invoice.ruleSnapshot as unknown as Prisma.InputJsonValue,
        pdfKey: invoice.pdfKey,
        pdfSha256: invoice.pdfSha256,
        createdBy: invoice.createdBy,
        items: {
          create: invoice.lines.map((l, position) => ({
            position,
            description: l.description,
            ruleCode: l.ruleCode,
            service: l.service,
            sac: l.sac,
            quantity: l.qty,
            unitPricePaise: l.unitPricePaise,
            grossPaise: l.grossPaise,
            discountPaise: l.discountPaise,
            taxablePaise: l.taxablePaise,
            gstRate: l.gstRate,
            cgstPaise: l.cgstPaise,
            sgstPaise: l.sgstPaise,
            igstPaise: l.igstPaise,
            totalPaise: l.totalPaise,
          })),
        },
        ledger: {
          create: {
            paidPaise: ledger.paidPaise,
            balancePaise: ledger.balancePaise,
            status: ledger.status,
            pendingChequePaise: ledger.pendingChequePaise,
            refundDuePaise: ledger.refundDuePaise,
            version: ledger.version,
            updatedAt: new Date(ledger.updatedAt),
          },
        },
      },
    });
  }

  /** Optimistic-concurrency ledger update + payment/refund append. Throws {@link OptimisticLockError} if the ledger changed. */
  async commitPayment(expectedVersion: number, next: Ledger, payment: Payment) {
    try {
      await this.db.$transaction(async (tx) => {
        const invoice = await tx.invoice.findUniqueOrThrow({ where: { publicId: payment.invoiceId }, select: { id: true } });
        const updated = await tx.invoiceLedger.updateMany({
          where: { invoiceId: invoice.id, version: expectedVersion },
          data: {
            paidPaise: next.paidPaise,
            balancePaise: next.balancePaise,
            status: next.status,
            pendingChequePaise: next.pendingChequePaise,
            refundDuePaise: next.refundDuePaise,
            version: next.version,
            updatedAt: new Date(next.updatedAt),
          },
        });
        if (updated.count !== 1) throw new OptimisticLockError();

        if (payment.kind === "REFUND") {
          await tx.refund.create({
            data: {
              publicId: payment.id,
              invoiceId: invoice.id,
              method: payment.method,
              status: payment.status,
              amountPaise: payment.amountPaise,
              refundedAt: new Date(payment.paidAt),
              recordedBy: payment.recordedBy,
              upiTransactionId: payment.upiTransactionId ?? null,
              upiVpa: payment.upiVpa ?? null,
              bankReference: payment.bankReference ?? null,
              cardLast4: payment.cardLast4 ?? null,
              cashfreeOrderId: payment.cashfreeOrderId ?? null,
              cashfreeRefundId: payment.cashfreePaymentId ?? null,
              note: payment.note ?? null,
            },
          });
        } else {
          await tx.payment.create({
            data: {
              publicId: payment.id,
              receiptNumber: payment.receiptNumber ?? null,
              invoiceId: invoice.id,
              method: payment.method,
              status: payment.status,
              amountPaise: payment.amountPaise,
              paidAt: new Date(payment.paidAt),
              recordedBy: payment.recordedBy,
              upiTransactionId: payment.upiTransactionId ?? null,
              upiVpa: payment.upiVpa ?? null,
              bankReference: payment.bankReference ?? null,
              cardLast4: payment.cardLast4 ?? null,
              chequeNumber: payment.chequeNumber ?? null,
              chequeBank: payment.chequeBank ?? null,
              chequeDate: toDateOrNull(payment.chequeDate),
              cashfreeOrderId: payment.cashfreeOrderId ?? null,
              cashfreePaymentId: payment.cashfreePaymentId ?? null,
              note: payment.note ?? null,
            },
          });
        }
      });
    } catch (e) {
      // A gateway payment replayed concurrently trips the unique cashfree_payment_id: let the caller re-read and see the duplicate.
      if (isUniqueViolation(e)) throw new OptimisticLockError("Duplicate payment");
      throw e;
    }
  }

  /** Ledger update + cheque status change, atomically. */
  async commitChequeResolution(expectedVersion: number, next: Ledger, invoiceId: string, paymentId: string, outcome: "CLEARED" | "BOUNCED", by: string) {
    await this.db.$transaction(async (tx) => {
      const invoice = await tx.invoice.findUniqueOrThrow({ where: { publicId: invoiceId }, select: { id: true } });
      const ledger = await tx.invoiceLedger.updateMany({
        where: { invoiceId: invoice.id, version: expectedVersion },
        data: {
          paidPaise: next.paidPaise,
          balancePaise: next.balancePaise,
          status: next.status,
          pendingChequePaise: next.pendingChequePaise,
          version: next.version,
          updatedAt: new Date(next.updatedAt),
        },
      });
      if (ledger.count !== 1) throw new OptimisticLockError();
      const cheque = await tx.payment.updateMany({
        where: { publicId: paymentId, invoiceId: invoice.id, status: "PENDING_CLEARANCE" },
        data: { status: outcome === "CLEARED" ? "SUCCESS" : "BOUNCED", resolvedAt: new Date(next.updatedAt), resolvedBy: by },
      });
      if (cheque.count !== 1) throw new OptimisticLockError();
    });
  }

  /** Mark the original invoice credited (optimistic concurrency). */
  async markCredited(invoiceId: string, expectedVersion: number, next: Ledger, creditNoteId: string) {
    const [invoice, creditNote] = await Promise.all([
      this.db.invoice.findUniqueOrThrow({ where: { publicId: invoiceId }, select: { id: true } }),
      this.db.invoice.findUniqueOrThrow({ where: { publicId: creditNoteId }, select: { id: true } }),
    ]);
    const updated = await this.db.invoiceLedger.updateMany({
      where: { invoiceId: invoice.id, version: expectedVersion },
      data: { status: next.status, balancePaise: 0, refundDuePaise: next.refundDuePaise, version: next.version, updatedAt: new Date(next.updatedAt), creditNoteId: creditNote.id },
    });
    if (updated.count !== 1) throw new OptimisticLockError();
  }

  async setLastReminder(invoiceId: string, at: string) {
    await this.db.invoiceLedger.updateMany({ where: { invoice: { publicId: invoiceId } }, data: { lastReminderAt: new Date(at) } });
  }
}
