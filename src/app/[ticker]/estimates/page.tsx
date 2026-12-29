import { Suspense } from "react";
import { EstimatesPage } from "@/components/estimates/estimates-page";

interface EstimatesPageProps {
  params: Promise<{
    ticker: string;
  }>;
}

export default async function Page({ params }: EstimatesPageProps) {
  const { ticker } = await params;
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <EstimatesPage ticker={ticker.toUpperCase()} />
    </Suspense>
  );
}
