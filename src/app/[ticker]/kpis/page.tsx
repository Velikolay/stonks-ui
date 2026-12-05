import { Suspense } from "react";
import { KpisPage } from "@/components/kpis/kpis-page";

interface KpisPageProps {
  params: Promise<{
    ticker: string;
  }>;
}

export default async function Page({ params }: KpisPageProps) {
  const { ticker } = await params;
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <KpisPage ticker={ticker.toUpperCase()} />
    </Suspense>
  );
}
