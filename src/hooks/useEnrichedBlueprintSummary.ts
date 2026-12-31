import {useMemo} from "react";
import type {EnrichedBlueprintSummary, RawBlueprintSummary} from "../schemas";
import {enrichBlueprintSummary} from "../utils/enrichBlueprintSummary";
import {useRawBlueprintSummary} from "./useRawBlueprintSummary";

/**
 * Enriches the data of a raw blueprint summary query
 * @param rawBlueprintSummary - The query's data, missing until the query has loaded a summary
 * @param blueprintId - The blueprint ID the summary belongs to
 * @returns The enriched blueprint summary, or null when there is no data
 */
export const enrichBlueprintSummaryQueryData = (
	rawBlueprintSummary: RawBlueprintSummary | null | undefined,
	blueprintId: string,
): EnrichedBlueprintSummary | null =>
{
	if (!rawBlueprintSummary) return null;

	return enrichBlueprintSummary(rawBlueprintSummary, blueprintId);
};

/**
 * Hook to fetch and enrich a blueprint summary by ID
 * @param blueprintId - The blueprint ID to fetch
 * @returns React Query result with enriched blueprint summary data
 */
export const useEnrichedBlueprintSummary = (blueprintId: string) =>
{
	const rawBlueprintSummaryQuery = useRawBlueprintSummary(blueprintId);

	return {
		...rawBlueprintSummaryQuery,
		data: useMemo(
			() => enrichBlueprintSummaryQueryData(rawBlueprintSummaryQuery.data, blueprintId),
			[rawBlueprintSummaryQuery.data, blueprintId],
		),
	};
};
