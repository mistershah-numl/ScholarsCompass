import { z } from "zod";
import { CV_TEMPLATES, EMPHASES, STATEMENT_TYPES } from "./constants";

const target = z
  .string()
  .regex(/^(opportunity|professor):[0-9a-f-]{36}$/i)
  .or(z.literal(""))
  .default("");

export const tailorSchema = z.object({
  baseVersionId: z.string().uuid(),
  target,
  projectIds: z.array(z.string().uuid()).max(12).default([]),
  instructions: z.string().trim().max(2000).default(""),
  pageTarget: z.coerce.number<string | number>().int().min(1).max(2).default(1),
  emphasis: z.enum(EMPHASES).default("research"),
  name: z.string().trim().max(120).default(""),
});

export const templateSchema = z.object({ template: z.enum(CV_TEMPLATES), asBase: z.boolean().default(true) });

export const statementCreateSchema = z.object({
  type: z.enum(STATEMENT_TYPES),
  title: z.string().trim().min(2, "Give it a title").max(200),
  target,
  wordLimit: z.coerce.number<string | number>().int().min(50).max(5000).optional().catch(undefined),
  prompts: z.string().trim().max(4000).default(""),
});

export function parseTarget(v: string): { type: "opportunity" | "professor"; id: string } | null {
  if (!v) return null;
  const [type, id] = v.split(":");
  return { type: type as "opportunity" | "professor", id };
}
