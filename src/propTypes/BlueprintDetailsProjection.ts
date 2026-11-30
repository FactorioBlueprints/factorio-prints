import type {LegacyImgurImage} from '../helpers/blueprintImage';
import type {BlueprintGameData} from './BlueprintGameDataProjection';
import type {BlueprintVersion} from './BlueprintVersionProjection';
import type {ImageProjection} from './ImageProjection';

export interface BlueprintDetailsAuthor {
	userId: string;
	displayName: string;
}

export interface BlueprintDetailsTag {
	tag: {
		category: string;
		name: string;
	};
}

export interface VoteSummary {
	numberOfUpvotes?: number;
}

export interface BlueprintDetails {
	key: string;
	title: string;
	descriptionMarkdown: string;
	voteSummary?: VoteSummary;
	systemFrom?: string;
	systemTo?: string;
	createdOn: string;
	lastUpdatedById: string;
	author: BlueprintDetailsAuthor;
	// One or the other, depending on whether the server has renamed it yet; read it with blueprintImage().
	image?: ImageProjection;
	imgurImage?: LegacyImgurImage;
	tags: BlueprintDetailsTag[];
	gameData?: BlueprintGameData;
	version: BlueprintVersion;
}
