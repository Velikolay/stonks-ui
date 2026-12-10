import { API_BASE_URL } from "@/lib/services/api-base";

/** A stock split: per-share figures before it stay as first printed. */
export interface StockSplit {
  effective_date: string;
  /** `new_shares` for `old_shares`: 7 for 1, or 1 for 10 in a reverse split. */
  new_shares: number;
  old_shares: number;
  /** The fiscal period it falls in, from the company's own filings. */
  fiscal_year: number | null;
  fiscal_quarter: number | null;
  source_url: string;
  source_quote: string;
  source_link: string;
}

export class SplitsService {
  /** The company's stock splits from every source, to mark on per-share charts. */
  static async getSplits(ticker: string): Promise<StockSplit[]> {
    const url = new URL(`${API_BASE_URL}/splits/`);
    url.searchParams.set("ticker", ticker);
    const response = await fetch(url.toString());
    if (!response.ok) {
      throw new Error(`Failed to load stock splits: ${response.statusText}`);
    }
    return (await response.json()) as StockSplit[];
  }
}
