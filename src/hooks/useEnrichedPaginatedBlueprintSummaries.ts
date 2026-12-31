import {useMemo} from "react";
import type {EnrichedPaginatedBlueprintSummaries, RawPaginatedBlueprintSummaries} from "../schemas";
import {validateEnrichedPaginatedBlueprintSummaries} from "../schemas";
import {enrichPaginatedBlueprintSummaries} from "../utils/enrichPaginatedBlueprintSummaries";
import {useRawPaginatedBlueprintSummaries} from "./useRawPaginatedBlueprintSummaries";

/**
 * Enriches the data of a raw paginated blueprint summaries query
 * @param rawPaginatedBlueprintSummaries - The query's data, with the { pages, pageParams } structure of useInfiniteQuery
 * @returns The enriched and validated pages, or null when there is no data
 */
export const enrichPaginatedBlueprintSummariesQueryData = (
	rawPaginatedBlueprintSummaries: RawPaginatedBlueprintSummaries | null | undefined,
): EnrichedPaginatedBlueprintSummaries | null =>
{
	if (!rawPaginatedBlueprintSummaries) return null;

	const enriched = enrichPaginatedBlueprintSummaries(rawPaginatedBlueprintSummaries);

	// Strict validation to catch any issues
	const validated = validateEnrichedPaginatedBlueprintSummaries(enriched);
	return validated ?? null;
};

/**
 * Hook to fetch and enrich paginated blueprint summaries
 * @param pageSize - The number of items per page
 * @param orderByField - The field to order the results by
 * @returns React Query result with enriched paginated blueprint summaries
 */
export const useEnrichedPaginatedBlueprintSummaries = (pageSize = 60, orderByField = "lastUpdatedDate") =>
{
	const rawPaginatedQuery = useRawPaginatedBlueprintSummaries(pageSize, orderByField);

	const enrichedData = useMemo(
		() => enrichPaginatedBlueprintSummariesQueryData(rawPaginatedQuery.data),
		[rawPaginatedQuery.data],
	);

	return {
		...rawPaginatedQuery,
		data: enrichedData,
	};
};
