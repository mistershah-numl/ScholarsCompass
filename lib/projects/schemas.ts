import { z } from "zod";

const tags = (max: number) => z.array(z.string().trim().min(1).max(60)).max(max).default([]);
const ym = z
  .string()
  .trim()
  .refine((v) => v === "" || /^\d{4}(-\d{2})?$/.test(v), "Use YYYY or YYYY-MM")
  .default("");

export const projectSchema = z.object({
  title: z.string().trim().min(2, "Give it a title").max(200),
  role: z.string().trim().max(120).default(""),
  organisation: z.string().trim().max(200).default(""),
  startDate: ym,
  endDate: ym,
  ongoing: z.boolean().default(false),
  summary: z.string().trim().max(400).default(""),
  details: z.string().max(20_000).default(""),
  techTags: tags(30),
  topicTags: tags(20),
  metrics: tags(10),
  links: z
    .array(z.object({ label: z.string().trim().min(1).max(60), url: z.url({ protocol: /^https?$/ }).max(2000) }))
    .max(10)
    .default([]),
  publications: tags(10),
  teamSize: z.coerce.number<string | number>().int().min(1).max(500).optional().catch(undefined),
  bullets: z.array(z.string().trim().min(1).max(300)).max(8).default([]),
});
export type ProjectInput = z.output<typeof projectSchema>;
export type ProjectFormInput = z.input<typeof projectSchema>;

export const EMPTY_PROJECT: ProjectFormInput = {
  title: "",
  role: "",
  organisation: "",
  startDate: "",
  endDate: "",
  ongoing: false,
  summary: "",
  details: "",
  techTags: [],
  topicTags: [],
  metrics: [],
  links: [],
  publications: [],
  teamSize: undefined,
  bullets: [],
};
