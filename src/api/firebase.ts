import {update as dbUpdate, endAt, get, limitToLast, orderByChild, query, ref, startAt} from "firebase/database";
import {getFunctions, httpsCallable} from "firebase/functions";
import {format, formatDistance} from "date-fns";
import {app} from "../base";
import {getFirebaseDatabase} from "../utils/firebaseDatabase";
import
{
	type EnrichedBlueprintSummary,
	type RawBlueprint,
	type RawBlueprintSummary,
	type RawBlueprintSummaryPage,
	validateRawBlueprint,
	validateRawBlueprintSummary,
	validateRawBlueprintSummaryPage,
} from "../schemas";

/**
 * Checks if an error is a network-related error that should not be sent to Sentry.
 * These are expected errors that occur when users have connectivity issues.
 */
const isNetworkError = (error: unknown): boolean =>
{
	if (error instanceof TypeError && error.message === "Failed to fetch")
	{
		return true;
	}
	if (error instanceof Error)
	{
		const message = error.message.toLowerCase();
		return (
			message.includes("failed to fetch") ||
			message.includes("network error") ||
			message.includes("network request failed") ||
			message.includes("fetch failed")
		);
	}
	return false;
};

/**
 * Transforms a blueprint key to its CDN URL format. The directory is lower-cased so keys that
 * differ only in case share a directory instead of colliding on case-insensitive filesystems.
 *
 * @param blueprintKey - The blueprint key (e.g., "-KnQ865j-qQ21WoUPbd3")
 * @returns The CDN URL (e.g., "https://factorio-blueprint-firebase-cdn.pages.dev/-kn/-KnQ865j-qQ21WoUPbd3.json")
 */
export const getBlueprintCdnUrl = (blueprintKey: string): string =>
{
	const prefix = blueprintKey.slice(0, 3).toLowerCase();
	return `https://factorio-blueprint-firebase-cdn.pages.dev/${prefix}/${blueprintKey}.json`;
};

/**
 * Gets the CDN watermark URL.
 *
 * @returns The CDN watermark URL
 */
export const getCdnWatermarkUrl = (): string =>
{
	return "https://factorio-blueprint-firebase-cdn.pages.dev/firebase_cdn_watermark.txt";
};

let cachedWatermark:
{
	date: Date | null;
	fetchedAt: number;
} | null = null;

const WATERMARK_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

// Export for testing purposes
export const clearWatermarkCache = () =>
{
	cachedWatermark = null;
};

/**
 * Fetches the CDN watermark date.
 *
 * @returns The watermark date or null if fetch fails
 */
export const fetchCdnWatermark = async (): Promise<Date | null> =>
{
	// Check cache
	if (cachedWatermark && Date.now() - cachedWatermark.fetchedAt < WATERMARK_CACHE_TTL)
	{
		return cachedWatermark.date;
	}

	try
	{
		const watermarkUrl = getCdnWatermarkUrl();
		let response: Response;

		try
		{
			response = await fetch(watermarkUrl);
		}
		catch
		{
			// Network errors are expected - don't let them bubble to Sentry
			cachedWatermark =
			{
				date: null,
				fetchedAt: Date.now(),
			};
			return null;
		}

		if (!response.ok)
		{
			console.warn(`CDN watermark fetch failed: ${response.status} ${response.statusText}`);
			cachedWatermark =
			{
				date: null,
				fetchedAt: Date.now(),
			};
			return null;
		}

		const dateString = await response.text();
		const watermarkDate = new Date(dateString.trim());

		if (isNaN(watermarkDate.getTime()))
		{
			console.warn("Invalid watermark date format:", dateString);
			cachedWatermark =
			{
				date: null,
				fetchedAt: Date.now(),
			};
			return null;
		}

		cachedWatermark =
		{
			date: watermarkDate,
			fetchedAt: Date.now(),
		};
		return watermarkDate;
	}
	catch (error)
	{
		console.warn("Error fetching CDN watermark:", error);
		cachedWatermark =
		{
			date: null,
			fetchedAt: Date.now(),
		};
		return null;
	}
};

/**
 * A blueprint and its summary are stamped by separate server timestamps, so their lastUpdatedDate values
 * routinely differ by milliseconds (and by seconds in older data). A copy from the CDN or the blueprints Worker
 * that trails the summary by less than this is treated as current; a real edit moves the summary by far more.
 */
const COPY_STALENESS_TOLERANCE_MS = 5000;

const isCopyCurrent = (
	copyLastUpdated: number | null | undefined,
	summaryLastUpdated: number | null | undefined,
): boolean =>
{
	if (copyLastUpdated == null || summaryLastUpdated == null)
	{
		return false;
	}
	return summaryLastUpdated - copyLastUpdated < COPY_STALENESS_TOLERANCE_MS;
};

const formatDate = (value: number | null | undefined): string =>
	value ? format(new Date(value), "yyyy-MM-dd HH:mm:ss.SSS") : "missing";

/**
 * The copy a source served, when it is as recent as the summary; null when the source had none or its copy is stale.
 *
 * @param source - The name the source goes by in the log ("CDN" or "Worker")
 */
const currentCopy = (
	source: string,
	blueprintId: string,
	copy: RawBlueprint | null,
	summaryLastUpdated: number | null | undefined,
): RawBlueprint | null =>
{
	if (!copy)
	{
		return null;
	}
	const copyLastUpdated = copy.lastUpdatedDate;
	if (isCopyCurrent(copyLastUpdated, summaryLastUpdated))
	{
		console.log(`Blueprint ${blueprintId} fetched from ${source} (dates match)`);
		return copy;
	}
	if (copyLastUpdated == null || summaryLastUpdated == null)
	{
		console.log(
			`Blueprint ${blueprintId} ${source} data has missing dates (${source}: ${formatDate(copyLastUpdated)}, Summary: ${formatDate(summaryLastUpdated)})`,
		);
		return null;
	}
	console.log(
		`Blueprint ${blueprintId} ${source} data is stale by ${formatDistance(new Date(copyLastUpdated), new Date(summaryLastUpdated))} (${source}: ${formatDate(copyLastUpdated)}, Summary: ${formatDate(summaryLastUpdated)})`,
	);
	return null;
};

/**
 * Fetches a copy of a blueprint from somewhere cheaper to read than the Realtime Database.
 *
 * @param url - Where the copy is served, in the Realtime Database's /blueprints/<key> shape
 * @returns The blueprint, or null if the fetch fails for any reason, so the caller moves on to its next source
 */
const fetchBlueprintCopy = async (url: string): Promise<RawBlueprint | null> =>
{
	try
	{
		let response: Response;

		try
		{
			response = await fetch(url);
		}
		catch
		{
			// Network errors are expected for a copy - don't let them bubble to Sentry
			return null;
		}

		if (!response.ok)
		{
			return null;
		}

		let data;
		try
		{
			data = await response.json();
		}
		catch
		{
			return null;
		}

		return validateRawBlueprint(data);
	}
	catch
	{
		return null;
	}
};

/**
 * Fetches blueprint data from the CDN.
 *
 * @param blueprintSummary - The blueprint summary containing the blueprint key
 * @returns The blueprint data from CDN or null if fetch fails
 */
export const fetchBlueprintFromCdn = async (
	blueprintSummary: EnrichedBlueprintSummary,
): Promise<RawBlueprint | null> =>
{
	const blueprintKey = blueprintSummary.key;
	if (!blueprintKey)
	{
		return null;
	}

	return fetchBlueprintCopy(getBlueprintCdnUrl(blueprintKey));
};

/**
 * The blueprints Worker's copy of a blueprint, which live ingest writes within seconds of a save under the summary's
 * lastUpdatedDate. It serves what the CDN snapshot cannot: blueprints saved since the snapshot was taken.
 */
const getBlueprintWorkerUrl = (blueprintKey: string): string =>
	`https://blueprints.factorioprints.com/blueprints/${encodeURIComponent(blueprintKey)}`;

export interface UserData
{
	id: string;
	displayName?: string;
	email?: string;
	favorites?: Record<string, boolean>;
	collection?: Record<string, boolean>;
	blueprints?: Record<string, boolean>;
	favoritesCount: number;
	blueprintsCount: number;
}

export interface ReconcileResult
{
	blueprintId: string;
	actualCount: number;
	previousBlueprintCount: number;
	previousSummaryCount: number;
	hasDiscrepancy: boolean;
	reconciled: boolean;
}

interface UserReconcileResult
{
	userId: string;
	discrepancies: Array<
	{
		blueprintId: string;
		issue: string;
		fixed: boolean;
	}>;
	totalFixed: number;
	reconciled: boolean;
}

export const fetchBlueprint = async (
	blueprintId: string,
	blueprintSummary: EnrichedBlueprintSummary,
): Promise<RawBlueprint | null> =>
{
	try
	{
		// Extract lastUpdatedDate from blueprintSummary
		const summaryLastUpdated = blueprintSummary.lastUpdatedDate;

		// First check the CDN watermark
		const watermarkDate = await fetchCdnWatermark();

		// If we have both watermark and summary dates, check if CDN could have the data
		const summaryDate = summaryLastUpdated ? new Date(summaryLastUpdated) : null;
		if (watermarkDate && summaryDate && summaryDate > watermarkDate)
		{
			// The blueprint is newer than the watermark, skip CDN entirely
			const timeDiff = formatDistance(watermarkDate, summaryDate);
			console.log(
				`Blueprint ${blueprintId} is newer than CDN watermark by ${timeDiff}, skipping CDN (Blueprint: ${format(summaryDate, "yyyy-MM-dd HH:mm:ss.SSS")}, Watermark: ${format(watermarkDate, "yyyy-MM-dd HH:mm:ss.SSS")})`,
			);
		}
		else
		{
			// Blueprint might be in CDN (or there is no watermark or no summary date) - try it
			const cdnBlueprint = currentCopy(
				"CDN",
				blueprintId,
				await fetchBlueprintFromCdn(blueprintSummary),
				summaryLastUpdated,
			);
			if (cdnBlueprint)
			{
				return cdnBlueprint;
			}
		}

		// The blueprints Worker next, if CDN was skipped, failed, or data was stale
		const workerBlueprint = currentCopy(
			"Worker",
			blueprintId,
			await fetchBlueprintCopy(getBlueprintWorkerUrl(blueprintId)),
			summaryLastUpdated,
		);
		if (workerBlueprint)
		{
			return workerBlueprint;
		}

		// Fall back to Firebase if the Worker does not have it yet, failed, or its data was stale
		const blueprintRef = ref(getFirebaseDatabase(), `/blueprints/${blueprintId}/`);
		const snapshot = await get(blueprintRef);

		if (!snapshot.exists())
		{
			return null;
		}

		console.log(`Blueprint ${blueprintId} fetched from Firebase`);
		return validateRawBlueprint(snapshot.val());
	}
	catch (error)
	{
		if (isNetworkError(error))
		{
			return null;
		}
		throw error;
	}
};

export const fetchBlueprintTags = async (blueprintId: string): Promise<string[]> =>
{
	try
	{
		const tagsRef = ref(getFirebaseDatabase(), `/blueprints/${blueprintId}/tags/`);
		const snapshot = await get(tagsRef);
		return snapshot.exists() ? snapshot.val() : [];
	}
	catch (error)
	{
		if (isNetworkError(error))
		{
			return [];
		}
		throw error;
	}
};

export const fetchTags = async (): Promise<Record<string, string[]>> =>
{
	try
	{
		const tagsRef = ref(getFirebaseDatabase(), "/tags/");
		const snapshot = await get(tagsRef);

		if (!snapshot.exists())
		{
			return {};
		}

		return snapshot.val();
	}
	catch (error)
	{
		if (isNetworkError(error))
		{
			return {};
		}
		throw error;
	}
};

export const fetchByTagData = async (tagId: string): Promise<Record<string, boolean>> =>
{
	if (!tagId)
	{
		return {};
	}

	if (tagId.startsWith("/") || tagId.endsWith("/"))
	{
		throw new Error(
			`fetchByTagData: tagId "${tagId}" should not start or end with a slash. The normalized tag id should be used for database queries.`,
		);
	}

	try
	{
		const snapshot = await get(ref(getFirebaseDatabase(), `/byTag/${tagId}`));
		return snapshot.val() || {};
	}
	catch (error)
	{
		if (isNetworkError(error))
		{
			return {};
		}
		throw error;
	}
};

export const fetchModerator = async (userId: string): Promise<boolean> =>
{
	try
	{
		const moderatorRef = ref(getFirebaseDatabase(), `/moderators/${userId}`);
		const snapshot = await get(moderatorRef);

		return Boolean(snapshot.val());
	}
	catch (error)
	{
		if (isNetworkError(error))
		{
			return false;
		}
		throw error;
	}
};

export const fetchUserNeedsDisplayName = async (userId: string): Promise<boolean> =>
{
	try
	{
		const snapshot = await get(ref(getFirebaseDatabase(), `/users/${userId}/needsDisplayName`));
		return snapshot.val() === true;
	}
	catch (error)
	{
		if (isNetworkError(error))
		{
			return false;
		}
		throw error;
	}
};

export const fetchUserDisplayName = async (userId: string): Promise<string | null> =>
{
	try
	{
		const userRef = ref(getFirebaseDatabase(), `/users/${userId}/displayName`);
		const snapshot = await get(userRef);

		return snapshot.val();
	}
	catch (error)
	{
		if (isNetworkError(error))
		{
			return null;
		}
		throw error;
	}
};

export const fetchUserBlueprints = async (userId: string): Promise<Record<string, boolean>> =>
{
	try
	{
		const snapshot = await get(ref(getFirebaseDatabase(), `/users/${userId}/blueprints`));
		return snapshot.val() || {};
	}
	catch (error)
	{
		if (isNetworkError(error))
		{
			return {};
		}
		throw error;
	}
};

export const fetchUserFavorites = async (userId: string): Promise<Record<string, boolean>> =>
{
	try
	{
		const snapshot = await get(ref(getFirebaseDatabase(), `/users/${userId}/favorites`));
		return snapshot.val() || {};
	}
	catch (error)
	{
		if (isNetworkError(error))
		{
			return {};
		}
		throw error;
	}
};

export const fetchUserCollection = async (userId: string): Promise<Record<string, boolean>> =>
{
	try
	{
		const snapshot = await get(ref(getFirebaseDatabase(), `/users/${userId}/collection`));
		return snapshot.val() || {};
	}
	catch (error)
	{
		if (isNetworkError(error))
		{
			return {};
		}
		throw error;
	}
};

export const fetchAllUsers = async (): Promise<UserData[]> =>
{
	try
	{
		const usersRef = ref(getFirebaseDatabase(), "/users/");
		const snapshot = await get(usersRef);

		if (!snapshot.exists())
		{
			return [];
		}

		const usersData: UserData[] = [];
		snapshot.forEach((childSnapshot) =>
		{
			const userData = childSnapshot.val();
			usersData.push(
				{
					id: childSnapshot.key,
					...userData,
					email: userData.email || undefined,
					favoritesCount: userData.favorites ? Object.keys(userData.favorites).length : 0,
					blueprintsCount: userData.blueprints ? Object.keys(userData.blueprints).length : 0,
				},
			);
		});

		return usersData.sort((a, b) => b.favoritesCount - a.favoritesCount);
	}
	catch (error)
	{
		if (isNetworkError(error))
		{
			return [];
		}
		throw error;
	}
};

export const reconcileFavoritesCount = async (blueprintId: string): Promise<ReconcileResult> =>
{
	const reconcileFavoriteCount = httpsCallable<
		{
			blueprintId: string;
		},
		ReconcileResult
	>(getFunctions(app), "reconcileFavoriteCount");
	const result = await reconcileFavoriteCount(
		{
			blueprintId,
		},
	);
	return result.data;
};

// TODO 2025-04-12: Move this out of firebase.js, and refactor it to use react query hooks from the hooks/ dir. The problem with the current implementation is that it performs many queries but doesn't cache anything. /users/${userId}/favorites already has a hook useUserFavorites in useUser. But `/blueprints/${blueprintId}/favorites/${userId}` doesn't have a hook or a mutation yet, so we need to add them.
export const reconcileUserFavorites = async (userId: string): Promise<UserReconcileResult> =>
{
	const userFavoritesRef = ref(getFirebaseDatabase(), `/users/${userId}/favorites`);
	const userFavoritesSnapshot = await get(userFavoritesRef);
	const userFavorites = userFavoritesSnapshot.exists() ? userFavoritesSnapshot.val() : {};

	const discrepancies: Array<
	{
		blueprintId: string;
		issue: string;
		fixed: boolean;
	}> = [];
	const updates: Record<string, boolean> = {};

	for (const blueprintId of Object.keys(userFavorites))
	{
		if (!userFavorites[blueprintId])
		{
			continue;
		}

		const blueprintFavoritesRef = ref(getFirebaseDatabase(), `/blueprints/${blueprintId}/favorites/${userId}`);
		const blueprintFavoriteSnapshot = await get(blueprintFavoritesRef);

		if (!blueprintFavoriteSnapshot.exists() || !blueprintFavoriteSnapshot.val())
		{
			discrepancies.push(
				{
					blueprintId,
					issue: "User favorite not found in blueprint favorites",
					fixed: true,
				},
			);

			updates[`/blueprints/${blueprintId}/favorites/${userId}`] = true;

			// TODO 2025-04-11: react query cache invalidation will be needed for each of these blueprints
		}
	}

	if (Object.keys(updates).length > 0)
	{
		await dbUpdate(ref(getFirebaseDatabase()), updates);
		await Promise.all(discrepancies.map(({blueprintId}) => reconcileFavoritesCount(blueprintId)));
	}

	return {
		userId,
		discrepancies,
		totalFixed: discrepancies.length,
		reconciled: discrepancies.length > 0,
	};
};

export const cleanupInvalidUserFavorite = async (userId: string, blueprintId: string): Promise<boolean> =>
{
	try
	{
		const summaryRef = ref(getFirebaseDatabase(), `/blueprintSummaries/${blueprintId}`);
		const summarySnapshot = await get(summaryRef);

		if (summarySnapshot.exists())
		{
			return false;
		}

		const updates =
		{
			[`/users/${userId}/favorites/${blueprintId}`]: null,
		};

		await dbUpdate(ref(getFirebaseDatabase()), updates);

		return true;
	}
	catch
	{
		return false;
	}
};

export const cleanupInvalidUserCollection = async (userId: string, blueprintId: string): Promise<boolean> =>
{
	try
	{
		const summaryRef = ref(getFirebaseDatabase(), `/blueprintSummaries/${blueprintId}`);
		const summarySnapshot = await get(summaryRef);

		if (summarySnapshot.exists())
		{
			return false;
		}

		const updates =
		{
			[`/users/${userId}/collection/${blueprintId}`]: null,
		};

		await dbUpdate(ref(getFirebaseDatabase()), updates);

		return true;
	}
	catch
	{
		return false;
	}
};

export const fetchBlueprintSummary = async (blueprintId: string): Promise<RawBlueprintSummary | null> =>
{
	try
	{
		const summaryRef = ref(getFirebaseDatabase(), `/blueprintSummaries/${blueprintId}`);
		const snapshot = await get(summaryRef);

		if (!snapshot.exists())
		{
			return null;
		}

		return validateRawBlueprintSummary(snapshot.val());
	}
	catch (error)
	{
		if (isNetworkError(error))
		{
			return null;
		}
		throw error;
	}
};

export const fetchPaginatedSummaries = async (
	pageSize = 60,
	lastKey: string | null = null,
	lastValue: any = null,
	orderByField = "lastUpdatedDate",
): Promise<RawBlueprintSummaryPage> =>
{
	let summariesQuery;
	let nextLastKey: string | null = null;
	let nextLastValue: number | null = null;

	try
	{
		if (lastKey != null && lastValue != null)
		{
			summariesQuery = query(
				ref(getFirebaseDatabase(), "/blueprintSummaries/"),
				orderByChild(orderByField),
				endAt(lastValue, lastKey),
				limitToLast(pageSize + 1),
			);
		}
		else
		{
			summariesQuery = query(
				ref(getFirebaseDatabase(), "/blueprintSummaries/"),
				orderByChild(orderByField),
				limitToLast(pageSize + 1),
			);
		}

		const snapshot = await get(summariesQuery);

		if (!snapshot.exists())
		{
			return validateRawBlueprintSummaryPage(
				{
					data: {},
					hasMore: false,
					lastKey: null,
					lastValue: null,
				},
			);
		}

		const entries: Array<[string, any]> = [];
		snapshot.forEach((childSnapshot) =>
		{
			entries.push([childSnapshot.key, childSnapshot.val()]);
		});

		// limitToLast returns items in ascending order, but we want descending order
		// (newest dates first, most favorites first, etc.)
		entries.reverse();

		const hasMore = entries.length > pageSize;

		if (hasMore)
		{
			// Remove the extra item used for pagination detection
			const removedEntry = entries.pop();
			if (removedEntry)
			{
				nextLastKey = removedEntry[0];
				nextLastValue = removedEntry[1][orderByField];
			}
		}

		// Build the data object from the reversed entries
		const data: Record<string, RawBlueprintSummary> = {};
		entries.forEach(([key, value]) =>
		{
			data[key] = value;
		});

		return validateRawBlueprintSummaryPage(
			{
				data,
				hasMore,
				lastKey: nextLastKey,
				lastValue: nextLastValue,
			},
		);
	}
	catch (error)
	{
		if (isNetworkError(error))
		{
			return validateRawBlueprintSummaryPage(
				{
					data: {},
					hasMore: false,
					lastKey: null,
					lastValue: null,
				},
			);
		}
		throw error;
	}
};

export const fetchSummariesNewerThan = async (highWatermark: number, pageSize = 100): Promise<RawBlueprintSummary[]> =>
{
	try
	{
		const summariesQuery = query(
			ref(getFirebaseDatabase(), "/blueprintSummaries/"),
			orderByChild("lastUpdatedDate"),
			startAt(highWatermark + 1),
			limitToLast(pageSize),
		);

		const snapshot = await get(summariesQuery);

		if (!snapshot.exists())
		{
			return [];
		}

		const summaries: RawBlueprintSummary[] = [];
		snapshot.forEach((childSnapshot) =>
		{
			const summary = validateRawBlueprintSummary(childSnapshot.val());
			summaries.push(summary);
		});

		return summaries.reverse();
	}
	catch (error)
	{
		if (isNetworkError(error))
		{
			return [];
		}
		throw error;
	}
};
