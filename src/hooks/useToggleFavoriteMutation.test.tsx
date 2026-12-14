import {type InfiniteData, QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {renderHook, waitFor} from "@testing-library/react";
import {update as dbUpdate, ref} from "firebase/database";
import {getFirebaseDatabase} from "../utils/firebaseDatabase";
import type React from "react";
import type {RawBlueprintSummaryPage} from "../schemas";
import {afterEach, beforeEach, describe, expect, it, vi} from "vite-plus/test";
import {useToggleFavoriteMutation} from "./useToggleFavoriteMutation";

// Mock Firebase
vi.mock("firebase/database", () => (
{
	ref: vi.fn(),
	update: vi.fn(),
}));

vi.mock("../utils/firebaseDatabase", () => (
{
	getFirebaseDatabase: vi.fn(),
}));

vi.mock("../base", () => (
{
	app: {},
}));

describe("useToggleFavoriteMutation", () =>
{
	let queryClient: QueryClient;
	let wrapper: ({children}: {children: React.ReactNode}) => React.JSX.Element;
	let mockDatabase: any;
	let mockRef: any;

	beforeEach(() =>
	{
		queryClient = new QueryClient(
			{
				defaultOptions:
				{
					queries:
					{
						retry: false,
					},
					mutations:
					{
						retry: false,
					},
				},
			},
		);

		wrapper = ({children}: {children: React.ReactNode}) => (
			<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
		);

		mockDatabase = {};
		mockRef = {};
		vi.mocked(getFirebaseDatabase).mockReturnValue(mockDatabase);
		vi.mocked(ref).mockReturnValue(mockRef);
		vi.mocked(dbUpdate).mockResolvedValue(undefined);
	});

	afterEach(() =>
	{
		vi.clearAllMocks();
	});

	describe("mutation function", () =>
	{
		it("should toggle favorite from false to true", async () =>
		{
			const {result} = renderHook(
				() => useToggleFavoriteMutation(),
				{
					wrapper,
				},
			);

			const params =
			{
				blueprintId: "blueprint123",
				userId: "user456",
				isFavorite: false,
				numberOfFavorites: 5,
			};

			result.current.mutate(params);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			expect(vi.mocked(dbUpdate)).toHaveBeenCalledWith(
				mockRef,
				{
					"/users/user456/favorites/blueprint123": true,
				},
			);
		});

		it("should toggle favorite from true to false", async () =>
		{
			const {result} = renderHook(
				() => useToggleFavoriteMutation(),
				{
					wrapper,
				},
			);

			const params =
			{
				blueprintId: "blueprint123",
				userId: "user456",
				isFavorite: true,
				numberOfFavorites: 5,
			};

			result.current.mutate(params);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			expect(vi.mocked(dbUpdate)).toHaveBeenCalledWith(
				mockRef,
				{
					"/users/user456/favorites/blueprint123": null,
				},
			);
		});

		it("should handle zero favorite count", async () =>
		{
			const {result} = renderHook(
				() => useToggleFavoriteMutation(),
				{
					wrapper,
				},
			);

			const params =
			{
				blueprintId: "blueprint123",
				userId: "user456",
				isFavorite: true,
				numberOfFavorites: 0,
			};

			result.current.mutate(params);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			expect(vi.mocked(dbUpdate)).toHaveBeenCalledWith(
				mockRef,
				{
					"/users/user456/favorites/blueprint123": null,
				},
			);
		});

		it("should handle null numberOfFavorites", async () =>
		{
			const {result} = renderHook(
				() => useToggleFavoriteMutation(),
				{
					wrapper,
				},
			);

			const params =
			{
				blueprintId: "blueprint123",
				userId: "user456",
				isFavorite: false,
				numberOfFavorites: null,
			};

			result.current.mutate(params);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			expect(vi.mocked(dbUpdate)).toHaveBeenCalledWith(
				mockRef,
				{
					"/users/user456/favorites/blueprint123": true,
				},
			);
		});

		it("should handle undefined numberOfFavorites", async () =>
		{
			const {result} = renderHook(
				() => useToggleFavoriteMutation(),
				{
					wrapper,
				},
			);

			const params =
			{
				blueprintId: "blueprint123",
				userId: "user456",
				isFavorite: false,
				// numberOfFavorites is undefined
			};

			result.current.mutate(params);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			expect(vi.mocked(dbUpdate)).toHaveBeenCalledWith(
				mockRef,
				{
					"/users/user456/favorites/blueprint123": true,
				},
			);
		});
	});

	describe("cache updates", () =>
	{
		it("should update blueprint cache when toggling favorite on", async () =>
		{
			const existingBlueprint =
			{
				title: "Test Blueprint",
				blueprintString: "test-string",
				createdDate: 1234567890,
				descriptionMarkdown: "Test description",
				lastUpdatedDate: 1234567890,
				numberOfFavorites: 5,
				favorites:
				{
					user789: true,
				},
				author:
				{
					displayName: "Test User",
					userId: "testuser123",
				},
				image:
				{
					id: "test-image",
					type: "image/png",
				},
			};

			queryClient.setQueryData(["blueprints", "blueprintId", "blueprint123"], existingBlueprint);

			const {result} = renderHook(
				() => useToggleFavoriteMutation(),
				{
					wrapper,
				},
			);

			const params =
			{
				blueprintId: "blueprint123",
				userId: "user456",
				isFavorite: false,
				numberOfFavorites: 5,
			};

			result.current.mutate(params);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			const updatedBlueprint = queryClient.getQueryData(["blueprints", "blueprintId", "blueprint123"]);
			expect(updatedBlueprint).toEqual(
				{
					title: "Test Blueprint",
					blueprintString: "test-string",
					createdDate: 1234567890,
					descriptionMarkdown: "Test description",
					lastUpdatedDate: 1234567890,
					numberOfFavorites: 6,
					favorites:
					{
						user789: true,
						user456: true,
					},
					author:
					{
						displayName: "Test User",
						userId: "testuser123",
					},
					image:
					{
						id: "test-image",
						type: "image/png",
					},
					tags: [],
				},
			);
		});

		it("should update blueprint cache when toggling favorite off", async () =>
		{
			const existingBlueprint =
			{
				title: "Test Blueprint",
				blueprintString: "test-string",
				createdDate: 1234567890,
				descriptionMarkdown: "Test description",
				lastUpdatedDate: 1234567890,
				numberOfFavorites: 5,
				favorites:
				{
					user456: true,
					user789: true,
				},
				author:
				{
					displayName: "Test User",
					userId: "testuser123",
				},
				image:
				{
					id: "test-image",
					type: "image/png",
				},
			};

			queryClient.setQueryData(["blueprints", "blueprintId", "blueprint123"], existingBlueprint);

			const {result} = renderHook(
				() => useToggleFavoriteMutation(),
				{
					wrapper,
				},
			);

			const params =
			{
				blueprintId: "blueprint123",
				userId: "user456",
				isFavorite: true,
				numberOfFavorites: 5,
			};

			result.current.mutate(params);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			const updatedBlueprint = queryClient.getQueryData(["blueprints", "blueprintId", "blueprint123"]);
			expect(updatedBlueprint).toEqual(
				{
					title: "Test Blueprint",
					blueprintString: "test-string",
					createdDate: 1234567890,
					descriptionMarkdown: "Test description",
					lastUpdatedDate: 1234567890,
					numberOfFavorites: 4,
					favorites:
					{
						user456: undefined,
						user789: true,
					},
					author:
					{
						displayName: "Test User",
						userId: "testuser123",
					},
					image:
					{
						id: "test-image",
						type: "image/png",
					},
					tags: [],
				},
			);
		});

		it("should update blueprint summary cache", async () =>
		{
			const existingSummary =
			{
				title: "Test Blueprint",
				imgurId: "test-imgur-id",
				imgurType: "image/png",
				numberOfFavorites: 5,
			};
			const neighborSummary =
			{
				title: "Neighbor Blueprint",
				imgurId: "neighbor-imgur-id",
				imgurType: "image/png",
				numberOfFavorites: 2,
			};
			const otherPage: RawBlueprintSummaryPage =
			{
				data:
				{
					blueprint789:
					{
						title: "Other Blueprint",
						imgurId: "other-imgur-id",
						imgurType: "image/png",
						numberOfFavorites: 1,
					},
				},
				lastKey: null,
				lastValue: null,
				hasMore: false,
			};
			const pageParams = [
				{
					lastKey: null,
					lastValue: null,
				},
				{
					lastKey: "blueprint456",
					lastValue: 1234567890,
				},
			];
			const listingKey = ["blueprintSummaries", "orderByField", "lastUpdatedDate", "pageSize", 60];

			queryClient.setQueryData(["blueprintSummaries", "blueprintId", "blueprint123"], existingSummary);
			queryClient.setQueryData<InfiniteData<RawBlueprintSummaryPage>>(
				listingKey,
				{
					pages: [
						{
							data:
							{
								blueprint123: existingSummary,
								blueprint456: neighborSummary,
							},
							lastKey: "blueprint456",
							lastValue: 1234567890,
							hasMore: true,
						},
						otherPage,
					],
					pageParams,
				},
			);

			const {result} = renderHook(
				() => useToggleFavoriteMutation(),
				{
					wrapper,
				},
			);

			const params =
			{
				blueprintId: "blueprint123",
				userId: "user456",
				isFavorite: false,
				numberOfFavorites: 5,
			};

			result.current.mutate(params);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			const listing = queryClient.getQueryData<InfiniteData<RawBlueprintSummaryPage>>(listingKey);
			const updatedSummary =
			{
				title: "Test Blueprint",
				imgurId: "test-imgur-id",
				imgurType: "image/png",
				numberOfFavorites: 6,
			};
			expect(
				{
					summary: queryClient.getQueryData(["blueprintSummaries", "blueprintId", "blueprint123"]),
					listing,
					otherPageIsSameObject: listing?.pages[1] === otherPage,
					listingIsInvalidated: queryClient.getQueryState(listingKey)?.isInvalidated,
				},
			).toStrictEqual(
				{
					summary: updatedSummary,
					listing:
					{
						pages: [
							{
								data:
								{
									blueprint123: updatedSummary,
									blueprint456: neighborSummary,
								},
								lastKey: "blueprint456",
								lastValue: 1234567890,
								hasMore: true,
							},
							otherPage,
						],
						pageParams,
					},
					otherPageIsSameObject: true,
					listingIsInvalidated: false,
				},
			);
		});

		it("should update user favorites cache", async () =>
		{
			const existingFavorites =
			{
				blueprint789: true,
				blueprint456: true,
			};

			queryClient.setQueryData(["users", "userId", "user456", "favorites"], existingFavorites);

			const {result} = renderHook(
				() => useToggleFavoriteMutation(),
				{
					wrapper,
				},
			);

			const params =
			{
				blueprintId: "blueprint123",
				userId: "user456",
				isFavorite: false,
				numberOfFavorites: 5,
			};

			result.current.mutate(params);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			const updatedFavorites = queryClient.getQueryData(["users", "userId", "user456", "favorites"]);
			expect(updatedFavorites).toEqual(
				{
					blueprint789: true,
					blueprint456: true,
					blueprint123: true,
				},
			);
		});

		it("should update specific favorite status caches", async () =>
		{
			const {result} = renderHook(
				() => useToggleFavoriteMutation(),
				{
					wrapper,
				},
			);

			const params =
			{
				blueprintId: "blueprint123",
				userId: "user456",
				isFavorite: false,
				numberOfFavorites: 5,
			};

			result.current.mutate(params);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			// Check user favorite status
			const userFavoriteStatus = queryClient.getQueryData([
				"users",
				"userId",
				"user456",
				"favorites",
				"blueprintId",
				"blueprint123",
			]);
			expect(userFavoriteStatus).toBe(true);

			// Check blueprint favorite status
			const blueprintFavoriteStatus = queryClient.getQueryData([
				"blueprints",
				"blueprintId",
				"blueprint123",
				"favorites",
				"userId",
				"user456",
			]);
			expect(blueprintFavoriteStatus).toBe(true);
		});

		it("should handle missing cache data gracefully", async () =>
		{
			// No existing cache data
			const {result} = renderHook(
				() => useToggleFavoriteMutation(),
				{
					wrapper,
				},
			);

			const params =
			{
				blueprintId: "blueprint123",
				userId: "user456",
				isFavorite: false,
				numberOfFavorites: 5,
			};

			result.current.mutate(params);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			// Should not throw and should update the specific caches
			const userFavoriteStatus = queryClient.getQueryData([
				"users",
				"userId",
				"user456",
				"favorites",
				"blueprintId",
				"blueprint123",
			]);
			expect(userFavoriteStatus).toBe(true);
		});
	});

	describe("error handling", () =>
	{
		it("should handle Firebase update errors", async () =>
		{
			const error = new Error("Firebase update failed");
			vi.mocked(dbUpdate).mockRejectedValue(error);

			const {result} = renderHook(
				() => useToggleFavoriteMutation(),
				{
					wrapper,
				},
			);

			const params =
			{
				blueprintId: "blueprint123",
				userId: "user456",
				isFavorite: false,
				numberOfFavorites: 5,
			};

			result.current.mutate(params);

			await waitFor(() => expect(result.current.isError).toBe(true));

			expect(result.current.error).toBe(error);
		});
	});

	describe("raw data pattern compliance", () =>
	{
		it("should use provided numberOfFavorites for cache updates without fetching", async () =>
		{
			const {result} = renderHook(
				() => useToggleFavoriteMutation(),
				{
					wrapper,
				},
			);

			const params =
			{
				blueprintId: "blueprint123",
				userId: "user456",
				isFavorite: false,
				numberOfFavorites: 42,
			};

			result.current.mutate(params);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			// Should use the provided numberOfFavorites (42) for cache updates only
			// numberOfFavorites is NOT sent to database (Cloud Function is source of truth)
			expect(vi.mocked(dbUpdate)).toHaveBeenCalledWith(
				mockRef,
				{
					"/users/user456/favorites/blueprint123": true,
				},
			);
		});

		it("should not make any additional data fetching calls", async () =>
		{
			const {result} = renderHook(
				() => useToggleFavoriteMutation(),
				{
					wrapper,
				},
			);

			const params =
			{
				blueprintId: "blueprint123",
				userId: "user456",
				isFavorite: false,
				numberOfFavorites: 10,
			};

			result.current.mutate(params);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			// Should only call dbUpdate, no other Firebase operations
			expect(vi.mocked(dbUpdate)).toHaveBeenCalledTimes(1);
			expect(vi.mocked(getFirebaseDatabase)).toHaveBeenCalledTimes(1);
			expect(vi.mocked(ref)).toHaveBeenCalledTimes(1);
		});
	});
});
