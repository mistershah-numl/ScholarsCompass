import { redirect } from "next/navigation";

export default function AiAdminIndex() {
  redirect("/dashboard/admin/ai/keys");
}
