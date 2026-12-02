"use client";

import { Bell, CheckCheck, CircleAlert } from "lucide-react";

import { markNotificationsRead } from "@/app/admin/actions";
import { Badge } from "@/components/ui/badge";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { formatLocalizedDateTime, formatLocalizedNumber } from "@/lib/localization";
import { cn } from "@/lib/utils";

export type AdminNotification = {
  id: string;
  title: string;
  message: string;
  type: "INFO" | "WARNING" | "ERROR" | "SUCCESS";
  readAt: Date | string | null;
  createdAt: Date | string;
};

const toneStyles: Record<AdminNotification["type"], string> = {
  INFO: "border-primary/20 bg-primary/10 text-primary",
  WARNING: "border-amber-200 bg-amber-50 text-amber-700",
  ERROR: "border-red-200 bg-red-50 text-red-700",
  SUCCESS: "border-primary/20 bg-primary/10 text-primary",
};

export function NotificationBell({
  notifications,
}: {
  notifications: AdminNotification[];
}) {
  const unreadCount = notifications.filter((notification) => !notification.readAt).length;

  return (
    <details className="group relative">
      <summary className="list-none">
        <Button aria-label="اعلان‌های مدیریت" className="relative" size="icon" type="button" variant="outline">
          <Bell className="size-4" />
          {unreadCount > 0 ? (
            <span className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-destructive text-[10px] font-semibold text-white">
              {unreadCount > 9 ? "۹+" : formatLocalizedNumber(unreadCount)}
            </span>
          ) : null}
        </Button>
      </summary>

      <div className="absolute right-0 z-50 mt-3 w-[min(92vw,28rem)] overflow-hidden rounded-3xl border bg-background shadow-2xl">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <p className="text-sm font-semibold">اعلان‌ها</p>
            <p className="text-xs text-muted-foreground">آخرین هشدارهای پلتفرم</p>
          </div>
          <ActionForm action={markNotificationsRead}>
            <input name="returnTo" type="hidden" value="/admin" />
            {notifications.filter((notification) => !notification.readAt).map((notification) => (
              <input key={notification.id} name="notificationIds" type="hidden" value={notification.id} />
            ))}
            <Button disabled={unreadCount === 0} size="sm" type="submit" variant="ghost">
              <CheckCheck className="size-4" />
              خوانده شد
            </Button>
          </ActionForm>
        </div>

        <div className="max-h-[28rem] overflow-auto p-2">
          {notifications.length > 0 ? (
            notifications.map((notification) => (
              <NotificationRow key={notification.id} notification={notification} />
            ))
          ) : (
            <div className="p-6 text-center text-sm text-muted-foreground">هنوز اعلانی وجود ندارد.</div>
          )}
        </div>
      </div>
    </details>
  );
}

function NotificationRow({ notification }: { notification: AdminNotification }) {
  return (
    <div
      className={cn(
        "rounded-2xl border p-3",
        toneStyles[notification.type],
        notification.readAt ? "opacity-70" : "shadow-sm",
      )}
    >
      <div className="flex items-start gap-3">
        <CircleAlert className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">{notification.title}</p>
            {notification.readAt ? <Badge variant="outline">خوانده‌شده</Badge> : <Badge>خوانده‌نشده</Badge>}
          </div>
          <p className="mt-1 text-sm">{notification.message}</p>
          <p className="mt-2 text-xs opacity-70">{formatLocalizedDateTime(notification.createdAt)}</p>
        </div>
      </div>
    </div>
  );
}
