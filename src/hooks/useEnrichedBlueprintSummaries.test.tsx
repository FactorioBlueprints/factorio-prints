import type {UseQueryResult} from "@tanstack/react-query";
import {renderHook} from "@testing-library/react";
import {describe, expect, it, vi} from "vite-plus/test";
import type {EnrichedBlueprintSummary, RawBlueprintSummary} from "../schemas";
import useEnrichedBlueprintSummaries, {enrichBlueprintSummaryQueries} from "./useEnrichedBlueprintSummaries";
import useRawBlueprintSummaries from "./useRawBlueprintSummaries";

// Only the hook test uses this mock. The factory keeps the real hook and its Firebase imports from loading.
vi.mock("./useRawBlueprintSummaries", () => (
{
	default: vi.fn(),
}));

type RawBlueprintSummaryQuery = UseQueryResult<RawBlueprintSummary | null, Error>;

const rawBlueprintSummaryQuery = (result: Partial<RawBlueprintSummaryQuery>) => result as RawBlueprintSummaryQuery;

const rawBlueprintSummary1: RawBlueprintSummary =
{
	title: "Blueprint 1",
	imgurId: "img1",
	imgurType: "image/png",
	numberOfFavorites: 5,
};

const rawBlueprintSummary2: RawBlueprintSummary =
{
	title: "Blueprint 2",
	imgurId: "img2",
	imgurType: "image/png",
	numberOfFavorites: 10,
};

const enrichedBlueprintSummary1: EnrichedBlueprintSummary =
{
	title: "Blueprint 1",
	imgurId: "img1",
	imgurType: "image/png",
	numberOfFavorites: 5,
	key: "blueprint-1",
	thumbnail: "http://localhost:8787/i/img1/thumbnail.png",
};

const enrichedBlueprintSummary2: EnrichedBlueprintSummary =
{
	title: "Blueprint 2",
	imgurId: "img2",
	imgurType: "image/png",
	numberOfFavorites: 10,
	key: "blueprint-2",
	thumbnail: "http://localhost:8787/i/img2/thumbnail.png",
};

describe("enrichBlueprintSummaryQueries", () =>
{
	it("enriches the summary of every query that succeeded with data, in the order of the queries", () =>
	{
		const queriesByKey =
		{
			"blueprint-1": rawBlueprintSummaryQuery(
				{
					data: rawBlueprintSummary1,
					isSuccess: true,
				},
			),
			"blueprint-failed": rawBlueprintSummaryQuery(
				{
					data: rawBlueprintSummary1,
					error: new Error("Query failed"),
					isSuccess: false,
					isError: true,
				},
			),
			"blueprint-deleted": rawBlueprintSummaryQuery(
				{
					data: null,
					isSuccess: true,
				},
			),
			"blueprint-2": rawBlueprintSummaryQuery(
				{
					data: rawBlueprintSummary2,
					isSuccess: true,
				},
			),
		};

		expect(enrichBlueprintSummaryQueries(queriesByKey)).toStrictEqual([
			enrichedBlueprintSummary1,
			enrichedBlueprintSummary2,
		]);
	});
});

describe("useEnrichedBlueprintSummaries", () =>
{
	it("returns the raw queries and summaries beside the enriched summaries, recomputing them only when the queries change", () =>
	{
		const blueprintsData =
		{
			"blueprint-1": true,
			"blueprint-2": true,
		};
		const rawResult =
		{
			queriesByKey:
			{
				"blueprint-1": rawBlueprintSummaryQuery(
					{
						data: rawBlueprintSummary1,
						isSuccess: true,
					},
				),
				"blueprint-2": rawBlueprintSummaryQuery(
					{
						data: rawBlueprintSummary2,
						isSuccess: true,
					},
				),
			},
			rawBlueprintSummaries: [rawBlueprintSummary1, rawBlueprintSummary2],
		};
		vi.mocked(useRawBlueprintSummaries).mockReturnValue(rawResult);

		const {result, rerender} = renderHook(() => useEnrichedBlueprintSummaries(blueprintsData, true));

		expect(useRawBlueprintSummaries).toHaveBeenCalledWith(blueprintsData, true);
		expect(result.current).toStrictEqual(
			{
				queriesByKey:
				{
					"blueprint-1":
					{
						data: rawBlueprintSummary1,
						isSuccess: true,
					},
					"blueprint-2":
					{
						data: rawBlueprintSummary2,
						isSuccess: true,
					},
				},
				blueprintSummaries: [enrichedBlueprintSummary1, enrichedBlueprintSummary2],
				rawBlueprintSummaries: [rawBlueprintSummary1, rawBlueprintSummary2],
			},
		);

		const firstBlueprintSummaries = result.current.blueprintSummaries;
		rerender();

		expect(result.current.blueprintSummaries).toBe(firstBlueprintSummaries);

		vi.mocked(useRawBlueprintSummaries).mockReturnValue(
			{
				queriesByKey:
				{
					"blueprint-2": rawResult.queriesByKey["blueprint-2"],
				},
				rawBlueprintSummaries: [rawBlueprintSummary2],
			},
		);
		rerender();

		expect(result.current.blueprintSummaries).toStrictEqual([enrichedBlueprintSummary2]);
	});
});
