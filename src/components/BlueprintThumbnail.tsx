import {faHeart} from '@fortawesome/free-solid-svg-icons';
import {FontAwesomeIcon} from '@fortawesome/react-fontawesome';

import {useQueryClient} from '@tanstack/react-query';
import Card from 'react-bootstrap/Card';
import OverlayTrigger from 'react-bootstrap/OverlayTrigger';
import Tooltip from 'react-bootstrap/Tooltip';
import {Link} from 'react-router-dom';

import NoAvailableImage from '../gif/No_available_image.gif';
import {blueprintImage} from '../helpers/blueprintImage';
import buildImageUrl from '../helpers/buildImageUrl';
import useAuthored from '../hooks/useAuthored';
import useFavorites from '../hooks/useFavorites';
import type {BlueprintSummary} from '../propTypes/BlueprintSummaryProjection';
import RichText from './core/RichText';
import {DOMErrorBoundary} from './error-boundaries';

interface BlueprintThumbnailProps {
	blueprintSummary: BlueprintSummary;
}

function BlueprintThumbnail({blueprintSummary}: BlueprintThumbnailProps) {
	const {key, title, voteSummary} = blueprintSummary;
	const image = blueprintImage(blueprintSummary);
	const numberOfUpvotes = voteSummary?.numberOfUpvotes;

	const queryClient = useQueryClient();
	if (voteSummary === undefined) {
		console.log('BlueprintThumbnail clearing the query cache');
		queryClient.clear();
	}

	const {isSuccess, data} = useFavorites();
	const authoredResult = useAuthored();

	const mine = authoredResult.isSuccess && authoredResult.data.includes(key);
	const favorite = isSuccess && data.includes(key);

	const tooltip = <Tooltip>{title}</Tooltip>;
	const imageUrl = image ? buildImageUrl(image.id, image.contentType, 'b') : NoAvailableImage;

	const mineStyle = mine ? 'text-warning' : 'text-default';
	const favoriteStyle = favorite ? 'text-warning' : 'text-default';

	return (
		<DOMErrorBoundary>
			<Card
				className="blueprint-thumbnail col-auto"
				style={{width: '11rem', backgroundColor: '#1c1e22'}}
			>
				<Link to={`/view/${key}`}>
					<Card.Img
						variant="top"
						src={imageUrl}
						referrerPolicy="no-referrer"
					/>
				</Link>
				<p className="truncate p-1">
					<span className="mr-1">
						{`${numberOfUpvotes}`} <span className="sr-only">favorites</span>
					</span>
					<span className={favoriteStyle}>
						{/* TODO: This heart should be a toggle button */}
						<FontAwesomeIcon
							icon={faHeart}
							className="text-error"
						/>
					</span>
					{'  '}
					<OverlayTrigger
						placement="bottom"
						overlay={tooltip}
					>
						<Link to={`/view/${key}`}>
							<span className={mineStyle}>
								<RichText
									text={title}
									className=""
									inline
								/>
							</span>
						</Link>
					</OverlayTrigger>
				</p>
			</Card>
		</DOMErrorBoundary>
	);
}

export default BlueprintThumbnail;
