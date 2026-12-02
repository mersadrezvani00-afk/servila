import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PersianDatePicker } from "@/components/ui/persian-date-picker";
import { formatLocalizedDateTime, formatLocalizedNumber } from "@/lib/localization";
import { formatTakeawayWindow, type TakeawayWindow } from "@/lib/takeaway-options";
import { createTakeawaySlot, updateTakeawaySlot } from "./takeaway-actions";

type Slot = TakeawayWindow & { id: string; active: boolean; capacity: number; reserved: number; kitchenReleaseAt: string };
const fieldClass = "mt-2 min-h-11";

export function TakeawaySlotEditor({ slug, timeZone, enabled, slots }: { slug: string; timeZone: string; enabled: boolean; slots: Slot[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>بازه‌های دریافت بیرون‌بر</CardTitle>
        <CardDescription>ساعت بازه‌های جدید بر اساس منطقهٔ زمانی {timeZone} است. رزرو هنگام شروع آماده‌سازی بسته می‌شود.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!enabled ? <p className="text-sm text-muted-foreground">برای نمایش بازه‌ها به مشتریان، بیرون‌بر را در تنظیمات سفارش فعال کنید.</p> : null}
        <ActionForm action={createTakeawaySlot} className="[&>fieldset]:grid [&>fieldset]:items-end [&>fieldset]:gap-3 [&>fieldset]:sm:grid-cols-2 [&>fieldset]:xl:grid-cols-3">
          <input type="hidden" name="restaurantSlug" value={slug} />
          <div className="space-y-2"><Label htmlFor="pickup-date">تاریخ دریافت</Label><PersianDatePicker id="pickup-date" name="date" required /></div>
          <Label>شروع دریافت<Input className={fieldClass} name="start" type="time" required /></Label>
          <Label>پایان دریافت<Input className={fieldClass} name="end" type="time" required /></Label>
          <Label>ظرفیت سفارش<Input className={fieldClass} name="capacity" type="number" min={1} max={1000} required /></Label>
          <Label>زمان آماده‌سازی پیش از شروع (دقیقه)<Input className={fieldClass} name="prepMinutes" type="number" min={0} max={240} defaultValue={30} required /></Label>
          <Button className="min-h-11" type="submit">افزودن بازهٔ دریافت</Button>
        </ActionForm>
        {slots.length ? <div className="space-y-3">
          {slots.map(slot => (
            <ActionForm key={`${slot.id}:${slot.capacity}:${slot.active}`} action={updateTakeawaySlot}
              className="rounded-xl border p-3 [&>fieldset]:flex [&>fieldset]:flex-wrap [&>fieldset]:items-end [&>fieldset]:gap-3">
              <input type="hidden" name="restaurantSlug" value={slug} />
              <input type="hidden" name="slotId" value={slot.id} />
              <div className="min-w-56 flex-1 text-sm">
                <p className="font-semibold">{formatTakeawayWindow(slot)}</p>
                <p className="text-xs leading-6 text-muted-foreground">
                  {formatLocalizedNumber(slot.reserved)} رزرو · آغاز آماده‌سازی {formatLocalizedDateTime(slot.kitchenReleaseAt, { timeZone: slot.timeZone })}
                </p>
              </div>
              <Label>ظرفیت<Input className="mt-2 min-h-11 w-24" name="capacity" type="number" min={Math.max(1, slot.reserved)} max={1000} defaultValue={slot.capacity} required /></Label>
              <Label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="active" className="size-5" defaultChecked={slot.active} /> پذیرش رزرو جدید</Label>
              <Button className="min-h-11" type="submit" variant="outline">ذخیرهٔ بازه</Button>
            </ActionForm>
          ))}
        </div> : <p className="text-sm text-muted-foreground">بازه‌ای برای دریافت بیرون‌بر تعریف نشده است.</p>}
      </CardContent>
    </Card>
  );
}
