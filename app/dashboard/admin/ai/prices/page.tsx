import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PROVIDER_INFO, isAiProvider } from "@/lib/ai/constants";
import { listPrices } from "@/lib/ai/models";
import { requireAdmin } from "@/lib/auth/guards";
import { DeletePriceButton, PriceForm } from "./price-forms";

export const metadata = { title: "AI prices · Admin" };

export default async function AiPricesPage() {
  await requireAdmin({ next: "/dashboard/admin/ai/prices" });
  const prices = await listPrices();
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Prices</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Used to estimate the cost of each request. Check your provider&apos;s pricing page when you add a model. While a budget or spend
          cap is set, a model without a price is refused, so limits can&apos;t be bypassed.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Model prices</h2>
          </CardTitle>
          <CardDescription>US dollars per million tokens.</CardDescription>
        </CardHeader>
        <CardContent>
          {prices.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Provider</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead className="text-right">Input</TableHead>
                  <TableHead className="text-right">Output</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {prices.map((p) => (
                  <TableRow key={`${p.provider}/${p.model}`}>
                    <TableCell>{isAiProvider(p.provider) ? PROVIDER_INFO[p.provider].label : p.provider}</TableCell>
                    <TableCell className="font-mono text-xs">{p.model}</TableCell>
                    <TableCell className="text-right">${p.inputPerMtok}</TableCell>
                    <TableCell className="text-right">${p.outputPerMtok}</TableCell>
                    <TableCell className="text-right">
                      <DeletePriceButton provider={p.provider} model={p.model} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">No prices yet. Costs show as unknown until you add the price of each model you use.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Add or update a price</h2>
          </CardTitle>
          <CardDescription>Saving an existing provider and model replaces its price.</CardDescription>
        </CardHeader>
        <CardContent>
          <PriceForm />
        </CardContent>
      </Card>
    </div>
  );
}
