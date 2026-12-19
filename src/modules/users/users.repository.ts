import { Injectable } from "@nestjs/common";
import type { Role } from "../../common/constants/permissions";
import { isUniqueViolation } from "../../database/db-errors";
import { iso, isoOrUndefined } from "../../database/mappers";
import { PrismaService } from "../../database/prisma.service";
import type { User as UserRow } from "../../generated/prisma";

export interface UserRecord {
  email: string;
  name: string;
  role: Role;
  passwordHash: string;
  active: boolean;
  failedAttempts?: number;
  lockedUntil?: string;
  createdAt: string;
}
export type StoredUser = UserRecord;
export type PublicUser = Omit<UserRecord, "passwordHash" | "failedAttempts" | "lockedUntil">;

const LOCK_AFTER_FAILURES = 5;
const LOCK_MINUTES = 15;


const toRecord = (u: UserRow): StoredUser => ({
  email: u.email,
  name: u.fullName,
  role: u.role as Role,
  passwordHash: u.passwordHash,
  active: u.isActive,
  failedAttempts: u.failedLoginAttempts,
  lockedUntil: isoOrUndefined(u.lockedUntil),
  createdAt: iso(u.createdAt),
});

@Injectable()
export class UsersRepository {
  constructor(private readonly db: PrismaService) {}

  async find(email: string): Promise<StoredUser | undefined> {
    const row = await this.db.user.findUnique({ where: { email: email.toLowerCase() } });
    return row ? toRecord(row) : undefined;
  }

  /** @returns false when the e-mail is already registered. */
  async insert(u: { email: string; name: string; role: Role; passwordHash: string }): Promise<boolean> {
    try {
      await this.db.user.create({ data: { email: u.email.toLowerCase(), fullName: u.name, role: u.role, passwordHash: u.passwordHash } });
      return true;
    } catch (e) {
      if (isUniqueViolation(e)) return false;
      throw e;
    }
  }

  async list(): Promise<PublicUser[]> {
    const rows = await this.db.user.findMany({ orderBy: { createdAt: "asc" } });
    return rows.map((u) => {
      const { passwordHash, failedAttempts, lockedUntil, ...user } = toRecord(u);
      return user;
    });
  }

  async setActive(email: string, active: boolean) {
    await this.db.user.updateMany({ where: { email: email.toLowerCase() }, data: { isActive: active } });
  }

  async setPassword(email: string, passwordHash: string) {
    await this.db.user.updateMany({ where: { email: email.toLowerCase() }, data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null } });
  }

  async recordFailedLogin(u: StoredUser, fails: number) {
    const lock = fails >= LOCK_AFTER_FAILURES;
    await this.db.user.updateMany({
      where: { email: u.email.toLowerCase() },
      data: lock ? { failedLoginAttempts: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) } : { failedLoginAttempts: fails },
    });
  }

  async clearFailedLogins(u: StoredUser) {
    await this.db.user.updateMany({ where: { email: u.email.toLowerCase() }, data: { failedLoginAttempts: 0 } });
  }
}
