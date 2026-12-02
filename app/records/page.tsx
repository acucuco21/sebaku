import RecordsClient from "@/components/RecordsClient";

export default function RecordsPage() {
  return (
    <RecordsClient
      initialSales={[]}
      initialTodayTotalAmount={0}
      initialTodayProductSummary={[]}
    />
  );
}
