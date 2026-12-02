import { Label } from "@/components/ui/label";
import { SUPPORTED_CURRENCIES } from "@/lib/localization";

type CurrencySelectProps = {
  id?: string;
  name?: string;
  label?: string;
  defaultValue?: string | null;
};

export function CurrencySelect({
  id = "currency",
  name = "currency",
  label = "واحد پول",
  defaultValue,
}: CurrencySelectProps) {
  const selectedCurrency = defaultValue?.toUpperCase() ?? "TOMAN";

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <select
        className="h-9 w-full rounded-md border bg-background px-3 text-sm"
        defaultValue={selectedCurrency}
        id={id}
        name={name}
      >
        {SUPPORTED_CURRENCIES.map((currency) => (
          <option key={currency.value} value={currency.value}>
            {currency.label}
          </option>
        ))}
      </select>
    </div>
  );
}
