/*! Marketplace fee calculator, page script. MIT License. Formula Checked. */
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
	else factory(root.FeeEngine).start();
})(typeof self !== 'undefined' ? self : this, function (E) {
	'use strict';

	/* ---------- text and markup, also used by the build ---------- */

	const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const plain = (cents) => (cents / 100).toFixed(2);
	const money = (cents) => (cents < 0 ? '\u2212$' : '$') + plain(Math.abs(cents)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
	const minus = (cents) => (cents === 0 ? '$0.00' : '\u2212' + money(cents));
	const percent = (micro) => String(Number((micro / 10000).toFixed(4))) + '%';

	function working(fee) {
		if (fee.limit === 'min') return 'minimum fee';
		const parts = fee.shares.map((s) => percent(s.rate) + ' of ' + money(s.amount));
		if (fee.flat) parts.push(parts.length ? money(fee.flat) : 'flat amount');
		if (!parts.length) return 'no charge';
		return parts.join(' + ') + (fee.limit === 'cap' ? ', capped' : '');
	}

	const line = (label, note, amount, cls) => '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th>' + esc(label)
		+ (note ? ' <small>' + esc(note) + '</small>' : '') + '</th><td>' + amount + '</td></tr>';

	function lines(q, name) {
		const out = [line('Item price', q.quantity > 1 ? q.quantity + ' \u00d7 ' + money(q.price) : '', money(q.item))];
		if (q.shipping) {
			out.push(q.getsShipping ? line('Shipping from the buyer', '', money(q.shipping))
				: line('Shipping from the buyer', money(q.shipping) + ' goes to ' + name + ', not to you', '$0.00'));
		}
		for (const f of q.fees) if (f.cents || f.group === 'commission') out.push(line(f.label, working(f), minus(f.cents)));
		if (q.label) out.push(line(q.getsShipping || !q.shipping ? 'Your label' : 'Rest of the label', '', minus(q.label)));
		if (q.cost) out.push(line('Item cost', '', minus(q.cost)));
		if (q.other) out.push(line('Other costs', '', minus(q.other)));
		out.push(line('You keep', '', money(q.keep), 'sum'));
		return '<table class="lines">' + out.join('') + '</table>';
	}

	// Where the buyer's money goes, before sales tax.
	function bar(q, empty) {
		if (empty) return '<svg class="bar"></svg>';
		const costs = q.label + q.cost + q.other;
		const parts = [['keep', 'You keep', Math.max(0, q.keep)], ['cost', 'Your costs', costs], ['fee', 'Fees', q.feesTotal],
			['ship', 'Shipping kept by the marketplace', q.getsShipping ? 0 : q.shipping]].filter((p) => p[2] > 0);
		const total = parts.reduce((sum, p) => sum + p[2], 0) || 1;
		let x = 0;
		return '<svg class="bar" viewBox="0 0 1000 10" preserveAspectRatio="none" aria-hidden="true">' + parts.map((p) => {
			const w = p[2] / total * 1000, r = '<rect class="' + p[0] + '" x="' + x.toFixed(1) + '" width="' + Math.max(1, w - 4).toFixed(1)
				+ '" height="10"><title>' + p[1] + ' ' + money(p[2]) + '</title></rect>';
			x += w;
			return r;
		}).join('') + '</svg>';
	}

	const tipText = (tip, price) => 'Fee step: at ' + money(tip.price) + (tip.onTax ? ', if the sales tax counts toward the limit,' : '') + ' you keep ' + money(tip.gain) + ' more, '
		+ (tip.direction === 'raise' ? 'for a price ' + money(tip.price - price) + ' higher.' : 'although the price is lower.');

	// "Free shipping" does not exist on Poshmark: its price is not comparable with the others then, and the page says so.
	const buyerPaysLabel = (p, q) => p.shipping_flow.label_paid_by === 'buyer' && !q.shipping;

	function card(item, rank, mode, open, still) {
		const p = item.platform, q = item.q;
		if (!q) return '<li class="card none" id="' + p.id + '"><p><b>' + esc(p.short) + '</b> No price up to $1,000,000 keeps that amount.</p></li>';
		const notes = [];
		if (item.onTax > 0) notes.push(money(item.onTax) + ' of these fees is charged on the buyer\u2019s sales tax.');
		if (item.lowest) notes.push('Lowest price without a loss: ' + money(item.lowest) + '.');
		if (p.note) notes.push(p.note);
		if (p.id === 'amazon') notes.push(item.professional ? 'The monthly fee of the Professional plan is not counted.'
			: 'On the Individual plan Amazon sets the shipping charge (its UK and Canadian pages say so; we could not read a US page).');
		if (q.fees.some((f) => f.id === 'offsite_ads_fee')) notes.push('Etsy\u2019s page does not settle whether the ad fee also counts shipping and sales tax. Here it counts shipping, not tax.');
		if (q.shipping && p.shipping_flow.status === 'secondary') notes.push('The shipping rule is from other guides, not ' + p.short + '\u2019s own page.');
		if (buyerPaysLabel(p, q)) notes.push('The buyer pays ' + p.short + '\u2019s shipping on top of this price.');
		if (p.last_read !== item.checked) notes.push('Fees last read on ' + p.last_read.replace(/-/g, '\u2011') + '.');
		return '<li class="card" id="' + p.id + '"><details' + (open ? ' open' : '') + '><summary><span class="rank">' + rank + '</span>'
			+ '<span class="name">' + esc(p.short) + '<small>fees ' + money(q.feesTotal) + '</small></span>'
			+ '<span class="big">' + (mode === 'ask' ? '<small>ask</small> ' + money(q.price) : '<small>you keep</small> ' + money(q.keep)) + '</span>'
			+ bar(q, still) + '</summary>' + lines(q, p.short)
			+ (notes.length ? '<p class="note">' + esc(notes.join(' ')) + '</p>' : '') + '</details>'
			+ (item.tip ? '<p class="tip">' + esc(tipText(item.tip, q.price)) + '</p>' : '') + '</li>';
	}

	// One sale on every chosen marketplace, best first.
	function items(data, sales, mode, target) {
		const list = data.platforms.filter((p) => sales[p.id]).map((platform) => {
			let sale = sales[platform.id];
			if (mode === 'ask') {
				const price = E.priceToKeep(platform, sale, target);
				if (price == null) return { platform, q: null };
				sale = Object.assign({}, sale, { price });
			}
			const q = E.quote(platform, sale);
			return { platform, q, checked: data.checked_on, onTax: E.feesOnTax(platform, sale),
							 professional: sale.options && sale.options.plan === 'professional',
							 lowest: mode !== 'ask' && q.cost > 0 ? E.priceToKeep(platform, sale, 0) : 0,
							 tip: mode === 'ask' ? null : E.stepTip(platform, sale) };
		});
		const value = (i) => (!i.q ? -Infinity : mode === 'ask' ? -i.q.price : i.q.keep);
		return list.sort((a, b) => value(b) - value(a) || 0);
	}

	// The answer in words. list: best first; pin: the marketplace the reader asked for.
	function headline(list, mode, target, pin) {
		const best = list[0], mine = list.find((i) => i.platform.id === pin) || best, at = mine && mine.platform.short, top = best && best.platform.short;
		if (!best || !best.q) return 'No price keeps that amount.';
		const extra = mine.q && buyerPaysLabel(mine.platform, mine.q) ? ' There the buyer pays shipping on top.' : '';
		if (mode === 'ask') {
			if (mine === best) return 'To keep ' + money(target) + ', ask ' + money(best.q.price) + ' on ' + top + '.' + extra;
			return (mine.q ? 'To keep ' + money(target) + ' on ' + at + ', ask ' + money(mine.q.price) + '.' + extra : 'No price on ' + at + ' keeps that amount.')
				+ ' The lowest price is ' + money(best.q.price) + ' on ' + top + '.';
		}
		const lose = (i) => money(Math.abs(i.q.keep)), bad = best.q.keep < 0;
		if (mine !== best) {
			return 'On ' + at + ' you ' + (mine.q.keep < 0 ? 'lose ' : 'keep ') + lose(mine) + '.' + extra
				+ (bad ? ' The smallest loss is ' : ' The most is ') + lose(best) + ' on ' + top + '.';
		}
		if (bad) return list.length > 1 ? 'You lose money on all of them; the smallest loss is ' + lose(best) + ' on ' + top + '.' : 'You lose ' + lose(best) + ' on ' + top + '.';
		return 'You keep the most on ' + top + ': ' + money(best.q.keep) + '.' + extra;
	}

	// The same for the bar at the bottom of a small screen.
	function brief(list, mode, pin) {
		const i = list.find((x) => x.platform.id === pin) || list[0];
		if (!i || !i.q) return 'No price keeps that';
		return i.platform.short + ': ' + (mode === 'ask' ? 'ask ' + money(i.q.price) : (i.q.keep < 0 ? 'you lose ' : 'you keep ') + money(Math.abs(i.q.keep)));
	}

	const MESSAGES = {
		empty: 'Type an amount, for example 24.99.',
		negative: 'Use 0 or more.',
		decimals: 'Use at most 2 decimals.',
		decimals4: 'Use at most 4 decimals.',
		comma: 'Use a point for cents and commas only for thousands, like 1,234.50.',
		text: 'Use numbers only, for example 24.99.',
		large: 'Use an amount up to $1,000,000.',
		zero: 'Must be more than 0.',
		'too-many-cells': 'This row has more cells than there are columns.',
		'split-number': 'Is this one number or two? Paste from a spreadsheet, or put numbers with commas in quotes.',
	};
	const COLUMN_NAMES = { price: 'Price', cost: 'Item cost', label: 'Label cost', shipping: 'Buyer shipping', type: 'Type', row: 'Row' };
	const EXAMPLES = ['shipping', 'label'];       // fields that start with an example amount

	/* ---------- the page ---------- */

	const $ = (id) => document.getElementById(id);
	const wide = () => window.matchMedia('(min-width: 60rem)').matches;

	function start() {
		if (wide()) document.querySelectorAll('#cards details').forEach((d) => { d.open = true; });
		fetch('data/fees.json').then((r) => r.json()).then(run).catch((error) => {
			$('missing').textContent = 'The fee data did not load, so this is only an example. Reload the page to calculate.';
			throw error;
		});
	}

	/* Controls that come from the data: marketplaces, item types, categories and options. */
	function controls(data) {
		const option = (value, text, on) => '<option value="' + value + '"' + (on ? ' selected' : '') + '>' + esc(text) + '</option>';
		const check = (id, text, on) => '<label class="check"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span>' + esc(text) + '</span></label>';
		const select = (id, label, options) => '<div class="f"><label for="' + id + '">' + esc(label) + '</label><select id="' + id + '">' + options + '</select></div>';
		const dollars = (n) => '$' + n.toLocaleString('en-US');
		const range = (r) => (r.to_usd ? dollars(r.from_usd) + ' to ' + dollars(r.to_usd) : dollars(r.from_usd) + ' or more');
		$('use').innerHTML = data.platforms.map((p) => check('use-' + p.id, p.short, true)).join('');
		$('type').innerHTML = data.item_types.map((t) => option(t.id, t.label)).join('') + option('custom', 'Set by category below');
		for (const p of data.platforms) {
			const rows = [];
			const offered = p.categories.filter((c) => c.offer !== false);
			if (offered.length > 1) rows.push(select('c-' + p.id, 'Category', offered.map((c) => option(c.id, c.label, c.default)).join('')));
			for (const o of p.options) {
				const id = 'o-' + p.id + '-' + o.id;
				if (o.id === 'own_shipping') continue;         // one shared box in the page
				if (o.type === 'bool') rows.push(check(id, o.label));
				else if (o.type === 'choice') rows.push(select(id, o.label, Object.entries(o.choice_labels || o.choice_ranges).map((c) => option(c[0], o.choice_labels ? c[1] : range(c[1]))).join('')));
				else rows.push('<div class="f"><label for="' + id + '">' + esc(o.label) + '</label><input id="' + id + '" inputmode="decimal" aria-describedby="' + id + '-h"><p class="hint" id="'
					+ id + '-h">' + esc(o.hint) + '</p></div>');
			}
			if (rows.length) $('groups').insertAdjacentHTML('beforeend', '<fieldset><legend>' + esc(p.short) + '</legend>' + rows.join('') + '</fieldset>');
		}
	}

	function run(data) {
		const form = $('form');
		controls(data);
		let mode = 'keep', opened = {}, table = null, timer = 0, pinned = '';

		const setError = window.fieldError;

		function field(id, parse, optional, check) {
			const r = parse($(id).value);
			if (!r.ok && r.error === 'empty' && optional) { setError(id, ''); return 0; }
			const problem = r.ok ? check && check(r.value) : MESSAGES[r.error];
			setError(id, problem || '');
			return problem ? null : r.value;
		}
		const upTo = (max) => (v) => (v > max ? MESSAGES.large : '');

		// -> {sales, target, blanks} or null when a field needs fixing
		function read() {
			const x = {}, many = mode === 'many';
			x.price = many ? 100 : mode === 'ask' ? 1 : field('price', E.parseMoney, false, (v) => (v ? upTo(E.MAX_PRICE)(v) : MESSAGES.zero));
			const target = mode === 'ask' ? field('target', E.parseMoney, false, upTo(E.MAX_PRICE)) : 0;
			for (const id of ['shipping', 'label', 'cost', 'other']) x[id] = field(id, E.parseMoney, true, upTo(E.MAX_PRICE));
			const inDollars = $('tax-unit').value === '$';
			const tax = inDollars ? field('tax', E.parseMoney, true, (v) => (many ? 'Use % for many items.' : upTo(E.MAX_PRICE)(v)))
				: field('tax', E.parsePercent, true, (v) => (v > 300000 ? 'Use a rate from 0 to 30%, or switch to $.' : ''));
			x[inDollars ? 'taxCents' : 'taxRate'] = tax;
			const qty = many ? '1' : $('quantity').value.trim() || '1';
			x.quantity = /^\d{1,4}$/.test(qty) && +qty >= 1 && +qty <= 1000 ? +qty : null;
			setError('quantity', x.quantity ? '' : 'Use a whole number from 1 to 1,000.');
			if (x.price && x.quantity && x.price * x.quantity + x.shipping > E.MAX_ORDER / 2) { setError('price', 'The order is too large to calculate.'); x.price = null; }

			const sales = {};
			let ok = !Object.values(x).includes(null) && target !== null;
			for (const p of data.platforms) {
				const options = {};
				for (const o of p.options || []) {
					const el = $('o-' + p.id + '-' + o.id);
					if (!el) continue;
					if (o.type === 'number') {
						const v = field(el.id, E.parsePercent, true, (n) => (n && (n < o.min * 1e6 || n > o.max * 1e6) ? 'Use ' + o.min * 100 + ' to ' + o.max * 100 + ', or leave it empty.' : ''));
						if (v === null) ok = false;
						options[o.id] = v / 1e6;
					} else options[o.id] = o.type === 'bool' ? el.checked : el.value;
				}
				if (/_if_/.test(p.shipping_flow.value)) options.own_shipping = $('own-shipping').checked;
				const category = $('c-' + p.id);
				if ($('use-' + p.id).checked) sales[p.id] = Object.assign({}, x, { options, category: category ? category.value : undefined });
			}
			$('hidden-error').hidden = ok || !form.querySelector('details:not([open]) [aria-invalid]');
			return ok ? { sales, target } : null;
		}

		const say = window.showAnswer;

		function render() {
			const input = read();
			$('cards').hidden = $('legend').hidden = mode === 'many';
			$('many-out').hidden = true;
			$('missing').textContent = '';
			for (const id of EXAMPLES.concat('tax')) $(id + '-h').hidden = $(id).value !== $(id).defaultValue;
			if (!input) { $('cards').innerHTML = ''; say('Fix the marked field to see the result.', 'A field needs fixing'); return; }
			if (!Object.keys(input.sales).length) { $('cards').innerHTML = ''; say('Choose at least one marketplace.', 'Choose a marketplace'); return; }
			if (mode === 'many') { renderMany(input.sales); return; }
			const blank = [['label', 'label cost'], ['cost', 'item cost'], ['tax', 'sales tax']].filter((f) => $(f[0]).value.trim() === '').map((f) => f[1]);
			if (blank.length) $('missing').textContent = 'Left empty, so not counted: ' + blank.join(', ') + '.';
			const list = items(data, input.sales, mode, input.target);
			say(headline(list, mode, input.target, pinned), brief(list, mode, pinned));
			const cards = list.map((item, i) => [item.platform.id, card(item, i + 1, mode, item.platform.id in opened ? opened[item.platform.id] : wide() || i === 0)]);
			$('cards').innerHTML = cards.sort((a, b) => (b[0] === pinned) - (a[0] === pinned)).map((c) => c[1]).join('');
		}

		/* many items */
		const shortName = (id) => E.platformOf(data, id).short;
		const good = () => table.rows.filter((r) => !r.errors.length);
		const onTop = (r) => buyerPaysLabel(E.platformOf(data, r.quotes[0].id), r.quotes[0]);
		const rowTip = (r) => (r.tip ? shortName(r.tip.id) + ': ' + tipText(r.tip, r.used.price) : '');

		function renderMany(sales) {
			const text = $('paste').value;
			const parsed = E.parseTable(text, 1000);
			table = null;
			setError('paste', '');
			if (parsed.error === 'empty') { say('Paste rows above to compare them.', ''); return; }
			if (parsed.error) { setError('paste', 'No price column found. Name one column Price.'); say('Fix the marked field to see the result.', 'No price column found'); return; }
			const ids = data.platforms.filter((p) => sales[p.id]).map((p) => p.id);
			table = { ids, rows: E.evaluateRows(data, sales, parsed) };
			const rows = good(), bad = table.rows.length - rows.length;
			table.costs = rows.some((r) => r.used.cost);
			const total = (id) => rows.reduce((sum, r) => sum + r.quotes.find((q) => q.id === id).keep, 0);
			if (rows.length) {
				const all = rows.reduce((sum, r) => sum + r.quotes[0].keep, 0);
				const one = ids.map((id) => [id, total(id)]).sort((a, b) => b[1] - a[1])[0];
				const start = rows.length + (rows.length === 1 ? ' item: ' : ' items: ') + money(all) + (table.costs ? ' kept' : ' before item cost');
				say(start + (ids.length > 1 && one[1] === all ? ' on ' + shortName(one[0]) + ', the best marketplace for every item'
					: ' when each goes to its best marketplace' + (ids.length > 1 ? ', ' + money(one[1]) + ' when all go to ' + shortName(one[0]) : '')) + '.', start + (bad ? ', ' + bad + ' to fix' : ''));
			} else say('No row could be calculated.', 'No row could be calculated');
			const about = [];
			if (bad) about.push(bad === 1 ? '1 row needs fixing and is not in the totals.' : bad + ' rows need fixing and are not in the totals.');
			if (parsed.totals.length) about.push('Left out as a total: row ' + parsed.totals.join(', ') + '.');
			const odd = [...new Set(rows.map((r) => r.unknownType).filter(Boolean))];
			if (odd.length) about.push('Not on our list of item types: ' + odd.slice(0, 5).join(', ') + (odd.length > 5 ? ' and more' : '') + '. These rows use the type chosen above, \u201c' + chosenType() + '\u201d.');
			if (parsed.cut) about.push('Only the first 1,000 rows are used; ' + parsed.cut + ' left out.');
			about.push(parsed.header ? 'Columns read: ' + Object.keys(parsed.columns).map((k) => COLUMN_NAMES[k] || 'Name').join(', ') + '.'
				+ (parsed.ignored.length ? ' Not used: ' + parsed.ignored.join(', ') + '.' : '') : 'No header row found, so columns were read in the order shown above.');
			const filled = [['shipping', 'buyer shipping'], ['label', 'label cost'], ['cost', 'item cost']]
				.filter((f) => parsed.rows.some((row) => row[f[0]] === '')).map((f) => f[1] + ' ' + money(sales[ids[0]][f[0]]));
			if (rows.length && filled.length) about.push('Empty cells were filled from the fields above: ' + filled.join(', ') + '.');
			if (sales.poshmark && rows.some((r) => !r.used.shipping)) about.push('On Poshmark the buyer pays shipping on top, also where you typed 0.');
			$('missing').textContent = about.join(' ');
			const even = table.costs ? ['Break-even price there'] : [];
			const head = ['Item', 'Best', 'You keep', 'Price'].concat(even, ids.map(shortName));
			$('many-table').innerHTML = '<caption class="vh">What you keep per item on each marketplace</caption><thead><tr>'
				+ head.map((h) => '<th scope="col">' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' + table.rows.map((r) => {
					const name = '<th scope="row">' + esc(r.name) + '</th>';
					if (r.errors.length) {
						return '<tr class="bad">' + name + '<td colspan="' + (head.length - 1) + '"><span>' + esc(r.errors.map((e) => (e.column === 'row' ? '' : COLUMN_NAMES[e.column] + ': ') + MESSAGES[e.error]).join(' ')) + '</span></td></tr>';
					}
					const best = r.quotes[0].id;
					return '<tr>' + name + '<td class="best">' + esc(shortName(best)) + (onTop(r) ? '<small>buyer pays shipping</small>' : '') + '</td><td class="best">' + money(r.quotes[0].keep) + '</td><td>' + money(r.used.price)
						+ '</td>' + (table.costs ? '<td>' + (r.lowest ? money(r.lowest) : '\u2013') + '</td>' : '')
						+ ids.map((id) => '<td' + (id === best ? ' class="best"' : '') + '>' + money(r.quotes.find((q) => q.id === id).keep) + '</td>').join('') + '</tr>'
						+ (r.tip ? '<tr class="tiprow"><td colspan="' + head.length + '"><span>' + esc(rowTip(r)) + '</span></td></tr>' : '');
				}).join('') + '</tbody>';
			$('many-out').hidden = false;
		}

		// The result as cells: numbers stay numbers, so they paste back into a spreadsheet.
		function cells() {
			const head = ['Item', 'Price', 'Buyer shipping', 'Label cost', 'Item cost', 'Type', 'Best marketplace', 'You keep there'].concat(table.costs ? ['Break-even price there'] : [])
				.concat(table.ids.map((id) => 'Keep on ' + shortName(id)), 'Note');
			return [head].concat(table.rows.map((r) => {
				if (r.errors.length) return [r.name].concat(Array(head.length - 2).fill(''), r.errors.map((e) => COLUMN_NAMES[e.column] + ': ' + MESSAGES[e.error]).join(' '));
				const u = r.used, n = (c) => Number(plain(c));
				return [r.name, n(u.price), n(u.shipping), n(u.label), n(u.cost), u.type, shortName(r.quotes[0].id), n(r.quotes[0].keep)].concat(table.costs ? [r.lowest ? n(r.lowest) : ''] : [])
					.concat(table.ids.map((id) => n(r.quotes.find((q) => q.id === id).keep)), [onTop(r) ? 'Buyer pays ' + shortName(r.quotes[0].id) + ' shipping on top.' : '',
						r.unknownType ? 'Type ' + r.unknownType + ' not on our list, used ' + chosenType() + '.' : '', rowTip(r)].filter(Boolean).join(' '));
			}));
		}

		async function copy() {
			const text = E.toText(cells(), '\t');
			let done = false;
			try { await navigator.clipboard.writeText(text); done = true; } catch (e) {
				const area = document.createElement('textarea');
				area.value = text; document.body.append(area); area.select();
				done = document.execCommand('copy'); area.remove();
			}
			$('done').textContent = done ? 'Copied. Paste it into your spreadsheet.' : 'The browser did not allow copying. Use the CSV file.';
		}

		function download() {
			const link = document.createElement('a');
			link.href = URL.createObjectURL(new Blob(['\ufeff' + E.toText(cells(), ',')], { type: 'text/csv;charset=utf-8' }));
			link.download = 'marketplace-comparison.csv';
			document.body.append(link); link.click(); link.remove();
			setTimeout(() => URL.revokeObjectURL(link.href), 1000);
			$('done').textContent = 'CSV file saved.';
		}

		/* item type sets the category of each marketplace that has categories */
		const withCategories = data.platforms.filter((p) => $('c-' + p.id));
		const chosenType = () => $('type').selectedOptions[0].textContent;
		const wanted = (type, p) => type[p.id] || E.defaultCategory(p);
		function typeChanged() {
			const type = data.item_types.find((t) => t.id === $('type').value);
			if (type) for (const p of withCategories) $('c-' + p.id).value = wanted(type, p);
			typeNote();
		}
		function categoryChanged() {
			const type = data.item_types.find((t) => withCategories.every((p) => $('c-' + p.id).value === wanted(t, p)));
			$('type').value = type ? type.id : 'custom';
			typeNote();
		}
		function typeNote() {
			const type = data.item_types.find((t) => t.id === $('type').value);
			const open = type ? withCategories.filter((p) => !type[p.id]).map((p) => p.short) : [];
			$('type-h').textContent = open.length ? 'No clear match on ' + open.join(' and ') + ': check the category under More options.' : '';
		}

		function setMode(next) {
			// The example amounts must not fill the columns of someone's own list.
			if ((next === 'many') !== (mode === 'many')) {
				for (const id of EXAMPLES) {
					const own = $(id).defaultValue;
					if ($(id).value === (next === 'many' ? own : '')) $(id).value = next === 'many' ? '' : own;
				}
			}
			mode = next;
			$('price-box').hidden = mode !== 'keep';
			$('target-box').hidden = mode !== 'ask';
			$('paste-box').hidden = $('used-for').hidden = mode !== 'many';
			$('quantity-box').hidden = mode === 'many';
			$('done').textContent = '';
			document.querySelectorAll('input[name=mode]').forEach((r) => { r.checked = r.value === mode; });
			render();
		}

		form.addEventListener('submit', (e) => e.preventDefault());
		document.addEventListener('input', (e) => {
			if (e.target.name === 'mode') { setMode(e.target.value); return; }
			if (e.target.id === 'type') typeChanged();
			if (/^c-/.test(e.target.id)) categoryChanged();
			$('done').textContent = '';
			clearTimeout(timer);
			if (mode === 'many') timer = setTimeout(render, 200); else render();
		});
		$('cards').addEventListener('click', (e) => {      // remember which cards the reader opened or closed
			const box = e.target.closest('summary') && e.target.closest('details');
			if (box) opened[box.parentNode.id] = !box.open;
		});
		$('copy').addEventListener('click', copy);
		$('save').addEventListener('click', download);
		$('example').addEventListener('click', () => { $('paste').value = $('example').dataset.rows; render(); });
		document.querySelectorAll('button[data-try]').forEach((b) => b.addEventListener('click', () => {
			const v = Object.assign({ price: '', target: '', shipping: '', label: '', cost: '', other: '', quantity: '1', tax: '8', type: 'general', mode: 'keep', pin: '' }, JSON.parse(b.dataset.try));
			form.reset();
			pinned = v.pin;
			if (pinned) opened[pinned] = wide();          // closed on a phone, so the tip is in sight
			setMode(v.mode);
			for (const id of Object.keys(v)) if ($(id)) $(id).value = v[id];
			typeChanged();
			render();
			$('calculator').scrollIntoView();
			const tip = pinned && document.querySelector('#' + pinned + ' .tip');
			if (tip && tip.getBoundingClientRect().bottom > innerHeight - 90) tip.scrollIntoView({ block: 'center' });      // 90: the bar at the bottom
			$(v.mode === 'ask' ? 'target' : 'price').focus({ preventScroll: true });
		}));

		// #depop and the like: that marketplace comes first and is part of the answer.
		function pin() {
			const id = location.hash.slice(1);
			if (!E.platformOf(data, id)) return;
			pinned = id;
			opened[id] = true;
			$('use-' + id).checked = true;
			setMode(mode === 'ask' ? 'ask' : 'keep');
			$('calculator').scrollIntoView();
		}
		window.addEventListener('hashchange', pin);

		document.documentElement.classList.add('js');
		typeNote();
		setMode((document.querySelector('input[name=mode]:checked') || { value: 'keep' }).value);
		pin();
		if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});   // so the page opens again offline
	}

	return { start, card, items, headline, money, minus, percent, esc, lines };
});
