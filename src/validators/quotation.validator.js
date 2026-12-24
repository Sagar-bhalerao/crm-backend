import { z } from "zod";
import { idParam, optionalText } from "./common.validator.js";

const item = z.object({
  description: z.string().trim().min(2, "Enter a description").max(255),
  qty: z.coerce.number().min(0.01, "Quantity must be more than zero").max(100000),
  rate: z.coerce.number().min(0, "Rate cannot be negative").max(10000000),
});

const quotationItemSchema = z.object({
  businessUnit: z.string().trim().max(100).nullish(),
  productName: z.string().trim().min(1, "Enter a product.").max(255),
  sku: z.string().trim().max(100).nullish(),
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
});

export const createQuotationSchema = z.object({
  items: z.array(quotationItemSchema).min(1, "Add at least one item."), 
  validUntil: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.coerce.date().nullable()),
  notes: optionalText(2000, "Notes"),  
});

export const quotationStatusSchema = z.object({
  status: z.enum(["draft", "shared", "accepted", "rejected"], { message: "Choose a valid status" }),
});

export const quotationIdParam = idParam;
export const leadIdParam = z.object({ leadId: z.coerce.number().int().positive("Invalid lead") });

export const listQuotationsSchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(["draft", "shared", "accepted", "rejected", "superseded"]).optional(),
  locationId: z.coerce.number().int().positive().optional(),
  versions: z.enum(["latest", "all"]).optional(),
  sort: z.string().optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});