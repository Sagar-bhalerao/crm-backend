import { z } from "zod";

// Empty strings are allowed everywhere: a location may not have every detail yet
const text = (max) => z.string().trim().max(max).optional();
const pattern = (re, message, max) =>
  z.string().trim().toUpperCase().max(max).refine((v) => v === "" || re.test(v), message).optional();

export const billingProfileSchema = z.object({
  legalName: text(200),
  gstin: pattern(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, "That GSTIN doesn't look right: 15 characters, like 27AAICA2573P1Z5.", 15),
  pan: pattern(/^[A-Z]{5}\d{4}[A-Z]$/, "That PAN doesn't look right: 10 characters, like AAICA2573P.", 10),
  cin: pattern(/^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/, "That CIN doesn't look right: 21 characters, like L92490MH2010PLC199925.", 21),
  serviceCategory: text(120),
  bankName: text(120),
  accountNumber: z.string().trim().max(34).refine((v) => v === "" || /^\d{6,18}$/.test(v), "Account numbers are 6 to 18 digits.").optional(),
  accountType: text(40),
  bankBranch: text(120),
  branchAddress: text(500),
  ifsc: pattern(/^[A-Z]{4}0[A-Z0-9]{6}$/, "That IFSC doesn't look right: 11 characters, like HDFC0000463.", 11),
  micr: z.string().trim().max(9).refine((v) => v === "" || /^\d{9}$/.test(v), "MICR codes are 9 digits.").optional(),
  declaration: text(500),
  registeredOffice: text(500),
  corporateOffice: text(500),
  website: text(200),
  email: z.string().trim().max(200).refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter a valid email address.").optional(),
});

export const locationIdParam = z.object({ locationId: z.coerce.number().int().positive() });
