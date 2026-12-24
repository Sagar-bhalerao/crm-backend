import { z } from "zod";

// Forms send "" for an empty field; store that as null, not an empty string
const emptyToNull = (schema) => z.preprocess((v) => (v === "" ? null : v), schema);

const optionalText = (max) => emptyToNull(z.string().trim().max(max).nullable().optional());

/** An optional upper-case code that must match its format when given (GSTIN, PAN, CIN). */
const code = (re, message) => emptyToNull(z.string().trim().toUpperCase().regex(re, message).nullable().optional());

// 2-digit state code, PAN, entity number, Z, checksum
const gstin = code(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, "Enter a valid 15-character GSTIN");
const pan = code(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "Enter a valid 10-character PAN, like AAACQ6566G");
const cin = code(/^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/, "Enter a valid 21-character CIN");

export const PAYMENT_MODES = ["upi", "card", "bank_transfer", "cash", "cheque"];

export const invoiceIdParam = z.object({
  id: z.coerce.number().int().positive(),
});

// Same fields as a quotation line, plus the SAC code; the server prices it
const itemSchema = z.object({
  businessUnit: z.string().trim().max(100).nullish(),
  productName: z.string().trim().min(1, "Enter a product.").max(255),
  sku: z.string().trim().max(100).nullish(),
  sacCode: emptyToNull(z.string().trim().regex(/^\d{4,8}$/, "A SAC code is 4 to 8 digits.").nullish()),
  basePrice: z.coerce.number().positive("Enter the base price."),
  discountPercent: z.coerce.number().min(0).max(100).default(0),
  additionalDiscountPercent: z.coerce.number().min(0).max(100).default(0),
  quantity: z.coerce.number().positive("Enter a quantity."),
  minimumGuarantee: z.coerce.number().min(0).nullish(),
  gstPercent: z.coerce.number().min(0).max(100),
  packageName: z.string().trim().max(150).nullish(),
  itemDescription: z.string().trim().max(500, "Description is too long").nullish(),
  vatPercent: z.coerce.number().min(0).max(100).default(0),
}).refine((i) => !(i.gstPercent > 0 && i.vatPercent > 0), {
  message: "An item has either GST or VAT, not both.",
  path: ["vatPercent"],
}).refine((i) => i.discountPercent + i.additionalDiscountPercent <= 100, {
  message: "The two discounts together can't be more than 100%.",
  path: ["additionalDiscountPercent"],
});

// The PI header's customer and reference details, as on the printed invoice
const headerFields = {
  billingGstin: gstin,
  billingAddress: optionalText(1000),
  customerPan: pan,
  customerCin: cin,
  contactPerson: optionalText(150),
  poNumber: optionalText(60),
  yourReference: optionalText(120),
  salesPerson: optionalText(150),
  segment: optionalText(60),
  agentName: optionalText(150),
  paymentTerms: optionalText(200),
  advanceDue: z.coerce.number().min(0, "Advance can't be negative").optional(),
  notes: optionalText(2000),
};

export const createInvoiceSchema = z.object({
  // Optional: the service uses the lead's current quotation when not given
  quotationId: z.coerce.number().int().positive().optional(),
  // Optional: defaults to the lead's company name, or the customer's name
  billingName: emptyToNull(z.string().trim().min(1).max(200).nullable().optional()),
  ...headerFields,
});

export const updateInvoiceSchema = z.object({
  billingName: z.string().trim().min(1, "Billing name is required").max(200).optional(),
  ...headerFields,
  items: z.array(itemSchema).min(1, "Add at least one item").optional(),
});

export const paymentSchema = z.object({
  advancePaid: z.coerce.number().positive("Enter the amount received"),
  paidAt: z.coerce.date().optional(),
  paymentMode: z.enum(PAYMENT_MODES),
  paymentReference: optionalText(100),
});

export const cancelSchema = z.object({
  // Cancelled invoices stay on record, so the reason is required
  reason: z.string().trim().min(3, "Give a reason for cancelling").max(500),
});

export const listInvoicesSchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(["draft", "sent", "paid", "cancelled", "superseded"]).optional(),
  locationId: z.coerce.number().int().positive().optional(),
  sort: z.string().optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});
