import {env} from "cloudflare:workers";
import type {DrizzleD1Database} from "drizzle-orm/d1";
import {beforeEach, describe, expect, it} from "vite-plus/test";
import {emptyDatabase} from "../../test/database.ts";
import {getBlueprintString} from "../strings.ts";
import
{
	blueprintCollectionEntries,
	blueprintPrivateDatas,
	blueprints,
	blueprintTags,
	blueprintVersions,
	commentVersions,
	comments,
	firebaseUsers,
	firebaseUserVersions,
	imgurImages,
	tags,
	userEntitlements,
	votes,
} from "../tables.ts";
import {SYSTEM_TO_SENTINEL} from "../temporal/columns.ts";
import {findCurrent, history, type Outcome, type RowChange} from "../temporal/temporal.ts";
import {applyEvent} from "./applyEvent.ts";
import type {IngestEvent} from "./events.ts";
import fixtures from "./fixtures/blueprints.json";
import type {RealtimeBlueprint, RealtimeBlueprintPrivate} from "./realtime.ts";

const fixture = fixtures.blueprints[0] as unknown as
{
	key: string;
	blueprint: RealtimeBlueprint;
	blueprintPrivate?: RealtimeBlueprintPrivate;
	expected:
	{
		blueprint: Record<string, unknown>;
		blueprintVersion: Record<string, unknown>;
		blueprintTags: Record<string, unknown>[];
		blueprintPrivateData: Record<string, unknown>;
		imgurImage: Record<string, unknown>;
	};
};
const key = fixture.key;
const author = fixture.expected.blueprint.createdById as string;
const sha = fixture.expected.blueprint.blueprintStringSha as string;
const title = fixture.expected.blueprint.title as string;
const byKey =
{
	key,
};
const another =
{
	key: "another",
};
const byImgurId =
{
	imgurId: fixture.blueprint.image!.id,
};

const t1 = Date.UTC(2026, 10, 9, 12, 0, 0, 0);
const t2 = t1 + 60_000;
const t3 = t1 + 120_000;

let db: DrizzleD1Database;

beforeEach(async () =>
{
	db = await emptyDatabase();
});

const apply = (event: IngestEvent) =>
	applyEvent(
		{
			db,
			strings: env.BLUEPRINT_STRINGS,
		},
		event,
	);

const saveBlueprint = (eventTime: number, overrides: Partial<RealtimeBlueprint> = {}) =>
	apply(
		{
			type: "blueprint",
			eventTime,
			key,
			blueprint:
			{
				...fixture.blueprint,
				...overrides,
			},
			blueprintPrivate: fixture.blueprintPrivate,
		},
	);

const text = (instant: number) => new Date(instant).toISOString().replace("T", " ").replace("Z", "");

/** The system-time columns of a row that was current from `from` until `to`. */
const during = (from: number, to = SYSTEM_TO_SENTINEL) => (
{
	systemFrom: from,
	systemTo: to,
	systemFromText: text(from),
	systemToText: text(to),
});

const blueprintRow = (rowTitle: string, from: number, to?: number) => (
{
	...fixture.expected.blueprint,
	title: rowTitle,
	createdOnText: text(fixture.expected.blueprint.createdOn as number),
	...during(from, to),
});

const versionRow = (number: number, from: number, to?: number) => (
{
	...fixture.expected.blueprintVersion,
	number,
	createdOnText: text(fixture.expected.blueprintVersion.createdOn as number),
	...during(from, to),
});

/** One row's entry in an event's result. */
const change = (table: string, rowKey: Record<string, unknown>, outcome: Outcome): RowChange => (
{
	table,
	key: rowKey,
	outcome,
});

/** A save reports the fixture's tags in the order the blueprint lists them. */
const savedTagChanges = (outcome: Outcome, blueprintKey = key) =>
	fixture.expected.blueprintTags.map((tag) =>
		change(
			"blueprint_tag",
			{
				...tag,
				blueprintKey,
			},
			outcome,
		),
	);

/** The change to one of the blueprint's tags, written as in `tagHistory`. Removed tags are reported in key order. */
const tagChange = (tag: string, outcome: Outcome) =>
{
	const [tagCategory, tagName] = tag.split("/");
	return change(
		"blueprint_tag",
		{
			blueprintKey: key,
			tagCategory,
			tagName,
		},
		outcome,
	);
};

const tagHistory = async () =>
	(
		await history(
			db,
			blueprintTags,
			{
				blueprintKey: key,
			},
		)
	).map((row) => [`${row.tagCategory}/${row.tagName}`, row.systemFrom, row.systemTo]);

const count = async (table: string) =>
	(await env.DB.prepare(`SELECT count(*) AS count FROM ${table}`).first<
	{
		count: number;
	}>())!.count;

const results = async (query: string) => (await env.DB.prepare(query).all()).results;

describe("blueprint events", () =>
{
	it("phase in the whole composite at the event time, with the string in R2 and its game data in D1", async () =>
	{
		// The string holds one blueprint, at position 1, and each row parsed from it is keyed by one more column.
		const bySha =
		{
			sha,
		};
		const gameData =
		{
			sha,
			position: "1",
		};
		const parsed = (table: string, column: string, value: unknown) =>
			change(
				table,
				{
					...gameData,
					[column]: value,
				},
				"inserted",
			);

		expect(await saveBlueprint(t1)).toStrictEqual(
			{
				status: "applied",
				changes: [
					change("blueprint", byKey, "inserted"),
					...savedTagChanges("inserted"),
					change("blueprint_private_data", byKey, "inserted"),
					change("imgur_image", byImgurId, "inserted"),
					change("blueprint_version", byKey, "inserted"),
					change("blueprint_string", bySha, "inserted"),
					change("blueprint_game_data", gameData, "inserted"),
					parsed("blueprint_game_data_icon", "index", 1),
					parsed("blueprint_game_data_recipe", "recipe", "processing-unit"),
					...[
						"pipe-to-ground",
						"pipe",
						"turbo-transport-belt",
						"turbo-splitter",
						"turbo-underground-belt",
						"bulk-inserter",
						"decider-combinator",
						"recycler",
						"straight-rail",
						"cargo-wagon",
						"electromagnetic-plant",
						"constant-combinator",
						"beacon",
						"locomotive",
						"train-stop",
					].map((entity) => parsed("blueprint_game_data_entity", "entity", entity)),
					change(
						"blueprint_string_mod",
						{
							blueprintStringSha: sha,
							modPackName: "unknown",
						},
						"inserted",
					),
				],
			},
		);

		expect(await findCurrent(db, blueprints, byKey)).toStrictEqual(blueprintRow(title, t1));
		expect(await findCurrent(db, blueprintPrivateDatas, byKey)).toStrictEqual(
			{
				...fixture.expected.blueprintPrivateData,
				...during(t1),
			},
		);
		expect(await findCurrent(db, imgurImages, byImgurId)).toStrictEqual(
			{
				...fixture.expected.imgurImage,
				...during(t1),
			},
		);
		expect(await tagHistory()).toStrictEqual([
			["general/tileable", t1, SYSTEM_TO_SENTINEL],
			["mods/vanilla", t1, SYSTEM_TO_SENTINEL],
			["version/0,15", t1, SYSTEM_TO_SENTINEL],
			["version/2,0", t1, SYSTEM_TO_SENTINEL],
		]);
		expect(await findCurrent(db, blueprintVersions, byKey)).toStrictEqual(versionRow(1, t1));

		expect(await getBlueprintString(env.BLUEPRINT_STRINGS, sha)).toBe(fixture.blueprint.blueprintString);
		expect(
			await results("SELECT sha, created_by_id, created_on, blueprint_string FROM blueprint_string"),
		).toStrictEqual([
			{
				sha,
				created_by_id: author,
				created_on: t1,
				blueprint_string: "",
			},
		]);
		expect(await count("blueprint_game_data")).toBe(1);
		expect(await count("blueprint_game_data_entity")).toBe(15);
		expect(await results("SELECT key, number_of_upvotes FROM blueprint_vote_summary")).toStrictEqual([
			{
				key,
				number_of_upvotes: 0,
			},
		]);
	});

	it("change nothing when the same event is replayed", async () =>
	{
		await saveBlueprint(t1);
		const replay = await saveBlueprint(t1);

		expect(replay).toStrictEqual(
			{
				status: "applied",
				changes: [
					change("blueprint", byKey, "unchanged"),
					...savedTagChanges("unchanged"),
					change("blueprint_private_data", byKey, "unchanged"),
					change("imgur_image", byImgurId, "unchanged"),
				],
			},
		);
		expect(await history(db, blueprints, byKey)).toStrictEqual([blueprintRow(title, t1)]);
		expect(await history(db, blueprintVersions, byKey)).toStrictEqual([versionRow(1, t1)]);
	});

	it("make exactly one new version for one later save", async () =>
	{
		await saveBlueprint(t1);

		expect(
			await saveBlueprint(
				t2,
				{
					title: "Renamed",
				},
			),
		).toStrictEqual(
			{
				status: "applied",
				changes: [
					change("blueprint", byKey, "updated"),
					...savedTagChanges("unchanged"),
					change("blueprint_private_data", byKey, "unchanged"),
					change("imgur_image", byImgurId, "unchanged"),
					change("blueprint_version", byKey, "updated"),
				],
			},
		);

		expect(await history(db, blueprints, byKey)).toStrictEqual([
			blueprintRow(title, t1, t2),
			blueprintRow("Renamed", t2),
		]);
		expect(await history(db, blueprintVersions, byKey)).toStrictEqual([versionRow(1, t1, t2), versionRow(2, t2)]);
		expect(await tagHistory()).toStrictEqual([
			["general/tileable", t1, SYSTEM_TO_SENTINEL],
			["mods/vanilla", t1, SYSTEM_TO_SENTINEL],
			["version/0,15", t1, SYSTEM_TO_SENTINEL],
			["version/2,0", t1, SYSTEM_TO_SENTINEL],
		]);
	});

	it("report a second change in the same millisecond as a conflict, and take its state with the next event", async () =>
	{
		await saveBlueprint(
			t1,
			{
				title: "First",
			},
		);

		const collision = await saveBlueprint(
			t1,
			{
				title: "Second",
			},
		);

		expect(collision).toStrictEqual(
			{
				status: "conflict",
				changes: [
					change("blueprint", byKey, "conflict"),
					...savedTagChanges("unchanged"),
					change("blueprint_private_data", byKey, "unchanged"),
					change("imgur_image", byImgurId, "unchanged"),
					change("blueprint_version", byKey, "conflict"),
				],
			},
		);
		expect(await history(db, blueprints, byKey)).toStrictEqual([blueprintRow("First", t1)]);

		expect(
			await saveBlueprint(
				t1 + 1,
				{
					title: "Second",
				},
			),
		).toStrictEqual(
			{
				status: "applied",
				changes: [
					change("blueprint", byKey, "updated"),
					...savedTagChanges("unchanged"),
					change("blueprint_private_data", byKey, "unchanged"),
					change("imgur_image", byImgurId, "unchanged"),
					change("blueprint_version", byKey, "updated"),
				],
			},
		);
		expect(await history(db, blueprints, byKey)).toStrictEqual([
			blueprintRow("First", t1, t1 + 1),
			blueprintRow("Second", t1 + 1),
		]);
	});

	it("skip an event older than the stored blueprint", async () =>
	{
		await saveBlueprint(
			t2,
			{
				title: "Newer",
			},
		);

		expect(
			await saveBlueprint(
				t1,
				{
					title: "Older",
				},
			),
		).toStrictEqual(
			{
				status: "skipped-stale",
				changes: [change("blueprint_version", byKey, "skipped-stale")],
			},
		);
		expect(await history(db, blueprints, byKey)).toStrictEqual([blueprintRow("Newer", t2)]);
		expect(await history(db, blueprintVersions, byKey)).toStrictEqual([versionRow(1, t2)]);
	});

	it("skip an event older than the latest change to any part of the blueprint, such as its tags, leaving no row that ends before it begins", async () =>
	{
		await saveBlueprint(t1);
		// A later save that only changes the tags leaves the blueprint row itself at t1.
		expect(
			await saveBlueprint(
				t3,
				{
					tags: ["/general/tileable/"],
				},
			),
		).toStrictEqual(
			{
				status: "applied",
				changes: [
					change("blueprint", byKey, "unchanged"),
					tagChange("general/tileable", "unchanged"),
					tagChange("mods/vanilla", "phased-out"),
					tagChange("version/0,15", "phased-out"),
					tagChange("version/2,0", "phased-out"),
					change("blueprint_private_data", byKey, "unchanged"),
					change("imgur_image", byImgurId, "unchanged"),
					change("blueprint_version", byKey, "updated"),
				],
			},
		);

		const older = await saveBlueprint(
			t2,
			{
				title: "Older than the tag change",
				tags: ["/mods/vanilla/"],
			},
		);
		const deletion = await apply(
			{
				type: "blueprint",
				eventTime: t2,
				key,
				blueprint: null,
			},
		);

		const stale =
		{
			status: "skipped-stale",
			changes: [change("blueprint_version", byKey, "skipped-stale")],
		};
		expect(
			{
				results: [older, deletion],
				blueprints: await history(db, blueprints, byKey),
				tags: await tagHistory(),
				versions: await history(db, blueprintVersions, byKey),
				backwards: await count(
					`(SELECT 1 FROM blueprint_tag WHERE system_from >= system_to UNION ALL
					SELECT 1 FROM blueprint_version WHERE system_from >= system_to UNION ALL
					SELECT 1 FROM blueprint WHERE system_from >= system_to)`,
				),
			},
		).toStrictEqual(
			{
				results: [stale, stale],
				blueprints: [blueprintRow(title, t1)],
				tags: [
					["general/tileable", t1, SYSTEM_TO_SENTINEL],
					["mods/vanilla", t1, t3],
					["version/0,15", t1, t3],
					["version/2,0", t1, t3],
				],
				versions: [versionRow(1, t1, t3), versionRow(2, t3)],
				backwards: 0,
			},
		);
	});

	it("leave an image row alone when an older event carries different details for it", async () =>
	{
		await saveBlueprint(
			t2,
			{
				image:
				{
					...fixture.blueprint.image!,
					deletehash: "newer",
				},
			},
		);

		// Another blueprint with the same image, saved earlier.
		expect(
			await apply(
				{
					type: "blueprint",
					eventTime: t1,
					key: "another",
					blueprint:
					{
						...fixture.blueprint,
						image:
						{
							...fixture.blueprint.image!,
							deletehash: "older",
						},
					},
				},
			),
		).toStrictEqual(
			{
				status: "applied",
				changes: [
					change("blueprint", another, "inserted"),
					...savedTagChanges("inserted", "another"),
					change("blueprint_private_data", another, "inserted"),
					change("imgur_image", byImgurId, "skipped-stale"),
					change("blueprint_version", another, "inserted"),
				],
			},
		);

		expect(await history(db, imgurImages, byImgurId)).toStrictEqual([
			{
				...fixture.expected.imgurImage,
				deleteHash: "newer",
				...during(t2),
			},
		]);
	});

	it("phase out the composite and its cached vote count when the blueprint is deleted", async () =>
	{
		await saveBlueprint(t1);

		expect(
			await apply(
				{
					type: "blueprint",
					eventTime: t2,
					key,
					blueprint: null,
				},
			),
		).toStrictEqual(
			{
				status: "applied",
				changes: [
					change("blueprint", byKey, "phased-out"),
					tagChange("general/tileable", "phased-out"),
					tagChange("mods/vanilla", "phased-out"),
					tagChange("version/0,15", "phased-out"),
					tagChange("version/2,0", "phased-out"),
					change("blueprint_private_data", byKey, "phased-out"),
					change("blueprint_version", byKey, "phased-out"),
				],
			},
		);

		expect(await history(db, blueprints, byKey)).toStrictEqual([blueprintRow(title, t1, t2)]);
		expect(await history(db, blueprintPrivateDatas, byKey)).toStrictEqual([
			{
				...fixture.expected.blueprintPrivateData,
				...during(t1, t2),
			},
		]);
		expect(await history(db, blueprintVersions, byKey)).toStrictEqual([versionRow(1, t1, t2)]);
		expect(await tagHistory()).toStrictEqual([
			["general/tileable", t1, t2],
			["mods/vanilla", t1, t2],
			["version/0,15", t1, t2],
			["version/2,0", t1, t2],
		]);
		expect(await count("blueprint_vote_summary")).toBe(0);
	});

	it("ignore a blueprint without a string, as the converter does", async () =>
	{
		expect(
			await saveBlueprint(
				t1,
				{
					blueprintString: null,
				},
			),
		).toStrictEqual(
			{
				status: "ignored",
				reason: "blueprint has no string",
				changes: [],
			},
		);
		expect(await count("blueprint")).toBe(0);
	});

	it("reuse a stored string without parsing it again", async () =>
	{
		await saveBlueprint(t1);
		const gameDataRows = await count("blueprint_game_data");

		expect(
			await apply(
				{
					type: "blueprint",
					eventTime: t2,
					key: "another",
					blueprint: fixture.blueprint,
				},
			),
		).toStrictEqual(
			{
				status: "applied",
				changes: [
					change("blueprint", another, "inserted"),
					...savedTagChanges("inserted", "another"),
					change("blueprint_private_data", another, "inserted"),
					change("imgur_image", byImgurId, "unchanged"),
					change("blueprint_version", another, "inserted"),
				],
			},
		);

		expect(await count("blueprint_string")).toBe(1);
		expect(await count("blueprint_game_data")).toBe(gameDataRows);
		expect((await findCurrent(db, blueprints, another))?.blueprintStringSha).toBe(sha);
	});
});

describe("vote and collection events", () =>
{
	beforeEach(async () =>
	{
		await saveBlueprint(t1);
	});

	const aliceVote =
	{
		userId: "alice",
		blueprintKey: key,
	};

	const vote = (eventTime: number, userId: string, favorited: boolean, blueprintKey = key) =>
		apply(
			{
				type: "vote",
				eventTime,
				userId,
				blueprintKey,
				favorited,
			},
		);

	const voteRow = (from: number, to?: number) => (
	{
		...aliceVote,
		direction: "up",
		...during(from, to),
	});

	it("phase a favorite in as an up vote and out again", async () =>
	{
		expect(await vote(t2, "alice", true)).toStrictEqual(
			{
				status: "applied",
				changes: [change("vote", aliceVote, "inserted")],
			},
		);
		expect(await history(db, votes, aliceVote)).toStrictEqual([voteRow(t2)]);

		expect(await vote(t3, "alice", false)).toStrictEqual(
			{
				status: "applied",
				changes: [change("vote", aliceVote, "phased-out")],
			},
		);
		expect(await history(db, votes, aliceVote)).toStrictEqual([voteRow(t2, t3)]);
	});

	it("ignore favorites of one's own blueprint and of missing blueprints", async () =>
	{
		expect(await vote(t2, author, true)).toStrictEqual(
			{
				status: "ignored",
				reason: "users cannot favorite their own blueprint",
				changes: [],
			},
		);
		expect(await vote(t2, "alice", true, "missing")).toStrictEqual(
			{
				status: "ignored",
				reason: "blueprint does not exist",
				changes: [],
			},
		);
		expect(await count("vote")).toBe(0);
	});

	it("change nothing when a favorite is replayed", async () =>
	{
		await vote(t2, "alice", true);
		const replay = await vote(t2, "alice", true);

		expect(replay).toStrictEqual(
			{
				status: "applied",
				changes: [change("vote", aliceVote, "unchanged")],
			},
		);
		expect(await history(db, votes, aliceVote)).toStrictEqual([voteRow(t2)]);
	});

	it("skip an unfavorite older than the favorite", async () =>
	{
		await vote(t3, "alice", true);

		expect(await vote(t2, "alice", false)).toStrictEqual(
			{
				status: "skipped-stale",
				changes: [change("vote", aliceVote, "skipped-stale")],
			},
		);
		expect(await history(db, votes, aliceVote)).toStrictEqual([voteRow(t3)]);
	});

	it("phase collection entries in and out", async () =>
	{
		const collect = (eventTime: number, collected: boolean) =>
			apply(
				{
					type: "collection",
					eventTime,
					...aliceVote,
					collected,
				},
			);

		expect(await collect(t2, true)).toStrictEqual(
			{
				status: "applied",
				changes: [change("blueprint_collection_entry", aliceVote, "inserted")],
			},
		);
		expect(await history(db, blueprintCollectionEntries, aliceVote)).toStrictEqual([
			{
				...aliceVote,
				...during(t2),
			},
		]);

		expect(await collect(t3, false)).toStrictEqual(
			{
				status: "applied",
				changes: [change("blueprint_collection_entry", aliceVote, "phased-out")],
			},
		);
		expect(await history(db, blueprintCollectionEntries, aliceVote)).toStrictEqual([
			{
				...aliceVote,
				...during(t2, t3),
			},
		]);
	});
});

describe("comment events", () =>
{
	it("phase a comment and its version in, and out when it is removed", async () =>
	{
		await saveBlueprint(t1);
		const comment = (eventTime: number, content: string | null) =>
			apply(
				{
					type: "comment",
					eventTime,
					blueprintKey: key,
					commentId: "c1",
					comment:
						content === null
							? null
							:
								{
									content,
									createdAt: t1,
									authorId: "alice",
								},
				},
			);
		const c1 =
		{
			id: "c1",
		};
		const audit =
		{
			...c1,
			createdById: "alice",
			createdOn: t1,
			createdOnText: text(t1),
			lastUpdatedById: "alice",
		};
		const commentRow = (commentText: string, from: number, to?: number) => (
		{
			...audit,
			replyToId: null,
			blueprintKey: key,
			text: commentText,
			deleted: false,
			...during(from, to),
		});
		const commentVersionRow = (number: number, from: number, to?: number) => (
		{
			...audit,
			number,
			...during(from, to),
		});

		expect(await comment(t2, "Nice")).toStrictEqual(
			{
				status: "applied",
				changes: [change("comment", c1, "inserted"), change("comment_version", c1, "inserted")],
			},
		);
		expect(
			{
				comments: await history(db, comments, c1),
				versions: await history(db, commentVersions, c1),
			},
		).toStrictEqual(
			{
				comments: [commentRow("Nice", t2)],
				versions: [commentVersionRow(1, t2)],
			},
		);

		expect(await comment(t3, "Nicer")).toStrictEqual(
			{
				status: "applied",
				changes: [change("comment", c1, "updated"), change("comment_version", c1, "updated")],
			},
		);
		expect(
			{
				comments: await history(db, comments, c1),
				versions: await history(db, commentVersions, c1),
			},
		).toStrictEqual(
			{
				comments: [commentRow("Nice", t2, t3), commentRow("Nicer", t3)],
				versions: [commentVersionRow(1, t2, t3), commentVersionRow(2, t3)],
			},
		);

		expect(await comment(t3 + 1, null)).toStrictEqual(
			{
				status: "applied",
				changes: [change("comment", c1, "phased-out"), change("comment_version", c1, "phased-out")],
			},
		);
		expect(
			{
				comments: await history(db, comments, c1),
				versions: await history(db, commentVersions, c1),
			},
		).toStrictEqual(
			{
				comments: [commentRow("Nice", t2, t3), commentRow("Nicer", t3, t3 + 1)],
				versions: [commentVersionRow(1, t2, t3), commentVersionRow(2, t3, t3 + 1)],
			},
		);
	});
});

describe("moderator and tag list events", () =>
{
	it("merge /moderators into administrator entitlements", async () =>
	{
		const moderators = (eventTime: number, value: Record<string, boolean>) =>
			apply(
				{
					type: "moderators",
					eventTime,
					moderators: value,
				},
			);

		const administrator = (userId: string) => (
		{
			userId,
			userRole: "administrator",
		});

		expect(
			await moderators(
				t1,
				{
					alice: true,
					bob: true,
				},
			),
		).toStrictEqual(
			{
				status: "applied",
				changes: [
					change("user_entitlement", administrator("alice"), "inserted"),
					change("user_entitlement", administrator("bob"), "inserted"),
				],
			},
		);
		expect(
			await moderators(
				t2,
				{
					alice: true,
					carol: true,
					dave: false,
				},
			),
		).toStrictEqual(
			{
				status: "applied",
				changes: [
					change("user_entitlement", administrator("alice"), "unchanged"),
					change("user_entitlement", administrator("carol"), "inserted"),
					change("user_entitlement", administrator("bob"), "phased-out"),
				],
			},
		);

		expect(
			(
				await history(
					db,
					userEntitlements,
					{
						userRole: "administrator",
					},
				)
			).map((row) => [row.userId, row.systemFrom, row.systemTo]),
		).toStrictEqual([
			["alice", t1, SYSTEM_TO_SENTINEL],
			["bob", t1, t2],
			["carol", t2, SYSTEM_TO_SENTINEL],
		]);
	});

	it("merge /byTag into tags, keeping existing ordinals", async () =>
	{
		const tagList = (eventTime: number, byTag: Record<string, Record<string, unknown>>) =>
			apply(
				{
					type: "tags",
					eventTime,
					byTag,
				},
			);

		const belt = (name: string) => (
		{
			category: "belt",
			name,
		});

		expect(
			await tagList(
				t1,
				{
					belt:
					{
						balancer: {},
						tap: {},
					},
				},
			),
		).toStrictEqual(
			{
				status: "applied",
				changes: [change("tag", belt("balancer"), "inserted"), change("tag", belt("tap"), "inserted")],
			},
		);
		expect(
			await tagList(
				t2,
				{
					belt:
					{
						tap: {},
						prioritizer: {},
					},
				},
			),
		).toStrictEqual(
			{
				status: "applied",
				changes: [
					change("tag", belt("tap"), "unchanged"),
					change("tag", belt("prioritizer"), "inserted"),
					change("tag", belt("balancer"), "phased-out"),
				],
			},
		);

		expect(
			(
				await history(
					db,
					tags,
					{
						category: "belt",
					},
				)
			).map((row) => [row.name, row.ordinal, row.systemFrom, row.systemTo]),
		).toStrictEqual([
			["balancer", 1, t1, t2],
			["prioritizer", 3, t2, SYSTEM_TO_SENTINEL],
			["tap", 2, t1, SYSTEM_TO_SENTINEL],
		]);
	});
});

describe("user events", () =>
{
	const profile =
	{
		displayName: "Alice",
		email: null,
		emailVerified: true,
		providerDisplayName: null,
	};
	const authUser =
	{
		localId: "alice",
		email: "alice@example.com",
		displayName: "Alice Liddell",
		photoUrl: "https://example.com/alice.png",
		providerUserInfo: [
			{
				providerId: "github.com",
			},
		],
	};
	const user = (eventTime: number, overrides: Record<string, unknown> = {}) =>
		apply(
			{
				type: "user",
				eventTime,
				userId: "alice",
				profile,
				authUser,
				...overrides,
			} as IngestEvent,
		);
	const alice =
	{
		userId: "alice",
	};
	const userRow = (displayName: string, from: number, to?: number) => (
	{
		...alice,
		displayName,
		providerDisplayName: "Alice Liddell",
		email: "alice@example.com",
		emailVerified: true,
		photoURL: "https://example.com/alice.png",
		providerId: "github.com",
		...during(from, to),
	});
	const userVersionRow = (number: number, from: number, to?: number) => (
	{
		...alice,
		number,
		...during(from, to),
	});

	it("combine the Realtime profile's display fields with the Admin SDK record's provider fields", async () =>
	{
		expect(await user(t1)).toStrictEqual(
			{
				status: "applied",
				changes: [
					change("firebase_user", alice, "inserted"),
					change("firebase_user_version", alice, "inserted"),
				],
			},
		);

		expect(await history(db, firebaseUsers, alice)).toStrictEqual([userRow("Alice", t1)]);
		expect(await history(db, firebaseUserVersions, alice)).toStrictEqual([userVersionRow(1, t1)]);
	});

	it("version a rename once, and change nothing on replay", async () =>
	{
		const renamed =
		{
			profile:
			{
				...profile,
				displayName: "Alice L.",
			},
		};
		await user(t1);

		expect(await user(t2, renamed)).toStrictEqual(
			{
				status: "applied",
				changes: [change("firebase_user", alice, "updated"), change("firebase_user_version", alice, "updated")],
			},
		);
		expect(await user(t2, renamed)).toStrictEqual(
			{
				status: "applied",
				changes: [change("firebase_user", alice, "unchanged")],
			},
		);
		expect(await history(db, firebaseUsers, alice)).toStrictEqual([
			userRow("Alice", t1, t2),
			userRow("Alice L.", t2),
		]);
		expect(await history(db, firebaseUserVersions, alice)).toStrictEqual([
			userVersionRow(1, t1, t2),
			userVersionRow(2, t2),
		]);
	});

	it("skip a profile older than the stored one", async () =>
	{
		await user(t2);

		expect(
			await user(
				t1,
				{
					profile:
					{
						...profile,
						displayName: "Old",
					},
				},
			),
		).toStrictEqual(
			{
				status: "skipped-stale",
				changes: [change("firebase_user", alice, "skipped-stale")],
			},
		);
		expect(await history(db, firebaseUsers, alice)).toStrictEqual([userRow("Alice", t2)]);
	});

	it("mark a user without an auth record as a deleted account and drop their favorites and collection", async () =>
	{
		const aliceEntry =
		{
			userId: "alice",
			blueprintKey: key,
		};
		await saveBlueprint(t1);
		await apply(
			{
				type: "vote",
				eventTime: t1,
				...aliceEntry,
				favorited: true,
			},
		);
		await apply(
			{
				type: "collection",
				eventTime: t1,
				...aliceEntry,
				collected: true,
			},
		);
		await user(t1);

		expect(
			await user(
				t2,
				{
					profile: null,
					authUser: null,
				},
			),
		).toStrictEqual(
			{
				status: "applied",
				changes: [
					change("firebase_user", alice, "updated"),
					change("firebase_user_version", alice, "updated"),
					change("vote", aliceEntry, "phased-out"),
					change("blueprint_collection_entry", aliceEntry, "phased-out"),
				],
			},
		);

		expect(await findCurrent(db, firebaseUsers, alice)).toStrictEqual(
			{
				userId: "alice",
				displayName: "deleted account",
				providerDisplayName: "deleted account",
				email: "deleted account",
				emailVerified: false,
				photoURL: "deleted account",
				providerId: null,
				...during(t2),
			},
		);
		expect(await history(db, votes, aliceEntry)).toStrictEqual([
			{
				...aliceEntry,
				direction: "up",
				...during(t1, t2),
			},
		]);
		expect(await history(db, blueprintCollectionEntries, aliceEntry)).toStrictEqual([
			{
				...aliceEntry,
				...during(t1, t2),
			},
		]);
	});
});
