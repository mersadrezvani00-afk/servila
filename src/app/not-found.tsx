import { SearchX } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center px-6 text-center">
      <EmptyState
        action={
          <Button asChild>
            <Link href="/">بازگشت به خانه</Link>
          </Button>
        }
        className="w-full max-w-xl bg-card"
        description="آدرس واردشده معتبر نیست یا این صفحه دیگر در دسترس قرار ندارد."
        icon={SearchX}
        title="صفحه پیدا نشد"
      />
    </main>
  );
}
