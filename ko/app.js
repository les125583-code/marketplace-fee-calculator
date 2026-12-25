/*! 스마트스토어 정산·마진 계산기. MIT License. Formula Checked. */
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
	else factory(root.FeeEngine).start();
})(typeof self !== 'undefined' ? self : this, function (E) {
	'use strict';
	const whole = (n) => String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+$)/g, ',');
	const won = (n) => (Math.round(n) < 0 ? '\u2212' : '') + whole(n) + '원';
	const minus = (n) => won(-n);
	const rate = (r) => Number((r * 100).toFixed(3)) + '%';
	const line = (label, note, amount, cls) => '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th>' + label + (note ? ' <small>' + note + '</small>' : '')
		+ '</th><td>' + amount + '</td></tr>';

	const headline = (r) => (Math.round(r.profit) < 0 ? '한 개 팔 때마다 ' + whole(r.profit) + '원 손해입니다.'
		: '한 개 팔면 ' + won(r.profit) + ' 남습니다. 마진율 ' + (r.margin * 100).toFixed(1) + '%');

	const brief = (r) => '개당 ' + whole(r.profit) + (Math.round(r.profit) < 0 ? '원 손해' : '원 남음') + (r.margin === null ? '' : ' (' + (r.margin * 100).toFixed(1) + '%)');

	function card(x, r) {
		const rows = [line('고객 결제액', x.shipIn ? '배송비 ' + won(x.shipIn) + ' 포함' : '', won(r.revenue)),
			line('판매 수수료', rate(x.saleRate), minus(r.saleFee)), line(x.custom ? '결제 수수료' : 'Npay 수수료', rate(x.payRate), minus(r.payFee))];
		if (x.shipIn) rows.push(line('배송비 수수료', rate(x.shipRate) + (x.shipAssumed ? '로 가정' : ''), minus(r.shipFee)));
		rows.push(line('정산 예정액', '광고비를 빼기 전', won(r.settlement), 'sum'));
		if (r.ad) rows.push(line('광고비', x.shipIn ? '배송비 뺀 ' + won(r.paid) + '의 ' + rate(x.adRate) : rate(x.adRate), minus(r.ad)));
		rows.push(line('택배비', '', minus(x.shipOut)), line('원가', x.costVat === 'extra' && x.cost ? '매입 부가세 10%' + (x.packing ? '와 기타 비용' : '') + ' 포함' : '', minus(r.cost)));
		if (x.tax !== 'none') rows.push(line('부가세(추정)', r.vat < 0 ? '돌려받을 금액' : '', minus(r.vat)));
		rows.push(line('개당 순이익', '', won(r.profit), 'sum'));
		const notes = [];
		const goal = '마진율 ' + rate(x.target), most = 1e8;           // the form takes prices up to 100,000,000 won
		if (r.reach === 'price' && r.suggested <= most) notes.push(goal + '를 맞추려면 판매가를 ' + won(r.suggested) + '으로 잡으세요(100원 단위 올림).');
		else if (r.reach === 'any') notes.push('판매가를 ' + won(r.reachFrom) + '까지 낮춰도 ' + goal + ' 이상입니다.');
		else if (r.reach === 'below') notes.push('판매가가 ' + won(r.reachFrom) + '에서 ' + won(r.reachTo) + ' 사이일 때만 ' + goal + ' 이상입니다.');
		else if (r.reach) notes.push('이 조건에서는 ' + (r.reach === 'price' ? '1억 원 이하의 ' : '') + '어떤 판매가로도 ' + goal + '가 나오지 않습니다.');
		if (r.ad && r.breakEvenRoas) notes.push('광고 손익분기 ROAS는 ' + whole(r.breakEvenRoas * 100) + '%입니다.');
		return '<table class="lines">' + rows.join('') + '</table>' + (notes.length ? '<p class="tip">' + notes.join(' ') + '</p>' : '');
	}

	function start() {
		const $ = (id) => document.getElementById(id);
		const MONEY = '원 단위 숫자로 적어 주세요. 예: 19,800', RATE = '숫자로 적어 주세요. 예: 3.5';
		const fail = (id, text) => {
			window.fieldError(id, text);
			return text ? null : undefined;
		};
		function amount(id, needed) {
			const s = $(id).value.replace(/[\s원]/g, '');
			if (s === '') return needed ? fail(id, '판매가를 적어 주세요.') : (fail(id, ''), 0);
			if (!/^(\d+|\d{1,3}(,\d{3})+)$/.test(s)) return fail(id, MONEY);
			const n = Number(s.replace(/,/g, ''));
			if (n > 1e8) return fail(id, '1억 원 이하로 적어 주세요.');
			if (needed && !n) return fail(id, '0보다 커야 합니다.');
			fail(id, '');
			return n;
		}
		function percent(id, max, needed) {
			const p = E.parsePercent($(id).value);
			if (!p.ok) return p.error === 'empty' ? (needed ? fail(id, needed) : (fail(id, ''), 0)) : fail(id, RATE);
			if (p.value > max * 1e4) return fail(id, max + '% 이하로 적어 주세요.');
			fail(id, '');
			return p.value / 1e6;
		}
		// What was assumed for the fee on the buyer's shipping money, and how large it could be.
		function assumed(x) {
			const high = x.custom ? x.saleRate + x.payRate : Math.max(...[...$('pay-rate').options].map((o) => Number(o.value)));
			return '배송비 수수료율을 비워 두어 ' + (x.custom ? '결제 수수료율 ' : 'Npay 요율 ') + rate(x.shipRate) + '로 가정했습니다(' + won(x.shipIn * x.shipRate) + '). '
				+ (high <= x.shipRate ? '' : (x.custom ? '판매 수수료까지 붙는 마켓이면 ' : '가장 높은 Npay 요율인 ') + rate(high) + (x.custom ? ', ' : '여도 ') + won(x.shipIn * high) + '입니다. ')
				+ '정산 내역의 요율을 적으면 그 요율로 계산합니다.';
		}
		function render() {
			const custom = $('sale-rate').value === 'custom', simplified = $('tax').value === 'simplified';
			$('pay-box').hidden = custom; $('own-sale-box').hidden = $('own-pay-box').hidden = !custom; $('vrate-box').hidden = !simplified;
			const x = { custom, price: amount('price', true), discount: amount('discount'), cost: amount('cost'), costVat: $('cost-vat').value, shipOut: amount('ship-out'),
				packing: amount('packing'), shipIn: amount('ship-in'), tax: $('tax').value, step: 100,
				saleRate: custom ? percent('own-sale', 50, '마켓의 판매 수수료율을 적어 주세요.') : Number($('sale-rate').value),
				payRate: custom ? percent('own-pay', 50, '없으면 0을 적어 주세요.') : Number($('pay-rate').value),
				adRate: percent('ad', 90), target: percent('target', 90), returnRate: 0, returnCost: 0,
				valueAddedRate: simplified ? percent('vrate', 50, '업종 부가가치율을 적어 주세요.') : 0 };
			// No rate typed: assume the payment fee rate, and say so next to the answer.
			x.shipRate = percent('ship-rate', 50);
			x.shipAssumed = x.shipIn > 0 && $('ship-rate').value.trim() === '';
			if (x.shipAssumed) x.shipRate = x.payRate || 0;
			if (x.price !== null && x.discount !== null && x.discount >= x.price) x.discount = fail('discount', '판매가보다 작아야 합니다.');
			const bad = Object.values(x).includes(null);
			$('card').hidden = bad;
			const empty = [['cost', '매입가'], ['ship-out', '택배비']].filter((f) => $(f[0]).value.trim() === '').map((f) => f[1]);
			$('missing').textContent = bad ? '' : (empty.length ? '비워 둔 칸은 0원으로 계산했습니다: ' + empty.join(', ') + '. ' : '') + (x.shipAssumed ? assumed(x) : '');
			if (bad) { window.showAnswer('표시된 칸을 고치면 결과가 나옵니다.', '고칠 칸이 있습니다'); return; }
			const r = E.smartstore(x);
			window.showAnswer(headline(r), brief(r));
			$('card').innerHTML = card(x, r);
		}
		$('form').addEventListener('submit', (e) => e.preventDefault());
		$('form').addEventListener('input', render);
		document.documentElement.classList.add('js');
		render();
		if ('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js').catch(() => {});
	}
	return { start, card, headline, won };
});
