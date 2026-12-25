/* Shows or clears the message under a field. */
function fieldError(id, text) {
	const input = document.getElementById(id), key = id + '-e';
	let box = document.getElementById(key);
	const about = (input.getAttribute('aria-describedby') || '').split(' ').filter((x) => x && x !== key);
	if (text && !box) {
		box = document.createElement('p');
		box.id = key;
		box.className = 'err';
		(input.closest('.in') || input).after(box);
	}
	if (text) {
		if (box.textContent !== text) box.textContent = text;
		input.setAttribute('aria-invalid', 'true');
		input.setAttribute('aria-describedby', about.concat(key).join(' '));
	} else if (box) {
		box.remove();
		input.removeAttribute('aria-invalid');
		input.setAttribute('aria-describedby', about.join(' '));
	}
}
/* Writes the answer. While it is still below the edge of the screen, a bar at the bottom shows it in short and leads to it. */
let answerBelow = false;
function showAnswer(text, brief) {
	const bar = document.getElementById('peek');
	document.getElementById('answer').textContent = text;
	bar.firstElementChild.textContent = brief;
	bar.hidden = !(answerBelow && brief);
}
new IntersectionObserver((seen) => {
	const bar = document.getElementById('peek');
	answerBelow = seen[seen.length - 1].intersectionRatio < 0.9;
	bar.hidden = !(answerBelow && bar.firstElementChild.textContent);
}, { rootMargin: '99999px 0px -52px 0px', threshold: [0, 0.9] }).observe(document.getElementById('answer'));
