import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export default function RestaurantsLoading() {
  return (
    <div className="w-full space-y-8" aria-label="در حال بارگذاری رستوران‌ها" role="status">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-72 max-w-full" />
        <Skeleton className="h-4 w-full max-w-xl" />
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(22rem,0.65fr)]">
        <Card>
          <CardContent className="p-6">
          <div className="mb-6 grid gap-3 border-b pb-6 md:grid-cols-4">
            <Skeleton className="h-10 md:col-span-2" />
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
          <div className="grid gap-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton className="h-20" key={index} />
            ))}
          </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6">
          <Skeleton className="h-10 w-10" />
          <Skeleton className="mt-4 h-6 w-36" />
          <div className="mt-6 grid gap-4">
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton className="h-10" key={index} />
            ))}
          </div>
          </CardContent>
        </Card>
      </div>
      <span className="sr-only">در حال بارگذاری...</span>
    </div>
  );
}
