import {env} from "cloudflare:workers";
import {asc} from "drizzle-orm";
import {describe, expect, it} from "vite-plus/test";
import {emptyDatabase} from "../../test/database.ts";
import {item} from "../../test/schema.ts";

describe("system-time text columns", () =>
{
	it("render epoch milliseconds as UTC text with milliseconds, including the sentinel", async () =>
	{
		const db = await emptyDatabase();
		await db.insert(item).values([
			{
				key: "a",
				title: "A",
				systemFrom: Date.UTC(2026, 10, 8, 15, 42, 7, 9),
			},
			{
				key: "b",
				title: "B",
				systemFrom: 1,
				systemTo: Date.UTC(2026, 0, 1, 0, 0, 0, 999),
			},
		]);

		const rows = await db
			.select(
				{
					key: item.key,
					systemFromText: item.systemFromText,
					systemToText: item.systemToText,
				},
			)
			.from(item)
			.orderBy(asc(item.key));

		expect(rows).toEqual([
			{
				key: "a",
				systemFromText: "2026-11-08 15:42:07.009",
				systemToText: "9999-12-31 23:59:59.999",
			},
			{
				key: "b",
				systemFromText: "1970-01-01 00:00:00.001",
				systemToText: "2026-01-01 00:00:00.999",
			},
		]);
	});

	it("cannot be written", async () =>
	{
		await emptyDatabase();
		// Raw SQL because Drizzle's insert type leaves generated columns out; this proves the database itself rejects the write.
		await expect(
			env.DB.prepare("INSERT INTO item (key, title, system_from, system_from_text) VALUES (?, ?, ?, ?)")
				.bind("a", "A", 1, "x")
				.run(),
		).rejects.toThrow(/generated column/);
	});
});
