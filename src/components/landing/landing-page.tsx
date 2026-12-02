"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft, BarChart3, BellRing, ChefHat, CircleCheck, ClipboardList, ConciergeBell,
  CookingPot, Layers, Menu, Minus, Monitor, Plus, QrCode, ReceiptText,
  ShoppingCart, Utensils, X,
} from "lucide-react";

import styles from "./landing-page.module.css";

type DemoMenuItem = { id: string; name: string; price: number; image: string | null };

const categories: { id: string; label: string; items: DemoMenuItem[] }[] = [
  { id: "food", label: "غذا", items: [
    { id: "steak", name: "استیک گوشت", price: 680000, image: "/landing/grilled-steak.webp" },
    { id: "pasta", name: "پاستا آلفردو", price: 420000, image: "/landing/alfredo-pasta.webp" },
  ] },
  { id: "drinks", label: "نوشیدنی", items: [
    { id: "mojito", name: "موهیتو", price: 160000, image: "/landing/mojito.webp" },
    { id: "mocha", name: "موکا", price: 170000, image: "/landing/mocha.webp" },
  ] },
  { id: "dessert", label: "دسر", items: [
    { id: "chocolate", name: "کیک شکلاتی", price: 180000, image: null },
    { id: "icecream", name: "بستنی وانیلی", price: 120000, image: null },
  ] },
];
const allItems = categories.flatMap((category) => category.items);
const formatNumber = (value: number) => value.toLocaleString("fa-IR");
const money = (value: number) => `${formatNumber(value)} تومان`;
const steps = [
  { number: "۱", icon: QrCode, title: "اسکن و انتخاب", text: "مهمان منو را روی گوشی می‌بیند." },
  { number: "۲", icon: ConciergeBell, title: "ثبت سفارش", text: "سفارش با شماره میز ثبت می‌شود." },
  { number: "۳", icon: CookingPot, title: "آماده‌سازی و تحویل", text: "تیم شما مراحل سفارش را دنبال می‌کند." },
];
const features = [
  { icon: ReceiptText, title: "منویی که همیشه به‌روز است", text: "قیمت، تصویر و موجودی را از پنل تغییر دهید." },
  { icon: BellRing, title: "درخواست مهمان، کنار سفارش‌ها", text: "درخواست گارسون را همراه با شماره میز ببینید." },
  { icon: BarChart3, title: "گزارش برای تصمیم‌های بهتر", text: "فروش و سفارش‌ها را در پنل مدیریت دنبال کنید." },
];
const questions = [
  { title: "مهمان برای دیدن منو به نصب اپ نیاز دارد؟", answer: "خیر؛ منو با اسکن کد یا بازکردن لینک در مرورگر نمایش داده می‌شود." },
  { title: "می‌توانم قیمت‌ها و آیتم‌های منو را تغییر بدهم؟", answer: "بله؛ قیمت، تصویر، توضیحات و موجودی آیتم‌ها را در پنل مدیریت ویرایش می‌کنید و تغییرات در منوی مهمان نمایش داده می‌شود." },
  { title: "آیا سفارش‌ها در آشپزخانه هم نمایش داده می‌شوند؟", answer: "بله؛ با فعال‌کردن سفارش‌گیری، تیم آشپزخانه سفارش‌های ثبت‌شده را می‌بیند و وضعیت آماده‌سازی آن‌ها را تغییر می‌دهد." },
];

function Brand() {
  return <Link href="/" className={styles.brand} aria-label="میزینو، صفحه اصلی">
    <span className={styles.brandMark}><Utensils aria-hidden="true" /></span><span>میزینو</span>
  </Link>;
}

function OrderRows({ extended = false }: { extended?: boolean }) {
  const orders = [
    { table: "۰۸", item: "استیک گوشت × ۱", status: "در حال آماده‌سازی", kind: "preparing" },
    { table: "۱۲", item: "پاستا آلفردو × ۲", status: "آماده تحویل", kind: "ready" },
    ...(extended ? [{ table: "۰۵", item: "برگر ویژه × ۱", status: "ثبت شده", kind: "new" }] : []),
  ];
  return <div className={styles.orderRows}>{orders.map((order) => <div className={styles.orderRow} key={order.table}>
    <ReceiptText className={styles.orderReceipt} aria-hidden="true" />
    <div className={styles.orderInfo}><span>میز {order.table}</span><small>{order.item}</small></div>
    <span className={`${styles.orderStatus} ${styles[order.kind]}`}>
      {order.kind === "ready" ? <CircleCheck aria-hidden="true" /> : order.kind === "preparing" ? <CookingPot aria-hidden="true" /> : <span className={styles.statusDot} />}{order.status}
    </span>
  </div>)}</div>;
}

type MenuPreviewProps = {
  activeCategory: string;
  onCategoryChange: (id: string) => void;
  cart: Record<string, number>;
  onAdd: (id: string) => void;
  onCart: () => void;
};

function MenuPreview({ activeCategory, onCategoryChange, cart, onAdd, onCart }: MenuPreviewProps) {
  const category = categories.find((item) => item.id === activeCategory) ?? categories[0];
  const count = Object.values(cart).reduce((sum, quantity) => sum + quantity, 0);
  return <div className={styles.menuPreview} dir="rtl">
    <div className={styles.menuCover}>
      <Image src="/landing/grilled-steak.webp" alt="استیک گریل‌شده با سبزیجات تازه" fill priority sizes="(max-width: 600px) 280px, (max-width: 1100px) 300px, 380px" />
      <span className={styles.restaurantIcon}><ConciergeBell aria-hidden="true" /></span><p>کافه رستوران نارنج</p>
    </div>
    <div className={styles.menuBody}>
      <div className={styles.categoryTabs} role="group" aria-label="دسته‌بندی نمونه منو">{categories.map((item) => <button key={item.id} type="button" aria-pressed={activeCategory === item.id} onClick={() => onCategoryChange(item.id)}>{item.label}</button>)}</div>
      <ul className={styles.menuItems}>{category.items.map((item) => <li className={styles.menuItem} key={item.id}>
        {item.image ? <div className={styles.menuThumb}><Image src={item.image} alt={item.name} fill sizes="90px" /></div> : null}
        <div className={styles.menuItemInfo}><span>{item.name}</span><small>{money(item.price)}</small></div>
        <button className={styles.addButton} type="button" aria-label={`افزودن ${item.name}${cart[item.id] ? `، ${formatNumber(cart[item.id])} عدد در سفارش` : ""}`} onClick={() => onAdd(item.id)}><Plus aria-hidden="true" /><span>{cart[item.id] ? formatNumber(cart[item.id]) : "افزودن"}</span></button>
      </li>)}</ul>
      <button className={styles.cartButton} type="button" onClick={onCart}><ShoppingCart aria-hidden="true" /><span>مشاهده سفارش{count ? ` (${formatNumber(count)})` : ""}</span><ArrowLeft aria-hidden="true" /></button>
    </div>
  </div>;
}

export function LandingPage({ isAuthenticated }: { isAuthenticated: boolean }) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState("food");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [demoView, setDemoView] = useState<"menu" | "cart" | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const isDemoOpen = demoView !== null;
  const startHref = isAuthenticated ? "/dashboard" : "/register";
  const cartItems = allItems.filter((item) => (cart[item.id] ?? 0) > 0);
  const total = cartItems.reduce((sum, item) => sum + item.price * cart[item.id], 0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isDemoOpen || !dialog) return;
    dialog.showModal();
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = originalOverflow; if (dialog.open) dialog.close(); };
  }, [isDemoOpen]);

  useEffect(() => {
    if (demoView) dialogRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [demoView]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMobileNavOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileNavOpen]);

  const addItem = (id: string) => {
    setCart((current) => ({ ...current, [id]: (current[id] ?? 0) + 1 }));
    setAnnouncement(`${allItems.find((item) => item.id === id)?.name ?? "آیتم"} به سفارش نمونه اضافه شد.`);
  };
  const removeItem = (id: string) => setCart((current) => ({ ...current, [id]: Math.max(0, (current[id] ?? 0) - 1) }));
  const menuProps = { activeCategory, onCategoryChange: setActiveCategory, cart, onAdd: addItem, onCart: () => setDemoView("cart") };

  return <div className={`landing-scope ${styles.landing}`} dir="rtl">
    <a className={styles.skipLink} href="#main-content">رفتن به محتوای اصلی</a>
    <header className={styles.header}><div className={`${styles.container} ${styles.headerInner}`}>
      <Brand />
      <nav className={styles.desktopNav} aria-label="منوی اصلی"><a href="#features">امکانات</a><a href="#how-it-works">نحوه کار</a><a href="#questions">پرسش‌های متداول</a></nav>
      <div className={styles.headerActions}><Link className={styles.signIn} href={isAuthenticated ? "/dashboard" : "/sign-in"}>{isAuthenticated ? "پنل مدیریت" : "ورود"}</Link><Link className={styles.primaryButton} href={startHref}>{isAuthenticated ? "رفتن به پنل مدیریت" : "ساخت منوی دیجیتال"}</Link></div>
      <button className={styles.navToggle} type="button" aria-label={mobileNavOpen ? "بستن منو" : "بازکردن منو"} aria-controls="home-mobile-navigation" aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen((open) => !open)}>{mobileNavOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}</button>
    </div>{mobileNavOpen ? <nav id="home-mobile-navigation" className={styles.mobileNav} aria-label="منوی موبایل" onClick={() => setMobileNavOpen(false)}><a href="#features">امکانات</a><a href="#how-it-works">نحوه کار</a><a href="#questions">پرسش‌های متداول</a><Link href={isAuthenticated ? "/dashboard" : "/sign-in"}>{isAuthenticated ? "پنل مدیریت" : "ورود"}</Link><Link className={styles.primaryButton} href={startHref}>ساخت منوی دیجیتال</Link></nav> : null}</header>

    <main id="main-content">
      <section className={`${styles.container} ${styles.hero}`} aria-labelledby="home-heading">
        <div className={styles.heroCopy}>
          <p className={styles.eyebrow}>برای رستوران‌ها و کافه‌ها</p>
          <h1 id="home-heading">منوی شما، دیجیتال<span>مدیریت شما، ساده‌تر</span></h1>
          <p className={styles.heroDescription}>از دیدن منو تا ثبت سفارش؛ مهمان، سالن و آشپزخانه را در یک مسیر هماهنگ کنید.</p>
          <div className={styles.heroActions}><Link className={styles.primaryButton} href={startHref}>ساخت منوی دیجیتال<ArrowLeft aria-hidden="true" /></Link><button className={styles.secondaryButton} type="button" onClick={() => setDemoView("menu")}>مشاهده نمونه منو</button></div>
          <p className={styles.heroNote}>بدون نیاز به نصب اپ برای مهمان</p>
        </div>
        <div className={styles.productStage} id="sample-menu" aria-label="پیش‌نمایش تعاملی محصول"><span className={styles.previewLabel}><Layers aria-hidden="true" />پیش‌نمایش محصول</span><div className={styles.kitchenPreview} dir="rtl"><div className={styles.previewHeading}><ChefHat aria-hidden="true" /><span>سفارش‌های آشپزخانه</span></div><OrderRows /></div><div className={styles.customerPreview}><MenuPreview {...menuProps} /></div></div>
      </section>

      <div className={`${styles.container} ${styles.benefitStrip}`} aria-label="امکانات اصلی"><div><ReceiptText aria-hidden="true" /><span>منوی همیشه به‌روز</span></div><div><QrCode aria-hidden="true" /><span>سفارش مستقیم از میز</span></div><div><ChefHat aria-hidden="true" /><span>هماهنگی سالن و آشپزخانه</span></div></div>

      <section className={`${styles.container} ${styles.workflow}`} id="how-it-works" aria-labelledby="workflow-heading"><h2 id="workflow-heading">هر سفارش، یک مسیر روشن</h2><p className={styles.sectionDescription}>از انتخاب مهمان تا آماده‌شدن سفارش</p><ol className={styles.steps}>{steps.map(({ number, icon: Icon, title, text }) => <li key={number}><div className={styles.stepIcon}><span className={styles.stepNumber}>{number}</span><span><Icon aria-hidden="true" /></span></div><h3>{title}</h3><p>{text}</p></li>)}</ol></section>

      <section className={styles.features} id="features" aria-labelledby="features-heading"><div className={`${styles.container} ${styles.featureGrid}`}>
        <div className={styles.featureCopy}><p className={styles.eyebrow}>همه‌چیز در یک نگاه</p><h2 id="features-heading">تیم هماهنگ‌تر، مهمان آسوده‌تر</h2><ul className={styles.featureList}>{features.map(({ icon: Icon, title, text }) => <li key={title}><span className={styles.featureIcon}><Icon aria-hidden="true" /></span><div><h3>{title}</h3><p>{text}</p></div></li>)}</ul></div>
        <div className={styles.managementStage}><Image className={styles.tabletop} src="/landing/restaurant-tabletop.webp" alt="" fill sizes="(max-width: 760px) 100vw, 50vw" /><span className={styles.managementLabel}><Monitor aria-hidden="true" />نمای نمونه پنل مدیریت</span><div className={styles.managementPanel}><div className={styles.previewHeading}><ClipboardList aria-hidden="true" /><span>سفارش‌های امروز</span></div><OrderRows extended /></div></div>
      </div></section>

      <section className={`${styles.container} ${styles.faq}`} id="questions" aria-labelledby="faq-heading"><h2 id="faq-heading">پیش از شروع</h2><div className={styles.faqList}>{questions.map((question, index) => <details key={question.title} open={index === 0} className={styles.faqItem}><summary><span>{question.title}</span><Plus className={styles.faqPlus} aria-hidden="true" /><Minus className={styles.faqMinus} aria-hidden="true" /></summary><p>{question.answer}</p></details>)}</div></section>

      <section className={styles.finalCta} aria-labelledby="start-heading"><div className={`${styles.container} ${styles.finalCtaInner}`}><div><h2 id="start-heading">منوی بعدی شما، یک لینک است.</h2><p>منوی رستوران یا کافه‌تان را بسازید و در اختیار مهمان‌ها بگذارید.</p></div><Link className={styles.primaryButton} href={startHref}>ساخت منوی دیجیتال<ArrowLeft aria-hidden="true" /></Link></div></section>
    </main>

    <footer className={`${styles.container} ${styles.footer}`}><div><Brand /><p>منوی دیجیتال و مدیریت سفارش رستوران</p></div><nav aria-label="پیوندهای پایین صفحه"><a href="#features">امکانات</a><Link href={isAuthenticated ? "/dashboard" : "/sign-in"}>{isAuthenticated ? "پنل مدیریت" : "ورود"}</Link></nav></footer>

    <span className={styles.srOnly} role="status" aria-live="polite">{announcement}</span>
    <dialog ref={dialogRef} className={styles.demoDialog} aria-labelledby="demo-title" onClose={() => setDemoView(null)} onClick={(event) => { if (event.target === event.currentTarget) setDemoView(null); }}>
      <div className={styles.dialogHeader}><h2 id="demo-title">{demoView === "cart" ? "سفارش نمونه شما" : "نمونه منوی دیجیتال"}</h2><button className={styles.iconButton} type="button" aria-label="بستن پیش‌نمایش" onClick={() => setDemoView(null)}><X aria-hidden="true" /></button></div>
      <p className={styles.demoNotice}>این منو نمونه است و سفارشی برای رستوران ثبت نمی‌شود.</p>
      {demoView === "menu" ? <MenuPreview {...menuProps} /> : <div className={styles.cartContents}>
        {cartItems.length ? <><ul>{cartItems.map((item) => <li key={item.id}><div><span>{item.name}</span><small>{money(item.price * cart[item.id])}</small></div><div className={styles.quantityControls}><button className={styles.iconButton} type="button" aria-label={`افزودن یک ${item.name}`} onClick={() => addItem(item.id)}><Plus aria-hidden="true" /></button><span aria-label="تعداد">{formatNumber(cart[item.id])}</span><button className={styles.iconButton} type="button" aria-label={`کم‌کردن یک ${item.name}`} onClick={() => removeItem(item.id)}><Minus aria-hidden="true" /></button></div></li>)}</ul><p className={styles.cartTotal}><span>جمع سفارش نمونه</span><span>{money(total)}</span></p></> : <p className={styles.emptyCart}>هنوز چیزی انتخاب نکرده‌اید؛ از منوی نمونه شروع کنید.</p>}
        <button className={styles.secondaryButton} type="button" onClick={() => setDemoView("menu")}>بازگشت به منو<ArrowLeft aria-hidden="true" /></button>
      </div>}
    </dialog>
  </div>;
}
