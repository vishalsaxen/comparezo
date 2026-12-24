# Comparezo

Comparezo helps shoppers in India find the cheapest place to buy. One search shows a product's price on Meesho, Amazon.in, Flipkart, Myntra, JioMart, Snapdeal and others side by side. The cheapest store is worked out from what you actually pay: listed price plus delivery, minus coupons.

The app has two tabs:

- **Comparezo**: search, compare prices, buy where it's cheapest, and sell your own product.
- **Seller Catalog**: public tab with live products from local sellers on the GiaZoNest shop (read-only, refreshed every 30 minutes; only the seller name and city are shown, never contact details). "Sync now" shows only with the admin key. Above the products, an **e-Brochures** row shows premium sellers' approved flip books (GiaZoNest `brochures` where `live`); tapping one opens GiaZoNest's own flip book (`brochure.html?b=<id>&embed=1`) in a window.
- **Linezo**: the owner's sales tracker. It is private: the tab only shows in a browser that has the admin key (entered on the Add products page), and `GET /api/trends` needs the `X-Admin-Key` header. It counts every "Buy" click: clicks per day with a 7-day average, the value of the clicked items, which stores and categories get the clicks, and the most clicked products. Confirmed orders and commission are in the Cuelinks dashboard. You can filter by 7, 30 or 90 days and by category.

## Run it

You need Node.js 22.13 or newer. It uses Node's built-in SQLite, so there is no database to install.

```bash
npm install
npm start          # http://localhost:3000
npm test
```

On first start the app creates `data/comparezo.db` with the categories, then loads the products in `server/catalog.json`. There is no sample data. Delete the `data/` folder to start fresh. You can set `PORT` and `DATA_DIR` to change the port and data location.

## Saving data in Firebase Firestore

Render's free plan wipes the disk on every restart. To keep products, categories and Linezo clicks, connect Firestore (free on Firebase's Spark plan):

1. In the [Firebase console](https://console.firebase.google.com), create a project and open **Build → Firestore Database → Create database** (production mode, location `asia-southeast1` to sit next to the Render server).
2. **Project settings → Service accounts → Generate new private key** downloads a JSON key file. Keep it private and never commit it.
3. On Render, add an environment variable `FIREBASE_SERVICE_ACCOUNT` whose value is the whole JSON file (base64 of it also works). Locally you can instead set `GOOGLE_APPLICATION_CREDENTIALS` to the file's path.

How it works (`server/firestore-sync.js`): the app still uses SQLite while running. On start it copies every table from Firestore into SQLite. After any request that changes data (and every 5 minutes, and on shutdown) it writes only the rows that changed to Firestore, and deletes rows that were removed. Each table is a sub-collection under the document `comparezo/main` (change it with `FIRESTORE_ROOT`, e.g. `comparezo/dev` for testing). The first start with an empty Firestore uploads everything, about 290 writes.

If Firestore can't be read on start (for example a wrong key), the app still starts but saving is turned off, so it can never overwrite good data with an empty database. Check the Render logs for a line starting with `Firestore`.

Spark limits are 20,000 writes and 50,000 reads a day. Each restart reads every row once, and each Buy click is one write. If store feeds are turned on later, their `feed_seen` history can be large, so watch the usage page in Firebase.

## The gate screen and Firebase Hosting

Render's free server sleeps when nobody visits, and waking it shows Render's own black loading page for up to a minute. To hide that, the front end (`public/`) is also published to Firebase Hosting at **https://comparezo.web.app**, which is always on. That page shows a shop-shutter gate (`public/gate.js`) straight away, keeps asking the Render server until it answers, loads the first products, and then rolls the shutter up. On Render itself the same gate shows briefly while products load.

- `gate.js` sends every `/api/...` call to `https://comparezo.onrender.com` when the page isn't on Render or localhost. The server allows those calls from `comparezo.web.app`, `comparezo.firebaseapp.com` and the custom domain `comparezo.giazonest.com` (CORS). Add more addresses, such as a custom domain, with `CORS_ORIGINS` (comma separated).
- `.github/workflows/firebase-hosting.yml` publishes `public/` to Firebase Hosting on every push to `main` that changes it. It needs a repository secret `FIREBASE_SERVICE_ACCOUNT` with a service account key for the `comparezo` project. That account needs the **Firebase Hosting Admin**, **Cloud Run Viewer** and **API Keys Viewer** roles.

## Pages for Google (stores, categories, comparisons)

The app uses `#` addresses, which Google treats as one page. So `scripts/seo-pages.js` writes plain HTML pages with real addresses from the live deals:

- `/stores/<store>/` for every store with at least 3 live deals, like `/stores/myntra/`
- `/deals/<category>/` and `/deals/<category>/<sub-category>/` for categories with at least 3 deals
- `/compare/<a>-vs-<b>/` for the store pairs listed in `scripts/compare-pairs.json` (add pairs there)
- hub pages `/stores/`, `/deals/`, `/compare/`, and `public/sitemap.xml`

The Firebase Hosting workflow runs it before each deploy and every day at 6 AM India time. The pages are not committed. To try it locally: `node scripts/seo-pages.js` (or `--from saved-deals.json`), then open `public/stores/index.html` through `npm start`.

## How it fits together

| Part | Where | What it does |
| --- | --- | --- |
| Server | `server/app.js` | JSON API built with Express |
| Database | `server/db.js` | Tables: `products`, `offers` (one row per store price), `purchases`, `categories` |
| Cheapest price | `server/pricing.js` | You pay = price + delivery − coupon. If two stores tie, the faster delivery wins. |
| Linezo trends | `server/trends.js` | Daily units and revenue, change compared with the previous period, store and category share, best sellers |
| Front end | `public/` | Plain HTML, CSS and JS with no build step. `#compare` and `#linezo` switch tabs. |

### API

- `GET /api/products?q=&category=`: search products, each with its lowest price
- `GET /api/products/:id?extras=1`: all store offers, the cheapest one, and how much you save
- `POST /api/purchases` with `{offerId}`: records a Buy click, which feeds Linezo
- `GET /api/trends?days=30&category=`: the data behind Linezo (needs the `X-Admin-Key` header)
- `GET /api/categories`: the category tree, each category with its `subcategories`
- `POST /api/categories` with `{name, parentId?}`, `PATCH /api/categories/:id` with `{name}` or `{move: "up"|"down"}`, and `DELETE /api/categories/:id`: edit categories. These need the `X-Admin-Key` header.

## Categories

Categories and sub-categories are stored in the database, not in code, so they can be changed while the app runs. They follow the same shape as giazonest: each category has a list of sub-categories, and "Other" always sorts last. The app starts with **Fashion & Clothing** (Men's Wear, Women's Wear, Kids' Wear, Footwear, Bags & Accessories, Leather, Other) plus the earlier top-level categories. It also imports GiaZoNest's full list (`server/category-sets/giazonest.js`): 21 categories, 141 sub-categories and 117 types (sub-sub-categories, used by School & Education), such as Home & Kitchen, Doctors, Real Estate and School & Education › Music › Sitar.

Starting categories come in sets (`SETS` in `server/categories.js`). Each set is added once, the first time the app starts with it, and the `category_sets` table remembers which ones were added, so a category you delete doesn't come back. To add more starting categories, append a new set.

To edit them, set an `ADMIN_KEY` environment variable on the server, open `/categories.html` (linked as "Manage categories" in the footer), and enter the key. You can add, rename, reorder and delete categories and sub-categories there. Renaming also updates existing products. A category that is still used by a product can't be deleted. Without `ADMIN_KEY`, editing is turned off.

Products pick a sub-category when the category has them, and a type when the sub-category has types. Shoppers can narrow search results by sub-category and type. Products store these in `category`, `sub_category` and `type`.

## Getting real prices

Prices come from products added by hand (see below) or from store feeds. Automatic prices need each store's official partner feed, for example the Amazon Associates Product Advertising API or the Flipkart Affiliate API. Copying prices off store websites is against most stores' terms. Each feed would write into the `offers` table. Each feed would also store the exact product link in `offers.url`.

## New arrivals from store feeds

The Comparezo tab has a **New arrivals, last 20 days** section (`GET /api/new-arrivals?days=20&store=&category=`). It fills from the stores' official partner APIs. Nothing is scraped. Each feed turns on only when its keys are set as environment variables, and feeds refresh every `FEED_INTERVAL_HOURS` (default 6). `GET /api/feeds` shows which feeds are connected and the last run. `POST /api/admin/feeds/run` with the `X-Admin-Key` header runs them now.

Stores don't publish an "uploaded on" date, so a product's arrival date is its store release date when the feed gives one, otherwise the moment Comparezo first saw it (`feed_seen` table).

| Store | How new products are found | Environment variables |
| --- | --- | --- |
| Flipkart | Affiliate API Delta Feed. The first run saves the current catalogue as a baseline (not new) and adds the first 40 in-stock products of each category to the site as normal products. Later runs add products whose id was never seen before. | `FLIPKART_AFFILIATE_ID`, `FLIPKART_AFFILIATE_TOKEN`, optional `FLIPKART_CATEGORIES` (JSON map of Flipkart category to `[category, sub-category]`) |
| Amazon.in | Creators API (replaced PA-API 5 in 2026) `searchItems` sorted by `NewestArrivals`, using `releaseDate` when present | `AMAZON_CREATORS_CLIENT_ID`, `AMAZON_CREATORS_CLIENT_SECRET`, `AMAZON_PARTNER_TAG`, optional `AMAZON_SEARCHES` (JSON list), `AMAZON_TOKEN_URL`, `AMAZON_API_BASE`, `AMAZON_MARKETPLACE` |
| Meesho | No public product or affiliate API, so not connected | none |

Defaults for the Flipkart categories and Amazon searches are in `server/feeds/index.js`. The "first seen" history lives in the database, so connect Firestore for these dates to survive restarts.

## Finding products with Google Shopping (SerpApi)

"Find in stores" on `/products.html` can search Google Shopping India through [SerpApi](https://serpapi.com). One search covers Amazon.in, Flipkart, Croma, Reliance Digital, Vijay Sales, JioMart and other stores Google lists. Set `SERPAPI_KEY` on Render to your SerpApi key (dashboard → API Key). Without it, the source is listed under "Not searched".

How a search such as "Google Pixel 11 128GB" works (`server/serpapi.js`):

1. One `google_shopping` search for India.
2. Only the exact product is kept (`server/variant.js`). Other models (Pro, 11a, XL), other storage sizes, cases, screen guards and renewed phones are left out. This only applies to searches with a model number or size, so "cotton kurta set" is left alone.
3. For up to `SERPAPI_DETAIL_LOOKUPS` matches (default 2), a `google_immersive_product` lookup lists every store selling it, with each store's price and **its own product link**. Google's own links are never used, so Buy goes straight to the store through your commission links.

Step 3 runs only when needed: for matches from stores that have no store link and aren't in `server/stores.js`, or when fewer than 3 stores could be linked. So most searches use 1 SerpApi search and at most 1 + `SERPAPI_DETAIL_LOOKUPS`. The free plan has 250 a month. Repeating a search within `SERPAPI_CACHE_HOURS` (default 6) uses none. The "Searched" box shows how many were used. SerpApi reads Google's results, not the store websites.

The same variant check runs on every source: a listing with all the search words but another model or size shows as "Different model (pro)" or "Different size (256gb)" instead of "Same product", so it isn't ticked automatically.

### Bright Data as the backup

If SerpApi fails, for example because the month's searches are used up, the key is wrong or it's down, Find in stores automatically uses [Bright Data](https://brightdata.com)'s SERP API instead (`server/brightdata.js`). Bright Data's free plan has 5,000 requests a month, and each search is one request. The Google Shopping line in **Searched** says which one answered ("Through Bright Data (SerpApi failed: ...)").

To turn it on, set both of these on Render:

- `BRIGHTDATA_API_KEY`: from Account settings → API keys.
- `BRIGHTDATA_ZONE`: the name of your SERP API zone, from Proxies & Scraping → SERP API.

`SHOPPING_ORDER` sets which provider is tried first (default `serpapi,brightdata`). Use `brightdata,serpapi` to save your SerpApi searches.

Bright Data has no store lookup like SerpApi's. A listing with the store's own link uses it. A store listed in `server/stores.js` opens that store's search for the product. Other stores are skipped.

### Quick commerce: Blinkit, Zepto, Swiggy Instamart, BigBasket

Find in stores also searches quick-commerce apps through [QuickCommerce API](https://quickcommerceapi.com) (`server/quickcommerce.js`) and shows them as the **Quick commerce** source. One search asks every app at once (`/v1/groupsearch`) and costs **1 credit per app that answers**. Apps that fail cost nothing. The free plan gives 100 credits, so with the default 4 apps that's about 25 searches. Repeating a search within 6 hours uses none. Out-of-stock items are left out, and the same exact-product rules apply (size, model, accessories).

Settings on Render:

- `QCOM_API_KEY`: required, from quickcommerceapi.com/dashboard.
- `QCOM_PLATFORMS`: apps to search, comma-separated and spelled as the API spells them. The default is `BlinkIt,Zepto,Swiggy,BigBasket`. Others include `DMart`, `JioMart`, `Minutes` (Flipkart Minutes), `Amazon`, `Flipkart`, `Nykaa`, `Myntra`, `Meesho`, `Ajio`, `FirstCry`. Each app adds 1 credit per search.
- `QCOM_LAT`, `QCOM_LON`: the location the prices are for. Quick-commerce prices and stock change by area. The default is Bengaluru (12.9716, 77.5946).
- `QCOM_PINCODE`: needed only for DMart, JioMart and Minutes. Without it they are skipped.

Tick the listings, review, and add. The product then shows on the Comparezo tab (`#compare`) with each store's price, like any other product. Prices are saved when you add the product. To update them later, search again and edit the product.

## Adding products by hand

Store APIs are hard to get, so you can also add products yourself. Open `/products.html` (linked as "Add products" in the footer) and enter the `ADMIN_KEY`. Fill in a product, its category, and for each store its price and product link. These links earn commission through Cuelinks like any other store link.

With Firestore connected (see above), products added on that page are kept across restarts. Without it they are wiped when the free Render server restarts; in that case click **Copy list** and add the result to `server/catalog.json`.

The page lists every product, and **Delete** removes it from the site and the database (Linezo keeps its click history). Once you've entered the admin key, product pages on the main site also show a **Delete this product** button in that browser. Products in `server/catalog.json` load on every start, and a product taken out of that file is removed from the site on the next start. Every product in that file loads on start (`server/catalog.js`), and `npm test` checks the file is valid.

### Uploading products from Excel

Under **Upload products from Excel** on `/products.html`, upload an `.xlsx` or `.csv` file with one store link per row: **Name**, **Image**, **URL** and **Price**, plus optional MRP, Delivery, Store, Category, Sub-category, Type and Details. **Download the Excel template** gives the layout. Rows with the same name become one product with several stores; a product already on the site gets the new links added; links already there are skipped. Rows without a Category use the category picked on the page. Up to 500 rows per upload. The browser reads the file (`public/sheet.js`, no outside library) and sends the rows to `POST /api/admin/products/bulk` (`server/bulk.js`).

**Download with affiliate links** returns the same sheet with an "Affiliate link" column: each URL goes to EarnKaro first, then to Admitad's deeplink API for stores your Admitad website has joined (`POST /api/admin/affiliate-links`). The Admitad part signs in with the scopes `advcampaigns_for_website deeplink_generator`, which must be allowed for your Admitad API app. Neither EarnKaro nor Admitad provides product names, photos or prices, so those come from your sheet. ExtraPe has no API and its Chrome extension can't run inside a website; paste ExtraPe links in the URL column and fill in Store.

**Deals from Excel.** Under **Upload deals from Excel** (below Add deal), upload a sheet with Title and URL, plus Store, Coupon code, Details, Image and Ends on. Dates can be `2026-12-31`, `31/12/2026` or an Excel date cell. A deal with the same link and code as a saved one is skipped (`POST /api/admin/my-deals/bulk`). **Download my deals as Excel** saves them in the same layout.

**Download all products as Excel** saves every product in the same layout, so it doubles as a backup you can upload again.

## Earning commission with Cuelinks

Set `CUELINKS_CID` to the number from the Cuelinks JavaScript code (Dashboard → Installation → JavaScript). Buy buttons and deal links then go through `/api/go/…`, which sends the shopper to a `linksredirect.com` Cuelinks link built on the server, for stores no other network covers.

Cuelinks' page script (`cuelinksv2.js`) is off by default, because it counted clicks on Comparezo's own links (`comparezo.onrender.com/api/go/…`) as unmonetized traffic. Set `CUELINKS_PAGE_SCRIPT=on` to load it again through `/affiliate.js`.

Stores Cuelinks doesn't pay for never get a Cuelinks link: amazon.in, amazon.com, amzn.in, cashify.in and alonge.in by default (see `server/link-routing.js`). They go through EarnKaro, Aff Alliances, INRDeals or an Admitad deeplink, else the plain store link. Add more stores with `CUELINKS_SKIP`, for example `CUELINKS_SKIP=foo.in, bar.com`. Links that already are affiliate redirects (bit.ly, linksredirect.com, ypetp.com, ekaro.in and others) and Comparezo's own links are never wrapped again; add more redirect hosts with `AFFILIATE_REDIRECT_HOSTS`.

### Commission links with EarnKaro

Set `EARNKARO_API_KEY` to your EarnKaro API key. "Buy on <store>" then goes through `/api/go/<offer>`, which asks EarnKaro (`server/earnkaro.js`) for your commission link and sends the shopper there. Each link is converted once and remembered. If EarnKaro doesn't support the store or is down, the shopper goes to the plain store link. The key stays on the server.

### Commission links with Aff Alliances

Aff Alliances (affalliances.com) has no public publisher API, so there is nothing to auto-fill: no deeplink, coupon or earnings endpoints. What you get after approval is a tracking link for each offer you take (from the Offers page or your account manager). Put them in `AFFALLIANCES_LINKS`, one per store as `<store domain>=<tracking link>`, separated by `;` or new lines, for example:

```
lenovo.com=https://track.example/click?o=12&a=34&url={url};asus.com=https://track.example/click?o=56&a=34
```

If the link contains `{url}`, the shopper's product link is put there (URL-encoded), so they land on the product; without it they land on the offer's own page. Buy (`/api/go/<offer>`), your own deals and "Download with affiliate links" then use the Aff Alliances link for those stores whenever EarnKaro gives no commission link. Earnings are typed in on `/earnings.html` from the Aff Alliances dashboard (`server/affalliances.js`).

### Commission links with INRDeals

On publisher.inrdeals.com, use the Link Generator to make one link for each store you want (any page of the store is fine). Paste those links into `INRDEALS_LINKS`, separated by `;` or new lines, for example:

```
https://linkinr.com/?campaign_id=u0wYtw&inventory_id=mZnr6J&url=https%3A%2F%2Fwww.biba.in%2F
```

The store is read from the link's `url=` part (`<store domain>=<link>` also works). Any product page on that store then gets the same `campaign_id` and `inventory_id` with its own `url`. Buy, your own deals and "Download with affiliate links" use it after EarnKaro and Aff Alliances, before Cuelinks (`server/inrdeals.js`).

INRDeals has publisher APIs (transactions, coupons, stores), but each needs API access requested first (profile menu, API Key, Request API Access). Until that is approved, INRDeals earnings are typed in on `/earnings.html`.

### Deals and coupons

Set `CUELINKS_API_KEY` to your Cuelinks API key (cuelinks.com/api-key; a legacy full-access key works). The home page then shows a "Number of deals now" section (with the live count) with live offers from the Cuelinks Publisher API (`server/deals.js`), refreshed at most once an hour. The key stays on the server. To check the key and see what Cuelinks sends, use **Check Cuelinks deals** on the Add products page (it calls `/api/admin/deals/check`). Without the key, the section stays hidden.

**Admitad (Mitgo) deals.** Set `ADMITAD_CLIENT_ID`, `ADMITAD_CLIENT_SECRET` (Admitad → Settings → Credentials) and `ADMITAD_WEBSITE_ID` (your ad space ID). The deals section then also lists live coupons for the stores your website joined in Admitad (`server/admitad.js`, coupons API with scope `coupons_for_website`), refreshed at most once an hour. Their links are Admitad tracking links, so they earn as they are. **Check Admitad deals** on the Add products page shows what Admitad sends.

**Your own deals.** EarnKaro has no deals feed, so deals from the EarnKaro app are added by hand under **Add deal** on `/products.html` (title, store, coupon code, link, end date). They are saved in Firebase, show before the Cuelinks deals, and are hidden after their end date. With `EARNKARO_API_KEY` set, "Get deal" goes through `/api/go/deal/<id>` and becomes your EarnKaro link.

## Buying

"Buy on <store>" opens that store in a new tab. If the offer has a product link (`offers.url`), it opens that link. Otherwise it opens the store's own search for the product name (see `server/stores.js`). Comparezo doesn't take payment itself.

Each of those clicks is counted in Linezo. Without Firestore connected, the click history is wiped when the free Render server restarts. Confirmed orders come from Cuelinks' own reports.

## Shopping assistant

A chat on the shop page. Shoppers ask "cheapest Tata Tea Gold 1 kg?" or "earbuds under ₹2,000" and get Comparezo's prices, each with a **Buy** button that goes through the usual commission links (`server/assistant.js`, `public/assistant-widget.js`).

- **Where it's controlled:** **Admin → Assistant** (`/assistant.html`, same admin key):
  - **Show to shoppers:** off by default. When on, an **Ask Comparezo** button appears on the shop page.
  - **Search stores live when the catalog has nothing:** off by default. It uses Find in stores, so it spends SerpApi, Bright Data and QuickCommerce searches and credits, at most **Live store searches a day**.
  - **Shopper messages a day:** a cap for everyone together, to protect your Anthropic bill. Each address can also send at most 20 messages per 10 minutes.
  - **First message:** the greeting shoppers see.
  - **Extra instructions:** optional, for tone or what to mention.
  - **Usage:** messages, live searches and tokens per day.
  - **Try it:** works even while the assistant is off for shoppers.
- **How it answers:** Claude uses tools that read the Comparezo catalog (`search_products`, `get_product`), plus `search_stores` when live search is on. It's told never to state a price or store that a tool didn't return. It picks the products to show as cards with `show_products`, and the server adds the Buy links. Settings and usage are kept in Firestore with the rest of the data.
- **Settings on Render:**
  - `ANTHROPIC_API_KEY`: required, from platform.claude.com → API keys.
  - `ASSISTANT_MODEL`: optional, default `claude-haiku-5-5`, the fastest and cheapest.
