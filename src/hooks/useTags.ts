import {type UseQueryOptions, useQuery} from "@tanstack/react-query";
import {useMemo} from "react";
import {z} from "zod";
import {fetchTags} from "../api/firebase";

const tagCategorySchema = z.record(z.string(), z.array(z.string()));

type TagHierarchy = z.infer<typeof tagCategorySchema>;

const buildTagOptions = (tagHierarchy: TagHierarchy): string[] =>
{
	const result: string[] = [];

	try
	{
		tagCategorySchema.parse(tagHierarchy);

		Object.entries(tagHierarchy).forEach(([category, tags]) =>
		{
			tags.forEach((tag) =>
			{
				result.push(`/${category}/${tag}/`);
			});
		});
	}
	catch
	{
		throw new Error("Tag hierarchy has unexpected format");
	}

	return result;
};

export const tagsQueryOptions: UseQueryOptions<TagHierarchy, Error> =
{
	queryKey: ["tags"],
	queryFn: fetchTags,
	// Only an admin changes /tags, by running `just firebase-set-tags`.
	staleTime: 24 * 60 * 60 * 1000,
	placeholderData: {},
};

export const useTags = () =>
{
	const tagsQuery = useQuery(tagsQueryOptions);

	const {data} = tagsQuery;

	const processedData = useMemo(() =>
	{
		if (!data)
		{
			return {
				tagHierarchy: {},
				tags: [],
			};
		}
		const tags = buildTagOptions(data);
		return {
			tagHierarchy: data,
			tags,
		};
	}, [data]);

	return {
		...tagsQuery,
		data: processedData,
	};
};
