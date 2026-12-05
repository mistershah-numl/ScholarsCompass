import { Compass } from "lucide-react";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-6 px-6 py-24 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
        <Compass className="size-7" aria-hidden="true" />
      </span>
      <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">Scholar Compass</h1>
      <p className="text-balance text-muted-foreground">
        This instance has not been set up yet. The first-run setup wizard, where the owner creates their account and
        pastes their API keys, is being built next.
      </p>
      <p className="text-sm text-muted-foreground">
        Service status is available at{" "}
        <a className="font-medium text-foreground underline underline-offset-4" href="/api/health">
          /api/health
        </a>
        .
      </p>
    </main>
  );
}
