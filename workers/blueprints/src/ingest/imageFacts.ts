import {images} from "../tables.ts";
import {type Database, findCurrent} from "../temporal/temporal.ts";
import type {ImageRow} from "./rows.ts";

/**
 * A blueprint carries its image's id, type, dimensions and delete hash. Who uploaded the image, its size in bytes and
 * its hash are known only to the image Worker, which writes them to the same row, so they are kept from the stored row.
 */
export const keepStoredImageFacts = async (db: Database, image: ImageRow): Promise<ImageRow> =>
{
	const stored = await findCurrent(
		db,
		images,
		{
			id: image.id,
		},
	);
	return {
		...image,
		uploadedById: stored?.uploadedById ?? null,
		byteSize: stored?.byteSize ?? null,
		sha256: stored?.sha256 ?? null,
	};
};
