import { SupportContact } from "@/components/support-contact";
import { RecoveryForm } from "../forgot-password/form";
export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };
export default function Page() {
  return (
    <section className="grid gap-5">
      <RecoveryForm reset={false} />
      <SupportContact />
    </section>
  );
}
