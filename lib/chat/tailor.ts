import "server-only";
import { baseVersion } from "@/lib/cv";
import { tailorCv } from "@/lib/cv/ai";
import type { Emphasis } from "@/lib/cv/constants";
import { enqueueCvCompile } from "@/lib/jobs/dispatch";
import { ToolError } from "./tools";

/** The workspace chat's "tailor_cv" proposal, applied (SPEC §L.1). */
export async function tailorFromChat(userId: string, input: Record<string, unknown>): Promise<{ message: string; href: string }> {
  const base = await baseVersion(userId);
  if (!base) throw new ToolError("Create a base CV first (CVs → New CV).");
  const targetType = input.targetType === "professor" ? "professor" : "opportunity";
  const v = await tailorCv(userId, {
    baseVersionId: base.id,
    cvId: base.cvId,
    target: { type: targetType, id: String(input.targetId) },
    projectIds: [],
    instructions: String(input.instructions ?? "").slice(0, 1000),
    pageTarget: input.pageTarget === 2 ? 2 : 1,
    emphasis: (["research", "industry", "teaching"].includes(String(input.emphasis)) ? input.emphasis : "research") as Emphasis,
    name: "",
  });
  await enqueueCvCompile(v.id);
  return { message: `Created v${v.number}. It is compiling.`, href: `/dashboard/cvs/${v.cvId}?v=${v.number}` };
}
