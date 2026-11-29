import {describe, expect, it} from "vite-plus/test";
import {migratePage, startingProgress} from "./prefixMigration.ts";

describe("migratePage", () =>
{
	it("copies each listed object to the images prefix, skipping what is already there or has gone", async () =>
	{
		const copies: [string, string][] = [];

		const progress = await migratePage(
			{
				copied: 5,
				cursor: "page-2",
				done: false,
				skipped: 1,
			},
			{
				copy: async (from, to) =>
				{
					copies.push([from, to]);
					return from !== "legacy-imgur/gone123/original";
				},
				exists: async (key) => key === "images/alice10/thumbnail",
				list: async (cursor) => (
				{
					cursor: cursor === "page-2" ? "page-3" : undefined,
					keys: [
						"legacy-imgur/alice10/original",
						"legacy-imgur/alice10/thumbnail",
						"legacy-imgur/gone123/original",
					],
				}),
			},
		);

		expect(copies).toStrictEqual([
			["legacy-imgur/alice10/original", "images/alice10/original"],
			["legacy-imgur/gone123/original", "images/gone123/original"],
		]);
		expect(progress).toStrictEqual(
			{
				copied: 6,
				cursor: "page-3",
				done: false,
				skipped: 3,
			},
		);
	});

	it("is done after the last page", async () =>
	{
		const progress = await migratePage(
			startingProgress,
			{
				copy: async () => true,
				exists: async () => false,
				list: async () => (
				{
					cursor: undefined,
					keys: ["legacy-imgur/alice10/large"],
				}),
			},
		);

		expect(progress).toStrictEqual(
			{
				copied: 1,
				cursor: undefined,
				done: true,
				skipped: 0,
			},
		);
	});
});
