import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { AppConfig } from "../../config/app-config.service";
import { NotFoundAppException } from "../../common/errors/app.exception";
import { MailService } from "../mail/mail.service";
import { MailTemplates } from "../mail/mail.templates";
import type { CreateEnquiryDto } from "./dto/enquiry.dto";
import { EnquiriesRepository } from "./enquiries.repository";
import type { Enquiry } from "./enquiry.types";

const summarise = (e: CreateEnquiryDto): string =>
  e.kind === "Table"
    ? `Table for ${e.guests} · ${e.date} ${e.time}${e.occasion ? ` · ${e.occasion}` : ""}`
    : e.kind === "Banquet"
      ? `${e.eventType} · ${e.guests} guests · ${e.date} · ${e.hall}${e.pkg ? ` · ${e.pkg}` : ""}`
      : e.kind === "Conference"
        ? `${e.attendees} attendees · ${e.layout} · ${e.duration} day · ${e.date}`
        : `${e.subject}: ${e.message.slice(0, 100)}`;

/** Website enquiries (table, banquet, conference, contact) and the staff inbox workflow. */
@Injectable()
export class EnquiriesService {
  constructor(
    private readonly repo: EnquiriesRepository,
    private readonly config: AppConfig,
    private readonly mail: MailService,
    private readonly templates: MailTemplates,
  ) {}

  async create(dto: CreateEnquiryDto): Promise<Enquiry> {
    const now = new Date().toISOString();
    const summary = summarise(dto);
    const enquiry: Enquiry = {
      id: `ENQ-${randomUUID().slice(0, 6).toUpperCase()}`,
      kind: dto.kind,
      name: dto.name,
      email: "email" in dto ? dto.email : undefined,
      mobile: "mobile" in dto ? (dto.mobile as string) : undefined,
      date: "date" in dto ? dto.date : undefined,
      summary,
      details: dto as unknown as Record<string, unknown>,
      status: "New",
      createdAt: now,
    };
    await this.repo.insert(enquiry);

    // Independent emails: send in parallel; a failure of one must not affect the other or the saved enquiry.
    await Promise.allSettled([
      enquiry.email ? this.mail.sendSafe({ to: enquiry.email, ...this.templates.enquiryAck(enquiry.kind, enquiry.name, summary) }) : undefined,
      this.mail.sendSafe({
        to: this.config.env.STAFF_ALERT_EMAIL,
        ...this.templates.staffAlert(`New ${enquiry.kind} enquiry`, [
          ["Name", enquiry.name],
          ["Contact", `${enquiry.mobile ?? ""} ${enquiry.email ?? ""}`],
          ["Request", summary],
        ]),
      }),
    ]);
    return enquiry;
  }

  async list(): Promise<Enquiry[]> {
    return this.repo.list(500);
  }

  async setStatus(id: string, status: Enquiry["status"]) {
    if (!(await this.repo.setStatus(id, status))) throw new NotFoundAppException("Enquiry");
  }

  async subscribe(email: string) {
    await this.repo.subscribe(email);
  }
}
