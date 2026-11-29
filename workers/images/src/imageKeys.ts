// Where images live in R2: <prefix>/<id>/<size>. Everything is written under images/. Objects written before that
// prefix existed are under legacy-imgur/, named for the time when every image was a copy of one on Imgur, until
// prefixMigration.ts has copied them all.

export const imagePrefix = "images";
export const legacyImagePrefix = "legacy-imgur";

// In the order a reader tries them.
export const storagePrefixes = [imagePrefix, legacyImagePrefix] as const;

export const imageSizes = ["original", "thumbnail", "large"] as const;

export const imageKey = (imageId: string, size: (typeof imageSizes)[number]): string =>
	`${imagePrefix}/${imageId}/${size}`;
