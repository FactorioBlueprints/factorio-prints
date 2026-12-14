import * as Sentry from "@sentry/react";
import {describe, expect, test, vi} from "vite-plus/test";

describe("test setup", () =>
{
	test("replaces the Sentry SDK with mocks, and leaves SDK configuration unmocked", () =>
	{
		const scopedReturn = Sentry.withScope((scope) =>
		{
			scope.setContext(
				"errorBoundary",
				{
					componentStack: "stack",
				},
			);
			scope.setLevel("error");
			return "returned from the scope callback";
		});
		Sentry.getCurrentScope().setUser(null);
		Sentry.getIsolationScope().setUser(null);

		expect(
			{
				mocked:
				{
					addBreadcrumb: vi.isMockFunction(Sentry.addBreadcrumb),
					captureException: vi.isMockFunction(Sentry.captureException),
					captureMessage: vi.isMockFunction(Sentry.captureMessage),
					getCurrentScope: vi.isMockFunction(Sentry.getCurrentScope),
					getIsolationScope: vi.isMockFunction(Sentry.getIsolationScope),
					withScope: vi.isMockFunction(Sentry.withScope),
				},
				scopedReturn,
				scopesAreDistinct: Sentry.getCurrentScope() !== Sentry.getIsolationScope(),
			},
		).toStrictEqual(
			{
				mocked:
				{
					addBreadcrumb: true,
					captureException: true,
					captureMessage: true,
					getCurrentScope: true,
					getIsolationScope: true,
					withScope: true,
				},
				scopedReturn: "returned from the scope callback",
				scopesAreDistinct: true,
			},
		);

		// Starting the SDK is not mocked, so a test that does it must call vi.unmock("@sentry/react").
		expect(() => Sentry.init).toThrow('No "init" export is defined on the "@sentry/react" mock');
		expect(() => Sentry.browserTracingIntegration).toThrow(
			'No "browserTracingIntegration" export is defined on the "@sentry/react" mock',
		);
	});
});
