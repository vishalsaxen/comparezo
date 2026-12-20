// Hand-written text for the store and category pages that scripts/seo-pages.js builds.
//
// Why: Google indexed few of those pages ("Crawled, currently not indexed" in Search Console) because a page
// that is only a list of deals looks like every other coupon site. Each page with an entry here gets an
// "About" section, a sale calendar, tips and extra FAQs that no other page has.
//
// Keys: stores by their page address (/stores/<key>/, so "Amazon.in" is "amazon" and "Dot & Key" is
// "dot-and-key"); categories by their name in the deal feed. A store or category with no entry gets a
// shorter version made from its live deals (see seo-pages.js).
//
// Writing rules: plain facts that stay true for a year, no prices or percentages that change, no promises
// about a store's policy beyond what is on the store's own site. Check a fact on the store's site before
// adding it. Sales: [when, name, what to expect]. Facts: [label, value]. FAQ: [question, answer].
'use strict';

const STORES = {
  myntra: {
    about: [
      "Myntra is one of India's biggest online fashion stores and part of the Flipkart group. It sells clothing, footwear, accessories, beauty and home décor from thousands of brands, from budget labels to names like Nike, Levi's and Mango, plus its own brands such as Roadster, HRX and Dressberry.",
      "Myntra's own brands usually carry the deepest discounts, while big international brands rarely go far past 40 to 50% off outside a sale. Most Myntra coupon codes need a minimum cart value, so check the \"Apply coupon\" box in your bag to see which codes your cart qualifies for.",
    ],
    facts: [['Sells', 'Fashion, footwear, beauty, home'], ['Part of', 'Flipkart group'], ['Biggest sale', 'End of Reason Sale (June and December)'], ['Loyalty', 'Myntra Insider']],
    sales: [
      ['June', 'End of Reason Sale', 'The mid-year EORS, with the biggest discounts of the year on most brands.'],
      ['Sep to Oct', 'Big Fashion Festival', 'The festive sale around Dussehra and Diwali, usually with extra bank card offers.'],
      ['December', 'End of Reason Sale', 'The year-end EORS. Myntra Insider members often get early access.'],
    ],
    tips: [
      'Stack a coupon code with an instant bank card discount: Myntra usually allows both on one order.',
      'Add items to your wishlist before a sale, so you can check out fast before sizes sell out.',
      "Check Myntra's own brands (Roadster, HRX, Mast & Harbour) for the lowest price on basics.",
    ],
    faq: [
      ['When is the next Myntra End of Reason Sale?', 'Myntra runs the End of Reason Sale twice a year, in June and December. Myntra Insider members usually get early access before everyone else.'],
      ["What is Myntra's return policy?", 'Most clothing and footwear on Myntra can be returned or exchanged within the return window shown on the product page. Innerwear, some beauty products and items marked "not returnable" can\'t be sent back.'],
    ],
  },
  ajio: {
    about: [
      "AJIO is Reliance Retail's online fashion store. It is known for international and Indian labels, its own brands, and AJIO Luxe for premium and designer fashion.",
      'AJIO codes are often an extra percentage off on top of the sale price once your cart passes a minimum value, so a bigger cart can unlock a bigger code. Check the coupon list at checkout to see the best code for your cart.',
    ],
    facts: [['Sells', 'Fashion, footwear, accessories'], ['Part of', 'Reliance Retail'], ['Biggest sale', 'Big Bold Sale'], ['Premium', 'AJIO Luxe']],
    sales: [
      ['June', 'Big Bold Sale', 'The summer edition, with extra codes on top of already reduced prices.'],
      ['Sep to Oct', 'Festive sale', 'AJIO runs its festive sale at the same time as the big Diwali sales.'],
      ['December', 'Big Bold Sale', 'The year-end edition, good for winter wear and jackets.'],
    ],
    tips: [
      'Look at the cart value a code needs: adding a small item can unlock a bigger extra discount.',
      'Compare the same brand on Myntra before you pay, since the two often price the same items differently.',
    ],
    faq: [['Can I use two AJIO coupon codes on one order?', 'No, AJIO takes one coupon code per order. A bank card offer can usually be added on top of it.']],
  },
  flipkart: {
    about: [
      "Flipkart is one of India's largest online stores, owned by Walmart. It sells almost everything, but it is strongest on mobiles, electronics, appliances and everyday fashion.",
      'Most Flipkart savings come from bank card offers and sale prices rather than coupon codes. Flipkart SuperCoins, earned on orders, can be used for extra discounts on later orders.',
    ],
    facts: [['Sells', 'Mobiles, electronics, fashion, home, grocery'], ['Owned by', 'Walmart'], ['Biggest sale', 'Big Billion Days (Sep to Oct)'], ['Rewards', 'SuperCoins']],
    sales: [
      ['Sep to Oct', 'Big Billion Days', "Flipkart's biggest sale of the year, before Diwali. The lowest prices on phones and TVs."],
      ['Through the year', 'Big Saving Days', 'Shorter sales every few months, often around Republic Day and Independence Day.'],
      ['Most months', 'Category sales', 'Mobile, electronics and fashion sales of a few days each.'],
    ],
    tips: [
      'Check the bank offers under the price before you pay: they often save more than a coupon code.',
      'For phones and TVs, compare the exchange value Flipkart offers for your old device.',
      'Compare the same model on Amazon and Vijay Sales: Comparezo shows the deals side by side.',
    ],
    faq: [['When is the next Flipkart Big Billion Days sale?', 'Big Billion Days usually runs in September or October, before Diwali. Flipkart also runs shorter Big Saving Days sales through the year.']],
  },
  amazon: {
    about: [
      'Amazon India sells almost everything, from electronics and appliances to fashion, groceries and books, from its own warehouses and thousands of sellers.',
      'Most Amazon deals come from Lightning Deals, bank card offers and coupons you "clip" on the product page, not from codes typed at checkout. Prime members get faster delivery and early access to sales.',
    ],
    facts: [['Sells', 'Almost everything'], ['Biggest sale', 'Great Indian Festival (Sep to Oct)'], ['Members', 'Amazon Prime'], ['Coupons', 'Clipped on the product page']],
    sales: [
      ['July', 'Prime Day', 'Two days of deals for Prime members only.'],
      ['Sep to Oct', 'Great Indian Festival', "Amazon's biggest sale, before Diwali, with the lowest prices on phones, TVs and appliances."],
      ['Through the year', 'Great Freedom Festival and others', 'Shorter sales around Republic Day and Independence Day.'],
    ],
    tips: [
      'Look for the green "Apply coupon" box on the product page: tick it and the discount is applied at checkout.',
      'Check "Subscribe & Save" on things you buy every month for an extra discount.',
      'Compare the same model on Flipkart before you pay, since the two often run sales at the same time.',
    ],
    faq: [['How do Amazon coupons work?', 'Most Amazon coupons are on the product page: tick "Apply coupon" and the discount is taken off at checkout. A few promotions need a code, which you enter under "Add a gift card or promotion code".']],
  },
  'nykaa-fashion': {
    about: [
      "Nykaa Fashion is Nykaa's fashion store. It is strongest on women's western wear, ethnic wear, bags and accessories, with a growing men's section.",
      'Nykaa Fashion often gives its best codes on the first order, and runs extra-discount days alongside the big Nykaa sales.',
    ],
    facts: [['Sells', "Women's and men's fashion, bags, accessories"], ['Part of', 'Nykaa'], ['Best codes', 'First order']],
    tips: ['Use the first-order code on your biggest cart, since it is one-time.', 'Check Myntra for the same brand before you pay: Comparezo shows both side by side.'],
  },
  'nykaa-beauty': {
    about: [
      "Nykaa is India's best-known online beauty store, selling makeup, skincare, haircare and fragrances from Indian and international brands, plus its own Nykaa Cosmetics range.",
      'Nykaa deals are often free gifts or "buy one get one" offers rather than straight discounts, so check what comes free with your order as well as the price.',
    ],
    facts: [['Sells', 'Makeup, skincare, haircare, fragrance'], ['Own brand', 'Nykaa Cosmetics'], ['Biggest sale', 'Pink Friday Sale (November)']],
    sales: [['November', 'Pink Friday Sale', "Nykaa's biggest sale of the year, around Black Friday."], ['Through the year', 'Brand days', 'Days of extra discounts on one brand at a time.']],
    tips: ['Free gifts on Nykaa often need a minimum cart value: check the offer before you check out.', 'Compare the brand\'s own website too, since brands like Sugar and Plum run their own codes.'],
  },
  'tata-cliq': {
    about: [
      "Tata CLiQ is the Tata group's online store for fashion, footwear, watches and electronics. Tata CLiQ Luxury sells premium and designer brands.",
      'Tata CLiQ is good for brand-store prices on office wear, watches and premium shoes, and often adds bank offers and NeuCoins rewards on top.',
    ],
    facts: [['Sells', 'Fashion, watches, electronics'], ['Part of', 'Tata group'], ['Premium', 'Tata CLiQ Luxury']],
    tips: ['Compare the same brand on Myntra and AJIO: Comparezo shows the three side by side.', 'Check the bank offers on the product page before you pay.'],
  },
  'vijay-sales': {
    about: [
      'Vijay Sales is an Indian electronics retailer with stores in many cities and an online store. It sells phones, laptops, TVs, appliances and kitchen electricals.',
      'Vijay Sales often matches or beats online marketplace prices on phones and appliances, especially with bank card offers, and gives a proper store bill and brand warranty.',
    ],
    facts: [['Sells', 'Phones, laptops, TVs, appliances'], ['Shops', 'Online and in stores']],
    tips: ['Compare the final price with bank offers, not the listed price: that is where Vijay Sales often wins.', 'Check Amazon and Flipkart for the same model: Comparezo shows the stores side by side.'],
  },
  boat: {
    about: [
      'boAt is an Indian audio and wearables brand selling earbuds, headphones, neckbands, speakers and smartwatches. It sells on its own website and on Amazon and Flipkart.',
      "boAt's own website often has codes and combos you won't find on the marketplaces, while Amazon and Flipkart sometimes go lower during their big sales.",
    ],
    facts: [['Sells', 'Earbuds, headphones, speakers, smartwatches'], ['Shops', 'Own website, Amazon, Flipkart']],
    tips: ['Compare the same model on boAt\'s website and on Amazon or Flipkart before you buy.', 'See how boAt compares with Noise on Comparezo\'s boAt vs Noise page.'],
  },
  gonoise: {
    about: [
      'Noise is an Indian smartwatch and audio brand, best known for budget smartwatches, earbuds and smart rings. It sells on gonoise.com and on the big marketplaces.',
      'Noise often runs launch prices and bank offers on its own site, so a new model can be cheapest there in its first weeks.',
    ],
    facts: [['Sells', 'Smartwatches, earbuds, smart rings'], ['Shops', 'gonoise.com, Amazon, Flipkart']],
    tips: ['Check launch offers on new models: the first-week price is often the lowest.', 'Compare with boAt on the boAt vs Noise page before you pick a smartwatch.'],
  },
  pepperfry: {
    about: [
      'Pepperfry is an Indian online furniture and home store, selling sofas, beds, dining sets, storage and décor, with studios in many cities where you can see the furniture first.',
      'Furniture prices on Pepperfry change often, and the biggest savings come during its sales and with bank card offers on large orders.',
    ],
    facts: [['Sells', 'Furniture, décor, furnishing'], ['Shops', 'Online and Pepperfry studios']],
    tips: ['Check the delivery and assembly charges for your pin code before you compare prices.', 'For big pieces, look at the bank no-cost EMI offers along with the discount.'],
  },
  healthkart: {
    about: [
      'HealthKart is an Indian online store for health and fitness nutrition: protein, vitamins, Ayurveda and sports supplements. It also owns brands like MuscleBlaze and HK Vitals.',
      "HealthKart's own brands usually have the biggest discounts on the site, and HK Cash earned on orders can be used on later ones.",
    ],
    facts: [['Sells', 'Protein, vitamins, supplements'], ['Own brands', 'MuscleBlaze, HK Vitals, TrueBasics']],
    tips: ['Check the expiry date and authenticity tag on supplements, wherever you buy them.', 'Bigger tubs usually cost less per serving: compare the price per kg, not per pack.'],
  },
  muscleblaze: {
    about: [
      "MuscleBlaze is HealthKart's sports nutrition brand, best known for whey protein, mass gainers and pre-workouts. It sells on its own website, on HealthKart and on the big marketplaces.",
      'MuscleBlaze products come with an authenticity check on the pack, and its own website often runs codes on bigger tubs.',
    ],
    facts: [['Sells', 'Whey protein, gainers, pre-workout'], ['Part of', 'HealthKart']],
    tips: ['Compare the price per kg across pack sizes before you use a code.', 'See how MuscleBlaze compares with MuscleTech on Comparezo before you buy.'],
  },
  firstcry: {
    about: [
      'FirstCry is an Indian store for babies and kids, selling clothes, diapers, toys, feeding, school supplies and baby gear online and in stores across India.',
      'FirstCry deals often depend on its Club membership, which gives extra discounts and cashback to members.',
    ],
    facts: [['Sells', 'Baby and kids clothes, diapers, toys, gear'], ['Members', 'FirstCry Club']],
    tips: ['Buy diapers and wipes in bulk packs during sales: the per-piece price drops the most there.', 'Check sizes by age and by measurement, since kids\' sizes differ between brands.'],
  },
  decathlon: {
    about: [
      'Decathlon is a French sports retailer with large stores across India and an online store. It mostly sells its own brands, like Quechua for hiking, Kipsta for team sports, Domyos for fitness and Btwin for cycles.',
      "Decathlon rarely runs big coupon codes, since its own brands are already priced low. Savings come from clearance prices, older models and its seasonal sales.",
    ],
    facts: [['Sells', 'Sports gear, fitness, cycles, outdoor'], ['Own brands', 'Quechua, Kipsta, Domyos, Btwin']],
    tips: ['Look for "price drop" and clearance tags for the biggest savings.', 'Check stock at your nearest store: you can often pick up the same day.'],
  },
  bewakoof: {
    about: [
      'Bewakoof is an Indian casual wear brand known for graphic and printed t-shirts, joggers and oversized fits, including licensed Marvel, Disney and anime designs.',
      "Bewakoof's best deals are usually \"buy more, save more\" offers on t-shirts and its membership, which gives members lower prices.",
    ],
    facts: [['Sells', 'T-shirts, joggers, casual wear'], ['Known for', 'Printed and licensed designs']],
    tips: ['Check the "buy 2" or "buy 3" price on t-shirts before you add a single one.', 'Oversized fits run large: check the size chart for chest and length.'],
  },
  'sugar-cosmetics': {
    about: [
      'SUGAR Cosmetics is an Indian makeup brand known for long-wear lipsticks, kajal and foundations made for Indian skin tones. It sells on its own website and app, on Nykaa and in stores.',
      'SUGAR often runs gift-with-purchase and combo offers on its own website that are not on the marketplaces.',
    ],
    facts: [['Sells', 'Lipstick, eye makeup, face makeup'], ['Shops', 'Own website, Nykaa, stores']],
    tips: ['Compare combo prices with single items: a combo can cost less than two separate products.', 'Check the shade finder on the product page before you buy foundation online.'],
  },
  'plum-goodness': {
    about: [
      'Plum is an Indian skincare, haircare and body care brand with vegan formulas, best known for its green tea and vitamin C ranges.',
      "Plum's own website often has build-your-own combos and free gifts above a cart value.",
    ],
    facts: [['Sells', 'Skincare, haircare, body care'], ['Known for', 'Vegan formulas']],
    tips: ['Check the combo builder for a lower price than buying products one at a time.', 'Compare the same product on Nykaa during its big sales.'],
  },
  'dot-and-key': {
    about: [
      'Dot & Key is an Indian skincare brand known for fruity sunscreens, vitamin C serums and moisturisers, sold on its own website and on Nykaa.',
      "Dot & Key's best offers are usually combos and buy-more-save-more deals on its own website.",
    ],
    facts: [['Sells', 'Sunscreen, serums, moisturisers'], ['Shops', 'Own website, Nykaa, marketplaces']],
    tips: ['Compare the combo price with single products before you check out.', 'Check the expiry date on sunscreen in sale bundles.'],
  },
  'the-man-company': {
    about: [
      "The Man Company is an Indian men's grooming brand selling beard care, fragrances, body wash, skincare and gift sets.",
      'Its gift sets and combos are usually the best value, and they get the biggest discounts around festivals and Father\'s Day.',
    ],
    facts: [['Sells', "Men's grooming, fragrance, gift sets"], ['Best value', 'Combos and gift sets']],
    tips: ['Check gift sets before buying single products: they usually cost less per item.', 'Festive and Father\'s Day sales bring the biggest discounts on gift boxes.'],
  },
};

// stores: a line per store, shown in "Which store is best for <category> deals?" next to today's deal count.
const CATEGORIES = {
  'Fashion & Clothing': {
    about: [
      'Fashion has the deepest discounts of any category in Indian online shopping. Clothes go out of season fast, so stores clear stock with 50 to 80% off far more often than they do for phones or appliances. That makes a "70% off" banner common, and the real question is which store has the lowest final price for the item you want.',
      'Myntra and AJIO are fashion-first stores with the widest range of brands. Amazon and Flipkart often win on basics and budget labels, Nykaa Fashion is strong on women\'s western wear, and Tata CLiQ on premium and office brands.',
    ],
    facts: [['Biggest sales', 'June, Sep to Oct, December'], ['Best for codes', 'First orders and bank cards'], ['Watch out for', 'Sizes, and return rules on sale items']],
    sales: [
      ['June', 'Myntra EORS, AJIO Big Bold Sale', 'Summer clearance, the best time for t-shirts, dresses and sneakers.'],
      ['July', 'Amazon Prime Day', 'Fashion deals for Prime members.'],
      ['Sep to Oct', 'Big Billion Days, Great Indian Festival', 'Festive sales on Flipkart and Amazon. Myntra and AJIO run their own at the same time.'],
      ['December', 'Myntra EORS, year-end sales', 'Winter wear and jackets at their lowest prices.'],
    ],
    tips: [
      'Compare the final price, not the discount: 70% off a high MRP can cost more than 40% off at another store.',
      'Check the size chart for each brand. Sizes differ between brands, and a return wipes out the time you saved.',
      'Sale items are sometimes exchange-only. Look for the return rule on the product page before you pay.',
    ],
    faq: [
      ['Which is the best website for fashion deals in India?', 'It depends on what you buy. Myntra and AJIO have the most brands and the biggest fashion sales, Amazon and Flipkart are usually cheapest for basics, and Tata CLiQ is good for premium brands.'],
      ['When are clothes cheapest online in India?', "During Myntra's End of Reason Sale (June and December), AJIO's Big Bold Sale, and the festive sales on Amazon and Flipkart in September and October."],
      ['Can I use a coupon code during a fashion sale?', 'Usually yes. Most stores let you add a coupon code on top of sale prices, and many also allow an instant bank card discount on the same order.'],
    ],
    stores: {
      Myntra: 'Widest choice of brands and the twice-a-year End of Reason Sale.',
      Ajio: 'International labels and extra-percentage codes on bigger carts.',
      'Amazon.in': 'Low prices on basics and budget labels, with fast delivery.',
      Flipkart: 'Budget fashion, sarees and footwear, with bank offers.',
      'Nykaa Fashion': "Women's western wear, bags and accessories.",
      'Tata Cliq': 'Premium and office wear brands, watches and shoes.',
      Bewakoof: 'Printed t-shirts and casual wear.',
    },
  },
  'Beauty & Personal Care': {
    about: [
      'Beauty deals in India are more often free gifts, combos and "buy one get one" offers than straight price cuts, because brands protect their prices. The best deal is the one with the lowest price per product, after the freebies.',
      "Nykaa has the widest range of beauty brands, while brands like SUGAR, Plum, Dot & Key and The Man Company often run their best offers on their own websites. Amazon and Flipkart are good for everyday personal care at low prices.",
    ],
    facts: [['Common offers', 'Free gifts, combos, buy one get one'], ['Biggest sale', 'Nykaa Pink Friday (November)'], ['Watch out for', 'Expiry dates in sale bundles']],
    sales: [
      ['November', 'Nykaa Pink Friday Sale', 'The biggest beauty sale of the year, around Black Friday.'],
      ['Sep to Oct', 'Festive sales', 'Amazon, Flipkart and the beauty stores all run festive offers and gift sets.'],
      ['Through the year', 'Brand days', 'A day or two of extra discount on one brand at a time.'],
    ],
    tips: [
      'Work out the price per product in a combo before you compare it with single items.',
      'Check expiry dates on sunscreen, serums and anything sold in a clearance bundle.',
      "Buy from the brand's own site or an authorised store to be sure the product is genuine.",
    ],
    faq: [
      ['Which website is best for beauty products in India?', 'Nykaa has the widest choice of brands. Brand websites like SUGAR, Plum and Dot & Key often have combos you won\'t find elsewhere, and Amazon and Flipkart are good for everyday personal care.'],
      ['When is the best time to buy makeup and skincare online?', "During Nykaa's Pink Friday Sale in November and the festive sales in September and October, when stores add free gifts and combos."],
    ],
  },
  'Electrical & Electronics': {
    about: [
      'Electronics have smaller discounts than fashion, so most of the saving comes from bank card offers, exchange offers and the big festive sales rather than from coupon codes.',
      'Amazon, Flipkart and Vijay Sales usually have the lowest prices on TVs, appliances and kitchen electricals, while brand websites like boAt and Noise often lead on their own products and new launches.',
    ],
    facts: [['Typical discount', 'Smaller than fashion, plus bank offers'], ['Biggest sales', 'Sep to Oct, before Diwali'], ['Watch out for', 'Warranty and seller details']],
    sales: [
      ['January', 'Republic Day sales', 'Amazon and Flipkart sales with good prices on TVs and appliances.'],
      ['July', 'Amazon Prime Day', 'Deals for Prime members, often on audio and smart devices.'],
      ['Sep to Oct', 'Big Billion Days, Great Indian Festival', 'The lowest prices of the year on most electronics.'],
    ],
    tips: [
      'Compare the final price after bank offers: a card discount often saves more than a coupon.',
      'Check that the seller gives the brand warranty, especially on marketplaces.',
      'For audio and smartwatches, check the brand\'s own website for launch offers.',
    ],
    faq: [['When is the best time to buy electronics online in India?', "The festive sales in September and October (Flipkart Big Billion Days and Amazon Great Indian Festival) usually have the year's lowest prices, followed by Republic Day and Independence Day sales."]],
  },
  'Home & Kitchen': {
    about: [
      'Home and kitchen deals cover cookware, storage, décor, furnishing and furniture. Discounts are deepest on décor and furnishing, and smaller on branded cookware and appliances.',
      'Amazon and Flipkart have the widest range of kitchenware and storage, while Pepperfry and furniture brands are better for sofas, beds and dining sets, where delivery and assembly matter as much as price.',
    ],
    facts: [['Deepest discounts', 'Décor and furnishing'], ['Biggest sales', 'Sep to Oct, before Diwali'], ['Watch out for', 'Delivery and assembly charges']],
    tips: [
      'For furniture, compare the price with delivery and assembly included.',
      'Check the material and size of cookware: two "similar" pans can differ a lot in thickness.',
      'Buy storage and décor in combos for a lower price per piece.',
    ],
    faq: [['Where can I find the best home and kitchen deals?', 'Amazon and Flipkart usually have the widest range of kitchenware and storage deals, and Pepperfry is strong on furniture and décor. This page shows today\'s deals from all of them side by side.']],
  },
  'Mobile & Computer': {
    about: [
      'Phones and laptops rarely get big coupon codes. The savings come from bank card offers, exchange offers for your old phone, and the festive sales, so the same phone can cost very different amounts on different days.',
      'Amazon, Flipkart and Vijay Sales are where most phone and laptop deals are. Brand websites sometimes have launch offers, and accessories like chargers and cables have much bigger discounts than the phones themselves.',
    ],
    facts: [['Main savings', 'Bank offers and exchange'], ['Biggest sales', 'Sep to Oct, before Diwali'], ['Watch out for', 'Variant (RAM and storage) and seller']],
    tips: [
      'Check that the deal is for the RAM and storage you want: the cheapest variant is often the one shown.',
      'Add up the bank offer and the exchange value to get the real price.',
      'Buy chargers and cables from the phone brand or a trusted brand, even on a deal.',
    ],
    faq: [['When is the cheapest time to buy a phone online in India?', 'During Flipkart Big Billion Days and Amazon Great Indian Festival in September and October, and in the weeks after a newer model launches.']],
  },
  'Sports & Fitness': {
    about: [
      'Sports and fitness deals cover gym gear, sportswear, shoes, cycles and supplements. Decathlon is the go-to for low-priced gear from its own brands, while protein and supplements are cheapest from brand websites and HealthKart during their sales.',
      'Sports shoes and activewear follow the fashion sales, so the biggest discounts come with the Myntra and AJIO sales and the festive sales on Amazon and Flipkart.',
    ],
    facts: [['Gear', 'Decathlon own brands'], ['Supplements', 'Brand sites and HealthKart'], ['Watch out for', 'Fake supplements: check authenticity']],
    tips: [
      'Compare protein by price per kg, not per tub.',
      'Check authenticity tags on supplements and buy from the brand or an authorised seller.',
      'Buy sports shoes during the fashion sales for the biggest discounts.',
    ],
    faq: [['Where can I buy genuine protein supplements online?', "From the brand's own website, HealthKart or an authorised seller on a marketplace. Check the authenticity tag or code on the pack."]],
  },
  'Toys, Kids & Baby': {
    about: [
      'Kids and baby deals cover clothes, diapers, toys, feeding and school supplies. Diapers and wipes are cheapest in bulk packs during sales, and kids\' clothes follow the big fashion sales.',
      'FirstCry is the biggest store just for babies and kids, while Amazon and Flipkart are often cheapest on diapers and toys from big brands.',
    ],
    facts: [['Best in bulk', 'Diapers and wipes'], ['Biggest store', 'FirstCry'], ['Watch out for', 'Age and size guides']],
    tips: ['Compare diapers by price per piece across pack sizes.', 'Check the age rating on toys and the size chart on clothes before you buy.'],
    faq: [['Where can I get the best deals on baby products?', 'FirstCry has the widest range and member offers, while Amazon and Flipkart often have the lowest prices on diapers and big toy brands during sales.']],
  },
  'Grocery & Daily Needs': {
    about: [
      'Grocery and daily needs deals are small per item but add up every month. The best savings come from bulk packs, subscriptions and first-order offers from quick-commerce and grocery apps.',
      'Prices on staples change often, so compare the price per kg or litre rather than the pack price.',
    ],
    facts: [['Main savings', 'Bulk packs and first orders'], ['Watch out for', 'Price per kg, delivery fees']],
    tips: ['Compare by price per kg or litre.', 'Count the delivery and handling fee when you compare apps.'],
  },
  'Jewellery & Accessories': {
    about: [
      'Jewellery and accessories deals cover fashion and artificial jewellery, watches, bags, belts and sunglasses. Fashion jewellery has deep discounts all year, while watches follow the fashion and festive sales.',
      'Myntra, AJIO and Tata CLiQ are strong on watches and branded accessories, and Amazon and Flipkart have the widest range of budget fashion jewellery.',
    ],
    facts: [['Deepest discounts', 'Fashion jewellery'], ['Watches', 'Fashion and festive sales'], ['Watch out for', 'Material and return rules']],
    tips: ['Check the material (plated, silver, stainless steel) before comparing prices.', 'Earrings and some jewellery can\'t be returned: check the rule before you buy.'],
  },
  'Gifts & Lifestyle': {
    about: [
      'Gift and lifestyle deals peak around festivals: Raksha Bandhan, Diwali, Christmas and Valentine\'s Day. Gift sets and combos are usually cheaper than buying the same items one by one.',
      'Brand websites often have gift boxes and personalised options, while marketplaces have the widest choice and fastest delivery.',
    ],
    facts: [['Peak season', 'Festivals'], ['Best value', 'Gift sets and combos']],
    tips: ['Order early for festivals: delivery slows down in the last week.', 'Compare a gift set with the same items bought separately.'],
  },
};

module.exports = { STORES, CATEGORIES };
