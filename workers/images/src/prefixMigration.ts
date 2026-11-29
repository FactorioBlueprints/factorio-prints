import {imagePrefix, legacyImagePrefix} from "./imageKeys.ts";

// Copies every object under legacy-imgur/ to the same path under images/, once. R2 cannot rename, and the gateway
// reads both prefixes until this has finished, so nothing depends on how long it takes. A Durable Object alarm copies
// one page of the listing and sets the next alarm, which keeps each run short; the Cron Trigger starts it.

const pageSize = 100;
const copiesAtOnce = 10;
const progressKey = "progress";

export interface MigrationPage
{
	readonly cursor: string | undefined;
	readonly keys: string[];
}

export interface MigrationDependencies
{
	// Answers false when the source is gone, which an expiring upload can cause between the listing and the copy.
	readonly copy: (from: string, to: string) => Promise<boolean>;
	readonly exists: (key: string) => Promise<boolean>;
	readonly list: (cursor: string | undefined) => Promise<MigrationPage>;
}

export interface MigrationProgress
{
	readonly copied: number;
	readonly cursor: string | undefined;
	readonly done: boolean;
	readonly skipped: number;
}

export const startingProgress: MigrationProgress =
{
	copied: 0,
	cursor: undefined,
	done: false,
	skipped: 0,
};

export const migratePage = async (
	progress: MigrationProgress,
	dependencies: MigrationDependencies,
): Promise<MigrationProgress> =>
{
	const page = await dependencies.list(progress.cursor);
	let copied = 0;
	for (let start = 0; start < page.keys.length; start += copiesAtOnce)
	{
		const outcomes = await Promise.all(
			page.keys.slice(start, start + copiesAtOnce).map(async (key) =>
			{
				const target = `${imagePrefix}${key.slice(legacyImagePrefix.length)}`;
				// A second pass, or an image the copier already fetched again, leaves what is there alone.
				if (await dependencies.exists(target)) return false;
				return dependencies.copy(key, target);
			}),
		);
		copied += outcomes.filter(Boolean).length;
	}
	return {
		copied: progress.copied + copied,
		cursor: page.cursor,
		done: page.cursor === undefined,
		skipped: progress.skipped + page.keys.length - copied,
	};
};

export class ImagePrefixMigration implements DurableObject
{
	constructor(
		private readonly state: DurableObjectState,
		private readonly environment: Env,
	)
	{
	}

	async fetch(): Promise<Response>
	{
		const progress = (await this.state.storage.get<MigrationProgress>(progressKey)) ?? startingProgress;
		if (!progress.done && (await this.state.storage.getAlarm()) === null)
		{
			await this.state.storage.setAlarm(Date.now());
		}
		return Response.json(progress);
	}

	async alarm(): Promise<void>
	{
		const images = this.environment.IMAGES;
		const before = (await this.state.storage.get<MigrationProgress>(progressKey)) ?? startingProgress;
		if (before.done) return;

		const progress = await migratePage(
			before,
			{
				copy: async (from, to) =>
				{
					const object = await images.get(from);
					if (!object) return false;
					await images.put(
						to,
						object.body,
						{
							customMetadata: object.customMetadata,
							httpMetadata: object.httpMetadata,
						},
					);
					return true;
				},
				exists: async (key) => (await images.head(key)) !== null,
				list: async (cursor) =>
				{
					const listing = await images.list(
						{
							cursor,
							limit: pageSize,
							prefix: `${legacyImagePrefix}/`,
						},
					);
					return {
						cursor: listing.truncated ? listing.cursor : undefined,
						keys: listing.objects.map((object) => object.key),
					};
				},
			},
		);
		await this.state.storage.put(progressKey, progress);
		console.log(
			{
				event: "image_prefix_migration",
				...progress,
			},
		);
		if (!progress.done) await this.state.storage.setAlarm(Date.now());
	}
}

export const startThroughImagePrefixMigration = async (namespace: DurableObjectNamespace): Promise<void> =>
{
	await namespace.get(namespace.idFromName("legacy-imgur-to-images")).fetch("https://image-prefix-migration/start");
};
