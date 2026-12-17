/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: "export",
  images: { unoptimized: true },
  // Dev-only: allow opening the app through either loopback hostname while
  // Next's dev server reports "localhost". This does not affect production.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  webpack: (config, { webpack }) => {
    // pptxgenjs' ES build dynamically imports Node-only modules (node:fs,
    // node:https) for its server-side file output. The app only uses its
    // browser output, and these calls are guarded by a runtime Node check, so
    // ignore them at bundle time.
    config.plugins.push(
      new webpack.IgnorePlugin({
        resourceRegExp: /^node:(fs|https)$/,
      }),
    );
    return config;
  },
};

export default nextConfig;
