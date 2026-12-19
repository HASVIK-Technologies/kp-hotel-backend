/** Conversions between database types (Date, Decimal) and the string/number shapes the API exposes. */

export const iso = (d: Date): string => d.toISOString();
export const isoOrUndefined = (d: Date | null | undefined): string | undefined => (d ? d.toISOString() : undefined);
/** `date` columns come back as midnight-UTC Dates; the API uses yyyy-mm-dd strings. */
export const ymd = (d: Date): string => d.toISOString().slice(0, 10);
export const ymdOrUndefined = (d: Date | null | undefined): string | undefined => (d ? ymd(d) : undefined);
export const toDate = (value: string): Date => new Date(value);
export const toDateOrNull = (value: string | undefined | null): Date | null => (value ? new Date(value) : null);
/** Prisma Decimal | number | null → number. */
export const num = (d: { toString(): string } | number): number => Number(d.toString());
export const numOrUndefined = (d: { toString(): string } | number | null | undefined): number | undefined => (d === null || d === undefined ? undefined : Number(d.toString()));
export const nul = <T>(v: T | undefined): T | null => (v === undefined ? null : v);
export const undef = <T>(v: T | null): T | undefined => (v === null ? undefined : v);
