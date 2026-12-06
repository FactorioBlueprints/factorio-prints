import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {useNavigate} from "@tanstack/react-router";
import {renderHook, waitFor} from "@testing-library/react";
import {update as dbUpdate, ref} from "firebase/database";
import type React from "react";
import {beforeEach, describe, expect, it, vi} from "vite-plus/test";
import {useDeleteBlueprint} from "./useUpdateBlueprint";

// Mock Firebase
vi.mock("firebase/database", () => (
{
	getDatabase: vi.fn(),
	ref: vi.fn(),
	update: vi.fn(),
}));

// Mock router
vi.mock("@tanstack/react-router", () => (
{
	useNavigate: vi.fn(),
}));

// Mock base
vi.mock("../base", () => (
{
	app: {},
}));

describe("useDeleteBlueprint", () =>
{
	let queryClient: QueryClient;
	let wrapper: ({children}: {children: React.ReactNode}) => React.JSX.Element;
	let navigateMock: any;

	beforeEach(() =>
	{
		vi.clearAllMocks();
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

		navigateMock = vi.fn();
		vi.mocked(useNavigate).mockReturnValue(navigateMock);
	});

	it("should delete blueprint from multiple database paths", async () =>
	{
		const mockRef =
		{
			path: "mock-ref",
		};
		vi.mocked(ref).mockReturnValue(mockRef as any);
		vi.mocked(dbUpdate).mockResolvedValue(undefined);

		const {result} = renderHook(
			() => useDeleteBlueprint(),
			{
				wrapper,
			},
		);

		const testData =
		{
			id: "test-blueprint-id",
			authorId: "test-author-id",
			tags: ["tag1", "tag2", "tag3"],
		};

		result.current.mutate(testData);

		await waitFor(
			() => expect(result.current.isSuccess).toBe(true),
			{
				timeout: 3000,
			},
		);

		// Verify two-phase deletion: first shrink blueprint, then delete
		expect(dbUpdate).toHaveBeenCalledTimes(2);

		// Phase 1: Remove large blueprintString to prevent TRIGGER_PAYLOAD_TOO_LARGE
		expect(dbUpdate).toHaveBeenNthCalledWith(
			1,
			mockRef,
			{
				"/blueprints/test-blueprint-id/blueprintString": null,
			},
		);

		// Phase 2: Delete blueprint and related data
		expect(dbUpdate).toHaveBeenNthCalledWith(
			2,
			mockRef,
			{
				"/blueprints/test-blueprint-id": null,
				"/users/test-author-id/blueprints/test-blueprint-id": null,
				"/users/test-author-id/collection/test-blueprint-id": null,
				"/blueprintSummaries/test-blueprint-id": null,
				"/byTag/tag1/test-blueprint-id": null,
				"/byTag/tag2/test-blueprint-id": null,
				"/byTag/tag3/test-blueprint-id": null,
			},
		);
	});

	it("should handle empty tags array", async () =>
	{
		const mockRef =
		{
			path: "mock-ref",
		};
		vi.mocked(ref).mockReturnValue(mockRef as any);
		vi.mocked(dbUpdate).mockResolvedValue(undefined);

		const {result} = renderHook(
			() => useDeleteBlueprint(),
			{
				wrapper,
			},
		);

		const testData =
		{
			id: "test-blueprint-id",
			authorId: "test-author-id",
			tags: [],
		};

		result.current.mutate(testData);

		await waitFor(
			() => expect(result.current.isSuccess).toBe(true),
			{
				timeout: 3000,
			},
		);

		// Verify two-phase deletion
		expect(dbUpdate).toHaveBeenCalledTimes(2);

		// Phase 1: Shrink blueprint
		expect(dbUpdate).toHaveBeenNthCalledWith(
			1,
			mockRef,
			{
				"/blueprints/test-blueprint-id/blueprintString": null,
			},
		);

		// Phase 2: Delete without tag paths
		expect(dbUpdate).toHaveBeenNthCalledWith(
			2,
			mockRef,
			{
				"/blueprints/test-blueprint-id": null,
				"/users/test-author-id/blueprints/test-blueprint-id": null,
				"/users/test-author-id/collection/test-blueprint-id": null,
				"/blueprintSummaries/test-blueprint-id": null,
			},
		);
	});

	it("should invalidate lastUpdatedDate queries on success", async () =>
	{
		vi.mocked(dbUpdate).mockResolvedValue(undefined);
		const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");

		const {result} = renderHook(
			() => useDeleteBlueprint(),
			{
				wrapper,
			},
		);

		result.current.mutate(
			{
				id: "test-id",
				authorId: "test-author",
				tags: [],
			},
		);

		await waitFor(
			() => expect(result.current.isSuccess).toBe(true),
			{
				timeout: 3000,
			},
		);

		expect(invalidateQueriesSpy).toHaveBeenCalledWith(
			{
				queryKey: ["blueprintSummaries", "orderByField", "lastUpdatedDate"],
			},
		);
	});

	it("should update user blueprints cache on success", async () =>
	{
		vi.mocked(dbUpdate).mockResolvedValue(undefined);

		// Set up existing user blueprints in cache
		const userBlueprintsKey = ["users", "userId", "test-author", "blueprints"];
		queryClient.setQueryData(
			userBlueprintsKey,
			{
				blueprint1: true,
				"test-id": true,
				blueprint3: true,
			},
		);

		const setQueryDataSpy = vi.spyOn(queryClient, "setQueryData");

		const {result} = renderHook(
			() => useDeleteBlueprint(),
			{
				wrapper,
			},
		);

		result.current.mutate(
			{
				id: "test-id",
				authorId: "test-author",
				tags: [],
			},
		);

		await waitFor(
			() => expect(result.current.isSuccess).toBe(true),
			{
				timeout: 3000,
			},
		);

		// Verify setQueryData was called for user blueprints
		expect(setQueryDataSpy).toHaveBeenCalledWith(
			userBlueprintsKey,
			{
				blueprint1: true,
				blueprint3: true,
			},
		);
	});

	it("should update tag caches on success", async () =>
	{
		vi.mocked(dbUpdate).mockResolvedValue(undefined);

		// Set up existing tag data in cache
		const tag1Key = ["byTag", "tag1"];
		const tag2Key = ["byTag", "tag2"];
		queryClient.setQueryData(
			tag1Key,
			{
				"test-id": true,
				"other-blueprint": true,
			},
		);
		queryClient.setQueryData(
			tag2Key,
			{
				"test-id": true,
				"another-blueprint": true,
			},
		);

		const setQueryDataSpy = vi.spyOn(queryClient, "setQueryData");

		const {result} = renderHook(
			() => useDeleteBlueprint(),
			{
				wrapper,
			},
		);

		result.current.mutate(
			{
				id: "test-id",
				authorId: "test-author",
				tags: ["tag1", "tag2"],
			},
		);

		await waitFor(
			() => expect(result.current.isSuccess).toBe(true),
			{
				timeout: 3000,
			},
		);

		// Verify setQueryData was called for tag updates
		expect(setQueryDataSpy).toHaveBeenCalledWith(
			tag1Key,
			{
				"other-blueprint": true,
			},
		);
		expect(setQueryDataSpy).toHaveBeenCalledWith(
			tag2Key,
			{
				"another-blueprint": true,
			},
		);
	});

	it("should remove blueprint queries from cache on success", async () =>
	{
		vi.mocked(dbUpdate).mockResolvedValue(undefined);
		const removeQueriesSpy = vi.spyOn(queryClient, "removeQueries");

		const {result} = renderHook(
			() => useDeleteBlueprint(),
			{
				wrapper,
			},
		);

		result.current.mutate(
			{
				id: "test-id",
				authorId: "test-author",
				tags: [],
			},
		);

		await waitFor(
			() => expect(result.current.isSuccess).toBe(true),
			{
				timeout: 3000,
			},
		);

		expect(removeQueriesSpy).toHaveBeenCalledWith(
			{
				queryKey: ["blueprints", "blueprintId", "test-id"],
			},
		);
		expect(removeQueriesSpy).toHaveBeenCalledWith(
			{
				queryKey: ["blueprintSummaries", "blueprintId", "test-id"],
			},
		);
	});

	it("should navigate to user profile on success", async () =>
	{
		vi.mocked(dbUpdate).mockResolvedValue(undefined);

		const {result} = renderHook(
			() => useDeleteBlueprint(),
			{
				wrapper,
			},
		);

		result.current.mutate(
			{
				id: "test-id",
				authorId: "test-author",
				tags: [],
			},
		);

		await waitFor(
			() => expect(result.current.isSuccess).toBe(true),
			{
				timeout: 3000,
			},
		);

		expect(navigateMock).toHaveBeenCalledWith(
			{
				to: "/user/$userId",
				params:
				{
					userId: "test-author",
				},
			},
		);
	});

	it("should handle database update failure", async () =>
	{
		const error = new Error("Database update failed");
		vi.mocked(dbUpdate).mockRejectedValue(error);

		const {result} = renderHook(
			() => useDeleteBlueprint(),
			{
				wrapper,
			},
		);

		result.current.mutate(
			{
				id: "test-id",
				authorId: "test-author",
				tags: [],
			},
		);

		await waitFor(() => expect(result.current.isError).toBe(true));

		expect(result.current.error).toBe(error);
		expect(navigateMock).not.toHaveBeenCalled();
	});

	it("should handle missing user blueprints cache gracefully", async () =>
	{
		vi.mocked(dbUpdate).mockResolvedValue(undefined);

		// Don't set any user blueprints in cache
		const {result} = renderHook(
			() => useDeleteBlueprint(),
			{
				wrapper,
			},
		);

		result.current.mutate(
			{
				id: "test-id",
				authorId: "test-author",
				tags: [],
			},
		);

		await waitFor(
			() => expect(result.current.isSuccess).toBe(true),
			{
				timeout: 3000,
			},
		);

		// Should complete successfully even without existing cache data
		expect(navigateMock).toHaveBeenCalledWith(
			{
				to: "/user/$userId",
				params:
				{
					userId: "test-author",
				},
			},
		);
	});

	it("should handle missing tag cache gracefully", async () =>
	{
		vi.mocked(dbUpdate).mockResolvedValue(undefined);

		// Don't set any tag data in cache
		const {result} = renderHook(
			() => useDeleteBlueprint(),
			{
				wrapper,
			},
		);

		result.current.mutate(
			{
				id: "test-id",
				authorId: "test-author",
				tags: ["tag1", "tag2"],
			},
		);

		await waitFor(
			() => expect(result.current.isSuccess).toBe(true),
			{
				timeout: 3000,
			},
		);

		// Should complete successfully even without existing tag cache data
		expect(navigateMock).toHaveBeenCalledWith(
			{
				to: "/user/$userId",
				params:
				{
					userId: "test-author",
				},
			},
		);
	});

	it("should provide loading states", async () =>
	{
		const resolvers: Array<() => void> = [];
		vi.mocked(dbUpdate).mockImplementation(
			() =>
				new Promise((resolve) =>
				{
					resolvers.push(resolve);
				}),
		);

		const {result} = renderHook(
			() => useDeleteBlueprint(),
			{
				wrapper,
			},
		);

		expect(result.current.isPending).toBe(false);

		result.current.mutate(
			{
				id: "test-id",
				authorId: "test-author",
				tags: [],
			},
		);

		// Wait for the mutation to start
		await waitFor(() => expect(result.current.isPending).toBe(true));

		// Resolve both promises (phase 1: shrink, phase 2: delete)
		await waitFor(() => expect(resolvers.length).toBeGreaterThanOrEqual(1));
		resolvers[0]?.();
		await waitFor(() => expect(resolvers.length).toBeGreaterThanOrEqual(2));
		resolvers[1]?.();

		await waitFor(
			() => expect(result.current.isSuccess).toBe(true),
			{
				timeout: 3000,
			},
		);

		expect(result.current.isPending).toBe(false);
	});

	describe("useDeleteBlueprint cache consistency", () =>
	{
		it("should maintain cache consistency across all related data structures", async () =>
		{
			vi.mocked(dbUpdate).mockResolvedValue(undefined);

			const blueprintId = "test-blueprint-id";
			const authorId = "test-author-id";
			const tags = ["combat", "logistics", "production"];

			// Set up cache spies to verify operations
			const setQueryDataSpy = vi.spyOn(queryClient, "setQueryData");
			const removeQueriesSpy = vi.spyOn(queryClient, "removeQueries");
			const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");

			// Cache user blueprints list
			const userBlueprintsKey = ["users", "userId", authorId, "blueprints"];
			queryClient.setQueryData(
				userBlueprintsKey,
				{
					"other-blueprint-1": true,
					[blueprintId]: true,
					"other-blueprint-2": true,
				},
			);

			// Cache tag data for each tag
			const tag1Key = ["byTag", "combat"];
			const tag2Key = ["byTag", "logistics"];
			const tag3Key = ["byTag", "production"];

			queryClient.setQueryData(
				tag1Key,
				{
					[blueprintId]: true,
					"other-blueprint-1": true,
					"other-blueprint-3": true,
				},
			);
			queryClient.setQueryData(
				tag2Key,
				{
					[blueprintId]: true,
					"other-blueprint-2": true,
				},
			);
			queryClient.setQueryData(
				tag3Key,
				{
					[blueprintId]: true,
				},
			);

			// Clear spies after setup to only track deletion operations
			setQueryDataSpy.mockClear();

			// Execute deletion
			const {result} = renderHook(
				() => useDeleteBlueprint(),
				{
					wrapper,
				},
			);

			result.current.mutate(
				{
					id: blueprintId,
					authorId,
					tags,
				},
			);

			await waitFor(
				() => expect(result.current.isSuccess).toBe(true),
				{
					timeout: 3000,
				},
			);

			// Verify cache operations were performed correctly
			expect(invalidateQueriesSpy).toHaveBeenCalledWith(
				{
					queryKey: ["blueprintSummaries", "orderByField", "lastUpdatedDate"],
				},
			);

			// Verify user blueprints cache was updated
			expect(setQueryDataSpy).toHaveBeenCalledWith(
				userBlueprintsKey,
				{
					"other-blueprint-1": true,
					"other-blueprint-2": true,
				},
			);

			// Verify tag caches were updated to remove the blueprint
			expect(setQueryDataSpy).toHaveBeenCalledWith(
				tag1Key,
				{
					"other-blueprint-1": true,
					"other-blueprint-3": true,
				},
			);
			expect(setQueryDataSpy).toHaveBeenCalledWith(
				tag2Key,
				{
					"other-blueprint-2": true,
				},
			);
			expect(setQueryDataSpy).toHaveBeenCalledWith(tag3Key, {});

			// Verify blueprint queries were removed from cache
			expect(removeQueriesSpy).toHaveBeenCalledWith(
				{
					queryKey: ["blueprints", "blueprintId", blueprintId],
				},
			);
			expect(removeQueriesSpy).toHaveBeenCalledWith(
				{
					queryKey: ["blueprintSummaries", "blueprintId", blueprintId],
				},
			);
		});

		it("should handle partial cache state gracefully", async () =>
		{
			vi.mocked(dbUpdate).mockResolvedValue(undefined);

			const blueprintId = "test-blueprint-id";
			const authorId = "test-author-id";
			const tags = ["combat", "logistics"];

			// Set up cache spies to verify operations
			const setQueryDataSpy = vi.spyOn(queryClient, "setQueryData");

			// Set up only partial cache data
			queryClient.setQueryData(
				["byTag", "combat"],
				{
					[blueprintId]: true,
					"other-blueprint": true,
				},
			);

			// Clear spy after setup
			setQueryDataSpy.mockClear();

			// No user blueprints cache
			// No individual blueprint cache
			// Only one tag cache

			const {result} = renderHook(
				() => useDeleteBlueprint(),
				{
					wrapper,
				},
			);

			result.current.mutate(
				{
					id: blueprintId,
					authorId,
					tags,
				},
			);

			await waitFor(
				() => expect(result.current.isSuccess).toBe(true),
				{
					timeout: 3000,
				},
			);

			// Verify the existing cache was updated correctly using spy
			expect(setQueryDataSpy).toHaveBeenCalledWith(
				["byTag", "combat"],
				{
					"other-blueprint": true,
				},
			);

			// Operation should complete successfully
			expect(result.current.isSuccess).toBe(true);
			expect(navigateMock).toHaveBeenCalledWith(
				{
					to: "/user/$userId",
					params:
					{
						userId: authorId,
					},
				},
			);
		});

		it("should maintain referential integrity across multiple cache entries", async () =>
		{
			vi.mocked(dbUpdate).mockResolvedValue(undefined);

			const blueprintId = "shared-blueprint-id";
			const authorId = "author-id";
			const tags = ["shared-tag"];

			// Set up cache spies to verify operations
			const setQueryDataSpy = vi.spyOn(queryClient, "setQueryData");

			// Set up cache where blueprint appears in multiple places
			const userBlueprints1 =
			{
				"blueprint-1": true,
				[blueprintId]: true,
				"blueprint-2": true,
			};
			const userBlueprints2 =
			{
				[blueprintId]: true,
				"other-blueprint": true,
			};
			const tagData =
			{
				[blueprintId]: true,
				"blueprint-1": true,
				"blueprint-2": true,
			};

			queryClient.setQueryData(["users", "userId", authorId, "blueprints"], userBlueprints1);
			queryClient.setQueryData(["users", "userId", "other-author", "blueprints"], userBlueprints2);
			queryClient.setQueryData(["byTag", "shared-tag"], tagData);

			// Clear spy after setup
			setQueryDataSpy.mockClear();

			const {result} = renderHook(
				() => useDeleteBlueprint(),
				{
					wrapper,
				},
			);

			result.current.mutate(
				{
					id: blueprintId,
					authorId,
					tags,
				},
			);

			await waitFor(
				() => expect(result.current.isSuccess).toBe(true),
				{
					timeout: 3000,
				},
			);

			// Verify only the correct user's blueprints list was updated using spy
			expect(setQueryDataSpy).toHaveBeenCalledWith(
				["users", "userId", authorId, "blueprints"],
				{
					"blueprint-1": true,
					"blueprint-2": true,
				},
			);

			// Verify tag data was updated correctly using spy
			expect(setQueryDataSpy).toHaveBeenCalledWith(
				["byTag", "shared-tag"],
				{
					"blueprint-1": true,
					"blueprint-2": true,
				},
			);

			// Verify other user's blueprints were NOT updated (spy should not have been called with other author)
			expect(setQueryDataSpy).not.toHaveBeenCalledWith(
				["users", "userId", "other-author", "blueprints"],
				expect.anything(),
			);
		});

		it("should handle edge case of blueprint in multiple tags with different cache states", async () =>
		{
			vi.mocked(dbUpdate).mockResolvedValue(undefined);

			const blueprintId = "multi-tag-blueprint";
			const authorId = "author-id";
			const tags = ["tag-with-cache", "tag-without-cache", "tag-empty"];

			// Set up cache spies to verify operations
			const setQueryDataSpy = vi.spyOn(queryClient, "setQueryData");

			// Set up user blueprints cache
			queryClient.setQueryData(
				["users", "userId", authorId, "blueprints"],
				{
					[blueprintId]: true,
					"user-blueprint-1": true,
					"user-blueprint-2": true,
				},
			);

			// Set up different cache states for different tags
			queryClient.setQueryData(
				["byTag", "tag-with-cache"],
				{
					[blueprintId]: true,
					"other-blueprint-1": true,
					"other-blueprint-2": true,
				},
			);

			// tag-without-cache has no cache entry
			// tag-empty has an empty cache
			queryClient.setQueryData(["byTag", "tag-empty"], {});

			// Clear spy after setup
			setQueryDataSpy.mockClear();

			const {result} = renderHook(
				() => useDeleteBlueprint(),
				{
					wrapper,
				},
			);

			result.current.mutate(
				{
					id: blueprintId,
					authorId,
					tags,
				},
			);

			await waitFor(
				() => expect(result.current.isSuccess).toBe(true),
				{
					timeout: 3000,
				},
			);

			// Verify user blueprints cache was updated
			expect(setQueryDataSpy).toHaveBeenCalledWith(
				["users", "userId", authorId, "blueprints"],
				{
					"user-blueprint-1": true,
					"user-blueprint-2": true,
				},
			);

			// Verify only cached tag with data was updated using spy
			expect(setQueryDataSpy).toHaveBeenCalledWith(
				["byTag", "tag-with-cache"],
				{
					"other-blueprint-1": true,
					"other-blueprint-2": true,
				},
			);

			// Verify setQueryData was called for both user blueprints and tag cache
			expect(setQueryDataSpy).toHaveBeenCalledTimes(2);

			// Missing cache and empty cache should not be updated based on the implementation
			// The hook only updates existing caches that contain the blueprint ID

			expect(result.current.isSuccess).toBe(true);
		});

		it("should ensure clean cache state after deletion", async () =>
		{
			vi.mocked(dbUpdate).mockResolvedValue(undefined);

			const blueprintId = "cleanup-test-blueprint";
			const authorId = "test-author";
			const tags = ["cleanup-tag"];

			// Set up cache with blueprint data
			const blueprint =
			{
				id: blueprintId,
				title: "Test",
			};
			const summary =
			{
				title: "Test",
				imgurId: "test",
			};

			queryClient.setQueryData(["blueprints", "blueprintId", blueprintId], blueprint);
			queryClient.setQueryData(["blueprintSummaries", "blueprintId", blueprintId], summary);

			// Verify data exists before deletion
			expect(queryClient.getQueryData(["blueprints", "blueprintId", blueprintId])).toBeDefined();
			expect(queryClient.getQueryData(["blueprintSummaries", "blueprintId", blueprintId])).toBeDefined();

			const {result} = renderHook(
				() => useDeleteBlueprint(),
				{
					wrapper,
				},
			);

			result.current.mutate(
				{
					id: blueprintId,
					authorId,
					tags,
				},
			);

			await waitFor(
				() => expect(result.current.isSuccess).toBe(true),
				{
					timeout: 3000,
				},
			);

			// Verify complete cleanup
			expect(queryClient.getQueryData(["blueprints", "blueprintId", blueprintId])).toBeUndefined();
			expect(queryClient.getQueryData(["blueprintSummaries", "blueprintId", blueprintId])).toBeUndefined();

			// Verify no stale references remain in cache
			const allQueryData = queryClient.getQueryCache().getAll();
			const blueprintReferences = allQueryData.filter((query) =>
				JSON.stringify(query.queryKey).includes(blueprintId),
			);

			// Should have no remaining references to the deleted blueprint
			expect(blueprintReferences).toHaveLength(0);
		});
	});

	describe("useDeleteBlueprint user page cache invalidation", () =>
	{
		it("should invalidate user blueprint queries when a blueprint is deleted", async () =>
		{
			vi.mocked(dbUpdate).mockResolvedValue(undefined);

			const blueprintId = "test-blueprint-id";
			const authorId = "test-author-id";
			const tags = ["combat", "logistics"];

			// Set up cache spies to verify operations
			const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");

			// Set up user blueprints cache
			const userBlueprintsKey = ["users", "userId", authorId, "blueprints"];
			queryClient.setQueryData(
				userBlueprintsKey,
				{
					"other-blueprint-1": true,
					[blueprintId]: true,
					"other-blueprint-2": true,
				},
			);

			// Execute deletion
			const {result} = renderHook(
				() => useDeleteBlueprint(),
				{
					wrapper,
				},
			);

			result.current.mutate(
				{
					id: blueprintId,
					authorId,
					tags,
				},
			);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			// Verify that user blueprint queries are invalidated
			// This is what's currently missing in the implementation
			expect(invalidateQueriesSpy).toHaveBeenCalledWith(
				{
					queryKey: ["users", "userId", authorId, "blueprints"],
				},
			);

			// Should also invalidate the general blueprintSummaries query
			expect(invalidateQueriesSpy).toHaveBeenCalledWith(
				{
					queryKey: ["blueprintSummaries", "orderByField", "lastUpdatedDate"],
				},
			);
		});

		it("should ensure UserGrid component refreshes data after blueprint deletion", async () =>
		{
			vi.mocked(dbUpdate).mockResolvedValue(undefined);

			const blueprintId = "grid-test-blueprint";
			const authorId = "grid-test-author";
			const tags = ["test-tag"];

			// Set up cache spies
			const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");

			// Simulate UserGrid having loaded data
			queryClient.setQueryData(
				["users", "userId", authorId, "blueprints"],
				{
					[blueprintId]: true,
					"blueprint-1": true,
					"blueprint-2": true,
				},
			);

			// Simulate individual blueprint summaries being cached
			queryClient.setQueryData(
				["blueprintSummaries", "blueprintId", blueprintId],
				{
					title: "To Be Deleted",
					imgurId: "test",
				},
			);
			queryClient.setQueryData(
				["blueprintSummaries", "blueprintId", "blueprint-1"],
				{
					title: "Blueprint 1",
					imgurId: "test1",
				},
			);
			queryClient.setQueryData(
				["blueprintSummaries", "blueprintId", "blueprint-2"],
				{
					title: "Blueprint 2",
					imgurId: "test2",
				},
			);

			// Execute deletion
			const {result} = renderHook(
				() => useDeleteBlueprint(),
				{
					wrapper,
				},
			);

			result.current.mutate(
				{
					id: blueprintId,
					authorId,
					tags,
				},
			);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			// Verify user blueprint list query is invalidated
			// This ensures UserGrid will refetch the updated list
			expect(invalidateQueriesSpy).toHaveBeenCalledWith(
				{
					queryKey: ["users", "userId", authorId, "blueprints"],
				},
			);

			// Verify the deleted blueprint's individual queries are cleaned up
			expect(queryClient.getQueryData(["blueprintSummaries", "blueprintId", blueprintId])).toBeUndefined();
		});

		it("should handle cross-user blueprint display consistency", async () =>
		{
			vi.mocked(dbUpdate).mockResolvedValue(undefined);

			const blueprintId = "shared-blueprint";
			const authorId = "original-author";
			const tags = ["shared"];

			// Set up cache spies
			const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");

			// Original author has the blueprint
			queryClient.setQueryData(
				["users", "userId", authorId, "blueprints"],
				{
					[blueprintId]: true,
					"other-blueprint": true,
				},
			);

			// Viewer is looking at author's page
			// This simulates the UserGrid component having fetched the author's blueprints
			queryClient.setQueryData(
				["users", "userId", authorId, "blueprints"],
				{
					[blueprintId]: true,
					"other-blueprint": true,
				},
			);

			// Execute deletion
			const {result} = renderHook(
				() => useDeleteBlueprint(),
				{
					wrapper,
				},
			);

			result.current.mutate(
				{
					id: blueprintId,
					authorId,
					tags,
				},
			);

			await waitFor(() => expect(result.current.isSuccess).toBe(true));

			// Should invalidate the author's blueprint list
			// This ensures any viewer of the author's page sees the updated list
			expect(invalidateQueriesSpy).toHaveBeenCalledWith(
				{
					queryKey: ["users", "userId", authorId, "blueprints"],
				},
			);
		});
	});
});
