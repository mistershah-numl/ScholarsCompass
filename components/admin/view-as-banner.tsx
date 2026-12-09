/** The persistent red banner while an administrator views as a user (BP §5.2). Plain forms: they work in read-only mode. */
export function ViewAsBanner({ name, email, writeMode, writeRequested, isOwner }: { name: string; email: string; writeMode: boolean; writeRequested: boolean; isOwner: boolean }) {
  return (
    <div role="alert" className="sticky top-0 z-50 flex flex-wrap items-center justify-center gap-3 bg-red-700 px-4 py-2 text-sm text-white">
      <span>
        Viewing as <strong>{name}</strong> ({email}) · {writeMode ? "write mode: changes are saved and recorded under your name" : "read-only"}
      </span>
      {!writeMode ? (
        writeRequested ? (
          <form method="post" action="/api/admin/impersonate/refresh">
            <button type="submit" className="rounded border border-white/60 px-2 py-0.5 hover:bg-white/10">
              Apply write mode (if approved)
            </button>
          </form>
        ) : (
          <form method="post" action="/api/admin/impersonate/write">
            <button type="submit" className="rounded border border-white/60 px-2 py-0.5 hover:bg-white/10">
              {isOwner ? "Turn on write mode" : "Ask the owner for write mode"}
            </button>
          </form>
        )
      ) : null}
      <form method="post" action="/api/admin/impersonate/stop">
        <button type="submit" className="rounded bg-white px-2 py-0.5 font-medium text-red-800 hover:bg-white/90">
          Stop viewing
        </button>
      </form>
    </div>
  );
}
