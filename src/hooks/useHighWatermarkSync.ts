import {useQuery, useQueryClient} from "@tanstack/react-query";
import {useCallback} from "react";
import {fetchSummariesNewerThan} from "../api/firebase";
import {getHighWatermark, updateHighWatermark} from "../localStorage";
import type {RawBlueprintSummary} from "../schemas";

const HIGH_WATERMARK_CHECK_INTERVAL = 5 * 60 * 1000; // 5 minutes
const HIGH_WATERMARK_STALE_TIME = 2 * 60 * 1000; // 2 minutes

export const useHighWatermarkSync = () =>
{
	const queryClient = useQueryClient();

	const checkForNewBlueprints = useCallback(async (): Promise<RawBlueprintSummary[]> =>
	{
		const watermark = getHighWatermark();

		if (!watermark)
		{
			// Silent skip when no watermark exists
			return [];
		}

		const newSummaries = await fetchSummariesNewerThan(watermark.lastUpdatedDate);

		if (newSummaries.length > 0)
		{
			const latestDate = Math.max(
				...newSummaries
					.map((summary) => summary.lastUpdatedDate)
					.filter((date): date is number => date !== undefined),
			);

			if (latestDate > watermark.lastUpdatedDate)
			{
				updateHighWatermark(latestDate);
			}

			// Prefix of the useRawPaginatedSummaries key, so it matches the listing at every pageSize
			queryClient.invalidateQueries(
				{
					queryKey: ["blueprintSummaries", "orderByField", "lastUpdatedDate"],
				},
			);
		}

		return newSummaries;
	}, [queryClient]);

	return useQuery(
		{
			queryKey: ["highWatermarkSync"],
			queryFn: checkForNewBlueprints,
			refetchInterval: HIGH_WATERMARK_CHECK_INTERVAL,
			staleTime: HIGH_WATERMARK_STALE_TIME,
			retry: 3,
			retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),
			refetchOnMount: true,
			refetchOnWindowFocus: false,
		},
	);
};
