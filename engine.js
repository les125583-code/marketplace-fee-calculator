/*! Marketplace fee engine. MIT License. Formula Checked.
 * Pure functions, no DOM, no network. Browser: window.FeeEngine. Node: require('./engine.js').
 *
 * Money is whole cents and rates are whole millionths (13.6% = 136000): exact integers, rounded half up once per fee.
 *
 * sale = { price, quantity, shipping, giftWrap, label, cost, other   (cents; price and cost are per unit)
 *          taxRate (millionths of item + shipping) or taxCents,
 *          category, options: {...} }
 */
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else root.FeeEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	const MICRO = 1e6;
	const MAX_ORDER = 1e9;       // $10,000,000 per order keeps cents x millionths inside 2^53
	const MAX_PRICE = 1e8;       // $1,000,000 per unit

	const cents = (dollars) => Math.round(dollars * 100);
	const micro = (rate) => Math.round(rate * MICRO);
	// Half-up division of a non-negative integer number of millionths of a cent.
	const roundMicro = (x) => {
		const whole = Math.floor(x / MICRO);
		return whole + (x - whole * MICRO >= MICRO / 2 ? 1 : 0);
	};

	/* ---------- reading what people type ---------- */

	// "$1,234.50" -> {ok:true, value:123450}; otherwise {ok:false, error:'empty'|'negative'|'decimals'|'comma'|'text'|'large'}
	function parseMoney(text) {
		let s = String(text == null ? '' : text).replace(/[\s\u00a0]/g, '');
		if (s === '') return { ok: false, error: 'empty' };
		if (/^\$-$/.test(s)) return { ok: true, value: 0 };            // how spreadsheets print zero in accounting format
		if (/^(-|\u2212|\()\$?[\d.]/.test(s) || /^\$-[\d.]/.test(s)) return { ok: false, error: 'negative' };
		s = s.replace(/^(US)?\$|^USD/i, '').replace(/(USD|\$)$/i, '');
		if (s.includes(',')) {
			if (!/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(s)) return { ok: false, error: /^[\d.,]+$/.test(s) ? 'comma' : 'text' };
			s = s.replace(/,/g, '');
		}
		const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
		if (!m || !(m[1] || m[2])) return { ok: false, error: 'text' };
		const dec = (m[2] || '').replace(/0+$/, '');
		if (dec.length > 2) return { ok: false, error: 'decimals' };
		if (m[1].replace(/^0+/, '').length > 9) return { ok: false, error: 'large' };
		return { ok: true, value: Number(m[1] || 0) * 100 + Number((dec + '00').slice(0, 2)) };
	}

	// "8.25%" or "8.25" -> 82500 millionths
	function parsePercent(text) {
		const s = String(text == null ? '' : text).replace(/[\s\u00a0]/g, '').replace(/%$/, '');
		if (s === '') return { ok: false, error: 'empty' };
		if (/^[-\u2212(]/.test(s)) return { ok: false, error: 'negative' };
		const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
		if (!m || !(m[1] || m[2])) return { ok: false, error: 'text' };
		const dec = (m[2] || '').replace(/0+$/, '');
		if (dec.length > 4) return { ok: false, error: 'decimals4' };
		if (m[1].length > 6) return { ok: false, error: 'large' };
		return { ok: true, value: Number(m[1] || 0) * 10000 + Number((dec + '0000').slice(0, 4)) };
	}

	/* ---------- one sale on one marketplace ---------- */

	const platformOf = (data, id) => data.platforms.find((p) => p.id === id);

	const defaultCategory = (platform) => (platform.categories.find((c) => c.default) || platform.categories[0]).id;

	function optionsOf(platform, given) {
		const out = {};
		for (const o of platform.options || []) out[o.id] = o.default;
		return Object.assign(out, given || {});
	}

	function applies(when, options) {
		if (when == null || when === true) return true;
		if (when.all) return when.all.every((w) => applies(w, options));
		const v = options[when.option];
		if ('equals' in when) return v === when.equals;
		if ('not_equals' in when) return v !== when.not_equals;
		return v > when.greater_than;
	}

	// The rule in force for a category: category_calc replaces the keys it names.
	const calcOf = (component, category) =>
		Object.assign({}, component.calc, component.category_calc && component.category_calc[category]);

	function rateOf(rate, options) {
		if (rate == null) return 0;
		if (typeof rate === 'number') return micro(rate);
		const v = options[rate.option];
		return micro(rate.map ? rate.map[v] : v);
	}

	function orderParts(sale) {
		const qty = sale.quantity || 1;
		const item = sale.price * qty;
		const shipping = sale.shipping || 0;
		const giftWrap = sale.giftWrap || 0;
		const tax = sale.taxCents != null ? sale.taxCents : roundMicro((item + shipping + giftWrap) * (sale.taxRate || 0));
		return { qty, item, shipping, gift_wrap: giftWrap, sales_tax: tax, unit_price: sale.price };
	}

	// For a per-unit fee, limits and flat amounts are multiplied by the quantity.
	const unitsOf = (calc, parts) => (calc.per === 'unit' ? parts.qty : 1);
	const amountOf = (calc, parts) => calc.base.reduce((sum, key) => sum + parts[key], 0);

	// The band the amount falls in. One past the last band means: no fee from this amount per unit on (free_from).
	function bandIndex(calc, amount, units, qty) {
		if (calc.free_from != null && amount >= cents(calc.free_from) * qty) return calc.bands.length;
		const last = calc.bands.length - 1;
		for (let i = 0; i < last; i++) {
			const limit = cents(calc.bands[i].to) * units;
			if (amount < limit || (amount === limit && calc.bands[i].to_inclusive !== false)) return i;
		}
		return last;
	}

	function feeLine(component, category, options, parts) {
		const calc = calcOf(component, category);
		const units = unitsOf(calc, parts);
		const amount = amountOf(calc, parts);
		const index = bandIndex(calc, amount, units, parts.qty);
		if (index === calc.bands.length) return { id: component.id, label: component.label, group: component.group, cents: 0, shares: [], flat: 0, limit: null, units };
		const shares = [];                                 // [{amount, rate}] that make up the percentage part
		if (calc.mode === 'marginal') {
			let from = 0;
			for (let i = 0; i <= index; i++) {
				const to = i < index ? cents(calc.bands[i].to) * units : amount;
				if (to > from) shares.push({ amount: to - from, rate: rateOf(calc.bands[i].rate, options) });
				from = to;
			}
		} else {
			shares.push({ amount, rate: rateOf(calc.bands[index].rate, options) });
		}
		const flat = cents(calc.bands[index].flat || 0) * units;
		let fee = shares.reduce((sum, s) => sum + s.amount * s.rate, 0) + flat * MICRO;
		let limit = null;
		if (calc.min != null && fee < cents(calc.min) * units * MICRO) { fee = cents(calc.min) * units * MICRO; limit = 'min'; }
		if (calc.cap != null && fee > cents(calc.cap) * units * MICRO) { fee = cents(calc.cap) * units * MICRO; limit = 'cap'; }
		return { id: component.id, label: component.label, group: component.group, cents: roundMicro(fee),
						 shares: shares.filter((s) => s.rate > 0 && s.amount > 0), flat, limit, units };
	}

	function sellerGetsShipping(platform, options) {
		const flow = platform.shipping_flow.value;
		return flow === 'seller_receives' || (/_if_/.test(flow) && options.own_shipping === true);
	}

	function labelCost(platform, options, sale) {
		const label = sale.label || 0;
		if (sellerGetsShipping(platform, options)) return label;
		if (platform.shipping_flow.label_paid_by === 'buyer') return 0;
		return Math.max(0, label - (sale.shipping || 0));  // the buyer's shipping money pays the marketplace label first
	}

	function quote(platform, sale) {
		const options = optionsOf(platform, sale.options);
		const category = sale.category || defaultCategory(platform);
		const parts = orderParts(sale);
		const fees = platform.components.filter((c) => applies(c.when, options))
			.map((c) => feeLine(c, category, options, parts));
		const feesTotal = fees.reduce((sum, f) => sum + f.cents, 0);
		const getsShipping = sellerGetsShipping(platform, options);
		const income = parts.item + parts.gift_wrap + (getsShipping ? parts.shipping : 0);
		const label = labelCost(platform, options, sale);
		const cost = (sale.cost || 0) * parts.qty;
		const other = sale.other || 0;
		const payout = income - feesTotal;
		return { id: platform.id, category, fees, feesTotal, getsShipping, income, label, cost, other, payout,
						 keep: payout - label - cost - other, price: sale.price, quantity: parts.qty, item: parts.item,
						 shipping: parts.shipping, giftWrap: parts.gift_wrap, tax: parts.sales_tax,
						 buyerPays: parts.item + parts.shipping + parts.gift_wrap + parts.sales_tax };
	}

	// The part of the fees that is charged on the buyer's sales tax.
	function feesOnTax(platform, sale) {
		const withTax = quote(platform, sale);
		return withTax.feesTotal - quote(platform, Object.assign({}, sale, { taxRate: 0, taxCents: 0 })).feesTotal;
	}

	// sales: {platformId: sale}. Best first; equal results keep the order of the data file.
	function compare(data, sales) {
		return data.platforms.filter((p) => sales[p.id]).map((p) => quote(p, sales[p.id]))
			.sort((a, b) => b.keep - a.keep);
	}

	/* ---------- reverse: which price keeps a target? ---------- */

	function highestPrice(sale) {
		const room = MAX_ORDER / 1.5 - (sale.shipping || 0) - (sale.giftWrap || 0) - (sale.taxCents || 0);
		return Math.min(MAX_PRICE, Math.floor(room / (sale.quantity || 1)));
	}

	// First unit price of every band above the lowest one, over all fees that apply to this sale.
	function bandStarts(platform, sale) {
		const options = optionsOf(platform, sale.options);
		const category = sale.category || defaultCategory(platform);
		const top = highestPrice(sale);
		const starts = new Set();
		for (const component of platform.components) {
			if (!applies(component.when, options)) continue;
			const calc = calcOf(component, category);
			const at = (price) => {
				const parts = orderParts(Object.assign({}, sale, { price }));
				return bandIndex(calc, amountOf(calc, parts), unitsOf(calc, parts), parts.qty);
			};
			for (let i = 1; i <= calc.bands.length; i++) {
				let lo = 1, hi = top;
				if (at(hi) < i) continue;
				while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (at(mid) >= i) hi = mid; else lo = mid + 1; }
				if (lo > 1) starts.add(lo);
			}
		}
		return [...starts].sort((a, b) => a - b);
	}

	// Lowest unit price (cents) that keeps at least `target` cents; null if no price does.
	function priceToKeep(platform, sale, target) {
		const keep = (price) => quote(platform, Object.assign({}, sale, { price })).keep;
		const starts = [1].concat(bandStarts(platform, sale));
		const top = highestPrice(sale);
		// Rounding moves `keep` at most this far from a straight line inside one band.
		const slack = platform.components.length + 2;
		for (let i = 0; i < starts.length; i++) {
			const from = starts[i], to = i + 1 < starts.length ? starts[i + 1] - 1 : top;
			if (from > to) continue;
			let price = from, stop = to;
			if (keep(to) > keep(from)) {
				let lo = from, hi = to + 1;
				while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (keep(mid) >= target - 2 * slack) hi = mid; else lo = mid + 1; }
				price = lo;
			} else stop = Math.min(to, from + 20000);        // fees grow as fast as the price: only the start can help
			for (; price <= stop; price++) if (keep(price) >= target) return price;
		}
		return null;
	}

	/* ---------- fee steps: a small price change that moves the whole fee ---------- */

	function stepTip(platform, sale) {
		const now = quote(platform, sale).keep;
		const qty = sale.quantity || 1;
		const untaxed = bandStarts(platform, Object.assign({}, sale, { taxRate: 0, taxCents: 0 }));
		let best = null;
		for (const start of bandStarts(platform, sale)) {
			const price = start > sale.price ? start : start - 1;
			const keep = quote(platform, Object.assign({}, sale, { price })).keep;
			const gain = keep - now;
			const raise = price > sale.price;
			const useful = raise
				? price - sale.price <= Math.max(sale.price * 0.15, 100) && gain - (price - sale.price) * qty >= 25
				: price < sale.price && gain >= 10;
			if (useful && (!best || gain > best.gain)) best = { direction: raise ? 'raise' : 'lower', price, keep, gain, onTax: !untaxed.includes(start) };
		}
		return best;
	}

	/* ---------- many items pasted from a spreadsheet ---------- */

	const COLUMNS = {
		name: ['item', 'name', 'item name', 'title', 'product', 'product name', 'description'],
		price: ['price', 'sale price', 'selling price', 'sold price', 'item price', 'list price', 'listing price', 'asking price', 'retail price', 'unit price'],
		cost: ['item cost', 'cost', 'cost of goods', 'cogs', 'cost of item', 'unit cost', 'purchase price', 'buy price', 'paid', 'material cost', 'materials cost', 'materials'],
		label: ['label', 'label cost', 'shipping label', 'shipping cost', 'postage', 'your shipping cost', 'my shipping cost'],
		shipping: ['buyer shipping', 'shipping', 'shipping charged', 'buyer pays shipping', 'shipping paid by buyer', 'shipping price'],
		type: ['type', 'item type'],
	};
	const COLUMN_ORDER = ['name', 'price', 'cost', 'label', 'shipping', 'type'];
	const headerKey = (cell) => cell.toLowerCase().replace(/\(.*?\)|[$%*:]/g, '').replace(/[_\s]+/g, ' ').trim();

	// Splits text into rows of cells; quotes may hold separators and line breaks.
	function splitCells(text, separator) {
		const rows = [];
		let row = [], cell = '', quoted = false, wasQuoted = false;
		const endCell = () => { row.push({ text: cell.trim(), quoted: wasQuoted }); cell = ''; wasQuoted = false; };
		for (let i = 0; i < text.length; i++) {
			const c = text[i];
			if (quoted) {
				if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
			} else if (c === '"' && cell.trim() === '') { quoted = true; wasQuoted = true; cell = ''; }
			else if (c === separator) endCell();
			else if (c === '\n') { endCell(); rows.push(row); row = []; }
			else cell += c;
		}
		endCell(); rows.push(row);
		return quoted ? null : rows;                       // null: a quote that never closes
	}

	function parseTable(text, maxRows) {
		const clean = String(text || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
		if (!clean.trim()) return { error: 'empty', rows: [] };
		const firstLine = clean.trim().split('\n')[0];
		const separator = clean.includes('\t') ? '\t' : firstLine.split(';').length > firstLine.split(',').length ? ';' : ',';
		let table = splitCells(clean, separator)
			|| clean.split('\n').map((l) => l.split(separator).map((t) => ({ text: t.trim(), quoted: false })));
		table = table.map((cells, i) => ({ line: i + 1, cells })).filter((r) => r.cells.some((c) => c.text !== ''));

		const known = (cell) => COLUMN_ORDER.find((key) => COLUMNS[key].includes(headerKey(cell.text)));
		const first = table[0].cells;
		const isHeader = first.some(known) && !first.some((c) => parseMoney(c.text).ok);
		let columns = {}, ignored = [], names = {};
		if (isHeader) {
			for (const key of COLUMN_ORDER) {
				for (const alias of COLUMNS[key]) {
					const at = first.findIndex((c) => headerKey(c.text) === alias);
					// "Materials" can also be a list of words, as in an Etsy export.
					if (alias === 'materials' && !table.slice(1).every((r) => !(r.cells[at] || {}).text || parseMoney(r.cells[at].text).ok)) continue;
					if (at >= 0) { columns[key] = at; names[key] = first[at].text; break; }
				}
			}
			ignored = first.filter((c, i) => c.text && !Object.values(columns).includes(i)).map((c) => c.text);
			if (columns.price == null) return { error: 'no-price-column', rows: [], header: first.map((c) => c.text) };
			table = table.slice(1);
			if (!table.length) return { error: 'empty', rows: [] };
		} else if (table.every((r) => r.cells.filter((c) => c.text !== '').length === 1)) {
			columns = { price: 0 };
		} else {
			COLUMN_ORDER.forEach((key, i) => { columns[key] = i; });
		}

		const isTotal = (r) => /^((grand|sub)[ -]?)?totals?:?$/i.test(r.cells.find((c) => c.text !== '').text);
		const totals = table.filter(isTotal).map((r) => r.line);
		table = table.filter((r) => !isTotal(r));
		if (!table.length) return { error: 'empty', rows: [] };

		const width = isHeader ? first.length : COLUMN_ORDER.length;
		const rows = table.slice(0, maxRows || 1000).map((r) => {
			const get = (key) => (columns[key] == null || !r.cells[columns[key]] ? '' : r.cells[columns[key]].text);
			const row = { line: r.line, problem: null };
			for (const key of COLUMN_ORDER) row[key] = get(key);
			if (r.cells.slice(width).some((c) => c.text !== '')) row.problem = 'too-many-cells';
			// "$1,234" typed without quotes in comma-separated text could be one number or two: never guess.
			if (separator === ',') {
				for (let i = 0; i + 1 < r.cells.length; i++) {
					const a = r.cells[i], b = r.cells[i + 1];
					if (a.quoted || b.quoted || !/^\d{3}(\.\d{1,2})?$/.test(b.text)) continue;
					if (/^\$\d{1,3}$/.test(a.text) || (!isHeader && /^\d{1,3}$/.test(a.text) && /\./.test(b.text))) row.problem = 'split-number';
				}
			}
			return row;
		});
		return { rows, header: isHeader, columns: names, ignored, totals, separator, cut: Math.max(0, table.length - rows.length) };
	}

	const findType = (data, text) => {
		const key = headerKey(text);
		return data.item_types.find((t) => t.id === key || t.label.toLowerCase() === key || (t.aliases || []).includes(key));
	};

	/* sales: the form's sale for every marketplace; an empty cell or a type that is not on the list uses the form's value.
	 * Returns [{line, name, errors, unknownType, used, quotes (best first), lowest, tip}] */
	function evaluateRows(data, sales, table) {
		return table.rows.map((row, i) => {
			const out = { line: row.line, name: row.name || 'Item ' + (i + 1), errors: [] };
			if (row.problem) { out.errors.push({ column: 'row', error: row.problem }); return out; }
			const used = {};
			for (const key of ['price', 'cost', 'label', 'shipping']) {
				if (row[key] === '') { if (key === 'price') out.errors.push({ column: 'price', error: 'empty' }); continue; }
				const r = parseMoney(row[key]);
				if (!r.ok) out.errors.push({ column: key, error: r.error });
				else if (key === 'price' && r.value === 0) out.errors.push({ column: 'price', error: 'zero' });
				else if (r.value > MAX_PRICE) out.errors.push({ column: key, error: 'large' });
				else used[key] = r.value;
			}
			if (out.errors.length) return out;
			const type = row.type ? findType(data, row.type) : null;
			if (row.type && !type) out.unknownType = row.type;
			const mine = {};
			for (const p of data.platforms) {
				if (!sales[p.id]) continue;
				mine[p.id] = Object.assign({}, sales[p.id], used);
				if (type) mine[p.id].category = type[p.id] || defaultCategory(p);
			}
			const any = Object.values(mine)[0];
			out.used = { price: any.price, cost: any.cost || 0, label: any.label || 0, shipping: any.shipping || 0, type: type ? type.label : '' };
			out.quotes = compare(data, mine);
			const best = platformOf(data, out.quotes[0].id);
			out.lowest = priceToKeep(best, mine[best.id], 0);
			out.tip = null;
			for (const q of out.quotes) {
				const tip = stepTip(platformOf(data, q.id), mine[q.id]);
				if (tip && (!out.tip || tip.gain > out.tip.gain)) out.tip = Object.assign({ id: q.id }, tip);
			}
			return out;
		});
	}

	// Rows of cells -> clipboard text ('\t') or CSV (','). Text that a spreadsheet would run as a formula gets a leading '.
	function toText(rows, separator) {
		return rows.map((row) => row.map((value) => {
			let s = value == null ? '' : String(value);
			if (typeof value === 'string' && /^[=+@\-\t]/.test(s)) s = "'" + s;
			return /["\n\r]/.test(s) || s.includes(separator) ? '"' + s.replace(/"/g, '""') + '"' : s;
		}).join(separator)).join('\r\n');
	}

	/* ---------- Naver Smartstore margin, per unit, in won ----------
	 * in = { price, discount, shipIn, shipOut, cost, costVat ('included'|'extra'|'none'), packing,
	 *        saleRate, payRate, shipRate, adRate, returnRate, returnCost,        (rates as decimals)
	 *        tax ('general'|'simplified'|'none'), valueAddedRate, target, step }
	 * The VAT figure is an estimate. */
	function smartstore(x) {
		const paid = x.price - x.discount;
		const revenue = paid + x.shipIn;
		const saleFee = paid * x.saleRate, payFee = paid * x.payRate, shipFee = x.shipIn * x.shipRate;
		const fee = paid * (x.saleRate + x.payRate) + shipFee;
		const ad = paid * x.adRate;
		const returns = x.returnRate * x.returnCost;
		const paidCost = x.costVat === 'extra' ? x.cost * 1.1 : x.cost;
		const cost = paidCost + x.packing;
		const inputVat = x.costVat === 'included' ? x.cost / 11 : x.costVat === 'extra' ? x.cost * 0.1 : 0;
		const invoiced = x.costVat === 'none' ? 0 : paidCost;
		let vat = 0, k = 1;
		if (x.tax === 'general') { vat = revenue / 11 - inputVat - (fee + ad) / 11; k = 10 / 11; }
		if (x.tax === 'simplified') { vat = Math.max(0, revenue * x.valueAddedRate * 0.1 - (invoiced + fee + ad) * 0.005); k = 0.995; }
		const profit = revenue - cost - fee - ad - returns - x.shipOut - vat;

		// Profit is a straight line in the paid price: profit = alpha * paid + beta.
		const base = 1 - x.saleRate - x.payRate - x.adRate;
		const shipNet = x.shipIn * (1 - x.shipRate);
		let alpha = base, beta = shipNet - cost - returns - x.shipOut;
		if (x.tax === 'general') { alpha -= base / 11; beta -= shipNet / 11 - inputVat; }
		if (x.tax === 'simplified') {
			alpha -= x.valueAddedRate * 0.1 - (x.saleRate + x.payRate + x.adRate) * 0.005;
			beta -= x.shipIn * x.valueAddedRate * 0.1 - (invoiced + shipFee) * 0.005;
		}
		// The target is reached where slope * paid + rest >= 0. Simplified VAT is never below 0, so there the line without VAT must hold too.
		const lines = [[alpha - x.target, beta - x.target * x.shipIn]];
		if (x.tax === 'simplified') lines.push([base - x.target, shipNet - cost - returns - x.shipOut - x.target * x.shipIn]);
		const step = Math.max(1, x.step || 1);
		const lowest = (Math.floor(x.discount / step) + 1) * step;       // the first price above the discount
		const steps = (price) => Math.round(price / step * MICRO) / MICRO;
		let from = lowest, to = Infinity;
		for (const [slope, rest] of lines) {
			const zero = x.discount - rest / slope;
			if (slope > 0) from = Math.max(from, Math.ceil(steps(zero)) * step);
			else if (slope < 0) to = Math.min(to, Math.floor(steps(zero)) * step);
			else if (rest < 0) to = 0;
		}
		// 'price': from this price up. 'any': already at the lowest price. 'below': only between two prices. 'never': at no price.
		const reach = !(x.target > 0) ? null : from > to ? 'never' : to < Infinity ? 'below' : from === lowest ? 'any' : 'price';
		const beforeAd = profit + ad * k;
		return { paid, revenue, saleFee, payFee, shipFee, fee, ad, returns, cost, vat, profit,
						 settlement: revenue - fee, margin: revenue > 0 ? profit / revenue : null,
						 breakEvenRoas: beforeAd > 0 ? k * paid / beforeAd : null,
					 suggested: reach === 'price' ? from : null, reach, reachFrom: from, reachTo: to < Infinity ? to : null };
	}

	return { MAX_PRICE, MAX_ORDER, parseMoney, parsePercent, platformOf, defaultCategory, optionsOf, quote, feesOnTax,
					 compare, priceToKeep, bandStarts, stepTip, parseTable, findType, evaluateRows, toText, smartstore };
});
