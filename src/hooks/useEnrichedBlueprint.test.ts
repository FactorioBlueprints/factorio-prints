import type {UseQueryResult} from "@tanstack/react-query";
import {renderHook} from "@testing-library/react";
import {describe, expect, it, vi} from "vite-plus/test";
import type {EnrichedBlueprint, EnrichedBlueprintSummary, RawBlueprint} from "../schemas";
import {enrichBlueprintQueryData, useEnrichedBlueprint} from "./useEnrichedBlueprint";
import useRawBlueprint from "./useRawBlueprint";

// Only the hook test uses this mock. The factory keeps the real hook and its Firebase imports from loading.
vi.mock("./useRawBlueprint", () => (
{
	default: vi.fn(),
}));

// enrichBlueprint reports corrupt blueprints to Sentry. Nothing here is corrupt, and the SDK is slow to load.
vi.mock("@sentry/react", () => (
{
	captureMessage: vi.fn(),
}));

const blueprintId = "test-blueprint-123";

const blueprintSummary: EnrichedBlueprintSummary =
{
	title: "Summary Title",
	imgurId: "image-456",
	imgurType: "image/jpeg",
	numberOfFavorites: 43,
	lastUpdatedDate: 1640000000000,
	key: blueprintId,
	thumbnail: "http://localhost:8787/i/image-456/thumbnail.jpeg",
};

const rawBlueprint: RawBlueprint =
{
	title: "Test Blueprint",
	blueprintString: "0testBlueprintString",
	createdDate: 1620000000000,
	descriptionMarkdown: "# Test Description",
	lastUpdatedDate: 1630000000000,
	numberOfFavorites: 42,
	tags: ["/category/subcategory/", "/feature/test/"],
	author:
	{
		userId: "user-123",
		displayName: "Test User",
	},
	image:
	{
		id: "image-123",
		type: "image/png",
	},
	favorites:
	{
		"user-1": true,
		"user-2": true,
	},
};

const enrichedBlueprint: EnrichedBlueprint =
{
	title: "Summary Title",
	blueprintString: "0testBlueprintString",
	createdDate: 1620000000000,
	descriptionMarkdown: "# Test Description",
	lastUpdatedDate: 1640000000000,
	numberOfFavorites: 43,
	tags:
	{
		"/category/subcategory/": true,
		"/feature/test/": true,
	},
	author:
	{
		userId: "user-123",
		displayName: "Test User",
	},
	image:
	{
		id: "image-456",
		type: "image/jpeg",
	},
	favorites:
	{
		"user-1": true,
		"user-2": true,
	},
	key: "test-blueprint-123",
	thumbnail: "http://localhost:8787/i/image-456/large.jpeg",
	parsedData: null,
	renderedDescription: "<h1>Test Description</h1>\n",
};

describe("enrichBlueprintQueryData", () =>
{
	it("enriches the raw blueprint with its ID and summary", () =>
	{
		expect(enrichBlueprintQueryData(rawBlueprint, blueprintId, blueprintSummary)).toStrictEqual(enrichedBlueprint);
	});

	it("returns undefined when there is no raw data", () =>
	{
		expect(enrichBlueprintQueryData(undefined, blueprintId, blueprintSummary)).toBeUndefined();
		expect(enrichBlueprintQueryData(null, blueprintId, blueprintSummary)).toBeUndefined();
	});
});

describe("useEnrichedBlueprint", () =>
{
	it("returns the raw query with its data enriched, recomputing it only when the data changes", () =>
	{
		const loadingQuery =
		{
			data: undefined,
			isLoading: true,
			isError: false,
			error: null,
		} as UseQueryResult<RawBlueprint | null, Error>;
		vi.mocked(useRawBlueprint).mockReturnValue(loadingQuery);

		const {result, rerender} = renderHook(() => useEnrichedBlueprint(blueprintId, blueprintSummary));

		expect(useRawBlueprint).toHaveBeenCalledWith(blueprintId, blueprintSummary);
		expect(result.current).toStrictEqual(
			{
				data: undefined,
				isLoading: true,
				isError: false,
				error: null,
			},
		);

		vi.mocked(useRawBlueprint).mockReturnValue(
			{
				data: rawBlueprint,
				isLoading: false,
				isError: false,
				error: null,
			} as UseQueryResult<RawBlueprint | null, Error>,
		);
		rerender();

		expect(result.current).toStrictEqual(
			{
				data: enrichedBlueprint,
				isLoading: false,
				isError: false,
				error: null,
			},
		);

		const firstData = result.current.data;
		rerender();

		expect(result.current.data).toBe(firstData);

		const fetchError = new Error("Failed to fetch blueprint");
		vi.mocked(useRawBlueprint).mockReturnValue(
			{
				data: undefined,
				isLoading: false,
				isError: true,
				error: fetchError,
			} as UseQueryResult<RawBlueprint | null, Error>,
		);
		rerender();

		expect(result.current).toStrictEqual(
			{
				data: undefined,
				isLoading: false,
				isError: true,
				error: fetchError,
			},
		);
		expect(result.current.error).toBe(fetchError);
	});
});
