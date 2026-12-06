const { sentryWebpackPlugin } = require("@sentry/webpack-plugin");

module.exports = {
    eslint: {
        enable: false,
    },
    webpack: {
        configure: (webpackConfig) => {
            // Only add Sentry plugin if auth token is available
            if (process.env.SENTRY_AUTH_TOKEN) {
                webpackConfig.plugins.push(
                    sentryWebpackPlugin({
                        org: "factorio",
                        project: "factorio-prints",
                        authToken: process.env.SENTRY_AUTH_TOKEN,
                        release: {
                            name: process.env.REACT_APP_VERSION || 'unknown',
                            uploadLegacySourcemaps: {
                                paths: ["./build/static/js"],
                                ignore: ["node_modules"],
                            },
                        },
                        sourcemaps: {
                            filesToDeleteAfterUpload: ["./build/**/*.map"],
                        },
                    })
                );
            }
            return webpackConfig;
        },
    },
};
