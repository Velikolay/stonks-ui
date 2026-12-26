import { Suspense } from "react";
import { PricesPage } from "@/components/prices/prices-page";

interface PricesPageProps {
  params: Promise<{
    ticker: string;
  }>;
}

export default async function Page({ params }: PricesPageProps) {
  const { ticker } = await params;
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <PricesPage ticker={ticker.toUpperCase()} />
    </Suspense>
  );
}
