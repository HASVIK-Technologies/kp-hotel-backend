import { createZodDto } from "nestjs-zod";
import { z } from "zod";
import { isoDateSchema } from "../../../common/validation/primitives";
import { GALLERY_CATEGORIES } from "../content.types";

/** A bundled file (e.g. rooms/deluxe-room-1.jpg), an upload from POST /admin/media (media/<sha256>.jpg) or an https URL. */
export const imageRef = z
  .string()
  .trim()
  .max(300)
  .refine((v) => !v.includes(".."), "Invalid image")
  .refine((v) => /^(https:\/\/\S+|media\/[a-f0-9]{64}\.(jpg|png|webp)|(?!media\/)[\w\-./]+\.(jpe?g|png|webp|avif))$/i.test(v), "Choose or upload a picture");

/** Internal path ("/rooms", "/banquets#enquire") or an https link. Blocks javascript:, data:, protocol-relative URLs. */
const href = z
  .string()
  .trim()
  .max(200)
  .refine((v) => /^\/(?!\/)[^\s]*$/.test(v) || /^https:\/\/[^\s]+$/.test(v), "Use a page like /rooms or a full https:// link");

const promoCode = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => v === "" || /^[A-Z0-9]{3,20}$/.test(v), "Promo codes are 3–20 letters or digits")
  .transform((v) => (v === "" ? undefined : v));

/* ------------------------------------------------------------------ gallery */
const galleryFields = {
  title: z.string().trim().min(2, "Give the picture a title").max(60),
  category: z.enum(GALLERY_CATEGORIES),
  image: imageRef,
  tall: z.boolean().default(false),
  active: z.boolean().default(true),
};
export class CreateGalleryDto extends createZodDto(z.object(galleryFields)) {}
export class UpdateGalleryDto extends createZodDto(z.object(galleryFields).partial()) {}

/* -------------------------------------------------------------------- halls */
const hallFields = {
  name: z.string().trim().min(3, "Name must be at least 3 characters").max(60),
  capacity: z.number().int().min(10, "Capacity must be at least 10").max(5000),
  seated: z.number().int().min(1).max(5000),
  sqft: z.number().int().min(100).max(200000),
  ceiling: z.string().trim().min(2).max(20),
  blurb: z.string().trim().min(3).max(80),
  image: imageRef,
  active: z.boolean().default(true),
};
export class CreateHallDto extends createZodDto(
  z.object(hallFields).refine((h) => h.seated <= h.capacity, { path: ["seated"], message: "Seated guests can't exceed total capacity" }),
) {}
export class UpdateHallDto extends createZodDto(z.object(hallFields).partial()) {}

/** Same rule, but an empty box clears the code (null) instead of meaning "leave as is". */
const promoCodeClearable = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => v === "" || /^[A-Z0-9]{3,20}$/.test(v), "Promo codes are 3–20 letters or digits")
  .transform((v) => (v === "" ? null : v));

/* ------------------------------------------------------------------- offers */
const offerFields = {
  title: z.string().trim().min(3).max(60),
  badge: z.string().trim().min(2, "Badge text like “20% OFF”").max(20),
  description: z.string().trim().min(5).max(160),
  ctaLabel: z.string().trim().min(2).max(24),
  ctaHref: href,
  image: imageRef,
  promoCode: promoCode.optional(),
  terms: z.string().trim().min(5).max(300),
  validFrom: isoDateSchema.optional(),
  validUntil: isoDateSchema.optional(),
  active: z.boolean().default(true),
};
const datesOk = (o: { validFrom?: string; validUntil?: string }) => !o.validFrom || !o.validUntil || o.validUntil >= o.validFrom;
const datesMsg = { path: ["validUntil"], message: "The end date can't be before the start date" };
export class CreateOfferDto extends createZodDto(z.object(offerFields).refine(datesOk, datesMsg)) {}
/** On update, null clears the promo code and either date. */
export class UpdateOfferDto extends createZodDto(
  z
    .object({
      ...offerFields,
      promoCode: z.union([promoCodeClearable, z.null()]),
      validFrom: z.union([isoDateSchema, z.null()]),
      validUntil: z.union([isoDateSchema, z.null()]),
    })
    .partial()
    .refine((o) => !o.validFrom || !o.validUntil || o.validUntil >= o.validFrom, datesMsg),
) {}

/* ----------------------------------------------------------- reorder / media */
export class ReorderDto extends createZodDto(z.object({ ids: z.array(z.string().uuid()).min(1).max(200) })) {}

/** Pictures travel as base64 JSON (works unchanged behind API Gateway/Lambda). The admin UI shrinks them first; the server caps at 3 MB. */
export class UploadMediaDto extends createZodDto(
  z.object({ filename: z.string().trim().min(1).max(200), dataBase64: z.string().min(16).max(4_300_000, "The picture is too large. Please use a smaller one.") }),
) {}
