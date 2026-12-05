import {faArrowLeft, faBan, faSave, faTrash} from '@fortawesome/free-solid-svg-icons';
import {FontAwesomeIcon} from '@fortawesome/react-fontawesome';
import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {AxiosError, AxiosResponse} from 'axios';
import axios from 'axios';
import classNames from 'classnames';
import type {User} from 'firebase/auth';
import type {UploadTask, UploadTaskSnapshot} from 'firebase/storage';
import {getDownloadURL, getStorage, ref, uploadBytesResumable} from 'firebase/storage';
import update from 'immutability-helper';
import difference from 'lodash/difference';
import isArray from 'lodash/isArray';
import isEmpty from 'lodash/isEmpty';
import some from 'lodash/some';
import React, {useContext, useState} from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import ButtonToolbar from 'react-bootstrap/ButtonToolbar';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';
import FormControl from 'react-bootstrap/FormControl';
import Modal from 'react-bootstrap/Modal';
import ProgressBar from 'react-bootstrap/ProgressBar';
import Row from 'react-bootstrap/Row';
import type {FileRejection} from 'react-dropzone';
// TODO 2022-05-24: Consider switching from the component style to the hook style for react-dropzone
import Dropzone from 'react-dropzone';
import {ErrorBoundary} from 'react-error-boundary';
import {useNavigate, useParams} from 'react-router-dom';
import type {MultiValue} from 'react-select';
import Select from 'react-select';
import Blueprint from '../Blueprint';
import {app} from '../base';
import UserContext from '../context/userContext';
import noImageAvailable from '../gif/No_available_image.gif';
import {
	blueprintImage,
	type LegacyImgurImage,
	type UploadedImage,
	uploadedImageFields,
} from '../helpers/blueprintImage';
import buildImageUrl from '../helpers/buildImageUrl';
import generateTagSuggestions from '../helpers/generateTagSuggestions';
import scaleImage from '../helpers/ImageScaler';
import renderMarkdown from '../helpers/renderMarkdown';
import useBlueprint from '../hooks/useBlueprint';
import useBlueprintStringSha from '../hooks/useBlueprintStringSha';
import useIsModerator from '../hooks/useIsModerator';
import useTagOptions, {type TagOption} from '../hooks/useTagOptions';
import type {BlueprintDetailsTag} from '../propTypes/BlueprintDetailsProjection';
import type {ImageProjection} from '../propTypes/ImageProjection';
import ErrorFallback, {reportErrorToSentry} from './ErrorFallback';
import BlueprintStringControl from './edit/BlueprintStringControl';

import LoadingIcon from './LoadingIcon';
import NoMatch from './NoMatch';
import PageHeader from './PageHeader';
import TagSuggestionButton from './TagSuggestionButton';

interface BlueprintVersion {
	number: number;
}

interface BlueprintAuthor {
	userId: string;
	displayName: string;
}

interface BlueprintStringRef {
	sha?: string;
	blueprintString?: string;
}

interface BlueprintData {
	key?: string;
	title: string;
	descriptionMarkdown: string;
	image?: ImageProjection | UploadedImage;
	imgurImage?: LegacyImgurImage;
	tags: BlueprintDetailsTag[];
	author: BlueprintAuthor;
	version: BlueprintVersion;
	blueprintString?: BlueprintStringRef;
	privateData?: {
		fileName: string;
		thumbnailData: string;
		firebaseImageUrl: string;
	};
}

interface EditBlueprintParams {
	user: User;
	blueprintKey: string;
	blueprint: BlueprintData;
}

interface ImgurUploadResponse {
	id: string;
	imgurDeleteHash: string;
	contentType: string;
	height: number;
	width: number;
}

interface MutationError extends AxiosError {
	response?: AxiosResponse<{message?: string} | string[]>;
}

interface DecodedBlueprint {
	blueprint?: {
		label?: string;
		icons?: unknown[];
	};
	blueprint_book?: {
		blueprints?: Array<{
			blueprint?: {
				label?: string;
			};
		}>;
	};
}

const imgurHeaders = {
	Accept: 'application/json',
	'Content-Type': 'application/json',
	Authorization: 'Client-ID 46a3f144b6a0882',
};

function convertTagOptionToTag(selectedTag: TagOption): BlueprintDetailsTag {
	const [category, name] = selectedTag.value.split('/');
	return {tag: {category, name}};
}

const editBlueprint = async ({user, blueprintKey, blueprint}: EditBlueprintParams): Promise<AxiosResponse> => {
	console.log({user, blueprintKey, blueprint});
	const idToken = await user.getIdToken();
	return axios.patch(`${process.env.REACT_APP_REST_URL}/api/blueprint/${blueprintKey}`, blueprint, {
		headers: {
			Authorization: `Bearer ${idToken}`,
		},
	});
};

function EfficientEditBlueprint() {
	const {user} = useContext(UserContext);
	const isModerator = useIsModerator();

	const navigate = useNavigate();
	const mutation = useMutation({
		mutationFn: editBlueprint,
		onSuccess: (data: AxiosResponse) => {
			queryClient.setQueryData(queryKey, data);
			navigate(`/view/${blueprintKey}`);
		},
		onError: (error: MutationError, _variables, _context) => {
			console.log({error, variables: _variables, context: _context});
			const responseData = error.response?.data;
			if (responseData && typeof responseData === 'object' && 'message' in responseData && responseData.message) {
				setSubmissionErrors([responseData.message]);
			} else if (isArray(responseData)) {
				setSubmissionErrors([responseData.join(', ')]);
			}
			setUploadProgressBarVisible(false);
		},
	});
	const {mutate, status: mutationStatus, data: mutationData, error: mutationError} = mutation;

	const {tagOptions} = useTagOptions();

	const queryClient = useQueryClient();

	const [blueprint, setBlueprint] = useState<BlueprintData | undefined>(undefined);
	const [blueprintString, setBlueprintString] = useState<string | undefined>(undefined);
	const [uploadProgressBarVisible, setUploadProgressBarVisible] = useState(false);
	const [deletionModalVisible, setDeletionModalVisible] = useState(false);
	const [uploadProgressPercent, setUploadProgressPercent] = useState(0);
	const [submissionWarnings, setSubmissionWarnings] = useState<string[]>([]);
	const [submissionErrors, setSubmissionErrors] = useState<string[]>([]);
	const [acceptedFiles, setAcceptedFiles] = useState<File[]>([]);
	const [rejectedFiles, setRejectedFiles] = useState<FileRejection[]>([]);
	const [thumbnailData, setThumbnailData] = useState<string | undefined>(undefined);
	const [renderedMarkdown, setRenderedMarkdown] = useState<string | undefined>(undefined);
	const [parsedBlueprint, setParsedBlueprint] = useState<Blueprint | undefined>(undefined);
	const [v15Decoded, setV15Decoded] = useState<DecodedBlueprint | undefined>(undefined);

	const {blueprintId} = useParams();
	const blueprintKey = blueprintId;

	const queryKey = ['blueprintDetails', blueprintKey];

	const result = useBlueprint(blueprintKey);
	const {
		isPending,
		isError,
		data,
		error,
		isFetched,
		isFetchedAfterMount,
		isFetching,
		isLoadingError,
		isPlaceholderData,
		isRefetchError,
		isRefetching,
		isStale,
		isSuccess,
	} = result;
	// TODO: Use onComplete instead?
	React.useEffect(() => {
		const blueprintData = data?.data as BlueprintData | undefined;
		setRenderedMarkdown(blueprintData ? renderMarkdown(blueprintData.descriptionMarkdown) : '');
		setBlueprint(blueprintData);
	}, [data?.data]);

	const blueprintStringSha = blueprint?.blueprintString?.sha;
	const {
		isPending: blueprintStringIsLoading,
		isError: blueprintStringIsError,
		data: blueprintStringData,
	} = useBlueprintStringSha(blueprintStringSha) as {
		isPending: boolean;
		isError: boolean;
		data?: {data?: {blueprintString?: string}};
	};
	const newBlueprintString = blueprintStringIsError ? '' : blueprintStringData?.data?.blueprintString;
	// TODO: Use onComplete instead?
	React.useEffect(() => {
		setBlueprintString(newBlueprintString);
	}, [newBlueprintString]);
	React.useEffect(() => {
		const parsedBlueprint = parseBlueprint(blueprintString);
		setParsedBlueprint(parsedBlueprint);
		setV15Decoded(parsedBlueprint?.getV15Decoded() as DecodedBlueprint | undefined);
	}, [blueprintString]);

	if (!user) {
		return (
			<>
				<h1>{'Edit a Blueprint'}</h1>
				<p>{'Please log in with Google or GitHub in order to edit a Blueprint.'}</p>
			</>
		);
	}

	if (isPending) {
		return (
			<h1>
				<LoadingIcon isPending={isPending} />
				{' Loading data'}
			</h1>
		);
	}

	if (isError && !isStale) {
		console.log('EfficientEditBlueprint isError=true', {
			result,
			isPending,
			isError,
			data,
			error,
			isFetched,
			isFetchedAfterMount,
			isFetching,
			isLoadingError,
			isPlaceholderData,
			isRefetchError,
			isRefetching,
			isStale,
			isSuccess,
		});
		return <>{'Error loading blueprint.'}</>;
	}

	if (!blueprint) {
		return <NoMatch />;
	}

	const ownedByCurrentUser = user && user.uid === blueprint?.author.userId;
	if (!ownedByCurrentUser && !isModerator) {
		return <h1>You are not the author of this blueprint.</h1>;
	}

	const allTagSuggestions = generateTagSuggestions(blueprint.title, parsedBlueprint, v15Decoded);
	const selectedValues =
		blueprint?.tags
			.map((wrapper) => wrapper.tag)
			.filter((tag) => tag !== null)
			.map(({category, name}) => `${category}/${name}`) || [];
	const selectedOptions = selectedValues.map((value) => ({label: value, value}));

	const unusedTagSuggestions = difference(allTagSuggestions, selectedValues);

	const handleFirebaseStorageError = (error: Error) => {
		console.error('Image failed to upload.', {error});
		setSubmissionErrors(['Image failed to upload.']);
		setUploadProgressBarVisible(false);
	};

	const handleUploadProgress = (snapshot: UploadTaskSnapshot) => {
		const uploadProgressPercent = Math.trunc((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
		setUploadProgressPercent(uploadProgressPercent);
	};

	async function uploadFirebaseImage(): Promise<string | null> {
		const [file] = acceptedFiles;
		if (!file || !blueprint) {
			return null;
		}

		const storage = getStorage(app);
		const fileName = `${blueprintKey} v${blueprint.version.number} ${file.name}`;
		console.log({fileName});
		const storageRef = ref(storage, fileName);
		try {
			await getDownloadURL(storageRef);
		} catch (_e) {
			setUploadProgressBarVisible(true);
			// TODO 2022-05-24: Prefix the file name with the blueprint key and the version number
			const uploadTask: UploadTask = uploadBytesResumable(storageRef, file);
			uploadTask.on('state_changed', handleUploadProgress, handleFirebaseStorageError);
			const snapshot = await uploadTask;
			return getDownloadURL(snapshot.ref);
		}

		throw new Error(`File with name ${file.name} already exists.`);
	}

	async function uploadImgurImage(): Promise<ImgurUploadResponse | null> {
		const [file] = acceptedFiles;
		if (!file) {
			return null;
		}

		const response = await fetch('https://api.imgur.com/3/upload.json', {
			method: 'POST',
			headers: imgurHeaders,
			body: file,
		});

		if (!(response.status === 200 || response.status === 0)) {
			console.log({response});
			const message = `${response.statusText}`;
			throw new Error(message);
		}

		const json = await response.json();
		const data = json.data;
		const image: ImgurUploadResponse = {
			id: data.id,
			imgurDeleteHash: data.deletehash,
			contentType: data.type,
			height: data.height,
			width: data.width,
		};
		return image;
	}

	async function getImage(): Promise<{
		image: ImgurUploadResponse | undefined;
		firebaseImageUrl: string | null | undefined;
	}> {
		const [file] = acceptedFiles;
		if (!file) {
			console.log({blueprint});
			return {image: undefined, firebaseImageUrl: undefined};
		}

		try {
			const firebaseImageUrl = await uploadFirebaseImage();
			const image = await uploadImgurImage();
			console.log({image});
			return {image: image ?? undefined, firebaseImageUrl};
		} catch (error) {
			console.log({error});
			const message = error instanceof Error ? error.message : `${error}`;
			console.log({message});
			setSubmissionErrors([message]);
			return {image: undefined, firebaseImageUrl: undefined};
		}
	}

	const actuallySaveBlueprintEdits = async (): Promise<void> => {
		console.log('EfficientEditBlueprint actuallySaveBlueprintEdits');

		if (!user || !blueprintKey || !blueprint) {
			return;
		}

		const newBlueprint: BlueprintData = {
			...blueprint,
			blueprintString: {
				blueprintString: blueprintString,
			},
		};

		const [file] = acceptedFiles;
		if (file) {
			const {image, firebaseImageUrl} = await getImage();
			if (!(image && firebaseImageUrl)) {
				console.log({image, firebaseImageUrl});
				return;
			}

			Object.assign(newBlueprint, uploadedImageFields(blueprint, image));
			newBlueprint.privateData = {
				fileName: file.name,
				thumbnailData: thumbnailData ?? '',
				firebaseImageUrl,
			};
		}

		console.log('PATCH', {newBlueprint});
		console.log({mutationStatus, mutationData, mutationError});
		mutate({user, blueprintKey, blueprint: newBlueprint});
	};

	function handleForceSaveBlueprintEdits(event: React.MouseEvent<HTMLButtonElement>): void {
		event.preventDefault();

		if (!blueprint) {
			throw new Error();
		}
		const submissionErrors = validateInputs(blueprint, blueprintString);
		if (submissionErrors.length > 0) {
			setSubmissionErrors(submissionErrors);
			return;
		}

		actuallySaveBlueprintEdits();
	}

	function handleDismissAlert(): void {
		setRejectedFiles([]);
	}

	function handleDismissError(): void {
		setSubmissionErrors([]);
	}

	function handleDismissWarnings(): void {
		setSubmissionWarnings([]);
	}

	function handleShowConfirmDelete(event: React.MouseEvent<HTMLButtonElement>): void {
		event.preventDefault();
		setDeletionModalVisible(true);
	}

	function handleHideConfirmDelete(): void {
		setDeletionModalVisible(false);
	}

	function handleDeleteBlueprint(): void {
		/*
				const authorId = this.state.blueprint.author.userId;
				const updates  = {
					[`/blueprints/${this.props.id}`]                  : null,
					[`/users/${authorId}/blueprints/${this.props.id}`]: null,
					[`/thumbnails/${this.props.id}`]                  : null,
					[`/blueprintSummaries/${this.props.id}`]          : null,
				};
				this.props.tags.forEach((tag) =>
				{
					updates[`/byTag/${tag}/${this.props.id}`] = null;
				});
				app.database().ref().update(updates)
					.then(() =>
					{
						if (this.state.blueprint.fileName)
						{
							// TODO also delete imgur image
							const fileNameRef = app.storage().ref().child(this.state.blueprint.fileName);
							return fileNameRef.delete();
						}
						return undefined;
					})
					.then(() => this.props.navigate(`/user/${authorId}`));
		*/
	}

	function handleDescriptionChanged(event: React.ChangeEvent<HTMLTextAreaElement>): void {
		const descriptionMarkdown = event.target.value;
		if (blueprint === undefined) {
			throw new Error();
		}
		const newBlueprint = {
			...blueprint,
			descriptionMarkdown,
		};
		setBlueprint(newBlueprint);
		setRenderedMarkdown(renderMarkdown(descriptionMarkdown));
	}

	function handleDrop(droppedAcceptedFiles: File[], droppedRejectedFiles: FileRejection[]): void {
		setAcceptedFiles(droppedAcceptedFiles);
		setRejectedFiles(droppedRejectedFiles);
		if (droppedAcceptedFiles.length > 1 && (droppedAcceptedFiles[0] as File & {preview?: string}).preview) {
			console.log({preview: (droppedAcceptedFiles[0] as File & {preview?: string}).preview});
		}

		if (droppedAcceptedFiles.length === 0) {
			return;
		}

		const config = {
			maxWidth: 350,
			maxHeight: 600,
			quality: 0.7,
		};
		scaleImage(droppedAcceptedFiles[0], config, (imageData: string) => setThumbnailData(imageData));
	}

	function handleChange(event: React.ChangeEvent<HTMLInputElement>): void {
		const {name, value} = event.target;

		const newBlueprint = {
			...blueprint,
			[name]: value,
		} as BlueprintData;

		setBlueprint(newBlueprint);
	}

	function handleTagSelection(selectedTags: MultiValue<TagOption>): void {
		if (blueprint === undefined) {
			return;
		}
		if (selectedTags === null) {
			return;
		}
		const tags = selectedTags.map(convertTagOptionToTag);

		const newBlueprint = {
			...blueprint,
			tags,
		};
		setBlueprint(newBlueprint);
	}

	function addTag(tag: string): void {
		const [category, name] = tag.split('/');
		const newTag = {category, name};
		const newBlueprint = update(blueprint, {tags: {$push: [{tag: newTag}]}});
		setBlueprint(newBlueprint);
	}

	function renderOldThumbnail(): React.ReactNode {
		if (blueprint === undefined) {
			return null;
		}

		const image = blueprintImage(blueprint);
		if (image === undefined) {
			return null;
		}

		const {id, contentType} = image;
		const thumbnail = buildImageUrl(id, contentType, 'b');

		return (
			<Form.Group as={Row}>
				<Form.Label
					column
					sm="2"
				>
					Old screenshot
				</Form.Label>
				<Col sm={10}>
					<Card
						className="mb-2 mr-2"
						style={{width: '14rem', backgroundColor: '#1c1e22'}}
					>
						<Card.Img
							variant="top"
							src={thumbnail}
						/>
						<Card.Title className="truncate">{blueprint.title}</Card.Title>
					</Card>
				</Col>
			</Form.Group>
		);
	}

	function renderPreview(): React.ReactNode {
		if (!thumbnailData || !blueprint) {
			return <div />;
		}

		return (
			<Form.Group as={Row}>
				<Form.Label
					column
					sm="2"
				>
					{'Attached screenshot'}
				</Form.Label>
				<Col sm={10}>
					<Card
						className="mb-2 mr-2"
						style={{width: '14rem', backgroundColor: '#1c1e22'}}
					>
						<Card.Img
							variant="top"
							src={thumbnailData || noImageAvailable}
						/>
						<Card.Title className="truncate">{blueprint.title}</Card.Title>
					</Card>
				</Col>
			</Form.Group>
		);
	}

	function handleSaveBlueprintEdits(event: React.MouseEvent<HTMLButtonElement>): void {
		event.preventDefault();

		const submissionErrors = validateInputs(blueprint, blueprintString);

		if (submissionErrors.length > 0) {
			setSubmissionErrors(submissionErrors);
			return;
		}

		const submissionWarnings = validateWarnings(blueprint, blueprintString || '', v15Decoded);
		if (submissionWarnings.length > 0) {
			setSubmissionWarnings(submissionWarnings);
			return;
		}

		actuallySaveBlueprintEdits();
	}

	function handleCancel(): void {
		navigate(`/view/${blueprintId}`);
	}

	return (
		<ErrorBoundary
			FallbackComponent={ErrorFallback}
			onError={reportErrorToSentry}
			onReset={() => {
				console.log('Reset');
			}}
		>
			<Modal show={uploadProgressBarVisible}>
				<Modal.Header>
					<Modal.Title>Image Upload Progress</Modal.Title>
				</Modal.Header>
				<Modal.Body>
					<ProgressBar
						now={uploadProgressPercent}
						label={`${uploadProgressPercent}%`}
						variant="warning"
						className="text-light"
					/>
				</Modal.Body>
			</Modal>
			<Modal show={!isEmpty(submissionWarnings)}>
				<Modal.Header>
					<Modal.Title>{'Submission warnings'}</Modal.Title>
				</Modal.Header>
				<Modal.Body>
					<p>
						{
							'The following warnings occurred while submitting your blueprint. Do you want to save it anyway or go back and make further edits?'
						}
					</p>
					<ul>
						{submissionWarnings.map((submissionWarning) => (
							<li key={submissionWarning}>{submissionWarning}</li>
						))}
					</ul>
				</Modal.Body>
				<Modal.Footer>
					<ButtonToolbar>
						<Button
							variant="danger"
							type="button"
							onClick={handleForceSaveBlueprintEdits}
						>
							<FontAwesomeIcon
								icon={faSave}
								size="lg"
							/>
							{' Save'}
						</Button>
						<Button
							variant="primary"
							type="button"
							onClick={handleDismissWarnings}
						>
							<FontAwesomeIcon
								icon={faArrowLeft}
								size="lg"
							/>
							{' Go back'}
						</Button>
					</ButtonToolbar>
				</Modal.Footer>
			</Modal>
			<Modal
				show={deletionModalVisible}
				onHide={handleHideConfirmDelete}
			>
				<Modal.Header closeButton>
					<Modal.Title>Are you sure you want to delete the blueprint?</Modal.Title>
				</Modal.Header>
				<Modal.Body>
					<p>{`Deleting: ${blueprint.title}`}</p>
					<p>This cannot be undone.</p>
				</Modal.Body>
				<Modal.Footer>
					<ButtonToolbar>
						<Button
							variant="danger"
							type="button"
							onClick={handleDeleteBlueprint}
						>
							Delete
						</Button>
						<Button onClick={handleHideConfirmDelete}>Cancel</Button>
					</ButtonToolbar>
				</Modal.Footer>
			</Modal>
			<Container>
				<Row>
					<Alert
						variant="danger"
						show={isError && isStale}
						closeLabel="Close"
					>
						<h4>{'Error loading blueprint, showing stale data.'}</h4>
					</Alert>
					<Alert
						variant="warning"
						className="alert-fixed"
						onClose={handleDismissAlert}
						show={rejectedFiles.length > 0}
					>
						<h4>{'Error uploading files'}</h4>
						<ul>
							{rejectedFiles.map((rejectedFile) => (
								<li key={rejectedFile.file.name}>{rejectedFile.file.name}</li>
							))}
						</ul>
					</Alert>
					<Alert
						variant="danger"
						className="alert-fixed"
						onClose={handleDismissError}
						dismissible
						show={submissionErrors.length > 0}
					>
						<h4>Error editing blueprint</h4>
						<ul>
							{submissionErrors.map((submissionError) => (
								<li key={submissionError}>{submissionError}</li>
							))}
						</ul>
					</Alert>
				</Row>
				<PageHeader title={`Editing: ${blueprint.title}`} />
				<Row>
					<Form className="w-100">
						<Form.Group as={Row}>
							<Form.Label
								column
								sm="2"
							>
								{'Title'}
							</Form.Label>
							<Col sm={10}>
								<FormControl
									autoFocus
									type="text"
									name="title"
									placeholder="Title"
									value={blueprint.title}
									onChange={handleChange}
								/>
							</Col>
						</Form.Group>

						<Form.Group as={Row}>
							<Form.Label
								column
								sm="2"
							>
								{'Description '}
								<a href="https://guides.github.com/features/mastering-markdown/">{'[Tutorial]'}</a>
							</Form.Label>
							<Col sm={10}>
								<FormControl
									as="textarea"
									placeholder="Description (plain text or *GitHub Flavored Markdown*)"
									value={blueprint.descriptionMarkdown}
									onChange={handleDescriptionChanged}
									style={{minHeight: 200}}
								/>
							</Col>
						</Form.Group>

						<Form.Group as={Row}>
							<Form.Label
								column
								sm="2"
							>
								{'Description (Preview)'}
							</Form.Label>
							<Col sm={10}>
								<Card>
									<div
										style={{minHeight: 200}}
										// biome-ignore lint/security/noDangerouslySetInnerHtml: rendering markdown preview
										dangerouslySetInnerHTML={{__html: renderedMarkdown || ''}}
									/>
								</Card>
							</Col>
						</Form.Group>

						<BlueprintStringControl
							blueprintString={blueprintString}
							setBlueprintString={setBlueprintString}
							isPending={blueprintStringIsLoading}
							isError={blueprintStringIsError}
						/>

						{unusedTagSuggestions.length > 0 && (
							<Form.Group as={Row}>
								<Form.Label
									column
									sm="2"
								>
									{'Tag Suggestions'}
								</Form.Label>
								<Col sm={10}>
									<ButtonToolbar>
										{unusedTagSuggestions.map((tagSuggestion) => (
											<TagSuggestionButton
												key={tagSuggestion}
												tagSuggestion={tagSuggestion}
												addTag={addTag}
											/>
										))}
									</ButtonToolbar>
								</Col>
							</Form.Group>
						)}

						<Form.Group as={Row}>
							<Form.Label
								column
								sm="2"
							>
								{'Tags'}
							</Form.Label>
							<Col sm={10}>
								<Select
									value={selectedOptions}
									options={tagOptions}
									onChange={handleTagSelection}
									isMulti
									closeMenuOnSelect
									placeholder="Select at least one tag"
									className="tag-form"
								/>
							</Col>
						</Form.Group>

						{renderOldThumbnail()}

						<Form.Group as={Row}>
							<Form.Label
								column
								sm="2"
							>
								Replacement screenshot
							</Form.Label>
							<Col sm={10}>
								<Dropzone
									accept={{'image/*': []}}
									maxSize={10000000}
									onDrop={handleDrop}
								>
									{({getRootProps, getInputProps, isDragActive}) => (
										<div
											{...getRootProps()}
											className={classNames('dropzone', {'dropzone--isActive': isDragActive})}
										>
											<input {...getInputProps()} />
											{isDragActive ? (
												<p>Drop files here...</p>
											) : (
												<p>{'Drop an image file here, or click to open the file chooser.'}</p>
											)}
										</div>
									)}
								</Dropzone>
							</Col>
						</Form.Group>

						{renderPreview()}

						<Form.Group as={Row}>
							<Col sm={{span: 10, offset: 2}}>
								<ButtonToolbar>
									<Button
										type="button"
										variant="warning"
										size="lg"
										onClick={handleSaveBlueprintEdits}
									>
										<FontAwesomeIcon
											icon={faSave}
											size="lg"
										/>
										{' Save'}
									</Button>
									{isModerator && (
										<Button
											variant="danger"
											size="lg"
											onClick={handleShowConfirmDelete}
										>
											<FontAwesomeIcon
												icon={faTrash}
												size="lg"
											/>
											{' Delete'}
										</Button>
									)}
									<Button
										type="button"
										size="lg"
										onClick={handleCancel}
									>
										<FontAwesomeIcon
											icon={faBan}
											size="lg"
										/>
										{' Cancel'}
									</Button>
								</ButtonToolbar>
							</Col>
						</Form.Group>
					</Form>
				</Row>
			</Container>
		</ErrorBoundary>
	);
}

function parseBlueprint(blueprintString: string | undefined): Blueprint | undefined {
	if (blueprintString === undefined) {
		return undefined;
	}
	try {
		return new Blueprint(blueprintString);
	} catch (ignored) {
		console.log('EfficientEditBlueprint.parseBlueprint', {ignored});
		return undefined;
	}
}

function validateInputs(blueprint: BlueprintData | undefined, blueprintString: string | undefined): string[] {
	if (blueprint === undefined) {
		return [];
	}

	const submissionErrors: string[] = [];
	if (!blueprint.title) {
		submissionErrors.push('Title may not be empty');
	} else if (blueprint.title.trim().length < 10) {
		submissionErrors.push('Title must be at least 10 characters');
	}

	if (!blueprint.descriptionMarkdown) {
		submissionErrors.push('Description Markdown may not be empty');
	} else if (blueprint.descriptionMarkdown.trim().length < 10) {
		submissionErrors.push('Description Markdown must be at least 10 characters');
	}

	if (!blueprintString) {
		submissionErrors.push('Blueprint String may not be empty');
	} else if (blueprintString.trim().length < 10) {
		submissionErrors.push('Blueprint String must be at least 10 characters');
	}

	return submissionErrors;
}

function validateWarnings(
	blueprintState: BlueprintData | undefined,
	blueprintString: string,
	v15Decoded: DecodedBlueprint | undefined,
): string[] {
	if (blueprintState === undefined) {
		return [];
	}

	const submissionWarnings: string[] = [];

	if (isEmpty(blueprintState.tags)) {
		submissionWarnings.push('The blueprint has no tags. Consider adding a few tags.');
	}

	const blueprint = new Blueprint(blueprintString.trim());
	if (isEmpty(blueprint.decodedObject)) {
		submissionWarnings.push('Could not parse blueprint.');
		return submissionWarnings;
	}

	if (blueprint.isBlueprint() && v15Decoded?.blueprint && isEmpty(v15Decoded.blueprint.label)) {
		submissionWarnings.push('Blueprint has no name. Consider adding a name.');
	}
	if (blueprint.isBlueprint() && v15Decoded?.blueprint && isEmpty(v15Decoded.blueprint.icons)) {
		submissionWarnings.push('The blueprint has no icons. Consider adding icons.');
	}

	if (
		blueprint.isBook() &&
		v15Decoded?.blueprint_book?.blueprints &&
		some(
			v15Decoded.blueprint_book.blueprints,
			(eachBlueprint) => eachBlueprint.blueprint && isEmpty(eachBlueprint.blueprint.label),
		)
	) {
		submissionWarnings.push('Some blueprints in the book have no name. Consider naming all blueprints.');
	}

	return submissionWarnings;
}

export default EfficientEditBlueprint;
