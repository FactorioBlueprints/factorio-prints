import "@testing-library/jest-dom";
import {cleanup} from "@testing-library/react";
import {afterEach, vi} from "vite-plus/test";
import "fake-indexeddb/auto";
import React from "react";

vi.mock("@fortawesome/fontawesome-svg-core", () => (
{
	library:
	{
		add: vi.fn(),
	},
	icon: vi.fn(() => (
	{
		abstract: [],
		html: ["<svg></svg>"],
	})),
	config:
	{
		autoAddCss: false,
	},
}));

vi.mock("@fortawesome/react-fontawesome", () => (
{
	FontAwesomeIcon: vi.fn(({icon, className}) =>
	{
		return `<i class="${className}" data-testid="font-awesome-icon" data-icon="${typeof icon === "string" ? icon : "mocked-icon"}"></i>`;
	}),
}));

// Loading the real Sentry SDK costs every test file that reaches it about 100ms, so the reporting
// calls are mocked here. Starting the SDK (init and the integrations) is left out on purpose: a test
// that needs it gets an error naming the missing export, and calls vi.unmock("@sentry/react").
vi.mock("@sentry/react", () =>
{
	const createScope = () => (
	{
		setContext: vi.fn(),
		setLevel: vi.fn(),
		setUser: vi.fn(),
	});
	const currentScope = createScope();
	const isolationScope = createScope();

	return {
		addBreadcrumb: vi.fn(),
		captureException: vi.fn(),
		captureMessage: vi.fn(),
		getCurrentScope: vi.fn(() => currentScope),
		getIsolationScope: vi.fn(() => isolationScope),
		withScope: vi.fn((callback: (scope: ReturnType<typeof createScope>) => unknown) => callback(createScope())),
	};
});

afterEach(() =>
{
	cleanup();
});
