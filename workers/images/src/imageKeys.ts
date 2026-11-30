// Where images live in R2: images/<id>/<size>.

const imagePrefix = "images";
export const imageSizes = ["original", "thumbnail", "large"] as const;

export const imageKey = (imageId: string, size: (typeof imageSizes)[number]): string =>
	`${imagePrefix}/${imageId}/${size}`;
