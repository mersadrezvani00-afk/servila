"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  BarChart3,
  BellRing,
  BookOpen,
  ChefHat,
  ChevronDown,
  ClipboardList,
  ConciergeBell,
  Menu,
  Minus,
  Plus,
  ScanLine,
  ShoppingBag,
  Utensils,
  X,
} from "lucide-react";

import { BrandLogo } from "@/components/branding/brand-logo";
import type { PublicMenuCardStyle } from "@/lib/theme-options";
import styles from "./landing-page.module.css";

type DemoMenuItem = {
  id: string;
  name: string;
  description: string;
  price: number;
  image?: string;
};

const categories: { id: string; label: string; items: DemoMenuItem[] }[] = [
  {
    id: "food",
    label: "غذا",
    items: [
      { id: "steak", name: "استیک گریل", description: "با سبزیجات فصل", price: 680000, image: "/landing/grilled-steak.webp" },
      { id: "pasta", name: "پاستا آلفردو", description: "با سس خامه و قارچ", price: 420000, image: "/landing/alfredo-pasta.webp" },
    ],
  },
  {
    id: "drinks",
    label: "نوشیدنی",
    items: [
      { id: "mojito", name: "موهیتو", description: "لیمو و نعناع تازه", price: 160000, image: "/landing/mojito.webp" },
      { id: "mocha", name: "موکا", description: "اسپرسو، شیر و شکلات", price: 170000, image: "/landing/mocha.webp" },
    ],
  },
  {
    id: "dessert",
    label: "دسر",
    items: [
      { id: "chocolate", name: "کیک شکلاتی", description: "یک برش کیک با سس شکلات", price: 180000 },
      { id: "icecream", name: "بستنی وانیلی", description: "دو اسکوپ بستنی", price: 120000 },
    ],
  },
];

const allItems = categories.flatMap((category) => category.items);
const demoLayouts = [
  ["simple", "فهرستی"],
  ["carded", "کارتی"],
  ["image-first", "تصویرمحور"],
] as const satisfies ReadonlyArray<readonly [PublicMenuCardStyle, string]>;
const demoOrderStages = [
  { location: "پنل سالن", status: "سفارش میز ۰۸ دریافت شد", next: "ارسال به آشپزخانه" },
  { location: "صف آشپزخانه", status: "در حال آماده‌سازی", next: "سفارش آماده شد" },
  { location: "پنل سالن", status: "آمادهٔ تحویل به میز", next: "تحویل به مهمان" },
  { location: "پنل سالن", status: "سفارش نمونه تحویل شد", next: null },
] as const;
const formatNumber = (value: number) => value.toLocaleString("fa-IR");
const money = (value: number) => `${formatNumber(value)} تومان`;
const enamadCode = "vqglrTtpoxW0ZG4VswrcAdqYLAwHGhjE";
const enamadQuery = new URLSearchParams({ id: "9104535", Code: enamadCode }).toString();

const sectionLinks = [
  { href: "#features", label: "امکانات" },
  { href: "#how-it-works", label: "نحوهٔ کار" },
  { href: "/pricing", label: "تعرفه‌ها" },
  { href: "#questions", label: "پرسش‌ها" },
];

const features = [
  { icon: BookOpen, title: "ویرایش منو", text: "قیمت، تصویر، توضیحات و موجودی غذاها را در پنل به‌روز کنید." },
  { icon: ChefHat, title: "صف آشپزخانه", text: "سفارش‌های هر میز را ببینید و وضعیت آماده‌سازی یا تحویل را ثبت کنید." },
  { icon: BellRing, title: "درخواست گارسون", text: "درخواست مهمان را با شمارهٔ میز در پنل سالن دریافت کنید." },
  { icon: BarChart3, title: "گزارش فروش", text: "مبلغ فروش، تعداد سفارش‌ها و عملکرد آیتم‌های منو را در پنل ببینید." },
];

const steps = [
  { icon: ScanLine, title: "اسکن و انتخاب", text: "مهمان با اسکن کد روی میز، منو را در مرورگر باز می‌کند و آیتم‌های دلخواهش را انتخاب می‌کند." },
  { icon: ClipboardList, title: "ثبت سفارش", text: "جزئیات سفارش همراه با شمارهٔ میز به پنل رستوران می‌رسد." },
  { icon: ConciergeBell, title: "آماده‌سازی و تحویل", text: "آشپزخانه وضعیت آماده‌سازی را ثبت می‌کند و تیم سالن سفارش را به میز می‌رساند." },
];

const questions = [
  { title: "برای دیدن منو به نصب اپ نیاز است؟", answer: "خیر. مهمان با اسکن کد روی میز یا باز کردن لینک، منو را در مرورگر گوشی می‌بیند." },
  { title: "می‌توانم قیمت و موجودی آیتم‌ها را تغییر بدهم؟", answer: "بله. قیمت، تصویر، توضیحات و وضعیت موجودی را در پنل ویرایش کنید. تغییرات در منوی مهمان نمایش داده می‌شوند." },
  { title: "از کجا می‌فهمم سفارش برای کدام میز است؟", answer: "هر میز کد QR خودش را دارد. وقتی مهمان از طریق آن کد سفارش می‌دهد، شمارهٔ میز همراه سفارش در پنل ثبت می‌شود." },
  { title: "آشپزخانه سفارش‌ها را کجا می‌بیند؟", answer: "با فعال‌بودن سفارش‌گیری، تیم آشپزخانه سفارش‌ها را در صف آماده‌سازی می‌بیند و می‌تواند وضعیت هر سفارش را تغییر دهد." },
  { title: "امکان پرداخت حضوری و آنلاین هست؟", answer: "روش پرداخت را در تنظیمات رستوران تعیین می‌کنید. با فعال‌سازی درگاه، می‌توانید پرداخت آنلاین را در کنار پرداخت حضوری در اختیار مهمان بگذارید." },
];

function Brand({ language = "fa" }: { language?: "fa" | "en" }) {
  return (
    <Link href="/" className={styles.brand} aria-label="سرویلا، صفحهٔ اصلی">
      <BrandLogo language={language} decorative />
    </Link>
  );
}

type MenuPreviewProps = {
  activeCategory: string;
  onCategoryChange: (id: string) => void;
  cart: Record<string, number>;
  onAdd: (item: DemoMenuItem) => void;
  onCart: () => void;
  layout?: PublicMenuCardStyle;
};

function MenuPreview({ activeCategory, onCategoryChange, cart, onAdd, onCart, layout }: MenuPreviewProps) {
  const category = categories.find((item) => item.id === activeCategory) ?? categories[0];
  const count = Object.values(cart).reduce((sum, quantity) => sum + quantity, 0);

  return (
    <article className={styles.menuPreview} data-layout={layout} aria-label="منوی نمونهٔ کافه نارنج">
      <header className={styles.sampleHeader}>
        <span className={styles.sampleIcon}><Utensils aria-hidden="true" size={21} /></span>
        <div>
          <strong>کافه نارنج</strong>
          <small>منوی میز ۰۸</small>
        </div>
      </header>
      <div className={styles.categoryTabs} role="group" aria-label="دسته‌بندی نمونهٔ منو">
        {categories.map((item) => (
          <button key={item.id} type="button" aria-pressed={activeCategory === item.id} onClick={() => onCategoryChange(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      <ul className={styles.menuItems}>
        {category.items.map((item) => {
          const quantity = cart[item.id] ?? 0;
          return (
            <li className={styles.menuItem} key={item.id}>
              <span className={styles.menuThumb}>
                {item.image ? <Image src={item.image} alt="" width={layout === "image-first" ? 480 : 50} height={layout === "image-first" ? 176 : 50} /> : <Utensils aria-hidden="true" size={19} />}
              </span>
              <div className={styles.menuItemInfo}>
                <span>{item.name}</span>
                <small>{item.description}</small>
              </div>
              <div className={styles.menuPrice}><bdi>{formatNumber(item.price)}</bdi><small>تومان</small></div>
              <button
                className={styles.addButton}
                type="button"
                aria-label={`افزودن ${item.name}${quantity ? `، ${formatNumber(quantity)} عدد در سفارش` : ""}`}
                onClick={() => onAdd(item)}
              >
                <span>{quantity ? formatNumber(quantity) : <Plus aria-hidden="true" size={16} />}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <button className={styles.cartButton} type="button" onClick={onCart}>
        <ShoppingBag aria-hidden="true" size={16} />
        <span>مشاهدهٔ سفارش{count ? ` (${formatNumber(count)})` : ""}</span>
        <ArrowLeft aria-hidden="true" size={16} />
      </button>
    </article>
  );
}

export function LandingPage({
  isAuthenticated,
  demoQrSrc,
  initialDemoOpen,
}: {
  isAuthenticated: boolean;
  demoQrSrc: string;
  initialDemoOpen: boolean;
}) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState("food");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [demoView, setDemoView] = useState<"menu" | "cart" | "operations" | null>(initialDemoOpen ? "menu" : null);
  const [demoLayout, setDemoLayout] = useState<PublicMenuCardStyle>("carded");
  const [demoOrderStage, setDemoOrderStage] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dialogCloseRef = useRef<HTMLButtonElement>(null);
  const navToggleRef = useRef<HTMLButtonElement>(null);
  const isDemoOpen = demoView !== null;
  const startHref = isAuthenticated ? "/dashboard" : "/register";
  const startLabel = isAuthenticated ? "رفتن به پنل مدیریت" : "ساخت منوی دیجیتال";
  const cartItems = allItems.filter((item) => (cart[item.id] ?? 0) > 0);
  const total = cartItems.reduce((sum, item) => sum + item.price * cart[item.id], 0);
  const orderStage = demoOrderStages[demoOrderStage];
  const demoTitle = demoView === "cart" ? "سفارش نمونهٔ شما" : demoView === "operations" ? "مسیر سفارش نمونه" : "نمونهٔ منوی دیجیتال";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isDemoOpen || !dialog) return;

    dialog.showModal();
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = originalOverflow;
      if (dialog.open) dialog.close();
    };
  }, [isDemoOpen]);

  useEffect(() => {
    if (demoView) dialogCloseRef.current?.focus();
  }, [demoView]);

  useEffect(() => {
    if (!mobileNavOpen) return;

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileNavOpen(false);
        navToggleRef.current?.focus();
      }
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileNavOpen]);

  function changeQuantity(item: DemoMenuItem, delta: number) {
    setCart((current) => ({ ...current, [item.id]: Math.max(0, (current[item.id] ?? 0) + delta) }));
    setAnnouncement(`یک ${item.name} ${delta > 0 ? "به سفارش نمونه اضافه شد" : "از سفارش نمونه کم شد"}.`);
  }

  const menuProps = {
    activeCategory,
    onCategoryChange: setActiveCategory,
    cart,
    onAdd: (item: DemoMenuItem) => changeQuantity(item, 1),
    onCart: () => setDemoView("cart"),
  };

  return (
    <div className={`landing-scope ${styles.landing}`}>
      <a className={styles.skipLink} href="#main-content">رفتن به محتوای اصلی</a>
      <header className={styles.header}>
        <div className={`${styles.container} ${styles.headerInner}`}>
          <Brand />
          <nav className={styles.desktopNav} aria-label="منوی اصلی">
            {sectionLinks.map(({ href, label }) => <Link key={href} href={href}>{label}</Link>)}
          </nav>
          <div className={styles.headerActions}>
            {!isAuthenticated ? <Link className={styles.signIn} href="/sign-in">ورود</Link> : null}
            <Link className={styles.primaryButton} href={startHref}>{isAuthenticated ? "پنل مدیریت" : "ساخت منو"}</Link>
          </div>
          <button
            ref={navToggleRef}
            className={styles.navToggle}
            type="button"
            aria-label={mobileNavOpen ? "بستن منوی اصلی" : "باز کردن منوی اصلی"}
            aria-controls="home-mobile-navigation"
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen((open) => !open)}
          >
            {mobileNavOpen ? <X aria-hidden="true" size={21} /> : <Menu aria-hidden="true" size={21} />}
          </button>
        </div>
        <nav id="home-mobile-navigation" className={styles.mobileNav} aria-label="منوی موبایل" hidden={!mobileNavOpen}>
          <div className={styles.container}>
            {sectionLinks.map(({ href, label }) => <Link key={href} href={href} onClick={() => setMobileNavOpen(false)}>{label}</Link>)}
            {!isAuthenticated ? <Link href="/sign-in">ورود</Link> : null}
          </div>
        </nav>
      </header>

      <main id="main-content">
        <section className={styles.hero} aria-labelledby="home-heading">
          <div className={`${styles.container} ${styles.heroInner}`}>
            <div className={styles.heroCopy}>
              <h1 id="home-heading">منوی دیجیتال،<br />سفارش از میز</h1>
              <p>مهمان با اسکن کد روی میز منو را می‌بیند و سفارش می‌دهد. تیم سالن و آشپزخانه سفارش‌ها را از یک پنل پیگیری می‌کنند.</p>
              <div className={styles.heroActions}>
                <Link className={styles.primaryButton} href={startHref}>{startLabel}<ArrowLeft aria-hidden="true" size={17} /></Link>
                <button className={styles.secondaryButton} type="button" onClick={() => setDemoView("menu")}>دیدن منوی نمونه</button>
              </div>
            </div>
            <div className={styles.productStage} id="sample-menu">
              <button className={styles.qrPanel} type="button" aria-label="باز کردن منوی نمونهٔ میز ۰۸" onClick={() => setDemoView("menu")}>
                <span className={styles.qrImage}><Image src={demoQrSrc} alt="" width={88} height={88} unoptimized /></span>
                <strong>میز ۰۸</strong>
                <small>اسکن منو</small>
              </button>
              <MenuPreview {...menuProps} />
            </div>
          </div>
        </section>

        <section className={`${styles.container} ${styles.features}`} id="features" aria-labelledby="features-heading">
          <h2 id="features-heading">ابزارهای سالن و آشپزخانه</h2>
          <p>از به‌روزرسانی منو تا گزارش فروش، کارهای روزمرهٔ رستوران را در یک پنل انجام دهید.</p>
          <ul className={styles.featureGrid}>
            {features.map(({ icon: Icon, title, text }) => (
              <li className={styles.feature} key={title}>
                <span className={styles.featureIcon}><Icon aria-hidden="true" size={20} /></span>
                <div><h3>{title}</h3><p>{text}</p></div>
              </li>
            ))}
          </ul>
        </section>

        <section className={`${styles.container} ${styles.workflow}`} id="how-it-works" aria-labelledby="workflow-heading">
          <h2 id="workflow-heading">از اسکن تا تحویل</h2>
          <ol className={styles.steps}>
            {steps.map(({ icon: Icon, title, text }) => (
              <li className={styles.step} key={title}>
                <span className={styles.featureIcon}><Icon aria-hidden="true" size={19} /></span>
                <div><h3>{title}</h3><p>{text}</p></div>
              </li>
            ))}
          </ol>
        </section>

        <section className={`${styles.container} ${styles.faq}`} id="questions" aria-labelledby="faq-heading">
          <h2 id="faq-heading">پرسش‌های متداول</h2>
          <div className={styles.faqList}>
            {questions.map(({ title, answer }, index) => (
              <details key={title} open={index === 0}>
                <summary><span>{title}</span><ChevronDown aria-hidden="true" size={18} /></summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section className={`${styles.container} ${styles.finalCta}`} aria-labelledby="start-heading">
          <div className={styles.finalCtaInner}>
            <div><h2 id="start-heading">منوی رستورانتان را بسازید</h2><p>آیتم‌ها را اضافه کنید و منو را با لینک یا کد QR در اختیار مهمان‌ها بگذارید.</p></div>
            <Link className={styles.primaryButton} href={startHref}>{startLabel}<ArrowLeft aria-hidden="true" size={17} /></Link>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={`${styles.container} ${styles.footerInner}`}>
          <div className={styles.footerBrand}><Brand language="en" /><p>منوی دیجیتال و سفارش‌گیری رستوران</p></div>
          <nav aria-label="پیوندهای پایین صفحه">
            <Link href="/restaurants">رستوران‌ها و کافه‌ها</Link>
            <Link href="/guide">راهنما و تماس</Link>
            <Link href="/app">اپ کارکنان</Link>
            <Link href="/privacy">حریم خصوصی</Link>
            <Link href="/terms">شرایط استفاده</Link>
            <a href="#questions">پرسش‌ها</a>
            <Link href={isAuthenticated ? "/dashboard" : "/sign-in"}>{isAuthenticated ? "پنل مدیریت" : "ورود"}</Link>
          </nav>
          <a
            className={styles.footerSeal}
            href={`https://trustseal.enamad.ir/?${enamadQuery}`}
            referrerPolicy="origin"
            rel="noopener"
            target="_blank"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- The issuer receives the site's origin from the browser. */}
            <img
              {...{ code: enamadCode }}
              alt="استعلام نماد اعتماد الکترونیکی سرویلا"
              referrerPolicy="origin"
              src={`https://trustseal.enamad.ir/logo.aspx?${enamadQuery}`}
            />
          </a>
        </div>
      </footer>

      <span className={styles.srOnly} role="status">{!isDemoOpen ? announcement : ""}</span>
      <dialog
        ref={dialogRef}
        className={styles.demoDialog}
        aria-labelledby="demo-title"
        aria-describedby="demo-notice"
        onCancel={(event) => {
          event.preventDefault();
          setDemoView(null);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) setDemoView(null);
        }}
      >
        <div className={styles.dialogBody}>
          <div className={styles.dialogHeader}>
            <h2 id="demo-title">{demoTitle}</h2>
            <button ref={dialogCloseRef} className={styles.iconButton} type="button" aria-label="بستن پیش‌نمایش" onClick={() => setDemoView(null)}>
              <X aria-hidden="true" size={19} />
            </button>
          </div>
          <p id="demo-notice" className={styles.demoNotice}>سفارش این دمو فقط در همین پیش‌نمایش ثبت می‌شود.</p>
          <span className={styles.srOnly} role="status">{isDemoOpen ? announcement : ""}</span>
          {demoView === "menu" ? (
            <>
              <div className={`${styles.categoryTabs} ${styles.demoLayouts}`} role="group" aria-label="چیدمان منوی نمونه">
                {demoLayouts.map(([layout, label]) => (
                  <button key={layout} type="button" aria-pressed={demoLayout === layout} onClick={() => setDemoLayout(layout)}>{label}</button>
                ))}
              </div>
              <MenuPreview {...menuProps} layout={demoLayout} />
            </>
          ) : demoView === "operations" ? (
            <section className={styles.demoOperations} aria-label="وضعیت سفارش نمونه">
              <div role="status">
                <span>{orderStage.location}</span>
                <h3>{orderStage.status}</h3>
              </div>
              <ul>
                {cartItems.map(item => <li key={item.id}>{item.name} × {formatNumber(cart[item.id])}</li>)}
              </ul>
              {orderStage.next ? (
                <button className={styles.primaryButton} type="button" onClick={() => setDemoOrderStage(stage => Math.min(stage + 1, demoOrderStages.length - 1))}>{orderStage.next}</button>
              ) : (
                <><Link className={styles.primaryButton} href={isAuthenticated ? "/dashboard" : "/register?source=demo"}>{startLabel}</Link>
                <Link href="/guide">راهنمای راه‌اندازی و تماس</Link>
                <button className={styles.secondaryButton} type="button" onClick={() => { setCart({}); setDemoOrderStage(0); setDemoView("menu"); }}>شروع دوبارهٔ دمو</button></>
              )}
            </section>
          ) : (
            <div className={styles.cartContents}>
              {cartItems.length ? (
                <>
                  <ul>
                    {cartItems.map((item) => (
                      <li key={item.id}>
                        <div><span>{item.name}</span><small>{money(item.price * cart[item.id])}</small></div>
                        <div className={styles.quantityControls}>
                          <button className={styles.iconButton} type="button" aria-label={`افزودن یک ${item.name}`} onClick={() => changeQuantity(item, 1)}>
                            <Plus aria-hidden="true" size={19} />
                          </button>
                          <span aria-label="تعداد">{formatNumber(cart[item.id])}</span>
                          <button className={styles.iconButton} type="button" aria-label={`کم‌کردن یک ${item.name}`} onClick={() => changeQuantity(item, -1)}>
                            <Minus aria-hidden="true" size={19} />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <p className={styles.cartTotal}><span>جمع سفارش نمونه</span><strong>{money(total)}</strong></p>
                  <button className={styles.primaryButton} type="button" onClick={() => { setDemoOrderStage(0); setDemoView("operations"); }}>ثبت سفارش نمونه</button>
                </>
              ) : <p className={styles.emptyCart}>هنوز آیتمی انتخاب نکرده‌اید. از منوی نمونه شروع کنید.</p>}
              <button className={styles.secondaryButton} type="button" onClick={() => setDemoView("menu")}>
                بازگشت به منو<ArrowLeft aria-hidden="true" size={17} />
              </button>
            </div>
          )}
        </div>
      </dialog>
    </div>
  );
}
