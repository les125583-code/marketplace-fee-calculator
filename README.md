# Marketplace fee calculator

What a seller keeps from one sale on 8 US marketplaces, side by side and line by line: eBay, Etsy, Poshmark, Mercari, Depop, Facebook Marketplace (shipped orders), Amazon (seller-fulfilled) and Whatnot. It also finds the price to ask for a target amount and compares a whole list pasted from a spreadsheet. A small Korean page covers Naver Smartstore.

Open it: https://les125583-code.github.io/marketplace-fee-calculator/

It sends nothing anywhere, sets no cookies and works offline after the first visit.

## Use the fee data

`data/fees.json` holds every rate the calculator uses, with its source:

- `platforms[].components[]` is one fee: `calc` (rate, bands, minimum, cap, what it is charged on), `category_calc` (rates that differ by category), `when` (the option that switches it on), `read_on`, and `evidence[]` with the sentence we relied on where we could save it. Two fees have a dated note and no sentence: Facebook’s selling fee and eBay’s Promoted Listings fee.
- `platforms[].sources` lists the pages, `platforms[].last_read` is the newest reading. Keys in `platforms[].not_official` are other guides or pages we could not open; no rate in the calculator rests on them alone.
- `platforms[].not_offered` lists what is left out.
- `schema` explains the fields and the calculation steps. `test_vectors` are worked examples from the marketplaces' own pages; a `note` says where one was shortened.

eBay served us its help page in Korean, so its quotes are Korean and `meaning_en` is our translation, not eBay's wording.

## Use the engine

`engine.js` is one file without dependencies. Amounts are whole cents, rates are millionths.

```js
const E = require('./engine.js');
const data = require('./data/fees.json');
const ebay = E.platformOf(data, 'ebay');
const sale = { price: 5000, shipping: 800, label: 700, taxRate: 80000 };

E.quote(ebay, sale).feesTotal;        // $8.92 as cents
E.priceToKeep(ebay, sale, 4000);      // lowest price that keeps $40.00, in cents
E.stepTip(ebay, { price: 13500, taxRate: 80000, category: 'sneakers' });   // a nearby price where the fee drops
```

## How the fees are checked

1. We open the marketplace's official fee page, copy the sentence that states the fee where we can, and note the date.
2. The engine must reproduce the fees in the marketplaces' own published examples (`test_vectors`).
3. The engine is compared with a separate calculation, written in Python without this code, on thousands of random sales. That calculation is not included in this folder.

Fees were read on the official pages on 26 December 2026, except the eBay Promoted Listings ad fee and Facebook’s fees, last read on 22 December 2026. A page that refuses automated reading keeps its older date.

These points are not confirmed on an official page:

- Who receives the buyer’s shipping money. The fee pages of eBay, Etsy, Facebook and Amazon do not say it, and we take it that the seller does. For Mercari, Depop and Whatnot the rule comes from other guides.
- Etsy: that the 6.5% leaves out US sales tax (a search excerpt of its fee policy says so), whether the Offsite Ads fee also counts shipping and sales tax (we count shipping, not tax), and which amount the currency conversion fee is taken from.
- Poshmark: that its fee leaves out the shipping the buyer pays. No page we read says it in words.
- eBay: whether the $150 limit for athletic shoes counts per pair or per order (we take it per pair), and how shipping and tax are split between several units (we split them evenly).
- eBay: that sales tax counts toward the $150 limit for athletic shoes and toward its other limits. We put together two sentences of its fee page. A sneaker promotion of May 2023 left tax out of its own $150 limit, and we have seen no real order that settles it.
- Amazon: that it sets the buyer’s shipping charge on the Individual plan. Its UK and Canadian pages say so; we could not read a US page.
- Facebook’s fee and eBay’s ad fee: read on the official pages on 22 December 2026, but without saving the wording. Both pages refuse automated reading.

Not counted: the tax some states charge on the seller's own fees (eBay lists Hawaii, New Mexico, South Dakota, Texas, Washington and West Virginia), income tax, refunds and store subscriptions.

## Report an error

Open an issue: https://github.com/les125583-code/marketplace-fee-calculator/issues. Please give the marketplace, the category, the price, shipping and tax of the sale, the fee you were charged, and a link to the official page if you have one. Leave out buyer names, order numbers and addresses.

Made by Formula Checked with AI assistance. Not affiliated with any marketplace. Estimates only, not tax advice. MIT License for the code and the data; it does not cover the quoted wording, which belongs to the marketplaces.
