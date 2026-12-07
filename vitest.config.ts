import {defineConfig} from "vite-plus";

// Tests that render React or read browser globals. They run in jsdom with test/setup.ts.
// Every other test runs on plain Node, which starts faster because it loads neither.
// A new test that fails with "document is not defined" belongs in this list.
const domTests = [
	"src/**/*.test.tsx",
	"src/hooks/**/*.test.ts",
	"src/localStorage.test.ts",
	"src/localStorage.worker.test.ts",
	"src/router.test.ts",
	"src/utils/enrichBlueprint.test.ts",
	"src/utils/sentryIntegrations.test.ts",
];

// The Worker's own tests run in workerd, below; workers/blueprints/local runs on Node.
const notInEitherProject = [
	"**/.llm/**",
	"**/node_modules/**",
	"workers/blueprints/src/**",
	"workers/blueprints/test/**",
];

export default defineConfig(
	{
		test:
		{
			projects: [
				{
					extends: true,
					test:
					{
						name: "node",
						environment: "node",
						globals: true,
						exclude: [...notInEitherProject, ...domTests],
					},
				},
				{
					extends: true,
					test:
					{
						name: "dom",
						environment: "jsdom",
						globals: true,
						setupFiles: ["./test/setup.ts"],
						include: domTests,
						exclude: notInEitherProject,
					},
				},
				// Runs inside workerd against real D1, so it needs its own pool.
				"workers/blueprints/vitest.config.ts",
			],
		},
		esbuild:
		{
			target: "node18",
		},
		ssr:
		{
			noExternal: [
				"@fortawesome/fontawesome-svg-core",
				"@fortawesome/free-solid-svg-icons",
				"@fortawesome/free-regular-svg-icons",
				"@fortawesome/free-brands-svg-icons",
				"@fortawesome/react-fontawesome",
			],
		},
	},
);
