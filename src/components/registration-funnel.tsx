import { registrationFunnel } from "@/lib/settled-sales";
import { formatLocalizedNumber } from "@/lib/localization";
const labels: Record<string, string> = {
  guide: "راهنما",
  demo: "پایان دمو",
  pricing: "تعرفه",
  direct: "مستقیم",
  unknown: "پیش از ثبت منبع",
};
export async function RegistrationFunnel() {
  const rows = await registrationFunnel();
  return (
    <section className="my-5 space-y-4 rounded-xl border bg-card p-5">
      <h2 className="font-bold">مسیر ثبت‌نام رستوران‌ها</h2>
      <div className="overflow-x-auto">
        <table className="w-full whitespace-nowrap text-start text-sm [&_th]:p-2 [&_th]:text-start [&_td]:p-2">
          <thead>
            <tr>
              {["ورودی", "ثبت‌نام تأییدشده", "دارای آیتم موجود", "فروش از منو", "خرید اشتراک", "خرید مجدد"].map(
                (title) => (
                  <th key={title}>{title}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.channel}>
                <td>{labels[row.channel]}</td>
                {[row.registered, row.menu, row.sale, row.paid, row.renewed].map((n, i) => (
                  <td key={i}>{formatLocalizedNumber(n)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs leading-6 text-muted-foreground">
        هر مجموعه در هر ستون یک بار شمرده می‌شود. فروش از منو به بازدید ثبت‌شده، تحویل و تسویهٔ مثبت نیاز دارد. خرید
        مجدد شامل ارتقا هم می‌شود. منبع از لینک ساخت حساب است.
      </p>
    </section>
  );
}
