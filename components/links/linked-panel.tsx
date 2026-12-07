import "server-only";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { linksOf } from "@/lib/links";
import { LINK_TYPES, type LinkType } from "@/lib/links/constants";
import { LinkedItems } from "./linked-items";

export async function LinkedPanel({ userId, type, id, title = "Linked items" }: { userId: string; type: LinkType; id: string; title?: string }) {
  const items = await linksOf(userId, type, id);
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <LinkedItems from={{ type, id }} items={items} types={[...LINK_TYPES]} />
      </CardContent>
    </Card>
  );
}
