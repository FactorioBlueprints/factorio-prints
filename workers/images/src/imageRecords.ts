// Everything known about an image is a row in the `image` table of the factorio-prints D1 database; R2 holds only
// the bytes. The blueprints Worker owns that table and also writes to it: saving a blueprint records its image's id,
// type, dimensions and Imgur delete hash. This Worker adds what only it knows: who uploaded the image, its size in
// bytes and its hash. A row is never changed in place. A change closes the row at system_to and opens a new one.

export interface ImageRecord
{
	readonly id: string;
	readonly uploadedById: string | null;
	readonly contentType: string;
	readonly byteSize: number;
	readonly sha256: string;
	// Unknown for an image whose bytes were never measured; the row a blueprint made is used, or 0.
	readonly width: number | null;
	readonly height: number | null;
	readonly imgurDeleteHash: string | null;
	readonly recordedAt: number;
}

const openEnded = 253402300799999;

// An image already recorded with its hash is left alone, so a copy that is tried again records nothing new. A row
// that a saved blueprint made, which has no hash, is closed, and its delete hash and dimensions carry over.
export const recordImage = async (database: D1Database, image: ImageRecord): Promise<void> =>
{
	const {id, recordedAt} = image;
	await database.batch([
		database
			.prepare(
				`UPDATE image SET system_to = ?
				WHERE id = ? AND system_to = ? AND sha256 IS NULL AND system_from < ?`,
			)
			.bind(recordedAt, id, openEnded, recordedAt),
		database
			.prepare(
				`INSERT INTO image
					(id, system_from, uploaded_by_id, content_type, height, width, byte_size, sha256, imgur_delete_hash)
				SELECT ?, ?,
					COALESCE(?, (SELECT uploaded_by_id FROM image WHERE id = ? AND system_to = ?)),
					?,
					COALESCE(?, (SELECT height FROM image WHERE id = ? AND system_to = ?), 0),
					COALESCE(?, (SELECT width FROM image WHERE id = ? AND system_to = ?), 0),
					?, ?,
					COALESCE(?, (SELECT imgur_delete_hash FROM image WHERE id = ? AND system_to = ?))
				WHERE NOT EXISTS (SELECT 1 FROM image WHERE id = ? AND system_to = ?)`,
			)
			.bind(
				id,
				recordedAt,
				image.uploadedById,
				id,
				recordedAt,
				image.contentType,
				image.height,
				id,
				recordedAt,
				image.width,
				id,
				recordedAt,
				image.byteSize,
				image.sha256,
				image.imgurDeleteHash,
				id,
				recordedAt,
				id,
				openEnded,
			),
	]);
};

// A deleted image keeps its row, closed at the time it was deleted.
export const retireImage = async (database: D1Database, imageId: string, retiredAt: number): Promise<void> =>
{
	await database
		.prepare("UPDATE image SET system_to = ? WHERE id = ? AND system_to = ?")
		.bind(retiredAt, imageId, openEnded)
		.run();
};
