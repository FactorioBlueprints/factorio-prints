import Image from 'react-bootstrap/Image';

import buildImageUrl from '../../helpers/buildImageUrl';
import useBlueprint from '../../hooks/useBlueprint';

interface ImgurThumbnailProps {
	blueprintKey: string;
}

function ImgurThumbnail({blueprintKey}: ImgurThumbnailProps) {
	const result = useBlueprint(blueprintKey);
	const image = result.data?.data?.image;

	if (!image) {
		return <div className="border-warning">{'Error loading imgur image.'}</div>;
	}

	const thumbnail = buildImageUrl(image.id, image.contentType, 'l');
	return (
		<a
			href={buildImageUrl(image.id, image.contentType, '')}
			target="_blank"
			rel="noopener noreferrer"
		>
			<Image
				thumbnail
				className="border-warning"
				src={thumbnail}
				referrerPolicy="no-referrer"
			/>
		</a>
	);
}

export default ImgurThumbnail;
