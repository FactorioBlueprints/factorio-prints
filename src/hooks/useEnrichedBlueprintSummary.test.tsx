import type {UseQueryResult} from "@tanstack/react-query";
import {renderHook} from "@testing-library/react";
import {describe, expect, it, vi} from "vite-plus/test";
import type {RawBlueprintSummary} from "../schemas";
import {enrichBlueprintSummaryQueryData, useEnrichedBlueprintSummary} from "./useEnrichedBlueprintSummary";
import {useRawBlueprintSummary} from "./useRawBlueprintSummary";

// Only the hook test uses this mock. The factory keeps the real hook and its Firebase imports from loading.
vi.mock("./useRawBlueprintSummary", () => (
{
	useRawBlueprintSummary: vi.fn(),
}));

const rawBlueprintSummary: RawBlueprintSummary =
{
	title: "Test Blueprint",
	imgurId: "img123",
	imgurType: "image/png",
	numberOfFavorites: 5,
	lastUpdatedDate: 1625097600000,
};

describe("enrichBlueprintSummaryQueryData", () =>
{
	it("enriches the raw blueprint summary", () =>
	{
		expect(enrichBlueprintSummaryQueryData(rawBlueprintSummary, "test-blueprint-123")).toStrictEqual(
			{
				title: "Test Blueprint",
				imgurId: "img123",
				imgurType: "image/png",
				numberOfFavorites: 5,
				lastUpdatedDate: 1625097600000,
				key: "test-blueprint-123",
				thumbnail: "http://localhost:8787/i/img123/thumbnail.png",
			},
		);
	});

	it("returns null when there is no raw data", () =>
	{
		expect(enrichBlueprintSummaryQueryData(null, "test-blueprint-123")).toBeNull();
		expect(enrichBlueprintSummaryQueryData(undefined, "test-blueprint-123")).toBeNull();
	});
});

describe("useEnrichedBlueprintSummary", () =>
{
	it("returns the raw query with its data enriched, recomputing it only when the data or the blueprint ID changes", () =>
	{
		const refetch = vi.fn();
		vi.mocked(useRawBlueprintSummary).mockReturnValue(
			{
				data: rawBlueprintSummary,
				isLoading: false,
				isSuccess: true,
				error: null,
				refetch,
				fetchStatus: "idle",
			} as unknown as UseQueryResult<RawBlueprintSummary | null, Error>,
		);

		const {result, rerender} = renderHook(
			({blueprintId}) => useEnrichedBlueprintSummary(blueprintId),
			{
				initialProps:
				{
					blueprintId: "test-blueprint-123",
				},
			},
		);

		expect(useRawBlueprintSummary).toHaveBeenCalledWith("test-blueprint-123");
		expect(result.current).toStrictEqual(
			{
				data:
				{
					title: "Test Blueprint",
					imgurId: "img123",
					imgurType: "image/png",
					numberOfFavorites: 5,
					lastUpdatedDate: 1625097600000,
					key: "test-blueprint-123",
					thumbnail: "http://localhost:8787/i/img123/thumbnail.png",
				},
				isLoading: false,
				isSuccess: true,
				error: null,
				refetch,
				fetchStatus: "idle",
			},
		);

		const firstData = result.current.data;
		rerender(
			{
				blueprintId: "test-blueprint-123",
			},
		);

		expect(result.current.data).toBe(firstData);

		rerender(
			{
				blueprintId: "test-blueprint-456",
			},
		);

		expect(useRawBlueprintSummary).toHaveBeenLastCalledWith("test-blueprint-456");
		expect(result.current.data).toStrictEqual(
			{
				title: "Test Blueprint",
				imgurId: "img123",
				imgurType: "image/png",
				numberOfFavorites: 5,
				lastUpdatedDate: 1625097600000,
				key: "test-blueprint-456",
				thumbnail: "http://localhost:8787/i/img123/thumbnail.png",
			},
		);
	});
});
