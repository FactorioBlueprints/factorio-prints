// @vitest-environment node
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {describe, expect, it} from "vite-plus/test";
import {type ImageRecord, recordImage, retireImage} from "./imageRecords.ts";

// The table is created in Node's SQLite behind the D1 calls the code makes, so the statements are really executed.
const createDatabase = () =>
{
	const sqlite = new DatabaseSync(":memory:");
	sqlite.exec(readFileSync(`${import.meta.dirname}/../test/image.sql`, "utf8"));
	const statement = (sql: string, values: Array<number | string | null> = []) => (
	{
		bind: (...bound: Array<number | string | null>) => statement(sql, bound),
		run: async () =>
		{
			sqlite.prepare(sql).run(...values);
		},
	});
	const database =
	{
		prepare: (sql: string) => statement(sql),
		batch: async (statements: Array<ReturnType<typeof statement>>) =>
		{
			sqlite.exec("BEGIN");
			for (const each of statements) await each.run();
			sqlite.exec("COMMIT");
		},
	} as unknown as D1Database;
	return {
		database,
		sqlite,
		rows: () =>
			sqlite
				.prepare(
					`SELECT id, system_from, system_to, uploaded_by_id, content_type, height, width, byte_size, sha256,
						imgur_delete_hash
					FROM image ORDER BY id, system_from`,
				)
				.all()
				.map((row) => (
				{
					...row,
				})),
	};
};

const openEnded = 253402300799999;
const uploadedAt = 1_800_000_000_000;

const upload: ImageRecord =
{
	id: "Fallback0123456789Ab",
	uploadedById: "firebase-user-id",
	contentType: "image/png",
	byteSize: 1234,
	sha256: "ab".repeat(32),
	width: 320,
	height: 240,
	imgurDeleteHash: null,
	recordedAt: uploadedAt,
};

const uploadRow =
{
	id: "Fallback0123456789Ab",
	system_from: uploadedAt,
	system_to: openEnded,
	uploaded_by_id: "firebase-user-id",
	content_type: "image/png",
	height: 240,
	width: 320,
	byte_size: 1234,
	sha256: "ab".repeat(32),
	imgur_delete_hash: null,
};

describe("image records", () =>
{
	it("records an image once, however often it is recorded", async () =>
	{
		const {database, rows} = createDatabase();

		await recordImage(database, upload);
		await recordImage(
			database,
			{
				...upload,
				recordedAt: uploadedAt + 1000,
			},
		);

		expect(rows()).toStrictEqual([uploadRow]);
	});

	it("adds what R2 knows to a row a blueprint already made, as a new version that keeps the delete hash", async () =>
	{
		const {database, rows, sqlite} = createDatabase();
		sqlite.exec(
			`INSERT INTO image (id, system_from, content_type, imgur_delete_hash, height, width)
			VALUES ('qBG1NJ9', 5000, 'image/jpeg', 'hash', 0, 0)`,
		);

		await recordImage(
			database,
			{
				id: "qBG1NJ9",
				uploadedById: null,
				contentType: "image/png",
				byteSize: 99,
				sha256: "cd".repeat(32),
				width: null,
				height: null,
				imgurDeleteHash: null,
				recordedAt: uploadedAt,
			},
		);

		expect(rows()).toStrictEqual([
			{
				id: "qBG1NJ9",
				system_from: 5000,
				system_to: uploadedAt,
				uploaded_by_id: null,
				content_type: "image/jpeg",
				height: 0,
				width: 0,
				byte_size: null,
				sha256: null,
				imgur_delete_hash: "hash",
			},
			{
				id: "qBG1NJ9",
				system_from: uploadedAt,
				system_to: openEnded,
				uploaded_by_id: null,
				content_type: "image/png",
				height: 0,
				width: 0,
				byte_size: 99,
				sha256: "cd".repeat(32),
				imgur_delete_hash: "hash",
			},
		]);
	});

	it("closes the row of a deleted image and leaves other images alone", async () =>
	{
		const {database, rows} = createDatabase();
		const other: ImageRecord =
		{
			...upload,
			id: "Other0123456789AbCdE",
		};
		await recordImage(database, upload);
		await recordImage(database, other);

		await retireImage(database, upload.id, uploadedAt + 60_000);
		await retireImage(database, upload.id, uploadedAt + 120_000);

		expect(rows()).toStrictEqual([
			{
				...uploadRow,
				system_to: uploadedAt + 60_000,
			},
			{
				...uploadRow,
				id: "Other0123456789AbCdE",
			},
		]);
	});
});
