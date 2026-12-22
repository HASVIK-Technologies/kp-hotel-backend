import { Injectable } from "@nestjs/common";
import { AppConfig } from "../../config/app-config.service";
import { SettingsRepository } from "./settings.repository";
import { DEFAULT_TAX_RULES, type TaxRule } from "../../domain/tax";

export interface HotelSettings {
  name: string;
  gstin: string;
  stateCode: string;
  address: string;
  phone: string;
  email: string;
  bankName?: string;
  bankAccount?: string;
  bankIfsc?: string;
  upiId?: string;
  defaultCreditDays: number;
}

/** Business settings (seller identity on invoices) and GST tax rules. Persistence is in SettingsRepository (hotel_settings, tax_rules, tax_rule_slabs). */
@Injectable()
export class SettingsService {
  constructor(
    private readonly repo: SettingsRepository,
    private readonly config: AppConfig,
  ) {}

  private defaults(): HotelSettings {
    const e = this.config.env;
    return { name: e.HOTEL_NAME, gstin: e.HOTEL_GSTIN, stateCode: e.HOTEL_STATE_CODE, address: e.HOTEL_ADDRESS, phone: e.HOTEL_PHONE, email: e.HOTEL_EMAIL, defaultCreditDays: 7 };
  }

  async getSettings(): Promise<HotelSettings> {
    return { ...this.defaults(), ...((await this.repo.findSettings()) ?? {}) };
  }

  async saveSettings(patch: Partial<HotelSettings>) {
    const cur = await this.getSettings();
    await this.repo.saveSettings({ ...cur, ...patch });
  }

  async getTaxRules(): Promise<TaxRule[]> {
    const stored = await this.repo.findTaxRules();
    if (!stored) return DEFAULT_TAX_RULES;
    // merge so newly-added default rules appear without wiping edits
    const byCode = new Map(stored.map((r) => [r.code, r]));
    return [...DEFAULT_TAX_RULES.map((d) => byCode.get(d.code) ?? d), ...stored.filter((r) => !DEFAULT_TAX_RULES.some((d) => d.code === r.code))];
  }

  async saveTaxRules(rules: TaxRule[]) {
    await this.repo.replaceTaxRules(rules);
  }
}
