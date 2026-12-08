"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { Mic, MicOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatOrderMoney } from "@/lib/localization";
import { applyPriceCommand, findPriceCommandTargets, previewPriceCommand } from "./actions";

type Recognition = {
  lang: string;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};
type RecognitionWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};
type Target = { id: string; name: string; category?: { name: string } };
type Preview = { currency: string; rows: { id: string; name: string; amount: number; before: number }[]; expiresAt: number; proof: string };

export function PriceCommandEditor({ slug }: { slug: string }) {
  const [text, setText] = useState("");
  const [target, setTarget] = useState("");
  const [targets, setTargets] = useState<Target[]>([]);
  const [preview, setPreview] = useState<Preview>();
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [speechAvailable, setSpeechAvailable] = useState(false);
  const [listening, setListening] = useState(false);
  const [pending, startTransition] = useTransition();
  const voice = useRef<Recognition | null>(null);
  useEffect(() => {
    const browser = window as RecognitionWindow;
    setSpeechAvailable(Boolean(browser.SpeechRecognition ?? browser.webkitSpeechRecognition));
    return () => {
      if (voice.current) {
        voice.current.onresult = null;
        voice.current.onend = null;
        voice.current.onerror = null;
        voice.current.abort();
      }
    };
  }, []);

  function edit(value: string) {
    setText(value);
    setTargets([]);
    setTarget("");
    setPreview(undefined);
    setNotice(undefined);
  }

  function listen() {
    if (listening) { voice.current?.stop(); return; }
    const browser = window as RecognitionWindow;
    const Recorder = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Recorder) return;
    const recognition = new Recorder();
    recognition.lang = "fa-IR";
    recognition.interimResults = false;
    recognition.onresult = event => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) edit(transcript.slice(0, 180));
    };
    recognition.onerror = () => setNotice({ text: "تشخیص صدا انجام نشد. می‌توانید فرمان را بنویسید.", error: true });
    recognition.onend = () => { voice.current = null; setListening(false); };
    voice.current = recognition;
    try { recognition.start(); setListening(true); }
    catch { setNotice({ text: "میکروفن در دسترس نیست. فرمان را بنویسید.", error: true }); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(undefined);
    startTransition(async () => {
      try {
        if (preview) {
          const result = await applyPriceCommand(slug, { text, target, expiresAt: preview.expiresAt, proof: preview.proof });
          if (result.error) { setPreview(undefined); setNotice({ text: result.error, error: true }); }
          else { edit(""); setNotice({ text: `قیمت ${result.count?.toLocaleString("fa-IR")} آیتم ذخیره شد.` }); }
        } else if (targets.length) {
          const result = await previewPriceCommand(slug, text, target);
          if (result.rows && result.proof && result.currency && result.expiresAt) {
            setPreview({ rows: result.rows, currency: result.currency, proof: result.proof, expiresAt: result.expiresAt });
          } else setNotice({ text: result.error ?? "پیش‌نمایش آماده نشد.", error: true });
        } else {
          const result = await findPriceCommandTargets(slug, text);
          if (result.targets) {
            setTargets(result.targets);
            setTarget(result.targets.length === 1 ? result.targets[0].id : "");
          } else setNotice({ text: result.error ?? "نام پیدا نشد.", error: true });
        }
      } catch {
        setNotice({ text: "ارتباط برقرار نشد. دوباره تلاش کنید.", error: true });
      }
    });
  }

  return <form onSubmit={submit} className="space-y-5 rounded-xl border bg-card p-5">
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid min-w-52 flex-1 gap-1.5 text-sm">
        فرمان قیمت
        <Input value={text} onChange={event => edit(event.target.value)} disabled={pending || listening} required maxLength={180} className="min-h-11" />
      </label>
      {speechAvailable ? <Button type="button" variant="outline" className="min-h-11" disabled={pending} onClick={listen}>
        {listening ? <><MicOff aria-hidden="true" />پایان ضبط</> : <><Mic aria-hidden="true" />گفتن فرمان</>}
      </Button> : null}
    </div>
    <div className="space-y-1 text-sm text-muted-foreground">
      <p>مثال مبلغ تکی «قیمت لاته ۱۵۰ هزار»</p>
      <p>مثال دسته «قیمت صبحانه‌ها ۱۰ درصد افزایش»</p>
      {speechAvailable ? <p>برای تشخیص گفتار، مرورگر ممکن است صدا را به سرویس تشخیص خودش ارسال کند.</p> : null}
    </div>
    {targets.length ? <label className="grid gap-1.5 text-sm">آیتم یا دستهٔ مورد نظر
      <select className="min-h-11 rounded-lg border bg-background px-3" value={target} disabled={pending || listening} onChange={event => { setTarget(event.target.value); setPreview(undefined); }} required>
        <option value="">انتخاب کنید</option>
        {targets.map(entry => <option value={entry.id} key={entry.id}>{entry.name}{entry.category ? ` · ${entry.category.name}` : ""}</option>)}
      </select>
    </label> : null}
    {preview ? <div className="max-h-96 overflow-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="sticky top-0 border-b bg-card"><tr>
          {["آیتم", "قیمت فعلی", "قیمت تازه"].map(label => <th key={label} scope="col" className="p-2 text-start">{label}</th>)}
        </tr></thead>
        <tbody>{preview.rows.map(row => <tr key={row.id} className="border-b last:border-0">
          <th scope="row" className="p-2 text-start font-normal">{row.name}</th>
          <td className="p-2">{formatOrderMoney(row.before, { currency: preview.currency })}</td>
          <td className="p-2 font-semibold">{formatOrderMoney(row.amount, { currency: preview.currency })}</td>
        </tr>)}</tbody>
      </table>
    </div> : null}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={pending || listening || !text.trim() || (targets.length > 0 && !target)}>
        {pending ? "در حال بررسی…" : preview ? "تأیید و ذخیرهٔ قیمت‌ها" : targets.length ? "پیش‌نمایش قیمت‌ها" : "یافتن آیتم یا دسته"}
      </Button>
      {preview ? <Button type="button" variant="outline" disabled={pending} onClick={() => setPreview(undefined)}>بازگشت از پیش‌نمایش</Button> : null}
    </div>
    {notice ? <p role={notice.error ? "alert" : "status"} className={notice.error ? "text-sm text-destructive" : "text-sm text-primary"}>{notice.text}</p> : null}
  </form>;
}
