import {storagePrefixes} from "./imageKeys.ts";
import {verifyFirebaseIdToken} from "./firebaseAuth.ts";
import {createGooglePublicKeyProvider} from "./googlePublicKeys.ts";
import {isFallbackImageId, newFallbackImageId} from "./imageIds.ts";
import {createModeratorCheck} from "./moderators.ts";
import {startThroughImagePrefixMigration} from "./prefixMigration.ts";
import {runThroughRecentImageCopier} from "./recentImageCopy.ts";
import {consumeThroughUploadQuota} from "./uploadQuota.ts";
import {scheduleThroughUploadExpiry} from "./uploadExpiry.ts";
import {handleUploadRequest, type UploadDependencies, uploadPathname} from "./uploads.ts";

// An image's address is /i/<id>/<size>. Addresses from when every image was a copy of an Imgur image,
// /legacy-imgur/<id>/<size>.<extension>, are in blueprints, forum posts and search engines, so they work forever.
const imagePathPattern = /^\/i\/([A-Za-z0-9]+)\/(original|thumbnail|large)(?:\.(png|jpe?g|gif))?$/;
const legacyImagePathPattern = /^\/legacy-imgur\/([A-Za-z0-9]+)\/(original|thumbnail|large)\.(png|jpe?g|gif)$/;
const immutableCacheControl = "public, max-age=31536000, immutable";
const fallbackCacheControl = "public, max-age=300";

enum ImageVariant
{
	Large = "large",
	Original = "original",
	Thumbnail = "thumbnail",
}

enum GatewayMetric
{
	Error = "error",
	Fallback = "fallback",
	Hit = "hit",
	Invalid = "invalid",
}

enum GatewaySource
{
	Fallback = "fallback",
	LegacyImgur = "legacy-imgur",
	Unknown = "unknown",
}

enum GatewayDetail
{
	Cache = "cache",
	R2 = "r2",
	R2Error = "r2-error",
	R2Miss = "r2-miss",
	R2Original = "r2-original",
	Rollback = "rollback",
	Validation = "validation",
}

interface ImageRequestPath
{
	// Only an Imgur address needs an extension, and Imgur answers any image extension with the real image.
	extension: string;
	imageId: string;
	variant: ImageVariant;
}

const imgurVariantSuffixes: Record<ImageVariant, string> =
{
	[ImageVariant.Large]: "l",
	[ImageVariant.Original]: "",
	[ImageVariant.Thumbnail]: "b",
};

const parseImageRequestPath = (pathname: string): ImageRequestPath | null =>
{
	const match = imagePathPattern.exec(pathname) ?? legacyImagePathPattern.exec(pathname);
	if (!match) return null;

	return {
		imageId: match[1]!,
		variant: match[2]! as ImageVariant,
		extension: match[3] ?? "png",
	};
};

// Reads one size of an image. Objects stored before the images/ prefix existed are under legacy-imgur/ until the
// one-time copy in prefixMigration.ts has moved them all, so that prefix is tried second.
const readStored = async (
	request: Request,
	environment: Env,
	imageId: string,
	variant: ImageVariant,
): Promise<R2Object | R2ObjectBody | null> =>
{
	for (const prefix of storagePrefixes)
	{
		const key = `${prefix}/${imageId}/${variant}`;
		const object =
			request.method === "HEAD" ? await environment.IMAGES.head(key) : await environment.IMAGES.get(key);
		if (object) return object;
	}
	return null;
};

const bodyOf = (request: Request, object: R2Object | R2ObjectBody): ReadableStream | null =>
	request.method === "HEAD" ? null : (object as R2ObjectBody).body;

const recordMetric = (
	metrics: AnalyticsEngineDataset,
	metric: GatewayMetric,
	variant: ImageVariant | "none",
	source: GatewaySource,
	detail: GatewayDetail,
) =>
{
	metrics.writeDataPoint(
		{
			indexes: ["factorio-prints-image-gateway"],
			blobs: [metric, variant, source, detail],
			doubles: [1],
		},
	);
};

const invalidResponse = (environment: Env, status: number, message: string): Response =>
{
	recordMetric(
		environment.IMAGE_GATEWAY_METRICS,
		GatewayMetric.Invalid,
		"none",
		GatewaySource.Unknown,
		GatewayDetail.Validation,
	);
	return new Response(
		message,
		{
			status,
			headers:
			{
				"cache-control": "no-store",
				"content-type": "text/plain; charset=UTF-8",
			},
		},
	);
};

const fallbackResponse = (environment: Env, path: ImageRequestPath, detail: GatewayDetail): Response =>
{
	recordMetric(
		environment.IMAGE_GATEWAY_METRICS,
		GatewayMetric.Fallback,
		path.variant,
		GatewaySource.LegacyImgur,
		detail,
	);
	const suffix = imgurVariantSuffixes[path.variant];
	const location = `https://i.imgur.com/${path.imageId}${suffix}.${path.extension}`;
	return new Response(
		null,
		{
			status: 307,
			headers:
			{
				"cache-control": fallbackCacheControl,
				location,
			},
		},
	);
};

const hitResponse = (
	environment: Env,
	object: R2Object,
	path: ImageRequestPath,
	body: ReadableStream | null,
	source: GatewaySource,
	detail: GatewayDetail = GatewayDetail.R2,
): Response =>
{
	recordMetric(environment.IMAGE_GATEWAY_METRICS, GatewayMetric.Hit, path.variant, source, detail);
	const headers = new Headers();
	object.writeHttpMetadata(headers);
	headers.set("etag", object.httpEtag);
	headers.set(
		"cache-control",
		detail === GatewayDetail.R2Original
			? fallbackCacheControl
			: (headers.get("cache-control") ?? immutableCacheControl),
	);
	headers.set("x-content-type-options", "nosniff");
	return new Response(
		body,
		{
			headers,
		},
	);
};

const r2ErrorResponse = (
	environment: Env,
	path: ImageRequestPath,
	error: unknown,
	source: GatewaySource = GatewaySource.LegacyImgur,
): Response =>
{
	recordMetric(environment.IMAGE_GATEWAY_METRICS, GatewayMetric.Error, path.variant, source, GatewayDetail.R2Error);
	console.error(
		{
			event: "image_gateway_r2_error",
			imageId: path.imageId,
			variant: path.variant,
			message: error instanceof Error ? error.message : String(error),
		},
	);
	return new Response(
		"Image storage is temporarily unavailable",
		{
			status: 503,
			headers:
			{
				"cache-control": "no-store",
				"content-type": "text/plain; charset=UTF-8",
				"retry-after": "60",
			},
		},
	);
};

// Fallback ids were assigned when Imgur failed, so Imgur has never seen them: they are served from
// R2 whatever the Imgur switches say, a missing resized version falls back to the original, and a
// miss is a 404 rather than a redirect to a guaranteed Imgur miss.
const handleFallbackIdRequest = async (
	request: Request,
	environment: Env,
	path: ImageRequestPath,
): Promise<Response> =>
{
	const candidateVariants =
		path.variant === ImageVariant.Original ? [ImageVariant.Original] : [path.variant, ImageVariant.Original];

	try
	{
		for (const variant of candidateVariants)
		{
			const object = await readStored(request, environment, path.imageId, variant);
			if (object) return hitResponse(environment, object, path, bodyOf(request, object), GatewaySource.Fallback);
		}
		return invalidResponse(environment, 404, "Image not found");
	}
	catch (error)
	{
		return r2ErrorResponse(environment, path, error, GatewaySource.Fallback);
	}
};

const handleImageRequest = async (request: Request, environment: Env): Promise<Response> =>
{
	if (request.method !== "GET" && request.method !== "HEAD")
	{
		const response = invalidResponse(environment, 405, "Method not allowed");
		response.headers.set("allow", "GET, HEAD");
		return response;
	}

	const path = parseImageRequestPath(new URL(request.url).pathname);
	if (!path) return invalidResponse(environment, 404, "Image not found");
	if (isFallbackImageId(path.imageId)) return handleFallbackIdRequest(request, environment, path);
	if (String(environment.LEGACY_R2_READS_ENABLED) !== "true")
	{
		return fallbackResponse(environment, path, GatewayDetail.Rollback);
	}

	try
	{
		const object = await readStored(request, environment, path.imageId, path.variant);
		if (object)
		{
			return hitResponse(environment, object, path, bodyOf(request, object), GatewaySource.LegacyImgur);
		}
		if (path.variant === ImageVariant.Original)
		{
			return fallbackResponse(environment, path, GatewayDetail.R2Miss);
		}

		// An upload's resized versions reach R2 only when the recent image copier next runs, so until
		// then its original stands in, briefly cached, rather than sending the browser to Imgur.
		const original = await readStored(request, environment, path.imageId, ImageVariant.Original);
		if (original?.customMetadata?.origin !== "upload")
		{
			return fallbackResponse(environment, path, GatewayDetail.R2Miss);
		}
		return hitResponse(
			environment,
			original,
			path,
			bodyOf(request, original),
			GatewaySource.LegacyImgur,
			GatewayDetail.R2Original,
		);
	}
	catch (error)
	{
		return r2ErrorResponse(environment, path, error);
	}
};

// A Worker on a Custom Domain runs before Cloudflare's cache, so every request reached R2 even though each image
// carries an immutable cache-control. The colo's Cache API answers repeats without an R2 read: public answers (an
// image, or a briefly cached Imgur redirect) are stored on a miss, and errors and HEAD requests never are.
const isEdgeCacheable = (response: Response): boolean =>
	(response.status === 200 || response.status === 307) &&
	(response.headers.get("cache-control")?.startsWith("public") ?? false);

// A browser may keep an image for a year, but a colo forgets it after a day, so an image deleted from R2 stops being
// served within a day. The Cache API prefers s-maxage to max-age, and a browser ignores s-maxage.
const edgeLifetimeSeconds = 24 * 60 * 60;

const edgeCopy = (response: Response): Response =>
{
	const copy = new Response(response.clone().body, response);
	const cacheControl = copy.headers.get("cache-control") ?? "";
	const maxAge = Number(/max-age=(\d+)/.exec(cacheControl)?.[1] ?? 0);
	if (maxAge > edgeLifetimeSeconds)
		copy.headers.set("cache-control", `${cacheControl}, s-maxage=${edgeLifetimeSeconds}`);
	return copy;
};

const handleCachedImageRequest = async (
	request: Request,
	environment: Env,
	context: ExecutionContext,
): Promise<Response> =>
{
	if (request.method !== "GET") return handleImageRequest(request, environment);

	const cacheKey = new Request(request.url);
	const cached = await caches.default.match(cacheKey);
	if (cached)
	{
		recordMetric(
			environment.IMAGE_GATEWAY_METRICS,
			cached.status === 200 ? GatewayMetric.Hit : GatewayMetric.Fallback,
			parseImageRequestPath(new URL(request.url).pathname)?.variant ?? "none",
			GatewaySource.Unknown,
			GatewayDetail.Cache,
		);
		return cached;
	}

	const response = await handleImageRequest(request, environment);
	if (isEdgeCacheable(response)) context.waitUntil(caches.default.put(cacheKey, edgeCopy(response)));
	return response;
};

let cachedPublicKeyProvider: ((keyId: string) => Promise<CryptoKey | null>) | null = null;

const buildUploadDependencies = (environment: Env): UploadDependencies =>
{
	cachedPublicKeyProvider ??= createGooglePublicKeyProvider(
		{
			fetch: (url) => fetch(url),
			now: () => Math.floor(Date.now() / 1000),
		},
	);
	const publicKey = cachedPublicKeyProvider;

	return {
		consumeUploadQuota: (userId) => consumeThroughUploadQuota(environment.UPLOAD_QUOTA, userId),
		isModerator: createModeratorCheck((url) => fetch(url), environment.FIREBASE_DATABASE_URL),
		newImageId: newFallbackImageId,
		now: () => Date.now(),
		// Cloudflare Images does the resizing; the result is stored in R2, so each size is made once.
		resize: async (bytes, size) =>
		{
			const resized = await environment.IMAGE_RESIZER.input(new Blob([bytes]).stream())
				.transform(size)
				.output(
					{
						format: "image/jpeg",
						quality: 85,
					},
				);
			return {
				bytes: new Uint8Array(await resized.response().arrayBuffer()),
				contentType: resized.contentType(),
			};
		},
		scheduleExpiry: (imageId) => scheduleThroughUploadExpiry(environment.UPLOAD_EXPIRY, imageId, undefined),
		verifyIdToken: (token) =>
			verifyFirebaseIdToken(
				token,
				{
					now: () => Math.floor(Date.now() / 1000),
					projectId: environment.FIREBASE_PROJECT_ID,
					publicKey,
				},
			),
	};
};

const handleRequest = async (request: Request, environment: Env, context: ExecutionContext): Promise<Response> =>
{
	if (new URL(request.url).pathname === uploadPathname)
	{
		return handleUploadRequest(request, environment, buildUploadDependencies(environment));
	}
	return handleCachedImageRequest(request, environment, context);
};

export default
{
	fetch: handleRequest,
	scheduled: async (_controller, environment, context) =>
	{
		context.waitUntil(runThroughRecentImageCopier(environment.RECENT_IMAGE_COPIER));
		context.waitUntil(startThroughImagePrefixMigration(environment.IMAGE_PREFIX_MIGRATION));
	},
} satisfies ExportedHandler<Env>;

export {ImgurUploader} from "./imgurUploader.ts";
export {ImagePrefixMigration} from "./prefixMigration.ts";
export {RecentImageCopier} from "./recentImageCopy.ts";
export {UploadExpiry} from "./uploadExpiry.ts";
export {UploadQuota} from "./uploadQuota.ts";
