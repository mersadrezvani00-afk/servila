import { Card, CardContent, CardHeader } from "@/components/ui/card";

export default function KitchenLoading() {
  return (
    <main
      className="internal-panel-scope min-h-screen bg-background p-4 font-sans md:p-6"
      dir="rtl"
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-3">
            <div className="h-5 w-28 animate-pulse rounded bg-muted" />
            <div className="h-9 w-72 max-w-full animate-pulse rounded bg-muted" />
            <div className="h-4 w-96 max-w-full animate-pulse rounded bg-muted" />
          </div>
          <div className="flex gap-2">
            <div className="h-10 w-28 animate-pulse rounded-xl bg-muted" />
            <div className="h-10 w-28 animate-pulse rounded-xl bg-muted" />
          </div>
        </div>

        <div className="grid gap-4 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, columnIndex) => (
            <Card className="min-h-72" key={columnIndex}>
              <CardHeader>
                <div className="h-6 w-28 animate-pulse rounded bg-muted" />
                <div className="h-4 w-36 animate-pulse rounded bg-muted" />
              </CardHeader>
              <CardContent className="space-y-3">
                {Array.from({ length: 2 }).map((_, cardIndex) => (
                  <div
                    className="h-36 animate-pulse rounded-2xl bg-muted/70"
                    key={cardIndex}
                  />
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </main>
  );
}
