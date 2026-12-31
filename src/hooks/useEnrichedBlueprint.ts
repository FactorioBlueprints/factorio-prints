import {useMemo} from "react";
import type {EnrichedBlueprint, EnrichedBlueprintSummary, RawBlueprint} from "../schemas";
import enrichBlueprint from "../utils/enrichBlueprint";
import useRawBlueprint from "./useRawBlueprint";

/**
 * Enriches the data of a raw blueprint query
 * @param rawBlueprint - The query's data, missing until the query has loaded a blueprint
 * @param blueprintId - The blueprint ID the data belongs to
 * @param blueprintSummary - The blueprint's summary, whose title, image and counts override the raw blueprint's
 * @returns The enriched blueprint, or undefined when there is no data
 */
export const enrichBlueprintQueryData = (
	rawBlueprint: RawBlueprint | null | undefined,
	blueprintId: string,
	blueprintSummary: EnrichedBlueprintSummary | null,
): EnrichedBlueprint | null | undefined =>
{
	if (!rawBlueprint) return undefined;

	return enrichBlueprint(rawBlueprint, blueprintId, blueprintSummary);
};

export const useEnrichedBlueprint = (blueprintId: string, blueprintSummary: EnrichedBlueprintSummary | null) =>
{
	const rawBlueprintQuery = useRawBlueprint(blueprintId, blueprintSummary);

	const enrichedData = useMemo(
		() => enrichBlueprintQueryData(rawBlueprintQuery.data, blueprintId, blueprintSummary),
		[rawBlueprintQuery.data, blueprintId, blueprintSummary],
	);

	return {
		...rawBlueprintQuery,
		data: enrichedData,
	};
};
