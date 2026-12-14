import {imageKey, imageSizes} from "./imageKeys.ts";
import {retireImage} from "./imageRecords.ts";
import type {ImgurDeleteResult} from "./imgurClient.ts";
import {deleteThroughImgurUploader} from "./imgurUploader.ts";

// Every upload gets an hour to be saved on a blueprint. One Durable Object per upload holds an
// alarm for that hour; when it fires, an upload no blueprint uses is deleted from R2 and from
// Imgur. This keeps signed-in users from using uploads as free image hosting. A check or delete
// that fails throws out of the alarm. The runtime runs a throwing alarm again a few times within
// about two minutes; if it still fails, the upload is kept.

export const uploadLifetimeMilliseconds = 60 * 60 * 1000;

const recordKey = "upload";

export interface PendingUpload
{
	readonly imageId: string;
	readonly imgurDeletehash?: string;
}

export interface ExpiryDependencies
{
	readonly deleteFromImgur: (deletehash: string) => Promise<ImgurDeleteResult>;
	readonly deleteObjects: (keys: string[]) => Promise<void>;
	readonly isReferenced: (imageId: string) => Promise<boolean>;
	readonly retireImage: (imageId: string) => Promise<void>;
}

export type ExpiryOutcome = "deleted" | "referenced";

export const expireUpload = async (upload: PendingUpload, dependencies: ExpiryDependencies): Promise<ExpiryOutcome> =>
{
	if (await dependencies.isReferenced(upload.imageId)) return "referenced";

	// Imgur first: if its copy cannot be removed, R2 and the image row are kept too.
	if (upload.imgurDeletehash)
	{
		const imgur = await dependencies.deleteFromImgur(upload.imgurDeletehash);
		if (!imgur.ok) throw new Error(`Imgur did not delete upload ${upload.imageId}: ${imgur.detail}`);
	}
	await dependencies.deleteObjects(imageSizes.map((size) => imageKey(upload.imageId, size)));
	await dependencies.retireImage(upload.imageId);
	return "deleted";
};

// Every blueprint save writes its summary's imgurId, so one indexed query answers whether any
// blueprint uses an upload. The rules must list imgurId in blueprintSummaries/.indexOn.
export const createSummaryReferenceCheck =
	(fetch: (url: string) => Promise<Response>, databaseUrl: string) =>
	async (imageId: string): Promise<boolean> =>
	{
		const url = new URL(`${databaseUrl}/blueprintSummaries.json`);
		url.searchParams.set("orderBy", JSON.stringify("imgurId"));
		url.searchParams.set("equalTo", JSON.stringify(imageId));
		url.searchParams.set("limitToFirst", "1");
		const response = await fetch(url.toString());
		if (!response.ok) throw new Error(`Firebase returned ${response.status} for imgurId ${imageId}`);
		const matches = (await response.json()) as Record<string, unknown> | null;
		return matches !== null && Object.keys(matches).length > 0;
	};

export interface ExpiryStorage
{
	readonly get: <T>(key: string) => Promise<T | undefined>;
	readonly put: (key: string, value: unknown) => Promise<void>;
	readonly setAlarm: (scheduledTime: number) => Promise<void>;
}

export const handleUploadExpiryRequest = async (
	request: Request,
	storage: ExpiryStorage,
	now: () => number,
): Promise<Response> =>
{
	const upload = (await request.json()) as PendingUpload;
	await storage.put(recordKey, upload);
	await storage.setAlarm(now() + uploadLifetimeMilliseconds);
	return new Response(
		null,
		{
			status: 204,
		},
	);
};

export class UploadExpiry implements DurableObject
{
	constructor(
		private readonly state: DurableObjectState,
		private readonly environment: Env,
	)
	{
	}

	fetch(request: Request): Promise<Response>
	{
		return handleUploadExpiryRequest(request, this.state.storage, () => Date.now());
	}

	async alarm(): Promise<void>
	{
		const upload = await this.state.storage.get<PendingUpload>(recordKey);
		if (!upload) return;

		const outcome = await expireUpload(
			upload,
			{
				deleteFromImgur: (deletehash) =>
					deleteThroughImgurUploader(this.environment.IMGUR_UPLOADER, deletehash),
				deleteObjects: (keys) => this.environment.IMAGES.delete(keys),
				isReferenced: createSummaryReferenceCheck((url) => fetch(url), this.environment.FIREBASE_DATABASE_URL),
				retireImage: (imageId) => retireImage(this.environment.DB, imageId, Date.now()),
			},
		);
		console.log(
			{
				event: "upload_expiry_finished",
				imageId: upload.imageId,
				outcome,
			},
		);
		await this.state.storage.deleteAll();
	}
}

export const scheduleThroughUploadExpiry = async (
	namespace: DurableObjectNamespace,
	imageId: string,
	imgurDeletehash: string | undefined,
): Promise<void> =>
{
	const stub = namespace.get(namespace.idFromName(imageId));
	const response = await stub.fetch(
		"https://upload-expiry/schedule",
		{
			method: "POST",
			body: JSON.stringify(
				{
					imageId,
					...(imgurDeletehash
						?
							{
								imgurDeletehash,
							}
						: {}),
				},
			),
		},
	);
	if (!response.ok) throw new Error(`upload expiry answered ${response.status}`);
};
