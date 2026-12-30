export type GalleryCategory = "ROOMS" | "DINING" | "EVENTS";
export const GALLERY_CATEGORIES = ["ROOMS", "DINING", "EVENTS"] as const satisfies readonly GalleryCategory[];

/** Staff-facing shapes. `image` is either a bundled file ("rooms/deluxe-room-1.jpg") or an upload ("media/<sha256>.jpg"). */
export interface GalleryItem {
  id: string;
  title: string;
  category: GalleryCategory;
  image: string;
  tall: boolean;
  sortOrder: number;
  active: boolean;
}

export interface BanquetHall {
  id: string;
  slug: string;
  name: string;
  capacity: number;
  seated: number;
  sqft: number;
  ceiling: string;
  blurb: string;
  image: string;
  sortOrder: number;
  active: boolean;
}

export interface Offer {
  id: string;
  slug: string;
  title: string;
  badge: string;
  description: string;
  ctaLabel: string;
  ctaHref: string;
  image: string;
  promoCode?: string;
  terms: string;
  validFrom?: string;
  validUntil?: string;
  sortOrder: number;
  active: boolean;
}

/** What the public website receives (same field names the pages already used while this was hard-coded). */
export interface PublicContent {
  gallery: { id: string; title: string; cat: "Rooms" | "Dining" | "Events"; photo: string; tall: boolean }[];
  halls: { slug: string; name: string; capacity: number; seated: number; sqft: number; ceiling: string; blurb: string; image: string }[];
  offers: { id: string; title: string; badge: string; desc: string; cta: string; href: string; image: string; code?: string; terms: string }[];
}
