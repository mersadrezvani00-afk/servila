import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatLocalizedDateTime, formatLocalizedNumber } from "@/lib/localization";
import type { OrderFeedbackReport } from "@/lib/order-feedback-report";

const number = (value: number) => formatLocalizedNumber(value);
function average(scores: { count: number; total: number }) {
  return scores.count ? formatLocalizedNumber(scores.total / scores.count, { maximumFractionDigits: 1 }) : "—";
}

function FoodRatings({ rows }: { rows: OrderFeedbackReport["foods"] }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">امتیازی برای غذا ثبت نشده است.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-72 text-right text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr><th scope="col">غذا</th><th scope="col">میانگین از ۵</th><th scope="col">امتیازها</th><th scope="col">۱ یا ۲</th></tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr className="border-t" key={row.key}>
              <th className="py-2 pl-2 font-medium" scope="row">{row.name}</th>
              <td>{average(row)}</td><td>{number(row.count)}</td><td>{number(row.low)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function OrderFeedbackReportCard({ report, timeZone }: { report: OrderFeedbackReport; timeZone: string }) {
  const rate = report.deliveries
    ? formatLocalizedNumber(report.datedResponses / report.deliveries, { style: "percent", maximumFractionDigits: 1 })
    : "—";
  return (
    <Card id="order-feedback" dir="rtl">
      <CardHeader>
        <CardTitle>بازخورد پس از تحویل</CardTitle>
        <CardDescription>امتیاز ۱ یا ۲ در شمارش امتیازهای پایین می‌آید.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border p-3">
            <p className="text-sm text-muted-foreground">بازخوردهای ثبت‌شده</p>
            <p className="text-xl font-semibold">{number(report.responses)}</p>
          </div>
          <div className="rounded-xl border p-3">
            <p className="text-sm text-muted-foreground">نرخ پاسخ به تحویل‌های دارای زمان ثبت‌شده</p>
            <p className="text-xl font-semibold">{rate}</p>
            <p className="text-xs text-muted-foreground">{number(report.datedResponses)} پاسخ از {number(report.deliveries)} تحویل</p>
          </div>
        </div>
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">امتیاز به تفکیک غذا</h3>
          <FoodRatings rows={report.foods} />
        </section>
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">امتیاز به تفکیک شیفت تحویل</h3>
          {report.shifts.length ? report.shifts.map(shift => (
            <details className="rounded-xl border p-3" key={shift.key}>
              <summary className="cursor-pointer space-y-1 text-sm">
                <span className="font-medium">{shift.openedAt
                  ? `شیفت آغازشده در ${formatLocalizedDateTime(shift.openedAt, { timeZone })}`
                  : shift.dated ? "خارج از شیفت ثبت‌شده" : "زمان تحویل ثبت نشده"}</span>
                <span className="block text-xs leading-6 text-muted-foreground">
                  {number(shift.responses)} بازخورد · میانگین زمان سرو {average(shift.service)} از ۵ · {number(shift.service.count)} امتیاز سرو · {number(shift.service.low)} امتیاز پایین سرو
                </span>
              </summary>
              <div className="pt-3"><FoodRatings rows={shift.foods} /></div>
            </details>
          )) : <p className="text-sm text-muted-foreground">تحویل یا بازخوردی در این بازه ثبت نشده است.</p>}
        </section>
      </CardContent>
    </Card>
  );
}
