import Link from "next/link";

export type CompanyPage =
  | "charts"
  | "statements"
  | "kpis"
  | "prices"
  | "ratios"
  | "estimates";

const PAGES: Array<{ page: CompanyPage; label: string }> = [
  { page: "charts", label: "Charts" },
  { page: "statements", label: "Statements" },
  { page: "kpis", label: "KPIs" },
  { page: "prices", label: "Prices" },
  { page: "ratios", label: "Ratios" },
  { page: "estimates", label: "Estimates" },
];

/** The company's pages, the current one marked rather than linked. */
export function CompanyNav({
  ticker,
  current,
}: {
  ticker: string;
  current: CompanyPage;
}) {
  return (
    <nav
      aria-label="Company pages"
      className="flex gap-4 text-sm text-slate-600 dark:text-slate-400"
    >
      {PAGES.map(({ page, label }) =>
        page === current ? (
          <span
            key={page}
            aria-current="page"
            className="font-medium text-slate-900 dark:text-slate-100"
          >
            {label}
          </span>
        ) : (
          <Link
            key={page}
            className="underline underline-offset-2"
            href={`/${ticker}/${page}`}
          >
            {label}
          </Link>
        )
      )}
    </nav>
  );
}
