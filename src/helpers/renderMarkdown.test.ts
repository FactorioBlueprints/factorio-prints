import renderMarkdown from './renderMarkdown';

describe('renderMarkdown', () => {
	it('keeps formatting, tables, and images, but strips script that a blueprint description smuggles in', () => {
		const markdown = [
			'# Smelter **array**',
			'',
			'| Input | Output |',
			'| --- | --- |',
			'| ore | plate |',
			'',
			'![layout](https://example.com/a.png)',
			'',
			'<img src="x" onerror="alert(1)">',
			'',
			'<script>alert(2)</script>',
			'',
			'[click](javascript:alert(3))',
			'',
			'![x" onerror="alert(4)](https://example.com/b.png)',
		].join('\n');

		expect(renderMarkdown(markdown)).toBe(
			[
				'<h1>Smelter <strong>array</strong></h1>',
				'<table class="table table-striped table-bordered">',
				'<thead><tr><th>Input</th><th>Output</th></tr></thead>',
				'<tbody><tr><td>ore</td><td>plate</td></tr></tbody>',
				'</table><p><img src="https://example.com/a.png" alt="layout" class="img-responsive"></p>',
				'<img src="x">',
				'',
				'',
				'',
				'<p><a>click</a></p>',
				'<p><img src="https://example.com/b.png" alt="x&quot; onerror=&quot;alert(4)" class="img-responsive"></p>',
				'',
			].join('\n'),
		);
	});
});
