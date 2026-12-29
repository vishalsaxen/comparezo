// Privacy policy, About and Contact pages, built with the same header and footer as the store pages
// (scripts/seo-pages.js). Google AdSense needs a privacy policy that says how ads and cookies work.
// Keep the privacy policy true to what the site does: if a feature starts collecting something new
// (or stops), change it here and update UPDATED.
const UPDATED = '19 December 2026';
const EMAIL = 'gizee@giazonest.com';
const mail = `<a href="mailto:${EMAIL}">${EMAIL}</a>`;
const ext = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;

const privacy = `<section class="sp-hero info">
<h1>Privacy policy</h1>
<p class="lede">Last updated ${UPDATED}. This page explains what Comparezo (comparezo.giazonest.com and giazonest.com) collects, why, and the choices you have. Comparezo is run by GiaZoNest. Questions: ${mail}.</p>
</section>
<section class="sp-sec info">
<h2>The short version</h2>
<ul>
<li>You can use Comparezo without an account and without telling us who you are.</li>
<li>Google Analytics and Google AdSense use cookies to measure visits and show ads.</li>
<li>When you open a deal, the store and the affiliate network may set cookies so the store can pay us a commission.</li>
<li>We only get your email or phone number if you sign up for a price-drop alert or Spin to win.</li>
<li>We don't sell your personal information.</li>
</ul>

<h2>Advertising (Google AdSense)</h2>
<p>Comparezo shows ads from Google AdSense. Third-party vendors, including Google, use cookies to serve ads based on your earlier visits to this website or other websites. Google's use of advertising cookies lets Google and its partners serve ads to you based on your visits to Comparezo and/or other sites on the internet.</p>
<p>You can opt out of personalised advertising in ${ext('https://myadcenter.google.com/', 'Google My Ad Center')} (or ${ext('https://adssettings.google.com/', 'Ads Settings')}). You can also opt out of some third-party vendors' use of cookies for personalised advertising at ${ext('https://www.aboutads.info/choices/', 'aboutads.info')}. How Google uses information from sites that use its services: ${ext('https://policies.google.com/technologies/partner-sites', 'policies.google.com/technologies/partner-sites')}. More about Google's advertising cookies: ${ext('https://policies.google.com/technologies/ads', 'policies.google.com/technologies/ads')}.</p>

<h2>Visit statistics (Google Analytics)</h2>
<p>We use Google Analytics to understand how people use Comparezo: pages viewed, the device and browser, and the approximate area (country and city) a visit comes from. Google Analytics uses cookies for this. We see totals, not who you are. You can block it with your browser's cookie settings or Google's ${ext('https://tools.google.com/dlpage/gaoptout', 'opt-out add-on')}.</p>

<h2>Deals and store links</h2>
<p>Comparezo earns a commission from some stores when you buy through our links, at no extra cost to you. When you click "Get deal" or a store link, we count the click for that deal (the deal and the day, not who clicked) and then send you to the store through an affiliate network such as Cuelinks, Admitad, vCommission or EarnKaro. The network and the store may set cookies to record that your purchase came from Comparezo. Their own privacy policies apply on their sites.</p>

<h2>Price searches</h2>
<p>When you compare prices for a product, the product name you type and the prices found are saved, so the next person searching for it gets a fast answer. Popular searches can appear as public price pages on Comparezo, so please type only product names, never personal details. Your internet (IP) address is used briefly, in the server's memory, to stop one person from using up the daily search limit; it is not saved with your search.</p>

<h2>Price-drop alerts (email)</h2>
<p>If you ask for a price-drop alert, we keep your email address, the product, and the price when you signed up, and the dates we checked and emailed you. You confirm the alert from a link in your email first. Emails are sent through ${ext('https://www.brevo.com/legal/privacypolicy/', 'Brevo')}. Every email has a "Stop this alert" link. We use your email only for the alerts you asked for.</p>

<h2>Spin to win (phone number)</h2>
<p>If you play Spin to win, your mobile number is verified with a one-time code by Google Firebase Authentication. We keep the number, when you agreed to take part, and your spins (one a day) and the deal you won, to run the game fairly.</p>

<h2>Shopping assistant</h2>
<p>If you chat with the shopping assistant, your messages are sent to Anthropic's Claude AI to write the answer, and may be used to search for prices. We don't save the conversation; we keep only daily totals (how many messages). Please don't share personal details in the chat.</p>

<h2>Likes</h2>
<p>The like button keeps a random id in your browser so you can like Comparezo once. It does not identify you.</p>

<h2>Where data is kept</h2>
<p>Comparezo runs on Render and Google Firebase (Firebase Hosting, Firestore and Authentication). Data is kept only as long as needed for the feature: alerts until you stop them or ask us to delete them, and Spin to win records while the game runs.</p>

<h2>Your choices and rights</h2>
<ul>
<li>Block or delete cookies in your browser settings. The site still works, but ads may be less relevant.</li>
<li>Stop an alert with the link in any alert email.</li>
<li>Email ${mail} to see, correct or delete your email address or phone number, or with any privacy question.</li>
</ul>

<h2>Children</h2>
<p>Comparezo is meant for adults. We don't knowingly collect personal information from children. If you think a child has given us their details, email us and we will delete them.</p>

<h2>Changes</h2>
<p>If we change this policy, we will update this page and the date at the top.</p>
</section>`;

const about = `<section class="sp-hero info">
<h1>About Comparezo</h1>
<p class="lede">Comparezo helps shoppers in India pay less: compare a product's price across online stores, find coupon codes and deals, and get an email when a price drops.</p>
</section>
<section class="sp-sec info">
<h2>What you can do here</h2>
<ul>
<li><b>Compare prices.</b> Search any product and see what different online stores, and quick-commerce apps like Blinkit, Zepto, Swiggy Instamart and BigBasket, are asking for it.</li>
<li><b>Super Saver Deals.</b> Offers and coupon codes from many stores in one place, checked every day, by category and by store.</li>
<li><b>Store comparisons.</b> Two stores side by side, to see which has more deals in your category today.</li>
<li><b>Price-drop alerts.</b> Tell us a product and your email, and we write to you when it gets cheaper.</li>
</ul>

<h2>How Comparezo makes money</h2>
<p>Comparezo is free to use. When you buy through a store link on Comparezo, the store may pay us a small commission through an affiliate network, at no extra cost to you. Comparezo also shows ads from Google AdSense. Neither changes the prices we show: prices come from the stores.</p>

<h2>Good to know</h2>
<p>Prices and offers change quickly, and a store can end an offer early. Always check the final price on the store's page before you pay. If you find a wrong price or a broken deal, please tell us on the <a href="/contact/">Contact</a> page.</p>

<h2>Who runs Comparezo</h2>
<p>Comparezo is made by ${ext('https://giazonest.com/', 'GiaZoNest')}. Follow us on ${ext('https://www.instagram.com/giazonest/', 'Instagram')}, ${ext('https://www.facebook.com/giazonest', 'Facebook')} and ${ext('https://www.youtube.com/@GiaZoNest', 'YouTube')} for the best deals each day.</p>
<p class="sp-all"><a class="sp-all-btn" href="/#deals">Browse today's deals <span aria-hidden="true">→</span></a></p>
</section>`;

const contact = `<section class="sp-hero info">
<h1>Contact us</h1>
<p class="lede">Questions, a wrong price, a deal that didn't work, or a partnership idea? Write to us.</p>
</section>
<section class="sp-sec info">
<h2>Email</h2>
<p class="info-big">${mail}</p>
<p>To help us answer quickly, please include:</p>
<ul>
<li>For a wrong price or a broken deal: the product or deal name, the store, and the page link.</li>
<li>For price-drop alerts: the email address the alerts go to.</li>
<li>For stores and brands: your store's website and what you would like to do with Comparezo.</li>
</ul>
<h2>Social</h2>
<p>Instagram: ${ext('https://www.instagram.com/giazonest/', '@giazonest')}</p>
<p>Facebook: ${ext('https://www.facebook.com/giazonest', 'facebook.com/giazonest')}</p>
<p>YouTube: ${ext('https://www.youtube.com/@GiaZoNest', '@GiaZoNest')}</p>
<h2>Privacy</h2>
<p>To see, correct or delete your details, email us and read our <a href="/privacy/">privacy policy</a>.</p>
</section>`;

const PAGES = [
  { urlPath: '/privacy/', name: 'Privacy policy', title: 'Privacy policy and cookies | Comparezo', body: privacy,
    description: 'How Comparezo uses cookies, Google Analytics, Google AdSense ads, affiliate links, price-drop alert emails and Spin to win, and the choices you have.' },
  { urlPath: '/about/', name: 'About', title: 'About Comparezo: compare prices and deals in India', body: about,
    description: 'Comparezo compares product prices across Indian online stores, collects coupon codes and deals, and emails you when a price drops. Free to use.' },
  { urlPath: '/contact/', name: 'Contact', title: 'Contact Comparezo: prices, deals and alerts', body: contact,
    description: `Contact Comparezo about prices, deals, price-drop alerts, privacy or partnerships: ${EMAIL}.` },
];

module.exports = { PAGES, EMAIL, UPDATED };
