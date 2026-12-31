import type {UseQueryResult} from "@tanstack/react-query";
import {useMemo} from "react";
import type {EnrichedBlueprintSummary, RawBlueprintSummary} from "../schemas";
import {enrichBlueprintSummary} from "../utils/enrichBlueprintSummary";
import useRawBlueprintSummaries from "./useRawBlueprintSummaries";

/**
 * Enriches the blueprint summary of every query that succeeded with data
 * @param queriesByKey - The raw blueprint summary queries by blueprint ID
 * @returns The enriched blueprint summaries, in the order of the queries
 */
export const enrichBlueprintSummaryQueries = (
	queriesByKey: Record<string, UseQueryResult<RawBlueprintSummary | null, Error>>,
): (EnrichedBlueprintSummary | null)[] =>
	Object.entries(queriesByKey)
		.filter(([, query]) => query.isSuccess && query.data)
		.map(([blueprintId, query]) => enrichBlueprintSummary(query.data!, blueprintId));

/**
 * Hook to fetch and enrich multiple blueprint summaries by their IDs
 * @param blueprintsData - Object with blueprint IDs as keys
 * @param blueprintsSuccess - Whether the parent query was successful
 * @returns Object containing queriesByKey and an array of enriched summaries
 */
const useEnrichedBlueprintSummaries = (
	blueprintsData: Record<string, boolean> | null | undefined,
	blueprintsSuccess: boolean,
):
{
	queriesByKey: Record<string, UseQueryResult<RawBlueprintSummary | null, Error>>;
	blueprintSummaries: (EnrichedBlueprintSummary | null)[];
	rawBlueprintSummaries: RawBlueprintSummary[];
} =>
{
	const {queriesByKey, rawBlueprintSummaries} = useRawBlueprintSummaries(blueprintsData, blueprintsSuccess);

	const blueprintSummaries = useMemo(() => enrichBlueprintSummaryQueries(queriesByKey), [queriesByKey]);

	return {
		queriesByKey,
		blueprintSummaries,
		rawBlueprintSummaries,
	};
};

export default useEnrichedBlueprintSummaries;
