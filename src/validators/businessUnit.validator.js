import { z } from "zod";

const id = z.coerce.number().int().positive();
const text = z.string().trim().max(5000).nullish();

const sectionSchema = z.object({
  heading: z.string().trim().min(1, "Give each section a heading.").max(150),
  body: z.string().trim().max(5000), // one point per line
});

// No defaults here: an update leaves out what it doesn't change
const fields = {
  name: z.string().trim().min(2, "Enter the business unit's name.").max(100),
  displayName: z.string().trim().max(150).nullish(),
  sortOrder: z.coerce.number().int().min(0),
  status: z.coerce.number().int().min(0).max(1),
  instructions: z.array(sectionSchema).max(30),
  advancePercent: z.coerce.number().min(0).max(100).nullish(),
  paymentTerms: text,
  cancellationPolicy: text,
  terms: text,
  defaultSacCode: z.string().trim().refine((v) => v === "" || /^\d{4,8}$/.test(v), "A SAC code is 4 to 8 digits.").nullish(),
};

export const createBusinessUnitSchema = z
  .object({ locationId: id, ...fields })
  .partial()
  .required({ locationId: true, name: true });

export const updateBusinessUnitSchema = z.object(fields).partial();

export const businessUnitStatusSchema = z.object({ status: fields.status });

export const listBusinessUnitsSchema = z.object({
  locationId: id.optional(),
  status: z.coerce.number().int().min(0).max(1).optional(),
});

export const businessUnitIdParam = z.object({ id });

export const leadIdParam = z.object({ leadId: id });
