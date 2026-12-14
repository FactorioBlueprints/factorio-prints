import {renderHook} from "@testing-library/react";
import {describe, expect, it, vi} from "vite-plus/test";
import
{
	enrichPaginatedBlueprintSummariesQueryData,
	useEnrichedPaginatedBlueprintSummaries,
} from "./useEnrichedPaginatedBlueprintSummaries";
import {useRawPaginatedBlueprintSummaries} from "./useRawPaginatedBlueprintSummaries";

// TODO 2025-05-21 we should not mock ./useRawPaginatedBlueprintSummaries or other higher level methods. We shoudl only mock the smallest scopes that perform network traffic, specifically the methods in firebase.ts.
// Only the hook test uses this mock. The factory keeps the real hook and its Firebase imports from loading.
vi.mock("./useRawPaginatedBlueprintSummaries", () => (
{
	useRawPaginatedBlueprintSummaries: vi.fn(),
}));

const rawPaginatedData =
{
	pages: [
		{
			data:
			{
				blueprint1:
				{
					title: "Test Blueprint 1",
					imgurId: "img1",
					imgurType: "image/png",
					numberOfFavorites: 10,
					lastUpdatedDate: 1000,
				},
				blueprint2:
				{
					title: "Test Blueprint 2",
					imgurId: "img2",
					imgurType: "image/jpeg",
					numberOfFavorites: 20,
					lastUpdatedDate: 2000,
				},
			},
			hasMore: true,
			lastKey: "blueprint1",
			lastValue: 1000,
		},
	],
	pageParams: [null],
};

const enrichedPaginatedData =
{
	pages: [
		{
			data: [
				{
					title: "Test Blueprint 1",
					imgurId: "img1",
					imgurType: "image/png",
					numberOfFavorites: 10,
					lastUpdatedDate: 1000,
					key: "blueprint1",
					thumbnail: "http://localhost:8787/i/img1/thumbnail.png",
				},
				{
					title: "Test Blueprint 2",
					imgurId: "img2",
					imgurType: "image/jpeg",
					numberOfFavorites: 20,
					lastUpdatedDate: 2000,
					key: "blueprint2",
					thumbnail: "http://localhost:8787/i/img2/thumbnail.jpeg",
				},
			],
			hasMore: true,
			lastKey: "blueprint1",
			lastValue: 1000,
		},
	],
	pageParams: [null],
};

describe("enrichPaginatedBlueprintSummariesQueryData", () =>
{
	it("enriches the summaries of every page", () =>
	{
		expect(enrichPaginatedBlueprintSummariesQueryData(rawPaginatedData)).toStrictEqual(enrichedPaginatedData);
	});

	it("returns null when there is no raw data", () =>
	{
		expect(enrichPaginatedBlueprintSummariesQueryData(null)).toBeNull();
		expect(enrichPaginatedBlueprintSummariesQueryData(undefined)).toBeNull();
	});
});

describe("useEnrichedPaginatedBlueprintSummaries", () =>
{
	it("returns the raw query with its data enriched, recomputing it only when the data changes", () =>
	{
		const fetchNextPage = vi.fn();
		const rawQuery =
		{
			data: rawPaginatedData,
			isLoading: false,
			isFetchingNextPage: false,
			hasNextPage: true,
			fetchNextPage,
		} as unknown as ReturnType<typeof useRawPaginatedBlueprintSummaries>;
		vi.mocked(useRawPaginatedBlueprintSummaries).mockReturnValue(rawQuery);

		const {result, rerender} = renderHook(() => useEnrichedPaginatedBlueprintSummaries());

		expect(useRawPaginatedBlueprintSummaries).toHaveBeenCalledWith(60, "lastUpdatedDate");
		expect(result.current).toStrictEqual(
			{
				data: enrichedPaginatedData,
				isLoading: false,
				isFetchingNextPage: false,
				hasNextPage: true,
				fetchNextPage,
			},
		);

		const firstData = result.current.data;
		rerender();

		expect(result.current.data).toBe(firstData);

		vi.mocked(useRawPaginatedBlueprintSummaries).mockReturnValue(
			{
				...rawQuery,
				data: undefined,
			} as unknown as ReturnType<typeof useRawPaginatedBlueprintSummaries>,
		);
		rerender();

		expect(result.current.data).toBeNull();

		renderHook(() => useEnrichedPaginatedBlueprintSummaries(30, "numberOfFavorites"));

		expect(useRawPaginatedBlueprintSummaries).toHaveBeenLastCalledWith(30, "numberOfFavorites");
	});
});
