// factorio.school's API is renaming a blueprint's imgurImage {imgurId, imgurType, deleteHash} to
// image {id, contentType, imgurDeleteHash}. A browser tab can stay open across a deploy, so this bundle must work
// against the API both before and after the rename: it reads either shape, and sends an edit back in the shape
// the server sent. Once the server has used the new names for long enough, the old ones can be removed here.

export interface BlueprintImage {
	id: string;
	contentType: string;
}

export interface LegacyImgurImage {
	imgurId: string;
	imgurType: string;
}

export interface UploadedImage extends BlueprintImage {
	imgurDeleteHash: string;
	height: number;
	width: number;
}

export interface WithEitherImage {
	image?: BlueprintImage;
	imgurImage?: LegacyImgurImage;
}

export function blueprintImage(blueprint: WithEitherImage | undefined): BlueprintImage | undefined {
	if (blueprint?.image) {
		return {id: blueprint.image.id, contentType: blueprint.image.contentType};
	}
	if (blueprint?.imgurImage) {
		return {id: blueprint.imgurImage.imgurId, contentType: blueprint.imgurImage.imgurType};
	}
	return undefined;
}

export function uploadedImageFields(
	loaded: WithEitherImage | undefined,
	upload: UploadedImage,
): {image: UploadedImage} | {imgurImage: LegacyImgurImage & {deleteHash: string; height: number; width: number}} {
	if (loaded?.image) {
		return {image: upload};
	}
	return {
		imgurImage: {
			imgurId: upload.id,
			imgurType: upload.contentType,
			deleteHash: upload.imgurDeleteHash,
			height: upload.height,
			width: upload.width,
		},
	};
}
