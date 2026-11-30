import {blueprintImage, uploadedImageFields} from './blueprintImage';

const upload = {id: 'alice10', contentType: 'image/png', imgurDeleteHash: 'hash', height: 3, width: 4};

describe('blueprintImage', () => {
	it.each([
		['image', {image: {id: 'alice10', contentType: 'image/png'}}],
		['imgurImage', {imgurImage: {imgurId: 'alice10', imgurType: 'image/png'}}],
	])('reads a blueprint whose image arrives as %s', (_name, blueprint) => {
		expect(blueprintImage(blueprint)).toStrictEqual({id: 'alice10', contentType: 'image/png'});
	});

	it('has no image for a blueprint without one, or no blueprint', () => {
		expect([blueprintImage({}), blueprintImage(undefined)]).toStrictEqual([undefined, undefined]);
	});
});

describe('uploadedImageFields', () => {
	it('names a new upload the way the server named the image it sent', () => {
		expect([
			uploadedImageFields({image: {id: 'old', contentType: 'image/png'}}, upload),
			uploadedImageFields({imgurImage: {imgurId: 'old', imgurType: 'image/png'}}, upload),
		]).toStrictEqual([
			{image: upload},
			{imgurImage: {imgurId: 'alice10', imgurType: 'image/png', deleteHash: 'hash', height: 3, width: 4}},
		]);
	});
});
