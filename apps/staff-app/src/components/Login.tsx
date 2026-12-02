import { useState, type FormEvent } from "react";
import { ArrowLeft, Check, Eye, EyeOff, LockKeyhole, Server, Utensils } from "lucide-react";
import type { Session } from "../types";
import { allowLocalHttp, api, normalizeServer, savedServer, saveServer } from "../lib/api";
import { Alert, Button } from "./ui";

export function Login({ onLogin }: { onLogin(session: Session, server: string): void }) {
  const [server, setServer] = useState(savedServer), [email, setEmail] = useState("");
  const [password, setPassword] = useState(""), [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false), [testing, setTesting] = useState(false);
  const [error, setError] = useState(""), [connected, setConnected] = useState(false);
  async function handleSubmit(event: FormEvent) {
    event.preventDefault(); setError(""); setBusy(true);
    try {
      const base = normalizeServer(server, allowLocalHttp());
      const session = await api<Session>(base, "auth/login", null, "POST", { email: email.trim(), password });
      saveServer(base); setPassword(""); onLogin(session, base);
    } catch (error) { setError(error instanceof Error ? error.message : "ورود انجام نشد."); }
    finally { setBusy(false); }
  }
  async function testServer() {
    setError(""); setTesting(true); setConnected(false);
    try {
      const base = normalizeServer(server, allowLocalHttp());
      const result = await api<{ apiVersion: number }>(base, "health");
      if (result.apiVersion !== 1) throw new Error("نسخه API این سرور با اپ سازگار نیست.");
      saveServer(base); setConnected(true);
    } catch (error) { setError(error instanceof Error ? error.message : "اتصال برقرار نشد."); }
    finally { setTesting(false); }
  }
  return <main className="login-page">
    <section className="login-story" aria-label="میزینو همراه">
      <div className="brand brand-large"><span className="brand-mark"><Utensils aria-hidden="true" size={27} /></span><span>میزینو<span className="brand-sub">همراه رستوران</span></span></div>
      <div className="login-story-copy"><span className="section-kicker">همراه تیم، کنار مشتری</span><h1>سفارش‌ها<br />همیشه در دسترس.</h1><p>از میز مشتری تا آماده‌شدن سفارش؛ کارهای روزمره رستوران را در یک اپ ساده پیش ببرید.</p></div>
      <div className="login-illustration" aria-hidden="true"><div className="illustration-ticket"><span className="ticket-line" /><span className="ticket-line short" /><div className="illustration-check"><Check size={32} /></div><span className="ticket-line" /><span className="ticket-line short" /></div><span className="illustration-dot one" /><span className="illustration-dot two" /></div>
      <p className="login-story-footer">اپ اختصاصی مدیر و تیم سالن</p>
    </section>
    <section className="login-form-section">
      <div className="login-form-wrap">
        <div className="mobile-brand brand"><span className="brand-mark"><Utensils aria-hidden="true" size={23} /></span><span>میزینو همراه</span></div>
        <div className="login-heading"><span className="eyebrow">خوش آمدید</span><h2>ورود به رستوران</h2><p>با حساب مدیر یا گارسون خود وارد شوید.</p></div>
        <form onSubmit={handleSubmit} className="form-stack">
          {error ? <Alert>{error}</Alert> : null}
          <fieldset className="server-fieldset"><legend><Server aria-hidden="true" size={16} />اتصال به رستوران</legend>
            <label htmlFor="server-address">آدرس سرور</label>
            <input autoComplete="url" id="server-address" dir="ltr" type="url" placeholder="http://192.168.1.10:3000" value={server} required onChange={event => { setServer(event.target.value); setConnected(false); }} disabled={busy} />
            <div className="server-test-row"><span>{connected ? <span className="text-success">سرور آماده است</span> : "آدرس سرور فعلی رستوران را وارد کنید."}</span><Button tone="quiet" busy={testing} disabled={busy} onClick={testServer}>{connected ? <Check aria-hidden="true" size={16} /> : null}بررسی اتصال</Button></div>
          </fieldset>
          <label htmlFor="login-email">ایمیل حساب<input id="login-email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" dir="ltr" value={email} onChange={event => setEmail(event.target.value)} required disabled={busy} placeholder="name@example.com" /></label>
          <div><label htmlFor="login-password">رمز عبور</label><div className="password-field"><input id="login-password" type={visible ? "text" : "password"} autoComplete="current-password" minLength={8} dir="ltr" value={password} onChange={event => setPassword(event.target.value)} required disabled={busy} /><button type="button" className="icon-button" aria-label={visible ? "پنهان کردن رمز" : "نمایش رمز"} onClick={() => setVisible(value => !value)}>{visible ? <EyeOff aria-hidden="true" size={20} /> : <Eye aria-hidden="true" size={20} />}</button></div></div>
          <Button type="submit" className="button-full button-tall" busy={busy}>ورود به اپ<ArrowLeft aria-hidden="true" size={18} /></Button>
        </form>
        <p className="login-footnote"><LockKeyhole aria-hidden="true" size={15} />محیط و امکانات بر اساس دسترسی حساب شما باز می‌شود.</p>
      </div>
    </section>
  </main>;
}
