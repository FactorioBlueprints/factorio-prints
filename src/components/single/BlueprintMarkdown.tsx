import renderMarkdown from '../../helpers/renderMarkdown';
import useBlueprint from '../../hooks/useBlueprint';

interface BlueprintMarkdownProps {
	blueprintKey: string;
}

function BlueprintMarkdown({blueprintKey}: BlueprintMarkdownProps) {
	const result = useBlueprint(blueprintKey);
	const descriptionMarkdown = result.data?.data?.descriptionMarkdown;
	if (!descriptionMarkdown) {
		return null;
	}
	const renderedMarkdown = renderMarkdown(descriptionMarkdown);

	return (
		<div
			// biome-ignore lint/security/noDangerouslySetInnerHtml: markdown rendered through DOMPurify
			dangerouslySetInnerHTML={{__html: renderedMarkdown}}
		/>
	);
}

export default BlueprintMarkdown;
