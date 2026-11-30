import type {ImageSummaryProjection} from './ImageSummaryProjection';

export interface VoteSummary {
	numberOfUpvotes?: number;
}

export interface BlueprintSummary {
	key: string;
	title: string;
	numberOfUpvotes?: number;
	voteSummary?: VoteSummary;
	image: ImageSummaryProjection;
	systemFrom?: string;
}
