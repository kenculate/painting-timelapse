# Canvas to Canvas / بوم‌به‌بوم

A bilingual English/Persian painting timelapse studio. This is a static website for GitHub Pages: no build, API key, account, Python, or server-side processing is required.

## Publish on GitHub Pages

1. Create or choose a GitHub repository.
2. Upload **the contents of this folder**, including `vendor/` and `.nojekyll`, to its root. `index.html` must be at the root, not inside another folder. Do not upload the ZIP as the only file.
3. Open **Settings → Pages → Build and deployment**.
4. Select **Deploy from a branch**, choose **main** and **/(root)**, and save.
5. Open the URL GitHub displays when deployment finishes.

All asset paths are relative, so both `username.github.io` and `username.github.io/repository/` work. No GitHub Actions build configuration is needed. See [GitHub’s publishing-source guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Use

1. Choose English or فارسی in the header. Your preference is remembered on this browser.
2. Add JPEG, PNG or WebP progress photos. They are sorted by filename numerically; reorder or remove individual stages as needed.
3. Select the actual artwork’s aspect ratio. The last photo starts as the reference.
4. Position the reference’s four handles **top left, top right, bottom right, bottom left**, then confirm. Use precise percentage coordinates or arrow keys (Shift for larger steps) if needed.
5. Run Auto-align. Check the results. Blank or substantially changed stages may need manual corner confirmation. Uncertain matches are marked for adjustment and block export.
6. Preview the shared crop, set timing and resolution, and create your video. Download it from the result panel.
7. Save the project to continue later. Its JSON file includes the optimized images, order, corners, and settings. Open it through **Open project**.

## Privacy and limits

- Photos never leave the browser. There are no analytics, external CDNs, upload endpoints, or runtime API requests. OpenCV and Mediabunny are included locally in `vendor/`.
- Only the language preference is stored automatically. Save your project before closing the page. Project files contain your photos; keep them private unless you intend to share them.
- Originals are unchanged. Processing images are normalized to JPEG, EXIF orientation is applied, and the longest edge is capped at 1600 pixels.
- Up to 80 photos, 30 MB per input file, and 150 MB per project file. HEIC and ZIP inputs are not supported; extract ZIP files and convert HEIC to JPEG first.
- Desktop Chrome or Edge is recommended. Export uses WebCodecs, preferring H.264 MP4, with VP9/VP8 WebM fallback when available. Video is silent, 30 fps, and has no watermark. Large projects need sufficient memory.
- Auto-alignment matches existing details with ORB and a robust perspective transform. Lighting changes, glare, moving paper, curved canvas, and newly painted-over features can require manual adjustments.
- A shared 4-sided crop avoids missing borders. If overlap is too small, export asks you to fix or remove problematic images. The optional ending reveals the last artwork’s full rectangle.

## Local preview and source

Serve this folder through a local HTTP server, for example `python -m http.server 8000`, and open `http://localhost:8000`. Opening `index.html` directly with `file://` does not support module scripts and workers.

The implementation is deliberately small: `index.html`, `styles.css`, `app.js`, `worker.js` and `i18n.js`. OpenCV runs in a worker so alignment does not block the interface. No artwork photos or personal projects are included in this website.

Bundled third-party code, distributed unchanged except for the Mediabunny bundle’s `.js` extension:

- [OpenCV 4.12.0](https://docs.opencv.org/4.12.0/opencv.js), Apache-2.0; license in `vendor/OPENCV-LICENSE.txt`. [Source](https://github.com/opencv/opencv/tree/4.12.0).
- [Mediabunny 1.66.5](https://www.npmjs.com/package/mediabunny/v/1.66.5), MPL-2.0; license in `vendor/MEDIABUNNY-LICENSE.txt`. [Source](https://github.com/Vanilagy/mediabunny).

## راهنمای فارسی

این پوشه یک سایت کامل و بدون نیاز به نصب یا بیلد است. همهٔ محتویات پوشه، همراه `vendor` و `.nojekyll`، باید در ریشهٔ مخزن GitHub قرار بگیرد. سپس در **Settings → Pages** گزینهٔ **Deploy from a branch** و شاخهٔ **main / (root)** را انتخاب کنید. فایل ZIP را به‌تنهایی داخل مخزن نگذارید؛ ابتدا استخراجش کنید.

عکس‌ها را اضافه کنید، ترتیب را تنظیم کنید و نسبت واقعی بوم را انتخاب کنید. چهار گوشهٔ بوم در عکس مرجع را تأیید کنید و هم‌ترازی خودکار را بزنید. برای مراحل بدون جزئیات مشترک، گوشه‌ها را دستی تنظیم کنید. پس از بررسی پیش‌نمایش، ویدیو بسازید و دانلود کنید.

انتخاب English / فارسی جهت صفحه و تمام کنترل‌ها را تغییر می‌دهد. «ذخیرهٔ پروژه» عکس‌های بهینه‌شده و تنظیمات را در یک فایل نگه می‌دارد؛ برای ادامه، همان فایل را باز کنید. فایل پروژه شامل عکس‌های شماست و نباید همراه کد سایت منتشر شود مگر عمداً بخواهید عکس‌ها را به اشتراک بگذارید.

پردازش روی دستگاه انجام می‌شود و عکس‌ها آپلود نمی‌شوند. فایل‌های اصلی تغییر نمی‌کنند. حداکثر ۸۰ عکس JPG، PNG یا WebP با ضلع بلند پردازشی ۱۶۰۰ پیکسل پشتیبانی می‌شود. ZIP را ابتدا استخراج کنید. برای خروجی MP4 از Chrome یا Edge به‌روز روی رایانه استفاده کنید؛ در مرورگرهای دیگر ممکن است خروجی WebM ساخته شود. صدا یا موسیقی اضافه نمی‌شود.

هم‌ترازی خودکار تغییر نور یا بازتاب روی بوم را حذف نمی‌کند. نمای مشترک کمی برش می‌خورد و می‌توانید نمایش کامل اثر در پایان را فعال کنید. برای اجرای محلی، سایت را با یک HTTP server باز کنید؛ دوبارکلیک روی فایل HTML کافی نیست.
