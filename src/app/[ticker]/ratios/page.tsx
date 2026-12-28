import { Suspense } from "react";
import { RatiosPage } from "@/components/ratios/ratios-page";

interface RatiosPageProps {
  params: Promise<{
    ticker: string;
  }>;
}

export default async function Page({ params }: RatiosPageProps) {
  const { ticker } = await params;
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <RatiosPage ticker={ticker.toUpperCase()} />
    </Suspense>
  );
}
