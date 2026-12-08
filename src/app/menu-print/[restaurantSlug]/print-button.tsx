"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PrintMenuButton() {
  return (
    <Button className="min-h-11" type="button" onClick={async () => { await document.fonts.ready; window.print(); }}>
      <Printer aria-hidden="true" className="size-4" />چاپ یا ذخیرهٔ PDF
    </Button>
  );
}
