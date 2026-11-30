import {describe, expect, it, vi} from "vite-plus/test";
import type {ImageRecord} from "./imageRecords.ts";
import {IdTokenRejection, type IdTokenVerification} from "./firebaseAuth.ts";
import {maximumImageBytes, maximumImageDimension} from "./imageValidation.ts";
import {handleUploadRequest, type ResizedSize, type UploadDependencies} from "./uploads.ts";

const ownerId = "firebase-user-id";
const uploadedAt = 1_800_000_000_000;
const imageId = "Fallback0123456789Ab";
const siteOrigin = "https://factorioprints.com";

const pngBytes = (width = 320, height = 240): Uint8Array =>
{
	const bytes = new Uint8Array(24);
	bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
	const view = new DataView(bytes.buffer);
	view.setUint32(8, 13);
	bytes.set(new TextEncoder().encode("IHDR"), 12);
	view.setUint32(16, width);
	view.setUint32(20, height);
	return bytes;
};

const createEnvironment = (put = vi.fn().mockResolvedValue({})) =>
{
	const writeDataPoint = vi.fn();
	const deleteObject = vi.fn().mockResolvedValue(undefined);
	const environment =
	{
		IMAGES:
		{
			delete: deleteObject,
			put,
		},
		IMAGE_GATEWAY_METRICS:
		{
			writeDataPoint,
		},
		UPLOAD_ALLOWED_ORIGINS: `${siteOrigin}, https://www.factorioprints.com`,
	} as unknown as Env;
	return {
		deleteObject,
		environment,
		put,
		writeDataPoint,
	};
};

const accepted: IdTokenVerification =
{
	ok: true,
	identity:
	{
		userId: ownerId,
	},
};
interface DependencyOptions
{
	readonly recordFails?: boolean;
	readonly resizeFails?: boolean;
	readonly moderator?: boolean | Error;
	readonly quotaAllows?: boolean;
	readonly verification?: IdTokenVerification;
}

const createDependencies = (options: DependencyOptions = {}) =>
{
	return {
		consumeUploadQuota: vi.fn(async () => options.quotaAllows ?? true),
		isModerator: vi.fn(async () =>
		{
			if (options.moderator instanceof Error) throw options.moderator;
			return options.moderator ?? false;
		}),
		newImageId: () => imageId,
		now: () => uploadedAt,
		recordImage: vi.fn(async (_image: ImageRecord) =>
		{
			if (options.recordFails) throw new Error("D1 down");
		}),
		resize: vi.fn(async (_bytes: Uint8Array, size: ResizedSize) =>
		{
			if (options.resizeFails) throw new Error("Images unavailable");
			return {
				bytes: new TextEncoder().encode(`${size.fit} ${size.width}x${size.height}`),
				contentType: "image/jpeg",
			};
		}),
		scheduleExpiry: vi.fn(async () => {}),
		verifyIdToken: vi.fn(async () => options.verification ?? accepted),
	} satisfies UploadDependencies;
};

interface RequestOptions
{
	readonly authorization?: string | null;
	readonly body?: Uint8Array;
	readonly contentLength?: string | null;
	readonly method?: string;
	readonly origin?: string | null;
}

const createRequest = (options: RequestOptions = {}): Request =>
{
	const body = options.body ?? pngBytes();
	const headers = new Headers();
	const authorization = options.authorization === undefined ? "Bearer token" : options.authorization;
	if (authorization !== null) headers.set("authorization", authorization);
	const contentLength = options.contentLength === undefined ? String(body.length) : options.contentLength;
	if (contentLength !== null) headers.set("content-length", contentLength);
	const origin = options.origin === undefined ? siteOrigin : options.origin;
	if (origin !== null) headers.set("origin", origin);

	const method = options.method ?? "POST";
	return new Request(
		"https://images.factorioprints.com/uploads",
		{
			method,
			headers,
			...(method === "POST"
				?
					{
						body,
					}
				: {}),
		},
	);
};

describe("upload CORS", () =>
{
	it("answers a preflight from the site", async () =>
	{
		const {environment} = createEnvironment();

		const response = await handleUploadRequest(
			createRequest(
				{
					method: "OPTIONS",
				},
			),
			environment,
			createDependencies(),
		);

		expect(response.status).toBe(204);
		expect(response.headers.get("access-control-allow-origin")).toBe(siteOrigin);
		expect(response.headers.get("access-control-allow-methods")).toBe("POST");
		expect(response.headers.get("access-control-allow-headers")).toBe("authorization, content-type");
		expect(response.headers.get("vary")).toBe("origin");
	});

	it("refuses a preflight or upload from any other origin", async () =>
	{
		const {environment, put} = createEnvironment();
		const dependencies = createDependencies();

		const preflight = await handleUploadRequest(
			createRequest(
				{
					method: "OPTIONS",
					origin: "https://example.com",
				},
			),
			environment,
			dependencies,
		);
		const upload = await handleUploadRequest(
			createRequest(
				{
					origin: "https://example.com",
				},
			),
			environment,
			dependencies,
		);

		expect(preflight.status).toBe(403);
		expect(preflight.headers.has("access-control-allow-origin")).toBe(false);
		expect(upload.status).toBe(403);
		expect(put).not.toHaveBeenCalled();
		expect(dependencies.verifyIdToken).not.toHaveBeenCalled();
	});

	it("marks every answer to the site as readable by it", async () =>
	{
		const {environment} = createEnvironment();

		const response = await handleUploadRequest(
			createRequest(
				{
					authorization: null,
				},
			),
			environment,
			createDependencies(),
		);

		expect(response.status).toBe(401);
		expect(response.headers.get("access-control-allow-origin")).toBe(siteOrigin);
	});
});

describe("upload validation", () =>
{
	it("allows only POST besides the preflight", async () =>
	{
		const {environment} = createEnvironment();

		const response = await handleUploadRequest(
			createRequest(
				{
					method: "GET",
				},
			),
			environment,
			createDependencies(),
		);

		expect(response.status).toBe(405);
		expect(response.headers.get("allow")).toBe("POST, OPTIONS");
	});

	it("requires a verified Firebase ID token", async () =>
	{
		const {environment} = createEnvironment();
		const dependencies = createDependencies(
			{
				verification:
				{
					ok: false,
					reason: IdTokenRejection.Expired,
				},
			},
		);

		const missing = await handleUploadRequest(
			createRequest(
				{
					authorization: null,
				},
			),
			environment,
			dependencies,
		);
		const rejected = await handleUploadRequest(createRequest(), environment, dependencies);

		expect(missing.status).toBe(401);
		expect(rejected.status).toBe(401);
		expect(dependencies.resize).not.toHaveBeenCalled();
	});

	it("requires a Content-Length within the limit before reading the body", async () =>
	{
		const {environment} = createEnvironment();
		const dependencies = createDependencies();

		const missing = await handleUploadRequest(
			createRequest(
				{
					contentLength: null,
				},
			),
			environment,
			dependencies,
		);
		const tooLarge = await handleUploadRequest(
			createRequest(
				{
					contentLength: String(maximumImageBytes + 1),
				},
			),
			environment,
			dependencies,
		);

		expect(missing.status).toBe(411);
		expect(tooLarge.status).toBe(413);
	});

	it("rejects bytes that are not an acceptable image", async () =>
	{
		const {environment} = createEnvironment();
		const dependencies = createDependencies();

		const notImage = await handleUploadRequest(
			createRequest(
				{
					body: new TextEncoder().encode("not an image at all"),
				},
			),
			environment,
			dependencies,
		);
		const tooWide = await handleUploadRequest(
			createRequest(
				{
					body: pngBytes(maximumImageDimension + 1, 10),
				},
			),
			environment,
			dependencies,
		);

		expect(notImage.status).toBe(415);
		expect(tooWide.status).toBe(422);
		expect(dependencies.resize).not.toHaveBeenCalled();
	});
});

describe("upload hourly limit", () =>
{
	it("answers 429 once the user reaches the hourly limit, before storing anything", async () =>
	{
		const {environment, put} = createEnvironment();
		const dependencies = createDependencies(
			{
				quotaAllows: false,
			},
		);

		const response = await handleUploadRequest(createRequest(), environment, dependencies);

		expect(response.status).toBe(429);
		expect(dependencies.consumeUploadQuota).toHaveBeenCalledWith(ownerId);
		expect(dependencies.resize).not.toHaveBeenCalled();
		expect(put).not.toHaveBeenCalled();
	});

	it("lets a moderator upload past the hourly limit", async () =>
	{
		const {environment} = createEnvironment();
		const dependencies = createDependencies(
			{
				quotaAllows: false,
				moderator: true,
			},
		);

		const response = await handleUploadRequest(createRequest(), environment, dependencies);

		expect(response.status).toBe(201);
		expect(dependencies.isModerator).toHaveBeenCalledWith(ownerId);
		expect(dependencies.resize).toHaveBeenCalled();
	});

	it("does not look up moderators while the user is within the limit", async () =>
	{
		const {environment} = createEnvironment();
		const dependencies = createDependencies(
			{
				moderator: true,
			},
		);

		await handleUploadRequest(createRequest(), environment, dependencies);

		expect(dependencies.isModerator).not.toHaveBeenCalled();
	});

	it("answers a readable 503 when moderators cannot be checked past the limit", async () =>
	{
		const {environment} = createEnvironment();
		const dependencies = createDependencies(
			{
				quotaAllows: false,
				moderator: new Error("Firebase returned 503"),
			},
		);

		const response = await handleUploadRequest(createRequest(), environment, dependencies);

		expect(response.status).toBe(503);
		expect(dependencies.resize).not.toHaveBeenCalled();
	});

	it("answers a readable 503 when the quota cannot be checked", async () =>
	{
		const {environment} = createEnvironment();
		const dependencies = createDependencies();
		dependencies.consumeUploadQuota.mockRejectedValue(new Error("Durable Object reset"));

		const response = await handleUploadRequest(createRequest(), environment, dependencies);

		expect(response.status).toBe(503);
		expect(response.headers.get("access-control-allow-origin")).toBe(siteOrigin);
		expect(dependencies.resize).not.toHaveBeenCalled();
	});

	it("does not count an upload that fails validation", async () =>
	{
		const {environment} = createEnvironment();
		const dependencies = createDependencies();

		await handleUploadRequest(
			createRequest(
				{
					body: new TextEncoder().encode("not an image at all"),
				},
			),
			environment,
			dependencies,
		);

		expect(dependencies.consumeUploadQuota).not.toHaveBeenCalled();
	});
});

describe("upload storage", () =>
{
	it("stores the image and its two smaller sizes in R2 under an id of our own", async () =>
	{
		const {environment, put, writeDataPoint} = createEnvironment();
		const dependencies = createDependencies();
		const bytes = pngBytes();

		const response = await handleUploadRequest(
			createRequest(
				{
					body: bytes,
				},
			),
			environment,
			dependencies,
		);

		expect(response.status).toBe(201);
		expect(await response.json()).toStrictEqual(
			{
				id: imageId,
				type: "image/png",
			},
		);
		const resizedMetadata =
		{
			httpMetadata:
			{
				cacheControl: "public, max-age=31536000, immutable",
				contentType: "image/jpeg",
			},
		};
		expect(put.mock.calls).toStrictEqual([
			[
				`images/${imageId}/original`,
				bytes,
				{
					httpMetadata:
					{
						cacheControl: "public, max-age=31536000, immutable",
						contentType: "image/png",
					},
					sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
				},
			],
			[`images/${imageId}/thumbnail`, new TextEncoder().encode("cover 160x160"), resizedMetadata],
			[`images/${imageId}/large`, new TextEncoder().encode("scale-down 640x640"), resizedMetadata],
		]);
		expect(dependencies.recordImage.mock.calls).toStrictEqual([
			[
				{
					id: imageId,
					uploadedById: ownerId,
					contentType: "image/png",
					byteSize: bytes.length,
					sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
					width: 320,
					height: 240,
					imgurDeleteHash: null,
					recordedAt: uploadedAt,
				},
			],
		]);
		expect(dependencies.scheduleExpiry.mock.calls).toStrictEqual([[imageId]]);
		expect(writeDataPoint.mock.calls).toStrictEqual([
			[
				{
					blobs: ["accepted", "r2", "png", ownerId],
					doubles: [bytes.length],
					indexes: ["factorio-prints-image-upload"],
				},
			],
		]);
	});

	it("accepts the upload with only the original when the smaller sizes cannot be made", async () =>
	{
		const {environment, put, writeDataPoint} = createEnvironment();
		const dependencies = createDependencies(
			{
				resizeFails: true,
			},
		);

		const response = await handleUploadRequest(createRequest(), environment, dependencies);

		expect(response.status).toBe(201);
		expect(put.mock.calls.map(([key]) => key)).toStrictEqual([`images/${imageId}/original`]);
		expect(writeDataPoint.mock.calls.map(([point]) => point.blobs)).toStrictEqual([
			["accepted", "r2:no-thumbnail-large", "png", ownerId],
		]);
	});

	it("answers 503 and makes no smaller sizes when R2 cannot store the original", async () =>
	{
		const {environment} = createEnvironment(vi.fn().mockRejectedValue(new Error("R2 down")));
		const dependencies = createDependencies();

		const response = await handleUploadRequest(createRequest(), environment, dependencies);

		expect(response.status).toBe(503);
		expect(dependencies.recordImage).not.toHaveBeenCalled();
		expect(dependencies.resize).not.toHaveBeenCalled();
		expect(dependencies.scheduleExpiry).not.toHaveBeenCalled();
	});

	it("answers 503 and removes the original when the image cannot be recorded", async () =>
	{
		const {deleteObject, environment, writeDataPoint} = createEnvironment();
		const dependencies = createDependencies(
			{
				recordFails: true,
			},
		);

		const response = await handleUploadRequest(createRequest(), environment, dependencies);

		expect(response.status).toBe(503);
		expect(deleteObject.mock.calls).toStrictEqual([[`images/${imageId}/original`]]);
		expect(dependencies.resize).not.toHaveBeenCalled();
		expect(dependencies.scheduleExpiry).not.toHaveBeenCalled();
		expect(writeDataPoint.mock.calls.map(([point]) => point.blobs)).toStrictEqual([
			["error", "d1-error", "png", ownerId],
		]);
	});
});
