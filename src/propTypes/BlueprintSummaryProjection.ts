import type {LegacyImgurImage} from '../helpers/blueprintImage';
import type {ImageSummaryProjection} from './ImageSummaryProjection';

export interface VoteSummary {
	numberOfUpvotes?: number;
}

export interface BlueprintSummary {
	key: string;
	title: string;
	numberOfUpvotes?: number;
	voteSummary?: VoteSummary;
	// One or the other, depending on whether the server has renamed it yet; read it with blueprintImage().
	image?: ImageSummaryProjection;
	imgurImage?: LegacyImgurImage;
	systemFrom?: string;
}
