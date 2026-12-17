# راهنمای ربات تلگرام و Mini App تسک‌مپ

این سند راهنمای پیاده‌سازی، راه‌اندازی و استفاده از حالت‌های تلگرام TaskMap است. حالت
محلی (بدون متغیرهای تلگرام) تک‌کاربره می‌ماند. برای حالت‌های تلگرام باید
`TASKMAP_MODE=telegram` (Webhook) یا `TASKMAP_MODE=vps` (فقط Node/VPS؛ Long Polling پیش‌فرض) صریح باشد؛ تنظیم توکن/secret بدون حالت یا پیکربندی ناقص
خطای `503` و صفحهٔ خطای پیکربندی می‌دهد و هرگز بی‌صدا به حالت محلی برنمی‌گردد.

## تصمیم‌های محصولی
- **تایید = انجام‌شدن:** تیک زدن یک تسک همان تایید آن است؛ گردش کار تاییدکنندهٔ جدا وجود ندارد.
- **عمومی و چندکاربره:** هر کاربر تلگرام در اولین `/start` یا اولین باز شدن Mini App به‌صورت خودکار ثبت می‌شود. داده‌ها با `user_id` تاییدشدهٔ تلگرام جدا می‌شوند و allowlist وجود ندارد.
- **پیام واحد:** در هر چت فقط یک پیام داشبورد نگه داشته می‌شود و با هر کلیک دکمه‌های شیشه‌ای همان پیام ویرایش می‌شود (`editMessageText`)؛ برای کلیک‌ها پیام جدید فرستاده نمی‌شود. پیام هر دستور کاربر پاک می‌شود تا پیام داشبورد آخرین پیام چت بماند؛ با `/start` پیام خود کاربر و منوی قبلی پاک می‌شوند و یک پیام تازه برای منو فرستاده می‌شود.

## امکانات ربات
- دستورها: `/start`، `/today`، `/help`، `/settings`.
- دکمه‌های شیشه‌ای نسخه‌دارند: `view_epoch` برای صفحه/نما و نسخهٔ رخداد برای هر تسک. تیک/برگرداندن، حذف با تایید ۵ دقیقه‌ای (فقط یک روز یا کل سری)، روز قبل/امروز/روز بعد، آمار، به‌روزرسانی، «➕ تسک جدید» و `web_app` برای تقویم و راهنما.
- صفحه‌بندی: ۸ تسک در هر صفحه با دکمه‌های صفحهٔ قبل/بعد در همان پیام؛ شمارش کل و انجام‌شده برای همهٔ تسک‌های روز است.
- افزودن تسک در چت تعاملی است: با «➕ تسک جدید» ربات متن تسک را می‌خواهد؛ پس از ارسال، پیام کاربر پاک می‌شود و در همان پیام داشبورد عنوان و انتخاب «روزانه / فقط امروز» نمایش داده می‌شود. بعد از انتخاب، تسک ساخته می‌شود و داشبورد به نمای روز برمی‌گردد. **ویرایش عنوان** همچنان در Mini App انجام می‌شود (ویرایش عنوان تسک روزانه کل سری را عوض می‌کند).
- Webhook فقط یک عمل نرمال‌شده را در `telegram_inbox` ثبت می‌کند و `2xx` می‌دهد؛ worker آن را حداکثر یک‌بار برای هر `update_id` اعمال می‌کند. پاسخ `answerCallbackQuery` در همان پاسخ Webhook برمی‌گردد و در قفل/Webhook تماس شبکه‌ای انجام نمی‌شود.
- worker ترتیب صف هر چت را حفظ می‌کند؛ یک job ادغام‌شدنی برای هر داشبورد، فاصلهٔ ۱ ثانیه‌ای در هر چت، سقف ۴ درخواست هم‌زمان، ۸ تلاش با backoff ۱ تا ۶۰ ثانیه و انتظار کامل `retry_after` را رعایت می‌کند.
- اگر پیام داشبورد حذف/غیرقابل‌ویرایش شود، پیام تازه فرستاده می‌شود. ارسال نامطمئن (`creating` پس از ری‌استارت یا timeout/5xx) تا `/start` یا `/today` صریح دوباره تلاش نمی‌شود؛ خطای ۴۰۳ وضعیت `unavailable` می‌گیرد. `/start` منوی قبلی را پاک می‌کند و منوی تازه می‌فرستد؛ `/today` همان پیام را ویرایش می‌کند.
- `/help` و `/settings` در همان پیام داشبورد و با دکمهٔ برگشت نمایش داده می‌شوند.

## امنیت و منطقهٔ زمانی
- Mini App ابتدا `initData` را با `Authorization: tma <initData>` به `POST /api/telegram/session` می‌فرستد و یک نشست opaque ۱۲ ساعته می‌گیرد. توکن فقط در حافظهٔ صفحه می‌ماند (نه URL یا `localStorage`) و درخواست‌های API با `Authorization: Bearer` می‌روند. اگر reload بعد از پنجرهٔ ۵ دقیقه‌ای `initData` باشد، کاربر برای بازکردن دوباره از ربات راهنمایی می‌شود.
- اعتبارسنجی `initData` با HMAC-SHA256 و `TELEGRAM_BOT_TOKEN` است؛ کلید تکراری، طول بیش از ۱۶ کیلوبایت، `auth_date` قدیمی‌تر از `TELEGRAM_INIT_DATA_MAX_AGE` (پیش‌فرض ۳۰۰ ثانیه) و بیش از ۶۰ ثانیه جلوتر از ساعت سرور رد می‌شوند. گزینهٔ ۰ (بدون انقضا) پذیرفته نیست.
- Webhook هدر `X-Telegram-Bot-Api-Secret-Token` مطابق `TELEGRAM_WEBHOOK_SECRET` می‌خواهد؛ سقف بدنه ۲۵۶ کیلوبایت و سقف JSON API ۱۶ کیلوبایت است. `update_id` تکراری با `INSERT … ON CONFLICT DO NOTHING` رد می‌شود.
- منطقهٔ زمانی هر کاربر در دیتابیس ذخیره می‌شود. در حالت تلگرام منطقهٔ حساب در ابتدا ثابت است (`TELEGRAM_DEFAULT_TIMEZONE`) و Mini App دکمهٔ صریح «استفاده از منطقهٔ دستگاه» دارد؛ در حالت محلی منطقهٔ دستگاه حفظ می‌شود. «امروز» و شروع تسک‌های روزانه با همان منطقه حساب می‌شوند، نه UTC.
- عنوان تسک‌ها و پیام‌های ربات از سرورهای تلگرام عبور می‌کنند و در SQLite سرور شما ذخیره می‌شوند.
- برای حذف کامل دادهٔ یک کاربر، ردیف او را از `users` حذف کنید (تسک‌ها، تکمیل‌ها، داشبوردها، نشست‌ها و jobهای outbox cascade می‌شوند). ردیف‌های `failed` صف ورودی برای بررسی می‌مانند. دکمهٔ «حذف همه» در ربات وجود ندارد. از volume و فایل‌های WAL پشتیبان بگیرید.
- در حالت محلی API احراز هویت ندارد؛ فقط روی `127.0.0.1` گوش بدهید.

## راه‌اندازی
1. ربات را در [@BotFather](https://t.me/BotFather) با `/newbot` بسازید و توکن را بردارید.
2. TaskMap را روی دامنهٔ عمومی HTTPS با دیسک/volume ماندگار برای SQLite و یک فرایند Node همیشه‌روشن اجرا کنید (ذخیره‌سازی کانتینر پیش‌نمایش FreeMilk موقت است).
3. متغیرهای محیطی:
   - `TASKMAP_MODE=telegram` — حالت صریح تلگرام.
   - `TELEGRAM_BOT_TOKEN` — توکن ربات (فقط سمت سرور؛ هرگز کامیت نشود).
   - `TELEGRAM_WEBHOOK_SECRET` — رشتهٔ تصادفی با `A-Z a-z 0-9 _ -` و طول ۱ تا ۲۵۶ (مثلاً `openssl rand -hex 32`).
   - `TELEGRAM_WEBAPP_URL` — آدرس HTTPS مینی‌اپ (مثلاً `https://taskmap.example.com`).
   - اختیاری: `TELEGRAM_BOT_USERNAME`، `TELEGRAM_DEFAULT_TIMEZONE` (پیش‌فرض `Asia/Tehran`)، `TELEGRAM_INIT_DATA_MAX_AGE` (پیش‌فرض `300` ثانیه). `TELEGRAM_TEST_ENV=1` فقط برای محیط آزمایشی تلگرام است (HTTP و مسیر `/bot<token>/test/`).
4. یک‌بار اسکریپت راه‌اندازی را اجرا کنید. ابتدا `GET /api/ready` (پیکربندی، مهاجرت، DB و ضربان worker) و `getMe` را بررسی می‌کند، سپس Webhook را با `secret_token`، `max_connections=1` و `allowed_updates` تنظیم می‌کند (pendingها فقط با `--drop-pending` حذف می‌شوند) و دستورها، منو و توضیحات را می‌گذارد:
   ```sh
   npm run telegram:setup
   # حذف pendingها فقط با انتخاب صریح:
   npm run telegram:setup -- --drop-pending
   ```
5. در BotFather: `/mybots` → ربات → **Bot Settings** → **Configure Mini App** → **Enable Mini App** و همان `TELEGRAM_WEBAPP_URL` را وارد کنید. مینی‌اپ را روی همان دامنه نگه دارید (Bot API 10.2+ متدهای Mini App را از دامنه‌های دیگر محدود می‌کند).
6. نمونهٔ Docker (پشت reverse proxy با HTTPS؛ Webhook تلگرام روی پورت‌های ۴۴۳/۸۰/۸۸/۸۴۴۳ است):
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

## حالت VPS (Node + Long Polling + Mini App اختیاری)
مود `TASKMAP_MODE=vps` فقط روی Node/VPS اجرا می‌شود و همان ربات، داشبورد، افزودن تعاملی، نشست‌ها و محدودیت‌های تلگرام را ارائه می‌دهد؛ اما آپدیت‌ها را به‌صورت پیش‌فرض با **long polling** می‌گیرد و به Webhook Secret یا مسیر عمومی Webhook نیاز ندارد. Mini App اختیاری است: با `TELEGRAM_WEBAPP_URL` (HTTPS عمومی، یا `http://localhost` برای تست محلی) دکمه‌های `web_app` و منوی مینی‌اپ فعال می‌شوند؛ خالی گذاشتن آن ربات را فقط روی پیام‌های ربات اجرا می‌کند.
1. TaskMap و reverse proxy با HTTPS (مثلاً Caddy یا Nginx + Let's Encrypt) را روی یک دامنهٔ عمومی اجرا کنید که به `127.0.0.1:3100` (یا پورت dev) وصل می‌شود و همان origin را برای Mini App به کار ببرید. برای اجرای محلی بدون Mini App، reverse proxy لازم نیست.
2. در `.env` یا محیط اجرا بگذارید: `TASKMAP_MODE=vps`، `TELEGRAM_BOT_TOKEN`؛ `TELEGRAM_WEBAPP_URL=https://...` فقط اگر Mini App می‌خواهید؛ `TELEGRAM_VPS_TRANSPORT` پیش‌فرض `polling` است و فقط برای `webhook` نیاز به `TELEGRAM_WEBHOOK_SECRET` دارید (در آن حالت اگر `TELEGRAM_WEBAPP_URL` خالی است، `TELEGRAM_WEBHOOK_URL` هم لازم است).
3. با `npm run dev` (محلی)، یا `npm run build && npm start` / launcher بستهٔ release (VPS) یک پروسهٔ همیشه‌روشن Node با volume/دیسک پایدار برای `data/tasks.db` اجرا کنید؛ فقط یک poller هم‌زمان.
4. یک‌بار `npm run telegram:setup` را اجرا کنید. در polling، اسکریپت Webhook را حذف می‌کند و خالی بودن آن را بررسی می‌کند؛ در webhook آن را ست می‌کند. اگر `TELEGRAM_WEBAPP_URL` ست شده باشد، همان را در BotFather → Configure Mini App فعال کنید.
5. در حالت polling، نشست یا اجرای هم‌زمان دیگری (Poller دوم یا Webhook فعال) خطای ۴۰۹ در لاگ می‌دهد؛ setup را دوباره اجرا کنید. تغییر `TELEGRAM_VPS_TRANSPORT` نیازمند restart و setup دوباره است. دادهٔ VPS در فایل SQLite جداست و با Durable Object همگام نمی‌شود؛ از volume و WAL پشتیبان بگیرید.
6. عیب‌یابی خطاهای رایج:
   - `getUpdates: Conflict … while webhook is active` یا اجرای دوم poller: `npm run telegram:setup` را اجرا کنید (Webhook را پاک می‌کند) و مطمئن شوید فقط یک پروسه بالاست.
   - `getUpdates: Unauthorized` همراه `:test` در لاگ: `TELEGRAM_TEST_ENV=1` است. این گزینه همهٔ فراخوانی‌ها را به Bot API آزمایشی (`/bot<token>/test/`) می‌فرستد و توکن ربات معمولی را رد می‌کند؛ برای ربات واقعی `TELEGRAM_TEST_ENV=0` بگذارید و سرور را restart کنید.
   - `Server readiness failed … failed checks: polling` دیگر رخ نمی‌دهد؛ وضعیت polling در `/api/ready` فقط اطلاعاتی است (`polling` + `pollingError`) و با خطای موقت `getUpdates` سرویس ناسالم اعلام نمی‌شود تا خود setup قابل اجرا بماند. برای دیدن خطای واقعی لاگ سرور را ببینید.
   - هشدار `"next start" does not work with "output: standalone"` بی‌خطر است و سرور سرو می‌شود؛ یا از بستهٔ release (`./start.sh`) استفاده کنید.

## حالت Cloudflare Workers
برای اجرای ربات روی Cloudflare Workers از شاخهٔ `worker` و `wrangler.jsonc` استفاده کنید. کل SQLite و صف پس‌زمینه در یک Durable Object با نام `global` از کلاس `TaskmapStore` است؛ D1، R2 و Containers استفاده نمی‌شوند.
1. `npx wrangler login` و سپس `npm run cf:deploy`. آدرس خروجی deploy (مثلاً `https://<name>.<subdomain>.workers.dev`) را در `TELEGRAM_WEBAPP_URL` در `wrangler.jsonc` بگذارید و دوباره deploy کنید.
2. `npx wrangler secret put TELEGRAM_BOT_TOKEN` و `npx wrangler secret put TELEGRAM_WEBHOOK_SECRET`؛ مقادیر را در گیت نگذارید.
3. برای اجرای اسکریپت راه‌اندازی، `.dev.vars.example` را به `.dev.vars` کپی کنید و فقط `TELEGRAM_BOT_TOKEN` و `TELEGRAM_WEBHOOK_SECRET` را در آن بگذارید (فایل در `.gitignore` است). اگر `.dev.vars` نباشد، اسکریپت از `.env` یا متغیرهای محیطی می‌خواند. `npm run telegram:setup:cf` آدرس عمومی و `TASKMAP_MODE` را از `wrangler.jsonc` می‌خواند؛ سپس در BotFather همان آدرس را در Configure Mini App فعال کنید.
4. در حالت Worker، `GET /api/ready` اتصال SQLite و migrationهای Durable Object را بررسی می‌کند و به heartbeat همیشه‌روشن نیاز ندارد. دادهٔ دائمی در Durable Object است؛ برای پشتیبان‌گیری از export/PITR استفاده کنید. Workers Paid برای تولید پیشنهاد می‌شود و Free محدودیت درخواست و نوشتن روزانه دارد.

## داده، محدودیت و مهاجرت
- جدول‌های جدید: `users`، `dashboard_messages`، `telegram_inbox`، `telegram_outbox`، `telegram_sessions`، `task_events`، `task_operations`، `worker_state`؛ ستون `user_id` روی `tasks`.
- مهاجرت نسخه‌دار `schema_migrations` روی استارت اجرا می‌شود؛ تسک‌های محلی قبلی به کاربر محلی منتقل می‌شوند و ردیف‌های dedup قدیمی به‌عنوان `legacy/done` به صف ورودی می‌روند.
- `GET/PATCH /api/me` کاربر، تنظیمات (`intensityMode`/`fixedMax`) و «امروز» را برمی‌گرداند/فقط فیلدهای تغییرکرده را در تراکنش ادغام می‌کند.
- ساخت تسک در حالت تلگرام به ۱۰ تسک در دقیقه و ۵۰۰۰ تسک ذخیره‌شده در هر حساب محدود است؛ دادهٔ قدیمی بیشتر همچنان خواندنی/تیک‌زدنی/حذف‌شدنی است. `PATCH /api/tasks/[id]` فقط `{title}` یا `{date, done, version?}` را می‌پذیرد؛ نسخهٔ کهنه `409` و بازخوانی UI می‌دهد. `POST /api/tasks` با `Idempotency-Key` پاسخ تکراری امن می‌دهد.
- بازهٔ آمار حداکثر ۸۰۰ روز است و بازهٔ بیشتر با خطای ۴۰۰ رد می‌شود.

## بررسی و محدودیت‌ها
- ساخت و typecheck از طریق `publish_preview` انجام شد.
- تست‌های `node:test` برای مهاجرت، callback، اعتبارسنجی `initData` و پیکربندی با SQLite موقت اضافه شدند؛ CI روی PR آن‌ها را اجرا می‌کند.
- تست زندهٔ ربات/Mini App با تلگرام واقعی نیاز به توکن و سرور عمومی HTTPS دارد و در این محیط انجام نشد.
- SQLite تک‌فایلی برای شروع مناسب است؛ از volume پشتیبان بگیرید. برای مقیاس بزرگ‌تر، Postgres گزینهٔ بعدی است.
