# تسک‌مپ (TaskMap)

مدیریت تسک‌های روزانه با نقشهٔ فعالیت شبیه GitHub — ساخته‌شده برای تقویم
جلالی و رابط کاملاً فارسی و راست‌به‌چپ.

TaskMap سه مود صریح دارد (`local`، `telegram`، `vps`) و می‌تواند روی Node/VPS،
Docker، بستهٔ standalone یا Cloudflare Workers اجرا شود. هر مود ذخیره‌سازی و
مسیر دریافت آپدیت خودش را دارد؛ این راهنما همهٔ مودها و نحوهٔ تعاملشان را
توضیح می‌دهد.

نسخهٔ انگلیسی: [README.md](README.md) · راهنمای کامل تلگرام:
[docs/telegram-fa.md](docs/telegram-fa.md).

## امکانات

- **نقشهٔ فعالیت جلالی** — شبکهٔ ۵۳ هفته‌ای با نام ماه‌های فارسی و سال زیر
  بازهٔ خودش؛ با کلیک روی هر روز همان روز باز می‌شود.
- **نوع تسک** — تک‌روزه برای یک روز، یا روزانه که از امروز (یا یک روز آینده)
  تکرار می‌شود تا وقتی حذفش کنید.
- **شدت رنگ** — «روزانه» (تعداد تسک همان روز ملاک است) یا «عدد ثابت» (مثلاً
  ۴، که هر روز با ۴ تسک کامل سبز می‌شود).
- **آمار** — زنجیرهٔ روزهای کامل، تعداد روزهای کامل و روزهای فعال.
- **تم و فونت** — توکن‌های روشن/تیرهٔ GitHub Primer، تم ذخیره‌شده و
  Vazirmatn با وزن‌های واقعی ۴۰۰/۵۰۰/۶۰۰/۷۰۰.
- **PWA** — نصب به‌صورت اپ مستقل؛ ویرایش آفلاین ندارد و برای خواندن/تغییر
  تسک‌ها به سرور نیاز دارد.
- **ربات تلگرام + Mini App** — ربات عمومی چندکاربره با یک پیام داشبورد در هر
  چت، دکمه‌های شیشه‌ای، افزودن تعاملی تسک در چت و همان رابط وب به‌عنوان
  Mini App (در VPS اختیاری).
- **بسته‌های standalone** — ویندوز، لینوکس و مک با Node.js همراه؛ بدون نصب.

## مودهای اجرا در یک نگاه

| مود | `TASKMAP_MODE` | دریافت آپدیت | Runtime | ذخیره‌سازی | ربات | Mini App | مناسب برای |
| --- | --- | --- | --- | --- | --- | --- | --- |
| لوکال | `local` یا خالی | ندارد | Node | `data/tasks.db` | ندارد | فقط PWA مرورگر | یک کاربر روی دستگاه شخصی |
| تلگرام (Node/VPS) | `telegram` | Webhook | Node | `data/tasks.db` | دارد | اجباری | ربات عمومی روی VPS با HTTPS |
| VPS Long Polling | `vps` + `polling` (پیش‌فرض) | `getUpdates` | Node | `data/tasks.db` | دارد | اختیاری | ربات لوکال/VPS بدون Webhook عمومی |
| VPS Webhook | `vps` + `webhook` | Webhook | Node | `data/tasks.db` | دارد | اختیاری | VPS با Webhook روی HTTPS |
| Cloudflare Workers | `telegram` | Webhook | Worker + Durable Object | SQLite دوایر‌بل‌آبجکت | دارد | اجباری | ربات روی Cloudflare |
| Docker / Release | بسته به env | بسته به env | Node | volume | بسته به مود | بسته به مود | استقرار بسته‌بندی‌شده |

قوانین کلیدی:

- فقط یک مود و یک مسیر دریافت آپدیت را فعال کنید؛ Webhook و Long Polling با
  یک توکن ربات هم‌زمان جواب نمی‌دهند و خطای ۴۰۹ می‌دهند.
- اگر هر متغیر اتصال (`TELEGRAM_BOT_TOKEN`، `TELEGRAM_WEBHOOK_SECRET`،
  `TELEGRAM_WEBAPP_URL`، `TELEGRAM_WEBHOOK_URL` یا `TELEGRAM_VPS_TRANSPORT`)
  ست باشد، `TASKMAP_MODE` اجباری است؛ پیکربندی ناقص `503` می‌دهد و بی‌صدا به
  لوکال برنمی‌گردد.
- `TASKMAP_MODE=vps` فقط Node/VPS است؛ روی Cloudflare با
  `TASKMAP_RUNTIME=worker` خطای پیکربندی می‌دهد. روی Cloudflare از
  `TASKMAP_MODE=telegram` استفاده کنید.
- Mini App به آدرس HTTPS عمومی نیاز دارد (یا `http://localhost` برای تست محلی)
  و باید روی همان دامنهٔ API باشد (Bot API 10.2+ متدهای Mini App را از
  دامنه‌های دیگر محدود می‌کند). در VPS polling این آدرس اختیاری است: خالی
  بگذارید تا ربات فقط با پیام‌های ربات کار کند و دکمه‌های `web_app` ساخته
  نشوند.
- `telegram` و `vps` با همان توکن، `botKey` یکسان دارند تا ردیف‌های داشبورد و
  نشست‌ها در همان دیتابیس سازگار بمانند. دادهٔ دیتابیس لوکال، فایل Node و
  Durable Object کلادفلر جدا هستند و خودکار همگام نمی‌شوند.

## مدل تعامل مشترک تلگرام

همهٔ مودهای تلگرام این رفتار را دارند:

- دستورها: `/start`، `/today`، `/help`، `/settings`.
- در هر چت یک پیام داشبورد نگه داشته می‌شود و با `editMessageText` ویرایش
  می‌شود (نه `editMessageReplyMarkup`). پیام هر دستور کاربر (و ورودی‌های
  در انتظار حذف) پاک می‌شود تا پیام داشبورد آخرین پیام چت بماند. `/start`
  پیام خود کاربر و منوی قبلی را پاک می‌کند و منوی تازه می‌فرستد؛ سایر
  دستورها و کلیک‌ها همان پیام را ویرایش می‌کنند.
- دکمه‌ها نسخه‌دارند (`view_epoch` برای صفحه/نما و نسخهٔ رخداد برای هر تسک):
  تیک = انجام‌شده/برگشت (همان تایید)، حذف با تایید ۵ دقیقه‌ای (یک روز یا کل
  سری)، روز قبل/امروز/روز بعد، آمار، به‌روزرسانی، **➕ تسک جدید** و دکمه‌های
  `web_app` برای تقویم و راهنما (وقتی `TELEGRAM_WEBAPP_URL` ست باشد).
- در هر ردیف تسک، اول دکمهٔ 🗑 و بعد دکمهٔ متن/تیک قرار دارد؛ عنوان بلند فقط
  روی دکمه کوتاه می‌شود و شمارش‌ها همهٔ تسک‌ها را حساب می‌کنند.
- صفحه‌بندی: ۸ تسک در هر صفحه با دکمه‌های صفحه قبل/بعد در همان پیام.
- افزودن تسک در چت: با **➕ تسک جدید** پیام داشبورد متن تسک را می‌خواهد؛ متن
  را به‌عنوان پیام بعدی بفرستید، ربات پیام شما را پاک می‌کند و در همان پیام
  عنوان و دکمه‌های **روزانه**، **فقط امروز** (یا **فقط این روز** اگر روز
  دیگری انتخاب شده) و انصراف را نشان می‌دهد. با انتخاب، تسک ساخته می‌شود و
  داشبورد به نمای روز برمی‌گردد (تسک روزانه‌ای که از روز گذشته ساخته شود از
  امروز شروع می‌شود و به نمای امروز برمی‌گردد). عنوان نامعتبر یا سقف ۱۰ تسک در
  دقیقه / ۵۰۰۰ تسک در همان پیام اعلام می‌شود. **ویرایش عنوان** همچنان در
  Mini App است و ربات بعد از تغییرات Mini App داشبورد را ویرایش می‌کند.
- `/help` و `/settings` در همان پیام داشبورد با دکمهٔ برگشت نمایش داده می‌شوند؛
  کلیک‌ها پیام جدید نمی‌فرستند.
- Webhook عمل نرمال‌شده را در `telegram_inbox` ثبت و `2xx` برمی‌گرداند؛ worker
  آن را حداکثر یک‌بار برای هر `update_id` اعمال می‌کند. پاسخ
  `answerCallbackQuery` در همان پاسخ Webhook برمی‌گردد تا اسپینر بدون تماس شبکه‌ای
  در قفل/Webhook بایستد. در Long Polling، poller بعد از ثبت،
  `answerCallbackQuery` را مستقیم صدا می‌زند.
- worker ترتیب inbox هر چت را حفظ می‌کند، jobهای outbox را برای هر داشبورد
  ادغام می‌کند، بین ویرایش‌های هر چت ۱ ثانیه فاصله می‌گذارد، حداکثر ۴ درخواست
  هم‌زمان دارد، تا ۸ تلاش با backoff ۱ تا ۶۰ ثانیه و انتظار کامل
  `retry_after` را رعایت می‌کند. اگر پیام داشبورد حذف شود، پیام تازه فرستاده
  می‌شود. ارسال با نتیجهٔ نامعلوم `uncertain` می‌شود و فقط با `/start` یا
  `/today` صریح دوباره تلاش می‌شود.
- ساخت تسک از API در مودهای `telegram`/`vps` به ۱۰ تسک در دقیقه و ۵۰۰۰ تسک
  ذخیره‌شده در هر حساب محدود است؛ دادهٔ قدیمی‌تر همچنان خواندنی/تیک‌زدنی/حذف‌شدنی
  است. بدنهٔ JSON API حداکثر ۱۶ کیلوبایت، بدنهٔ Webhook حداکثر ۲۵۶ کیلوبایت و
  بازهٔ آمار حداکثر ۸۰۰ روز است.

## مود ۱ — لوکال تک‌کاربره

بدون `TASKMAP_MODE` (و بدون متغیر اتصال) یا با `TASKMAP_MODE=local`. یک کاربر
لوکال وجود دارد، نه حساب، نه احراز هویت، نه ربات، نه Webhook و نه initData.
API بدون احراز هویت است؛ فقط روی `127.0.0.1` گوش بدهید و عمومی expose نکنید.
نصب PWA اختیاری است.

```sh
npm ci
npm run dev                  # http://localhost:3000
# یا:
npm run build
npm start                    # http://localhost:3000
```

```sh
# .env
TASKMAP_MODE=local
# SQLITE_PATH=./data/tasks.db
```

- داده در `data/tasks.db` (یا `SQLITE_PATH`) است؛ همان فایل و WAL را پشتیبان
  بگیرید.
- `/api/ready` دیتابیس، migration، config و worker لوکال را بررسی می‌کند؛
  worker تلگرام وجود ندارد.
- رابط وب و PWA با سرور Node لوکال کار می‌کنند و برای تغییر تسک‌ها به سرور
  وصل‌اند؛ قطعی اتصال صفحهٔ تلاش دوباره نشان می‌دهد. ذخیره‌سازی کانتینر
  پیش‌نمایش FreeMilk موقت است.

## مود ۲ — Webhook تلگرام روی Node/VPS

ربات عمومی + Mini App روی Node/VPS با Webhook تلگرام. این مود به دامنهٔ HTTPS
عمومی و Webhook Secret نیاز دارد و تلگرام آپدیت‌ها را به
`/api/telegram/webhook` می‌فرستد. پشت reverse proxy (مثلاً Caddy، Nginx با
Let's Encrypt یا Cloudflare Tunnel) به پورت Node قرار بگیرید. Mini App و
Webhook باید همان origin باشند؛ Bot API 10.2+ متدهای Mini App را از دامنه‌های
دیگر محدود می‌کند.

متغیرهای لازم (در `.env` یا محیط اجرا؛ هرگز در گیت نگذارید):

```sh
TASKMAP_MODE=telegram
TELEGRAM_BOT_TOKEN=...            # از BotFather
TELEGRAM_WEBHOOK_SECRET=...        # A-Z a-z 0-9 _ -، ۱ تا ۲۵۶ کاراکتر
TELEGRAM_WEBAPP_URL=https://taskmap.example.com
```

اختیاری: `TELEGRAM_WEBHOOK_URL` (پیش‌فرض
`TELEGRAM_WEBAPP_URL/api/telegram/webhook`)، `TELEGRAM_BOT_USERNAME`،
`TELEGRAM_DEFAULT_TIMEZONE` (پیش‌فرض `Asia/Tehran`)،
`TELEGRAM_INIT_DATA_MAX_AGE` (پیش‌فرض ۳۰۰)، `TELEGRAM_TEST_ENV`،
`TELEGRAM_API_BASE` و `SQLITE_PATH`. در اجراهای Node، `TASKMAP_RUNTIME` را در
`.env` نگذارید؛ فقط build کلادفلر آن را خودش ست می‌کند.

1. ربات را در [@BotFather](https://t.me/BotFather) بسازید و توکنش را بردارید.
2. اپ را پشت reverse proxy با HTTPS قرار دهید و متغیرها را ست کنید.
3. یک پروسهٔ همیشه‌روشن اجرا کنید:

   ```sh
   npm run build
   PORT=3100 HOSTNAME=127.0.0.1 npm start
   # npm run dev روی پورت 3000 است؛ launcher بستهٔ release پیش‌فرض 3100 دارد:
   # HOSTNAME=127.0.0.1 PORT=3100 ./start.sh
   ```

4. یک‌بار setup را اجرا کنید. `/api/ready` (config، migration، DB، heartbeat) را
   بررسی می‌کند، `getMe` را می‌گیرد، Webhook را با `secret_token`،
   `allowed_updates=["message","callback_query"]` و `max_connections=1` ست
   می‌کند و بعد دستورها، دکمهٔ منوی Mini App و توضیحات را می‌گذارد:

   ```sh
   npm run telegram:setup
   npm run telegram:setup -- --drop-pending   # فقط برای حذف pendingها
   ```

5. در BotFather: `/mybots` → ربات → **Bot Settings** → **Configure Mini App**
   → **Enable Mini App** با همان آدرس HTTPS.
6. نمونهٔ Docker (پشت reverse proxy با HTTPS روی پورت ۸۰۸۰):

   ```sh
   docker build -t taskmap .
   docker run -d --name taskmap --restart unless-stopped -p 8080:8080 \
     -v taskmap-data:/app/data \
     -e TASKMAP_MODE=telegram \
     -e TELEGRAM_BOT_TOKEN=... \
     -e TELEGRAM_WEBHOOK_SECRET=... \
     -e TELEGRAM_WEBAPP_URL=https://taskmap.example.com \
     taskmap
   ```

تعامل: تلگرام آپدیت را به `/api/telegram/webhook` می‌فرستد؛ هدر
`X-Telegram-Bot-Api-Secret-Token` بررسی می‌شود، عمل در `telegram_inbox` ثبت
می‌شود، پاسخ callback در همان HTTP برمی‌گردد و تایمرهای worker Node پیام
داشبورد و تغییرات Mini App را می‌فرستند. `/api/ready` ضربان `worker_state`
را هم بررسی می‌کند (worker هر ۵ ثانیه آن را به‌روز می‌کند)؛ Durable Object در
این مود وجود ندارد. Webhook ازدست‌رفته، پیام حذف‌شدهٔ داشبورد، `429 retry_after`
و فاصلهٔ هر چت از قوانین مشترک صف پیروی می‌کنند. داده در `data/tasks.db` است.
فقط یک پروسه را روشن نگه دارید.

## مود ۳ — VPS Long Polling (پیش‌فرض VPS)

`TASKMAP_MODE=vps` با `TELEGRAM_VPS_TRANSPORT=polling` (پیش‌فرض). فقط
Node/VPS؛ از `getUpdates` تلگرام استفاده می‌کند و به Webhook عمومی یا
`TELEGRAM_WEBHOOK_SECRET` نیاز ندارد. همان ربات، دکمه‌ها، افزودن تعاملی،
محدودیت‌ها، نشست Bearer و Mini App را دارد. Mini App اختیاری است: با
`TELEGRAM_WEBAPP_URL` عمومی HTTPS (یا `http://localhost` برای تست محلی)
دکمه‌ها/منوی `web_app` فعال می‌شوند؛ خالی گذاشتن آن ربات را فقط روی پیام‌های
ربات اجرا می‌کند.

اجرای لوکال بدون Mini App و reverse proxy:

```sh
TASKMAP_MODE=vps
TELEGRAM_BOT_TOKEN=...
TELEGRAM_TEST_ENV=0
npm run dev
# در ترمینال دوم، یک‌بار (setup، /api/ready سرور محلی را بررسی می‌کند):
npm run telegram:setup -- --drop-pending
```

VPS واقعی (Mini App اختیاری):

```sh
TASKMAP_MODE=vps
TELEGRAM_BOT_TOKEN=...
# آدرس اختیاری Mini App (HTTPS عمومی)؛ خالی = فقط پیام‌های ربات:
TELEGRAM_WEBAPP_URL=https://taskmap.example.com
TELEGRAM_VPS_TRANSPORT=polling
TELEGRAM_TEST_ENV=0
```

1. بدون Mini App، ربات به reverse proxy نیاز ندارد. با Mini App، اپ را پشت
   reverse proxy با HTTPS به `127.0.0.1:3100` (release) یا
   `127.0.0.1:3000` (`npm run dev`) روی همان origin قرار دهید؛ مثلاً:

   ```caddyfile
   taskmap.example.com {
     reverse_proxy 127.0.0.1:3100
   }
   ```

2. یک پروسهٔ همیشه‌روشن Node با volume/دیسک پایدار برای `data/tasks.db` اجرا
   کنید:

   ```sh
   npm run build
   PORT=3100 HOSTNAME=127.0.0.1 npm start
   # یا launcher بستهٔ release (پیش‌فرض 3100):
   HOSTNAME=127.0.0.1 PORT=3100 ./start.sh
   ```

3. یک‌بار setup را اجرا کنید. در polling، اسکریپت `deleteWebhook` را صدا
   می‌زند (pendingها فقط با `--drop-pending` حذف می‌شوند)، خالی بودن
   `getWebhookInfo` را بررسی می‌کند، دستورها و توضیحات را می‌گذارد و دکمهٔ
   منوی Mini App را فقط اگر `TELEGRAM_WEBAPP_URL` ست باشد می‌گذارد؛ بدون آن
   منوی دستورها را ست می‌کند.

   ```sh
   npm run telegram:setup
   # اگر Mini App URL ندارید و سرور روی پورت 3000 نیست:
   PORT=3100 npm run telegram:setup
   ```

4. اگر Mini App فعال است، همان آدرس HTTPS را در BotFather فعال کنید.

تعامل: poller Node با `getUpdates` و long poll ۲۵ ثانیه‌ای،
`allowed_updates=["message","callback_query"]` را صدا می‌زند و offset بعدی را
در `telegram_poll_state` ذخیره می‌کند. ثبت آپدیت‌ها با Webhook مشترک است، پس
دستورها، دکمه‌های callback، متن افزودن تسک، پاسخ دکمه‌های پیام قدیمی و
`/start` دقیقاً مثل قبل کار می‌کنند؛ callbackها با `answerCallbackQuery`
مستقیم جواب می‌گیرند. poller روی خطای شبکه/5xx با backoff نمایی ۱ تا ۶۰
ثانیه و روی `401/404` یا `409` با ۳۰ ثانیه صبر می‌کند. خطای ۴۰۹ یعنی Webhook
هنوز فعال است یا poller دوم در حال اجراست؛ `npm run telegram:setup` را اجرا
کنید یا پروسهٔ دیگر را ببندید. خطای موقت `getUpdates` در `/api/ready` فقط
اطلاعاتی است (`polling`/`pollingError`) و setup را مسدود نمی‌کند. فقط یک
poller برای هر توکن ربات مجاز است. داده فایل Node یعنی `data/tasks.db` است و
با دادهٔ Durable Object کلادفلر جداست.

## مود ۴ — VPS Webhook

`TASKMAP_MODE=vps` با `TELEGRAM_VPS_TRANSPORT=webhook` همان Runtime
Node/VPS و `data/tasks.db` را نگه می‌دارد، اما آپدیت‌ها را از
`/api/telegram/webhook` می‌گیرد و poller خاموش است. به HTTPS عمومی و
`TELEGRAM_WEBHOOK_SECRET` نیاز دارد؛ `TELEGRAM_WEBAPP_URL` اختیاری است، ولی
اگر خالی باشد `TELEGRAM_WEBHOOK_URL` باید صریح داده شود. آدرس Mini App،
قانون همان origin، دستورها و منوی ربات مثل مود ۲ کار می‌کنند.

```sh
TASKMAP_MODE=vps
TELEGRAM_BOT_TOKEN=...
TELEGRAM_VPS_TRANSPORT=webhook
TELEGRAM_WEBHOOK_SECRET=...
TELEGRAM_WEBAPP_URL=https://taskmap.example.com
# فقط وقتی TELEGRAM_WEBAPP_URL خالی است لازم است:
# TELEGRAM_WEBHOOK_URL=https://taskmap.example.com/api/telegram/webhook
```

مثل مود ۳ `npm run build` و یک پروسهٔ Node اجرا کنید، سپس یک‌بار
`npm run telegram:setup` را اجرا کنید تا Webhook را ست کند (حذف نمی‌کند). اگر
`TELEGRAM_WEBAPP_URL` خالی است و سرور روی پورت ۳۰۰۰ نیست، برای setup مقدار
`PORT` را برابر پورت سرور بگذارید (مثلاً `PORT=3100 npm run telegram:setup`).
تغییر `TELEGRAM_VPS_TRANSPORT` نیازمند restart و setup دوباره است:
polling → webhook، Webhook را ست و poller را خاموش می‌کند؛ webhook → polling،
Webhook را حذف و poller را روشن می‌کند. هر دو را هم‌زمان برای یک توکن ربات
اجرا نکنید.

## مود ۵ — Cloudflare Workers (Durable Object)

ربات و Mini App می‌توانند روی Cloudflare Workers (شاخهٔ `worker`) با یک
Durable Object با SQLite به نام `TaskmapStore` و نام نمونهٔ `global` اجرا شوند.
همهٔ تسک‌ها، نشست‌ها، پیام‌های داشبورد، inbox/outbox و آلارم پس‌زمینه در همان
DO هستند؛ D1، R2 و Containers استفاده نمی‌شوند. Cloudflare
`TASKMAP_MODE=telegram` و `TASKMAP_RUNTIME=worker` را خودش ست می‌کند؛
`TELEGRAM_WEBAPP_URL` اجباری است و باید آدرس واقعی HTTPS `workers.dev` یا
دامنهٔ اختصاصی باشد. Cloudflare `wrangler.jsonc` vars/secrets را می‌خواند،
نه `.env`؛ `.dev.vars` فقط برای `cf:preview` است.

1. وابستگی‌ها را نصب و `npx wrangler login` را اجرا کنید و ربات را در
   BotFather بسازید.
2. Secretهای Cloudflare را ست کنید (هرگز در گیت نگذارید):

   ```sh
   npx wrangler secret put TELEGRAM_BOT_TOKEN
   npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
   ```

3. آدرس واقعی HTTPS را در `TELEGRAM_WEBAPP_URL` در `wrangler.jsonc` بگذارید
   (`TELEGRAM_BOT_USERNAME` بدون `@` هم اختیاری است). در اولین deploy،
   deploy کنید، آدرس چاپ‌شدهٔ `https://taskmap.<subdomain>.workers.dev` را در
   `wrangler.jsonc` بگذارید و دوباره deploy کنید. دامنهٔ اختصاصی توصیه می‌شود
   و باید در Cloudflare اضافه شود.
4. Deploy:

   ```sh
   npm run cf:deploy
   ```

5. یک‌بار Webhook/دستورها را ست کنید؛ `telegram:setup:cf` مقادیر عمومی را از
   `wrangler.jsonc` و توکن/secret را از `.dev.vars` می‌خواند:

   ```sh
   cp .dev.vars.example .dev.vars   # توکن و webhook secret را بگذارید
   npm run telegram:setup:cf
   ```

6. در BotFather همان آدرس HTTPS را در Configure Mini App فعال کنید.

پیش‌نمایش محلی Worker از `.dev.vars` و `npm run cf:preview` استفاده می‌کند.
در مود Worker، `/api/ready` اتصال SQLite دوایر‌بل‌آبجکت، migration، config و
worker را بررسی می‌کند و به heartbeat همیشه‌روشن نیاز ندارد؛ آلارم فقط وقتی کار
inbox/outbox معلق باشد ست می‌شود و در بیکاری حذف می‌شود. jobهای outbox برای
هر داشبورد ادغام می‌شوند، ویرایش‌ها فاصلهٔ هر چت را حفظ می‌کنند و تلاش‌ها
محدودند. داده در Durable Object است؛ با export/PITR یا داشبورد Cloudflare
پشتیبان بگیرید. Workers Paid توصیه می‌شود؛ پلن Free محدودیت روزانهٔ درخواست و
نوشتن ردیف DO دارد (حلقهٔ آلارم در نسخه‌های قبل باعث تمام‌شدن سهم نوشتن می‌شد؛
زمان‌بند الان فقط برای کار معلق واقعی بیدار می‌شود). Worker از Containers
استفاده نمی‌کند چون دیسکشان موقت است. مود Worker از Webhook استفاده
می‌کند، نه Long Polling؛ Webhook را با `npm run telegram:setup:cf` ست کنید.
هم‌زمان با VPS poller برای همان توکن ربات اجرا نکنید (۴۰۹).

## مود ۶ — Docker و بسته‌های standalone

`Dockerfile` یک ایمیج Node 24 با سرور standalone Next و SQLite روی
`/app/data` می‌سازد (پورت ۸۰۸۰، volume `taskmap-data`). بسته به متغیرهای
داده‌شده به `docker run` هر مود Node (`local`، `telegram` یا `vps`) را پشتیبانی
می‌کند؛ برای مودهای تلگرام reverse proxy با HTTPS جلو قرار دهید. Secretها
را در محیط بدهید، نه در ایمیج.

بسته‌های standalone (`taskmap-windows-x64.zip`،
`taskmap-linux-x64.tar.gz`، `taskmap-macos-x64.tar.gz`) Node.js و launcher
همراه دارند. ویندوز: `start.bat` را دوبار کلیک کنید؛ لینوکس/مک:
`chmod +x start.sh runtime/node && ./start.sh`. launcherها پیش‌فرض روی
`127.0.0.1:3100` گوش می‌دهند و `PORT`، `HOSTNAME`، `SQLITE_PATH`،
`TASKMAP_MODE` و متغیرهای تلگرام را از shell یا `.env` می‌خوانند. برای
تلگرام، همان setup و مراحل BotFather بالا را انجام دهید. بستهٔ release شامل
`scripts/telegram-setup.mjs` نیست؛ `npm run telegram:setup` را از checkout
منبع اجرا کنید یا متغیرها و API را خودتان ست کنید. از `data/` (همراه WAL)
پشتیبان بگیرید. `next start` هشدار بی‌خطری دربارهٔ `output: standalone`
می‌دهد و باز هم سرو می‌کند؛ یا از launcher بستهٔ release استفاده کنید.

## مرجع متغیرها

`TASKMAP_MODE` مود را انتخاب می‌کند: `local`/خالی بدون متغیر اتصال یعنی
لوکال؛ `telegram` یعنی Webhook؛ `vps` یعنی Node-only و polling پیش‌فرض.
همهٔ secretها در محیط یا `wrangler secret` هستند، نه در گیت.

| متغیر | لوکال | تلگرام (Node/VPS یا Worker) | VPS polling | VPS webhook | توضیح |
| --- | --- | --- | --- | --- | --- |
| `TASKMAP_MODE` | `local` یا خالی | `telegram` | `vps` | `vps` | با هر متغیر اتصال اجباری است؛ پیکربندی ناقص ۵۰۳ می‌دهد |
| `TELEGRAM_BOT_TOKEN` | نادیده | اجباری | اجباری | اجباری | توکن BotFather؛ هرگز کامیت نشود |
| `TELEGRAM_WEBAPP_URL` | نادیده | اجباری HTTPS (یا `http://localhost` برای تست محلی) | اختیاری | اختیاری | خالی در VPS = بدون Mini App/دکمه‌های `web_app`؛ باید همان origin باشد؛ تلگرام فقط HTTPS باز می‌کند |
| `TELEGRAM_WEBHOOK_SECRET` | نادیده | اجباری | نادیده | اجباری | `A-Z a-z 0-9 _ -`، ۱ تا ۲۵۶ کاراکتر؛ در polling استفاده نمی‌شود |
| `TELEGRAM_VPS_TRANSPORT` | نادیده | نادیده | `polling` (پیش‌فرض) | `webhook` | فقط VPS؛ تغییرش restart و setup دوباره می‌خواهد |
| `TELEGRAM_WEBHOOK_URL` | نادیده | اختیاری | نادیده | اگر WebApp URL نباشد اجباری | وگرنه پیش‌فرض `<WEBAPP_URL>/api/telegram/webhook` |
| `TELEGRAM_BOT_USERNAME` | نادیده | اختیاری | اختیاری | اختیاری | بدون `@`؛ setup می‌تواند از `getMe` بگیرد |
| `TELEGRAM_DEFAULT_TIMEZONE` | منطقهٔ اولیهٔ کاربر لوکال | منطقهٔ اولیهٔ کاربر تلگرام | همان | همان | پیش‌فرض `Asia/Tehran`؛ در Mini App تغییرپذیر |
| `TELEGRAM_INIT_DATA_MAX_AGE` | نادیده | اختیاری | اختیاری | اختیاری | ثانیه، پیش‌فرض ۳۰۰، ۱ تا ۸۶۴۰۰؛ ۰ رد می‌شود |
| `TELEGRAM_TEST_ENV` | نادیده | `0` ربات واقعی؛ `1` محیط تست | همان | همان | `1` از `/bot<token>/test/` استفاده و HTTP را مجاز می‌کند؛ توکن ربات معمولی را رد می‌کند |
| `TELEGRAM_API_BASE` | نادیده | اختیاری | اختیاری | اختیاری | پیش‌فرض `https://api.telegram.org`؛ HTTP فقط localhost یا با `TELEGRAM_TEST_ENV=1` |
| `SQLITE_PATH` | اختیاری | اختیاری | اختیاری | اختیاری | پیش‌فرض `./data/tasks.db`؛ فقط Node/VPS/Docker، نه Durable Object |
| `TASKMAP_RUNTIME` | نگذارید | برای Node نگذارید؛ در build کلادفلر `worker` | نگذارید | نگذارید | `vps` + `worker` خطای پیکربندی است؛ `wrangler.jsonc` آن را برای Cloudflare ست می‌کند |
| `PORT` / `HOSTNAME` | فقط shell/سرور | فقط shell/سرور | فقط shell/سرور | فقط shell/سرور | متغیر config نیست؛ dev 3000/release 3100؛ پشت proxy روی `127.0.0.1` |

نمونه‌های کامل `.env` در [`.env.example`](.env.example) است (برای هر مود یک
بلوک کامل؛ فقط یکی را uncomment کنید). `.dev.vars` فقط برای
`npm run cf:preview` است ([`.dev.vars.example`](.dev.vars.example)).

## امنیت، زمان، داده و محدودیت‌ها

- Mini App ابتدا `initData` را با `Authorization: tma <initData>` به
  `POST /api/telegram/session` می‌فرستد و یک نشست opaque ۱۲ ساعته می‌گیرد.
  توکن فقط در حافظهٔ صفحه است (نه URL یا `localStorage`) و درخواست‌های API با
  `Authorization: Bearer <token>` می‌روند. reload بعد از پنجرهٔ ۵ دقیقه‌ای
  `initData` کاربر را به بازکردن دوبارهٔ ربات راهنمایی می‌کند.
- اعتبارسنجی `initData` با HMAC-SHA256 و `TELEGRAM_BOT_TOKEN` است؛ کلید
  تکراری، طول بیش از ۱۶ کیلوبایت، `auth_date` قدیمی‌تر از
  `TELEGRAM_INIT_DATA_MAX_AGE` و بیش از ۶۰ ثانیه جلوتر از ساعت سرور رد
  می‌شوند. شناسهٔ تاییدشدهٔ کاربر همیشه استفاده می‌شود، نه `initDataUnsafe`.
- منطقهٔ زمانی هر کاربر در دیتابیس است. در مودهای تلگرام/VPS از
  `TELEGRAM_DEFAULT_TIMEZONE` شروع می‌شود؛ Mini App دکمهٔ صریح «استفاده از
  منطقهٔ دستگاه» دارد، نه PATCH خودکار در هر باز شدن. در مود لوکال بعد از باز
  شدن منطقهٔ دستگاه استفاده می‌شود؛ منطقهٔ اولیهٔ کاربر لوکال جدید می‌تواند از
  `TELEGRAM_DEFAULT_TIMEZONE` بیاید. «امروز» و شروع تسک‌های روزانه با منطقهٔ
  ذخیره‌شده حساب می‌شوند، نه UTC.
- عنوان تسک‌ها و پیام‌های ربات از سرورهای تلگرام عبور و در SQLite شما ذخیره
  می‌شوند. برای حذف کامل دادهٔ یک کاربر ردیف او را از `users` حذف کنید
  (تسک‌ها، تکمیل‌ها، داشبوردها، نشست‌ها و jobهای outbox cascade می‌شوند)؛
  ردیف‌های `failed` صف ورودی برای بررسی می‌مانند. دکمهٔ «حذف همه» وجود ندارد.
  از volume و فایل‌های WAL پشتیبان بگیرید.
- `GET /api/ready` بررسی‌های DB، migration، config، worker و polling را
  برمی‌گرداند (بدون تماس با Bot API بیرونی). در VPS polling مقدار
  `polling`/`pollingError` اطلاعاتی است و خطای موقت `getUpdates` سرویس را
  ناسالم نمی‌کند. `GET /api/health` فقط سلامت پروسه است.
- در مود لوکال API احراز هویت ندارد: روی `127.0.0.1` گوش بدهید و عمومی expose
  نکنید. در مودهای تلگرام/VPS همهٔ درخواست‌های API به‌جز `/api/health`،
  `/api/ready`، `/api/telegram/session` و `/api/telegram/webhook` به نشست
  Bearer نیاز دارند. Webhook (فقط در `telegram` یا VPS webhook) هدر
  `X-Telegram-Bot-Api-Secret-Token` می‌خواهد؛ در VPS polling مسیر Webhook
  ۴۰۴ می‌دهد تا Webhook قدیمی تلگرام دوباره تحویل ندهد.
- `data/tasks.db` (یا `SQLITE_PATH`) یک دیتابیس SQLite برای لوکال، Docker و
  همهٔ مودهای Node است. Cloudflare از SQLite دوایر‌بل‌آبجکت استفاده می‌کند و
  این دو همگام نمی‌شوند.
- migrationهای نسخه‌دار (`schema_migrations`) روی استارت خودکار اجرا می‌شوند؛
  مرحلهٔ دستی لازم نیست. جدول‌ها: `tasks`، `task_completions`،
  `task_exclusions`، `task_events`، `task_operations`، `users`،
  `dashboard_messages`، `telegram_inbox`، `telegram_outbox`،
  `telegram_sessions`، `telegram_poll_state`، `worker_state`.
- دادهٔ لوکال قبلی به کاربر لوکال منتقل می‌شود؛ ردیف‌های dedup قدیمی به‌عنوان
  `legacy/done` به `telegram_inbox` می‌روند. آخرین schema ستون
  `dashboard_messages.pending_data` و جدول `telegram_poll_state` را اضافه
  می‌کند.
- ساخت تسک از API در مودهای `telegram`/`vps` به ۱۰ تسک در دقیقه و ۵۰۰۰ تسک در
  هر حساب محدود است؛ دادهٔ بیشتر از سقف همچنان خواندنی/تیک‌زدنی/حذف‌شدنی است.
  `PATCH /api/tasks/[id]` فقط `{title}` یا `{date, done, version?}` را
  می‌پذیرد؛ نسخهٔ کهنه `409` می‌دهد و UI دوباره می‌خواند. `POST /api/tasks`
  با `Idempotency-Key` پاسخ تکراری امن می‌دهد. بازهٔ آمار بیش از ۸۰۰ روز
  `400` می‌دهد.

## API

| Endpoint | توضیح |
| --- | --- |
| `GET /api/health` | سلامت پروسه (`{"ok": true}`)، عمومی |
| `GET /api/ready` | بررسی DB، migration، config، worker و polling؛ عمومی |
| `POST /api/telegram/session` | تبدیل `initData` مینی‌اپ به نشست ۱۲ ساعته |
| `POST /api/telegram/webhook` | Webhook تلگرام (فقط `telegram` یا VPS webhook؛ در VPS polling ۴۰۴) |
| `GET /api/me` | کاربر فعلی، تنظیمات و «امروز» سمت سرور |
| `PATCH /api/me` | فقط `{timezone}` و/یا `{settings}` در یک تراکنش |
| `GET /api/tasks?date=` | تسک‌های یک روز (`YYYY-MM-DD` میلادی) با `version` |
| `POST /api/tasks` | ساخت `{title, type, date}`؛ `Idempotency-Key` اختیاری |
| `PATCH /api/tasks/[id]` | `{title}` یا `{date, done, version?}`؛ نسخهٔ کهنه `409` |
| `DELETE /api/tasks/[id]?date=&scope=today\|all` | حذف یک روز یا کل سری روزانه |
| `GET /api/stats?from=&to=` | شمارش `{total, done}` هر روز (حداکثر ۸۰۰ روز) |

تاریخ‌های API میلادی `YYYY-MM-DD` هستند و UI آن‌ها را جلالی نشان می‌دهد.
«امروز» با منطقهٔ زمانی ذخیره‌شده حساب می‌شود؛ تسک روزانهٔ ساخته‌شده از روز
گذشته از امروز و از روز آینده از همان روز شروع می‌شود و هرگز از گذشته شروع
نمی‌شود.

## جابه‌جایی بین مودها و تعامل‌ها

- **لوکال ↔ تلگرام/VPS:** لوکال کاربر لوکال و API بدون احراز هویت دارد؛
  کاربران تلگرام/VPS جدا هستند و با نشست تلگرام احراز هویت می‌شوند. کپی خودکار
  تسک‌های لوکال به کاربر تلگرام وجود ندارد. متغیرهای مود مقصد را ست و restart
  کنید؛ برای مود تلگرام یک‌بار setup را اجرا کنید.
- **تلگرام ↔ VPS (Node، همان توکن و دیتابیس):** `botKey` یکسان است، پس
  ردیف‌های داشبورد/نشست سازگارند. پروسهٔ قبلی را ببندید، مود/مسیر جدید را ست
  و restart کنید. رفتن به VPS polling باید `npm run telegram:setup` را برای حذف
  Webhook اجرا کند؛ رفتن به Webhook باید setup را برای ست کردن آن اجرا کند.
  هرگز poller و Webhook را هم‌زمان برای یک توکن اجرا نکنید.
- **VPS polling ↔ VPS webhook:** `TELEGRAM_VPS_TRANSPORT` را عوض کنید،
  restart و setup دوباره (حذف یا ست Webhook). داده در همان `data/tasks.db`
  است؛ ردیف‌های inbox معلق با شروع مسیر جدید یک‌بار پردازش می‌شوند.
- **Cloudflare Worker ↔ VPS:** یک توکن می‌تواند فقط یک Webhook یا poller فعال
  داشته باشد؛ اول یکی را ببندید. ذخیره‌سازی‌ها جدا هستند (Durable Object و
  `data/tasks.db`) و همگام خودکار ندارند. Cloudflare از `wrangler.jsonc` و
  `telegram:setup:cf` استفاده می‌کند؛ VPS از `.env`/shell و
  `telegram:setup`. اگر داده لازم است دستی export/import کنید.
- **Cloudflare Worker ↔ پیش‌نمایش Cloudflare:** پیش‌نمایش از `.dev.vars` و
  ذخیره‌سازی Durable Object پیش‌نمایش استفاده می‌کند که با تولید جداست. Webhook
  ربات تولیدی را به پیش‌نمایش وصل نکنید.

## عیب‌یابی

- صفحهٔ `503` یا `/api/ready` با `config: false`: متغیر لازم نیست/نامعتبر
  است یا `TASKMAP_MODE` با یک متغیر اتصال ست نشده؛ محیط سرور را درست و
  restart کنید. `npm run telegram:setup` بررسی‌های ناموفق را چاپ می‌کند.
- `getUpdates: Conflict … while webhook is active` یا
  `terminated by other getUpdates request`: Webhook هنوز فعال است یا poller دوم
  در حال اجراست. در VPS polling `npm run telegram:setup` را اجرا کنید
  (Webhook را حذف می‌کند) و یک poller نگه دارید. هم‌زمان با Webhook کلادفلر
  polling اجرا نکنید.
- `getUpdates: Unauthorized` همراه `:test` در لاگ: `TELEGRAM_TEST_ENV=1` همهٔ
  فراخوانی‌ها را به Bot API آزمایشی (`/bot<token>/test/`) می‌فرستد و توکن ربات
  معمولی را رد می‌کند. برای ربات واقعی `TELEGRAM_TEST_ENV=0` بگذارید و
  restart کنید.
- `getUpdates: Unauthorized` با توکن واقعی: توکن ربات غلط یا باطل شده؛ آن را در
  BotFather بررسی و دوباره ثبت کنید.
- `Server readiness failed … failed checks: polling` دیگر برای خطای موقت polling
  رخ نمی‌دهد؛ `/api/ready` مقدار `polling` و `pollingError` را اطلاعاتی
  برمی‌گرداند و پیام واقعی در لاگ سرور است. `failed checks: config` یعنی
  محیط سرور؛ `worker` یعنی worker/ضربان نیست یا `TASKMAP_RUNTIME=worker` در
  اجرای Node مانده است.
- هشدار `"next start" does not work with "output: standalone"`: بی‌خطر است و
  `next start` سرو می‌کند؛ یا از بستهٔ release (`./start.sh`) استفاده کنید.
- Mini App باز نمی‌شود: `TELEGRAM_WEBAPP_URL` عمومی HTTPS را ست کنید، همان
  آدرس را در BotFather فعال کنید، API را روی همان origin نگه دارید و
  `TELEGRAM_INIT_DATA_MAX_AGE` را درست بگذارید. `http://localhost` فقط برای
  تست محلی است؛ دکمه‌های Mini App تلگرام HTTPS می‌خواهند.
- ارسال‌ها با `403` یا پیام داشبورد حذف‌شده شکست می‌خورند: ربات چت را
  unavailable می‌کند یا پیام تازهٔ داشبورد می‌فرستد؛ `/start` صریح نتیجهٔ
  uncertain را بازیابی می‌کند. چند پروسه یا توکن تکراری می‌تواند ۴۰۹ بدهد.
- ذخیره‌سازی کانتینر پیش‌نمایش FreeMilk موقت است؛ برای دادهٔ پایدار از
  Docker/release با volume یا Durable Object کلادفلر استفاده کنید. پلن Free
  دوایر‌بل‌آبجکت محدودیت روزانهٔ درخواست/نوشتن ردیف دارد؛ Workers Paid برای
  تولید توصیه می‌شود.

## توسعه

نیازمندی‌ها: Node.js 24+ و npm.

```sh
npm ci               # نصب وابستگی‌ها
npm run dev          # سرور dev روی http://localhost:3000 (webpack)
```

سایر اسکریپت‌ها:

```sh
npm run build        # build تولیدی Node standalone (webpack)
npm run start        # اجرای build تولیدی
npm run typecheck    # tsc برای کد Next و Worker
npm run test         # node:test (SQLite موقت، بدون تلگرام واقعی)
npm run lint         # eslint .
npm run cf:build     # build کلادفلر OpenNext (بدون deploy)
npm run cf:preview   # پیش‌نمایش محلی Worker با .dev.vars
npm run cf:deploy    # build و deploy روی Cloudflare Workers
npm run cf:types     # تولید typeهای محیط Worker
npm run cf:smoke     # تست دودی API یک Worker محلی/پیش‌نمایش با توکن ساختگی
npm run telegram:setup # ست کردن دستورها/منو/Webhook (یا حذف Webhook در VPS polling)
```

`npm test` مهاجرت (تازه/قدیمی/تکرار)، encoding و محدودیت callback، اعتبارسنجی
`initData` و خطاهای config را با SQLite موقت و بدون تلگرام واقعی پوشش می‌دهد.
CI (`.github/workflows/ci.yml`) روی PRها typecheck، test، lint و build را
اجرا می‌کند. تست زندهٔ تلگرام به توکن واقعی و سرور عمومی HTTPS نیاز دارد و
جزء تست‌های واحد نیست.

## انتشار

`version` را در `package.json` (و `package-lock.json`) بالا ببرید و به `main`
push کنید؛ GitHub Actions بسته‌ها را می‌سازد و اگر تگ `v<version>` نباشد
Release منتشر می‌کند. push دستی تگ `v*` هم build و انتشار همان تگ را انجام
می‌دهد:

```sh
git tag -a v0.4.0 -m "v0.4.0"
git push origin v0.4.0
```

دارایی‌ها: `taskmap-windows-x64.zip`، `taskmap-linux-x64.tar.gz` و
`taskmap-macos-x64.tar.gz`. هر کدام خروجی standalone Next، دارایی‌های استاتیک،
باینری Node.js در `runtime/` و launcherها (`start.bat` / `start.sh`) را دارند.

## پشتهٔ فناوری

- **Next.js 16.4.6** (App Router، خروجی standalone) + **React 19.2.6**
- **TypeScript 5.9.3**
- **Tailwind CSS v4** با توکن‌های رنگ GitHub Primer به‌عنوان متغیر CSS
- **better-sqlite3** + **Drizzle ORM** برای لوکال و Node/VPS
- **Drizzle ORM durable-sqlite** + **Cloudflare Durable Objects** برای Worker
- **Vazirmatn** از `next/font/google` (زیرمجموعهٔ عربی، وزن‌های واقعی)
