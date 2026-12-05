import DOMPurify from 'dompurify';
import {Marked, Renderer, type Tokens} from 'marked';

function escapeAttribute(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

const renderer = new Renderer();
renderer.table = (token: Tokens.Table): string => {
	const headerCells = token.header.map((cell) => `<th>${cell.text}</th>`).join('');
	const bodyCells = token.rows
		.map((row) => `<tr>${row.map((cell) => `<td>${cell.text}</td>`).join('')}</tr>`)
		.join('');
	return `<table class="table table-striped table-bordered">
<thead><tr>${headerCells}</tr></thead>
<tbody>${bodyCells}</tbody>
</table>`;
};
renderer.image = (token: Tokens.Image): string =>
	`<img src="${escapeAttribute(token.href)}" alt="${escapeAttribute(token.text)}" class="img-responsive">`;

const marked = new Marked({
	renderer,
	gfm: true,
	breaks: false,
	pedantic: false,
	async: false,
});

export default function renderMarkdown(markdown: string): string {
	return DOMPurify.sanitize(marked.parse(markdown) as string);
}
