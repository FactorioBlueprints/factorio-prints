import type {IdTokenVerification} from "./firebaseAuth.ts";
import {imageKey} from "./imageKeys.ts";
import type {ImageRecord} from "./imageRecords.ts";
import {ImageRejection, inspectImageBytes, maximumImageBytes} from "./imageValidation.ts";

// Takes an image from a signed-in user and stores it in R2 under an id of our own, where the gateway serves it,
// along with the two smaller sizes the site shows, and records who uploaded it in D1. Imgur is not involved: it is
// blocked in the UK.

export const uploadPathname = "/uploads";

const immutableCacheControl = "public, max-age=31536000, immutable";
const bearerPrefix = "Bearer ";

enum UploadOutcome
{
	Accepted = "accepted",
	Error = "error",
	Forbidden = "forbidden",
	Rejected = "rejected",
	Unauthorized = "unauthorized",
}

export interface UploadDependencies
{
	readonly consumeUploadQuota: (userId: string) => Promise<boolean>;
	readonly isModerator: (userId: string) => Promise<boolean>;
	readonly newImageId: () => string;
	readonly now: () => number;
	readonly recordImage: (image: ImageRecord) => Promise<void>;
	readonly resize: (bytes: Uint8Array, size: ResizedSize) => Promise<ResizedImage>;
	readonly scheduleExpiry: (imageId: string) => Promise<void>;
	readonly verifyIdToken: (token: string) => Promise<IdTokenVerification>;
}

export interface ResizedSize
{
	readonly fit: "cover" | "scale-down";
	readonly height: number;
	readonly width: number;
}

export interface ResizedImage
{
	readonly bytes: Uint8Array;
	readonly contentType: string;
}

// The sizes Imgur made for every image, which the site's layout expects: a 160-pixel square crop for lists and an
// image no larger than 640 pixels on either side for a blueprint's page.
const resizedSizes: Record<"thumbnail" | "large", ResizedSize> =
{
	thumbnail:
	{
		fit: "cover",
		height: 160,
		width: 160,
	},
	large:
	{
		fit: "scale-down",
		height: 640,
		width: 640,
	},
};

const rejectionStatuses: Record<ImageRejection, number> =
{
	[ImageRejection.DimensionsTooLarge]: 422,
	[ImageRejection.Empty]: 400,
	[ImageRejection.Malformed]: 422,
	[ImageRejection.TooLarge]: 413,
	[ImageRejection.UnsupportedFormat]: 415,
};

const recordUpload = (
	environment: Env,
	outcome: UploadOutcome,
	detail: string,
	format: string,
	ownerId: string,
	byteLength: number,
) =>
{
	environment.IMAGE_GATEWAY_METRICS.writeDataPoint(
		{
			indexes: ["factorio-prints-image-upload"],
			blobs: [outcome, detail, format, ownerId],
			doubles: [byteLength],
		},
	);
};

const allowedOrigins = (environment: Env): string[] =>
	String(environment.UPLOAD_ALLOWED_ORIGINS ?? "")
		.split(",")
		.map((origin) => origin.trim())
		.filter(Boolean);

const corsHeaders = (origin: string | null): Record<string, string> =>
	origin
		?
			{
				"access-control-allow-origin": origin,
				vary: "origin",
			}
		: {};

const textResponse = (
	status: number,
	message: string,
	origin: string | null,
	headers: Record<string, string> = {},
): Response =>
	new Response(
		message,
		{
			status,
			headers:
			{
				"cache-control": "no-store",
				"content-type": "text/plain; charset=UTF-8",
				...corsHeaders(origin),
				...headers,
			},
		},
	);

const toHex = (buffer: ArrayBuffer): string =>
	[...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const readBearerToken = (request: Request): string | null =>
{
	const header = request.headers.get("authorization");
	if (!header?.startsWith(bearerPrefix)) return null;

	const token = header.slice(bearerPrefix.length).trim();
	return token === "" ? null : token;
};

export const handleUploadRequest = async (
	request: Request,
	environment: Env,
	dependencies: UploadDependencies,
): Promise<Response> =>
{
	// Browsers send Origin; a request without one is not from a web page, and still needs a token.
	const requestOrigin = request.headers.get("origin");
	const origin = requestOrigin && allowedOrigins(environment).includes(requestOrigin) ? requestOrigin : null;
	if (requestOrigin && !origin)
	{
		recordUpload(environment, UploadOutcome.Forbidden, "origin", "none", "none", 0);
		return textResponse(403, "Origin not allowed", null);
	}

	if (request.method === "OPTIONS")
	{
		return new Response(
			null,
			{
				status: 204,
				headers:
				{
					...corsHeaders(origin),
					"access-control-allow-headers": "authorization, content-type",
					"access-control-allow-methods": "POST",
					"access-control-max-age": "86400",
				},
			},
		);
	}
	if (request.method !== "POST")
	{
		return textResponse(
			405,
			"Method not allowed",
			origin,
			{
				allow: "POST, OPTIONS",
			},
		);
	}

	const token = readBearerToken(request);
	if (!token)
	{
		recordUpload(environment, UploadOutcome.Unauthorized, "missing-token", "none", "none", 0);
		return textResponse(401, "Authentication required", origin);
	}
	const verification = await dependencies.verifyIdToken(token);
	if (!verification.ok)
	{
		recordUpload(environment, UploadOutcome.Unauthorized, verification.reason, "none", "none", 0);
		return textResponse(401, "Authentication required", origin);
	}
	const ownerId = verification.identity.userId;

	const declaredLength = Number(request.headers.get("content-length"));
	if (!request.headers.has("content-length") || !Number.isInteger(declaredLength))
	{
		recordUpload(environment, UploadOutcome.Rejected, "missing-length", "none", ownerId, 0);
		return textResponse(411, "Content-Length is required", origin);
	}
	if (declaredLength > maximumImageBytes)
	{
		recordUpload(environment, UploadOutcome.Rejected, "declared-too-large", "none", ownerId, declaredLength);
		return textResponse(413, "Image is larger than the upload limit", origin);
	}

	const bytes = new Uint8Array(await request.arrayBuffer());
	const inspection = inspectImageBytes(bytes);
	if (!inspection.ok)
	{
		recordUpload(environment, UploadOutcome.Rejected, inspection.reason, "none", ownerId, bytes.length);
		return textResponse(rejectionStatuses[inspection.reason], "Image was rejected", origin);
	}

	let withinQuota: boolean;
	try
	{
		// Moderators have no hourly limit; looking them up only past the limit keeps everyone else off Firebase.
		withinQuota = (await dependencies.consumeUploadQuota(ownerId)) || (await dependencies.isModerator(ownerId));
	}
	catch (error)
	{
		console.error(
			{
				event: "image_upload_quota_error",
				ownerId,
				message: String(error),
			},
		);
		return textResponse(
			503,
			"Upload limits are temporarily unavailable",
			origin,
			{
				"retry-after": "60",
			},
		);
	}
	if (!withinQuota)
	{
		recordUpload(environment, UploadOutcome.Rejected, "hourly-limit", inspection.format, ownerId, bytes.length);
		return textResponse(
			429,
			"Hourly upload limit reached",
			origin,
			{
				"retry-after": "600",
			},
		);
	}

	const imageId = dependencies.newImageId();
	const sha256 = toHex(await crypto.subtle.digest("SHA-256", bytes));
	try
	{
		await environment.IMAGES.put(
			imageKey(imageId, "original"),
			bytes,
			{
				httpMetadata:
				{
					cacheControl: immutableCacheControl,
					contentType: inspection.contentType,
				},
				sha256,
			},
		);
	}
	catch (error)
	{
		recordUpload(environment, UploadOutcome.Error, "r2-error", inspection.format, ownerId, bytes.length);
		console.error(
			{
				event: "image_upload_r2_error",
				ownerId,
				message: error instanceof Error ? error.message : String(error),
			},
		);
		return textResponse(
			503,
			"Image storage is temporarily unavailable",
			origin,
			{
				"retry-after": "60",
			},
		);
	}

	// Without its row nobody owns the image, so an upload that cannot be recorded is not kept.
	try
	{
		await dependencies.recordImage(
			{
				id: imageId,
				uploadedById: ownerId,
				contentType: inspection.contentType,
				byteSize: bytes.length,
				sha256,
				width: inspection.width,
				height: inspection.height,
				imgurDeleteHash: null,
				recordedAt: dependencies.now(),
			},
		);
	}
	catch (error)
	{
		recordUpload(environment, UploadOutcome.Error, "d1-error", inspection.format, ownerId, bytes.length);
		console.error(
			{
				event: "image_upload_d1_error",
				ownerId,
				message: error instanceof Error ? error.message : String(error),
			},
		);
		await environment.IMAGES.delete(imageKey(imageId, "original")).catch(() => undefined);
		return textResponse(
			503,
			"Image storage is temporarily unavailable",
			origin,
			{
				"retry-after": "60",
			},
		);
	}

	// A size that cannot be made or stored does not fail the upload: the gateway serves the original in its place.
	const missingSizes: string[] = [];
	for (const name of ["thumbnail", "large"] as const)
	{
		try
		{
			const resized = await dependencies.resize(bytes, resizedSizes[name]);
			await environment.IMAGES.put(
				imageKey(imageId, name),
				resized.bytes,
				{
					httpMetadata:
					{
						cacheControl: immutableCacheControl,
						contentType: resized.contentType,
					},
				},
			);
		}
		catch (error)
		{
			missingSizes.push(name);
			console.error(
				{
					event: "image_upload_resize_error",
					imageId,
					size: name,
					message: error instanceof Error ? error.message : String(error),
				},
			);
		}
	}
	const detail = missingSizes.length === 0 ? "r2" : `r2:no-${missingSizes.join("-")}`;

	// An upload no blueprint uses within an hour is deleted. If scheduling fails the upload is merely
	// never cleaned up, so that does not fail the upload.
	await dependencies.scheduleExpiry(imageId).catch((error: unknown) =>
	{
		console.error(
			{
				event: "image_upload_expiry_error",
				imageId,
				message: String(error),
			},
		);
	});

	recordUpload(environment, UploadOutcome.Accepted, detail, inspection.format, ownerId, bytes.length);
	return new Response(
		JSON.stringify(
			{
				id: imageId,
				type: inspection.contentType,
			},
		),
		{
			status: 201,
			headers:
			{
				"cache-control": "no-store",
				"content-type": "application/json; charset=UTF-8",
				...corsHeaders(origin),
			},
		},
	);
};
