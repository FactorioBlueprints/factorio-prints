import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {act, render, screen} from "@testing-library/react";
import {useAuthState} from "react-firebase-hooks/auth";
import {beforeEach, describe, expect, it, vi} from "vite-plus/test";
import {fetchModerator, fetchUserBlueprints, fetchUserDisplayName, fetchUserFavorites} from "../api/firebase";
import {searchParamsStore} from "../store/searchParamsStore";
import AdminUserView from "./AdminUserView";

vi.mock("@fortawesome/react-fontawesome", () => (
{
	FontAwesomeIcon: () => <span aria-hidden="true" />,
}));

vi.mock("@tanstack/react-router", () => (
{
	Link: ({children, to}: {children: React.ReactNode; to: string}) => <a href={to}>{children}</a>,
	useParams: () => (
	{
		userId: "carol",
	}),
}));

vi.mock("firebase/auth", () => (
{
	getAuth: vi.fn(() => ({})),
}));

vi.mock("react-firebase-hooks/auth", () => (
{
	useAuthState: vi.fn(),
}));

vi.mock("../api/firebase");

vi.mock("../base", () => (
{
	app: {},
}));

vi.mock("./BlueprintThumbnail", () => (
{
	default: () => null,
}));

vi.mock("./PageHeader", () => (
{
	default: ({title}: {title: React.ReactNode}) => <h1>{title}</h1>,
}));

vi.mock("./SearchForm", () => (
{
	default: () => null,
}));

vi.mock("./TagForm", () => (
{
	default: () => null,
}));

describe("AdminUserView", () =>
{
	let queryClient: QueryClient;

	beforeEach(() =>
	{
		vi.clearAllMocks();
		queryClient = new QueryClient(
			{
				defaultOptions:
				{
					queries:
					{
						retry: false,
					},
				},
			},
		);
		searchParamsStore.setState(() => (
		{
			filteredTags: [],
			titleFilter: "",
		}));
		vi.mocked(fetchUserDisplayName).mockResolvedValue("Carol");
		vi.mocked(fetchUserBlueprints).mockResolvedValue({});
		vi.mocked(fetchUserFavorites).mockResolvedValue({});
		vi.mocked(useAuthState).mockReturnValue([
			{
				uid: "bob",
			},
			false,
			undefined,
		] as ReturnType<typeof useAuthState>);
	});

	it("shows a moderator each tab's own empty state for a user with no blueprints or favorites, then the tag filter hint once tags are filtered", async () =>
	{
		vi.mocked(fetchModerator).mockResolvedValue(true);

		render(
			<QueryClientProvider client={queryClient}>
				<AdminUserView />
			</QueryClientProvider>,
		);

		await screen.findByRole(
			"button",
			{
				name: "← Back to Admin",
			},
		);

		const emptyStates = () =>
			screen
				.getAllByRole(
					"tabpanel",
					{
						hidden: true,
					},
				)
				.map((tabPanel) => (
				{
					headings: Array.from(tabPanel.querySelectorAll("h3"), (heading) => heading.textContent),
					sentences: Array.from(tabPanel.querySelectorAll("p"), (sentence) => sentence.textContent),
				}));

		expect(emptyStates()).toStrictEqual([
			{
				headings: ["No blueprints found"],
				sentences: ["This user hasn't created any blueprints yet."],
			},
			{
				headings: ["No favorites found"],
				sentences: ["This user hasn't favorited any blueprints yet."],
			},
		]);

		act(() =>
		{
			searchParamsStore.setState((state) => (
			{
				...state,
				filteredTags: ["/belt/balancer/"],
			}));
		});

		expect(emptyStates()).toStrictEqual([
			{
				headings: ["No blueprints found"],
				sentences: ["Try removing some tag filters to see more results."],
			},
			{
				headings: ["No favorites found"],
				sentences: ["Try removing some tag filters to see more results."],
			},
		]);
	});
});
