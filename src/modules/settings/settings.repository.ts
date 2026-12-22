import { Injectable } from "@nestjs/common";
import type { TaxRule } from "../../domain/tax";
import { numOrUndefined, undef, num } from "../../database/mappers";
import { PrismaService } from "../../database/prisma.service";
import type { HotelSettings } from "./settings.service";

@Injectable()
export class SettingsRepository {
  constructor(private readonly db: PrismaService) {}

  /** The stored hotel settings, or undefined before the first save. */
  async findSettings(): Promise<HotelSettings | undefined> {
    const s = await this.db.hotelSetting.findUnique({ where: { id: 1 } });
    if (!s) return undefined;
    return {
      name: s.name,
      gstin: s.gstin,
      stateCode: s.stateCode,
      address: s.address,
      phone: s.phone,
      email: s.email,
      bankName: undef(s.bankName),
      bankAccount: undef(s.bankAccount),
      bankIfsc: undef(s.bankIfsc),
      upiId: undef(s.upiId),
      defaultCreditDays: s.defaultCreditDays,
    };
  }

  async saveSettings(s: HotelSettings) {
    const data = {
      name: s.name,
      gstin: s.gstin,
      stateCode: s.stateCode,
      address: s.address,
      phone: s.phone,
      email: s.email,
      bankName: s.bankName ?? null,
      bankAccount: s.bankAccount ?? null,
      bankIfsc: s.bankIfsc ?? null,
      upiId: s.upiId ?? null,
      defaultCreditDays: s.defaultCreditDays,
    };
    await this.db.hotelSetting.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
  }

  /** Stored rules in display order, or undefined when none were ever saved. */
  async findTaxRules(): Promise<TaxRule[] | undefined> {
    const rows = await this.db.taxRule.findMany({ orderBy: { sortOrder: "asc" }, include: { slabs: { orderBy: { position: "asc" } } } });
    if (rows.length === 0) return undefined;
    return rows.map((r) => ({
      code: r.code,
      service: r.service,
      description: r.description,
      sac: r.sac,
      rate: numOrUndefined(r.flatRate),
      slabs: r.slabs.length ? r.slabs.map((s) => ({ upToPaise: s.upToPaise, rate: num(s.rate) })) : undefined,
      itcAllowed: r.itcAllowed,
      supplyAtProperty: r.supplyAtProperty,
      verified: r.verified,
      note: undef(r.note),
    }));
  }

  /** Replaces the whole rule set atomically (rules not in the list are removed). */
  async replaceTaxRules(rules: TaxRule[]) {
    await this.db.$transaction(async (tx) => {
      await tx.taxRule.deleteMany({ where: { code: { notIn: rules.map((r) => r.code) } } });
      for (const [sortOrder, r] of rules.entries()) {
        const data = {
          service: r.service,
          description: r.description,
          sac: r.sac,
          flatRate: r.rate ?? null,
          itcAllowed: r.itcAllowed,
          supplyAtProperty: r.supplyAtProperty,
          verified: r.verified,
          note: r.note ?? null,
          sortOrder,
        };
        const saved = await tx.taxRule.upsert({ where: { code: r.code }, create: { code: r.code, ...data }, update: data });
        await tx.taxRuleSlab.deleteMany({ where: { taxRuleId: saved.id } });
        if (r.slabs?.length) {
          await tx.taxRuleSlab.createMany({ data: r.slabs.map((s, position) => ({ taxRuleId: saved.id, position, upToPaise: s.upToPaise, rate: s.rate })) });
        }
      }
    });
  }
}
