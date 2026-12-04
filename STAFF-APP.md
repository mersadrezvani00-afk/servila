# سرویلا همراه؛ اپ مستقل مدیر و گارسون

اپ در `apps/staff-app` پروژه، وابستگی‌ها، رابط و خروجی مستقل دارد. Android با
Capacitor رابط ساخته‌شده را داخل APK نگه می‌دارد؛ `server.url` تنظیم نشده است.
نسخه iOS یک PWA مستقل از همین پروژه است. صفحه‌های داشبورد Next.js داخل اپ باز
نمی‌شوند. اپ فقط از JSON API در `/api/staff-app/v1` با Bearer token استفاده می‌کند.

تنها سرور فعلی با Prisma و `DATABASE_URL` فعلی به دیتابیس وصل است؛ دیتابیس یا
migration تازه‌ای برای اپ اضافه نشده. حساب‌ها، منو و سفارش‌ها مشترک‌اند. ثبت
سفارش و تغییر وضعیت در وب و API از منطق مشترک `restaurant-pos-actions.ts` و
`restaurant-order-actions.ts` استفاده می‌کنند. Prisma، secret، رمز دیتابیس،
کوکی ورود سایت و Server Action وارد اپ نمی‌شوند.

## اجرای محلی

PostgreSQL و Redis سرویلا را با `docker compose up -d --wait` اجرا کنید. در دو ترمینال از ریشه مخزن:

```powershell
npm run dev:lan
```

```powershell
npm run app:install
npm run app:dev
```

اپ مستقل `http://127.0.0.1:5174` و سرور API و پلتفرم فعلی
`http://127.0.0.1:3101` هستند. در فرم اپ، آدرس سرور `http://127.0.0.1:3101` است.
برای پیش‌نمایش خروجی واقعی PWA، به جای `app:dev` دستورات زیر را اجرا کنید:

```powershell
npm run app:build:local
npm run app:preview
```

برای گوشی، فرانت‌اند را با `npm --prefix apps/staff-app run dev -- --host 0.0.0.0` اجرا کنید و هر دو دستگاه را به یک شبکه وصل کنید. به جای localhost، IP وای‌فای
کامپیوتر را بگذارید؛ برای مثال اپ `http://192.168.1.10:5174` و آدرس سرور داخل
اپ `http://192.168.1.10:3101`. روی سرور origin دقیق را مجاز و سرور را restart کنید:

```dotenv
STAFF_APP_ALLOWED_ORIGINS="http://192.168.1.10:5174"
STAFF_APP_URL="http://192.168.1.10:5174"
```

پورت‌های لازم باید در فایروال شبکه خصوصی قابل دسترس باشند. ورود API به تغییر
`AUTH_URL` نیاز ندارد. localhost روی گوشی به خود گوشی اشاره می‌کند.

## حساب و امکانات

حساب‌های `User` و عضویت `RestaurantUser` فعلی استفاده می‌شوند؛ رمز قبلی تغییر
نمی‌کند. نقش `RESTAURANT_OWNER` محیط مدیر و `STAFF` محیط گارسون را باز می‌کند.
`KITCHEN_STAFF` و مدیر کل پلتفرم بدون عضویت مناسب، نقش مدیر یا گارسون نیستند.

گارسون: انتخاب میز، منوی قابل جست‌وجو، سایز و افزودنی، یادداشت آشپزخانه، ثبت
سفارش، وضعیت آماده‌سازی، تحویل و رسیدگی به درخواست مشتری. سفارش گارسون همیشه
`DINE_IN` و `UNPAID` است؛ تحویل به معنی تسویه نیست.

مدیر: نمای کلی سفارش‌ها و دریافت امروز، مراحل سفارش، دریافت نقدی/کارتخوان کامل
یا جزئی، تغییر نام/قیمت/موجودی منو، افزودن غذا و دسته، مدیریت میز و ساخت و تنظیم
دسترسی گارسون. پیش‌فرض حساب گارسون جدید فقط ثبت سفارش است. صورتحساب‌های
تفکیک‌شده از صندوق فعلی تسویه می‌شوند؛ اپ دریافت مستقیم برای آن‌ها نشان نمی‌دهد.
ابزارهای پیشرفته مثل طراحی منو، دستور موجودی و تنظیم درگاه همچنان در پلتفرم‌اند.

نقش، عضویت، رمز، فعال بودن حساب و مجوزها در هر درخواست از دیتابیس بررسی
می‌شوند. tenant از توکن تعیین می‌شود. توکن ۸ ساعت اعتبار دارد؛ خروج و تغییر
رستوران، توکن قبلی را روی سرور لغو می‌کند. Redis فعلی برای نشست، محدودیت ورود و
رویداد زنده استفاده می‌شود؛ نبود سرویس نشست در production باعث رد درخواست است.
SSE تغییر را اعلام می‌کند و اپ JSON تازه می‌گیرد؛ fallback و اتصال مجدد هم دارد.

## APK مستقل

پیش‌نیاز: Node.js، JDK 21، Android SDK platform 36 و build-tools 35 یا جدیدتر.
JDK همراه Android Studio خودکار پیدا می‌شود؛ در غیر این صورت `JAVA_HOME` و
`ANDROID_HOME` را تنظیم کنید. ابتدا `npm run app:install` اجرا شود.

```powershell
npm run android:apk:local
```

خروجی امضاشده آزمایشی `output/android/servila-companion-local-debug.apk` است؛
HTTP محلی را می‌پذیرد. رابط از داخل خود APK باز می‌شود و فقط JSON از سرور می‌آید.
حداقل Android 7 (API 24) است. آدرس سرور در فرم ورود قابل تنظیم است.

```powershell
npm run android:apk -- -ServerUrl 'https://api.example.com'
```

بدون keystore اختصاصی خروجی debug است. برای release با کلید خودتان:

```powershell
$env:ANDROID_KEYSTORE_PASSWORD = 'your-keystore-password'
$env:ANDROID_KEY_PASSWORD = 'your-key-password'
npm run android:apk -- -ServerUrl 'https://api.example.com' -KeystorePath 'C:\secure\mizino.jks' -KeyAlias 'mizino'
```

Release فقط HTTPS می‌پذیرد و `servila-companion-release.apk` تولید می‌کند. کلید
debug در `output/android/debug.keystore` حفظ می‌شود تا به‌روزرسانی امضا یکسان
داشته باشد. کلید و رمزها را commit نکنید. اسکریپت امضا، فایل‌های رابط داخل APK
و hash خروجی را بررسی می‌کند و فایل JSON مشخصات ساخت می‌نویسد.

مخزن پیش‌فرض Gradle رسمی است. اگر Google Maven از شبکه قابل دسترس نیست، mirror
را با متغیر اختیاری `MIZINO_GOOGLE_MAVEN_MIRROR` مشخص کنید. در این محیط
`https://maven.aliyun.com/repository/google` برای ساخت استفاده شد؛ در اپ قرار نمی‌گیرد.

## iOS PWA و استقرار مستقل

`npm run app:build` خروجی ایستا را در `apps/staff-app/dist` می‌سازد. برای نگهداری
خروجی انتشار جدا از پیش‌نمایش محلی، `npm run app:build:pwa` خروجی HTTPS را در
`apps/staff-app/dist-pwa` می‌سازد. آن را روی
origin مستقل HTTPS مثل `https://staff.example.com` میزبانی کنید. fallback
ناوبری به `index.html` برسد؛ `index.html` و `sw.js` cache طولانی نداشته باشند.
آدرس API HTTPS را در ورود وارد کنید یا هنگام build متغیر عمومی `VITE_API_URL`
بگذارید. هرگز secret در متغیرهای VITE نگذارید. روی سرور:

```dotenv
STAFF_APP_ALLOWED_ORIGINS="https://staff.example.com"
STAFF_APP_URL="https://staff.example.com"
STAFF_APP_TOKEN_SECRET="an-independent-random-secret-of-at-least-32-characters"
```

Secret مستقل اختیاری است؛ در نبود آن کلید مخصوص اپ از `AUTH_SECRET` با طول
حداقل ۳۲ کاراکتر مشتق می‌شود. برای چند origin از کاما استفاده کنید؛ wildcard نداریم.

در Safari آیفون آدرس خود اپ را باز و Share → Add to Home Screen را انتخاب
کنید. manifest، آیکون، standalone، RTL و safe area آماده‌اند. HTTP روی IP محلی
برای Service Worker و تست نصب واقعی PWA کافی نیست؛ HTTPS با گواهی مورد اعتماد
دستگاه لازم است. مشاهده نسخه مرورگر با HTTP محلی ممکن است.

Service Worker فقط فایل‌های عمومی رابط را cache می‌کند؛ API و POST cache
نمی‌شوند. رمز ذخیره نمی‌شود؛ توکن و آدرس سرور در فضای محلی اپ‌اند. پیش‌نویس در
حافظه صفحه است و با بستن/بارگذاری دوباره از بین می‌رود. پس از خطای مبهم شبکه،
سبد و کلید درخواست ثابت می‌مانند تا retry سفارش دوم نسازد. تا تأیید سرور، موفقیت
نشان داده نمی‌شود. ثبت آفلاین و صف ارسال خودکار نداریم.

## بررسی

```powershell
npm run build
npm run app:build
npm run app:test
node --import tsx --test src/lib/staff-app/tokens.test.ts src/lib/waiter-permissions.test.ts
```

تست API با سرور و دیتابیس فعلیِ محلی کار می‌کند. فقط tenant و حساب موقت با پیشوند
`companion-qa-` می‌سازد و در پایان پاک می‌کند؛ داده‌های اصلی را تغییر نمی‌دهد:

```powershell
$env:STAFF_APP_INTEGRATION_TESTS = '1'
npm run app:test:api
```

پوشش: ورود و CORS، جداسازی tenant، قیمت/افزودنی و retry، مراحل سفارش، پرداخت
جزئی نقدی/کارتخوان، درخواست میز، مدیریت منو/میز/کارکنان، تغییر فوری دسترسی و
لغو نشست. `--keep` فقط برای نگه داشتن fixture مرورگر است؛ پس از QA،
`npm run app:test:api -- --cleanup` اجرا شود.

منابع ساخت: [Capacitor](https://capacitorjs.com/docs/getting-started)،
[Vite](https://vite.dev/guide/build)،
[Service Worker در WebKit](https://webkit.org/blog/8090/workers-at-your-service/).
