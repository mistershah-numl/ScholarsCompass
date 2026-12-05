export const metadata = { title: "Set up Scholar Compass" };

export default function SetupLayout({ children }: LayoutProps<"/setup">) {
  return <div className="flex min-h-svh flex-col items-center px-4 py-10 sm:py-16">{children}</div>;
}
