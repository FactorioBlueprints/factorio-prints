import {describe, it, expect, vi, beforeEach, afterEach} from "vite-plus/test";
import
{
	fetchPaginatedSummaries,
	getBlueprintCdnUrl,
	fetchBlueprintFromCdn,
	getCdnWatermarkUrl,
	fetchCdnWatermark,
	fetchBlueprint,
	clearWatermarkCache,
	reconcileFavoritesCount,
} from "./firebase";
import {endAt, get} from "firebase/database";
import {getFunctions, httpsCallable} from "firebase/functions";
import type {EnrichedBlueprintSummary, RawBlueprint} from "../schemas";

vi.mock("firebase/database", () => (
{
	ref: vi.fn(),
	get: vi.fn(),
	getDatabase: vi.fn(),
	query: vi.fn(),
	orderByChild: vi.fn(),
	limitToLast: vi.fn(),
	endAt: vi.fn(),
}));

vi.mock("firebase/functions", () => (
{
	getFunctions: vi.fn(),
	httpsCallable: vi.fn(),
}));

vi.mock("../base", () => (
{
	app: {},
}));

describe("firebase API", () =>
{
	describe("reconcileFavoritesCount", () =>
	{
		it("uses the authenticated Cloud Function result", async () =>
		{
			const expectedResult =
			{
				blueprintId: "blueprint-100",
				actualCount: 3,
				previousBlueprintCount: 2,
				previousSummaryCount: 1,
				hasDiscrepancy: true,
				reconciled: true,
			};
			const callable = vi.fn().mockResolvedValue(
				{
					data: expectedResult,
				},
			);
			const functions = {} as ReturnType<typeof getFunctions>;
			vi.mocked(getFunctions).mockReturnValue(functions);
			vi.mocked(httpsCallable).mockReturnValue(callable as unknown as ReturnType<typeof httpsCallable>);

			const result = await reconcileFavoritesCount("blueprint-100");

			expect(getFunctions).toHaveBeenCalledWith({});
			expect(httpsCallable).toHaveBeenCalledWith(functions, "reconcileFavoriteCount");
			expect(callable).toHaveBeenCalledWith(
				{
					blueprintId: "blueprint-100",
				},
			);
			expect(result).toStrictEqual(expectedResult);
		});
	});

	describe("getBlueprintCdnUrl", () =>
	{
		it("should lower-case the prefix and keep the full mixed-case key", () =>
		{
			const blueprintKey = "-KnQ865j-qQ21WoUPbd3";
			const expectedUrl = "https://factorio-blueprint-firebase-cdn.pages.dev/-kn/-KnQ865j-qQ21WoUPbd3.json";

			const result = getBlueprintCdnUrl(blueprintKey);

			expect(result).toBe(expectedUrl);
		});

		it("should handle short keys correctly", () =>
		{
			const blueprintKey = "abc";
			const expectedUrl = "https://factorio-blueprint-firebase-cdn.pages.dev/abc/abc.json";

			const result = getBlueprintCdnUrl(blueprintKey);

			expect(result).toBe(expectedUrl);
		});

		it("should handle keys with special characters", () =>
		{
			const blueprintKey = "-_$defghijklmnop";
			const expectedUrl = "https://factorio-blueprint-firebase-cdn.pages.dev/-_$/-_$defghijklmnop.json";

			const result = getBlueprintCdnUrl(blueprintKey);

			expect(result).toBe(expectedUrl);
		});
	});

	describe("fetchBlueprintFromCdn", () =>
	{
		beforeEach(() =>
		{
			globalThis.fetch = vi.fn();
		});

		afterEach(() =>
		{
			vi.restoreAllMocks();
		});

		it("should fetch blueprint data from CDN successfully", async () =>
		{
			const mockBlueprintSummary: EnrichedBlueprintSummary =
			{
				key: "-KnQ865j-qQ21WoUPbd3",
				title: "Test Blueprint",
				lastUpdatedDate: 1607936203137,
				imgurId: "test123",
				imgurType: "image/png",
				numberOfFavorites: 0,
				thumbnail: null,
			};

			const mockBlueprintData: Partial<RawBlueprint> =
			{
				title: "Test Blueprint",
				lastUpdatedDate: 1607936203137,
				createdDate: 1607936203137,
				blueprintString: "some-blueprint-string",
				descriptionMarkdown: "Test description",
				author:
				{
					userId: "test-user-id",
					displayName: "Test User",
				},
				image:
				{
					id: "test123",
					type: "image/png",
				},
			};

			vi.mocked(globalThis.fetch).mockResolvedValueOnce(
				{
					ok: true,
					json: async () => mockBlueprintData,
				} as unknown as Response,
			);

			const result = await fetchBlueprintFromCdn(mockBlueprintSummary);

			const expectedBlueprintData: RawBlueprint =
			{
				title: "Test Blueprint",
				lastUpdatedDate: 1607936203137,
				createdDate: 1607936203137,
				blueprintString: "some-blueprint-string",
				descriptionMarkdown: "Test description",
				author:
				{
					userId: "test-user-id",
					displayName: "Test User",
				},
				image:
				{
					id: "test123",
					type: "image/png",
				},
				numberOfFavorites: 0,
				tags: [],
				favorites: {},
			};

			expect(globalThis.fetch).toHaveBeenCalledWith(
				"https://factorio-blueprint-firebase-cdn.pages.dev/-kn/-KnQ865j-qQ21WoUPbd3.json",
			);
			expect(result).toEqual(expectedBlueprintData);
		});

		it("should return null when blueprint summary has no key", async () =>
		{
			const mockBlueprintSummary: Partial<EnrichedBlueprintSummary> =
			{
				title: "Test Blueprint",
				lastUpdatedDate: 1607936203137,
			};

			const result = await fetchBlueprintFromCdn(mockBlueprintSummary as any);

			expect(result).toBeNull();
			expect(globalThis.fetch).not.toHaveBeenCalled();
		});

		it("should return null when the CDN returns 404 (without logging)", async () =>
		{
			const mockBlueprintSummary: EnrichedBlueprintSummary =
			{
				key: "-KnQ865j-qQ21WoUPbd3",
				title: "Test Blueprint",
				lastUpdatedDate: 1607936203137,
				imgurId: "test123",
				imgurType: "image/png",
				numberOfFavorites: 0,
				thumbnail: null,
			};

			vi.mocked(globalThis.fetch).mockResolvedValue(
				{
					ok: false,
					status: 404,
					statusText: "Not Found",
				} as unknown as Response,
			);

			const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

			const result = await fetchBlueprintFromCdn(mockBlueprintSummary);

			expect(result).toBeNull();
			expect(vi.mocked(globalThis.fetch).mock.calls).toStrictEqual([
				["https://factorio-blueprint-firebase-cdn.pages.dev/-kn/-KnQ865j-qQ21WoUPbd3.json"],
			]);
			expect(consoleWarnSpy).not.toHaveBeenCalled();

			consoleWarnSpy.mockRestore();
		});

		it("should return null for non-404 CDN fetch errors", async () =>
		{
			const mockBlueprintSummary: EnrichedBlueprintSummary =
			{
				key: "-KnQ865j-qQ21WoUPbd3",
				title: "Test Blueprint",
				lastUpdatedDate: 1607936203137,
				imgurId: "test123",
				imgurType: "image/png",
				numberOfFavorites: 0,
				thumbnail: null,
			};

			vi.mocked(globalThis.fetch).mockResolvedValueOnce(
				{
					ok: false,
					status: 500,
					statusText: "Internal Server Error",
				} as unknown as Response,
			);

			const result = await fetchBlueprintFromCdn(mockBlueprintSummary);

			expect(result).toBeNull();
			expect(vi.mocked(globalThis.fetch).mock.calls).toStrictEqual([
				["https://factorio-blueprint-firebase-cdn.pages.dev/-kn/-KnQ865j-qQ21WoUPbd3.json"],
			]);
		});

		it("should return null when network error occurs", async () =>
		{
			const mockBlueprintSummary: EnrichedBlueprintSummary =
			{
				key: "-KnQ865j-qQ21WoUPbd3",
				title: "Test Blueprint",
				lastUpdatedDate: 1607936203137,
				imgurId: "test123",
				imgurType: "image/png",
				numberOfFavorites: 0,
				thumbnail: null,
			};

			vi.mocked(globalThis.fetch).mockRejectedValueOnce(new Error("Network error"));

			const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

			const result = await fetchBlueprintFromCdn(mockBlueprintSummary);

			expect(result).toBeNull();
			expect(vi.mocked(globalThis.fetch).mock.calls).toStrictEqual([
				["https://factorio-blueprint-firebase-cdn.pages.dev/-kn/-KnQ865j-qQ21WoUPbd3.json"],
			]);
			// Network errors (status 0) should not be logged
			expect(consoleWarnSpy).not.toHaveBeenCalled();

			consoleWarnSpy.mockRestore();
		});

		it("should return null when JSON parsing fails", async () =>
		{
			const mockBlueprintSummary: EnrichedBlueprintSummary =
			{
				key: "-KnQ865j-qQ21WoUPbd3",
				title: "Test Blueprint",
				lastUpdatedDate: 1607936203137,
				imgurId: "test123",
				imgurType: "image/png",
				numberOfFavorites: 0,
				thumbnail: null,
			};

			vi.mocked(globalThis.fetch).mockResolvedValueOnce(
				{
					ok: true,
					json: async () =>
					{
						throw new Error("Invalid JSON");
					},
				} as unknown as Response,
			);

			const result = await fetchBlueprintFromCdn(mockBlueprintSummary);

			expect(result).toBeNull();
		});
	});

	describe("getCdnWatermarkUrl", () =>
	{
		it("should return the correct watermark URL", () =>
		{
			const expectedUrl = "https://factorio-blueprint-firebase-cdn.pages.dev/firebase_cdn_watermark.txt";
			expect(getCdnWatermarkUrl()).toBe(expectedUrl);
		});
	});

	describe("fetchCdnWatermark", () =>
	{
		beforeEach(() =>
		{
			globalThis.fetch = vi.fn();
			clearWatermarkCache();
		});

		afterEach(() =>
		{
			vi.restoreAllMocks();
			clearWatermarkCache();
		});

		it("should fetch and parse watermark date successfully", async () =>
		{
			const mockDate = "2025-05-25T04:18:36Z";
			vi.mocked(globalThis.fetch).mockResolvedValueOnce(
				{
					ok: true,
					text: async () => mockDate,
				} as unknown as Response,
			);

			const result = await fetchCdnWatermark();

			expect(globalThis.fetch).toHaveBeenCalledWith(
				"https://factorio-blueprint-firebase-cdn.pages.dev/firebase_cdn_watermark.txt",
			);
			expect(result).toBeInstanceOf(Date);
			expect(result?.toISOString()).toBe("2025-05-25T04:18:36.000Z");
		});

		it("should handle network errors gracefully", async () =>
		{
			vi.mocked(globalThis.fetch).mockRejectedValueOnce(new Error("Network error"));

			const result = await fetchCdnWatermark();

			expect(result).toBeNull();
		});

		it("should handle non-ok responses", async () =>
		{
			vi.mocked(globalThis.fetch).mockResolvedValueOnce(
				{
					ok: false,
					status: 404,
					statusText: "Not Found",
				} as unknown as Response,
			);

			const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

			const result = await fetchCdnWatermark();

			expect(result).toBeNull();
			expect(consoleWarnSpy).toHaveBeenCalledWith("CDN watermark fetch failed: 404 Not Found");

			consoleWarnSpy.mockRestore();
		});

		it("should handle invalid date formats", async () =>
		{
			vi.mocked(globalThis.fetch).mockResolvedValueOnce(
				{
					ok: true,
					text: async () => "not-a-valid-date",
				} as unknown as Response,
			);

			const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

			const result = await fetchCdnWatermark();

			expect(result).toBeNull();
			expect(consoleWarnSpy).toHaveBeenCalledWith("Invalid watermark date format:", "not-a-valid-date");

			consoleWarnSpy.mockRestore();
		});

		it("should trim whitespace from date string", async () =>
		{
			const mockDate = "  2025-05-25T04:18:36Z\n";
			vi.mocked(globalThis.fetch).mockResolvedValueOnce(
				{
					ok: true,
					text: async () => mockDate,
				} as unknown as Response,
			);

			const result = await fetchCdnWatermark();

			expect(result).toBeInstanceOf(Date);
			expect(result?.toISOString()).toBe("2025-05-25T04:18:36.000Z");
		});
	});

	describe("fetchBlueprint with watermark", () =>
	{
		const mockBlueprintId = "-KnQ865j-qQ21WoUPbd3";
		const mockBlueprintSummary: EnrichedBlueprintSummary =
		{
			key: mockBlueprintId,
			title: "Test Blueprint",
			lastUpdatedDate: 1727000000000, // 2024-09-22
			imgurId: "test123",
			imgurType: "image/png",
			numberOfFavorites: 0,
			thumbnail: null,
		};

		const mockBlueprint: RawBlueprint =
		{
			title: "Test Blueprint",
			lastUpdatedDate: 1727000000000,
			createdDate: 1727000000000,
			blueprintString: "some-blueprint-string",
			descriptionMarkdown: "Test description",
			author:
			{
				userId: "test-user-id",
				displayName: "Test User",
			},
			image:
			{
				id: "test123",
				type: "image/png",
			},
			numberOfFavorites: 0,
			tags: [],
			favorites: {},
		};

		const watermarkUrl = "https://factorio-blueprint-firebase-cdn.pages.dev/firebase_cdn_watermark.txt";
		const cdnUrl = "https://factorio-blueprint-firebase-cdn.pages.dev/-kn/-KnQ865j-qQ21WoUPbd3.json";
		const workerUrl = "https://blueprints.factorioprints.com/blueprints/-KnQ865j-qQ21WoUPbd3";

		beforeEach(() =>
		{
			globalThis.fetch = vi.fn();
			vi.clearAllMocks();
			clearWatermarkCache();
		});

		afterEach(() =>
		{
			vi.restoreAllMocks();
			clearWatermarkCache();
		});

		it("should read a blueprint newer than the watermark from the Worker, skipping the CDN and Firebase", async () =>
		{
			// Watermark is older than blueprint
			vi.mocked(globalThis.fetch)
				.mockResolvedValueOnce(
					{
						ok: true,
						text: async () => "2024-05-25T04:18:36Z",
					} as unknown as Response,
				)
				.mockResolvedValueOnce(
					{
						ok: true,
						json: async () => mockBlueprint,
					} as unknown as Response,
				);

			const consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});

			const result = await fetchBlueprint(mockBlueprintId, mockBlueprintSummary);

			expect(vi.mocked(globalThis.fetch).mock.calls).toStrictEqual([[watermarkUrl], [workerUrl]]);
			expect(get).not.toHaveBeenCalled();
			expect(result).toStrictEqual(mockBlueprint);
			expect(consoleLogSpy.mock.calls).toStrictEqual([
				[expect.stringContaining("Blueprint -KnQ865j-qQ21WoUPbd3 is newer than CDN watermark")],
				["Blueprint -KnQ865j-qQ21WoUPbd3 fetched from Worker (dates match)"],
			]);

			consoleLogSpy.mockRestore();
		});

		it.each([
			[
				"is unreachable",
				() => vi.mocked(globalThis.fetch).mockRejectedValueOnce(new TypeError("Failed to fetch")),
			],
			[
				"answers 503",
				() =>
					vi.mocked(globalThis.fetch).mockResolvedValueOnce(
						{
							ok: false,
							status: 503,
							statusText: "Service Unavailable",
						} as unknown as Response,
					),
			],
		])("should fall back to Firebase when the Worker %s", async (_failure, mockWorkerFailure) =>
		{
			vi.mocked(globalThis.fetch).mockResolvedValueOnce(
				{
					ok: true,
					text: async () => "2024-05-25T04:18:36Z",
				} as unknown as Response,
			);
			mockWorkerFailure();
			vi.mocked(get).mockResolvedValue(
				{
					exists: () => true,
					val: () => mockBlueprint,
				} as any,
			);

			const consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});

			const result = await fetchBlueprint(mockBlueprintId, mockBlueprintSummary);

			expect(vi.mocked(globalThis.fetch).mock.calls).toStrictEqual([[watermarkUrl], [workerUrl]]);
			expect(get).toHaveBeenCalledTimes(1);
			expect(result).toStrictEqual(mockBlueprint);
			expect(consoleLogSpy).toHaveBeenLastCalledWith("Blueprint -KnQ865j-qQ21WoUPbd3 fetched from Firebase");

			consoleLogSpy.mockRestore();
		});

		it("should try CDN when blueprint is older than watermark", async () =>
		{
			// Watermark is newer than blueprint
			const watermarkDate = "2025-05-25T04:18:36Z";
			vi.mocked(globalThis.fetch)
				.mockResolvedValueOnce(
					{
						ok: true,
						text: async () => watermarkDate,
					} as unknown as Response,
				)
				.mockResolvedValueOnce(
					{
						ok: true,
						json: async () => mockBlueprint,
					} as unknown as Response,
				);

			const consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});

			const result = await fetchBlueprint(mockBlueprintId, mockBlueprintSummary);

			// Should fetch watermark and CDN
			expect(globalThis.fetch).toHaveBeenCalledTimes(2);
			expect(globalThis.fetch).toHaveBeenNthCalledWith(
				1,
				"https://factorio-blueprint-firebase-cdn.pages.dev/firebase_cdn_watermark.txt",
			);
			expect(globalThis.fetch).toHaveBeenNthCalledWith(
				2,
				"https://factorio-blueprint-firebase-cdn.pages.dev/-kn/-KnQ865j-qQ21WoUPbd3.json",
			);

			// Should NOT fetch from Firebase since CDN had matching data
			expect(get).not.toHaveBeenCalled();
			expect(result).toEqual(mockBlueprint);

			// Check log message
			expect(consoleLogSpy).toHaveBeenCalledWith("Blueprint -KnQ865j-qQ21WoUPbd3 fetched from CDN (dates match)");

			consoleLogSpy.mockRestore();
		});

		it("should fall back to Firebase when the CDN and the Worker return 404", async () =>
		{
			vi.mocked(globalThis.fetch)
				.mockResolvedValueOnce(
					{
						ok: true,
						text: async () => "2025-05-25T04:18:36Z",
					} as unknown as Response,
				)
				.mockResolvedValue(
					{
						ok: false,
						status: 404,
						statusText: "Not Found",
					} as unknown as Response,
				);

			const mockSnapshot =
			{
				exists: () => true,
				val: () => mockBlueprint,
			};
			vi.mocked(get).mockResolvedValue(mockSnapshot as any);

			const consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});

			const result = await fetchBlueprint(mockBlueprintId, mockBlueprintSummary);

			expect(vi.mocked(globalThis.fetch).mock.calls).toStrictEqual([[watermarkUrl], [cdnUrl], [workerUrl]]);
			expect(get).toHaveBeenCalledTimes(1);
			expect(result).toStrictEqual(mockBlueprint);

			consoleLogSpy.mockRestore();
		});

		it("should use the CDN copy when its date trails the summary by milliseconds", async () =>
		{
			const trailingBlueprint =
			{
				...mockBlueprint,
				lastUpdatedDate: 1727000000000 - 120,
			};
			vi.mocked(globalThis.fetch)
				.mockResolvedValueOnce(
					{
						ok: true,
						text: async () => "2025-05-25T04:18:36Z",
					} as unknown as Response,
				)
				.mockResolvedValueOnce(
					{
						ok: true,
						json: async () => trailingBlueprint,
					} as unknown as Response,
				);

			const consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});

			const result = await fetchBlueprint(mockBlueprintId, mockBlueprintSummary);

			expect(get).not.toHaveBeenCalled();
			expect(result).toStrictEqual(trailingBlueprint);

			consoleLogSpy.mockRestore();
		});

		it("should fall back to Firebase when the CDN and Worker copies are more than a few seconds behind the summary", async () =>
		{
			const staleBlueprint =
			{
				...mockBlueprint,
				lastUpdatedDate: 1727000000000 - 60_000,
			};
			vi.mocked(globalThis.fetch)
				.mockResolvedValueOnce(
					{
						ok: true,
						text: async () => "2025-05-25T04:18:36Z",
					} as unknown as Response,
				)
				.mockResolvedValue(
					{
						ok: true,
						json: async () => staleBlueprint,
					} as unknown as Response,
				);
			vi.mocked(get).mockResolvedValue(
				{
					exists: () => true,
					val: () => mockBlueprint,
				} as any,
			);

			const consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});

			const result = await fetchBlueprint(mockBlueprintId, mockBlueprintSummary);

			expect(vi.mocked(globalThis.fetch).mock.calls).toStrictEqual([[watermarkUrl], [cdnUrl], [workerUrl]]);
			expect(get).toHaveBeenCalledTimes(1);
			expect(result).toStrictEqual(mockBlueprint);
			expect(consoleLogSpy.mock.calls).toStrictEqual([
				[expect.stringContaining("Blueprint -KnQ865j-qQ21WoUPbd3 CDN data is stale by 1 minute")],
				[expect.stringContaining("Blueprint -KnQ865j-qQ21WoUPbd3 Worker data is stale by 1 minute")],
				["Blueprint -KnQ865j-qQ21WoUPbd3 fetched from Firebase"],
			]);

			consoleLogSpy.mockRestore();
		});

		it("should use the CDN copy that trails the summary by milliseconds when the watermark fetch fails", async () =>
		{
			const trailingBlueprint =
			{
				...mockBlueprint,
				lastUpdatedDate: 1727000000000 - 120,
			};
			vi.mocked(globalThis.fetch)
				.mockRejectedValueOnce(new Error("Network error"))
				.mockResolvedValueOnce(
					{
						ok: true,
						json: async () => trailingBlueprint,
					} as unknown as Response,
				);

			const consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});

			const result = await fetchBlueprint(mockBlueprintId, mockBlueprintSummary);

			expect(get).not.toHaveBeenCalled();
			expect(result).toStrictEqual(trailingBlueprint);

			consoleLogSpy.mockRestore();
		});

		it("should try CDN when watermark fetch fails", async () =>
		{
			// Watermark fetch fails
			vi.mocked(globalThis.fetch)
				.mockRejectedValueOnce(new Error("Network error"))
				.mockResolvedValueOnce(
					{
						ok: true,
						json: async () => mockBlueprint,
					} as unknown as Response,
				);

			const consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});

			const result = await fetchBlueprint(mockBlueprintId, mockBlueprintSummary);

			// Should try to fetch watermark and CDN
			expect(globalThis.fetch).toHaveBeenCalledTimes(2);
			expect(result).toEqual(mockBlueprint);
			expect(consoleLogSpy).toHaveBeenCalledWith("Blueprint -KnQ865j-qQ21WoUPbd3 fetched from CDN (dates match)");

			consoleLogSpy.mockRestore();
		});
	});

	describe("fetchPaginatedSummaries", () =>
	{
		it("continues from a cursor whose sort value is zero", async () =>
		{
			vi.mocked(get).mockResolvedValue(
				{
					exists: () => false,
				} as any,
			);

			await fetchPaginatedSummaries(60, "blueprint-key", 0, "numberOfFavorites");

			expect(endAt).toHaveBeenCalledWith(0, "blueprint-key");
		});

		it("should reverse the data returned from Firebase to display newest items first", async () =>
		{
			const mockData =
			{
				blueprint1:
				{
					title: "Blueprint 1",
					imgurId: "img1",
					imgurType: "image/png",
					numberOfFavorites: 5,
					lastUpdatedDate: 300,
				},
				blueprint2:
				{
					title: "Blueprint 2",
					imgurId: "img2",
					imgurType: "image/png",
					numberOfFavorites: 3,
					lastUpdatedDate: 200,
				},
				blueprint3:
				{
					title: "Blueprint 3",
					imgurId: "img3",
					imgurType: "image/png",
					numberOfFavorites: 1,
					lastUpdatedDate: 100,
				},
			};

			const mockSnapshot =
			{
				exists: () => true,
				forEach: (callback: (child: any) => void) =>
				{
					const entries = Object.entries(mockData).sort(
						([, a], [, b]) => a.lastUpdatedDate - b.lastUpdatedDate,
					);

					entries.forEach(([key, value]) =>
					{
						callback(
							{
								key,
								val: () => value,
							},
						);
					});
				},
			};

			vi.mocked(get).mockResolvedValue(mockSnapshot as any);

			const result = await fetchPaginatedSummaries();

			const entries = Object.entries(result.data).map(([key, value]) => (
			{
				key,
				...value,
			}));

			const sortedByDateDesc = [...entries].sort((a, b) => (b.lastUpdatedDate || 0) - (a.lastUpdatedDate || 0));

			expect(sortedByDateDesc[0].key).toBe("blueprint1"); // Newest (300) should be first
			expect(sortedByDateDesc[1].key).toBe("blueprint2"); // Second newest (200) should be second
			expect(sortedByDateDesc[2].key).toBe("blueprint3"); // Oldest (100) should be last

			expect(entries[0].key).toBe("blueprint1");
			expect(entries[1].key).toBe("blueprint2");
			expect(entries[2].key).toBe("blueprint3");
		});
	});
});
