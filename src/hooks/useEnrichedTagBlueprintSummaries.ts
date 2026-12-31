import type {UseQueryResult} from "@tanstack/react-query";
import {useMemo} from "react";
import type {EnrichedBlueprintSummary, RawBlueprintSummary} from "../schemas";
import {enrichBlueprintSummary} from "../utils/enrichBlueprintSummary";
import {useRawTagBlueprintSummaries} from "./useRawTagBlueprintSummaries";

/**
 * Enriches the data of each raw blueprint summary query, keeping every other property of the query
 * @param blueprintIds - The blueprint IDs to enrich, each a key of blueprintQueries
 * @param blueprintQueries - The raw blueprint summary queries by blueprint ID
 * @returns The enriched blueprint summary queries by blueprint ID
 */
export const enrichTagBlueprintQueries = (
	blueprintIds: string[],
	blueprintQueries: Record<string, UseQueryResult<RawBlueprintSummary | null, Error>>,
): Record<string, UseQueryResult<EnrichedBlueprintSummary, Error>> =>
{
	const enrichedQueries: Record<string, UseQueryResult<EnrichedBlueprintSummary, Error>> = {};

	for (const blueprintId of blueprintIds)
	{
		const rawQuery = blueprintQueries[blueprintId];

		enrichedQueries[blueprintId] =
		{
			...rawQuery,
			data: rawQuery.data ? enrichBlueprintSummary(rawQuery.data, blueprintId) : undefined,
		} as UseQueryResult<EnrichedBlueprintSummary, Error>;
	}

	return enrichedQueries;
};

/**
 * Hook to fetch tag data and then load all enriched blueprint summaries associated with that tag
 * @param tagId - The tag ID to fetch blueprints for (normalized without slashes)
 * @returns The enriched blueprint summaries query results
 */
export const useEnrichedTagBlueprintSummaries = (tagId: string) =>
{
	const rawResult = useRawTagBlueprintSummaries(tagId);

	const enrichedBlueprintQueries = useMemo(
		() => enrichTagBlueprintQueries(rawResult.blueprintIds, rawResult.blueprintQueries),
		[rawResult.blueprintQueries, rawResult.blueprintIds],
	);

	return {
		...rawResult,
		blueprintQueries: enrichedBlueprintQueries,
	};
};
