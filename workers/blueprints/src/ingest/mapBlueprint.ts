// Port of the reference converter's blueprint mapping: the blueprint, its private node, its thumbnails and the
// merge of duplicate images.
import type {RealtimeBlueprint, RealtimeBlueprintPrivate} from "./realtime.ts";
import type {BlueprintRows, BlueprintTagRow, ImageRow} from "./rows.ts";
import {parseTag} from "./tags.ts";

const MAX_TITLE_LENGTH = 512;
const MAX_DESCRIPTION_LENGTH = 262_144;

export interface BlueprintContext
{
	/** `/blueprintsPrivate/<key>`, which overrides the private fields stored on the blueprint itself. */
	blueprintPrivate?: RealtimeBlueprintPrivate | null;
	/** `/thumbnails/<key>`, used only when neither the blueprint nor its private node has a thumbnail. */
	thumbnail?: string | null;
}

/**
 * Lowercase hex SHA-256 of the UTF-8 bytes: the digest key of the blueprint string in R2 and `blueprint_string`.
 * factorio.school's history database still keys by SHA-1 until it migrates its keys.
 */
const sha256Hex = async (text: string): Promise<string> =>
{
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

const truncate = (text: string, maxLength: number) => (text.length > maxLength ? text.slice(0, maxLength) : text);

const mapTitle = (title: string | null | undefined) =>
	title === null || title === undefined || title === "" ? "Untitled" : truncate(title, MAX_TITLE_LENGTH);

const mapTags = (key: string, tags: RealtimeBlueprint["tags"]): BlueprintTagRow[] =>
{
	const rows = new Map<string, BlueprintTagRow>();
	for (const raw of Object.values(tags ?? {}))
	{
		const parsed = parseTag(raw);
		if (parsed !== undefined)
		{
			rows.set(
				`${parsed.category}/${parsed.name}`,
				{
					blueprintKey: key,
					tagCategory: parsed.category,
					tagName: parsed.name,
				},
			);
		}
	}
	return [...rows.values()];
};

/**
 * Maps one `/blueprints/<key>` node to its rows, or `undefined` when it has no blueprint string, which the converter
 * skips as invalid. The string itself goes to R2; only its SHA-256 is referenced here.
 */
export const mapBlueprint = async (
	key: string,
	realtime: RealtimeBlueprint,
	context: BlueprintContext,
): Promise<BlueprintRows | undefined> =>
{
	const blueprintString = realtime.blueprintString;
	if (blueprintString === null || blueprintString === undefined)
	{
		return undefined;
	}

	const authorId = realtime.authorId ?? realtime.author?.userId;
	const createdOn = realtime.createdDate;
	const image = realtime.image;
	if (!authorId || createdOn === null || createdOn === undefined || !image?.type)
	{
		throw new Error(`Blueprint ${key} has no author, created date or image type`);
	}

	let firebaseImageUrl = realtime.imageUrl ?? null;
	let fileName = realtime.fileName ?? null;
	let thumbnailData = realtime.thumbnail ?? null;
	let deleteHash = image.deletehash ?? null;

	// The private node wins for the image URL even when it lacks one, as in the reference converter. Its delete hash
	// wins only when present: the reference converter cleared the hash otherwise, which made the image undeletable.
	const blueprintPrivate = context.blueprintPrivate;
	if (blueprintPrivate)
	{
		fileName = blueprintPrivate.fileName ?? fileName;
		firebaseImageUrl = blueprintPrivate.imageUrl ?? null;
		thumbnailData ??= blueprintPrivate.thumbnail ?? null;
		deleteHash = blueprintPrivate.deletehash ?? deleteHash;
	}
	if (context.thumbnail !== null && context.thumbnail !== undefined && !thumbnailData)
	{
		thumbnailData = context.thumbnail;
	}

	const audit =
	{
		createdById: authorId,
		createdOn,
		lastUpdatedById: authorId,
	};

	return {
		blueprint:
		{
			key,
			imageId: image.id,
			blueprintStringSha: await sha256Hex(blueprintString),
			...audit,
			title: mapTitle(realtime.title),
			descriptionMarkdown: truncate(
				realtime.descriptionMarkdown ?? "TODO: Add description",
				MAX_DESCRIPTION_LENGTH,
			),
		},
		blueprintVersion:
		{
			key,
			...audit,
		},
		blueprintTags: mapTags(key, realtime.tags),
		blueprintPrivateData:
		{
			key,
			firebaseImageUrl,
			thumbnailData,
			fileName,
		},
		image:
		{
			id: image.id,
			contentType: image.type,
			imgurDeleteHash: deleteHash,
			height: image.height ?? 0,
			width: image.width ?? 0,
		},
	};
};

/**
 * Collapses images that several blueprints share into one row per image id. The first occurrence wins, and later
 * ones only fill its missing delete hash and type and its zero dimensions.
 */
export const mergeImages = (images: readonly ImageRow[]): ImageRow[] =>
{
	const merged = new Map<string, ImageRow>();
	for (const image of images)
	{
		const first = merged.get(image.id);
		if (first === undefined)
		{
			merged.set(
				image.id,
				{
					...image,
				},
			);
			continue;
		}
		first.imgurDeleteHash ??= image.imgurDeleteHash;
		if (!first.height && image.height)
		{
			first.height = image.height;
		}
		if (!first.width && image.width)
		{
			first.width = image.width;
		}
		first.contentType ??= image.contentType;
	}
	return [...merged.values()];
};
