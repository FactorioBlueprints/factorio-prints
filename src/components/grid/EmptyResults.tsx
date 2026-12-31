import type React from "react";
import Row from "react-bootstrap/Row";

interface EmptyResultsProps
{
	isEmpty: boolean;
	children?: React.ReactNode;
	hasTagFilters?: boolean;
	title?: string;
}

const EmptyResults = ({isEmpty, children, hasTagFilters = false, title = "No blueprints found"}: EmptyResultsProps) =>
{
	if (!isEmpty) return null;

	return (
		<Row className="blueprint-grid-row justify-content-center">
			<div className="col-12 text-center">
				<h3>{title}</h3>
				{hasTagFilters ? <p>Try removing some tag filters to see more results.</p> : children}
			</div>
		</Row>
	);
};

export default EmptyResults;
