import type {UseQueryResult} from "@tanstack/react-query";
import {renderHook} from "@testing-library/react";
import {describe, expect, it, vi} from "vite-plus/test";
import type {EnrichedBlueprintSummary, RawBlueprintSummary} from "../schemas";
import {enrichTagBlueprintQueries, useEnrichedTagBlueprintSummaries} from "./useEnrichedTagBlueprintSummaries";
import {useRawTagBlueprintSummaries} from "./useRawTagBlueprintSummaries";

// Only the hook test uses this mock. The factory keeps the real hook and its Firebase imports from loading.
vi.mock("./useRawTagBlueprintSummaries", () => (
{
	useRawTagBlueprintSummaries: vi.fn(),
}));

const queryResult = <T>(result: Partial<UseQueryResult<T, Error>>) => result as UseQueryResult<T, Error>;

const rawBlueprintSummaryQuery = queryResult<RawBlueprintSummary | null>;

const refetch = vi.fn();
const fetchError = new Error("Failed to fetch");

const loadedQueryState =
{
	error: null,
	status: "success",
	fetchStatus: "idle",
	isLoading: false,
	isSuccess: true,
	isError: false,
	isFetching: false,
	isStale: false,
	isRefetching: false,
	refetch,
} as const;

const failedQueryState =
{
	error: fetchError,
	status: "error",
	fetchStatus: "idle",
	isLoading: false,
	isSuccess: false,
	isError: true,
	isFetching: false,
	isStale: false,
	isRefetching: false,
	refetch,
} as const;

const rawBlueprintSummary1: RawBlueprintSummary =
{
	title: "Test Blueprint 1",
	imgurId: "img1",
	imgurType: "image/png",
	numberOfFavorites: 10,
	lastUpdatedDate: 1000,
};

const rawBlueprintSummary2: RawBlueprintSummary =
{
	title: "Test Blueprint 2",
	imgurId: "img2",
	imgurType: "image/jpeg",
	numberOfFavorites: 20,
	lastUpdatedDate: 2000,
};

const enrichedBlueprintSummary1: EnrichedBlueprintSummary =
{
	title: "Test Blueprint 1",
	imgurId: "img1",
	imgurType: "image/png",
	numberOfFavorites: 10,
	lastUpdatedDate: 1000,
	key: "blueprint1",
	thumbnail: "http://localhost:8787/i/img1/thumbnail.png",
};

const enrichedBlueprintSummary2: EnrichedBlueprintSummary =
{
	title: "Test Blueprint 2",
	imgurId: "img2",
	imgurType: "image/jpeg",
	numberOfFavorites: 20,
	lastUpdatedDate: 2000,
	key: "blueprint2",
	thumbnail: "http://localhost:8787/i/img2/thumbnail.jpeg",
};

describe("enrichTagBlueprintQueries", () =>
{
	it("enriches the data of each query that has data and keeps every other property", () =>
	{
		const blueprintQueries =
		{
			blueprint1: rawBlueprintSummaryQuery(
				{
					...loadedQueryState,
					data: rawBlueprintSummary1,
				},
			),
			blueprint2: rawBlueprintSummaryQuery(
				{
					...loadedQueryState,
					data: rawBlueprintSummary2,
				},
			),
			blueprint3: rawBlueprintSummaryQuery(
				{
					...failedQueryState,
					data: undefined,
				},
			),
			blueprint4: rawBlueprintSummaryQuery(
				{
					...failedQueryState,
					data: null,
				},
			),
		};

		const enrichedQueries = enrichTagBlueprintQueries(
			["blueprint1", "blueprint2", "blueprint3", "blueprint4"],
			blueprintQueries,
		);

		expect(enrichedQueries).toStrictEqual(
			{
				blueprint1:
				{
					...loadedQueryState,
					data: enrichedBlueprintSummary1,
				},
				blueprint2:
				{
					...loadedQueryState,
					data: enrichedBlueprintSummary2,
				},
				blueprint3:
				{
					...failedQueryState,
					data: undefined,
				},
				blueprint4:
				{
					...failedQueryState,
					data: undefined,
				},
			},
		);
		expect(enrichedQueries.blueprint3.error).toBe(fetchError);
	});

	it("returns no queries for an empty blueprint list", () =>
	{
		expect(enrichTagBlueprintQueries([], {})).toStrictEqual({});
	});
});

describe("useEnrichedTagBlueprintSummaries", () =>
{
	it("returns the raw result with its blueprint queries enriched, recomputing them only when they change", () =>
	{
		const tagQuery = queryResult<Record<string, boolean>>(
			{
				...loadedQueryState,
				data:
				{
					blueprint1: true,
				},
			},
		);
		const rawResult =
		{
			tagQuery,
			blueprintQueries:
			{
				blueprint1: rawBlueprintSummaryQuery(
					{
						...loadedQueryState,
						data: rawBlueprintSummary1,
					},
				),
			},
			blueprintIds: ["blueprint1"],
			isLoading: false,
			isSuccess: true,
			isError: false,
		};
		vi.mocked(useRawTagBlueprintSummaries).mockReturnValue(rawResult);

		const {result, rerender} = renderHook(() => useEnrichedTagBlueprintSummaries("test-tag"));

		expect(useRawTagBlueprintSummaries).toHaveBeenCalledWith("test-tag");
		expect(result.current).toStrictEqual(
			{
				tagQuery:
				{
					...loadedQueryState,
					data:
					{
						blueprint1: true,
					},
				},
				blueprintQueries:
				{
					blueprint1:
					{
						...loadedQueryState,
						data: enrichedBlueprintSummary1,
					},
				},
				blueprintIds: ["blueprint1"],
				isLoading: false,
				isSuccess: true,
				isError: false,
			},
		);
		expect(result.current.tagQuery).toBe(tagQuery);

		const firstBlueprintQueries = result.current.blueprintQueries;
		rerender();

		expect(result.current.blueprintQueries).toBe(firstBlueprintQueries);

		vi.mocked(useRawTagBlueprintSummaries).mockReturnValue(
			{
				...rawResult,
				blueprintQueries:
				{
					blueprint1: rawBlueprintSummaryQuery(
						{
							...loadedQueryState,
							data:
							{
								...rawBlueprintSummary1,
								title: "Updated Blueprint",
							},
						},
					),
				},
			},
		);
		rerender();

		expect(result.current.blueprintQueries).toStrictEqual(
			{
				blueprint1:
				{
					...loadedQueryState,
					data:
					{
						...enrichedBlueprintSummary1,
						title: "Updated Blueprint",
					},
				},
			},
		);
	});
});
