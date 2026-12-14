import {type InfiniteData, QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {renderHook, waitFor} from "@testing-library/react";
import type React from "react";
import {beforeEach, describe, expect, it, vi} from "vite-plus/test";
import {fetchPaginatedSummaries, fetchSummariesNewerThan} from "../api/firebase";
import {getHighWatermark, updateHighWatermark} from "../localStorage";
import type {RawBlueprintSummary, RawBlueprintSummaryPage} from "../schemas";
import {useHighWatermarkSync} from "./useHighWatermarkSync";
import {useRawPaginatedSummaries} from "./useRawPaginatedSummaries";

vi.mock("../api/firebase");
vi.mock("../localStorage");

const frontPageKey = ["blueprintSummaries", "orderByField", "lastUpdatedDate", "pageSize", 60];
const mostFavoritedKey = ["blueprintSummaries", "orderByField", "numberOfFavorites", "pageSize", 60];

const firstPageParam =
{
	lastKey: null,
	lastValue: null,
};

const olderSummary: RawBlueprintSummary =
{
	title: "Older Blueprint",
	imgurId: "img1",
	imgurType: "image/png",
	numberOfFavorites: 10,
	lastUpdatedDate: 2000,
};

const newerSummary: RawBlueprintSummary =
{
	title: "Newer Blueprint",
	imgurId: "img2",
	imgurType: "image/png",
	numberOfFavorites: 0,
	lastUpdatedDate: 3000,
};

const cachedPage: RawBlueprintSummaryPage =
{
	data:
	{
		older: olderSummary,
	},
	hasMore: false,
	lastKey: null,
	lastValue: null,
};

const refreshedPage: RawBlueprintSummaryPage =
{
	data:
	{
		newer: newerSummary,
		older: olderSummary,
	},
	hasMore: false,
	lastKey: null,
	lastValue: null,
};

const cachedListing: InfiniteData<RawBlueprintSummaryPage> =
{
	pages: [cachedPage],
	pageParams: [firstPageParam],
};

describe("useHighWatermarkSync", () =>
{
	let queryClient: QueryClient;

	beforeEach(() =>
	{
		queryClient = new QueryClient(
			{
				defaultOptions:
				{
					queries:
					{
						retry: false,
						staleTime: Infinity,
					},
				},
			},
		);
		queryClient.setQueryData(frontPageKey, cachedListing);
		queryClient.setQueryData(mostFavoritedKey, cachedListing);

		vi.clearAllMocks();
		vi.mocked(getHighWatermark).mockReturnValue(
			{
				lastUpdatedDate: 2000,
				lastChecked: 0,
			},
		);
		vi.mocked(fetchPaginatedSummaries).mockResolvedValue(refreshedPage);
	});

	const wrapper = ({children}: {children: React.ReactNode}) => (
		<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
	);

	const renderFrontPage = () =>
		renderHook(
			() => (
			{
				listing: useRawPaginatedSummaries(),
				sync: useHighWatermarkSync(),
			}),
			{
				wrapper,
			},
		);

	it("refetches the mounted front page listing when newer summaries exist", async () =>
	{
		vi.mocked(fetchSummariesNewerThan).mockResolvedValue([newerSummary]);

		const {result} = renderFrontPage();

		await waitFor(() =>
			expect(result.current.listing.data).toStrictEqual(
				{
					pages: [refreshedPage],
					pageParams: [firstPageParam],
				},
			),
		);

		expect(vi.mocked(fetchSummariesNewerThan).mock.calls).toStrictEqual([[2000]]);
		expect(vi.mocked(fetchPaginatedSummaries).mock.calls).toStrictEqual([[60, null, null, "lastUpdatedDate"]]);
		expect(updateHighWatermark).toHaveBeenCalledWith(3000);
		expect(queryClient.getQueryState(mostFavoritedKey)?.isInvalidated).toBe(false);
	});

	it("leaves the front page listing untouched when no summaries are newer", async () =>
	{
		vi.mocked(fetchSummariesNewerThan).mockResolvedValue([]);

		const {result} = renderFrontPage();

		await waitFor(() => expect(result.current.sync.isSuccess).toBe(true));

		expect(vi.mocked(fetchSummariesNewerThan).mock.calls).toStrictEqual([[2000]]);
		expect(fetchPaginatedSummaries).not.toHaveBeenCalled();
		expect(result.current.listing.data).toStrictEqual(cachedListing);
		expect(queryClient.getQueryState(frontPageKey)?.isInvalidated).toBe(false);
	});
});
